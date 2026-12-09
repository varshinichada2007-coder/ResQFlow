import { Router } from 'express';
import { testDatabaseConnection } from '../db/database.js';
import { env } from '../config/env.js';

const router = Router();

/**
 * GET /api/health
 * Returns API status, uptime, and live SQLite connectivity details.
 */
router.get('/health', (_req, res, next) => {
  try {
    const dbStatus = testDatabaseConnection();

    res.status(200).json({
      success: true,
      service: 'ResQFlow AI Backend',
      status: dbStatus.connected ? 'healthy' : 'degraded',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database: {
        connected: dbStatus.connected,
        driver: dbStatus.driver,
        sqliteVersion: dbStatus.sqliteVersion,
        foreignKeysEnabled: dbStatus.foreignKeysEnabled,
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
