import { Router } from 'express';
import {
  approveSwarmProposal,
  departDispatchAction,
  getAuditLogs,
  getInventoryTransactions,
  patchDispatchStatus,
  rejectSwarmProposal,
  resetDemoEndpoint,
  simulateDispatchStep,
} from '../controllers/dispatchController.js';
import { requireAuth, requireRole } from '../middleware/authMiddleware.js';

const router = Router();

router.post('/swarm/:runId/approve', requireAuth, requireRole('admin'), approveSwarmProposal);
router.post('/swarm/:runId/reject', requireAuth, requireRole('admin'), rejectSwarmProposal);

router.post('/dispatches/:id/depart', requireAuth, requireRole('admin'), departDispatchAction);
router.post('/dispatches/:id/simulate-step', requireAuth, requireRole('admin'), simulateDispatchStep);
router.patch('/dispatches/:id/status', requireAuth, requireRole('admin'), patchDispatchStatus);

router.post('/demo/reset', requireAuth, requireRole('admin'), resetDemoEndpoint);

router.get('/inventory/transactions', getInventoryTransactions);
router.get('/audit-logs', getAuditLogs);

export default router;
