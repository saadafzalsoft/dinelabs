import { ObjectId } from 'mongodb';

// A free Premium trial is: a Premium tier + billing.trial === true + trialEndsAt.
// (trialEndsAt alone is not a trial: every sign-up gets one while staying on the Free tier.)
export const TRIAL_MONTHS = [1, 3, 6];

/** The same day N months later; the last day of the month when that day doesn't exist (31 Jan + 1 = 28 Feb). */
export function addMonths(from, months) {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return d;
}

/** The tenant fields that put a store on a free Premium trial until `endsAt`. */
export function trialFields(endsAt, now = new Date()) {
  return {
    tier: 2,
    trialEndsAt: endsAt,
    billing: {
      cycle: 'monthly', amount: 0, trial: true, st: 'new', last: 'None yet', m: '',
      start: now.toISOString().slice(0, 10), renewal: endsAt.toISOString().slice(0, 10),
    },
  };
}

export const isOnTrial = (tenant) => tenant?.billing?.trial === true && !!tenant.trialEndsAt;

/** Moves stores whose trial is over to Free. A recorded payment or a plan change clears billing.trial, so those stay. */
export async function endExpiredTrials(db, now = new Date()) {
  const over = await db.collection('tenants')
    .find({ 'billing.trial': true, trialEndsAt: { $lte: now } })
    .toArray();
  for (const t of over) {
    // The same conditions again, so a payment recorded a moment ago wins.
    const res = await db.collection('tenants').updateOne(
      { _id: t._id, 'billing.trial': true, trialEndsAt: { $lte: now } },
      { $set: { tier: 't0', 'billing.trial': false, enabledModes: { pickup: true, delivery: false, dineIn: false } } }
    );
    if (!res.modifiedCount) continue;
    await db.collection('super_activity').insertOne({
      _id: new ObjectId().toString(),
      actor: 'Dinelabs',
      action: 'ended the Premium trial of',
      target: t.restaurantName || t.name || t.slug,
      tenantId: String(t._id),
      detail: 'Trial over · moved to Free',
      createdAt: new Date(),
    }).catch(() => {});
  }
  return over.length;
}
