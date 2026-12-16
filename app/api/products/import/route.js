import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { resolveTier } from '@/lib/plans';
import { rateLimit } from '@/lib/rate-limit';
import { createTranslationMap } from '@/lib/translate';

const MAX_PER_CALL = 100; // Manager sends bigger files in parts

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const names = (n) => (n && typeof n === 'object' ? Object.values(n) : [n]).map((v) => text(v, 200).toLowerCase()).filter(Boolean);
const isArabic = (s) => /[؀-ۿ]/.test(s);

/** { en, ar } from the two columns. A menu written only in Arabic may have its names in the main column. */
async function bothLanguages(main, ar, langs) {
  if (!main && !ar) return { en: '' };
  if (!ar && isArabic(main)) return createTranslationMap({ ar: main }, langs, 'ar');
  if (!main) return createTranslationMap({ ar }, langs, 'ar');
  return createTranslationMap(ar ? { en: main, ar } : { en: main }, langs, 'en');
}

async function inParallel(list, size, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); }
  }));
  return out;
}

/** Adds products from a menu file the owner has already reviewed. Existing products are never changed. */
export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const tid = tenantId.toString();
    if (!rateLimit('menu_import', tid, 60, 10 * 60).allowed) {
      return NextResponse.json({ error: 'Too many imports. Please wait a few minutes.' }, { status: 429 });
    }

    const body = await request.json().catch(() => null);
    if (!Array.isArray(body?.items) || !body.items.length || body.items.length > MAX_PER_CALL) {
      return NextResponse.json({ error: `Send 1 to ${MAX_PER_CALL} products at a time` }, { status: 400 });
    }

    const db = await getDb();
    const ids = [tid];
    try { ids.push(new ObjectId(tid)); } catch { /* not an ObjectId */ }
    const tenant = await db.collection('tenants').findOne({ _id: { $in: ids } });
    const langs = Array.isArray(tenant?.languages) && tenant.languages.length ? tenant.languages : ['en', 'ar'];

    const [existing, categories] = await Promise.all([
      db.collection('products').find({ tenantId: tid }, { projection: { name: 1, order: 1 } }).toArray(),
      db.collection('categories').find({ tenantId: tid }, { projection: { name: 1, order: 1 } }).toArray(),
    ]);
    const taken = new Set(existing.flatMap((p) => names(p.name)));
    const tier = tenant ? await resolveTier(db, tenant.tier) : null;
    const max = Number(tier?.caps?.maxProducts) || 0;
    const room = max > 0 ? Math.max(0, max - existing.length) : Infinity;

    const ready = [];
    const skipped = { invalid: 0, duplicate: 0, limit: 0 };
    for (const raw of body.items) {
      const it = {
        name: text(raw?.name, 120), ar: text(raw?.name_ar, 120), category: text(raw?.category, 60) || 'Menu',
        desc: text(raw?.description, 500), descAr: text(raw?.description_ar, 500), price: Number(raw?.price), sale: Number(raw?.sale_price) || 0,
      };
      const keys = [it.name, it.ar].filter(Boolean).map((s) => s.toLowerCase());
      if (!keys.length || !Number.isFinite(it.price) || it.price < 0 || raw?.price === '' || raw?.price === null) { skipped.invalid++; continue; }
      if (keys.some((k) => taken.has(k))) { skipped.duplicate++; continue; }
      if (ready.length >= room) { skipped.limit++; continue; }
      keys.forEach((k) => taken.add(k));
      ready.push(it);
    }

    // Categories the store doesn't have yet, in the order of the file.
    const catId = new Map(categories.flatMap((c) => names(c.name).map((n) => [n, String(c._id)])));
    let catOrder = categories.reduce((m, c) => Math.max(m, Number(c.order) || 0), -1) + 1;
    const newNames = [...new Map(ready.filter((r) => !catId.has(r.category.toLowerCase())).map((r) => [r.category.toLowerCase(), r.category])).values()];
    const newCats = await inParallel(newNames, 8, async (n) => ({ key: n.toLowerCase(), name: await bothLanguages(n, '', langs) }));
    const catDocs = newCats.map((c) => {
      const _id = new ObjectId().toString();
      catId.set(c.key, _id);
      return { _id, tenantId: tid, name: c.name, order: catOrder++, isPinned: false, isFeatured: false, isVisible: true, hidden: false, keep: false, createdAt: new Date() };
    });

    let order = existing.reduce((m, p) => Math.max(m, Number(p.order) || 0), 99) + 1; // after the current menu, in file order
    const docs = (await inParallel(ready, 8, async (r) => ({
      r, name: await bothLanguages(r.name, r.ar, langs), description: await bothLanguages(r.desc, r.descAr, langs),
    }))).map(({ r, name, description }) => ({
      _id: new ObjectId().toString(), tenantId: tid, name, description,
      price: r.price, discountedPrice: r.sale > 0 && r.sale < r.price ? r.sale : 0, imageUrl: '',
      categories: [catId.get(r.category.toLowerCase())], modifierGroups: [], labels: [], availability: 'always', keep: false,
      isAvailable: true, isFeatured: false, variations: [], addons: [], removals: [], order: order++, createdAt: new Date(),
    }));

    if (catDocs.length) await db.collection('categories').insertMany(catDocs);
    if (docs.length) await db.collection('products').insertMany(docs);
    return NextResponse.json({ success: true, added: docs.length, categoriesAdded: catDocs.length, skipped });
  } catch (error) {
    console.error('Menu import error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
