import { z } from 'zod';
import { getDatabase, runInTransaction } from '../db/database.js';
import { getRoute, ROAD_SAFETY_DISCLAIMER } from '../services/osrmClient.js';
import { executeAgent } from './baseAgent.js';

export const AGENT_NAME = 'Route Optimisation Agent';

const inputSchema = z.object({
  incident_id: z.number().int().positive(),
  ranked_regions: z
    .array(
      z.object({
        rank: z.number().int().positive(),
        region_id: z.number().int().positive(),
        region_name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
      })
    )
    .min(1),
  recommended_depot_ids: z.array(z.number().int().positive()).optional(),
});

const routeEntrySchema = z.object({
  route_id: z.number().int().positive(),
  depot_id: z.number().int().positive(),
  depot_name: z.string(),
  region_id: z.number().int().positive(),
  region_name: z.string(),
  distance_km: z.number().nonnegative(),
  duration_minutes: z.number().nonnegative(),
  route_status: z.string(),
});

const outputSchema = z.object({
  routes_evaluated: z.number().int().nonnegative(),
  calculated_routes: z.array(routeEntrySchema).min(1),
  optimal_routes_by_region: z.array(routeEntrySchema).min(1),
  failed_pairs: z.array(
    z.object({
      depot_id: z.number().int().positive(),
      region_id: z.number().int().positive(),
      reason: z.string(),
    })
  ),
  road_safety_disclaimer: z.string(),
});

function upsertCalculatedRoute(db, { depotId, regionId, routeResult }) {
  return runInTransaction(() => {
    const existing = db
      .prepare('SELECT id FROM routes WHERE depot_id = ? AND region_id = ? ORDER BY id DESC LIMIT 1')
      .get(depotId, regionId);

    const serializedGeometry = JSON.stringify(routeResult.route_geometry);

    if (existing) {
      db.prepare(
        `UPDATE routes
         SET distance_km = ?, duration_minutes = ?, route_status = ?,
             route_geometry = ?, created_at = datetime('now')
         WHERE id = ?`
      ).run(
        routeResult.distance_km,
        routeResult.duration_minutes,
        routeResult.routing_status,
        serializedGeometry,
        existing.id
      );
      return existing.id;
    }

    const info = db
      .prepare(
        `INSERT INTO routes (
          depot_id, region_id, distance_km, duration_minutes,
          route_status, route_geometry
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        depotId,
        regionId,
        routeResult.distance_km,
        routeResult.duration_minutes,
        routeResult.routing_status,
        serializedGeometry
      );
    return Number(info.lastInsertRowid);
  });
}

/**
 * Agent 4: Calculates and compares OSRM depot-to-region routes for prioritized regions
 * and persists GeoJSON route records in SQLite without duplicating pairs.
 */
export async function runRouteOptimisationAgent({
  runId,
  incidentId,
  rankedRegions,
  recommendedDepotIds = [],
  services = {},
}) {
  const getRouteFn = services.getRoute || getRoute;

  return executeAgent({
    agentName: AGENT_NAME,
    runId,
    task: `Calculate and compare OSRM routes for incident #${incidentId}`,
    input: {
      incident_id: incidentId,
      ranked_regions: rankedRegions.map((r) => ({
        rank: r.rank,
        region_id: r.region_id,
        region_name: r.region_name,
        latitude: r.latitude,
        longitude: r.longitude,
      })),
      recommended_depot_ids: recommendedDepotIds,
    },
    inputSchema,
    outputSchema,
    handler: async ({ ranked_regions }) => {
      const db = getDatabase();
      const depots = db
        .prepare(
          `SELECT id, depot_name, latitude, longitude, status
           FROM depots
           WHERE status = 'Operational'
           ORDER BY id ASC`
        )
        .all();

      if (depots.length === 0) {
        const err = new Error('No operational depots available for route calculation');
        err.statusCode = 400;
        throw err;
      }

      const calculatedRoutes = [];
      const failedPairs = [];
      const optimalByRegion = [];

      for (const region of ranked_regions) {
        const regionCandidates = [];

        for (const depot of depots) {
          try {
            const osrmResult = await getRouteFn(
              { latitude: depot.latitude, longitude: depot.longitude },
              { latitude: region.latitude, longitude: region.longitude }
            );

            const routeId = upsertCalculatedRoute(db, {
              depotId: depot.id,
              regionId: region.region_id,
              routeResult: osrmResult,
            });

            const entry = {
              route_id: routeId,
              depot_id: depot.id,
              depot_name: depot.depot_name,
              region_id: region.region_id,
              region_name: region.region_name,
              distance_km: osrmResult.distance_km,
              duration_minutes: osrmResult.duration_minutes,
              route_status: osrmResult.routing_status,
            };
            calculatedRoutes.push(entry);
            regionCandidates.push(entry);
          } catch (routeErr) {
            failedPairs.push({
              depot_id: depot.id,
              region_id: region.region_id,
              reason: routeErr.message || 'OSRM route lookup failed',
            });
          }
        }

        if (regionCandidates.length > 0) {
          regionCandidates.sort(
            (a, b) => a.duration_minutes - b.duration_minutes || a.distance_km - b.distance_km
          );
          optimalByRegion.push(regionCandidates[0]);
        }
      }

      if (calculatedRoutes.length === 0) {
        const firstReason = failedPairs[0]?.reason || 'OSRM failed for all depot-region pairs';
        const err = new Error(`Route optimisation failed: ${firstReason}`);
        err.statusCode = 503;
        throw err;
      }

      return {
        status: failedPairs.length > 0 ? 'Warning' : 'Success',
        warningMessage:
          failedPairs.length > 0
            ? `${failedPairs.length} depot-region pair(s) failed OSRM routing`
            : null,
        inputSummary: {
          incident_id: incidentId,
          operational_depots: depots.length,
          regions_count: ranked_regions.length,
        },
        output: {
          routes_evaluated: calculatedRoutes.length + failedPairs.length,
          calculated_routes: calculatedRoutes,
          optimal_routes_by_region: optimalByRegion,
          failed_pairs: failedPairs,
          road_safety_disclaimer: ROAD_SAFETY_DISCLAIMER,
        },
      };
    },
  });
}
