import { z } from 'zod';
import { getDatabase } from '../db/database.js';
import { estimateCargoWeightKg } from '../services/inventoryService.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Logistics Coordination Agent';

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
  ranked_regions: z.array(z.any()).min(1),
  region_resource_plans: z.array(z.any()).min(1),
  calculated_routes: z.array(z.any()).min(1),
});

const proposalItemSchema = z.object({
  proposal_index: z.number().int().positive(),
  incident_id: z.number().int().positive(),
  region_id: z.number().int().positive(),
  region_name: z.string(),
  priority_rank: z.number().int().positive(),
  depot_id: z.number().int().positive(),
  depot_name: z.string(),
  vehicle_id: z.number().int().positive(),
  vehicle_name: z.string(),
  vehicle_capacity_kg: z.number().positive(),
  resource_type: z.string(),
  quantity: z.number().int().positive(),
  unit: z.string(),
  estimated_weight_kg: z.number().positive(),
  route_id: z.number().int().positive(),
  distance_km: z.number().nonnegative(),
  duration_minutes: z.number().nonnegative(),
  status: z.literal('Proposed - Awaiting Approval'),
});

const outputSchema = z.object({
  proposal_only: z.literal(true),
  requires_human_approval: z.literal(true),
  inventory_deducted: z.literal(false),
  dispatches_created: z.literal(false),
  available_vehicles_count: z.number().int().nonnegative(),
  proposed_dispatches: z.array(proposalItemSchema),
  unfulfilled_needs: z.array(
    z.object({
      region_id: z.number().int().positive(),
      region_name: z.string(),
      resource_type: z.string(),
      unassigned_qty: z.number().int().positive(),
      unit: z.string(),
      reason: z.string(),
    })
  ),
  fleet_utilization: z.array(
    z.object({
      vehicle_id: z.number().int().positive(),
      vehicle_name: z.string(),
      capacity_kg: z.number().positive(),
      assigned_weight_kg: z.number().nonnegative(),
      remaining_capacity_kg: z.number().nonnegative(),
    })
  ),
});

/**
 * Agent 5: Synthesizes priority ranking, depot inventory, OSRM routes, and
 * strictly Available vehicle capacity into a non-binding Dispatch Proposal.
 */
export async function runLogisticsCoordinationAgent({
  runId,
  incidentId,
  rankedRegions,
  regionResourcePlans,
  calculatedRoutes,
}) {
  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Generate proposed dispatch plan for incident #${incidentId}`,
    input: {
      incident_id: incidentId,
      ranked_regions: rankedRegions,
      region_resource_plans: regionResourcePlans,
      calculated_routes: calculatedRoutes,
    },
    inputSchema,
    outputSchema,
    handler: async () => {
      const db = getDatabase();

      // Strictly consider Available vehicles only
      const vehicles = db
        .prepare(
          `SELECT id, vehicle_name, vehicle_type, capacity_kg, status,
                  current_latitude, current_longitude
           FROM vehicles
           WHERE status = 'Available'
           ORDER BY capacity_kg DESC, id ASC`
        )
        .all();

      // Check existing active dispatches in SQLite to prevent duplicate active allocations
      const activeDispatches = db
        .prepare(
          `SELECT region_id, depot_id, vehicle_id, resource_type, quantity
           FROM dispatches
           WHERE status IN ('Pending', 'Approved', 'In Transit')`
        )
        .all();

      const activeKeys = new Set(
        activeDispatches.map(
          (d) => `${d.region_id}::${d.depot_id}::${d.vehicle_id}::${d.resource_type}`
        )
      );

      // Virtual remaining capacity tracker (accounts for any existing active vehicle loads)
      const vehicleState = vehicles.map((v) => {
        const existingLoadKg = activeDispatches
          .filter((d) => d.vehicle_id === v.id)
          .reduce((sum, d) => sum + estimateCargoWeightKg(d.resource_type, d.quantity), 0);
        return {
          ...v,
          assignedWeightKg: existingLoadKg,
          remainingCapacityKg: Math.max(0, v.capacity_kg - existingLoadKg),
        };
      });

      // Live SQLite stock lookup
      const resourceRows = db
        .prepare('SELECT depot_id, resource_type, quantity_available, unit FROM resources')
        .all();
      const stockRemaining = new Map();
      for (const row of resourceRows) {
        stockRemaining.set(`${row.depot_id}::${row.resource_type}`, row.quantity_available);
      }

      // Map routes by depot_id::region_id
      const routeLookup = new Map();
      for (const rt of calculatedRoutes) {
        routeLookup.set(`${rt.depot_id}::${rt.region_id}`, rt);
      }

      const planByRegionId = new Map();
      for (const plan of regionResourcePlans) {
        planByRegionId.set(plan.region_id, plan);
      }

      const proposedDispatches = [];
      const unfulfilledNeeds = [];

      // Process regions in strict priority order
      for (const region of rankedRegions) {
        const regionPlan = planByRegionId.get(region.region_id);
        if (!regionPlan) continue;

        for (const req of regionPlan.requirements) {
          let remainingToAssign = req.required_qty;
          const unitWeightKg = estimateCargoWeightKg(req.resource_type, 1);

          // Order candidate depots by fastest route to this region
          const depotCandidates = (req.recommended_depots || [])
            .map((d) => ({
              ...d,
              route: routeLookup.get(`${d.depot_id}::${region.region_id}`) || null,
            }))
            .filter((d) => d.route !== null)
            .sort(
              (a, b) =>
                a.route.duration_minutes - b.route.duration_minutes ||
                a.route.distance_km - b.route.distance_km
            );

          for (const depotCand of depotCandidates) {
            if (remainingToAssign <= 0) break;

            const stockKey = `${depotCand.depot_id}::${req.resource_type}`;
            const availableStock = stockRemaining.get(stockKey) || 0;
            if (availableStock <= 0) continue;

            // Try assigning across available vehicles with capacity
            const sortedVehicles = [...vehicleState].sort(
              (a, b) => b.remainingCapacityKg - a.remainingCapacityKg || a.id - b.id
            );

            for (const veh of sortedVehicles) {
              if (remainingToAssign <= 0) break;
              const currentStock = stockRemaining.get(stockKey) || 0;
              if (currentStock <= 0) break;

              const allocKey = `${region.region_id}::${depotCand.depot_id}::${veh.id}::${req.resource_type}`;
              if (activeKeys.has(allocKey)) continue;

              const maxUnitsByCapacity = Math.floor(veh.remainingCapacityKg / unitWeightKg);
              if (maxUnitsByCapacity <= 0) continue;

              const assignQty = Math.min(remainingToAssign, currentStock, maxUnitsByCapacity);
              if (assignQty <= 0) continue;

              const cargoWeightKg = estimateCargoWeightKg(req.resource_type, assignQty);

              proposedDispatches.push({
                proposal_index: proposedDispatches.length + 1,
                incident_id: incidentId,
                region_id: region.region_id,
                region_name: region.region_name,
                priority_rank: region.rank,
                depot_id: depotCand.depot_id,
                depot_name: depotCand.depot_name,
                vehicle_id: veh.id,
                vehicle_name: veh.vehicle_name,
                vehicle_capacity_kg: veh.capacity_kg,
                resource_type: req.resource_type,
                quantity: assignQty,
                unit: req.unit,
                estimated_weight_kg: cargoWeightKg,
                route_id: depotCand.route.route_id,
                distance_km: depotCand.route.distance_km,
                duration_minutes: depotCand.route.duration_minutes,
                status: 'Proposed - Awaiting Approval',
              });

              stockRemaining.set(stockKey, currentStock - assignQty);
              veh.assignedWeightKg += cargoWeightKg;
              veh.remainingCapacityKg = Number(
                (veh.remainingCapacityKg - cargoWeightKg).toFixed(2)
              );
              activeKeys.add(allocKey);
              remainingToAssign -= assignQty;
            }
          }

          if (remainingToAssign > 0) {
            const reason =
              vehicles.length === 0
                ? 'No vehicles currently have status Available'
                : req.unmet_qty > 0
                ? 'Insufficient depot stock and/or available vehicle capacity'
                : 'Available fleet capacity exhausted by higher-priority allocations';

            unfulfilledNeeds.push({
              region_id: region.region_id,
              region_name: region.region_name,
              resource_type: req.resource_type,
              unassigned_qty: remainingToAssign,
              unit: req.unit,
              reason,
            });
          }
        }
      }

      const hasUnfulfilled = unfulfilledNeeds.length > 0;

      return {
        status: hasUnfulfilled ? 'Warning' : 'Success',
        warningMessage: hasUnfulfilled
          ? `${unfulfilledNeeds.length} supply requirement(s) could not be fully assigned`
          : null,
        inputSummary: {
          incident_id: incidentId,
          available_vehicles: vehicles.length,
          regions_ranked: rankedRegions.length,
        },
        output: {
          proposal_only: true,
          requires_human_approval: true,
          inventory_deducted: false,
          dispatches_created: false,
          available_vehicles_count: vehicles.length,
          proposed_dispatches: proposedDispatches,
          unfulfilled_needs: unfulfilledNeeds,
          fleet_utilization: vehicleState.map((v) => ({
            vehicle_id: v.id,
            vehicle_name: v.vehicle_name,
            capacity_kg: v.capacity_kg,
            assigned_weight_kg: v.assignedWeightKg,
            remaining_capacity_kg: v.remainingCapacityKg,
          })),
        },
      };
    },
  });
}
