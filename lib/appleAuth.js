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
