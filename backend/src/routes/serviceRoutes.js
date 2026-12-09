import { Router } from 'express';
import {
  analyzeDisasterWithGemini,
  calculateOsrmMatrix,
  calculateOsrmRoute,
  getGeminiServiceHealth,
  getOsrmServiceHealth,
} from '../controllers/serviceController.js';

const router = Router();

router.get('/services/gemini/health', getGeminiServiceHealth);
router.post('/services/gemini/analyze-disaster', analyzeDisasterWithGemini);

router.get('/services/osrm/health', getOsrmServiceHealth);
router.post('/services/osrm/route', calculateOsrmRoute);
router.post('/services/osrm/matrix', calculateOsrmMatrix);

export default router;
