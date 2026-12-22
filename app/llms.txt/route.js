// /llms.txt: a plain-text summary of Dinelabs for AI assistants.
import { llmsText } from '@/lib/llms-text';

export const dynamic = 'force-static';

export function GET() {
  return new Response(llmsText(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
