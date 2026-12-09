import { NextResponse } from 'next/server';
import { assertSafeExternalUrl } from '@/lib/security';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export async function GET(request) {
  try {
    const clientIp = getClientIp(request);
    const rl = rateLimit('proxy_image_ip', clientIp, 60, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: getRateLimitHeaders(rl, 60) }
      );
    }

    const { searchParams } = new URL(request.url);
    const imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json({ error: 'No URL provided' }, { status: 400 });
    }

    let safeUrl;
    try {
      safeUrl = await assertSafeExternalUrl(imageUrl);
    } catch (e) {
      return NextResponse.json({ error: e.message || 'Blocked URL' }, { status: 400 });
    }

    const response = await fetch(safeUrl.toString(), {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) {
        return NextResponse.json({ error: 'Invalid redirect' }, { status: 400 });
      }
      const nextUrl = new URL(loc, safeUrl).toString();
      const verifiedNext = await assertSafeExternalUrl(nextUrl);
      const redirectedRes = await fetch(verifiedNext.toString(), {
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!redirectedRes.ok) {
        return NextResponse.json({ error: 'Failed to fetch image' }, { status: redirectedRes.status });
      }
      return buildImageResponse(redirectedRes);
    }

    if (!response.ok) {
      return NextResponse.json({ error: 'Failed to fetch image' }, { status: response.status });
    }

    return buildImageResponse(response);
  } catch (error) {
    console.error('Image proxy error:', error);
    return NextResponse.json({ error: 'Proxy request failed' }, { status: 500 });
  }
}

async function buildImageResponse(upstream) {
  const rawCt = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(rawCt)) {
    return NextResponse.json({ error: 'Only raster image content types are allowed' }, { status: 415 });
  }
  const lenHeader = Number(upstream.headers.get('content-length') || 0);
  if (lenHeader > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: 'Image exceeds maximum allowed size' }, { status: 413 });
  }
  const arrayBuffer = await upstream.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: 'Image exceeds maximum allowed size' }, { status: 413 });
  }

  return new Response(arrayBuffer, {
    headers: {
      'Content-Type': rawCt,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
