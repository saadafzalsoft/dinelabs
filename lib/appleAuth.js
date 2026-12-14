// Sign in with Apple: verify the identity token (a JWT signed by Apple) with Apple's public keys.
// No extra dependency: Node's crypto verifies RS256 with a JWK directly.
import crypto from 'crypto';

const APPLE_ISSUER = 'https://appleid.apple.com';
const JWKS_URL = 'https://appleid.apple.com/auth/keys';

// Who the token may be issued to: the web Services ID and the iOS app's bundle ID.
export const APPLE_AUDIENCES = [
  process.env.APPLE_SERVICES_ID || 'com.dinelabs.web',
  process.env.APPLE_BUNDLE_ID || 'com.dinelabs.manager',
];

let cache = { at: 0, keys: [] };
async function appleKeys(force = false) {
  if (!force && cache.keys.length && Date.now() - cache.at < 6 * 3600 * 1000) return cache.keys;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new Error('could not fetch Apple keys: ' + r.status);
  const { keys } = await r.json();
  cache = { at: Date.now(), keys: Array.isArray(keys) ? keys : [] };
  return cache.keys;
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/**
 * Returns the token's claims ({ sub, email, email_verified, is_private_email, aud, nonce }) or throws.
 * `nonce`, when given, must match the token's nonce (Apple puts it in as sent, or SHA-256'd on iOS).
 */
export async function verifyAppleIdToken(idToken, { nonce } = {}) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('malformed token');
  const header = b64json(parts[0]);
  const claims = b64json(parts[1]);
  if (header.alg !== 'RS256') throw new Error('unexpected alg ' + header.alg);

  let jwk = (await appleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await appleKeys(true)).find((k) => k.kid === header.kid); // Apple rotated its keys
  if (!jwk) throw new Error('unknown key id');

  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('bad signature');

  const now = Math.floor(Date.now() / 1000);
  if (claims.iss !== APPLE_ISSUER) throw new Error('bad issuer');
  if (!APPLE_AUDIENCES.includes(claims.aud)) throw new Error('audience mismatch: ' + claims.aud);
  if (!claims.exp || claims.exp < now - 60) throw new Error('token expired');
  if (nonce) {
    const hashed = crypto.createHash('sha256').update(nonce).digest('hex');
    if (claims.nonce !== nonce && claims.nonce !== hashed) throw new Error('nonce mismatch');
  }
  if (!claims.sub) throw new Error('no subject');
  return claims;
}

// ---------------------------------------------------------------------------------------------
// Token revocation (App Store rule: deleting an account must also revoke its Sign in with Apple).
// At sign-in the one-time authorization code is exchanged for a refresh token, kept in the
// `apple_tokens` collection by Apple user ID; deleting the account revokes it.
// Needs APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY (the .p8 key's text; "\n" escapes allowed).
// Without them sign-in works as before and nothing is stored.
// ---------------------------------------------------------------------------------------------

const APPLE_AUTH = 'https://appleid.apple.com/auth';

export function appleRevokeConfigured() {
  return !!(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);
}

/** The client secret Apple asks for: an ES256 JWT signed with the Sign in with Apple key. */
export function appleClientSecret(clientId) {
  const pem = String(process.env.APPLE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const now = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'ES256', kid: process.env.APPLE_KEY_ID });
  const body = enc({ iss: process.env.APPLE_TEAM_ID, iat: now, exp: now + 300, aud: APPLE_ISSUER, sub: clientId });
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: crypto.createPrivateKey(pem), dsaEncoding: 'ieee-p1363' });
  return head + '.' + body + '.' + sig.toString('base64url');
}

async function appleForm(path, fields) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(`${APPLE_AUTH}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal: ctrl.signal,
    });
    const text = await r.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { /* revoke answers with an empty body */ }
    return { ok: r.ok, status: r.status, data };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Exchange the one-time authorization code (iOS: credential.authorizationCode; web: authorization.code)
 * for a refresh token and keep it for revocation. Never throws: sign-in must not fail because of this.
 */
export async function storeAppleRefreshToken(db, { code, clientId, appleId, redirectUri }) {
  if (!code || !clientId || !appleId || !appleRevokeConfigured()) return false;
  try {
    const fields = { client_id: clientId, client_secret: appleClientSecret(clientId), code: String(code), grant_type: 'authorization_code' };
    if (redirectUri) fields.redirect_uri = redirectUri;
    const r = await appleForm('token', fields);
    if (!r.ok || !r.data.refresh_token) {
      console.warn('Apple code exchange failed:', r.status, r.data.error || '');
      return false;
    }
    await db.collection('apple_tokens').updateOne(
      { _id: String(appleId) },
      { $set: { refreshToken: r.data.refresh_token, clientId, updatedAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true }
    );
    return true;
  } catch (e) {
    console.warn('Apple code exchange error:', e.message);
    return false;
  }
}

/** Revoke the stored Apple token for this Apple user ID (account deletion). Never throws. */
export async function revokeAppleForUser(db, appleId) {
  if (!appleId) return false;
  try {
    const doc = await db.collection('apple_tokens').findOne({ _id: String(appleId) });
    if (!doc) return false;
    if (!appleRevokeConfigured()) return false;
    const r = await appleForm('revoke', {
      client_id: doc.clientId,
      client_secret: appleClientSecret(doc.clientId),
      token: doc.refreshToken,
      token_type_hint: 'refresh_token',
    });
    if (!r.ok) { console.warn('Apple revoke failed:', r.status, r.data.error || ''); return false; }
    await db.collection('apple_tokens').deleteOne({ _id: String(appleId) });
    return true;
  } catch (e) {
    console.warn('Apple revoke error:', e.message);
    return false;
  }
}
