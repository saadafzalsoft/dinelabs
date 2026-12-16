import { NextResponse } from 'next/server';
import { getAuthorizedSuperAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { ObjectId } from 'mongodb';

const DEFAULT_SETTINGS = {
  _id: 'platform',
  supportEmail: 'team@dinelabs.co',
  supportWhatsapp: '+995558000872',
  defaultTrialDays: 14,
  maintenanceBanner: '',
  maintenanceMode: false,
  autoApproveSignups: true,
  updatedAt: new Date(),
};

export async function GET(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const db = await getDb();
    let settings = await db.collection('super_settings').findOne({ _id: 'platform' });
    if (!settings) {
      settings = { ...DEFAULT_SETTINGS };
    }

    const [activity, payments, tenants, brandsDoc] = await Promise.all([
      db.collection('super_activity').find({}).sort({ createdAt: -1 }).limit(100).toArray().catch(() => []),
      db.collection('super_payments').find({}).sort({ createdAt: -1 }).limit(100).toArray().catch(() => []),
      db.collection('tenants').find({}, { projection: { _id: 1, name: 1, restaurantName: 1, slug: 1, ledger: 1 } }).toArray().catch(() => []),
      db.collection('super_settings').findOne({ _id: 'brands_meta' }).catch(() => null),
    ]);

    // Merge per-tenant ledger records if super_payments is empty
    const tenantLedgerPayments = [];
    for (const t of tenants) {
      if (Array.isArray(t.ledger)) {
        for (const item of t.ledger) {
          if (item && Number(item.amount) > 0) {
            tenantLedgerPayments.push({
              _id: item._id || `${t._id}-${item.date || ''}`,
              tenantId: t._id.toString(),
              brand: t.restaurantName || t.name || t.slug,
              date: item.date,
              description: item.description || 'Subscription payment',
              amount: Number(item.amount) || 0,
              status: item.status || 'Paid',
              method: item.method || 'Card',
            });
          }
        }
      }
    }

    return NextResponse.json({
      settings,
      activity,
      payments: payments.length > 0 ? payments : tenantLedgerPayments,
      brandsMeta: brandsDoc?.meta || {},
    });
  } catch (error) {
    console.error('Super state GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const db = await getDb();

    if (body.settings && typeof body.settings === 'object') {
      const s = body.settings;
      const updateDoc = {
        supportEmail: String(s.supportEmail || DEFAULT_SETTINGS.supportEmail).trim().slice(0, 160),
        supportWhatsapp: String(s.supportWhatsapp || DEFAULT_SETTINGS.supportWhatsapp).trim().slice(0, 40),
        defaultTrialDays: Math.max(0, Math.min(90, parseInt(s.defaultTrialDays ?? 14, 10) || 14)),
        maintenanceBanner: String(s.maintenanceBanner || '').trim().slice(0, 300),
        maintenanceMode: Boolean(s.maintenanceMode),
        autoApproveSignups: s.autoApproveSignups !== undefined ? Boolean(s.autoApproveSignups) : true,
        ...(s.rules && typeof s.rules === 'object' ? { rules: s.rules } : {}),
        ...(s.thresholds && typeof s.thresholds === 'object' ? { thresholds: s.thresholds } : {}),
        ...(s.payMethods && typeof s.payMethods === 'object' ? { payMethods: s.payMethods } : {}),
        ...(s.rates && typeof s.rates === 'object' ? { rates: s.rates } : {}),
        ...(s.tmpl && typeof s.tmpl === 'object' ? { tmpl: s.tmpl } : {}),
        updatedAt: new Date(),
        updatedBy: session.email,
      };
      await db.collection('super_settings').updateOne(
        { _id: 'platform' },
        { $set: updateDoc },
        { upsert: true }
      );
      await db.collection('super_activity').insertOne({
        _id: new ObjectId().toString(),
        actor: session.email,
        action: 'settings.update',
        detail: 'Updated platform settings',
        createdAt: new Date(),
      }).catch(() => {});
      return NextResponse.json({ success: true, settings: { _id: 'platform', ...updateDoc } });
    }

    if (body.activity && typeof body.activity === 'object') {
      const entry = {
        _id: new ObjectId().toString(),
        actor: session.email,
        action: String(body.activity.action || 'admin.event').slice(0, 80),
        target: String(body.activity.target || '').slice(0, 120),
        detail: String(body.activity.detail || '').slice(0, 300),
        createdAt: new Date(),
      };
      await db.collection('super_activity').insertOne(entry);
      return NextResponse.json({ success: true, entry });
    }

    if (body.brandsMeta && typeof body.brandsMeta === 'object') {
      await db.collection('super_settings').updateOne(
        { _id: 'brands_meta' },
        { $set: { meta: body.brandsMeta, updatedAt: new Date() } },
        { upsert: true }
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid state update payload' }, { status: 400 });
  } catch (error) {
    console.error('Super state PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
