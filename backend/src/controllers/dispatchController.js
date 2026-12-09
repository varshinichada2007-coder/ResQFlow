import {
  approveAndExecuteSwarmRun,
  listAuditLogs,
  listInventoryTransactions,
  rejectSwarmRunProposal,
  simulateDispatchMovement,
  updateDispatchStatus,
  departDispatch,
} from '../services/dispatchExecutionService.js';
import { resetDemoScenario } from '../db/resetDemo.js';
import { createValidationError } from '../utils/jsonHelper.js';
import {
  approveSwarmProposalSchema,
  dispatchStatusUpdateSchema,
  historyQuerySchema,
  rejectSwarmProposalSchema,
  simulateMovementSchema,
} from '../validators/operationsValidators.js';
import { runIdParamsSchema } from '../validators/swarmValidators.js';
import { z } from 'zod';

const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

/**
 * POST /api/swarm/:runId/approve
 * Requires authenticated admin. Never trusts actor identity from request body.
 */
export function approveSwarmProposal(req, res, next) {
  try {
    const paramsParsed = runIdParamsSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return next(createValidationError(paramsParsed.error));
    }

    const bodyParsed = approveSwarmProposalSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return next(createValidationError(bodyParsed.error));
    }

    const result = approveAndExecuteSwarmRun(paramsParsed.data.runId, {
      actor: req.user.username,
      notes: bodyParsed.data.notes,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/swarm/:runId/reject
 * Requires authenticated admin.
 */
export function rejectSwarmProposal(req, res, next) {
  try {
    const paramsParsed = runIdParamsSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return next(createValidationError(paramsParsed.error));
    }

    const bodyParsed = rejectSwarmProposalSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return next(createValidationError(bodyParsed.error));
    }

    const result = rejectSwarmRunProposal(paramsParsed.data.runId, {
      actor: req.user.username,
      reason: bodyParsed.data.reason,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/dispatches/:id/depart
 * Separate vehicle departure action ('Approved' -> 'In Transit').
 */
export function departDispatchAction(req, res, next) {
  try {
    const paramsParsed = idParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return next(createValidationError(paramsParsed.error));
    }

    const result = departDispatch(paramsParsed.data.id, {
      actor: req.user.username,
      notes: req.body?.notes || '',
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/dispatches/:id/simulate-step
 * Advances simulated OSRM polyline movement for an 'In Transit' dispatch.
 */
export function simulateDispatchStep(req, res, next) {
  try {
    const paramsParsed = idParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return next(createValidationError(paramsParsed.error));
    }

    const bodyParsed = simulateMovementSchema.safeParse(req.body || {});
    if (!bodyParsed.success) {
      return next(createValidationError(bodyParsed.error));
    }

    const result = simulateDispatchMovement(paramsParsed.data.id, {
      actor: req.user.username,
      stepPct: bodyParsed.data.step_pct,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/dispatches/:id/status
 */
export function patchDispatchStatus(req, res, next) {
  try {
    const paramsParsed = idParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return next(createValidationError(paramsParsed.error));
    }

    const bodyParsed = dispatchStatusUpdateSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return next(createValidationError(bodyParsed.error));
    }

    const result = updateDispatchStatus(paramsParsed.data.id, {
      nextStatus: bodyParsed.data.status,
      actor: req.user.username,
      notes: bodyParsed.data.notes,
    });

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/inventory/transactions
 */
export function getInventoryTransactions(req, res, next) {
  try {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const rows = listInventoryTransactions(parsed.data.limit);
    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/audit-logs
 */
export function getAuditLogs(req, res, next) {
  try {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const rows = listAuditLogs({
      limit: parsed.data.limit,
      entityType: parsed.data.entity_type,
    });
    res.status(200).json({
      success: true,
      count: rows.length,
      data: rows,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/demo/reset
 * Admin-only endpoint (disabled in NODE_ENV=production) to restore the reproducible flood scenario.
 */
export function resetDemoEndpoint(req, res, next) {
  try {
    const result = resetDemoScenario({ actor: req.user.username });
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}
