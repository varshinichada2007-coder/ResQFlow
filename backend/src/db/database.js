import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let dbInstance = null;
let activeDriver = null;
let schemaInitialized = false;

/**
 * Ensures the parent directory for the SQLite database file exists.
 */
function ensureDbDirectory(dbPath) {
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Initializes SQLite connection using better-sqlite3, falling back to
 * Node.js built-in node:sqlite if native bindings are unavailable on Node 24.
 */
export function getDatabase() {
  if (dbInstance) {
    return dbInstance;
  }

  ensureDbDirectory(env.RESOLVED_DB_PATH);

  try {
    const BetterSqlite3 = require('better-sqlite3');
    const db = new BetterSqlite3(env.RESOLVED_DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    dbInstance = db;
    activeDriver = 'better-sqlite3';
    return dbInstance;
  } catch (betterSqliteError) {
    console.warn(
      `[DB] better-sqlite3 unavailable (${betterSqliteError.message}). Falling back to node:sqlite.`
    );
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(env.RESOLVED_DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');

    db.pragma = (statement) => db.exec(`PRAGMA ${statement};`);
    db.transaction = (fn) => (...args) => {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const result = fn(...args);
        db.exec('COMMIT;');
        return result;
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    };
    dbInstance = db;
    activeDriver = 'node:sqlite';
    return dbInstance;
  }
}

function ensureColumn(db, tableName, columnName, columnDef) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  if (!columns.some((col) => col.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef};`);
  }
}

/**
 * Applies schema.sql idempotently so all tables, constraints, and indexes exist.
 */
export function initializeSchema() {
  const db = getDatabase();
  if (schemaInitialized) {
    return;
  }

  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  // Idempotent column migrations preserving existing Phase 2-4 data
  ensureColumn(db, 'agent_logs', 'run_id', 'TEXT REFERENCES swarm_runs(id) ON DELETE CASCADE');
  ensureColumn(db, 'vehicles', 'telemetry_mode', "TEXT NOT NULL DEFAULT 'STATIC_BASE'");

  ensureColumn(db, 'dispatches', 'run_id', 'TEXT');
  ensureColumn(db, 'dispatches', 'route_id', 'INTEGER');
  ensureColumn(db, 'dispatches', 'approved_by', 'TEXT');
  ensureColumn(db, 'dispatches', 'route_progress_pct', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn(db, 'dispatches', 'departed_at', 'TEXT');
  ensureColumn(db, 'dispatches', 'delivered_at', 'TEXT');

  ensureColumn(
    db,
    'swarm_runs',
    'approval_status',
    "TEXT NOT NULL DEFAULT 'Pending Review'"
  );
  ensureColumn(db, 'swarm_runs', 'reviewed_by', 'TEXT');
  ensureColumn(db, 'swarm_runs', 'review_notes', 'TEXT');
  ensureColumn(db, 'swarm_runs', 'reviewed_at', 'TEXT');

  db.exec('CREATE INDEX IF NOT EXISTS idx_agent_logs_run ON agent_logs(run_id);');

  schemaInitialized = true;
}

/**
 * Executes a callback inside an atomic SQLite transaction.
 */
export function runInTransaction(fn) {
  const db = getDatabase();
  const tx = db.transaction(fn);
  return tx();
}

/**
 * Executes a callback inside an immediate-lock SQLite transaction to prevent
 * concurrent read-modify-write race conditions on inventory and approvals.
 */
export function runInImmediateTransaction(fn) {
  const db = getDatabase();
  const tx = db.transaction(fn);
  if (typeof tx.immediate === 'function') {
    return tx.immediate();
  }
  return tx();
}

/**
 * Executes a lightweight verification query to confirm SQLite read/write health.
 */
export function testDatabaseConnection() {
  const db = getDatabase();
  const row = db
    .prepare("SELECT 1 AS ok, sqlite_version() AS version, datetime('now') AS server_time")
    .get();
  const fkRow = db.prepare('PRAGMA foreign_keys').get();
  const foreignKeysEnabled =
    fkRow?.foreign_keys === 1 || Object.values(fkRow || {})[0] === 1;

  return {
    connected: row?.ok === 1,
    driver: activeDriver,
    sqliteVersion: row?.version || 'unknown',
    foreignKeysEnabled,
    dbPath: env.RESOLVED_DB_PATH,
    serverTime: row?.server_time || null,
  };
}

export function closeDatabase() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    activeDriver = null;
    schemaInitialized = false;
  }
}
