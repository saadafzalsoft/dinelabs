// Google Places (New) for the checkout address search, used when GOOGLE_MAPS_API_KEY is set on the server.
// The key never reaches the browser: the storefront calls /api/geo/search, /api/geo/place and /api/geo/reverse.
// Billing: autocomplete requests that share a session token with the Place Details call that ends them are
// charged as one session, so the storefront sends one token per search and starts a new one after each pick.
// Needs "Places API (New)" (and "Geocoding API" for "Add my current location") enabled on the key's project.

const KEY = () => process.env.GOOGLE_MAPS_API_KEY || '';
const PLACES = 'https://places.googleapis.com/v1';
const TIMEOUT_MS = 4000;

export const googleConfigured = () => !!KEY();

async function call(url, init = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`google ${r.status} ${d?.error?.status || d?.status || ''}`.trim());
    return d;
  } finally {
    clearTimeout(timer);
  }
}

const cleanToken = (s) => (/^[A-Za-z0-9_-]{8,64}$/.test(String(s || '')) ? String(s) : undefined);
const cleanLang = (l) => (/^[a-z]{2}(-[A-Z]{2})?$/.test(String(l || '')) ? String(l) : 'en');

/** Suggestions while typing: near the store's pin (with distance) or inside the store's country. */
export async function googleAutocomplete(input, { near, country, lang, session } = {}) {
  const body = { input, languageCode: cleanLang(lang), sessionToken: cleanToken(session) };
  if (near) {
    const center = { latitude: near.lat, longitude: near.lng };
    body.locationBias = { circle: { center, radius: 50000 } };
    body.origin = center;
  } else if (country) {
    body.includedRegionCodes = [country.toLowerCase()];
  }
  const d = await call(`${PLACES}/places:autocomplete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY() },
    body: JSON.stringify(body),
  });
  return (d.suggestions || []).map((s) => s.placePrediction).filter(Boolean).map((p) => ({
    id: 'g:' + p.placeId,
    ref: p.placeId,
    label: p.structuredFormat?.mainText?.text || p.text?.text || '',
    sub: p.structuredFormat?.secondaryText?.text || '',
    street: '', house: '', place: '', area: '', city: '', country: '',
    ...(Number.isFinite(p.distanceMeters) ? { km: +(p.distanceMeters / 1000).toFixed(1) } : {}),
  })).filter((x) => x.label);
}

/** Address parts from Google components (Places uses longText/types, Geocoding uses long_name/types). */
function fromComponents(list, label) {
  const get = (...types) => {
    for (const t of types) {
      const c = (list || []).find((x) => (x.types || []).includes(t));
      if (c) return c.longText || c.long_name || '';
    }
    return '';
  };
  const cc = (list || []).find((x) => (x.types || []).includes('country'));
  const street = get('route');
  const house = [get('street_number'), get('premise'), get('subpremise')].filter(Boolean).join(', ');
  const area = get('sublocality_level_1', 'sublocality', 'neighborhood', 'administrative_area_level_3');
  const city = get('locality', 'postal_town', 'administrative_area_level_2', 'administrative_area_level_1');
  // A named place (a mall, a tower) that isn't just the street becomes the building line.
  const place = label && label !== street && !label.startsWith(street + ' ') && !/^\d/.test(label) ? label : '';
  return { street, house, place, area: area || city, city, country: String(cc?.shortText || cc?.short_name || '').toUpperCase() };
}

/** The picked suggestion's position and address parts (ends the billing session). */
export async function googlePlace(placeId, { lang, session, label } = {}) {
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(String(placeId || ''))) return null;
  const q = new URLSearchParams({ languageCode: cleanLang(lang) });
  const tok = cleanToken(session);
  if (tok) q.set('sessionToken', tok);
  const d = await call(`${PLACES}/places/${placeId}?${q}`, {
    // Essentials fields only (location, address parts), the cheapest Place Details tier.
    headers: { 'X-Goog-Api-Key': KEY(), 'X-Goog-FieldMask': 'id,location,addressComponents,formattedAddress' },
  });
  const lat = d.location?.latitude, lng = d.location?.longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return {
    id: 'g:' + (d.id || placeId),
    label: label || d.formattedAddress || '',
    sub: d.formattedAddress || '',
    ...fromComponents(d.addressComponents, label),
    lat: +lat.toFixed(6), lng: +lng.toFixed(6),
  };
}

/** The address at the customer's location (Geocoding API). */
export async function googleReverse(point, { lang } = {}) {
  const q = new URLSearchParams({ latlng: `${point.lat},${point.lng}`, language: cleanLang(lang), key: KEY() });
  const d = await call(`https://maps.googleapis.com/maps/api/geocode/json?${q}`);
  if (d.status !== 'OK' && d.status !== 'ZERO_RESULTS') throw new Error('google geocode ' + d.status);
  const r = (d.results || []).find((x) => !(x.types || []).includes('plus_code')) || (d.results || [])[0];
  if (!r) return null;
  const parts = fromComponents(r.address_components, '');
  const label = [parts.street, parts.house].filter(Boolean).join(' ') || parts.area || r.formatted_address;
  return { id: 'g:' + r.place_id, label, sub: r.formatted_address || '', ...parts, lat: point.lat, lng: point.lng };
}
