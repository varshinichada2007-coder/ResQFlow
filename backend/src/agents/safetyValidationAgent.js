import { z } from 'zod';
import { getDatabase } from '../db/database.js';
import { estimateCargoWeightKg } from '../services/inventoryService.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Safety & Validation Agent';

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
  proposed_dispatches: z.array(z.any()),
  unfulfilled_needs: z.array(z.any()).optional().default([]),
});

const outputSchema = z.object({
  validation_status: z.enum(['Approved', 'Rejected']),
  ready_for_human_approval: z.boolean(),
  checks_passed: z.number().int().nonnegative(),
  checks_failed: z.number().int().nonnegative(),
  failures: z.array(
    z.object({
      code: z.string(),
      proposal_index: z.number().int().nonnegative().nullable(),
      reason: z.string(),
    })
  ),
  warnings: z.array(z.string()),
  itemized_checks: z.array(
    z.object({
      proposal_index: z.number().int().positive(),
      passed: z.boolean(),
      issues: z.array(z.string()),
    })
  ),
});

/**
 * Agent 6: Independent deterministic safety and integrity auditor.
 * Validates proposed dispatches against SQLite foreign keys, stock levels,
 * vehicle capacity, duplicate active allocations, and route validity.
 */
export async function runSafetyValidationAgent({
  runId,
  incidentId,
  proposedDispatches,
  unfulfilledNeeds = [],
}) {
  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Validate proposed dispatch plan for incident #${incidentId}`,
    input: {
      incident_id: incidentId,
      proposed_dispatches: proposedDispatches,
      unfulfilled_needs: unfulfilledNeeds,
    },
    inputSchema,
    outputSchema,
    handler: async ({ incident_id, proposed_dispatches, unfulfilled_needs }) => {
      const db = getDatabase();
      const failures = [];
      const warnings = [];
      const itemizedChecks = [];
      let checksPassed = 0;

      const incident = db
        .prepare('SELECT id, status FROM incidents WHERE id = ?')
        .get(incident_id);
      if (!incident) {
        failures.push({
          code: 'INCIDENT_NOT_FOUND',
          proposal_index: null,
          reason: `Incident #${incident_id} does not exist in SQLite`,
        });
      }

      if (!Array.isArray(proposed_dispatches) || proposed_dispatches.length === 0) {
        failures.push({
          code: 'EMPTY_DISPATCH_PROPOSAL',
          proposal_index: null,
          reason:
            'No executable dispatch proposals were generated (check depot inventory or available vehicle capacity)',
        });
      } else {
        // Track cumulative stock & vehicle capacity across all proposed lines
        const cumulativeDepotStock = new Map();
        const cumulativeVehicleLoad = new Map();
        const seenAllocKeys = new Set();

        for (let i = 0; i < proposed_dispatches.length; i += 1) {
          const item = proposed_dispatches[i];
          const pIdx = item.proposal_index ?? i + 1;
          const itemIssues = [];

          // 1. Quantity check
          if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
            itemIssues.push(`Invalid dispatch quantity (${item.quantity})`);
            failures.push({
              code: 'INVALID_QUANTITY',
              proposal_index: pIdx,
              reason: `Proposal #${pIdx} has non-positive quantity ${item.quantity}`,
            });
          } else {
            checksPassed += 1;
          }

          // 2. Incident & Region relationship
          const region = db
            .prepare('SELECT id, incident_id, region_name FROM affected_regions WHERE id = ?')
            .get(item.region_id);
          if (!region || region.incident_id !== incident_id) {
            const msg = `Region #${item.region_id} is missing or does not belong to incident #${incident_id}`;
            itemIssues.push(msg);
            failures.push({
              code: 'INVALID_REGION_RELATION',
              proposal_index: pIdx,
              reason: msg,
            });
          } else {
            checksPassed += 1;
          }

          // 3. Warehouse stock check (cumulative)
          const stockRow = db
            .prepare(
              `SELECT r.quantity_available, r.unit, d.depot_name, d.status AS depot_status
               FROM resources r
               JOIN depots d ON d.id = r.depot_id
               WHERE r.depot_id = ? AND r.resource_type = ?`
            )
            .get(item.depot_id, item.resource_type);

          const stockKey = `${item.depot_id}::${item.resource_type}`;
          const prevUsedStock = cumulativeDepotStock.get(stockKey) || 0;
          const nextUsedStock = prevUsedStock + (Number(item.quantity) || 0);

          if (!stockRow || stockRow.depot_status !== 'Operational') {
            const msg = `Depot #${item.depot_id} is offline or lacks resource '${item.resource_type}'`;
            itemIssues.push(msg);
            failures.push({
              code: 'MISSING_DEPOT_STOCK',
              proposal_index: pIdx,
              reason: msg,
            });
          } else if (nextUsedStock > stockRow.quantity_available) {
            const msg = `Stock exceeded at ${stockRow.depot_name} for ${item.resource_type}: proposed ${nextUsedStock} > available ${stockRow.quantity_available} ${stockRow.unit}`;
            itemIssues.push(msg);
            failures.push({
              code: 'INSUFFICIENT_STOCK',
              proposal_index: pIdx,
              reason: msg,
            });
          } else {
            cumulativeDepotStock.set(stockKey, nextUsedStock);
            checksPassed += 1;
          }

          // 4. Vehicle existence, availability, and cumulative capacity check
          const vehicle = db
            .prepare('SELECT id, vehicle_name, capacity_kg, status FROM vehicles WHERE id = ?')
            .get(item.vehicle_id);

          if (!vehicle) {
            const msg = `Vehicle #${item.vehicle_id} not found`;
            itemIssues.push(msg);
            failures.push({
              code: 'VEHICLE_NOT_FOUND',
              proposal_index: pIdx,
              reason: msg,
            });
          } else if (vehicle.status !== 'Available') {
            const msg = `Vehicle ${vehicle.vehicle_name} status is '${vehicle.status}', must be 'Available'`;
            itemIssues.push(msg);
            failures.push({
              code: 'VEHICLE_UNAVAILABLE',
              proposal_index: pIdx,
              reason: msg,
            });
          } else {
            const existingActiveLoads = db
              .prepare(
                `SELECT resource_type, quantity FROM dispatches
                 WHERE vehicle_id = ? AND status IN ('Pending', 'Approved', 'In Transit')`
              )
              .all(vehicle.id)
              .reduce((sum, row) => sum + estimateCargoWeightKg(row.resource_type, row.quantity), 0);

            const prevProposedKg = cumulativeVehicleLoad.get(vehicle.id) || 0;
            const thisKg = estimateCargoWeightKg(item.resource_type, item.quantity);
            const totalKg = existingActiveLoads + prevProposedKg + thisKg;

            if (totalKg > vehicle.capacity_kg) {
              const msg = `Capacity exceeded for ${vehicle.vehicle_name}: ${totalKg}kg > ${vehicle.capacity_kg}kg`;
              itemIssues.push(msg);
              failures.push({
                code: 'VEHICLE_CAPACITY_EXCEEDED',
                proposal_index: pIdx,
                reason: msg,
              });
            } else {
              cumulativeVehicleLoad.set(vehicle.id, prevProposedKg + thisKg);
              checksPassed += 1;
            }
          }

          // 5. Duplicate active allocation check (within proposal + SQLite dispatches)
          const allocKey = `${item.region_id}::${item.depot_id}::${item.vehicle_id}::${item.resource_type}`;
          const existingActiveDup = db
            .prepare(
              `SELECT id FROM dispatches
               WHERE region_id = ? AND depot_id = ? AND vehicle_id = ? AND resource_type = ?
               AND status IN ('Pending', 'Approved', 'In Transit')`
            )
            .get(item.region_id, item.depot_id, item.vehicle_id, item.resource_type);

          if (seenAllocKeys.has(allocKey) || existingActiveDup) {
            const msg = `Duplicate allocation detected for ${item.resource_type} (Region #${item.region_id}, Depot #${item.depot_id}, Vehicle #${item.vehicle_id})`;
            itemIssues.push(msg);
            failures.push({
              code: 'DUPLICATE_ALLOCATION',
              proposal_index: pIdx,
              reason: msg,
            });
          } else {
            seenAllocKeys.add(allocKey);
            checksPassed += 1;
          }

          // 6. Route validation
          const routeRow = db
            .prepare(
              `SELECT id, depot_id, region_id, distance_km, duration_minutes, route_status
               FROM routes WHERE id = ?`
            )
            .get(item.route_id);

          if (
            !routeRow ||
            routeRow.depot_id !== item.depot_id ||
            routeRow.region_id !== item.region_id
          ) {
            const msg = `Valid OSRM route missing for Depot #${item.depot_id} -> Region #${item.region_id}`;
            itemIssues.push(msg);
            failures.push({
              code: 'INVALID_ROUTE',
              proposal_index: pIdx,
              reason: msg,
            });
          } else if (routeRow.route_status === 'Blocked') {
            const msg = `Route #${routeRow.id} is marked Blocked`;
            itemIssues.push(msg);
            failures.push({
              code: 'ROUTE_BLOCKED',
              proposal_index: pIdx,
              reason: msg,
            });
          } else {
            checksPassed += 1;
          }

          itemizedChecks.push({
            proposal_index: pIdx,
            passed: itemIssues.length === 0,
            issues: itemIssues,
          });
        }
      }

      if (unfulfilled_needs.length > 0) {
        warnings.push(
          `${unfulfilled_needs.length} regional need(s) remain unfulfilled due to stock or fleet limits.`
        );
      }
      warnings.push(
        'OSRM route paths are road-network estimates only; confirm flood clearance prior to human approval.'
      );

      const isApproved = failures.length === 0;

      return {
        status: isApproved ? (unfulfilled_needs.length > 0 ? 'Warning' : 'Success') : 'Failed',
        warningMessage: isApproved
          ? unfulfilled_needs.length > 0
            ? warnings[0]
            : null
          : `${failures.length} safety validation check(s) failed`,
        inputSummary: {
          incident_id,
          proposed_dispatches_count: proposed_dispatches.length,
          unfulfilled_needs_count: unfulfilled_needs.length,
        },
        output: {
          validation_status: isApproved ? 'Approved' : 'Rejected',
          ready_for_human_approval: isApproved,
          checks_passed: checksPassed,
          checks_failed: failures.length,
          failures,
          warnings,
          itemized_checks: itemizedChecks,
        },
      };
    },
  });
}
