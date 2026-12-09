import { emitNewOrder } from '@/lib/orderEvents';
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { sendOrderNotifications } from '@/lib/notifications';
import { checkIfStoreOpen } from '@/lib/timezone';
import { evaluatePromotion } from '@/lib/promotions';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

function getTextName(val) {
  if (!val) return '';
  if (typeof val === 'object') return String(val.en || Object.values(val)[0] || '');
  return String(val);
}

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
    const { tenantSlug, type, customer, items, language, notes, order_hp, promoCode } = body;

    // SECURITY: Honeypot check for automated order bots
    if (order_hp) {
      console.warn('[Security Alert] Bot trapped in order placement honeypot from IP: ' + clientIp);
      return NextResponse.json(
        { error: 'Invalid order submission' },
        { status: 400, headers: rlHeaders }
      );
    }

    const allowedTypes = ['dine-in', 'pickup', 'delivery'];
    if (!tenantSlug || !allowedTypes.includes(type) || !customer || typeof customer !== 'object' || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: 'Missing or invalid order details' }, { status: 400, headers: rlHeaders });
    }

    const custName = String(customer.name || '').trim().slice(0, 120);
    const custPhone = String(customer.phone || '').trim().slice(0, 40);
    const custAddress = String(customer.address || '').trim().slice(0, 300);
    const custTable = String(customer.tableNo || '').trim().slice(0, 40);
    const custEmail = String(customer.email || '').trim().slice(0, 160);

    if (!custName) {
      return NextResponse.json({ error: 'Customer name is required' }, { status: 400, headers: rlHeaders });
    }
    if (type !== 'dine-in' && !custPhone) {
      return NextResponse.json({ error: 'Customer phone number is required' }, { status: 400, headers: rlHeaders });
    }
    if (type === 'delivery' && !custAddress) {
      return NextResponse.json({ error: 'Delivery address is required' }, { status: 400, headers: rlHeaders });
    }
    if (type === 'dine-in' && !custTable) {
      return NextResponse.json({ error: 'Table number is required for dine-in orders' }, { status: 400, headers: rlHeaders });
    }

    const cleanCustomer = {
      ...customer,
      name: custName,
      phone: custPhone,
      address: custAddress,
      tableNo: custTable,
      email: custEmail,
    };

    const db = await getDb();
    const tenant = await db.collection('tenants').findOne({ slug: String(tenantSlug).toLowerCase() });

    if (!tenant) {
      return NextResponse.json({ error: 'Store not found' }, { status: 404 });
    }

    // 1. Subscription suspended checks
    if (tenant.status !== 'active') {
      return NextResponse.json({ error: 'This restaurant menu is currently browse-only (billing suspended).' }, { status: 403 });
    }

    // 2. Ordering mode enabled checks
    const modeKey = type === 'dine-in' ? 'dineIn' : type === 'pickup' ? 'pickup' : 'delivery';
    if (!tenant.enabledModes || !tenant.enabledModes[modeKey]) {
      return NextResponse.json({ error: `Ordering via ${type} is not enabled for this restaurant.` }, { status: 403 });
    }

    // 3. Operating hours, special dates & pause checks (evaluated in tenant local timezone)
    if (tenant.pausedUntil && new Date(tenant.pausedUntil).getTime() > Date.now()) {
      return NextResponse.json({ error: 'This restaurant has temporarily paused new orders.' }, { status: 403 });
    }
    if (!checkIfStoreOpen(tenant.openingHours, tenant.country, tenant.timezone, tenant.specialDates)) {
      return NextResponse.json({ error: 'This restaurant is currently closed. Ordering is disabled.' }, { status: 403 });
    }

    // 4. Server-side price, variations, add-ons, delivery fee & promo discount recalculation
    const tenantIdStr = tenant._id.toString();
    const [dbProducts, dbModGroups] = await Promise.all([
      db.collection('products').find({ tenantId: tenantIdStr }).toArray(),
      db.collection('modifierGroups').find({ tenantId: tenantIdStr }).toArray(),
    ]);
    const prodById = new Map(dbProducts.map(p => [String(p._id), p]));
    const prodByName = new Map(dbProducts.map(p => [getTextName(p.name).toLowerCase(), p]));

    const modOptPriceMap = new Map();
    dbModGroups.forEach(g => (g.options || []).forEach(opt => {
      const onm = getTextName(opt.name).toLowerCase();
      if (onm) modOptPriceMap.set(onm, Math.max(0, Number(opt.price) || 0));
      if (opt._id || opt.id) modOptPriceMap.set(String(opt._id || opt.id), Math.max(0, Number(opt.price) || 0));
    }));

    const verifiedItems = [];
    let serverSubtotal = 0;
    for (const it of items.slice(0, 100)) {
      const qty = Math.max(1, Math.min(99, parseInt(it.quantity || it.qty || 1, 10) || 1));
      const nmStr = getTextName(it.name);
      const dbProd = (it.productId && prodById.get(String(it.productId)))
        || (it._id && prodById.get(String(it._id)))
        || (nmStr && prodByName.get(nmStr.toLowerCase()));

      if (!dbProd) {
        return NextResponse.json({ error: `Unknown product in order: ${nmStr || 'item'}` }, { status: 400, headers: rlHeaders });
      }
      if (dbProd.isAvailable === false) {
        return NextResponse.json({ error: `${getTextName(dbProd.name) || 'Item'} is currently unavailable.` }, { status: 400, headers: rlHeaders });
      }

      const dbDiscP = Number(dbProd.discountedPrice);
      let unitBase = Math.max(0, (dbDiscP > 0 ? dbDiscP : Number(dbProd.price)) || 0);
      const sizeReq = getTextName(it.size || it.variation).trim().toLowerCase();
      if (sizeReq && Array.isArray(dbProd.variations)) {
        const matchedVar = dbProd.variations.find(v =>
          getTextName(v.name || v.label).trim().toLowerCase() === sizeReq
        );
        if (matchedVar) {
          const vDiscP = Number(matchedVar.discountedPrice);
          unitBase = Math.max(0, (vDiscP > 0 ? vDiscP : Number(matchedVar.price)) || unitBase);
        }
      }

      const prodAddonPriceMap = new Map(modOptPriceMap);
      if (Array.isArray(dbProd.addons)) {
        dbProd.addons.forEach(a => {
          const anm = getTextName(a.name).toLowerCase();
          if (anm) prodAddonPriceMap.set(anm, Math.max(0, Number(a.price) || 0));
        });
      }

      let addonSum = 0;
      const reqAddons = Array.isArray(it.addons) ? it.addons : (Array.isArray(it.modifiers) ? it.modifiers : []);
      for (const a of reqAddons) {
        const keyById = typeof a === 'object' && (a.id || a._id) ? String(a.id || a._id) : '';
        const anm = typeof a === 'object'
          ? getTextName(a.name || a).trim().toLowerCase()
          : String(a).replace(/\s*\(\+.*\)$/, '').trim().toLowerCase();
        const dbAddonP = (keyById && prodAddonPriceMap.get(keyById)) ?? (anm ? prodAddonPriceMap.get(anm) : undefined);
        if (dbAddonP !== undefined) {
          addonSum += dbAddonP;
        }
      }

      const lineUnit = Number((unitBase + addonSum).toFixed(2));
      serverSubtotal += lineUnit * qty;
      verifiedItems.push({
        ...it,
        productId: String(dbProd._id),
        name: dbProd.name || it.name,
        quantity: qty,
        price: Number(unitBase.toFixed(2)),
        priceCalculated: lineUnit,
      });
    }
    serverSubtotal = Number(serverSubtotal.toFixed(2));

    let serverDeliveryFee = 0;
    let matchedZone = null;
    if (type === 'delivery') {
      const zones = Array.isArray(tenant.deliveryZones) ? tenant.deliveryZones : [];
      if (zones.length > 0) {
        const reqZoneId = String(body.selectedZoneId || customer.zoneId || '').trim();
        const reqZoneName = String(customer.zoneName || '').trim().toLowerCase();
        matchedZone =
          (reqZoneId && zones.find(z => String(z.id || z._id) === reqZoneId)) ||
          (reqZoneName && zones.find(z => String(z.name || '').trim().toLowerCase() === reqZoneName)) ||
          zones[0];
        serverDeliveryFee = Math.max(0, parseFloat(matchedZone?.fee) || 0);
      } else {
        serverDeliveryFee = Math.max(0, parseFloat(tenant.deliveryFee || 0) || 0);
      }
    }

    const effectiveMinOrder = Math.max(
      Number(tenant.minOrderValue) || 0,
      Number(matchedZone?.minOrder) || 0
    );
    if (type === 'delivery' && effectiveMinOrder > 0 && serverSubtotal < effectiveMinOrder) {
      return NextResponse.json(
        { error: `Minimum order value for delivery is ${effectiveMinOrder}.` },
        { status: 400, headers: rlHeaders }
      );
    }

    let serverDiscount = 0;
    let appliedPromoId = null;
    const cleanPromoCode = String(promoCode || '').trim().toUpperCase();
    if (cleanPromoCode) {
      const safeCode = cleanPromoCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const promo = await db.collection('promotions').findOne({
        tenantId: tenantIdStr,
        code: { $regex: `^${safeCode}$`, $options: 'i' },
        on: { $ne: false },
        active: { $ne: false }
      });
      if (promo) {
        const promoEval = evaluatePromotion({
          promo,
          subtotal: serverSubtotal,
          items: verifiedItems,
          orderType: type,
        });
        if (promoEval.valid) {
          appliedPromoId = promo._id;
          if (promoEval.freeDelivery) {
            serverDeliveryFee = 0;
          } else {
            serverDiscount = Math.min(serverSubtotal, promoEval.discountAmount);
          }
        }
      }
    }

    const serverTip = Math.max(0, Number((parseFloat(body.tip || 0) || 0).toFixed(2)));
    const serverTotal = Number(Math.max(0, serverSubtotal - serverDiscount + serverDeliveryFee + serverTip).toFixed(2));

    // Generate random 5 digit order number
    const orderNo = Math.floor(10000 + Math.random() * 90000);

    const newOrder = {
      _id: new ObjectId().toString(),
      tenantId: tenantIdStr,
      orderNo,
      status: 'pending',
      type,
      customer: cleanCustomer,
      items: verifiedItems,
      subtotal: serverSubtotal,
      deliveryFee: serverDeliveryFee,
      discount: serverDiscount,
      tip: serverTip,
      promoCode: appliedPromoId ? cleanPromoCode : '',
      paymentMethod: String(body.paymentMethod || customer.paymentMethod || 'cash').slice(0, 40),
      total: serverTotal,
      language: String(language || 'en').slice(0, 12),
      notes: String(notes || '').slice(0, 500),
      createdAt: new Date()
    };

    await db.collection('orders').insertOne(newOrder);
    if (appliedPromoId) {
      db.collection('promotions').updateOne(
        { _id: appliedPromoId, tenantId: tenantIdStr },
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
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const orders = await db.collection('orders')
      .find({ tenantId: tenantId.toString() })
      .sort({ createdAt: -1 })
      .limit(500)
      .toArray();

    return NextResponse.json(orders);
  } catch (error) {
    console.error('Order fetching error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
