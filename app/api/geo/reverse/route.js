import { NextResponse } from 'next/server';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { reverseAddress, validPoint } from '@/lib/geocode';

// GET /api/geo/reverse?lat=..&lng=..&lang=en — the address at the customer's location, to fill the checkout form.
export async function GET(request) {
  const rl = rateLimit('geo_reverse', getClientIp(request), 20, 60);
  if (!rl.allowed) {
    return NextResponse.json({ result: null }, { status: 429, headers: getRateLimitHeaders(rl, 20) });
  }
  const { searchParams } = new URL(request.url);
  const point = validPoint(searchParams.get('lat'), searchParams.get('lng'));
  if (!point) return NextResponse.json({ result: null, error: 'lat and lng are required' }, { status: 400 });
  try {
    const result = await reverseAddress(point, { lang: (searchParams.get('lang') || 'en').slice(0, 5) });
    return NextResponse.json({ result }, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (e) {
    console.error('Reverse geocode failed:', e?.message || e);
    return NextResponse.json({ result: null }, { status: 502 });
  }
}
