import { NextResponse } from 'next/server';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { searchAddress, validPoint } from '@/lib/geocode';
import { DIALS } from '@/src/data/dial';

// GET /api/geo/search?q=<typed text>&lat=<store lat>&lng=<store lng>&country=<ISO code>&lang=en
// lat/lng when the store has a map pin; otherwise country (e.g. PK) keeps suggestions inside the store's country.
// Address suggestions for the storefront checkout. Public (customers aren't signed in), rate limited per IP.
export async function GET(request) {
  const rl = rateLimit('geo_search', getClientIp(request), 60, 60);
  if (!rl.allowed) {
    return NextResponse.json({ results: [], error: 'Too many searches. Wait a moment.' }, { status: 429, headers: getRateLimitHeaders(rl, 60) });
  }
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q') || '';
  const near = validPoint(searchParams.get('lat'), searchParams.get('lng'));
  const lang = (searchParams.get('lang') || 'en').slice(0, 5);
  const country = (searchParams.get('country') || '').slice(0, 2).toUpperCase();
  const countryName = DIALS.find((d) => d.iso === country)?.name || '';
  try {
    const results = await searchAddress(q, { near, country, countryName, lang, session: searchParams.get('s') || undefined });
    return NextResponse.json({ results }, { headers: { 'Cache-Control': 'private, max-age=300' } });
  } catch (e) {
    console.error('Address search failed:', e?.message || e);
    return NextResponse.json({ results: [], error: 'Address search is unavailable right now.' }, { status: 502 });
  }
}
