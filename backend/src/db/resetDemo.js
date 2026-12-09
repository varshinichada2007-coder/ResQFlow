import { env } from '../config/env.js';
import { getDatabase, initializeSchema, runInImmediateTransaction } from './database.js';
import { seedDatabase } from './seed.js';

/**
 * Atomically resets operational tables to the clean simulated flood-disaster baseline.
 * Blocked in production environments unless explicitly overridden via CLI.
 */
export function resetDemoScenario({ actor = 'cli', allowInProduction = false } = {}) {
  if (env.NODE_ENV === 'production' && !allowInProduction) {
    const err = new Error('Demo scenario reset is disabled in production mode');
    err.statusCode = 403;
    throw err;
  }

  initializeSchema();
  const db = getDatabase();

  runInImmediateTransaction(() => {
    // Clear dependent operational records in FK-safe order
    db.prepare('DELETE FROM inventory_transactions').run();
    db.prepare('DELETE FROM audit_logs').run();
    db.prepare('DELETE FROM dispatches').run();
    db.prepare('DELETE FROM routes').run();
    db.prepare('DELETE FROM agent_logs').run();
    db.prepare('DELETE FROM swarm_runs').run();
    db.prepare('DELETE FROM affected_regions').run();
    db.prepare('DELETE FROM incidents').run();
    db.prepare('DELETE FROM resources').run();
    db.prepare('DELETE FROM depots').run();
    db.prepare('DELETE FROM vehicles').run();

    // Reset autoincrement counters so seeded IDs remain predictable (1..N)
    db.prepare(
      `DELETE FROM sqlite_sequence WHERE name IN (
        'incidents','affected_regions','depots','resources','vehicles',
        'routes','dispatches','agent_logs','inventory_transactions','audit_logs'
      )`
    ).run();
  });

  const seeded = seedDatabase();

  db.prepare(
    `INSERT INTO audit_logs (entity_type, entity_id, action, actor, new_state, details)
     VALUES ('system', 'demo_baseline', 'DEMO_SCENARIO_RESET', ?, 'Seeded Baseline', ?)`
  ).run(actor, JSON.stringify({ totals: seeded.totals }));

  return seeded;
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  const result = resetDemoScenario({ actor: 'cli', allowInProduction: false });
  console.log('[DEMO RESET] Clean simulated flood scenario restored:', JSON.stringify(result.totals));
}
