import { PAGES, LEGAL, urlFor } from '@/lib/routes';
import { DOMAIN } from '@/lib/routes';
import { getDb } from '@/lib/db';

// Stores come and go, so the list is read when a search engine asks for it.
export const dynamic = 'force-dynamic';

const STARTED = new Date(); // website pages change with a deploy

/** Every live store that has a menu. */
async function stores() {
  try {
    const db = await getDb();
    const withMenu = new Set((await db.collection('products').distinct('tenantId')).map(String));
    const list = await db.collection('tenants').find({ status: 'active' }, { projection: { slug: 1, updatedAt: 1, createdAt: 1 } }).toArray();
    return list.filter((t) => t.slug && withMenu.has(String(t._id))).map((t) => {
      const at = new Date(t.updatedAt || t.createdAt || 0);
      return { url: `${DOMAIN}/${t.slug}`, ...(at.getTime() > 0 ? { lastModified: at } : {}) };
    });
  } catch (error) {
    console.error('Sitemap stores error:', error);
    return [];
  }
}

export default async function sitemap() {
  const out = [];
  for (const p of PAGES) for (const lang of ['en', 'ar']) {
    if (lang === 'ar' && LEGAL.includes(p.page)) continue; // English text; the Arabic URL points to English
    const languages = LEGAL.includes(p.page) ? undefined : { en: DOMAIN + urlFor(p.page, p.prod, 'en'), ar: DOMAIN + urlFor(p.page, p.prod, 'ar'), 'x-default': DOMAIN + urlFor(p.page, p.prod, 'en') };
    out.push({ url: DOMAIN + urlFor(p.page, p.prod, lang), lastModified: STARTED, ...(languages ? { alternates: { languages } } : {}) });
  }
  return [...out, ...(await stores())];
}
