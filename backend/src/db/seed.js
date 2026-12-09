import { getDatabase, initializeSchema, runInTransaction } from './database.js';
import { ensureDefaultUsers } from '../services/authService.js';

/**
 * Simulated baseline dataset for ResQFlow AI Phase 2.
 * All records are marked as simulated and inserted idempotently.
 */
export const SIMULATED_INCIDENT = {
  title: 'Yamuna Monsoon Flash Flood (Simulated)',
  disaster_type: 'Flood',
  description:
    '[SIMULATED DATA] Rapid upstream reservoir discharge causing embankment overflow across three priority sectors.',
  severity: 'Critical',
  status: 'Active',
};

export const SIMULATED_REGIONS = [
  {
    region_name: 'Region A — Yamuna Floodplain North (Simulated)',
    latitude: 28.6519,
    longitude: 77.2412,
    affected_population: 1200,
    urgency_score: 95,
    vulnerability_score: 90,
    required_supplies: [
      { resource_type: 'Drinking water', quantity: 3600, unit: 'liters' },
      { resource_type: 'Medicine', quantity: 400, unit: 'kits' },
    ],
    status: 'Awaiting Supply',
  },
  {
    region_name: 'Region B — East Bank Relief Sector (Simulated)',
    latitude: 28.6279,
    longitude: 77.3149,
    affected_population: 600,
    urgency_score: 82,
    vulnerability_score: 76,
    required_supplies: [
      { resource_type: 'Food', quantity: 1200, unit: 'kg' },
      { resource_type: 'Drinking water', quantity: 1800, unit: 'liters' },
    ],
    status: 'Awaiting Supply',
  },
  {
    region_name: 'Region C — South Canal Perimeter (Simulated)',
    latitude: 28.5355,
    longitude: 77.2632,
    affected_population: 300,
    urgency_score: 64,
    vulnerability_score: 58,
    required_supplies: [
      { resource_type: 'Food', quantity: 600, unit: 'kg' },
      { resource_type: 'Emergency kits', quantity: 150, unit: 'kits' },
    ],
    status: 'Active',
  },
];

export const SIMULATED_DEPOTS = [
  {
    depot_name: 'Central Depot',
    address: 'Pragati Logistics Complex, Sector 1, Central NCR (Simulated)',
    latitude: 28.6167,
    longitude: 77.2425,
    status: 'Operational',
    resources: [
      { resource_type: 'Drinking water', quantity_available: 6000, unit: 'liters' },
      { resource_type: 'Food', quantity_available: 2800, unit: 'kg' },
      { resource_type: 'Medicine', quantity_available: 650, unit: 'kits' },
      { resource_type: 'Emergency kits', quantity_available: 320, unit: 'kits' },
    ],
  },
  {
    depot_name: 'East Depot',
    address: 'Patparganj Industrial Staging Yard, East NCR (Simulated)',
    latitude: 28.6345,
    longitude: 77.3052,
    status: 'Operational',
    resources: [
      { resource_type: 'Drinking water', quantity_available: 3500, unit: 'liters' },
      { resource_type: 'Food', quantity_available: 2100, unit: 'kg' },
      { resource_type: 'Medicine', quantity_available: 280, unit: 'kits' },
      { resource_type: 'Emergency kits', quantity_available: 240, unit: 'kits' },
    ],
  },
  {
    depot_name: 'South Depot',
    address: 'Mehrauli Tactical Staging Hub, South NCR (Simulated)',
    latitude: 28.5245,
    longitude: 77.1855,
    status: 'Operational',
    resources: [
      { resource_type: 'Drinking water', quantity_available: 2500, unit: 'liters' },
      { resource_type: 'Food', quantity_available: 1500, unit: 'kg' },
      { resource_type: 'Medicine', quantity_available: 420, unit: 'kits' },
      { resource_type: 'Emergency kits', quantity_available: 180, unit: 'kits' },
    ],
  },
];

export const SIMULATED_VEHICLES = [
  {
    vehicle_name: 'RESQ-TRK-01',
    vehicle_type: 'Heavy Relief Truck',
    capacity_kg: 5000,
    status: 'Available',
    current_latitude: 28.6152,
    current_longitude: 77.2391,
  },
  {
    vehicle_name: 'RESQ-VAN-02',
    vehicle_type: 'Rapid Medical Van',
    capacity_kg: 1500,
    status: 'Available',
    current_latitude: 28.6318,
    current_longitude: 77.3014,
  },
  {
    vehicle_name: 'RESQ-UTL-03',
    vehicle_type: 'All-Terrain Utility Carrier',
    capacity_kg: 2500,
    status: 'Standby',
    current_latitude: 28.528,
    current_longitude: 77.1912,
  },
  {
    vehicle_name: 'RESQ-TRK-04',
    vehicle_type: 'Medium Logistics Carrier',
    capacity_kg: 3500,
    status: 'Maintenance',
    current_latitude: 28.5895,
    current_longitude: 77.218,
  },
];

/**
 * Idempotently seeds simulated baseline data without duplicating records.
 * Does not create automatic dispatch assignments.
 */
export function seedDatabase() {
  initializeSchema();
  const db = getDatabase();

  return runInTransaction(() => {
    // 1. Seed Incident (lookup by title + disaster_type for idempotency)
    let incident = db
      .prepare('SELECT id FROM incidents WHERE title = ? AND disaster_type = ?')
      .get(SIMULATED_INCIDENT.title, SIMULATED_INCIDENT.disaster_type);

    let incidentCreated = false;
    if (!incident) {
      const insertIncident = db.prepare(`
        INSERT INTO incidents (title, disaster_type, description, severity, status)
        VALUES (?, ?, ?, ?, ?)
      `);
      const info = insertIncident.run(
        SIMULATED_INCIDENT.title,
        SIMULATED_INCIDENT.disaster_type,
        SIMULATED_INCIDENT.description,
        SIMULATED_INCIDENT.severity,
        SIMULATED_INCIDENT.status
      );
      incident = { id: Number(info.lastInsertRowid) };
      incidentCreated = true;
    }

    // 2. Seed Affected Regions (UNIQUE(incident_id, region_name))
    const insertRegion = db.prepare(`
      INSERT OR IGNORE INTO affected_regions (
        incident_id, region_name, latitude, longitude,
        affected_population, urgency_score, vulnerability_score,
        required_supplies, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    let regionsInserted = 0;
    for (const region of SIMULATED_REGIONS) {
      const info = insertRegion.run(
        incident.id,
        region.region_name,
        region.latitude,
        region.longitude,
        region.affected_population,
        region.urgency_score,
        region.vulnerability_score,
        JSON.stringify(region.required_supplies),
        region.status
      );
      regionsInserted += info.changes;
    }

    // 3. Seed Depots & Resources (UNIQUE(depot_name) & UNIQUE(depot_id, resource_type))
    const insertDepot = db.prepare(`
      INSERT OR IGNORE INTO depots (depot_name, address, latitude, longitude, status)
      VALUES (?, ?, ?, ?, ?)
    `);
    const selectDepot = db.prepare('SELECT id FROM depots WHERE depot_name = ?');
    const insertResource = db.prepare(`
      INSERT OR IGNORE INTO resources (depot_id, resource_type, quantity_available, unit)
      VALUES (?, ?, ?, ?)
    `);

    let depotsInserted = 0;
    let resourcesInserted = 0;

    for (const depot of SIMULATED_DEPOTS) {
      const depotInfo = insertDepot.run(
        depot.depot_name,
        depot.address,
        depot.latitude,
        depot.longitude,
        depot.status
      );
      depotsInserted += depotInfo.changes;

      const depotRow = selectDepot.get(depot.depot_name);
      for (const resItem of depot.resources) {
        const resInfo = insertResource.run(
          depotRow.id,
          resItem.resource_type,
          resItem.quantity_available,
          resItem.unit
        );
        resourcesInserted += resInfo.changes;
      }
    }

    // 4. Seed Vehicles (UNIQUE(vehicle_name))
    const insertVehicle = db.prepare(`
      INSERT OR IGNORE INTO vehicles (
        vehicle_name, vehicle_type, capacity_kg, status,
        current_latitude, current_longitude
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    let vehiclesInserted = 0;
    for (const vehicle of SIMULATED_VEHICLES) {
      const info = insertVehicle.run(
        vehicle.vehicle_name,
        vehicle.vehicle_type,
        vehicle.capacity_kg,
        vehicle.status,
        vehicle.current_latitude,
        vehicle.current_longitude
      );
      vehiclesInserted += info.changes;
    }

    // 5. Seed default demo RBAC accounts (admin + viewer) idempotently
    const usersInserted = ensureDefaultUsers();

    // Return live counts alongside newly inserted counts
    const counts = {
      incidents: db.prepare('SELECT COUNT(*) AS count FROM incidents').get().count,
      affected_regions: db.prepare('SELECT COUNT(*) AS count FROM affected_regions').get().count,
      depots: db.prepare('SELECT COUNT(*) AS count FROM depots').get().count,
      resources: db.prepare('SELECT COUNT(*) AS count FROM resources').get().count,
      vehicles: db.prepare('SELECT COUNT(*) AS count FROM vehicles').get().count,
      users: db.prepare('SELECT COUNT(*) AS count FROM users').get().count,
      routes: db.prepare('SELECT COUNT(*) AS count FROM routes').get().count,
      dispatches: db.prepare('SELECT COUNT(*) AS count FROM dispatches').get().count,
      agent_logs: db.prepare('SELECT COUNT(*) AS count FROM agent_logs').get().count,
    };

    return {
      inserted: {
        incidents: incidentCreated ? 1 : 0,
        affected_regions: regionsInserted,
        depots: depotsInserted,
        resources: resourcesInserted,
        vehicles: vehiclesInserted,
        users: usersInserted,
      },
      totals: counts,
    };
  });
}

// Allow direct execution via `node src/db/seed.js`
const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const result = seedDatabase();
  console.log('[SEED] Simulated baseline seed completed:', JSON.stringify(result, null, 2));
}
