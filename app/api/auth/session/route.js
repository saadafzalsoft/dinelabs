import { NextResponse } from 'next/server';
import { getSessionFromRequest, getMasqueradeFromRequest } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { ObjectId } from 'mongodb';

export async function GET(request) {
  try {
    const session = getSessionFromRequest(request);

    if (!session) {
      return NextResponse.json({ authenticated: false }, { status: 401 });
    }

    let responseData = {
      authenticated: true,
      userId: session.userId,
      email: session.email,
      name: session.name || '',
      role: session.role,
      tenantId: session.tenantId,
      tenantSlug: session.tenantSlug,
      isMasquerading: false,
    };

    const db = await getDb();

    if (session.role === 'superadmin') {
      const masqueradeData = getMasqueradeFromRequest(request, session);
      if (masqueradeData) {
        responseData.isMasquerading = true;
        responseData.masqueradeTenantId = masqueradeData.tenantId;
        responseData.masqueradeTenantSlug = masqueradeData.tenantSlug;
        
        const tenant = await db.collection('tenants').findOne({ slug: masqueradeData.tenantSlug });
        if (tenant) {
          responseData.masqueradeTenantName = tenant.name;
          responseData.tenantName = tenant.name;
          responseData.tenantLogoUrl = tenant.logoUrl;
        }
      }
    } else {
      // A deleted account (or a store whose owner deleted it) is signed out on every device, not only this one.
      const user = await db.collection('users').findOne({ email: String(session.email || '').toLowerCase() }, { projection: { status: 1 } });
      const tid = session.tenantId ? String(session.tenantId) : '';
      const store = tid ? await db.collection('tenants').findOne({ _id: { $in: [tid, ...(ObjectId.isValid(tid) ? [new ObjectId(tid)] : [])] } }, { projection: { status: 1 } }) : null;
      if (!user || user.status === 'deactivated' || store?.status === 'archived') {
        const res = NextResponse.json({ authenticated: false }, { status: 401 });
        res.cookies.delete('dinelabs_session');
        return res;
      }
    }
    if (session.role !== 'superadmin' && session.tenantId) {
      const queryId = session.tenantId.toString();
      let tenant = await db.collection('tenants').findOne({ _id: queryId });
      if (!tenant) {
        try {
          tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
        } catch (e) {}
      }
      if (tenant) {
        responseData.tenantName = tenant.name;
        responseData.tenantLogoUrl = tenant.logoUrl;
      }
    }

    return NextResponse.json(responseData);
  } catch (error) {
    console.error('Session API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
