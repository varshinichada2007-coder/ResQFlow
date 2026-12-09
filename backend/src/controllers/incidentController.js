import { getDatabase, runInTransaction } from '../db/database.js';
import { createIncidentSchema } from '../validators/apiValidators.js';
import { createValidationError, parseJsonField } from '../utils/jsonHelper.js';

/**
 * GET /api/incidents
 * Returns all incidents ordered by newest first along with nested affected regions.
 */
export function listIncidents(_req, res, next) {
  try {
    const db = getDatabase();
    const incidents = db
      .prepare(
        `SELECT id, title, disaster_type, description, severity, status, created_at
         FROM incidents
         ORDER BY datetime(created_at) DESC, id DESC`
      )
      .all();

    const regions = db
      .prepare(
        `SELECT id, incident_id, region_name, latitude, longitude,
                affected_population, urgency_score, vulnerability_score,
                required_supplies, status
         FROM affected_regions
         ORDER BY urgency_score DESC, id ASC`
      )
      .all();

    const regionsByIncident = new Map();
    for (const region of regions) {
      const parsedRegion = {
        ...region,
        required_supplies: parseJsonField(region.required_supplies, []),
      };
      const existing = regionsByIncident.get(region.incident_id) || [];
      existing.push(parsedRegion);
      regionsByIncident.set(region.incident_id, existing);
    }

    const enriched = incidents.map((inc) => ({
      ...inc,
      affected_regions: regionsByIncident.get(inc.id) || [],
    }));

    res.status(200).json({
      success: true,
      count: enriched.length,
      data: enriched,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/incidents
 * Validates input via Zod and inserts a new incident (and optional affected regions) atomically.
 */
export function createIncident(req, res, next) {
  try {
    const parsed = createIncidentSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const { title, disaster_type, description, severity, status, regions } = parsed.data;
    const db = getDatabase();

    const created = runInTransaction(() => {
      const info = db
        .prepare(
          `INSERT INTO incidents (title, disaster_type, description, severity, status)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(title, disaster_type, description, severity, status);

      const incidentId = Number(info.lastInsertRowid);

      const insertRegion = db.prepare(
        `INSERT INTO affected_regions (
          incident_id, region_name, latitude, longitude,
          affected_population, urgency_score, vulnerability_score,
          required_supplies, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const region of regions) {
        insertRegion.run(
          incidentId,
          region.region_name,
          region.latitude,
          region.longitude,
          region.affected_population,
          region.urgency_score,
          region.vulnerability_score,
          JSON.stringify(region.required_supplies),
          region.status
        );
      }

      const incidentRow = db
        .prepare(
          `SELECT id, title, disaster_type, description, severity, status, created_at
           FROM incidents WHERE id = ?`
        )
        .get(incidentId);

      const regionRows = db
        .prepare(
          `SELECT id, incident_id, region_name, latitude, longitude,
                  affected_population, urgency_score, vulnerability_score,
                  required_supplies, status
           FROM affected_regions WHERE incident_id = ?`
        )
        .all(incidentId)
        .map((r) => ({
          ...r,
          required_supplies: parseJsonField(r.required_supplies, []),
        }));

      return {
        ...incidentRow,
        affected_regions: regionRows,
      };
    });

    res.status(201).json({
      success: true,
      data: created,
    });
  } catch (error) {
    if (error.message?.includes('UNIQUE constraint failed')) {
      error.statusCode = 409;
    }
    next(error);
  }
}
