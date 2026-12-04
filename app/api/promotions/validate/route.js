import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';

export async function POST(request) {
  try {
    const { tenantSlug, code, subtotal = 0, items = [] } = await request.json();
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
      code: { $regex: `^${cleanCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }
    });

    if (!promo) {
      return NextResponse.json({ error: 'Invalid or expired promo code.' }, { status: 404 });
    }

    const rawVal = parseFloat(String(promo.value || '0').replace(/[^0-9.]/g, '')) || 0;
    const isAmount = String(promo.kind) === 'Amount off the order' || String(promo.value || '').includes('$') || String(promo.value || '').includes('off') && !String(promo.value || '').includes('%') && promo.kind === 1;
    const isFreeDel = String(promo.kind) === 'Free delivery' || /free\s*delivery/i.test(String(promo.title || promo.value || ''));

    let discountBase = Number(subtotal) || 0;
    if (Array.isArray(promo.productIds) && promo.productIds.length > 0 && Array.isArray(items) && items.length > 0) {
      const allowed = new Set(promo.productIds.map(String));
      discountBase = items
        .filter(it => allowed.has(String(it.productId || it._id || it.id || '')))
        .reduce((sum, it) => sum + (Number(it.totalPrice) || (Number(it.price) || 0) * (Number(it.quantity) || 1)), 0);
      if (discountBase <= 0) {
        return NextResponse.json({ error: 'This promo code does not apply to any items in your basket.' }, { status: 400 });
      }
    }

    let discountAmount = 0;
    if (isFreeDel) {
      discountAmount = 0;
    } else if (isAmount) {
      discountAmount = Math.min(discountBase, rawVal);
    } else {
      const pct = rawVal > 0 && rawVal <= 100 ? rawVal : 10;
      discountAmount = Number(((discountBase * pct) / 100).toFixed(2));
    }

    return NextResponse.json({
      valid: true,
      promo: {
        id: promo._id,
        title: promo.title,
        code: promo.code || cleanCode,
        value: promo.value,
        freeDelivery: isFreeDel,
        discountAmount,
      }
    });
  } catch (error) {
    console.error('Promo validate error:', error);
    return NextResponse.json({ error: 'Could not validate promo code.' }, { status: 500 });
  }
}
