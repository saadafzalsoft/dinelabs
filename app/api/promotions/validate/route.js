import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { evaluatePromotion } from '@/lib/promotions';

export async function POST(request) {
  try {
    const { tenantSlug, code, subtotal = 0, items = [], type = '' } = await request.json();
    if (!tenantSlug || !code || !String(code).trim()) {
      return NextResponse.json({ error: 'Please enter a promo code.' }, { status: 400 });
    }

    const db = await getDb();
    const tenant = await db.collection('tenants').findOne({ slug: String(tenantSlug).toLowerCase() });
    if (!tenant) {
      return NextResponse.json({ error: 'Store not found.' }, { status: 404 });
    }

    const cleanCode = String(code).trim().toUpperCase();
    const promo = await db.collection('promotions').findOne({
      tenantId: tenant._id.toString(),
      on: { $ne: false },
      active: { $ne: false },
      code: { $regex: `^${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }
    });

    const res = evaluatePromotion({ promo, subtotal, items, orderType: type });
    if (!res.valid) {
      return NextResponse.json({ error: res.error }, { status: promo ? 400 : 404 });
    }

    return NextResponse.json({
      valid: true,
      promo: {
        ...res.promo,
        code: res.promo.code || cleanCode,
      }
    });
  } catch (error) {
    console.error('Promo validate error:', error);
    return NextResponse.json({ error: 'Could not validate promo code.' }, { status: 500 });
  }
}
