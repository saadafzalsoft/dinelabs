// /index.md: the homepage as Markdown for AI agents. proxy.js serves it at / when a request
// asks for text/markdown.
import { llmsText } from '@/lib/llms-text';

export const dynamic = 'force-static';

export function GET() {
  return new Response(llmsText(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
