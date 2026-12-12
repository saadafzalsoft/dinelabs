import { NextResponse } from 'next/server';
import { getAuthorizedSuperAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { TIERS_SEED } from '@/lib/plans';

export async function GET(request) {
  try {
    if (!await getAuthorizedSuperAdmin(request, getDb)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const db = await getDb();
    let tiers = await db.collection('tiers').find({}).toArray();
    
    // Seed tiers if empty
    if (tiers.length === 0) {
      await db.collection('tiers').insertMany(TIERS_SEED);
      tiers = await db.collection('tiers').find({}).toArray();
    }

    // Ensure existing seeded tiers have valid caps objects without overwriting super admin modifications
    for (const t of TIERS_SEED) {
      const match = tiers.find(x => x._id === t._id);
      if (match && (!match.caps?.langs || match.caps?.langs.length === 0)) {
        await db.collection('tiers').updateOne(
          { _id: t._id },
          { $set: { 'caps.langs': t.caps.langs, 'caps.maxTables': t.caps.maxTables } }
        );
      }
    }

    // Refresh tiers array to reflect DB updates
    tiers = await db.collection('tiers').find({}).toArray();

    // Deduplicate tiers by _id to guarantee no duplicate cards
    const uniqueMap = new Map();
    for (const t of tiers) {
      if (t._id && !uniqueMap.has(t._id)) {
        uniqueMap.set(t._id, t);
      }
    }
    const deduplicatedTiers = Array.from(uniqueMap.values());
    if (deduplicatedTiers.length < tiers.length) {
      await db.collection('tiers').deleteMany({});
      await db.collection('tiers').insertMany(deduplicatedTiers);
      tiers = deduplicatedTiers;
    } else {
      tiers = deduplicatedTiers;
    }

    // Only two plans exist: Free (t0) and Premium (t2).
    tiers = tiers.filter(t => t._id === 't0' || t._id === 't2');
    return NextResponse.json({ tiers });
  } catch (error) {
    console.error('Super tiers GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    if (!await getAuthorizedSuperAdmin(request, getDb)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { name, tag, price, priceAnnual, caps, lv } = await request.json();

    if (!name) {
      return NextResponse.json({ error: 'Name is required' }, { status: 400 });
    }

    const db = await getDb();

    const parsedLv = Number.isFinite(Number(lv)) ? parseInt(lv, 10) : 1;
    const newTier = {
      _id: 't_' + Date.now().toString(36),
      name,
      tag: tag || 'Custom',
      price: parseFloat(price) || 0,
      priceAnnual: parseFloat(priceAnnual) || 0,
      lv: parsedLv,
      caps: caps || {
        maxProducts: 30,
        maxTables: 10,
        maxTranslations: 1,
        langs: ['en'],
        modes: { delivery: 0, pickup: 1, dinein: 0 },
        channels: { email: 1, telegram: 0 }
      },
      createdAt: new Date()
    };

    await db.collection('tiers').insertOne(newTier);

    return NextResponse.json({ success: true, tier: newTier });
  } catch (error) {
    console.error('Super tiers POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
