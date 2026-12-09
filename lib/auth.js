import crypto from 'crypto';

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

// Universal session extractor: Cookie, Authorization (Bearer), and x-dinelabs-session header
export function getSessionFromRequest(request) {
  if (!request) return null;
  const customSession = request.headers?.get?.('x-dinelabs-session');
  const authHeader = request.headers?.get?.('authorization')?.replace(/^Bearer\s+/i, '');
  const sessionCookie = request.cookies?.get?.('dinelabs_session')?.value;

  const rawToken = customSession || authHeader || sessionCookie;
  return verifyToken(rawToken);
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
    return session.tenantId || user.tenantId || null;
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
