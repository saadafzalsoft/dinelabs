import { NextResponse } from 'next/server';
import { translateText } from '@/lib/translate';
import { getSessionFromRequest } from '@/lib/auth';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

export async function POST(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session || (session.role !== 'manager' && session.role !== 'superadmin')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const clientIp = getClientIp(request);
    const rl = rateLimit('translate_ip', clientIp, 60, 60);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Translation rate limit exceeded' },
        { status: 429, headers: getRateLimitHeaders(rl, 60) }
      );
    }

    const { text, targetLang } = await request.json();
    if (!text || typeof text !== 'string') {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }

    const translated = await translateText(text.slice(0, 2000), targetLang || 'ar');
    return NextResponse.json({ translated });
  } catch (error) {
    console.error('Translation API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
