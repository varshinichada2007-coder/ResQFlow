import { getDatabase, runInTransaction } from '../db/database.js';
import { analyzeDisaster, checkGeminiHealth } from '../services/geminiClient.js';
import { checkOsrmHealth, getRoute, getRouteMatrix } from '../services/osrmClient.js';
import { createValidationError } from '../utils/jsonHelper.js';
import {
  analyzeDisasterRequestSchema,
  osrmMatrixRequestSchema,
  osrmRouteRequestSchema,
} from '../validators/serviceValidators.js';

/**
 * GET /api/services/gemini/health
 */
export async function getGeminiServiceHealth(_req, res, next) {
  try {
    const health = await checkGeminiHealth();
    res.status(200).json({
      success: true,
      service: 'gemini',
      data: health,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/services/gemini/analyze-disaster
 */
export async function analyzeDisasterWithGemini(req, res, next) {
  try {
    const parsed = analyzeDisasterRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const result = await analyzeDisaster(parsed.data);
    res.status(200).json({
      success: true,
      data: result.analysis,
      meta: result.meta,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/services/osrm/health
 */
export async function getOsrmServiceHealth(_req, res, next) {
  try {
    const health = await checkOsrmHealth();
    res.status(200).json({
      success: true,
      service: 'osrm',
      data: health,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/services/osrm/route
 * Calculates a route via OSRM and persists it in SQLite `routes` without duplicating
 * depot_id + region_id pairs or modifying inventory/dispatches.
 */
export async function calculateOsrmRoute(req, res, next) {
  try {
    const parsed = osrmRouteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const { depot_id, region_id, origin: rawOrigin, destination: rawDestination, save_to_db } =
      parsed.data;
    const db = getDatabase();

    let origin = rawOrigin;
    let destination = rawDestination;
    let depot = null;
    let region = null;

    if (depot_id && region_id) {
      depot = db
        .prepare('SELECT id, depot_name, latitude, longitude FROM depots WHERE id = ?')
        .get(depot_id);
      if (!depot) {
        const err = new Error(`Depot ${depot_id} not found`);
        err.statusCode = 404;
        return next(err);
      }

      region = db
        .prepare('SELECT id, region_name, latitude, longitude FROM affected_regions WHERE id = ?')
        .get(region_id);
      if (!region) {
        const err = new Error(`Affected region ${region_id} not found`);
        err.statusCode = 404;
        return next(err);
      }

      origin = { latitude: depot.latitude, longitude: depot.longitude };
      destination = { latitude: region.latitude, longitude: region.longitude };
    }

    const routeResult = await getRoute(origin, destination);

    let persistedRoute = null;
    let persistenceAction = 'not_saved';

    if (save_to_db && depot_id && region_id) {
      const saved = runInTransaction(() => {
        const existing = db
          .prepare(
            `SELECT id FROM routes WHERE depot_id = ? AND region_id = ? ORDER BY id DESC LIMIT 1`
          )
          .get(depot_id, region_id);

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
          persistenceAction = 'updated_existing';
          return db
            .prepare(
              `SELECT id, depot_id, region_id, distance_km, duration_minutes,
                      route_status, created_at
               FROM routes WHERE id = ?`
            )
            .get(existing.id);
        }

        const info = db
          .prepare(
            `INSERT INTO routes (
              depot_id, region_id, distance_km, duration_minutes,
              route_status, route_geometry
            ) VALUES (?, ?, ?, ?, ?, ?)`
          )
          .run(
            depot_id,
            region_id,
            routeResult.distance_km,
            routeResult.duration_minutes,
            routeResult.routing_status,
            serializedGeometry
          );
        persistenceAction = 'inserted_new';

        return db
          .prepare(
            `SELECT id, depot_id, region_id, distance_km, duration_minutes,
                    route_status, created_at
             FROM routes WHERE id = ?`
          )
          .get(Number(info.lastInsertRowid));
      });

      persistedRoute = {
        ...saved,
        depot_name: depot?.depot_name,
        region_name: region?.region_name,
        route_geometry: routeResult.route_geometry,
      };
    }

    res.status(200).json({
      success: true,
      data: {
        ...routeResult,
        persisted_route: persistedRoute,
        persistence_action: persistenceAction,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/services/osrm/matrix
 */
export async function calculateOsrmMatrix(req, res, next) {
  try {
    const parsed = osrmMatrixRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const { locations: rawLocations, depot_ids = [], region_ids = [] } = parsed.data;
    const db = getDatabase();

    let resolvedLocations = rawLocations;
    let labels = null;

    if (!resolvedLocations) {
      resolvedLocations = [];
      labels = [];

      for (const depotId of depot_ids) {
        const depot = db
          .prepare('SELECT id, depot_name, latitude, longitude FROM depots WHERE id = ?')
          .get(depotId);
        if (!depot) {
          const err = new Error(`Depot ${depotId} not found`);
          err.statusCode = 404;
          return next(err);
        }
        resolvedLocations.push({ latitude: depot.latitude, longitude: depot.longitude });
        labels.push({ kind: 'depot', id: depot.id, name: depot.depot_name });
      }

      for (const regionId of region_ids) {
        const region = db
          .prepare(
            'SELECT id, region_name, latitude, longitude FROM affected_regions WHERE id = ?'
          )
          .get(regionId);
        if (!region) {
          const err = new Error(`Affected region ${regionId} not found`);
          err.statusCode = 404;
          return next(err);
        }
        resolvedLocations.push({ latitude: region.latitude, longitude: region.longitude });
        labels.push({ kind: 'region', id: region.id, name: region.region_name });
      }
    }

    const matrix = await getRouteMatrix(resolvedLocations);

    res.status(200).json({
      success: true,
      data: {
        ...matrix,
        ...(labels ? { labels } : {}),
      },
    });
  } catch (error) {
    next(error);
  }
}
