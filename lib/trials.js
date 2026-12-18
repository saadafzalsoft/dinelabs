import { ObjectId } from 'mongodb';
import { isFreeTierValue } from './plans.js';

// A free Premium trial is: a Premium tier + billing.trial === true + trialEndsAt.
// (trialEndsAt alone is not a trial: every sign-up gets one while staying on the Free tier.)
export const TRIAL_MONTHS = [1, 3, 6];
/** Every new sign-up starts on a free Premium trial this long, then moves to Free unless a payment is recorded. */
export const SIGNUP_TRIAL_MONTHS = 3;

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

/**
 * Runs once (the first server start after it ships): every store that doesn't pay for Premium gets a free
 * 3-month Premium trial. Free stores start one; stores on a shorter trial are extended; paid Premium stores
 * are left alone (a trial would move them to Free when it ends). Deleted (archived) stores are skipped.
 * Returns null when it already ran.
 */
export const LAUNCH_TRIAL_KEY = 'premium-trial-3-months-2026-12';
export async function grantLaunchTrial(db, now = new Date()) {
  try { await db.collection('migrations').insertOne({ _id: LAUNCH_TRIAL_KEY, startedAt: now }); }
  catch (e) { if (e?.code === 11000) return null; throw e; }
  const end = addMonths(now, SIGNUP_TRIAL_MONTHS);
  const all = await db.collection('tenants').find({ status: { $ne: 'archived' } })
    .project({ tier: 1, billing: 1, trialEndsAt: 1, restaurantName: 1, name: 1, slug: 1 }).toArray();
  let started = 0, extended = 0;
  for (const t of all) {
    let set = null, detail = '';
    if (isFreeTierValue(t.tier)) {
      const f = trialFields(end, now);
      // Keep what Super Admin already wrote about past payments.
      if (t.billing) f.billing = { ...f.billing, last: t.billing.last || f.billing.last, m: t.billing.m || f.billing.m };
      set = f; detail = 'Free → 3-month Premium trial'; started++;
    } else if (isOnTrial(t) && new Date(t.trialEndsAt) < end) {
      set = { trialEndsAt: end, 'billing.renewal': end.toISOString().slice(0, 10) }; detail = 'Premium trial extended to 3 months'; extended++;
    }
    if (!set) continue;
    await db.collection('tenants').updateOne({ _id: t._id }, { $set: set });
    await db.collection('super_activity').insertOne({
      _id: new ObjectId().toString(), actor: 'Dinelabs', action: 'gave a free Premium trial to',
      target: t.restaurantName || t.name || t.slug, tenantId: String(t._id), detail, createdAt: new Date(),
    }).catch(() => {});
  }
  await db.collection('migrations').updateOne({ _id: LAUNCH_TRIAL_KEY }, { $set: { doneAt: new Date(), started, extended, endsAt: end } });
  return { started, extended };
}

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
