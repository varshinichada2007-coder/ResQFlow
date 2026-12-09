import { getDatabase, runInTransaction } from '../db/database.js';
import { allocationRequestSchema } from '../validators/apiValidators.js';

/**
 * Approximate per-unit weight in kilograms used to enforce vehicle capacity constraints.
 */
const UNIT_WEIGHT_KG_DEFAULTS = {
  'Drinking water': 1, // 1 liter = 1 kg
  Food: 1, // 1 kg
  Medicine: 2, // 2 kg per medical kit
  'Emergency kits': 5, // 5 kg per shelter/emergency kit
};

export function estimateCargoWeightKg(resourceType, quantity, explicitUnitWeightKg) {
  const weightPerUnit = explicitUnitWeightKg ?? UNIT_WEIGHT_KG_DEFAULTS[resourceType] ?? 1;
  return quantity * weightPerUnit;
}

/**
 * Atomically validates foreign keys, stock levels, duplicate allocations,
 * and vehicle capacity before reserving depot stock and inserting a dispatch record.
 * Used by Logistics & Validation layers and tested in Phase 2 safety checks.
 */
export function allocateResourceTransactionally(rawPayload) {
  const parsed = allocationRequestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const err = new Error('Invalid allocation payload');
    err.statusCode = 400;
    err.details = parsed.error.flatten();
    throw err;
  }

  const payload = parsed.data;
  const db = getDatabase();

  return runInTransaction(() => {
    // 1. Verify foreign-key targets exist
    const incident = db
      .prepare('SELECT id, status FROM incidents WHERE id = ?')
      .get(payload.incident_id);
    if (!incident) {
      const err = new Error(`Incident ${payload.incident_id} not found`);
      err.statusCode = 404;
      throw err;
    }

    const region = db
      .prepare('SELECT id, incident_id, region_name FROM affected_regions WHERE id = ?')
      .get(payload.region_id);
    if (!region || region.incident_id !== payload.incident_id) {
      const err = new Error(
        `Affected region ${payload.region_id} does not belong to incident ${payload.incident_id}`
      );
      err.statusCode = 400;
      throw err;
    }

    const depot = db
      .prepare('SELECT id, depot_name, status FROM depots WHERE id = ?')
      .get(payload.depot_id);
    if (!depot) {
      const err = new Error(`Depot ${payload.depot_id} not found`);
      err.statusCode = 404;
      throw err;
    }

    const vehicle = db
      .prepare('SELECT id, vehicle_name, capacity_kg, status FROM vehicles WHERE id = ?')
      .get(payload.vehicle_id);
    if (!vehicle) {
      const err = new Error(`Vehicle ${payload.vehicle_id} not found`);
      err.statusCode = 404;
      throw err;
    }

    // 2. Check vehicle capacity against requested cargo + existing active load
    const estimatedWeightKg = estimateCargoWeightKg(
      payload.resource_type,
      payload.quantity,
      payload.unit_weight_kg
    );

    const activeLoads = db
      .prepare(
        `SELECT resource_type, quantity FROM dispatches
         WHERE vehicle_id = ? AND status IN ('Pending', 'Approved', 'In Transit')`
      )
      .all(payload.vehicle_id);

    const currentLoadKg = activeLoads.reduce(
      (sum, row) => sum + estimateCargoWeightKg(row.resource_type, row.quantity),
      0
    );

    if (currentLoadKg + estimatedWeightKg > vehicle.capacity_kg) {
      const err = new Error(
        `Vehicle capacity exceeded for ${vehicle.vehicle_name}: ${
          currentLoadKg + estimatedWeightKg
        }kg > ${vehicle.capacity_kg}kg`
      );
      err.statusCode = 422;
      throw err;
    }

    // 3. Prevent duplicate active resource allocation
    const duplicate = db
      .prepare(
        `SELECT id FROM dispatches
         WHERE region_id = ? AND depot_id = ? AND vehicle_id = ? AND resource_type = ?
         AND status IN ('Pending', 'Approved', 'In Transit')`
      )
      .get(payload.region_id, payload.depot_id, payload.vehicle_id, payload.resource_type);

    if (duplicate) {
      const err = new Error(
        `Duplicate active allocation already exists (dispatch #${duplicate.id})`
      );
      err.statusCode = 409;
      throw err;
    }

    // 4. Verify depot stock and deduct atomically without allowing negative stock
    const resourceRow = db
      .prepare('SELECT id, quantity_available, unit FROM resources WHERE depot_id = ? AND resource_type = ?')
      .get(payload.depot_id, payload.resource_type);

    if (!resourceRow) {
      const err = new Error(
        `Resource '${payload.resource_type}' is not stocked at ${depot.depot_name}`
      );
      err.statusCode = 404;
      throw err;
    }

    if (payload.quantity > resourceRow.quantity_available) {
      const err = new Error(
        `Insufficient stock at ${depot.depot_name}: requested ${payload.quantity} ${resourceRow.unit}, available ${resourceRow.quantity_available} ${resourceRow.unit}`
      );
      err.statusCode = 409;
      throw err;
    }

    const updateStock = db
      .prepare(
        `UPDATE resources
         SET quantity_available = quantity_available - ?, updated_at = datetime('now')
         WHERE id = ? AND quantity_available >= ?`
      )
      .run(payload.quantity, resourceRow.id, payload.quantity);

    if (updateStock.changes !== 1) {
      const err = new Error('Stock reservation conflict; insufficient remaining inventory');
      err.statusCode = 409;
      throw err;
    }

    // 5. Insert dispatch allocation record
    const insertDispatch = db
      .prepare(
        `INSERT INTO dispatches (
          incident_id, region_id, depot_id, vehicle_id, resource_type, quantity, status
        ) VALUES (?, ?, ?, ?, ?, ?, 'Pending')`
      )
      .run(
        payload.incident_id,
        payload.region_id,
        payload.depot_id,
        payload.vehicle_id,
        payload.resource_type,
        payload.quantity
      );

    return {
      dispatchId: Number(insertDispatch.lastInsertRowid),
      remainingStock: resourceRow.quantity_available - payload.quantity,
      estimatedWeightKg,
      vehicleRemainingCapacityKg: vehicle.capacity_kg - (currentLoadKg + estimatedWeightKg),
    };
  });
}
