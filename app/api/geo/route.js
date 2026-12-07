import { NextResponse } from 'next/server';
import { COUNTRY_BY_CODE, COUNTRY_TO_CURRENCY } from '@/lib/countries-data';
import { getCountryTimezone } from '@/lib/timezone';

export async function GET(request) {
  const headers = request.headers;
  let detected = (
    headers.get('cf-ipcountry') ||
    headers.get('x-vercel-ip-country') ||
    headers.get('x-country-code') ||
    headers.get('x-appengine-country') ||
    headers.get('cloudfront-viewer-country') ||
    ''
  ).trim().toUpperCase();

  // Fallback to Accept-Language region subtag (e.g. en-LB -> LB) if no CDN geo header
  if (!detected || !COUNTRY_TO_CURRENCY[detected]) {
    const acceptLang = headers.get('accept-language') || '';
    const langMatch = acceptLang.match(/\b[a-z]{2,3}-([A-Z]{2})\b/);
    if (langMatch && COUNTRY_TO_CURRENCY[langMatch[1].toUpperCase()]) {
      detected = langMatch[1].toUpperCase();
    }
  }

  const region = (
    headers.get('x-vercel-ip-country-region') ||
    headers.get('cf-region') ||
    headers.get('cf-region-code') ||
    ''
  ).trim();

  const city = (
    headers.get('x-vercel-ip-city') ||
    headers.get('cf-ipcity') ||
    ''
  ).trim();

  const headerTz = (
    headers.get('x-vercel-ip-timezone') ||
    headers.get('cf-timezone') ||
    ''
  ).trim();

  if (detected && COUNTRY_TO_CURRENCY[detected]) {
    const countryEntry = COUNTRY_BY_CODE[detected];
    const countryName = countryEntry ? countryEntry[1] : null;
    return NextResponse.json({
      country: detected,
      countryName,
      currency: COUNTRY_TO_CURRENCY[detected],
      region: region || null,
      city: city || null,
      timezone: headerTz || (countryName ? getCountryTimezone(countryName) : null),
    });
  }

  return NextResponse.json({
    country: null,
    countryName: null,
    currency: null,
    region: region || null,
    city: city || null,
    timezone: headerTz || null,
  });
}

function extractLatLng(text) {
  if (!text) return null;
  const patterns = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]ll=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /search\/(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export async function POST(request) {
  try {
    const { url } = await request.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }
    const direct = extractLatLng(url);
    if (direct) {
      return NextResponse.json({ ...direct, resolvedUrl: url });
    }
    const res = await fetch(url.trim(), {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DineLabs/1.0)' }
    });
    const finalUrl = res.url || url;
    let coords = extractLatLng(finalUrl);
    if (!coords) {
      const html = await res.text();
      coords = extractLatLng(html);
    }
    if (coords) {
      return NextResponse.json({ ...coords, resolvedUrl: finalUrl });
    }
    return NextResponse.json({ error: 'Could not extract coordinates from link', resolvedUrl: finalUrl }, { status: 422 });
  } catch (error) {
    console.error('Geo resolve error:', error);
    return NextResponse.json({ error: 'Failed to resolve map link' }, { status: 500 });
  }
}
