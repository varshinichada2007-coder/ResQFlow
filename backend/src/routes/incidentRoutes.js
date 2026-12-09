import { Router } from 'express';
import { createIncident, listIncidents } from '../controllers/incidentController.js';

const router = Router();

router.get('/incidents', listIncidents);
router.post('/incidents', createIncident);

export default router;
