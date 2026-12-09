import { NextResponse } from 'next/server';
import { ObjectId } from 'mongodb';
import { getSessionFromRequest, signToken } from '@/lib/auth';
import { getDb } from '@/lib/db';

export async function POST(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session || session.role !== 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized. Super Admin only.' }, { status: 403 });
    }

    const { tenantSlug } = await request.json();
    if (!tenantSlug) {
      return NextResponse.json({ error: 'Tenant slug is required' }, { status: 400 });
    }

    const db = await getDb();
    const tenant = await db.collection('tenants').findOne({ slug: String(tenantSlug).toLowerCase().trim() });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }
    if (tenant.status === 'archived') {
      return NextResponse.json({ error: 'Cannot masquerade into an archived store' }, { status: 400 });
    }

    await db.collection('super_activity').insertOne({
      _id: new ObjectId().toString(),
      who: session.name || session.email || 'Super Admin',
      userId: session.userId,
      verb: 'logged in as store',
      obj: tenant.name || tenant.slug,
      change: '',
      sub: 'Session started from Super',
      ttype: 'Store',
      createdAt: new Date(),
    }).catch(() => {});

    const token = signToken({
      tenantId: tenant._id.toString(),
      tenantSlug: tenant.slug,
      masquerader: session.userId,
    }, '1d');

    const response = NextResponse.json({
      success: true,
      tenantSlug: tenant.slug,
      tenantName: tenant.name,
    });

    response.cookies.set({
      name: 'dinelabs_masquerade',
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    console.error('Masquerade API POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session || session.role !== 'superadmin') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    const response = NextResponse.json({ success: true });
    response.cookies.delete('dinelabs_masquerade');
    return response;
  } catch (error) {
    console.error('Masquerade API DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
