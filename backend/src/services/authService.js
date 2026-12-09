import crypto from 'crypto';
import { env } from '../config/env.js';
import { getDatabase } from '../db/database.js';

/**
 * Hashes a plaintext password using scrypt with a random 16-byte salt.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt `salt:hash` string.
 */
export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input) {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

/**
 * Issues an HMAC-SHA256 signed session token containing verified user claims.
 */
export function signAuthToken(user) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + env.AUTH_TOKEN_TTL_HOURS * 3600;
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      role: user.role,
      display_name: user.display_name,
      iat: nowSec,
      exp: expSec,
    })
  );

  const signature = crypto
    .createHmac('sha256', env.AUTH_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  return `${header}.${payload}.${signature}`;
}

/**
 * Verifies HMAC-SHA256 signature, expiration, and returns active DB user claims.
 */
export function verifyAuthToken(token) {
  if (!token || typeof token !== 'string') {
    const err = new Error('Missing authentication token');
    err.statusCode = 401;
    throw err;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    const err = new Error('Malformed authentication token');
    err.statusCode = 401;
    throw err;
  }

  const [header, payload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', env.AUTH_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    const err = new Error('Invalid authentication signature');
    err.statusCode = 401;
    throw err;
  }

  let claims;
  try {
    claims = JSON.parse(base64UrlDecode(payload));
  } catch {
    const err = new Error('Corrupted token payload');
    err.statusCode = 401;
    throw err;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp < nowSec) {
    const err = new Error('Authentication token expired');
    err.statusCode = 401;
    throw err;
  }

  // Verify user still exists in SQLite and pull authoritative role from DB
  const db = getDatabase();
  const user = db
    .prepare('SELECT id, username, role, display_name FROM users WHERE id = ? AND username = ?')
    .get(claims.sub, claims.username);

  if (!user) {
    const err = new Error('Authenticated user account not found');
    err.statusCode = 401;
    throw err;
  }

  return user;
}

/**
 * Authenticates username/password against SQLite users table.
 */
export function authenticateUser(username, password) {
  const db = getDatabase();
  const row = db
    .prepare('SELECT id, username, password_hash, role, display_name FROM users WHERE username = ?')
    .get(username);

  if (!row || !verifyPassword(password, row.password_hash)) {
    const err = new Error('Invalid username or password');
    err.statusCode = 401;
    throw err;
  }

  const user = {
    id: row.id,
    username: row.username,
    role: row.role,
    display_name: row.display_name,
  };

  return {
    token: signAuthToken(user),
    user,
  };
}

/**
 * Provisions RBAC accounts safely:
 * - In production, default demo accounts are DISABLED; only explicit
 *   ADMIN_BOOTSTRAP_USERNAME + ADMIN_BOOTSTRAP_PASSWORD env vars are provisioned.
 * - In development/test, seeds simulated demo accounts idempotently.
 */
export function ensureDefaultUsers() {
  const db = getDatabase();
  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users (username, password_hash, role, display_name)
    VALUES (?, ?, ?, ?)
  `);

  let inserted = 0;

  if (env.ADMIN_BOOTSTRAP_USERNAME && env.ADMIN_BOOTSTRAP_PASSWORD) {
    const existingBootstrap = db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(env.ADMIN_BOOTSTRAP_USERNAME);
    if (!existingBootstrap) {
      const info = insertUser.run(
        env.ADMIN_BOOTSTRAP_USERNAME,
        hashPassword(env.ADMIN_BOOTSTRAP_PASSWORD),
        'admin',
        'Production Administrator'
      );
      inserted += info.changes;
    }
  }

  if (env.NODE_ENV === 'production') {
    return inserted;
  }

  const devDemoDefaults = [
    ['admin', 'ResQAdmin!2026', 'admin', 'Command Administrator'],
    ['viewer', 'ResQViewer!2026', 'viewer', 'Operations Observer'],
  ];

  for (const [username, plain, role, displayName] of devDemoDefaults) {
    const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (!existing) {
      const info = insertUser.run(username, hashPassword(plain), role, displayName);
      inserted += info.changes;
    }
  }
  return inserted;
}
