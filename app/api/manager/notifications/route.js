import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId, getSessionFromRequest } from '@/lib/auth';
import { sendNotificationEmail } from '@/lib/notifications';
import { escapeHtml } from '@/lib/security';
import { ObjectId } from 'mongodb';

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const tid = tenantId.toString();
    const [notifs, tenant] = await Promise.all([
      db.collection('notifications').find({ tenantId: tid }).sort({ createdAt: -1 }).toArray().catch(() => []),
      db.collection('tenants').findOne({ _id: tid }),
    ]);

    if (notifs.length === 0 && tenant) {
      const storeName = tenant.restaurantName || tenant.name || 'your store';
      return NextResponse.json([
        {
          id: 'welcome-notif',
          type: 'welcome',
          title: `${storeName} is live on Dinelabs`,
          body: 'Your storefront, live order alerts, and menu management are active.',
          when: tenant.createdAt ? new Date(tenant.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'Active',
          unread: false,
        },
      ]);
    }

    return NextResponse.json(
      notifs.map((n) => ({
        id: n._id?.toString() || String(n.id),
        type: n.type || 'info',
        title: n.title || 'Notification',
        body: n.body || '',
        when: n.createdAt ? new Date(n.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '',
        unread: Boolean(n.unread),
      }))
    );
  } catch (error) {
    console.error('Notifications GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const db = await getDb();
    const tid = tenantId.toString();

    if (body.markAll) {
      await db.collection('notifications').updateMany({ tenantId: tid }, { $set: { unread: false } });
    } else if (body.id) {
      const rawId = body.id.toString();
      const matchIds = [rawId];
      if (ObjectId.isValid(rawId)) matchIds.push(new ObjectId(rawId));
      await db.collection('notifications').updateOne(
        { _id: { $in: matchIds }, tenantId: tid },
        { $set: { unread: false } }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Notifications PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const session = getSessionFromRequest(request);
    const body = await request.json().catch(() => ({}));
    if (body.action !== 'test_email') {
      return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
    }
    const db = await getDb();
    const tenant = await db.collection('tenants').findOne({ _id: tenantId.toString() });
    const targetEmail = (tenant?.notifications?.email || tenant?.ownerEmail || session?.email || '').trim();
    if (!targetEmail) {
      return NextResponse.json({ error: 'No manager email configured' }, { status: 400 });
    }
    const storeName = escapeHtml(tenant?.restaurantName || tenant?.name || 'Your store');
    const result = await sendNotificationEmail(
      targetEmail,
      `Test order alert — ${tenant?.restaurantName || tenant?.name || 'DineLabs'}`,
      `<div style="font-family:sans-serif;padding:24px;color:#14110F">
        <h2>DineLabs Order Alerts Work</h2>
        <p>This is a test notification for <strong>${storeName}</strong>.</p>
      </div>`
    );
    if (!result?.success) {
      return NextResponse.json({ error: result?.error || 'Could not send test email' }, { status: 502 });
    }
    return NextResponse.json({ success: true, email: targetEmail });
  } catch (error) {
    console.error('Notifications POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
