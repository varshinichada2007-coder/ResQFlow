import { Router } from 'express';
import {
  listAgentLogs,
  listDepots,
  listDispatches,
  listRegions,
  listResources,
  listRoutes,
  listVehicles,
} from '../controllers/operationsController.js';

const router = Router();

router.get('/regions', listRegions);
router.get('/depots', listDepots);
router.get('/resources', listResources);
router.get('/vehicles', listVehicles);
router.get('/routes', listRoutes);
router.get('/dispatches', listDispatches);
router.get('/agents/logs', listAgentLogs);

export default router;
