// Dinelabs has two plans: Free (t0) and Premium (t2).
// Older stores may still carry tier 1 / 3 (Starter / Enterprise): they are treated as Premium.

const ALL_LANGS = ['en', 'ar', 'ka', 'ru', 'es', 'fr', 'de', 'it'];

export const FREE_TIER = {
  _id: 't0', name: 'Free', tag: 'Free', price: 0, priceAnnual: 0, lv: 0,
  caps: {
    maxProducts: 50, maxTables: 3, maxCategories: 0, maxTranslations: 2, langs: ['en', 'ar'],
    modes: { delivery: 0, pickup: 1, dinein: 0 }, channels: { email: 0, telegram: 0 }
  }
};

export const PREMIUM_TIER = {
  _id: 't2', name: 'Premium', tag: 'Premium', price: 37, priceAnnual: 370, lv: 2,
  caps: {
    maxProducts: 0, maxTables: 0, maxCategories: 0, maxTranslations: ALL_LANGS.length, langs: ALL_LANGS,
    modes: { delivery: 1, pickup: 1, dinein: 1 }, channels: { email: 1, telegram: 1 }
  }
};

export const TIERS_SEED = [FREE_TIER, PREMIUM_TIER];

/** true when a tenant.tier value (0, '0', 't0', 'free', undefined) means the Free plan. */
export function isFreeTierValue(tier) {
  if (tier === undefined || tier === null || tier === '') return true;
  const s = String(tier).toLowerCase();
  return s === '0' || s === 't0' || s === 'free';
}

/** The tier _id ('t0' | 't2') a tenant.tier value belongs to. */
export function planIdFor(tier) {
  return isFreeTierValue(tier) ? 't0' : 't2';
}

/**
 * The tier document for a tenant.tier value. Reads the tiers collection so Super Admin edits
 * to a plan apply, and falls back to the built-in definition when the document is missing.
 */
export async function resolveTier(db, tier) {
  const id = planIdFor(tier);
  const base = id === 't0' ? FREE_TIER : PREMIUM_TIER;
  let doc = null;
  try { doc = await db.collection('tiers').findOne({ _id: id }); } catch { /* use defaults */ }
  if (!doc) return { ...base, caps: { ...base.caps } };
  return { ...base, ...doc, tag: base.tag, caps: { ...base.caps, ...(doc.caps || {}) } };
}
