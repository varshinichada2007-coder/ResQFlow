import { getDatabase, runInImmediateTransaction } from '../db/database.js';
import { estimateCargoWeightKg } from './inventoryService.js';
import { parseJsonField } from '../utils/jsonHelper.js';

function recordAuditLog(db, { entityType, entityId, action, actor, details = null, previousState = null, newState = null }) {
  const info = db
    .prepare(
      `INSERT INTO audit_logs (
        entity_type, entity_id, action, actor, details, previous_state, new_state
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entityType,
      String(entityId),
      action,
      actor,
      details ? JSON.stringify(details) : null,
      previousState,
      newState
    );

  return Number(info.lastInsertRowid);
}

/**
 * Reconciles a vehicle's operational status based on remaining active dispatches.
 * - Any 'In Transit' dispatch -> vehicle stays 'In Transit'
 * - Else any 'Approved' dispatch -> vehicle is 'Standby' (assigned & loaded awaiting departure)
 * - Else (if not 'Maintenance') -> vehicle returns to 'Available' with STATIC_BASE telemetry
 */
function reconcileVehicleStatus(db, vehicleId) {
  const vehicle = db
    .prepare('SELECT id, status FROM vehicles WHERE id = ?')
    .get(vehicleId);
  if (!vehicle || vehicle.status === 'Maintenance') return vehicle?.status || null;

  const inTransitCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE vehicle_id = ? AND status = 'In Transit'")
    .get(vehicleId).cnt;

  if (inTransitCount > 0) {
    db.prepare("UPDATE vehicles SET status = 'In Transit', telemetry_mode = 'SIMULATED_OSRM' WHERE id = ?").run(
      vehicleId
    );
    return 'In Transit';
  }

  const approvedCount = db
    .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE vehicle_id = ? AND status = 'Approved'")
    .get(vehicleId).cnt;

  if (approvedCount > 0) {
    db.prepare("UPDATE vehicles SET status = 'Standby', telemetry_mode = 'STATIC_BASE' WHERE id = ?").run(
      vehicleId
    );
    return 'Standby';
  }

  db.prepare("UPDATE vehicles SET status = 'Available', telemetry_mode = 'STATIC_BASE' WHERE id = ?").run(
    vehicleId
  );
  return 'Available';
}

function reconcileRouteAndRegion(db, { routeId, regionId }) {
  if (routeId) {
    const activeOnRoute = db
      .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE route_id = ? AND status = 'In Transit'")
      .get(routeId).cnt;

    if (activeOnRoute > 0) {
      db.prepare("UPDATE routes SET route_status = 'Active' WHERE id = ?").run(routeId);
    } else {
      const approvedOnRoute = db
        .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE route_id = ? AND status = 'Approved'")
        .get(routeId).cnt;
      const deliveredOnRoute = db
        .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE route_id = ? AND status = 'Delivered'")
        .get(routeId).cnt;

      if (approvedOnRoute > 0) {
        db.prepare("UPDATE routes SET route_status = 'Planned' WHERE id = ?").run(routeId);
      } else if (deliveredOnRoute > 0) {
        db.prepare("UPDATE routes SET route_status = 'Completed' WHERE id = ?").run(routeId);
      }
    }
  }

  if (regionId) {
    const activeForRegion = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM dispatches WHERE region_id = ? AND status IN ('Approved', 'In Transit')"
      )
      .get(regionId).cnt;
    const deliveredForRegion = db
      .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE region_id = ? AND status = 'Delivered'")
      .get(regionId).cnt;
    const inTransitForRegion = db
      .prepare("SELECT COUNT(*) AS cnt FROM dispatches WHERE region_id = ? AND status = 'In Transit'")
      .get(regionId).cnt;

    if (inTransitForRegion > 0) {
      db.prepare("UPDATE affected_regions SET status = 'In Relief' WHERE id = ?").run(regionId);
    } else if (activeForRegion === 0 && deliveredForRegion > 0) {
      db.prepare("UPDATE affected_regions SET status = 'Stabilized' WHERE id = ?").run(regionId);
    }
  }
}

/**
 * Approves a completed & safety-validated Swarm Run proposal, atomically deducts inventory,
 * records inventory_transactions, creates 'Approved' dispatches (awaiting departure),
 * and logs an administrator audit entry.
 */
export function approveAndExecuteSwarmRun(runId, { actor, notes = '' }) {
  const db = getDatabase();

  return runInImmediateTransaction(() => {
    const run = db
      .prepare(
        `SELECT id, incident_id, status, approval_status, final_result
         FROM swarm_runs WHERE id = ?`
      )
      .get(runId);

    if (!run) {
      const err = new Error(`Swarm run '${runId}' not found`);
      err.statusCode = 404;
      throw err;
    }

    if (run.status !== 'Completed') {
      const err = new Error(
        `Swarm run '${runId}' has status '${run.status}' and cannot be approved`
      );
      err.statusCode = 409;
      throw err;
    }

    if (run.approval_status === 'Approved') {
      const err = new Error(`Swarm run '${runId}' has already been approved and executed`);
      err.statusCode = 409;
      throw err;
    }

    if (run.approval_status === 'Rejected') {
      const err = new Error(`Swarm run '${runId}' was rejected and cannot be executed`);
      err.statusCode = 409;
      throw err;
    }

    const finalResult = parseJsonField(run.final_result, null);
    const safety = finalResult?.safety_validation;
    const proposed = finalResult?.dispatch_proposal?.proposed_dispatches || [];

    if (
      !safety ||
      safety.validation_status !== 'Approved' ||
      safety.ready_for_human_approval !== true
    ) {
      const err = new Error(
        `Safety validation did not approve run '${runId}' (${safety?.validation_status || 'Missing'}). Execution blocked.`
      );
      err.statusCode = 422;
      throw err;
    }

    if (proposed.length === 0) {
      const err = new Error('Swarm proposal contains no executable dispatch lines');
      err.statusCode = 422;
      throw err;
    }

    // Re-validate vehicles & cumulative capacities against live DB state before any mutation
    const vehicleLoadMap = new Map();
    const touchedVehicles = new Set();

    for (const line of proposed) {
      const vehicle = db
        .prepare('SELECT id, vehicle_name, capacity_kg, status FROM vehicles WHERE id = ?')
        .get(line.vehicle_id);

      if (!vehicle) {
        const err = new Error(`Vehicle #${line.vehicle_id} no longer exists`);
        err.statusCode = 404;
        throw err;
      }

      if (vehicle.status !== 'Available') {
        const err = new Error(
          `Vehicle ${vehicle.vehicle_name} is '${vehicle.status}' and unavailable for assignment`
        );
        err.statusCode = 409;
        throw err;
      }

      const activeExistingLoad = db
        .prepare(
          `SELECT resource_type, quantity FROM dispatches
           WHERE vehicle_id = ? AND status IN ('Pending', 'Approved', 'In Transit')`
        )
        .all(vehicle.id)
        .reduce((sum, r) => sum + estimateCargoWeightKg(r.resource_type, r.quantity), 0);

      const batchSoFar = vehicleLoadMap.get(vehicle.id) || activeExistingLoad;
      const lineWeight = estimateCargoWeightKg(line.resource_type, line.quantity);
      if (batchSoFar + lineWeight > vehicle.capacity_kg) {
        const err = new Error(
          `Capacity exceeded for ${vehicle.vehicle_name}: ${batchSoFar + lineWeight}kg > ${vehicle.capacity_kg}kg`
        );
        err.statusCode = 422;
        throw err;
      }
      vehicleLoadMap.set(vehicle.id, batchSoFar + lineWeight);
      touchedVehicles.add(vehicle.id);
    }

    const createdDispatches = [];
    const createdTransactions = [];

    for (const line of proposed) {
      // Check duplicate active dispatch
      const dup = db
        .prepare(
          `SELECT id FROM dispatches
           WHERE region_id = ? AND depot_id = ? AND vehicle_id = ? AND resource_type = ?
           AND status IN ('Pending', 'Approved', 'In Transit')`
        )
        .get(line.region_id, line.depot_id, line.vehicle_id, line.resource_type);

      if (dup) {
        const err = new Error(
          `Duplicate active dispatch already exists (#${dup.id}) for ${line.resource_type} on ${line.vehicle_name}`
        );
        err.statusCode = 409;
        throw err;
      }

      // Check & deduct stock atomically
      const resRow = db
        .prepare(
          'SELECT id, quantity_available, unit FROM resources WHERE depot_id = ? AND resource_type = ?'
        )
        .get(line.depot_id, line.resource_type);

      if (!resRow || resRow.quantity_available < line.quantity) {
        const err = new Error(
          `Insufficient stock at ${line.depot_name} for ${line.resource_type}: requested ${line.quantity}, available ${resRow?.quantity_available ?? 0}`
        );
        err.statusCode = 409;
        throw err;
      }

      const balanceBefore = resRow.quantity_available;
      const balanceAfter = balanceBefore - line.quantity;

      const updateRes = db
        .prepare(
          `UPDATE resources
           SET quantity_available = quantity_available - ?, updated_at = datetime('now')
           WHERE id = ? AND quantity_available >= ?`
        )
        .run(line.quantity, resRow.id, line.quantity);

      if (updateRes.changes !== 1) {
        const err = new Error(
          `Concurrent stock update conflict for ${line.resource_type} at ${line.depot_name}`
        );
        err.statusCode = 409;
        throw err;
      }

      // Create dispatch in 'Approved' state (vehicle departure is a separate operation)
      const dispInfo = db
        .prepare(
          `INSERT INTO dispatches (
            run_id, route_id, incident_id, region_id, depot_id, vehicle_id,
            resource_type, quantity, status, approved_by, route_progress_pct
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, 0)`
        )
        .run(
          runId,
          line.route_id || null,
          run.incident_id,
          line.region_id,
          line.depot_id,
          line.vehicle_id,
          line.resource_type,
          line.quantity,
          actor
        );

      const dispatchId = Number(dispInfo.lastInsertRowid);

      const txInfo = db
        .prepare(
          `INSERT INTO inventory_transactions (
            resource_id, depot_id, dispatch_id, run_id, resource_type,
            change_amount, balance_before, balance_after, reason, performed_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          resRow.id,
          line.depot_id,
          dispatchId,
          runId,
          line.resource_type,
          -line.quantity,
          balanceBefore,
          balanceAfter,
          `Approved dispatch execution from swarm run ${runId}`,
          actor
        );

      createdDispatches.push({
        id: dispatchId,
        run_id: runId,
        route_id: line.route_id,
        region_id: line.region_id,
        region_name: line.region_name,
        depot_id: line.depot_id,
        depot_name: line.depot_name,
        vehicle_id: line.vehicle_id,
        vehicle_name: line.vehicle_name,
        resource_type: line.resource_type,
        quantity: line.quantity,
        unit: resRow.unit,
        status: 'Approved',
        approved_by: actor,
      });

      createdTransactions.push({
        id: Number(txInfo.lastInsertRowid),
        resource_id: resRow.id,
        dispatch_id: dispatchId,
        resource_type: line.resource_type,
        change_amount: -line.quantity,
        balance_before: balanceBefore,
        balance_after: balanceAfter,
      });
    }

    // Reserve vehicles in 'Standby' (assigned & loaded at depot, awaiting departure)
    for (const vehicleId of touchedVehicles) {
      reconcileVehicleStatus(db, vehicleId);
    }

    // Mark swarm_run as Approved
    db.prepare(
      `UPDATE swarm_runs
       SET approval_status = 'Approved',
           reviewed_by = ?,
           review_notes = ?,
           reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(actor, notes || 'Approved and executed for dispatch', runId);

    recordAuditLog(db, {
      entityType: 'swarm_run',
      entityId: runId,
      action: 'PROPOSAL_APPROVED_AND_EXECUTED',
      actor,
      previousState: 'Pending Review',
      newState: 'Approved',
      details: {
        notes,
        dispatches_created: createdDispatches.length,
        dispatch_ids: createdDispatches.map((d) => d.id),
      },
    });

    return {
      run_id: runId,
      approval_status: 'Approved',
      reviewed_by: actor,
      dispatches_created: createdDispatches,
      inventory_transactions: createdTransactions,
    };
  });
}

/**
 * Rejects a Swarm Run proposal without modifying inventory, dispatches, or vehicles.
 */
export function rejectSwarmRunProposal(runId, { actor, reason }) {
  const db = getDatabase();

  return runInImmediateTransaction(() => {
    const run = db
      .prepare('SELECT id, approval_status FROM swarm_runs WHERE id = ?')
      .get(runId);

    if (!run) {
      const err = new Error(`Swarm run '${runId}' not found`);
      err.statusCode = 404;
      throw err;
    }

    if (run.approval_status === 'Approved') {
      const err = new Error(`Swarm run '${runId}' was already approved and executed`);
      err.statusCode = 409;
      throw err;
    }

    if (run.approval_status === 'Rejected') {
      const err = new Error(`Swarm run '${runId}' has already been rejected`);
      err.statusCode = 409;
      throw err;
    }

    db.prepare(
      `UPDATE swarm_runs
       SET approval_status = 'Rejected',
           reviewed_by = ?,
           review_notes = ?,
           reviewed_at = datetime('now')
       WHERE id = ?`
    ).run(actor, reason, runId);

    recordAuditLog(db, {
      entityType: 'swarm_run',
      entityId: runId,
      action: 'PROPOSAL_REJECTED',
      actor,
      previousState: 'Pending Review',
      newState: 'Rejected',
      details: { reason },
    });

    return {
      run_id: runId,
      approval_status: 'Rejected',
      reviewed_by: actor,
      review_notes: reason,
    };
  });
}

/**
 * Separates Vehicle Departure from Approval: transitions 'Approved' -> 'In Transit',
 * marks vehicle 'In Transit' with SIMULATED_OSRM telemetry, and activates route.
 */
export function departDispatch(dispatchId, { actor, notes = '' }) {
  const db = getDatabase();

  return runInImmediateTransaction(() => {
    const dispatch = db
      .prepare('SELECT * FROM dispatches WHERE id = ?')
      .get(dispatchId);

    if (!dispatch) {
      const err = new Error(`Dispatch #${dispatchId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (dispatch.status !== 'Approved') {
      const err = new Error(
        `Dispatch #${dispatchId} cannot depart from status '${dispatch.status}' (must be 'Approved')`
      );
      err.statusCode = 409;
      throw err;
    }

    db.prepare(
      `UPDATE dispatches
       SET status = 'In Transit',
           departed_at = datetime('now'),
           route_progress_pct = 0,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(dispatchId);

    const vehicleStatus = reconcileVehicleStatus(db, dispatch.vehicle_id);
    reconcileRouteAndRegion(db, {
      routeId: dispatch.route_id,
      regionId: dispatch.region_id,
    });

    recordAuditLog(db, {
      entityType: 'dispatch',
      entityId: dispatchId,
      action: 'VEHICLE_DEPARTED',
      actor,
      previousState: 'Approved',
      newState: 'In Transit',
      details: { vehicle_id: dispatch.vehicle_id, vehicle_status: vehicleStatus, notes },
    });

    return db.prepare('SELECT * FROM dispatches WHERE id = ?').get(dispatchId);
  });
}

/**
 * Simulates vehicle movement along an OSRM GeoJSON polyline for an 'In Transit' dispatch.
 * Clearly labeled as SIMULATED_OSRM telemetry since real vehicle GPS is unavailable.
 */
export function simulateDispatchMovement(dispatchId, { actor, stepPct = 25 }) {
  const db = getDatabase();

  return runInImmediateTransaction(() => {
    const dispatch = db
      .prepare('SELECT * FROM dispatches WHERE id = ?')
      .get(dispatchId);

    if (!dispatch) {
      const err = new Error(`Dispatch #${dispatchId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (dispatch.status !== 'In Transit') {
      const err = new Error(
        `Cannot simulate movement for dispatch #${dispatchId} in status '${dispatch.status}' (must be 'In Transit')`
      );
      err.statusCode = 409;
      throw err;
    }

    const nextPct = Math.min(100, (dispatch.route_progress_pct || 0) + stepPct);

    // Resolve path from OSRM route_geometry or depot->region fallback coordinates
    let coords = [];
    if (dispatch.route_id) {
      const route = db
        .prepare('SELECT route_geometry FROM routes WHERE id = ?')
        .get(dispatch.route_id);
      const parsedGeom = parseJsonField(route?.route_geometry, null);
      if (parsedGeom?.type === 'LineString' && Array.isArray(parsedGeom.coordinates)) {
        coords = parsedGeom.coordinates; // [lng, lat]
      }
    }

    if (coords.length < 2) {
      const depot = db
        .prepare('SELECT latitude, longitude FROM depots WHERE id = ?')
        .get(dispatch.depot_id);
      const region = db
        .prepare('SELECT latitude, longitude FROM affected_regions WHERE id = ?')
        .get(dispatch.region_id);
      if (depot && region) {
        coords = [
          [depot.longitude, depot.latitude],
          [region.longitude, region.latitude],
        ];
      }
    }

    let newLat = null;
    let newLng = null;

    if (coords.length >= 2) {
      const idx = Math.min(
        coords.length - 1,
        Math.round((nextPct / 100) * (coords.length - 1))
      );
      const [lng, lat] = coords[idx];
      newLat = Number(lat.toFixed(6));
      newLng = Number(lng.toFixed(6));

      db.prepare(
        `UPDATE vehicles
         SET current_latitude = ?, current_longitude = ?, telemetry_mode = 'SIMULATED_OSRM'
         WHERE id = ?`
      ).run(newLat, newLng, dispatch.vehicle_id);
    }

    db.prepare(
      `UPDATE dispatches
       SET route_progress_pct = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextPct, dispatchId);

    recordAuditLog(db, {
      entityType: 'dispatch',
      entityId: dispatchId,
      action: 'SIMULATED_MOVEMENT_STEP',
      actor,
      details: {
        is_simulated: true,
        telemetry_mode: 'SIMULATED_OSRM',
        route_progress_pct: nextPct,
        latitude: newLat,
        longitude: newLng,
      },
    });

    return {
      dispatch_id: dispatchId,
      vehicle_id: dispatch.vehicle_id,
      route_progress_pct: nextPct,
      current_latitude: newLat,
      current_longitude: newLng,
      is_simulated: true,
      telemetry_mode: 'SIMULATED_OSRM',
    };
  });
}

/**
 * Transitions a dispatch across the controlled lifecycle:
 * Approved -> In Transit (via departDispatch) | Cancelled
 * In Transit -> Delivered | Cancelled
 */
export function updateDispatchStatus(dispatchId, { nextStatus, actor, notes = '' }) {
  if (nextStatus === 'In Transit') {
    return departDispatch(dispatchId, { actor, notes });
  }

  const db = getDatabase();

  return runInImmediateTransaction(() => {
    const dispatch = db
      .prepare('SELECT * FROM dispatches WHERE id = ?')
      .get(dispatchId);

    if (!dispatch) {
      const err = new Error(`Dispatch #${dispatchId} not found`);
      err.statusCode = 404;
      throw err;
    }

    if (nextStatus === 'Delivered') {
      if (dispatch.status !== 'In Transit') {
        const err = new Error(
          `Dispatch #${dispatchId} cannot be marked Delivered from status '${dispatch.status}' (must depart to 'In Transit' first)`
        );
        err.statusCode = 409;
        throw err;
      }

      const region = db
        .prepare('SELECT latitude, longitude FROM affected_regions WHERE id = ?')
        .get(dispatch.region_id);

      if (region) {
        db.prepare(
          `UPDATE vehicles
           SET current_latitude = ?, current_longitude = ?
           WHERE id = ?`
        ).run(region.latitude, region.longitude, dispatch.vehicle_id);
      }

      db.prepare(
        `UPDATE dispatches
         SET status = 'Delivered',
             route_progress_pct = 100,
             delivered_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(dispatchId);

      const vehicleStatus = reconcileVehicleStatus(db, dispatch.vehicle_id);
      reconcileRouteAndRegion(db, {
        routeId: dispatch.route_id,
        regionId: dispatch.region_id,
      });

      recordAuditLog(db, {
        entityType: 'dispatch',
        entityId: dispatchId,
        action: 'DISPATCH_DELIVERED',
        actor,
        previousState: 'In Transit',
        newState: 'Delivered',
        details: { vehicle_id: dispatch.vehicle_id, vehicle_status: vehicleStatus, notes },
      });

      return db.prepare('SELECT * FROM dispatches WHERE id = ?').get(dispatchId);
    }

    if (nextStatus === 'Cancelled') {
      if (!['Approved', 'In Transit'].includes(dispatch.status)) {
        const err = new Error(
          `Dispatch #${dispatchId} cannot be cancelled from status '${dispatch.status}'`
        );
        err.statusCode = 409;
        throw err;
      }

      const previousStatus = dispatch.status;

      // Restore deducted stock atomically
      const resRow = db
        .prepare(
          'SELECT id, quantity_available FROM resources WHERE depot_id = ? AND resource_type = ?'
        )
        .get(dispatch.depot_id, dispatch.resource_type);

      if (resRow) {
        const balanceBefore = resRow.quantity_available;
        const balanceAfter = balanceBefore + dispatch.quantity;

        db.prepare(
          `UPDATE resources
           SET quantity_available = quantity_available + ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(dispatch.quantity, resRow.id);

        db.prepare(
          `INSERT INTO inventory_transactions (
            resource_id, depot_id, dispatch_id, run_id, resource_type,
            change_amount, balance_before, balance_after, reason, performed_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          resRow.id,
          dispatch.depot_id,
          dispatchId,
          dispatch.run_id,
          dispatch.resource_type,
          dispatch.quantity,
          balanceBefore,
          balanceAfter,
          `Stock restored due to dispatch #${dispatchId} cancellation`,
          actor
        );
      }

      db.prepare(
        `UPDATE dispatches
         SET status = 'Cancelled', updated_at = datetime('now')
         WHERE id = ?`
      ).run(dispatchId);

      const vehicleStatus = reconcileVehicleStatus(db, dispatch.vehicle_id);
      reconcileRouteAndRegion(db, {
        routeId: dispatch.route_id,
        regionId: dispatch.region_id,
      });

      recordAuditLog(db, {
        entityType: 'dispatch',
        entityId: dispatchId,
        action: 'DISPATCH_CANCELLED',
        actor,
        previousState: previousStatus,
        newState: 'Cancelled',
        details: {
          restored_quantity: dispatch.quantity,
          resource_type: dispatch.resource_type,
          vehicle_status: vehicleStatus,
          notes,
        },
      });

      return db.prepare('SELECT * FROM dispatches WHERE id = ?').get(dispatchId);
    }

    const err = new Error(`Unsupported target status '${nextStatus}'`);
    err.statusCode = 400;
    throw err;
  });
}

export function listInventoryTransactions(limit = 50) {
  const db = getDatabase();
  return db
    .prepare(
      `SELECT it.id, it.resource_id, it.depot_id, d.depot_name,
              it.dispatch_id, it.run_id, it.resource_type,
              it.change_amount, it.balance_before, it.balance_after,
              it.reason, it.performed_by, it.created_at
       FROM inventory_transactions it
       JOIN depots d ON d.id = it.depot_id
       ORDER BY datetime(it.created_at) DESC, it.id DESC
       LIMIT ?`
    )
    .all(limit);
}

export function listAuditLogs({ limit = 50, entityType } = {}) {
  const db = getDatabase();
  const rows = entityType
    ? db
        .prepare(
          `SELECT id, entity_type, entity_id, action, actor, details,
                  previous_state, new_state, created_at
           FROM audit_logs
           WHERE entity_type = ?
           ORDER BY datetime(created_at) DESC, id DESC
           LIMIT ?`
        )
        .all(entityType, limit)
    : db
        .prepare(
          `SELECT id, entity_type, entity_id, action, actor, details,
                  previous_state, new_state, created_at
           FROM audit_logs
           ORDER BY datetime(created_at) DESC, id DESC
           LIMIT ?`
        )
        .all(limit);

  return rows.map((row) => ({
    ...row,
    details: parseJsonField(row.details, null),
  }));
}
