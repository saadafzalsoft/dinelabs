import { NextResponse } from 'next/server';

function applySecurityHeaders(response) {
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
    return applySecurityHeaders(NextResponse.redirect(new URL('/manager' + search, request.url)));
  }
  if (
    pathname === '/super-v2' ||
    pathname === '/super-v2/' ||
    pathname === '/super-v2/index.html' ||
    pathname === '/super-v2/Dinelabs%20Super%20v3.dc.html' ||
    pathname === '/super-v2/Dinelabs Super v3.dc.html'
  ) {
    return applySecurityHeaders(NextResponse.redirect(new URL('/super' + search, request.url)));
  }

  // Allow direct App Router Branding route /manager/<slug>/branding through cleanly when session cookie exists
  if (/^\/manager\/[^/]+\/branding\/?$/.test(pathname)) {
    if (!request.cookies.get('dinelabs_session')?.value) {
      return applySecurityHeaders(NextResponse.redirect(new URL('/manager', request.url)));
    }
    return applySecurityHeaders(NextResponse.next());
  }

  // Serve Manager and Super internally via rewrite so the browser keeps clean /manager and /super URLs
  if (pathname === '/manager' || pathname.startsWith('/manager/')) {
    return applySecurityHeaders(
      NextResponse.rewrite(new URL('/manager-v2/Dinelabs%20Manager.dc.html', request.url))
    );
  }
  if (pathname === '/super' || pathname.startsWith('/super/')) {
    return applySecurityHeaders(
      NextResponse.rewrite(new URL('/super-v2/Dinelabs%20Super%20v3.dc.html', request.url))
    );
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  // Apply security headers to all routes except Next.js internals, static assets, and favicon
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico).*)',
  ],
};
