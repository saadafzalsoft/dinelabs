import { NextResponse } from 'next/server';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { placeAddress } from '@/lib/geocode';

// GET /api/geo/place?id=<Google place id>&s=<session token>&label=<suggestion text>&lang=en
// The position and address parts of a suggestion the customer picked (Google suggestions carry no position).
export async function GET(request) {
  const rl = rateLimit('geo_place', getClientIp(request), 30, 60);
  if (!rl.allowed) return NextResponse.json({ result: null }, { status: 429, headers: getRateLimitHeaders(rl, 30) });
  const { searchParams } = new URL(request.url);
  const id = searchParams.get('id') || '';
  if (!id) return NextResponse.json({ result: null, error: 'id is required' }, { status: 400 });
  try {
    const result = await placeAddress(id, {
      lang: (searchParams.get('lang') || 'en').slice(0, 5),
      session: searchParams.get('s') || undefined,
      label: (searchParams.get('label') || '').slice(0, 200),
    });
    return NextResponse.json({ result }, { status: result ? 200 : 404, headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (e) {
    console.error('Place details failed:', e?.message || e);
    return NextResponse.json({ result: null }, { status: 502 });
  }
}
