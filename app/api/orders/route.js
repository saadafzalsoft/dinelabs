import { emitNewOrder } from '@/lib/orderEvents';
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { verifyToken, getSessionFromRequest, getMasqueradeFromRequest } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { sendOrderNotifications } from '@/lib/notifications';
import { checkIfStoreOpen } from '@/lib/timezone';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);

    // SECURITY: Limit order placement to 5 orders per 10 minutes per IP (Stops kitchen notification spamming)
    const MAX_ORDERS_PER_WINDOW = 5;
    const rl = rateLimit('orders_ip', clientIp, MAX_ORDERS_PER_WINDOW, 10 * 60);
    const rlHeaders = getRateLimitHeaders(rl, MAX_ORDERS_PER_WINDOW);

    if (!rl.allowed) {
      console.warn('[Security Alert] Order flood blocked for IP: ' + clientIp);
      return NextResponse.json(
        { error: 'You are placing orders too quickly. Please wait ' + Math.ceil(rl.retryAfter / 60) + ' minutes before submitting another order.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const body = await request.json();
    const { tenantSlug, type, customer, items, subtotal, deliveryFee, total, language, notes, order_hp, promoCode, discount } = body;

    // SECURITY: Honeypot check for automated order bots
    if (order_hp) {
      console.warn('[Security Alert] Bot trapped in order placement honeypot from IP: ' + clientIp);
      return NextResponse.json(
        { error: 'Invalid order submission' },
        { status: 400, headers: rlHeaders }
      );
    }

    if (!tenantSlug || !type || !customer || !items || items.length === 0) {
      return NextResponse.json({ error: 'Missing required order details' }, { status: 400, headers: rlHeaders });
    }

    const db = await getDb();
    const tenant = await db.collection('tenants').findOne({ slug: tenantSlug.toLowerCase() });

    if (!tenant) {
      return NextResponse.json({ error: 'Store not found' }, { status: 404 });
    }

    // 1. Subscription suspended checks
    if (tenant.status !== 'active') {
      return NextResponse.json({ error: 'This restaurant menu is currently browse-only (billing suspended).' }, { status: 403 });
    }

    // 2. Ordering mode enabled checks
    const modeKey = type === 'dine-in' ? 'dineIn' : type === 'pickup' ? 'pickup' : 'delivery';
    if (!tenant.enabledModes[modeKey]) {
      return NextResponse.json({ error: `Ordering via ${type} is not enabled for this restaurant.` }, { status: 403 });
    }

    // 3. Operating hours & pause checks (evaluated in tenant local timezone)
    if (tenant.pausedUntil && new Date(tenant.pausedUntil).getTime() > Date.now()) {
      return NextResponse.json({ error: 'This restaurant has temporarily paused new orders.' }, { status: 403 });
    }
    if (!checkIfStoreOpen(tenant.openingHours, tenant.country)) {
      return NextResponse.json({ error: 'This restaurant is currently closed. Ordering is disabled.' }, { status: 403 });
    }

    // 4. Server-side price, add-ons, delivery fee & promo discount recalculation (#65, #67)
    const tenantIdStr = tenant._id.toString();
    const [dbProducts, dbModGroups] = await Promise.all([
      db.collection('products').find({ tenantId: tenantIdStr }).toArray(),
      db.collection('modifierGroups').find({ tenantId: tenantIdStr }).toArray(),
    ]);
    const prodById = new Map(dbProducts.map(p => [String(p._id), p]));
    const prodByName = new Map(dbProducts.map(p => {
      const nm = typeof p.name === 'object' ? (p.name.en || Object.values(p.name)[0] || '') : (p.name || '');
      return [String(nm).toLowerCase(), p];
    }));
    const addonPriceMap = new Map();
    dbModGroups.forEach(g => (g.options || []).forEach(opt => {
      const onm = typeof opt.name === 'object' ? (opt.name.en || Object.values(opt.name)[0] || '') : (opt.name || '');
      if (onm) addonPriceMap.set(String(onm).toLowerCase(), Number(opt.price) || 0);
    }));

    const verifiedItems = [];
    let serverSubtotal = 0;
    for (const it of items) {
      const qty = Math.max(1, Math.min(99, parseInt(it.quantity || it.qty || 1, 10) || 1));
      const nmStr = typeof it.name === 'object' ? (it.name.en || Object.values(it.name)[0] || '') : (it.name || '');
      const dbProd = (it.productId && prodById.get(String(it.productId))) || prodByName.get(String(nmStr).toLowerCase());
      const unitBase = dbProd ? (Number(dbProd.price) || 0) : Math.max(0, Number(it.price) || 0);
      let addonSum = 0;
      if (Array.isArray(it.addons)) {
        for (const a of it.addons) {
          const anm = typeof a === 'object' ? (a.name?.en || a.name || a.en || '') : String(a).replace(/\s*\(\+.*\)$/, '');
          const dbAddonP = addonPriceMap.get(String(anm).toLowerCase());
          addonSum += dbAddonP !== undefined ? dbAddonP : Math.max(0, Number(a?.price) || 0);
        }
      }
      const lineUnit = unitBase + addonSum;
      serverSubtotal += lineUnit * qty;
      verifiedItems.push({ ...it, productId: dbProd ? String(dbProd._id) : it.productId, quantity: qty, price: unitBase });
    }

    let serverDeliveryFee = 0;
    if (type === 'delivery') {
      const zones = Array.isArray(tenant.deliveryZones) ? tenant.deliveryZones : [];
      if (zones.length > 0) {
        const reqFee = Math.max(0, parseFloat(deliveryFee || 0) || 0);
        const matchedZone = zones.find(z => Math.abs((parseFloat(z.fee) || 0) - reqFee) < 0.01) || zones[0];
        serverDeliveryFee = Math.max(0, parseFloat(matchedZone?.fee) || 0);
      } else {
        serverDeliveryFee = Math.max(0, parseFloat(tenant.deliveryFee || 0) || 0);
      }
    }

    let serverDiscount = 0;
    if (promoCode) {
      const safeCode = String(promoCode).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const promo = await db.collection('promotions').findOne({
        tenantId: tenantIdStr,
        code: { $regex: `^${safeCode}$`, $options: 'i' },
        active: { $ne: false }
      });
      if (promo) {
        const minReq = parseFloat(promo.minOrder) || 0;
        if (serverSubtotal >= minReq) {
          const scopedIds = Array.isArray(promo.productIds) && promo.productIds.length > 0 ? new Set(promo.productIds.map(String)) : null;
          const eligibleSub = scopedIds
            ? verifiedItems.reduce((s, it) => (it.productId && scopedIds.has(String(it.productId))) ? s + (it.price * it.quantity) : s, 0)
            : serverSubtotal;
          if (promo.kind === 'Free delivery') {
            serverDeliveryFee = 0;
          } else if (promo.discountType === 'fixed' || promo.kind === 'Amount off the order') {
            serverDiscount = Math.min(eligibleSub, Math.max(0, parseFloat(promo.value || promo.discountValue) || 0));
          } else {
            const pct = Math.min(100, Math.max(0, parseFloat(promo.value || promo.discountValue) || 0));
            serverDiscount = (eligibleSub * pct) / 100;
          }
        }
      }
    }

    const serverTip = Math.max(0, parseFloat(body.tip || 0) || 0);
    const serverTotal = Math.max(0, serverSubtotal - serverDiscount + serverDeliveryFee + serverTip);

    // Generate random 5 digit order number
    const orderNo = Math.floor(10000 + Math.random() * 90000);

    const newOrder = {
      _id: new ObjectId().toString(),
      tenantId: tenantIdStr,
      orderNo,
      status: 'pending',
      type,
      customer,
      items: verifiedItems,
      subtotal: serverSubtotal,
      deliveryFee: serverDeliveryFee,
      discount: serverDiscount,
      tip: serverTip,
      promoCode: promoCode || '',
      total: serverTotal,
      language: language || 'en',
      notes: notes || '',
      createdAt: new Date()
    };

    await db.collection('orders').insertOne(newOrder);
    if (promoCode) {
      db.collection('promotions').updateOne(
        { tenantId: tenant._id.toString(), code: { $regex: `^${String(promoCode).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
        { $inc: { used: 1 } }
      ).catch(() => {});
    }

    // Broadcast in real-time to mobile app and web manager stream
    emitNewOrder(tenant._id.toString(), newOrder);

    // Dispatch notifications to configured manager alert channels asynchronously (non-blocking)
    sendOrderNotifications(newOrder, tenant).catch(notifErr => {
      console.error('Asynchronous notification dispatch error:', notifErr);
    });

    return NextResponse.json({ success: true, order: newOrder });
  } catch (error) {
    console.error('Order creation error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// GET: fetches orders for a specific tenant manager session (or masquerading session)
export async function GET(request) {
  try {
    const session = getSessionFromRequest(request);

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    let tenantId = session.tenantId;

    // Check if masquerading
    if (session.role === 'superadmin') {
      const masqueradeData = getMasqueradeFromRequest(request);
      if (masqueradeData) {
        tenantId = masqueradeData.tenantId;
      }
    } else if (!tenantId) {
      try {
        const db = await getDb();
        const user = await db.collection('users').findOne({ email: session.email });
        if (user && user.tenantId) {
          tenantId = user.tenantId;
        }
      } catch (e) {
        console.error('Dynamic tenant lookup failed, falling back:', e);
      }
    }

    if (!tenantId) {
      return NextResponse.json({ error: 'No tenant context found for session' }, { status: 400 });
    }

    const db = await getDb();
    const orders = await db.collection('orders')
      .find({ tenantId: tenantId.toString() })
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json(orders);
  } catch (error) {
    console.error('Order fetching error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
