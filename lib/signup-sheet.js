// The team's Google Sheet of new sign-ups (an Apps Script web app that adds one row per POST).
const DEFAULT_SHEET_URL = 'https://script.google.com/macros/s/AKfycbxh-fD4TYj-jb4Km07YB5XyuUEV_YMXNK3A25-ktVM7KexmzmSRhAb9NUr2D5pWko-R/exec';
const TIMEOUT_MS = 20 * 1000;

// Every value comes from the sign-up form. Dropping a leading = + - @ stops it running as a formula in the sheet.
const text = (value) => String(value || '').replace(/\s+/g, ' ').trim().replace(/^[=+\-@\s]+/, '').slice(0, 200);

// "+961 71 234 567" and "00961 71234567" both become "+96171234567".
function internationalPhone(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (raw.startsWith('+')) return `+${digits}`;
  return digits.startsWith('00') ? `+${digits.slice(2)}` : digits;
}

export function buildSheetRow(tenant) {
  return {
    name: text(tenant.ownerName),
    restaurant: text(tenant.name),
    phone: internationalPhone(tenant.phone),
    email: text(tenant.ownerEmail),
    country: text(tenant.country),
    city: '', // not asked at sign-up; tenant.region is only a guess from the IP address
  };
}

/**
 * Adds a new sign-up to the team's sheet. Never throws: a problem here must not affect the sign-up.
 * SIGNUP_SHEET_URL overrides the address. Outside production nothing is sent unless it is set.
 */
export async function sendSignupToSheet(tenant) {
  try {
    const url = process.env.SIGNUP_SHEET_URL || (process.env.NODE_ENV === 'production' ? DEFAULT_SHEET_URL : '');
    if (!url) return;
    // Google runs the script, then answers with a redirect to the result; fetch follows it.
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSheetRow(tenant)),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = await res.text();
    let ok = false;
    try { ok = JSON.parse(answer).ok === true; } catch { /* Google sends an HTML page when the script fails */ }
    if (!ok) console.error(`Sign-up not added to the sheet for store ${tenant.slug}: HTTP ${res.status}`);
  } catch (err) {
    console.error(`Sign-up not added to the sheet for store ${tenant?.slug}:`, err?.message || err);
  }
}
