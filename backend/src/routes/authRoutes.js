import { Router } from 'express';
import { requireAuth } from '../middleware/authMiddleware.js';
import { authenticateUser } from '../services/authService.js';
import { createValidationError } from '../utils/jsonHelper.js';
import { loginSchema } from '../validators/operationsValidators.js';

const router = Router();

/**
 * POST /api/auth/login
 */
router.post('/auth/login', (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return next(createValidationError(parsed.error));
    }

    const result = authenticateUser(parsed.data.username, parsed.data.password);
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/auth/me
 */
router.get('/auth/me', requireAuth, (req, res) => {
  res.status(200).json({
    success: true,
    data: req.user,
  });
});

export default router;
