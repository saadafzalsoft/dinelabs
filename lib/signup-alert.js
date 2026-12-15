import { sendNotificationEmail } from './notifications';
import { escapeHtml, stripHeaderNewlines } from './security';

const DEFAULT_RECIPIENT = 'team@dinelabs.co';
const SITE = 'https://dinelabs.co';

// Same colours and shapes as the site and the portals. Mail apps that block web fonts use the fallbacks.
const INK = '#14110F';
const MUTED = '#5A5A57';
const LINE = '#EAEAE8';
const FONT = "font-family:Poppins,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const SOURCES = { website: 'the website', app: 'the mobile app' };

function localTime(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone }).format(date);
  } catch {
    return '';
  }
}

const link = (href, label) =>
  `<a href="${escapeHtml(href)}" style="color:${INK};text-decoration:underline">${escapeHtml(label)}</a>`;

const button = (href, label, primary) =>
  `<a href="${escapeHtml(href)}" style="${FONT};display:inline-block;margin:0 8px 8px 0;padding:13px 22px;border:1px solid ${primary ? INK : '#DADAD7'};border-radius:999px;background:${primary ? INK : '#ffffff'};color:${primary ? '#ffffff' : INK};font-size:15px;line-height:20px;font-weight:600;text-decoration:none">${escapeHtml(label)}</a>`;

function section(title, rows) {
  const shown = rows.filter(([, value]) => value);
  return `<tr><td style="padding:24px 28px 4px;border-top:1px solid ${LINE}">
    <p style="${FONT};margin:0 0 8px;font-size:15px;line-height:22px;font-weight:600;color:${INK}">${title}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${shown.map(([label, value]) => `<tr>
        <td width="128" style="${FONT};padding:6px 12px 6px 0;font-size:14px;line-height:20px;color:${MUTED};vertical-align:top">${label}</td>
        <td style="${FONT};padding:6px 0;font-size:14px;line-height:20px;color:${INK};vertical-align:top;word-break:break-word">${value}</td>
      </tr>`).join('')}
    </table>
    <div style="height:16px;line-height:16px;font-size:0">&nbsp;</div>
  </td></tr>`;
}

/**
 * Subject and HTML of the "new sign-up" email to the Dinelabs team.
 * Every value comes from the sign-up form, so all of it is escaped.
 */
export function buildSignupAlert(tenant, { method = 'Email' } = {}) {
  const storeUrl = `${SITE}/${tenant.slug}`;
  const phone = String(tenant.phone || '').trim();
  const digits = phone.replace(/\D/g, '');
  const telUrl = `tel:${phone.replace(/[^\d+]/g, '')}`;
  // wa.me needs the country code, so only link numbers given in international form.
  const whatsappUrl = phone.startsWith('+') && digits ? `https://wa.me/${digits}` : '';
  const firstName = String(tenant.ownerName || '').trim().split(/\s+/)[0] || 'the owner';
  const menu = tenant.signupMenu;
  const menuFiles = Array.isArray(menu?.files) ? menu.files.length : 0;
  const source = SOURCES[tenant.signupSource];

  const buttons = [
    whatsappUrl ? button(whatsappUrl, 'Message on WhatsApp', true) : '',
    digits ? button(telUrl, `Call ${firstName}`, !whatsappUrl) : '',
    digits ? '' : button(`mailto:${tenant.ownerEmail}`, `Email ${firstName}`, true),
  ].join('');

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#F4F4F3">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml([tenant.ownerName, phone, tenant.country].filter(Boolean).join(' · '))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4F3"><tr><td align="center" style="padding:28px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
    <tr><td style="padding:0 4px 20px"><img src="${SITE}/assets/email/dinelabs-wordmark.png" width="120" height="24" alt="dinelabs" style="${FONT};display:block;border:0;color:${INK};font-size:20px;font-weight:700"></td></tr>
    <tr><td>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid ${LINE};border-radius:16px">
        <tr><td style="padding:28px 28px 20px">
          <span style="${FONT};display:inline-block;padding:4px 12px;border-radius:999px;background:#D5EEDD;color:#1F7A4D;font-size:13px;line-height:18px;font-weight:600">New sign-up</span>
          <h1 style="${FONT};margin:14px 0 4px;font-size:28px;line-height:36px;font-weight:600;letter-spacing:-0.02em;color:${INK};word-break:break-word">${escapeHtml(tenant.name)}</h1>
          <p style="${FONT};margin:0 0 20px;font-size:15px;line-height:22px;color:${MUTED}">${escapeHtml(tenant.businessType)} in ${escapeHtml(tenant.country)}${source ? `, signed up on ${source}` : ''}</p>
          ${buttons}
        </td></tr>
        ${section('Owner', [
          ['Name', escapeHtml(tenant.ownerName)],
          ['Phone', digits ? link(telUrl, phone) : 'Not given'],
          ['Email', link(`mailto:${tenant.ownerEmail}`, tenant.ownerEmail)],
          ['Their local time', escapeHtml(localTime(tenant.createdAt, tenant.timezone))],
        ])}
        ${section('Store', [
          ['Storefront', link(storeUrl, `dinelabs.co/${tenant.slug}`)],
          ['Heard about us', escapeHtml(tenant.heard)],
          ['Menu sent', [menu?.link ? escapeHtml(menu.link) : '', menuFiles ? `${menuFiles} ${menuFiles === 1 ? 'file' : 'files'}` : ''].filter(Boolean).join(', ')],
          ['Signed up with', escapeHtml(method)],
        ])}
      </table>
    </td></tr>
    <tr><td style="${FONT};padding:20px 4px 0;font-size:13px;line-height:20px;color:${MUTED}">Reply to this email to write to ${escapeHtml(firstName)}. See every store in <a href="${SITE}/super" style="color:${MUTED};text-decoration:underline">Super</a>.</td></tr>
  </table>
</td></tr></table>
</body></html>`;

  const subject = stripHeaderNewlines(`New sign-up: ${tenant.name} (${tenant.country})`).slice(0, 200);
  return { subject, html };
}

/**
 * Tells the team about a new store. Never throws: a mail problem must not affect the sign-up.
 * SIGNUP_ALERT_EMAIL overrides the recipient (several addresses: separate with commas).
 */
export async function sendSignupAlert(tenant, options) {
  try {
    const recipients = (process.env.SIGNUP_ALERT_EMAIL || DEFAULT_RECIPIENT)
      .split(',').map((s) => s.trim()).filter(Boolean);
    const { subject, html } = buildSignupAlert(tenant, options);
    const result = await sendNotificationEmail(recipients, subject, html, { replyTo: tenant.ownerEmail });
    if (!result?.sent && !result?.emulated) {
      console.error(`Sign-up alert not sent for store ${tenant.slug}:`, result?.error);
    }
  } catch (err) {
    console.error(`Sign-up alert failed for store ${tenant?.slug}:`, err);
  }
}
