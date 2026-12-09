import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionFromRequest, getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { sendOrderStatusUpdateNotification } from '@/lib/notifications';

const VALID_TRANSITIONS = {
  pending: ['pending', 'accepted', 'ready', 'shipped', 'completed', 'declined'],
  accepted: ['accepted', 'ready', 'shipped', 'completed', 'declined'],
  ready: ['ready', 'shipped', 'completed', 'declined'],
  shipped: ['shipped', 'completed', 'declined'],
  completed: ['completed'],
  declined: ['declined'],
};

// GET handler: fetch a single order by ID (public access for guest tracking)
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Missing order ID' }, { status: 400 });
    }

    const db = await getDb();
    const matchIds = [id.toString()];
    try {
      matchIds.push(new ObjectId(id.toString()));
    } catch (e) {}

    const order = await db.collection('orders').findOne({ _id: { $in: matchIds } });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const session = getSessionFromRequest(request);
    const authTenantId = await getAuthorizedTenantId(request, getDb);
    const isAuthorized = Boolean(
      (session && session.role === 'superadmin') ||
      (authTenantId && String(authTenantId) === String(order.tenantId))
    );
    if (!isAuthorized) {
      const safeOrder = {
        _id: order._id,
        orderNo: order.orderNo,
        tenantId: order.tenantId,
        status: order.status,
        type: order.type,
        items: order.items,
        subtotal: order.subtotal,
        deliveryFee: order.deliveryFee,
        discount: order.discount,
        tip: order.tip,
        total: order.total,
        deliveryMinutes: order.deliveryMinutes,
        cancellationReason: order.cancellationReason,
        createdAt: order.createdAt,
        customer: {
          name: order.customer?.name ? String(order.customer.name).split(' ')[0] : 'Guest',
          tableNo: order.customer?.tableNo || '',
        },
      };
      return NextResponse.json(safeOrder);
    }

    return NextResponse.json(order);
  } catch (error) {
    console.error('Order GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { status, deliveryMinutes, cancellationReason } = body;

    if (!id || !status) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }

    const allowedStatuses = ['pending', 'accepted', 'ready', 'shipped', 'declined', 'completed'];
    if (!allowedStatuses.includes(status)) {
      return NextResponse.json({ error: 'Invalid order status' }, { status: 400 });
    }

    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();

    // Find order first to verify it belongs to this tenant
    const matchIds = [id.toString()];
    try {
      matchIds.push(new ObjectId(id.toString()));
    } catch (e) {}

    const order = await db.collection('orders').findOne({ _id: { $in: matchIds } });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.tenantId.toString() !== tenantId.toString()) {
      return NextResponse.json({ error: 'Unauthorized tenant access to order' }, { status: 403 });
    }

    const currentStatus = order.status || 'pending';
    const nextAllowed = VALID_TRANSITIONS[currentStatus] || allowedStatuses;
    if (!nextAllowed.includes(status)) {
      return NextResponse.json(
        { error: `Cannot transition order from '${currentStatus}' to '${status}'` },
        { status: 400 }
      );
    }

    // Build update object
    const updateFields = { status, updatedAt: new Date() };
    if (deliveryMinutes !== undefined && deliveryMinutes !== null) {
      const mins = parseInt(deliveryMinutes, 10);
      if (Number.isFinite(mins)) {
        updateFields.deliveryMinutes = Math.max(1, Math.min(300, mins));
      }
    }
    if (cancellationReason !== undefined) {
      updateFields.cancellationReason = String(cancellationReason || '').trim().slice(0, 300);
    }

    await db.collection('orders').updateOne(
      { _id: { $in: matchIds } },
      { $set: updateFields }
    );

    // Send status update notification to customer asynchronously
    try {
      const queryId = tenantId.toString();
      let tenant = await db.collection('tenants').findOne({ _id: queryId });
      if (!tenant) {
        try {
          tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
        } catch (e) {}
      }
      if (tenant) {
        // Fire and forget – don't block the response
        sendOrderStatusUpdateNotification(order, tenant, status, deliveryMinutes).catch(err => {
          console.error('Status notification error:', err);
        });
      }
    } catch (notifErr) {
      console.error('Error preparing status notification:', notifErr);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Order status modification error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
