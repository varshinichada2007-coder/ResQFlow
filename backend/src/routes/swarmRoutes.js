import { Router } from 'express';
import {
  getRecentSwarmRuns,
  getSwarmLogs,
  getSwarmResults,
  getSwarmStatus,
  triggerSwarmRun,
} from '../controllers/swarmController.js';

const router = Router();

router.post('/swarm/run', triggerSwarmRun);
router.get('/swarm/runs', getRecentSwarmRuns);
router.get('/swarm/status/:runId', getSwarmStatus);
router.get('/swarm/logs/:runId', getSwarmLogs);
router.get('/swarm/results/:runId', getSwarmResults);

export default router;
