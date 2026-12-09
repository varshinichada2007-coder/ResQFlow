-- ResQFlow AI SQLite Schema (Phase 2)
-- Foreign key constraints must be enabled per connection via PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  disaster_type TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Critical', 'High', 'Moderate', 'Low')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Monitoring', 'Contained', 'Resolved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS affected_regions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id INTEGER NOT NULL,
  region_name TEXT NOT NULL,
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  affected_population INTEGER NOT NULL CHECK (affected_population >= 0),
  urgency_score INTEGER NOT NULL DEFAULT 50 CHECK (urgency_score BETWEEN 0 AND 100),
  vulnerability_score INTEGER NOT NULL DEFAULT 50 CHECK (vulnerability_score BETWEEN 0 AND 100),
  required_supplies TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Awaiting Supply', 'In Relief', 'Stabilized')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  UNIQUE (incident_id, region_name)
);

CREATE TABLE IF NOT EXISTS depots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  depot_name TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  status TEXT NOT NULL DEFAULT 'Operational' CHECK (status IN ('Operational', 'Limited', 'Offline'))
);

CREATE TABLE IF NOT EXISTS resources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  depot_id INTEGER NOT NULL,
  resource_type TEXT NOT NULL,
  quantity_available INTEGER NOT NULL CHECK (quantity_available >= 0),
  unit TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (depot_id) REFERENCES depots(id) ON DELETE CASCADE,
  UNIQUE (depot_id, resource_type)
);

CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_name TEXT NOT NULL UNIQUE,
  vehicle_type TEXT NOT NULL,
  capacity_kg INTEGER NOT NULL CHECK (capacity_kg > 0),
  status TEXT NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'In Transit', 'Standby', 'Maintenance')),
  current_latitude REAL NOT NULL CHECK (current_latitude BETWEEN -90 AND 90),
  current_longitude REAL NOT NULL CHECK (current_longitude BETWEEN -180 AND 180),
  telemetry_mode TEXT NOT NULL DEFAULT 'STATIC_BASE'
);

CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  depot_id INTEGER NOT NULL,
  region_id INTEGER NOT NULL,
  distance_km REAL NOT NULL CHECK (distance_km >= 0),
  duration_minutes REAL NOT NULL CHECK (duration_minutes >= 0),
  route_status TEXT NOT NULL DEFAULT 'Planned' CHECK (route_status IN ('Planned', 'Active', 'Blocked', 'Completed')),
  route_geometry TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (depot_id) REFERENCES depots(id) ON DELETE CASCADE,
  FOREIGN KEY (region_id) REFERENCES affected_regions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS dispatches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  route_id INTEGER,
  incident_id INTEGER NOT NULL,
  region_id INTEGER NOT NULL,
  depot_id INTEGER NOT NULL,
  vehicle_id INTEGER NOT NULL,
  resource_type TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'In Transit', 'Delivered', 'Cancelled')),
  approved_by TEXT,
  route_progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (route_progress_pct BETWEEN 0 AND 100),
  departed_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  FOREIGN KEY (region_id) REFERENCES affected_regions(id) ON DELETE CASCADE,
  FOREIGN KEY (depot_id) REFERENCES depots(id) ON DELETE RESTRICT,
  FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS swarm_runs (
  id TEXT PRIMARY KEY,
  incident_id INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Running', 'Completed', 'Failed', 'Interrupted')),
  approval_status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (approval_status IN ('Pending Review', 'Approved', 'Rejected')),
  reviewed_by TEXT,
  review_notes TEXT,
  reviewed_at TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  total_execution_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_execution_time_ms >= 0),
  final_result TEXT,
  error_message TEXT,
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  resource_id INTEGER NOT NULL,
  depot_id INTEGER NOT NULL,
  dispatch_id INTEGER,
  run_id TEXT,
  resource_type TEXT NOT NULL,
  change_amount INTEGER NOT NULL CHECK (change_amount != 0),
  balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  reason TEXT NOT NULL,
  performed_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE,
  FOREIGN KEY (depot_id) REFERENCES depots(id) ON DELETE CASCADE,
  FOREIGN KEY (dispatch_id) REFERENCES dispatches(id) ON DELETE SET NULL,
  FOREIGN KEY (run_id) REFERENCES swarm_runs(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details TEXT,
  previous_state TEXT,
  new_state TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS agent_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  agent_name TEXT NOT NULL,
  task TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Success', 'Warning', 'Failed', 'Skipped')),
  input_data TEXT,
  output_data TEXT,
  execution_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (execution_time_ms >= 0),
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (run_id) REFERENCES swarm_runs(id) ON DELETE CASCADE
);

-- Indexes for common tactical queries
CREATE INDEX IF NOT EXISTS idx_incidents_status_severity ON incidents(status, severity);
CREATE INDEX IF NOT EXISTS idx_regions_incident ON affected_regions(incident_id);
CREATE INDEX IF NOT EXISTS idx_regions_urgency ON affected_regions(urgency_score DESC);
CREATE INDEX IF NOT EXISTS idx_resources_depot_type ON resources(depot_id, resource_type);
CREATE INDEX IF NOT EXISTS idx_vehicles_status ON vehicles(status);
CREATE INDEX IF NOT EXISTS idx_routes_depot_region ON routes(depot_id, region_id);
CREATE INDEX IF NOT EXISTS idx_dispatches_status ON dispatches(status);
CREATE INDEX IF NOT EXISTS idx_dispatches_region ON dispatches(region_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_dispatches_unique_active
  ON dispatches(region_id, depot_id, vehicle_id, resource_type)
  WHERE status IN ('Pending', 'Approved', 'In Transit');
CREATE INDEX IF NOT EXISTS idx_swarm_runs_incident ON swarm_runs(incident_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_swarm_runs_status ON swarm_runs(status);
CREATE INDEX IF NOT EXISTS idx_agent_logs_created ON agent_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_logs_agent ON agent_logs(agent_name);
CREATE INDEX IF NOT EXISTS idx_inventory_tx_created ON inventory_transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_tx_dispatch ON inventory_transactions(dispatch_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
