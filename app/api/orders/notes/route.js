import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';
import { translateDetected } from '@/lib/translate';

const LANGS = ['en', 'ar']; // the languages Manager can be used in
const clean = (v) => String(v || '').trim().slice(0, 500);
const worthIt = (s) => /\p{L}{2}/u.test(s) && s !== '[Test order]';

/**
 * What customers wrote on these orders (the order note and the note on each item), in the language the
 * manager reads. A note already in that language is left out. Each note is translated once and kept on its order.
 */
export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const tid = tenantId.toString();
    const body = await request.json().catch(() => null);
    const lang = String(body?.lang || '');
    const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.map(String))].slice(0, 50) : [];
    if (!LANGS.includes(lang) || !ids.length) return NextResponse.json({ error: 'lang and ids are required' }, { status: 400 });

    const db = await getDb();
    const orders = await db.collection('orders')
      .find({ _id: { $in: ids }, tenantId: tid }, { projection: { note: 1, notes: 1, 'items.note': 1, 'items.notes': 1, notesTr: 1 } })
      .toArray();

    const out = {};
    const todo = [];
    for (const o of orders) {
      if (o.notesTr?.[lang]) { out[o._id] = o.notesTr[lang]; continue; }
      const parts = [['note', clean(o.note || o.notes)], ...(o.items || []).map((it, i) => [String(i), clean(it?.notes || it?.note)])].filter(([, s]) => worthIt(s));
      if (parts.length) todo.push({ id: o._id, parts });
    }

    if (todo.length) {
      if (!rateLimit('order_notes', tid, 60, 10 * 60).allowed) return NextResponse.json({ orders: out, pending: true });
      const texts = [...new Set(todo.flatMap((o) => o.parts.map(([, s]) => s)))];
      const done = await translateDetected(texts, lang);
      // Translation is down or not set up: the notes stay as written, and nothing is saved so it can be tried again.
      if (!done) return NextResponse.json({ orders: out, pending: true });
      const byText = new Map(texts.map((s, i) => [s, done[i]]));
      await Promise.all(todo.map(async ({ id, parts }) => {
        const tr = { note: '', items: {} };
        for (const [k, s] of parts) {
          const v = byText.get(s);
          if (!v) continue;
          if (k === 'note') tr.note = v; else tr.items[k] = v;
        }
        out[id] = tr;
        await db.collection('orders').updateOne({ _id: id, tenantId: tid }, { $set: { [`notesTr.${lang}`]: tr } });
      }));
    }
    return NextResponse.json({ orders: out });
  } catch (error) {
    console.error('Order notes translation error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
