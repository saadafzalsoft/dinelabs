import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const views = await db.collection('page_views')
      .find(
        {
          tenantId: tenantId.toString(),
          createdAt: { $gte: sixtyDaysAgo }
        },
        { projection: { _id: 1, tenantId: 1, path: 1, productId: 1, createdAt: 1 } }
      )
      .sort({ createdAt: -1 })
      .limit(5000)
      .toArray();

    return NextResponse.json(views);
  } catch (error) {
    console.error('Views fetching error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
