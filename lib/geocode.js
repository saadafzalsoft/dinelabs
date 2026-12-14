// Address suggestions for the storefront checkout (autocomplete and "Add my current location").
// Google Places when GOOGLE_MAPS_API_KEY is set (lib/googlePlaces.js); otherwise, or when Google fails, Photon (OpenStreetMap data, https://photon.komoot.io): free, no key. The browser only talks to
// /api/geo/search and /api/geo/reverse, so the provider can be swapped (self-hosted Photon, Google Places)
// without touching the storefront. Answers are cached in memory for 10 minutes.

import { googleConfigured, googleAutocomplete, googlePlace, googleReverse } from './googlePlaces';

const PHOTON = process.env.PHOTON_URL || 'https://photon.komoot.io';
const UA = 'Dinelabs/1.0 (+https://dinelabs.co)';
const TTL_MS = 10 * 60 * 1000;
const MAX_CACHE = 1000;
const cache = new Map();

function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (hit) cache.delete(key);
  return undefined;
}
function remember(key, value) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, { at: Date.now(), value });
}

// Photon has English, German and French names; anything else gets the local names.
const photonLang = (lang) => (['en', 'de', 'fr'].includes(lang) ? lang : 'default');

const num = (v) => { if (v === null || v === undefined || String(v).trim() === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
export function validPoint(lat, lng) {
  const a = num(lat), b = num(lng);
  return a !== null && b !== null && Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lng: b } : null;
}

function kmBetween(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** One Photon feature as the storefront needs it. */
function shape(f) {
  const p = f.properties || {};
  const [lng, lat] = (f.geometry && f.geometry.coordinates) || [];
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const isStreet = p.type === 'street' || p.osm_key === 'highway';
  const street = isStreet ? (p.name || '') : (p.street || '');
  const house = p.housenumber || '';
  const place = !isStreet && p.name && p.name !== street ? p.name : '';
  const area = p.district || p.locality || p.suburb || '';
  const city = p.city || p.town || p.village || p.county || '';
  const label = [place, [street, house].filter(Boolean).join(' ')].filter(Boolean).join(', ') || area || city || p.name || '';
  const sub = [area, city !== label ? city : '', p.country].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(', ');
  if (!label) return null;
  return {
    id: `${p.osm_type || ''}${p.osm_id || ''}` || `${lat},${lng}`,
    label, sub, street, house, place, area: area || city, city,
    country: String(p.countrycode || '').toUpperCase(),
    lat: +lat.toFixed(6), lng: +lng.toFixed(6),
  };
}

async function photon(path, params) {
  const url = new URL(path, PHOTON);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal });
    if (!r.ok) throw new Error('geocoder ' + r.status);
    const d = await r.json();
    return Array.isArray(d.features) ? d.features : [];
  } finally {
    clearTimeout(timer);
  }
}

/** Suggestions for what the customer typed, nearest to the store first; far-away places are left out. */
// Works in any country: with the store's pin, places near it come first and far ones are dropped; a store without a
// pin passes its ISO country code instead, so only that country's places are suggested.
export async function searchAddress(q, { near, country, countryName, lang = 'en', maxKm = 80, session } = {}) {
  const query = String(q || '').trim().slice(0, 120);
  if (query.length < 3) return [];
  const cc = /^[A-Za-z]{2}$/.test(String(country || '')) ? String(country).toUpperCase() : '';
  if (googleConfigured()) {
    const gkey = `gs|${query.toLowerCase()}|${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}|${cc}|${lang}`;
    const ghit = cached(gkey);
    if (ghit) return ghit;
    try {
      let out = await googleAutocomplete(query, { near, country: cc, lang, session });
      if (near) out = out.filter((x) => x.km === undefined || x.km <= maxKm);
      out = out.slice(0, 6);
      remember(gkey, out);
      return out;
    } catch (e) {
      console.error('Google autocomplete failed, using Photon:', e?.message || e);
    }
  }
  const key = `s|${query.toLowerCase()}|${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}|${cc}|${lang}`;
  const hit = cached(key);
  if (hit) return hit;
  // No pin to search around: naming the country makes the geocoder look inside it instead of worldwide.
  const asked = !near && cc && countryName ? `${query}, ${countryName}` : query;
  const feats = await photon('/api/', { q: asked, limit: near ? 12 : 25, lang: photonLang(lang), lat: near?.lat, lon: near?.lng });
  const seen = new Set();
  let out = feats.map(shape).filter(Boolean).filter((x) => {
    const k = x.label + '|' + x.sub;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (cc && !near) out = out.filter((x) => !x.country || x.country === cc);
  if (near) out = out.map((x) => ({ ...x, km: +kmBetween(near, x).toFixed(1) })).filter((x) => x.km <= maxKm).sort((a, b) => a.km - b.km);
  out = out.slice(0, 6);
  remember(key, out);
  return out;
}

/** The address at a point (for "Add my current location"). */
export async function reverseAddress(point, { lang = 'en' } = {}) {
  const key = `r|${point.lat.toFixed(4)},${point.lng.toFixed(4)}|${lang}`;
  const hit = cached(key);
  if (hit !== undefined) return hit;
  if (googleConfigured()) {
    try {
      const g = await googleReverse(point, { lang });
      if (g) { remember(key, g); return g; }
    } catch (e) {
      console.error('Google reverse geocode failed, using Photon:', e?.message || e);
    }
  }
  const feats = await photon('/reverse', { lat: point.lat, lon: point.lng, lang: photonLang(lang), limit: 1 });
  const out = feats.length ? shape(feats[0]) : null;
  remember(key, out);
  return out;
}

/** Position and address parts of a picked Google suggestion. */
export async function placeAddress(ref, { lang = 'en', session, label } = {}) {
  if (!googleConfigured()) return null;
  const key = `p|${ref}|${lang}`;
  const hit = cached(key);
  if (hit !== undefined) return { ...hit, label: label || hit.label };
  const out = await googlePlace(ref, { lang, session, label });
  if (out) remember(key, out);
  return out;
}
