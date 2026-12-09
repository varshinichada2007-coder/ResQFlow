import { getDatabase } from '../db/database.js';
import { agentLogsQuerySchema } from '../validators/apiValidators.js';
import { createValidationError, parseJsonField } from '../utils/jsonHelper.js';

/**
 * GET /api/regions
 */
export function listRegions(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT r.id, r.incident_id, r.region_name, r.latitude, r.longitude,
                r.affected_population, r.urgency_score, r.vulnerability_score,
                r.required_supplies, r.status,
                i.title AS incident_title, i.disaster_type, i.severity AS incident_severity
         FROM affected_regions r
         JOIN incidents i ON i.id = r.incident_id
         ORDER BY r.urgency_score DESC, r.id ASC`
      )
      .all()
      .map((row) => ({
        ...row,
        required_supplies: parseJsonField(row.required_supplies, []),
      }));

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/depots
 */
export function listDepots(_req, res, next) {
  try {
    const db = getDatabase();
    const depots = db
      .prepare(
        `SELECT id, depot_name, address, latitude, longitude, status
         FROM depots
         ORDER BY id ASC`
      )
      .all();

    const resources = db
      .prepare(
        `SELECT id, depot_id, resource_type, quantity_available, unit, updated_at
         FROM resources
         ORDER BY id ASC`
      )
      .all();

    const resourcesByDepot = new Map();
    for (const resource of resources) {
      const list = resourcesByDepot.get(resource.depot_id) || [];
      list.push(resource);
      resourcesByDepot.set(resource.depot_id, list);
    }

    const data = depots.map((depot) => {
      const items = resourcesByDepot.get(depot.id) || [];
      const totalUnits = items.reduce((sum, item) => sum + item.quantity_available, 0);
      return {
        ...depot,
        total_units: totalUnits,
        resources: items,
      };
    });

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/resources
 */
export function listResources(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT r.id, r.depot_id, d.depot_name, d.status AS depot_status,
                r.resource_type, r.quantity_available, r.unit, r.updated_at
         FROM resources r
         JOIN depots d ON d.id = r.depot_id
         ORDER BY d.id ASC, r.resource_type ASC`
      )
      .all();

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/vehicles
 */
export function listVehicles(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT id, vehicle_name, vehicle_type, capacity_kg, status,
                current_latitude, current_longitude, telemetry_mode
         FROM vehicles
         ORDER BY id ASC`
      )
      .all();

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/routes
 */
export function listRoutes(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT rt.id, rt.depot_id, d.depot_name,
                rt.region_id, ar.region_name,
                rt.distance_km, rt.duration_minutes, rt.route_status,
                rt.route_geometry, rt.created_at
         FROM routes rt
         JOIN depots d ON d.id = rt.depot_id
         JOIN affected_regions ar ON ar.id = rt.region_id
         ORDER BY rt.id DESC`
      )
      .all()
      .map((row) => ({
        ...row,
        route_geometry: parseJsonField(row.route_geometry, []),
      }));

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/dispatches
 */
export function listDispatches(_req, res, next) {
  try {
    const db = getDatabase();
    const rows = db
      .prepare(
        `SELECT dp.id, dp.run_id, dp.route_id, dp.incident_id, i.title AS incident_title,
                dp.region_id, ar.region_name,
                dp.depot_id, d.depot_name,
                dp.vehicle_id, v.vehicle_name, v.telemetry_mode,
                dp.resource_type, dp.quantity, dp.status, dp.approved_by,
                dp.route_progress_pct, dp.departed_at, dp.delivered_at,
                rt.distance_km, rt.duration_minutes,
                dp.created_at, dp.updated_at
         FROM dispatches dp
         JOIN incidents i ON i.id = dp.incident_id
         JOIN affected_regions ar ON ar.id = dp.region_id
         JOIN depots d ON d.id = dp.depot_id
         JOIN vehicles v ON v.id = dp.vehicle_id
         LEFT JOIN routes rt ON rt.id = dp.route_id
         ORDER BY datetime(dp.created_at) DESC, dp.id DESC`
      )
      .all();

    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/agents/logs
 */
export function listAgentLogs(req, res, next) {
  try {
    const parsed = agentLogsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const { limit, agent_name } = parsed.data;
    const db = getDatabase();

    const rows = agent_name
      ? db
          .prepare(
            `SELECT id, run_id, agent_name, task, status, input_data, output_data,
                    execution_time_ms, error_message, created_at
             FROM agent_logs
             WHERE agent_name = ?
             ORDER BY datetime(created_at) DESC, id DESC
             LIMIT ?`
          )
          .all(agent_name, limit)
      : db
          .prepare(
            `SELECT id, run_id, agent_name, task, status, input_data, output_data,
                    execution_time_ms, error_message, created_at
             FROM agent_logs
             ORDER BY datetime(created_at) DESC, id DESC
             LIMIT ?`
          )
          .all(limit);

    const data = rows.map((row) => ({
      ...row,
      input_data: parseJsonField(row.input_data, null),
      output_data: parseJsonField(row.output_data, null),
    }));

    res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    next(error);
  }
}
