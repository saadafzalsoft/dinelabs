import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';

function sanitizePromoFields(body, isCreate = false) {
  const out = {};
  if (body.title !== undefined || isCreate) out.title = String(body.title || 'Promotion').trim().slice(0, 120);
  if (body.sub !== undefined || isCreate) out.sub = String(body.sub || 'Always on').trim().slice(0, 200);
  if (body.kind !== undefined || isCreate) out.kind = body.kind ?? 0;
  if (body.value !== undefined || isCreate) out.value = String(body.value ?? '10').trim().slice(0, 32);
  if (body.code !== undefined || isCreate) out.code = String(body.code || '').trim().toUpperCase().slice(0, 40);
  if (body.productIds !== undefined || isCreate) {
    out.productIds = Array.isArray(body.productIds) ? body.productIds.map(String).slice(0, 200) : [];
  }
  if (body.minOrder !== undefined || isCreate) out.minOrder = Math.max(0, Number(body.minOrder) || 0);
  if (body.maxDiscount !== undefined) out.maxDiscount = Math.max(0, Number(body.maxDiscount) || 0);
  if (body.types !== undefined || isCreate) {
    out.types = Array.isArray(body.types) ? body.types.map(String).slice(0, 10) : [];
  }
  if (body.from !== undefined || isCreate) out.from = String(body.from || '').trim().slice(0, 40);
  if (body.to !== undefined || isCreate) out.to = String(body.to || '').trim().slice(0, 40);
  if (body.on !== undefined || body.active !== undefined || isCreate) {
    const enabled = body.on !== undefined ? Boolean(body.on) : (body.active !== undefined ? Boolean(body.active) : true);
    out.on = enabled;
    out.active = enabled;
  }
  return out;
}

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const promos = await db.collection('promotions')
      .find({ tenantId: tenantId.toString() })
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json(promos);
  } catch (error) {
    console.error('Promotions GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const promo = {
      _id: new ObjectId().toString(),
      tenantId: tenantId.toString(),
      ...sanitizePromoFields(body, true),
      used: 0,
      createdAt: new Date(),
    };

    const db = await getDb();
    await db.collection('promotions').insertOne(promo);
    return NextResponse.json(promo);
  } catch (error) {
    console.error('Promotions POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { id } = body;
    if (!id) {
      return NextResponse.json({ error: 'Promotion ID required' }, { status: 400 });
    }

    const updates = sanitizePromoFields(body, false);
    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const db = await getDb();
    await db.collection('promotions').updateOne(
      { _id: id.toString(), tenantId: tenantId.toString() },
      { $set: { ...updates, updatedAt: new Date() } }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Promotions PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const id = body.id || new URL(request.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Promotion ID required' }, { status: 400 });
    }

    const db = await getDb();
    await db.collection('promotions').deleteOne({
      _id: id.toString(),
      tenantId: tenantId.toString(),
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Promotions DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
