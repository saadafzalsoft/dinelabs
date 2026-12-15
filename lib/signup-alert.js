import { sendNotificationEmail } from './notifications';
import { escapeHtml, stripHeaderNewlines } from './security';

const DEFAULT_RECIPIENT = 'team@dinelabs.co';

function localTime(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(date);
  } catch {
    return '';
  }
}

/**
 * Subject and HTML of the "new sign-up" email to the Dinelabs team.
 * Every value comes from the sign-up form, so all of it is escaped.
 */
export function buildSignupAlert(tenant, { method = 'Email' } = {}) {
  const storeUrl = `https://dinelabs.co/${tenant.slug}`;
  const phone = String(tenant.phone || '').trim();
  const digits = phone.replace(/\D/g, '');
  // wa.me needs the country code, so only link numbers given in international form.
  const whatsappUrl = phone.startsWith('+') && digits ? `https://wa.me/${digits}` : '';
  const menu = tenant.signupMenu;
  const menuFiles = Array.isArray(menu?.files) ? menu.files.length : 0;

  const link = (href, label) =>
    `<a href="${escapeHtml(href)}" style="color:#dc2626">${escapeHtml(label)}</a>`;

  const rows = [
    ['Restaurant', escapeHtml(tenant.name)],
    ['Owner', escapeHtml(tenant.ownerName)],
    ['Phone', phone ? link(`tel:${phone.replace(/[^\d+]/g, '')}`, phone) : 'Not given'],
    ['Email', link(`mailto:${tenant.ownerEmail}`, tenant.ownerEmail)],
    ['Business type', escapeHtml(tenant.businessType)],
    ['Country', escapeHtml(tenant.country)],
    ['Their local time', escapeHtml(localTime(tenant.createdAt, tenant.timezone))],
    ['Storefront', link(storeUrl, storeUrl)],
    ['Heard about us', escapeHtml(tenant.heard)],
    ['Menu sent', [menu?.link ? escapeHtml(menu.link) : '', menuFiles ? `${menuFiles} file(s)` : ''].filter(Boolean).join(', ')],
    ['Signed up with', escapeHtml(method)],
  ].filter(([, value]) => value);

  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;padding:20px;color:#111827">
    <h2 style="margin:0 0 16px">New sign-up: ${escapeHtml(tenant.name)}</h2>
    <table style="border-collapse:collapse;width:100%">
      ${rows.map(([label, value]) => `<tr>
        <td style="padding:8px 12px 8px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${label}</td>
        <td style="padding:8px 0">${value}</td>
      </tr>`).join('')}
    </table>
    ${whatsappUrl ? `<p style="margin:20px 0 0"><a href="${whatsappUrl}" style="display:inline-block;padding:12px 18px;background:#16a34a;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:700">Message on WhatsApp</a></p>` : ''}
    <p style="margin:20px 0 0;color:#6b7280;font-size:13px">Reply to this email to write to the owner.</p>
  </div>`;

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
