import { env } from './config/env.js';
import { createApp } from './app.js';
import { initializeSchema, testDatabaseConnection, closeDatabase } from './db/database.js';
import { recoverInterruptedSwarmRuns } from './agents/orchestrator.js';
import { ensureDefaultUsers } from './services/authService.js';

const app = createApp();

// Initialize SQLite schema, default auth accounts, recover stale runs, and verify connectivity
initializeSchema();
ensureDefaultUsers();
recoverInterruptedSwarmRuns();
const dbCheck = testDatabaseConnection();
console.log(
  `[DB] Connected (${dbCheck.driver}, SQLite ${dbCheck.sqliteVersion}, FK=${dbCheck.foreignKeysEnabled}) at ${dbCheck.dbPath}`
);

const server = app.listen(env.PORT, () => {
  console.log(`[SERVER] ResQFlow AI Backend listening on http://localhost:${env.PORT}`);
});

function shutdown(signal) {
  console.log(`[SERVER] ${signal} received. Closing server and database...`);
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
