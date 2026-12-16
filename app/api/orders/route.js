import { emitNewOrder } from '@/lib/orderEvents';
import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { sendOrderNotifications } from '@/lib/notifications';
import { checkIfStoreOpen, getCountryTimezone } from '@/lib/timezone';
import { evaluatePromotion } from '@/lib/promotions';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { getStore, findTenantRecord, openOrdersFor, MAX_OPEN_ORDERS, createOrder as createMemOrder, adaptDbOrderToPlaced } from '@/server/data';
import { areaAt, needsSpot, openState, promoTotals, storeNow, validSpot, zoneFor } from '@/data/logic';
import { linePrice, summary } from '@/store/lines';
import { nextOrderNo } from '@/lib/orderNumber';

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

    // New Storefront v2 PlacedOrder payload ({ store, lines, type, customer, ... })
    if (typeof body.store === 'string' && Array.isArray(body.lines)) {
      if (body.order_hp) {
        return NextResponse.json({ error: 'invalid' }, { status: 400, headers: rlHeaders });
      }
      const allowedV2Types = ['delivery', 'pickup', 'dinein'];
      const v2Type = String(body.type || '');
      const hasTable = body.table !== undefined && body.table !== null && String(body.table).trim() !== '';
      const custName = String(body.customer?.name || (hasTable ? `Table ${body.table}` : '')).trim().slice(0, 120);
      const custPhone = String(body.customer?.phone || '').trim().slice(0, 40);

      if (!body.store.trim() || !allowedV2Types.includes(v2Type) || !body.lines.length || (!hasTable && (!custName || !custPhone))) {
        return NextResponse.json({ error: 'invalid' }, { status: 422, headers: rlHeaders });
      }

      const cleanSlug = body.store.trim().toLowerCase();
      const [store, tenant] = await Promise.all([getStore(cleanSlug), findTenantRecord(cleanSlug)]);
      if (!store) {
        return NextResponse.json({ error: 'store_not_found' }, { status: 404, headers: rlHeaders });
      }

      // Every refusal says why (the storefront shows one message; the reason is for logs and support).
      const closed = (reason, detail = '') => {
        console.warn(`[orders] ${body.store} refused: ${reason}${detail ? ' (' + detail + ')' : ''}`);
        return NextResponse.json({ error: 'store_closed', reason }, { status: 409, headers: rlHeaders });
      };
      if (tenant && tenant.status !== 'active') {
        return closed('inactive');
      }
      const tz = (tenant?.timezone && typeof tenant.timezone === 'string' && tenant.timezone.includes('/'))
        ? tenant.timezone
        : getCountryTimezone(store.branch.country);
      const os = process.env.DEMO_ALWAYS_OPEN === '1'
        ? { kind: 'open' }
        : openState(store.branch, storeNow(tz));
      if (os.kind !== 'open') {
        return closed('outside_hours', `${tz} ${os.kind}`);
      }
      if (tenant && process.env.DEMO_ALWAYS_OPEN !== '1' && tenant.pausedUntil && new Date(String(tenant.pausedUntil)).getTime() > Date.now()) {
        return closed('paused');
      }

      const modeInfo = store.branch[v2Type === 'delivery' ? 'delivery' : v2Type === 'pickup' ? 'pickup' : 'dinein'];
      if (!modeInfo?.on || (v2Type !== 'pickup' && store.branch.plan === 'free')) {
        return closed(!modeInfo?.on ? `${v2Type}_off` : `${v2Type}_not_on_plan`);
      }

      // Up to MAX_OPEN_ORDERS (3) orders in progress per customer phone per store, e.g. a pickup and a
      // dine-in at once. Table QR orders have no phone and aren't limited here.
      if (!hasTable && custPhone) {
        const open = await openOrdersFor(cleanSlug, custPhone, tenant?._id ? String(tenant._id) : undefined);
        if (open.length >= MAX_OPEN_ORDERS) {
          return NextResponse.json(
            { error: 'order_open', max: MAX_OPEN_ORDERS, id: open[0].id, number: open[0].number },
            { status: 409, headers: rlHeaders }
          );
        }
      }

      // Server-side line verification & pricing recomputation
      const dec = store.branch.currency.decimals;
      const roundAmt = (v) => +(Math.max(0, Number(v) || 0)).toFixed(dec);
      let serverSub = 0;
      const verifiedLines = [];
      const readableItems = [];
      const prodIdsForPromo = [];

      for (const rawLine of body.lines.slice(0, 100)) {
        const prod = store.products.find((p) => p.id === String(rawLine?.id || ''));
        if (!prod || prod.stock) {
          return NextResponse.json({ error: 'invalid', reason: 'item_unavailable' }, { status: 422, headers: rlHeaders });
        }
        const qty = Math.max(0.1, Math.min(99, Number(rawLine.qty) || 1));
        const opts = (rawLine.opts && typeof rawLine.opts === 'object') ? rawLine.opts : {};
        const lineClean = { key: String(rawLine.key || prod.id), id: prod.id, qty, opts, note: rawLine.note ? String(rawLine.note).slice(0, 300) : undefined };
        const computedLine = linePrice(store, lineClean);
        const unit = roundAmt(computedLine / qty);
        serverSub += computedLine;
        verifiedLines.push(lineClean);
        prodIdsForPromo.push({ productId: prod.id, priceCalculated: unit, quantity: qty });
        const optSummary = summary(store, lineClean, 'en');
        readableItems.push({
          productId: prod.id,
          qty,
          quantity: qty,
          name: prod.name.en,
          price: unit,
          priceCalculated: unit,
          opts: optSummary ? optSummary.split(' · ') : [],
          note: lineClean.note || '',
          notes: lineClean.note || '',
        });
      }
      serverSub = roundAmt(serverSub);

      // Delivery zone fee & minimum check
      let serverFee = 0;
      let matchedAreaName;
      if (v2Type === 'delivery') {
        // Stores with distance rings and no area list: the customer's spot (address.loc) decides the ring and fee.
        const spot = validSpot(body.address?.loc);
        const areaObj = areaAt(store.branch, store.branch.delivery.areas.find((a) => a.id === String(body.address?.area || '')), spot);
        if (areaObj && needsSpot(store.branch) && !spot) {
          return NextResponse.json({ error: 'invalid', field: 'loc' }, { status: 422, headers: rlHeaders });
        }
        const zone = areaObj ? zoneFor(store.branch, areaObj) : null;
        if (!areaObj || !zone) {
          return NextResponse.json({ error: 'invalid', field: 'area' }, { status: 422, headers: rlHeaders });
        }
        if (zone.min > 0 && serverSub < zone.min) {
          return NextResponse.json({ error: 'invalid', field: 'min_order' }, { status: 422, headers: rlHeaders });
        }
        const typedArea = String(body.address?.areaText || '').trim().slice(0, 120);
        if (store.branch.delivery.freeArea && !typedArea) {
          return NextResponse.json({ error: 'invalid', field: 'areaText' }, { status: 422, headers: rlHeaders });
        }
        if (!String(body.address?.street || '').trim() || !String(body.address?.building || '').trim()) {
          return NextResponse.json({ error: 'invalid', field: 'street' }, { status: 422, headers: rlHeaders });
        }
        serverFee = roundAmt(zone.fee);
        matchedAreaName = typedArea || areaObj.name.en;
      }

      // Promotions recomputation
      const reqPromo = String(body.extras?.promo || '').trim().toUpperCase();
      const pt = promoTotals(store.promotions, {
        sub: serverSub,
        lines: verifiedLines.map((l) => ({ id: l.id, total: linePrice(store, l) })),
        type: v2Type,
        code: reqPromo || null,
        round: roundAmt,
      });
      let serverDiscount = roundAmt(pt.discount);
      const freeDelivery = pt.freeDelivery;
      const appliedPromoCode = pt.codeOk ? reqPromo : '';
      serverDiscount = Math.min(serverSub, serverDiscount);
      if (freeDelivery) serverFee = 0;

      const tipPct = Number(body.extras?.tip) || 0;
      const serverTip = store.branch.tips.on && tipPct > 0 ? roundAmt((serverSub * Math.min(50, tipPct)) / 100) : 0;
      const serverTotal = roundAmt(Math.max(0, serverSub - serverDiscount + serverFee + serverTip));

      const rawId = typeof body.id === 'string' && /^[a-z0-9_-]{4,40}$/i.test(body.id) ? body.id : `o${Date.now().toString(36)}`;
      const db = tenant?._id ? await getDb() : null;
      // One number for the customer, Manager, the app and alerts. (Demo stores aren't in the database.)
      const orderNo = db ? await nextOrderNo(db, tenant._id) : Math.floor(1000 + Math.random() * 9000);
      const atNow = Date.now();

      const placedDoc = {
        _id: rawId,
        id: rawId,
        orderNo,
        number: String(orderNo),
        tenantId: tenant?._id ? String(tenant._id) : cleanSlug,
        store: cleanSlug,
        type: v2Type,
        table: hasTable ? Number(body.table) || undefined : undefined,
        customer: {
          name: custName,
          phone: custPhone,
          tableNo: hasTable ? String(body.table) : '',
          // The full line the kitchen and driver read: area, street, building, floor, landmark.
          address: matchedAreaName
            ? [matchedAreaName, body.address?.street, body.address?.building && `Bldg ${body.address.building}`, body.address?.floor && `Floor ${body.address.floor}`, body.address?.landmark && `Near ${body.address.landmark}`]
                .map((x) => (x ? String(x).trim().slice(0, 120) : '')).filter(Boolean).join(', ')
            : '',
        },
        address: body.address && typeof body.address === 'object' ? {
          id: String(body.address.id || '').slice(0, 40),
          area: String(body.address.area || '').slice(0, 60),
          areaText: body.address.areaText ? String(body.address.areaText).slice(0, 120) : undefined,
          street: String(body.address.street || '').slice(0, 160),
          building: String(body.address.building || '').slice(0, 80),
          floor: body.address.floor ? String(body.address.floor).slice(0, 40) : undefined,
          landmark: body.address.landmark ? String(body.address.landmark).slice(0, 160) : undefined,
          loc: body.address.loc && Number.isFinite(Number(body.address.loc.lat)) && Number.isFinite(Number(body.address.loc.lng))
            ? { lat: Number(body.address.loc.lat), lng: Number(body.address.loc.lng) } : undefined,
        } : undefined,
        note: body.note ? String(body.note).slice(0, 500) : undefined,
        notes: body.note ? String(body.note).slice(0, 500) : '',
        payWith: body.payWith !== undefined ? body.payWith : null,
        // Paid at the store's own card machine, so only where the customer is at the store.
        paymentMethod: body.paymentMethod === 'card_store' && v2Type !== 'delivery' && store.branch.cardAtStore ? 'card_store' : 'cash',
        lines: verifiedLines,
        extras: {
          promo: appliedPromoCode || null,
          tip: tipPct,
          oos: String(body.extras?.oos || 'replace'),
        },
        totals: { subtotal: serverSub, discount: serverDiscount, fee: serverFee, tip: serverTip, total: serverTotal },
        subtotal: serverSub,
        discount: serverDiscount,
        deliveryFee: serverFee,
        tip: serverTip,
        promoCode: appliedPromoCode,
        total: serverTotal,
        items: readableItems,
        storeName: store.brandName.en,
        areaName: matchedAreaName,
        status: 'sent',
        times: { sent: atNow },
        at: atNow,
        createdAt: new Date(atNow),
      };

      if (db) {
        await db.collection('orders').insertOne(placedDoc);
        emitNewOrder(String(tenant._id), placedDoc);
        sendOrderNotifications(placedDoc, tenant).catch(() => {});
      } else {
        await createMemOrder(adaptDbOrderToPlaced(placedDoc));
      }

      return NextResponse.json(adaptDbOrderToPlaced(placedDoc), { status: 201, headers: rlHeaders });
    }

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
    if (process.env.DEMO_ALWAYS_OPEN !== '1' && tenant.pausedUntil && new Date(tenant.pausedUntil).getTime() > Date.now()) {
      return NextResponse.json({ error: 'This restaurant has temporarily paused new orders.' }, { status: 403 });
    }
    if (process.env.DEMO_ALWAYS_OPEN !== '1' && !checkIfStoreOpen(tenant.openingHours, tenant.country, tenant.timezone, tenant.specialDates)) {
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
      // Same rule as the storefront: in "general" mode one flat fee applies and the zones are ignored.
      const zones = String(tenant.deliveryMode || '') === 'general' ? [] : (Array.isArray(tenant.deliveryZones) ? tenant.deliveryZones : []);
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

    const orderNo = await nextOrderNo(db, tenantIdStr);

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
    const col = db.collection('orders');
    const tid = tenantId.toString();

    // Boards poll this every few seconds. Most polls change nothing, so first ask the database three
    // tiny indexed questions (how many orders, newest, last change) and answer 304 when they match
    // what the client already has, instead of pulling up to 500 full orders again.
    const [n, lastNew, lastChange] = await Promise.all([
      col.countDocuments({ tenantId: tid }),
      col.find({ tenantId: tid }, { projection: { createdAt: 1 } }).sort({ createdAt: -1 }).limit(1).next(),
      col.find({ tenantId: tid, updatedAt: { $exists: true } }, { projection: { updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(1).next(),
    ]);
    const url = new URL(request.url);
    const stamp = (d) => { const t = d ? new Date(d).getTime() : 0; return Number.isFinite(t) ? t : 0; };
    const etag = `W/"o${n}-${stamp(lastNew?.createdAt)}-${stamp(lastChange?.updatedAt)}-${url.searchParams.get('since') || ''}"`;
    const cacheHeaders = { ETag: etag, 'Cache-Control': 'private, no-cache' };
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers: cacheHeaders });
    }

    // ?since=<ms> lets the app's history load a longer window (up to 90 days) than the live board's latest 500.
    const sinceMs = Number(url.searchParams.get('since'));
    const query = { tenantId: tid };
    let cap = 500;
    if (Number.isFinite(sinceMs) && sinceMs > 0) {
      query.createdAt = { $gte: new Date(Math.max(sinceMs, Date.now() - 91 * 864e5)) };
      cap = 3000;
    }
    const orders = await col
      .find(query)
      .sort({ createdAt: -1 })
      .limit(cap)
      .toArray();

    return NextResponse.json(orders, { headers: cacheHeaders });
  } catch (error) {
    console.error('Order fetching error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
