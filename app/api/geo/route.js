import { NextResponse } from 'next/server';
import { COUNTRY_BY_CODE, COUNTRY_TO_CURRENCY } from '@/lib/countries-data';
import { getCountryTimezone } from '@/lib/timezone';
import { assertSafeExternalUrl } from '@/lib/security';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

function extractClientIp(headers) {
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-real-ip'),
    headers.get('x-forwarded-for')?.split(',')[0],
  ];
  for (const raw of candidates) {
    const ip = (raw || '').trim().replace(/^::ffff:/i, '');
    if (!ip) continue;
    // Skip loopback and private RFC1918/ULA addresses
    if (
      ip === '127.0.0.1' ||
      ip === '::1' ||
      ip.startsWith('10.') ||
      ip.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
      ip.toLowerCase().startsWith('fc') ||
      ip.toLowerCase().startsWith('fd') ||
      ip.toLowerCase().startsWith('fe80')
    ) {
      continue;
    }
    return ip;
  }
  return null;
}

export async function GET(request) {
  const headers = request.headers;
  let source = null;
  let detected = (
    headers.get('cf-ipcountry') ||
    headers.get('x-vercel-ip-country') ||
    headers.get('x-country-code') ||
    headers.get('x-appengine-country') ||
    headers.get('cloudfront-viewer-country') ||
    ''
  ).trim().toUpperCase();

  let region = (
    headers.get('x-vercel-ip-country-region') ||
    headers.get('cf-region') ||
    headers.get('cf-region-code') ||
    ''
  ).trim();

  let city = (
    headers.get('x-vercel-ip-city') ||
    headers.get('cf-ipcity') ||
    ''
  ).trim();

  let headerTz = (
    headers.get('x-vercel-ip-timezone') ||
    headers.get('cf-timezone') ||
    ''
  ).trim();

  if (detected && COUNTRY_TO_CURRENCY[detected]) {
    source = 'header';
  } else {
    detected = '';
    const clientIp = extractClientIp(headers);
    if (clientIp) {
      try {
        const res = await fetch(`https://api.country.is/${encodeURIComponent(clientIp)}`, {
          signal: AbortSignal.timeout(1500),
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          const data = await res.json();
          const code = (data?.country || '').trim().toUpperCase();
          if (code && COUNTRY_TO_CURRENCY[code]) {
            detected = code;
            source = 'ip';
          }
        }
      } catch (_) {}

      if (!detected) {
        try {
          const res2 = await fetch(`https://ipwho.is/${encodeURIComponent(clientIp)}`, {
            signal: AbortSignal.timeout(1500),
            headers: { Accept: 'application/json' },
          });
          if (res2.ok) {
            const d2 = await res2.json();
            const code = (d2?.country_code || '').trim().toUpperCase();
            if (d2?.success !== false && code && COUNTRY_TO_CURRENCY[code]) {
              detected = code;
              source = 'ip';
              if (!region && d2.region) region = String(d2.region).trim();
              if (!city && d2.city) city = String(d2.city).trim();
              if (!headerTz && d2.timezone?.id) headerTz = String(d2.timezone.id).trim();
            }
          }
        } catch (_) {}
      }
    }
  }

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
      source,
    });
  }

  return NextResponse.json({
    country: null,
    countryName: null,
    currency: null,
    region: region || null,
    city: city || null,
    timezone: headerTz || null,
    source: null,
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
    const clientIp = getClientIp(request);
    const rl = rateLimit('geo_resolve_ip', clientIp, 30, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: getRateLimitHeaders(rl, 30) }
      );
    }

    const { url } = await request.json();
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }
    const direct = extractLatLng(url);
    if (direct) {
      return NextResponse.json({ ...direct, resolvedUrl: url });
    }

    let safeUrl;
    try {
      safeUrl = await assertSafeExternalUrl(url);
    } catch (e) {
      return NextResponse.json({ error: e.message || 'Blocked URL' }, { status: 400 });
    }

    let currentUrl = safeUrl.toString();
    let res = null;
    for (let hops = 0; hops < 5; hops++) {
      res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DineLabs/1.0)' }
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        const nextResolved = new URL(loc, currentUrl).toString();
        const verifiedNext = await assertSafeExternalUrl(nextResolved);
        currentUrl = verifiedNext.toString();
        const coordsInLoc = extractLatLng(currentUrl);
        if (coordsInLoc) {
          return NextResponse.json({ ...coordsInLoc, resolvedUrl: currentUrl });
        }
        continue;
      }
      break;
    }

    const finalUrl = currentUrl;
    let coords = extractLatLng(finalUrl);
    if (!coords && res && res.ok) {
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
