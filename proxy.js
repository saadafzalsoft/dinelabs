import { NextResponse } from 'next/server';

// Content-Security-Policy. Next.js and the GTM snippet use inline scripts, so 'unsafe-inline' stays
// for scripts. Manager and Super compile their pages in the browser (Babel), so only those two get
// 'unsafe-eval'. Set CSP_REPORT_ONLY=1 to send it as report-only while checking a new third party.
const GTM = 'https://www.googletagmanager.com https://*.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com';
// Tags GTM loads today: Microsoft Clarity, HubSpot, Meta pixel and its param builder (jsDelivr).
const TAGS = 'https://*.clarity.ms https://c.bing.com https://*.hs-scripts.com https://*.hs-analytics.net https://*.hs-banner.com https://*.hscollectedforms.net https://*.hubspot.com https://*.hsforms.com https://*.hsforms.net https://*.hubapi.com https://*.usemessages.com https://connect.facebook.net https://www.facebook.com https://cdn.jsdelivr.net';
const SIGN_IN = 'https://accounts.google.com https://appleid.cdn-apple.com https://appleid.apple.com';
function buildCsp(pathname) {
  const portal = pathname === '/manager' || pathname.startsWith('/manager/') || pathname === '/super' || pathname.startsWith('/super/') ||
    pathname.startsWith('/manager-v2/') || pathname.startsWith('/super-v2/');
  const dev = process.env.NODE_ENV !== 'production';
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${portal || dev ? " 'unsafe-eval'" : ''} ${GTM} ${SIGN_IN} ${TAGS}`,
    "style-src 'self' 'unsafe-inline' https://*.hubspot.com https://*.hs-banner.com https://fonts.googleapis.com https://cdnjs.cloudflare.com https://accounts.google.com",
    "font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob: https:",
    `connect-src 'self' https://ipwho.is https://api.country.is ${GTM} ${SIGN_IN} ${TAGS}${dev ? ' ws: wss:' : ''}`,
    `frame-src 'self' https://www.openstreetmap.org https://www.google.com https://maps.google.com https://www.googletagmanager.com ${SIGN_IN} https://www.facebook.com https://*.hubspot.com https://*.hsforms.net`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://appleid.apple.com https://accounts.google.com",
    "frame-ancestors 'self'",
    ...(dev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

function applySecurityHeaders(response, pathname = '/') {
  const header = process.env.CSP_REPORT_ONLY === '1' ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy';
  response.headers.set(header, buildCsp(pathname));
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  return response;
}

export function proxy(request) {
  const { pathname, search } = request.nextUrl;

  // Redirect legacy *-v2 / .html entry URLs to clean /manager and /super URLs
  if (
    pathname === '/manager-v2' ||
    pathname === '/manager-v2/' ||
    pathname === '/manager-v2/index.html' ||
    pathname === '/manager-v2/Dinelabs%20Manager.dc.html' ||
    pathname === '/manager-v2/Dinelabs Manager.dc.html'
  ) {
    return applySecurityHeaders(NextResponse.redirect(new URL('/manager' + search, request.url)), pathname);
  }
  if (
    pathname === '/super-v2' ||
    pathname === '/super-v2/' ||
    pathname === '/super-v2/index.html' ||
    pathname === '/super-v2/Dinelabs%20Super%20v3.dc.html' ||
    pathname === '/super-v2/Dinelabs Super v3.dc.html'
  ) {
    return applySecurityHeaders(NextResponse.redirect(new URL('/super' + search, request.url)), pathname);
  }

  // Allow direct App Router Branding route /manager/<slug>/branding through cleanly when session cookie exists
  if (/^\/manager\/[^/]+\/branding\/?$/.test(pathname)) {
    if (!request.cookies.get('dinelabs_session')?.value) {
      return applySecurityHeaders(NextResponse.redirect(new URL('/manager', request.url)), pathname);
    }
    return applySecurityHeaders(NextResponse.next(), pathname);
  }

  // Serve Manager and Super internally via rewrite so the browser keeps clean /manager and /super URLs
  if (pathname === '/manager' || pathname.startsWith('/manager/')) {
    return applySecurityHeaders(
      NextResponse.rewrite(new URL('/manager-v2/Dinelabs%20Manager.dc.html', request.url)), pathname);
  }
  if (pathname === '/super' || pathname.startsWith('/super/')) {
    return applySecurityHeaders(
      NextResponse.rewrite(new URL('/super-v2/Dinelabs%20Super%20v3.dc.html', request.url)), pathname);
  }

  return applySecurityHeaders(NextResponse.next(), pathname);
}

export const config = {
  // Apply security headers to all routes except Next.js internals, static assets, and favicon
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
