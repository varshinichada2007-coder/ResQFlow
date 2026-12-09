import {
  getSwarmRunLogs,
  getSwarmRunResults,
  getSwarmRunStatus,
  listSwarmRuns,
  runSwarmForIncident,
} from '../agents/orchestrator.js';
import { createValidationError } from '../utils/jsonHelper.js';
import {
  runIdParamsSchema,
  runSwarmSchema,
  swarmRunsQuerySchema,
} from '../validators/swarmValidators.js';

/**
 * POST /api/swarm/run
 */
export async function triggerSwarmRun(req, res, next) {
  try {
    const parsed = runSwarmSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const result = await runSwarmForIncident(parsed.data.incident_id);
    const statusCode = result.status === 'Failed' ? 502 : 200;

    res.status(statusCode).json({
      success: result.status === 'Completed',
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/swarm/runs
 */
export function getRecentSwarmRuns(req, res, next) {
  try {
    const parsed = swarmRunsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const runs = listSwarmRuns(parsed.data.limit);
    res.status(200).json({
      success: true,
      count: runs.length,
      data: runs,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/swarm/status/:runId
 */
export function getSwarmStatus(req, res, next) {
  try {
    const parsed = runIdParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const status = getSwarmRunStatus(parsed.data.runId);
    if (!status) {
      const err = new Error(`Swarm run '${parsed.data.runId}' not found`);
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      success: true,
      data: status,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/swarm/logs/:runId
 */
export function getSwarmLogs(req, res, next) {
  try {
    const parsed = runIdParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const logs = getSwarmRunLogs(parsed.data.runId);
    if (!logs) {
      const err = new Error(`Swarm run '${parsed.data.runId}' not found`);
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      success: true,
      count: logs.length,
      data: logs,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/swarm/results/:runId
 */
export function getSwarmResults(req, res, next) {
  try {
    const parsed = runIdParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const results = getSwarmRunResults(parsed.data.runId);
    if (!results) {
      const err = new Error(`Swarm run '${parsed.data.runId}' not found`);
      err.statusCode = 404;
      return next(err);
    }

    res.status(200).json({
      success: true,
      data: results,
    });
  } catch (error) {
    next(error);
  }
}
