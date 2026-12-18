import { ObjectId } from 'mongodb';

// An owner who deletes their account (Manager or the app) is switched off at once and their stores go offline.
// 30 days later this deletes the login and the stores they own, with everything in them, for good.
// Until then the team can undo it: set the user's status back to 'active' (and each store's to 'active').
export const DELETE_AFTER_DAYS = 30;

// Everything that belongs to one store (the same list as deleting a store in Super).
const STORE_DATA = ['orders', 'products', 'categories', 'modifierGroups', 'tables', 'promotions', 'page_views', 'notifications', 'support_tickets'];

const idsOf = (id) => {
  const s = String(id);
  return ObjectId.isValid(s) && s.length === 24 ? [s, new ObjectId(s)] : [s];
};

/** Fields the DELETE handler adds next to the existing deactivate/archive, to mark a request made by the person. */
export const deletionRequest = (email, at = new Date()) => ({ deletionRequestedAt: at, deletionRequestedBy: email });

/** Deletes accounts and stores whose deletion was requested more than 30 days ago and not undone. Returns counts. */
export async function purgeDeletedAccounts(db, now = new Date()) {
  const cutoff = new Date(now.getTime() - DELETE_AFTER_DAYS * 24 * 60 * 60 * 1000);
  const done = { users: 0, stores: 0 };

  // Only stores the person owned. A store archived because a staff member deleted their own login stays archived.
  const stores = await db.collection('tenants')
    .find({ status: 'archived', deletionRequestedAt: { $lte: cutoff }, deletionRequestedBy: { $type: 'string' } })
    .toArray();
  for (const t of stores) {
    if (String(t.ownerEmail || '').toLowerCase() !== t.deletionRequestedBy) continue;
    // The same conditions again, so a store restored a moment ago stays.
    const gone = await db.collection('tenants').deleteOne({ _id: t._id, status: 'archived', deletionRequestedAt: { $lte: cutoff } });
    if (!gone.deletedCount) continue;
    const ids = idsOf(t._id);
    await Promise.all([
      ...STORE_DATA.map((c) => db.collection(c).deleteMany({ tenantId: { $in: ids } })),
      db.collection('counters').deleteOne({ _id: `orderNo:${String(t._id)}` }),
      // Other logins of that store only; logins that also manage another store are left alone.
      db.collection('users').deleteMany({ tenantId: { $in: ids }, role: { $ne: 'superadmin' }, email: { $ne: t.deletionRequestedBy } }),
    ]);
    done.stores += 1;
    await log(db, `Deleted store ${t.slug || t._id} ${DELETE_AFTER_DAYS} days after its owner deleted their account`, String(t._id));
  }

  const users = await db.collection('users')
    .find({ status: 'deactivated', deletionRequestedAt: { $lte: cutoff }, role: { $ne: 'superadmin' } })
    .toArray();
  for (const u of users) {
    const gone = await db.collection('users').deleteOne({ _id: u._id, status: 'deactivated', deletionRequestedAt: { $lte: cutoff } });
    if (!gone.deletedCount) continue;
    await Promise.all([
      db.collection('email_verifications').deleteMany({ email: u.email }),
      u.appleId ? db.collection('apple_tokens').deleteOne({ _id: String(u.appleId) }) : null,
    ]);
    done.users += 1;
    await log(db, `Deleted a login (${u.role || "user"}) ${DELETE_AFTER_DAYS} days after it was deleted in Manager or the app`, u.tenantId ? String(u.tenantId) : null);
  }
  return done;
}

const log = (db, detail, tenantId) => db.collection('super_activity').insertOne({
  _id: new ObjectId().toString(), actor: 'system', action: 'account.purge', ...(tenantId ? { tenantId } : {}), detail, createdAt: new Date(),
}).catch(() => {});
