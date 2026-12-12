import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { pushToken } = await request.json();
    const cleanToken = typeof pushToken === 'string' ? pushToken.trim() : '';
    if (!cleanToken || cleanToken.length < 10 || cleanToken.length > 256) {
      return NextResponse.json({ error: 'Valid pushToken is required' }, { status: 400 });
    }

    const db = await getDb();
    const queryId = tenantId.toString();
    let result = await db.collection('tenants').updateOne(
      { _id: queryId },
      { $addToSet: { pushTokens: cleanToken } }
    );
    if (result.matchedCount === 0) {
      try {
        result = await db.collection('tenants').updateOne(
          { _id: new ObjectId(queryId) },
          { $addToSet: { pushTokens: cleanToken } }
        );
      } catch {}
    }

    return NextResponse.json({
      success: true,
      registered: cleanToken,
      matched: result.matchedCount
    });
  } catch (err) {
    console.error('[Push Token API] Error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/** A phone that signs out or moves to another branch stops ringing for this one. */
export async function DELETE(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    const cleanToken = typeof body.pushToken === 'string' ? body.pushToken.trim() : '';
    if (!cleanToken) {
      return NextResponse.json({ error: 'pushToken is required' }, { status: 400 });
    }
    const db = await getDb();
    const queryId = tenantId.toString();
    const ids = [queryId];
    if (ObjectId.isValid(queryId)) ids.push(new ObjectId(queryId));
    await db.collection('tenants').updateOne({ _id: { $in: ids } }, { $pull: { pushTokens: cleanToken } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Push token DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
