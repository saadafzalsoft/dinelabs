import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { signToken, sessionCookieFor } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { verifyAppleIdToken, storeAppleRefreshToken } from '@/lib/appleAuth';

// Sign in with Apple, for the web Manager (Apple JS popup) and the iOS app (native sheet).
// Body: { idToken, nonce?, name?, action: 'login' | 'verify_signup', portal, authorizationCode?, redirectUri? }
// authorizationCode (optional) is exchanged for a refresh token so deleting the account can revoke Apple access.
// Apple sends the person's name only the first time they authorise us, so the client passes it along.
export async function POST(request) {
  try {
    const clientIp = getClientIp(request);
    const MAX_ATTEMPTS = 10;
    const rl = rateLimit('apple_auth_ip', clientIp, MAX_ATTEMPTS, 15 * 60);
    const rlHeaders = getRateLimitHeaders(rl, MAX_ATTEMPTS);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many authentication attempts. Please try again in ' + Math.ceil(rl.retryAfter / 60) + ' minutes.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const { idToken, nonce, name: givenName, action = 'login', portal = 'manager', authorizationCode, redirectUri } = await request.json();
    if (!idToken) {
      return NextResponse.json({ error: 'Apple sign-in did not return a token. Please try again.' }, { status: 400, headers: rlHeaders });
    }

    let claims;
    try {
      claims = await verifyAppleIdToken(idToken, { nonce });
    } catch (e) {
      console.error('Apple token verification failed:', e.message);
      return NextResponse.json({ error: 'Apple authentication failed. Please try again.' }, { status: 401, headers: rlHeaders });
    }

    const appleId = String(claims.sub);
    const db = await getDb();
    // Web codes were issued for the Manager page; only that address is accepted as the redirect URI.
    const origin = new URL(request.url).origin;
    const safeRedirect = typeof redirectUri === 'string' && redirectUri === origin + '/manager' ? redirectUri : undefined;
    const keepAppleToken = () => storeAppleRefreshToken(db, { code: authorizationCode, clientId: claims.aud, appleId, redirectUri: safeRedirect });

    // Apple may leave out the email after the first sign-in; find the account by the Apple ID we stored.
    let cleanEmail = claims.email ? String(claims.email).toLowerCase().trim() : '';
    if (!cleanEmail) {
      const linked = await db.collection('users').findOne({ appleId });
      if (linked) cleanEmail = linked.email;
    }
    if (!cleanEmail) {
      return NextResponse.json(
        { error: 'Apple did not share an email address. In Settings › Apple ID › Sign in with Apple, remove Dinelabs and try again.' },
        { status: 400, headers: rlHeaders }
      );
    }
    if (claims.email && claims.email_verified !== true && claims.email_verified !== 'true') {
      return NextResponse.json({ error: 'Your Apple email is not verified.' }, { status: 400, headers: rlHeaders });
    }
    const name = String(givenName || '').trim().slice(0, 120) || cleanEmail.split('@')[0];

    if (action === 'verify_signup') {
      const existingUser = await db.collection('users').findOne({ $or: [{ email: cleanEmail }, { appleId }] });
      if (existingUser) {
        return NextResponse.json(
          { error: 'An account with this Apple ID already exists. Please sign in.', existingUser: true, email: cleanEmail },
          { status: 400, headers: rlHeaders }
        );
      }
      await keepAppleToken();
      const verificationToken = signToken({ email: cleanEmail, purpose: 'signup_apple_verified', appleId }, '24h');
      return NextResponse.json({
        success: true,
        email: cleanEmail,
        name: givenName ? name : '',
        appleId,
        privateRelay: claims.is_private_email === true || claims.is_private_email === 'true',
        verificationToken,
      });
    }

    const user = (await db.collection('users').findOne({ appleId })) || (await db.collection('users').findOne({ email: cleanEmail }));
    if (!user) {
      return NextResponse.json(
        { error: 'No Dinelabs account found for this Apple ID. Please create your storefront first.', notFound: true, email: cleanEmail, name },
        { status: 404, headers: rlHeaders }
      );
    }
    if (user.status === 'deactivated') {
      return NextResponse.json({ error: 'This account has been deactivated. Contact an administrator.' }, { status: 403, headers: rlHeaders });
    }
    if (portal === 'manager' && user.role === 'superadmin') {
      return NextResponse.json({ error: 'Access denied. Super admins cannot sign in through the Manager portal.' }, { status: 403, headers: rlHeaders });
    }
    if (portal === 'super' && user.role !== 'superadmin') {
      return NextResponse.json({ error: 'Access denied. Store managers cannot sign in through the Super Admin portal.' }, { status: 403, headers: rlHeaders });
    }

    await db.collection('users').updateOne(
      { _id: user._id },
      { $set: { ...(user.appleId ? {} : { appleId }), lastLoginAt: new Date() } }
    );
    await keepAppleToken();

    let tenantSlug = null;
    if (user.role === 'manager' && user.tenantId) {
      const queryId = user.tenantId.toString();
      let tenant = await db.collection('tenants').findOne({ _id: queryId });
      if (!tenant) {
        try { tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) }); } catch (e) {}
      }
      if (tenant) tenantSlug = tenant.slug;
    }

    const token = signToken({
      userId: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
      tenantId: user.tenantId ? user.tenantId.toString() : null,
      tenantSlug,
    });
    const response = NextResponse.json({
      success: true,
      role: user.role,
      tenantSlug,
      email: user.email,
      token,
      userId: user._id.toString(),
      tenantId: user.tenantId ? user.tenantId.toString() : null,
    });
    response.headers.set('x-dinelabs-session', token);
    response.cookies.set({
      name: sessionCookieFor(user.role),
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });
    return response;
  } catch (error) {
    console.error('Apple Auth API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
