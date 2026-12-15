import { getDb } from './db.js';

export async function getTenantBySlug(slug) {
  if (!slug) return null;
  const db = await getDb();
  return await db.collection('tenants').findOne(
    { slug: slug.toLowerCase() },
    { projection: { managerPasswordPlain: 0, billing: 0, ledger: 0, notifications: 0, assignedNotifications: 0, ownerEmail: 0, heard: 0, signupSource: 0, notes: 0 } }
  );
}

export async function getTenantProducts(tenantId) {
  const db = await getDb();
  return await db.collection('products')
    .find({ tenantId: tenantId.toString() })
    .sort({ order: 1 })
    .toArray();
}

export async function getTenantCategories(tenantId) {
  const db = await getDb();
  return await db.collection('categories')
    .find({ tenantId: tenantId.toString() })
    .sort({ order: 1 })
    .toArray();
}

export async function getTenantModifierGroups(tenantId) {
  const db = await getDb();
  return await db.collection('modifierGroups')
    .find({ tenantId: tenantId.toString() })
    .toArray();
}
