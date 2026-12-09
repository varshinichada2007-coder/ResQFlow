import { z } from 'zod';
import { getDatabase } from '../db/database.js';
import { estimateCargoWeightKg } from '../services/inventoryService.js';
import { parseJsonField } from '../utils/jsonHelper.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Resource Management Agent';

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
});

const outputSchema = z.object({
  depots_evaluated: z.number().int().nonnegative(),
  stock_summary: z.array(
    z.object({
      resource_type: z.string(),
      total_available: z.number().int().nonnegative(),
      total_required: z.number().int().nonnegative(),
      unit: z.string(),
      shortage: z.number().int().nonnegative(),
    })
  ),
  region_resource_plans: z.array(
    z.object({
      region_id: z.number().int().positive(),
      region_name: z.string(),
      requirements: z.array(
        z.object({
          resource_type: z.string(),
          required_qty: z.number().int().nonnegative(),
          unit: z.string(),
          estimated_weight_kg: z.number().nonnegative(),
          recommended_depots: z.array(
            z.object({
              depot_id: z.number().int().positive(),
              depot_name: z.string(),
              allocated_qty: z.number().int().positive(),
              available_at_depot: z.number().int().nonnegative(),
            })
          ),
          unmet_qty: z.number().int().nonnegative(),
        })
      ),
    })
  ),
  has_shortages: z.boolean(),
  inventory_deducted: z.literal(false),
});

/**
 * Agent 2: Evaluates warehouse inventory across all operational depots,
 * matches regional supply requirements without exceeding stock, and flags shortages.
 */
export async function runResourceManagementAgent({ runId, incidentId }) {
  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Audit warehouse inventory for incident #${incidentId}`,
    input: { incident_id: incidentId },
    inputSchema,
    outputSchema,
    handler: async ({ incident_id }) => {
      const db = getDatabase();

      const regions = db
        .prepare(
          `SELECT id, region_name, required_supplies, urgency_score
           FROM affected_regions
           WHERE incident_id = ?
           ORDER BY urgency_score DESC, id ASC`
        )
        .all(incident_id)
        .map((r) => ({
          ...r,
          required_supplies: parseJsonField(r.required_supplies, []),
        }));

      const depots = db
        .prepare(
          `SELECT id, depot_name, latitude, longitude, status
           FROM depots
           WHERE status = 'Operational'
           ORDER BY id ASC`
        )
        .all();

      const resources = db
        .prepare(
          `SELECT r.id, r.depot_id, d.depot_name, r.resource_type, r.quantity_available, r.unit
           FROM resources r
           JOIN depots d ON d.id = r.depot_id
           WHERE d.status = 'Operational'
           ORDER BY r.quantity_available DESC, d.id ASC`
        )
        .all();

      // Track virtual remaining stock so multi-region recommendations never exceed inventory
      const remainingStockMap = new Map();
      const totalStockByType = new Map();

      for (const row of resources) {
        const key = `${row.depot_id}::${row.resource_type}`;
        remainingStockMap.set(key, {
          ...row,
          remaining: row.quantity_available,
        });

        const existingType = totalStockByType.get(row.resource_type) || {
          resource_type: row.resource_type,
          total_available: 0,
          total_required: 0,
          unit: row.unit,
        };
        existingType.total_available += row.quantity_available;
        totalStockByType.set(row.resource_type, existingType);
      }

      const regionResourcePlans = [];
      let anyShortage = false;

      for (const region of regions) {
        const reqEntries = [];
        for (const reqItem of region.required_supplies) {
          const resourceType =
            typeof reqItem === 'string' ? reqItem : reqItem.resource_type;
          const requiredQty =
            typeof reqItem === 'string' ? 100 : Math.max(0, Number(reqItem.quantity) || 0);
          const unit = typeof reqItem === 'string' ? 'units' : reqItem.unit || 'units';

          const typeTotals = totalStockByType.get(resourceType) || {
            resource_type: resourceType,
            total_available: 0,
            total_required: 0,
            unit,
          };
          typeTotals.total_required += requiredQty;
          totalStockByType.set(resourceType, typeTotals);

          // Candidate depots ordered by highest remaining stock of this resource
          const candidates = Array.from(remainingStockMap.values())
            .filter((entry) => entry.resource_type === resourceType && entry.remaining > 0)
            .sort((a, b) => b.remaining - a.remaining || a.depot_id - b.depot_id);

          let remainingNeed = requiredQty;
          const recommendedDepots = [];

          for (const candidate of candidates) {
            if (remainingNeed <= 0) break;
            const take = Math.min(remainingNeed, candidate.remaining);
            if (take > 0) {
              recommendedDepots.push({
                depot_id: candidate.depot_id,
                depot_name: candidate.depot_name,
                allocated_qty: take,
                available_at_depot: candidate.quantity_available,
              });
              candidate.remaining -= take;
              remainingNeed -= take;
            }
          }

          if (remainingNeed > 0) {
            anyShortage = true;
          }

          reqEntries.push({
            resource_type: resourceType,
            required_qty: requiredQty,
            unit,
            estimated_weight_kg: estimateCargoWeightKg(resourceType, requiredQty),
            recommended_depots: recommendedDepots,
            unmet_qty: remainingNeed,
          });
        }

        regionResourcePlans.push({
          region_id: region.id,
          region_name: region.region_name,
          requirements: reqEntries,
        });
      }

      const stockSummary = Array.from(totalStockByType.values()).map((entry) => ({
        ...entry,
        shortage: Math.max(0, entry.total_required - entry.total_available),
      }));

      return {
        status: anyShortage ? 'Warning' : 'Success',
        warningMessage: anyShortage
          ? 'One or more regional supply requests exceed available depot stock'
          : null,
        inputSummary: {
          incident_id,
          operational_depots: depots.length,
          regions_evaluated: regions.length,
        },
        output: {
          depots_evaluated: depots.length,
          stock_summary: stockSummary,
          region_resource_plans: regionResourcePlans,
          has_shortages: anyShortage,
          inventory_deducted: false,
        },
      };
    },
  });
}
