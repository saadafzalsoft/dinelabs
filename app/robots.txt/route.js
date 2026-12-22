// /robots.txt. Search engines and AI assistants are welcome. Written by hand (not app/robots.js)
// so it can carry a Content-Signal line, which says how AI may use the pages.
import { DOMAIN } from '@/lib/routes';

export const dynamic = 'force-static';

const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended'];
const DISALLOW = ['/manager', '/manager/', '/super', '/super/', '/api/'];
const SIGNAL = 'search=yes, ai-input=yes, ai-train=yes';

function group(agent) {
  return [`User-Agent: ${agent}`, `Content-Signal: ${SIGNAL}`, 'Allow: /', ...DISALLOW.map((d) => `Disallow: ${d}`)].join('\n');
}

export function GET() {
  const text = ['*', ...AI_BOTS].map(group).join('\n\n') + `\n\nSitemap: ${DOMAIN}/sitemap.xml\n`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
