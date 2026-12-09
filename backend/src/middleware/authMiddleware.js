import { verifyAuthToken } from '../services/authService.js';

/**
 * Extracts and verifies Bearer token from Authorization header, attaching `req.user`.
 */
export function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      const err = new Error('Authentication required: missing Bearer token');
      err.statusCode = 401;
      return next(err);
    }

    const user = verifyAuthToken(match[1].trim());
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}

/**
 * Enforces role-based authorization using server-verified `req.user.role`.
 */
export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      const err = new Error('Authentication required');
      err.statusCode = 401;
      return next(err);
    }
    if (!allowedRoles.includes(req.user.role)) {
      const err = new Error(
        `Forbidden: role '${req.user.role}' lacks permission (requires ${allowedRoles.join(' or ')})`
      );
      err.statusCode = 403;
      return next(err);
    }
    return next();
  };
}
