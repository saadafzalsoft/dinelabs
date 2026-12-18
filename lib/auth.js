import crypto from 'crypto';
import { ObjectId } from 'mongodb';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be set in production');
  }
  return 'dinelabs_dev_only_secret_change_in_prod';
}

function parseExpiresInSeconds(expiresIn) {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn)) return expiresIn;
  const str = String(expiresIn || '7d').trim().toLowerCase();
  const match = str.match(/^(\d+)([smhd])$/);
  if (!match) return 24 * 60 * 60;
  const n = parseInt(match[1], 10);
  const unit = match[2];
  if (unit === 's') return n;
  if (unit === 'm') return n * 60;
  if (unit === 'h') return n * 3600;
  return n * 86400;
}

// Simple lightweight JWT signature utility using native Node.js crypto (HMAC-SHA256)
export function signToken(payload, expiresIn = '7d') {
  const header = {
    alg: 'HS256',
    typ: 'JWT',
  };

  const now = Math.floor(Date.now() / 1000);
  const exp = now + parseExpiresInSeconds(expiresIn);

  const fullPayload = {
    ...payload,
    iat: now,
    exp,
  };

  const base64Header = Buffer.from(JSON.stringify(header)).toString('base64url');
  const base64Payload = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');

  const signatureInput = `${base64Header}.${base64Payload}`;
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signatureInput)
    .digest('base64url');

  return `${signatureInput}.${signature}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [header, payload, signature] = parts;
  const signatureInput = `${header}.${payload}`;
  let expectedSignature;
  try {
    expectedSignature = crypto
      .createHmac('sha256', getJwtSecret())
      .update(signatureInput)
      .digest('base64url');
  } catch {
    return null;
  }

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedSignature);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decodedPayload = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    );
    const now = Math.floor(Date.now() / 1000);
    if (decodedPayload.exp && now > decodedPayload.exp) {
      return null; // Expired
    }
    return decodedPayload;
  } catch (err) {
    return null;
  }
}

// Super and Manager keep separate sign-ins in the same browser: Manager uses dinelabs_session, Super uses
// dinelabs_super_session. Signing in to one no longer signs you out of the other.
export const MANAGER_COOKIE = 'dinelabs_session';
export const SUPER_COOKIE = 'dinelabs_super_session';

/** The cookie a login sets: Super admins get Super's own cookie. */
export function sessionCookieFor(role) {
  return role === 'superadmin' ? SUPER_COOKIE : MANAGER_COOKIE;
}

function requestPath(request) {
  try { return request.nextUrl?.pathname || new URL(request.url).pathname; } catch { return ''; }
}

// Universal session extractor: x-dinelabs-session header, Authorization (Bearer), then the portal's cookie.
export function getSessionFromRequest(request) {
  if (!request) return null;
  const customSession = request.headers?.get?.('x-dinelabs-session');
  const authHeader = request.headers?.get?.('authorization')?.replace(/^Bearer\s+/i, '');
  const headerToken = customSession || authHeader;
  if (headerToken) return verifyToken(headerToken);

  const managerCookie = request.cookies?.get?.(MANAGER_COOKIE)?.value;
  const superCookie = request.cookies?.get?.(SUPER_COOKIE)?.value;

  // Super's own APIs read Super's cookie (or an older Super session still in the shared cookie).
  if (requestPath(request).startsWith('/api/super')) {
    const s = verifyToken(superCookie);
    if (s) return s;
    const legacy = verifyToken(managerCookie);
    return legacy && legacy.role === 'superadmin' ? legacy : null;
  }

  // "Log in as store" from Super: Manager's APIs act through the Super admin's session plus the masquerade cookie.
  if (superCookie && request.cookies?.get?.('dinelabs_masquerade')?.value) {
    const s = verifyToken(superCookie);
    if (s && s.role === 'superadmin') return s;
  }

  return verifyToken(managerCookie);
}

export function getMasqueradeFromRequest(request, session = null) {
  if (!request) return null;
  const customMasquerade = request.headers?.get?.('x-dinelabs-masquerade');
  const masqueradeCookie = request.cookies?.get?.('dinelabs_masquerade')?.value;

  const raw = customMasquerade || masqueradeCookie;
  const decoded = verifyToken(raw);
  if (!decoded) return null;
  if (session && decoded.masquerader && decoded.masquerader !== session.userId) {
    return null;
  }
  return decoded;
}

/**
 * Resolves the authorized tenantId for Manager and Masquerading Super Admin requests,
 * enforcing role checks, deactivated account checks, and post-password-reset invalidation.
 */
export async function getAuthorizedTenantId(request, getDbFn) {
  const session = getSessionFromRequest(request);
  if (!session) return null;

  if (session.role === 'superadmin') {
    const masqueradeData = getMasqueradeFromRequest(request, session);
    return masqueradeData ? masqueradeData.tenantId : null;
  }

  if (session.role !== 'manager') {
    return null;
  }

  try {
    const db = await getDbFn();
    const user = await db.collection('users').findOne({ email: String(session.email || '').toLowerCase() });
    if (!user || user.status === 'deactivated') {
      return null;
    }
    if (user.passwordUpdatedAt && session.iat) {
      const pwChangedSec = Math.floor(new Date(user.passwordUpdatedAt).getTime() / 1000);
      if (session.iat < pwChangedSec - 1) {
        return null;
      }
    }
    const tid = session.tenantId || user.tenantId || null;
    // A deleted store (its owner deleted the account) can't be managed any more, from any device already signed in.
    if (tid) {
      const ids = [String(tid), ...(ObjectId.isValid(String(tid)) ? [new ObjectId(String(tid))] : [])];
      const t = await db.collection('tenants').findOne({ _id: { $in: ids } }, { projection: { status: 1 } });
      if (t && t.status === 'archived') return null;
    }
    return tid;
  } catch {
    return session.tenantId || null;
  }
}

/**
 * Verifies an active Super Admin session (enforcing deactivated status and post-reset invalidation).
 */
export async function getAuthorizedSuperAdmin(request, getDbFn) {
  const session = getSessionFromRequest(request);
  if (!session || session.role !== 'superadmin') return null;

  try {
    const db = await getDbFn();
    const user = await db.collection('users').findOne({
      email: String(session.email || '').toLowerCase(),
      role: 'superadmin'
    });
    if (user) {
      if (user.status === 'deactivated') return null;
      if (user.passwordUpdatedAt && session.iat) {
        const pwChangedSec = Math.floor(new Date(user.passwordUpdatedAt).getTime() / 1000);
        if (session.iat < pwChangedSec - 1) return null;
      }
    }
    return session;
  } catch {
    return session;
  }
}

const PBKDF2_ITERATIONS = 100000;

// Helper to encrypt password using PBKDF2 (native Node.js)
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 64, 'sha512')
    .toString('hex');
  return `${salt}:${PBKDF2_ITERATIONS}:${hash}`;
}

export function verifyPassword(password, storedPassword) {
  if (!storedPassword || typeof storedPassword !== 'string' || !storedPassword.includes(':')) return false;
  const parts = storedPassword.split(':');
  let salt;
  let iterations = 1000;
  let originalHash;
  if (parts.length === 3) {
    salt = parts[0];
    iterations = parseInt(parts[1], 10) || 1000;
    originalHash = parts[2];
  } else {
    salt = parts[0];
    originalHash = parts[1];
  }
  if (!salt || !originalHash) return false;
  const hash = crypto
    .pbkdf2Sync(password, salt, iterations, 64, 'sha512')
    .toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(originalHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
