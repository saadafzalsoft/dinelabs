import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionFromRequest, getAuthorizedTenantId } from '@/lib/auth';

export async function GET(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const db = await getDb();
    const user = await db.collection('users').findOne(
      { email: session.email },
      { projection: { password: 0, passwordHash: 0 } }
    );
    const tenantId = await getAuthorizedTenantId(request, getDb);
    const tenant = tenantId ? await db.collection('tenants').findOne({ _id: tenantId.toString() }) : null;

    return NextResponse.json({
      // `??` not `||`: a value the owner cleared on purpose ('') must stay cleared, not fall back.
      name: user?.name ?? tenant?.ownerName ?? '',
      email: user?.email || session.email || '',
      phone: user?.phone ?? tenant?.ownerPhone ?? tenant?.whatsappNumber ?? '',
      role: session.role || 'manager',
      tenantId: tenantId || null,
    });
  } catch (error) {
    console.error('Account GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json();
    const name = body.name !== undefined ? String(body.name || '').trim().slice(0, 120) : undefined;
    const phone = body.phone !== undefined ? String(body.phone || '').trim().slice(0, 40) : undefined;

    const db = await getDb();
    const userUpdates = { updatedAt: new Date() };
    if (name !== undefined) userUpdates.name = name;
    if (phone !== undefined) userUpdates.phone = phone;

    await db.collection('users').updateOne(
      { email: session.email },
      { $set: userUpdates }
    );

    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (tenantId) {
      const tenantUpdates = {};
      if (name !== undefined) tenantUpdates.ownerName = name;
      if (phone !== undefined) tenantUpdates.ownerPhone = phone;
      if (Object.keys(tenantUpdates).length > 0) {
        await db.collection('tenants').updateOne(
          { _id: tenantId.toString() },
          { $set: tenantUpdates }
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Account PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session || session.role === 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    if (!body.confirm) {
      return NextResponse.json({ error: 'Explicit confirmation required' }, { status: 400 });
    }

    const db = await getDb();
    await db.collection('users').updateOne(
      { email: session.email },
      { $set: { status: 'deactivated', deactivatedAt: new Date(), updatedAt: new Date() } }
    );

    await db.collection('tenants').updateMany(
      {
        $or: [
          ...(session.tenantId ? [{ _id: session.tenantId.toString() }] : []),
          { ownerEmail: session.email },
        ]
      },
      { $set: { status: 'archived', archivedAt: new Date() } }
    );

    const res = NextResponse.json({ success: true });
    res.cookies.delete('dinelabs_session');
    res.cookies.delete('dinelabs_masquerade');
    return res;
  } catch (error) {
    console.error('Account DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
