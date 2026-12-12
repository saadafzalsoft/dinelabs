import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionFromRequest, getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { emitOrderUpdate } from '@/lib/orderEvents';
import { sendOrderStatusUpdateNotification } from '@/lib/notifications';
import { getOrder as getMemOrder, moveOrder as moveMemOrder, adaptDbOrderToPlaced, toStoreOrderStatus } from '@/server/data';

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

    const order = await db.collection('orders').findOne({ $or: [{ _id: { $in: matchIds } }, { id: String(id) }] });
    if (!order) {
      const mem = await getMemOrder(id.toString());
      if (mem) return NextResponse.json(mem, { headers: { 'Cache-Control': 'no-store' } });
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const session = getSessionFromRequest(request);
    const authTenantId = await getAuthorizedTenantId(request, getDb);
    const isAuthorized = Boolean(
      (session && session.role === 'superadmin') ||
      (authTenantId && String(authTenantId) === String(order.tenantId))
    );
    if (!isAuthorized) {
      const adapted = adaptDbOrderToPlaced(order);
      const safeOrder = {
        ...adapted,
        _id: order._id,
        orderNo: order.orderNo,
        tenantId: order.tenantId,
        subtotal: adapted.totals.subtotal,
        deliveryFee: adapted.totals.fee,
        discount: adapted.totals.discount,
        tip: adapted.totals.tip,
        total: adapted.totals.total,
        deliveryMinutes: order.deliveryMinutes,
        cancellationReason: order.cancellationReason,
        createdAt: order.createdAt,
        // Without sign-in, only the area: the street, building and phone stay with the customer's own device.
        address: adapted.address ? { area: adapted.address.area, areaText: adapted.address.areaText } : undefined,
        customer: {
          name: order.customer?.name ? String(order.customer.name).split(' ')[0] : 'Guest',
          phone: '',
          tableNo: order.customer?.tableNo || (adapted.table ? String(adapted.table) : ''),
        },
      };
      return NextResponse.json(safeOrder, { headers: { 'Cache-Control': 'no-store' } });
    }

    return NextResponse.json({ ...order, ...adaptDbOrderToPlaced(order) }, { headers: { 'Cache-Control': 'no-store' } });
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

    const order = await db.collection('orders').findOne({ $or: [{ _id: { $in: matchIds } }, { id: String(id) }] });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.tenantId.toString() !== tenantId.toString()) {
      return NextResponse.json({ error: 'Unauthorized tenant access to order' }, { status: 403 });
    }

    const currentLegacy = { sent: 'pending', preparing: 'accepted', onway: 'shipped', done: 'completed', rejected: 'declined', cancelled: 'declined' }[order.status] || order.status || 'pending';
    const nextAllowed = VALID_TRANSITIONS[currentLegacy] || allowedStatuses;
    if (!nextAllowed.includes(status)) {
      return NextResponse.json(
        { error: `Cannot transition order from '${currentLegacy}' to '${status}'` },
        { status: 400 }
      );
    }

    // Build update object
    const mappedStore = toStoreOrderStatus(status);
    const updateFields = {
      status,
      updatedAt: new Date(),
      // Only stamp a step the first time the order reaches it: re-sending the same status
      // (e.g. adding +10 min to an accepted order) must not reset its accepted time.
      times: (() => { const t = { ...(order.times || { sent: order.at || Date.now() }) }; if (!t[mappedStore]) t[mappedStore] = Date.now(); return t; })(),
    };
    if (deliveryMinutes !== undefined && deliveryMinutes !== null) {
      const mins = parseInt(deliveryMinutes, 10);
      if (Number.isFinite(mins)) {
        updateFields.deliveryMinutes = Math.max(1, Math.min(300, mins));
      }
    }
    if (cancellationReason !== undefined) {
      const cleanReason = String(cancellationReason || '').trim().slice(0, 300);
      updateFields.cancellationReason = cleanReason;
      updateFields.reason = cleanReason;
    }

    await db.collection('orders').updateOne(
      { _id: order._id },
      { $set: updateFields }
    );
    emitOrderUpdate(tenantId, { ...order, ...updateFields });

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

const V2_NEXT = {
  sent: ['preparing', 'rejected'],
  preparing: ['ready', 'onway', 'cancelled'],
  ready: ['done'],
  onway: ['done'],
  done: [],
  rejected: [],
  cancelled: [],
};

/** PATCH /api/orders/:id — Storefront v2 / Manager forward-only status moves ({ status, readyAt?, reason?, reasonAr? }). */
export async function PATCH(request, { params }) {
  try {
    const { id } = await params;
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const nextStatus = body?.status;

    const db = await getDb();
    const matchIds = [id.toString()];
    try { matchIds.push(new ObjectId(id.toString())); } catch {}

    const order = await db.collection('orders').findOne({ $or: [{ _id: { $in: matchIds } }, { id: String(id) }] });
    if (!order) {
      const mem = await getMemOrder(id.toString());
      if (!mem) return NextResponse.json({ error: 'not_found' }, { status: 404 });
      if (!nextStatus || !V2_NEXT[mem.status]?.includes(nextStatus)) {
        return NextResponse.json({ error: 'bad_transition', from: mem.status, to: nextStatus }, { status: 422 });
      }
      const updatedMem = await moveMemOrder(id.toString(), nextStatus, { readyAt: body.readyAt, reason: body.reason, reasonAr: body.reasonAr });
      return NextResponse.json(updatedMem);
    }

    if (String(order.tenantId) !== String(tenantId)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const curStoreStatus = toStoreOrderStatus(order.status);
    if (!nextStatus || !V2_NEXT[curStoreStatus]?.includes(nextStatus)) {
      return NextResponse.json({ error: 'bad_transition', from: curStoreStatus, to: nextStatus }, { status: 422 });
    }

    const nextTimes = { ...(order.times || { sent: order.at || Date.now() }) };
    if (!nextTimes[nextStatus]) nextTimes[nextStatus] = Date.now();
    const patchFields = {
      status: nextStatus,
      times: nextTimes,
      updatedAt: new Date(),
    };
    if (body.readyAt !== undefined) patchFields.readyAt = String(body.readyAt || '').slice(0, 16);
    if (body.reason !== undefined) {
      patchFields.reason = String(body.reason || '').slice(0, 300);
      patchFields.cancellationReason = patchFields.reason;
    }
    if (body.reasonAr !== undefined) patchFields.reasonAr = String(body.reasonAr || '').slice(0, 300);

    await db.collection('orders').updateOne({ _id: order._id }, { $set: patchFields });
    const updated = { ...order, ...patchFields };
    emitOrderUpdate(order.tenantId, updated);
    return NextResponse.json(adaptDbOrderToPlaced(updated));
  } catch (error) {
    console.error('Order PATCH error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
