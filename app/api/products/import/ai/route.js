// Reads a menu from photos or a PDF with Claude and returns the products for the owner to review.
// Nothing is saved here: the Manager shows the list, then saves it with /api/products/import.
// Needs ANTHROPIC_API_KEY in .env. The answer is streamed as lines of JSON ({ found } while reading,
// then { items } or { error }) so a long menu does not hit a proxy timeout.
import Anthropic from '@anthropic-ai/sdk';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';

// The small model: about 1 cent per menu.
const MODEL = 'claude-haiku-5-5';
const MAX_FILES = 10;
const MAX_TOTAL = 9 * 1024 * 1024; // proxy.js buffers request bodies up to 10 MB
const MAX_ITEMS = 1000;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const str = { type: 'string' };
const num = { type: 'number' };
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'name_ar', 'category', 'price', 'sale_price', 'description', 'description_ar', 'sizes'],
        properties: {
          name: str, name_ar: str, category: str, price: num, sale_price: num, description: str, description_ar: str,
          sizes: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['name', 'name_ar', 'price'], properties: { name: str, name_ar: str, price: num } },
          },
        },
      },
    },
  },
};

const SYSTEM = `You read restaurant menus from photos or PDF pages and list every product on them, so the restaurant can add them to its online ordering page.

For each dish or drink with a price:
- name: the English name. name_ar: the Arabic name. When the menu shows only one language, translate the name into the other. Keep brand and dish names that are usually not translated (for example "Shawarma", "Pepsi").
- category: the menu section it is under, in English (for example "Burgers", "Hot drinks"). Use "Menu" when there are no sections.
- price: the number exactly as printed, in the menu's own currency, without symbols or thousands separators (450,000 becomes 450000; 4.50 stays 4.5).
- sale_price: the new price when an old price is crossed out and a lower one is shown; otherwise 0.
- sizes: when one product has several sizes or portions with different prices (Small/Large, Sandwich/Plate, 250 g/500 g), list each with its full price, and set price to the lowest one. Otherwise an empty list.
- description and description_ar: the ingredients or description printed on the menu, in both languages. Use "" when the menu has none: never invent one.

Leave out section headings, prices of add-ons and extras that are not products on their own, and anything you cannot read clearly. List each product once, even when it appears on two pages.`;

const line = (o) => JSON.stringify(o) + '\n';
const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v) * 100) / 100 : 0);

function tidy(items) {
  return (Array.isArray(items) ? items : []).slice(0, MAX_ITEMS).map((it) => {
    const sizes = (Array.isArray(it.sizes) ? it.sizes : [])
      .map((s) => ({ name: clean(s.name, 60), name_ar: clean(s.name_ar, 60), price: money(s.price) }))
      .filter((s) => (s.name || s.name_ar) && s.price > 0)
      .slice(0, 12);
    const price = sizes.length > 1 ? Math.min(...sizes.map((s) => s.price)) : money(it.price);
    const sale = money(it.sale_price);
    return {
      name: clean(it.name, 200), name_ar: clean(it.name_ar, 200), category: clean(it.category, 80) || 'Menu',
      price, sale_price: sale > 0 && sale < price ? sale : 0,
      description: clean(it.description, 600), description_ar: clean(it.description_ar, 600),
      sizes: sizes.length > 1 ? sizes : [],
    };
  }).filter((it) => (it.name || it.name_ar) && it.price > 0);
}

export async function POST(request) {
  const tenantId = await getAuthorizedTenantId(request, getDb);
  if (!tenantId) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: 'Reading menus from photos is not set up yet. Please use a CSV file for now.' }, { status: 503 });
  }
  const tid = tenantId.toString();
  if (!rateLimit('menu_ai_hour', tid, 6, 60 * 60).allowed || !rateLimit('menu_ai_day', tid, 20, 24 * 60 * 60).allowed) {
    return Response.json({ error: 'You have read many menus today. Please try again later.' }, { status: 429 });
  }

  const form = await request.formData().catch(() => null);
  const files = form ? form.getAll('file').filter((f) => f && typeof f.arrayBuffer === 'function') : [];
  if (!files.length || files.length > MAX_FILES) {
    return Response.json({ error: `Choose 1 to ${MAX_FILES} photos, or one PDF.` }, { status: 400 });
  }
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) {
    return Response.json({ error: 'These files are too big together. Use fewer pages or a smaller PDF (9 MB at most).' }, { status: 400 });
  }
  const content = [];
  for (const f of files) {
    const type = String(f.type || '').toLowerCase();
    const data = Buffer.from(await f.arrayBuffer()).toString('base64');
    if (type === 'application/pdf') content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } });
    else if (IMAGE_TYPES.includes(type)) content.push({ type: 'image', source: { type: 'base64', media_type: type, data } });
    else return Response.json({ error: 'Use photos (JPG, PNG, WebP) or a PDF.' }, { status: 400 });
  }

  let currency = '';
  try {
    const ids = [tid];
    if (ObjectId.isValid(tid)) ids.push(new ObjectId(tid));
    const tenant = await (await getDb()).collection('tenants').findOne({ _id: { $in: ids } }, { projection: { baseCurrency: 1 } });
    currency = clean(tenant?.baseCurrency, 8);
  } catch { /* the hint is optional */ }
  content.push({
    type: 'text',
    text: `List every product on ${files.length > 1 ? 'these menu pages' : 'this menu'}.${currency ? ` The restaurant's prices are usually in ${currency}.` : ''}`,
  });

  const client = new Anthropic();
  const body = new ReadableStream({
    async start(controller) {
      const send = (o) => controller.enqueue(new TextEncoder().encode(line(o)));
      try {
        const stream = client.messages.stream({
          model: MODEL,
          max_tokens: 64000,
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
          system: SYSTEM,
          messages: [{ role: 'user', content }],
        });
        let text = '', found = 0;
        stream.on('text', (delta) => {
          text += delta;
          const n = (text.match(/"description_ar"/g) || []).length;
          if (n !== found) { found = n; send({ found }); }
        });
        const message = await stream.finalMessage();
        if (message.stop_reason === 'refusal') { send({ error: 'This file could not be read as a menu. Try clearer photos.' }); return; }
        if (message.stop_reason === 'max_tokens') { send({ error: 'This menu is too long to read at once. Send fewer pages at a time.' }); return; }
        const out = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        let parsed = null;
        try { parsed = JSON.parse(out); } catch { /* handled below */ }
        const items = tidy(parsed?.items);
        if (!items.length) { send({ error: 'No products with prices were found. Try clearer photos of the menu.' }); return; }
        send({ items });
      } catch (error) {
        if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
          console.error('[menu-ai] the Anthropic API key was refused:', error.message);
          send({ error: 'Reading menus is not available right now. Please use a CSV file for now.' });
        } else if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError) {
          send({ error: 'The menu reader is busy. Please try again in a minute.' });
        } else if (error instanceof Anthropic.BadRequestError) {
          console.error('[menu-ai] request refused:', error.message);
          send({ error: 'This file could not be read. Try photos instead of a PDF, or fewer pages.' });
        } else {
          console.error('[menu-ai] failed:', error);
          send({ error: 'Reading the menu failed. Please try again.' });
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}
