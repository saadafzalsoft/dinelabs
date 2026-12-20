import { NextResponse } from 'next/server';
import { getAuthorizedSuperAdmin, hashPassword } from '@/lib/auth';
import { isSafeImageUrl } from '@/lib/security';
import { getDb } from '@/lib/db';
import { isFreeTierValue, PREMIUM_TIER } from '@/lib/plans';
import { ObjectId } from 'mongodb';
import { cleanSlug, validateSlug } from '@/lib/slug';
import { TRIAL_MONTHS, addMonths, isOnTrial, trialFields } from '@/lib/trials';

// Two plans: 0 = Free, 2 = Premium. Any other paid value (1, 3, 'premium') is Premium.
function parseTierNum(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  return isFreeTierValue(raw) ? 0 : 2;
}

export async function GET(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const db = await getDb();
    const tenants = await db.collection('tenants').find({}).toArray();
    const users = await db.collection('users').find({ role: 'manager' }).toArray();
    const adminUsers = await db.collection('users').find({ role: 'superadmin' }, { projection: { password: 0 } }).toArray();
    const orders = await db.collection('orders').find({}, { projection: { tenantId: 1, total: 1, createdAt: 1, status: 1 } }).toArray();
    const prodAgg = await db.collection('products').aggregate([{ $group: { _id: { $toString: '$tenantId' }, count: { $sum: 1 } } }]).toArray();
    const catAgg = await db.collection('categories').aggregate([{ $sort: { order: 1 } }, { $group: { _id: { $toString: '$tenantId' }, count: { $sum: 1 }, names: { $push: { id: { $toString: '$_id' }, name: '$name' } } } }]).toArray();
    const perCat = await db.collection('products').aggregate([{ $unwind: '$categories' }, { $group: { _id: { $toString: '$categories' }, n: { $sum: 1 } } }]).toArray();
    const perCatMap = Object.fromEntries(perCat.map(x => [String(x._id), x.n]));
    const prodMap = Object.fromEntries(prodAgg.map(x => [String(x._id), x.count]));
    const catMap = Object.fromEntries(catAgg.map(x => [String(x._id), x.count]));
    // The store's real category names, in menu order, for its Menu tab in Super.
    const catNames = Object.fromEntries(catAgg.map(x => [String(x._id), (x.names || []).slice(0, 8).map(({ id, name: n }) => ({ name: n && typeof n === 'object' ? (n.en || Object.values(n).find(v => typeof v === 'string') || '') : String(n || ''), products: perCatMap[id] || 0 })).filter(c => c.name)]));
    
    let totalOrdersCount = 0;
    let platformRevenueSum = 0;
    
    const enriched = tenants.map(t => {
      const tid = t._id.toString();
      const manager = users.find(u => (u.tenantId || '').toString() === tid || (t.ownerEmail && u.email === t.ownerEmail));
      const tenantOrders = orders.filter(o => o.tenantId === tid);
      
      const ordersCount = tenantOrders.length;
      const declinedCount = tenantOrders.filter(o => ['declined', 'rejected', 'cancelled'].includes(o.status)).length;
      const openOrders = tenantOrders.filter(o => ['pending', 'accepted', 'ready', 'shipped', 'sent', 'preparing', 'onway'].includes(o.status)).length;
      const revenueSum = tenantOrders
        .filter(o => !['declined', 'rejected', 'cancelled'].includes(o.status))
        .reduce((sum, o) => sum + (parseFloat(o.total) || 0), 0);
      
      totalOrdersCount += ordersCount;
      platformRevenueSum += revenueSum;
      
      let lastOrderTime = 'No orders yet';
      if (tenantOrders.length > 0) {
        const sortedOrders = [...tenantOrders].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        lastOrderTime = sortedOrders[0].createdAt;
      }
      
      // The last 30 days, for "Orders 30d", "GMV 30d" and "Avg order · last 30 days" (all-time totals were shown).
      const since30 = Date.now() - 30 * 864e5;
      const recent = tenantOrders.filter(o => new Date(o.createdAt).getTime() >= since30 && !['declined', 'rejected', 'cancelled'].includes(o.status));
      const orders30 = recent.length;
      const revenue30 = recent.reduce((sum, o) => sum + (parseFloat(o.total) || 0), 0);
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
      const ordersThisMonth = tenantOrders.filter(o => new Date(o.createdAt).getTime() >= monthStart && !['declined', 'rejected', 'cancelled'].includes(o.status)).length;

      const errorRate = ordersCount > 0 ? ((declinedCount / ordersCount) * 100).toFixed(1) + '%' : '0.0%';

      const { managerPasswordPlain: _omitPw, pushTokens: _omitTokens, ...safeTenant } = t;
      return {
        ...safeTenant,
        managerEmail: manager ? manager.email : (t.ownerEmail || 'N/A'),
        managerPhone: manager?.phone || '',
        ownerLastSeenAt: manager?.lastSeenAt || null,
        // Stores the team added before the source was recorded carry the setup line in their ledger.
        signupSource: t.signupSource || (t.ledger?.[0]?.description === 'Ecosystem Registration Setup' ? 'team' : ''),
        productsCount: prodMap[tid] || 0,
        categoriesCount: catMap[tid] || 0,
        categoryNames: catNames[tid] || [],
        // A phone has registered for order alerts: the owner installed the mobile app and signed in.
        hasApp: Array.isArray(t.pushTokens) && t.pushTokens.length > 0,
        openOrders,
        totalOrders: ordersCount,
        totalRevenue: revenueSum,
        orders30,
        revenue30,
        ordersThisMonth,
        lastOrderTime,
        errorRate
      };
    });

    const activeCount = tenants.filter(t => t.status === 'active').length;
    const suspendedCount = tenants.filter(t => t.status === 'suspended').length;

    // Calculate real platform dashboard stats
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfYesterday = new Date(startOfToday.getTime() - 24 * 60 * 60 * 1000);
    
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);

    const activeOrders = orders.filter(o => o.status !== 'declined');

    // Helper to calculate totals for a date range
    const getRangeStats = (start, end) => {
      const filtered = activeOrders.filter(o => {
        const d = new Date(o.createdAt);
        return d >= start && (!end || d < end);
      });
      const rev = filtered.reduce((s, o) => s + (parseFloat(o.total) || 0), 0);
      return { count: filtered.length, revenue: rev };
    };

    const todayStats = getRangeStats(startOfToday);
    const yesterdayStats = getRangeStats(startOfYesterday, startOfToday);

    const weekStats = getRangeStats(sevenDaysAgo);
    const prevWeekStats = getRangeStats(fourteenDaysAgo, sevenDaysAgo);

    const monthStats = getRangeStats(thirtyDaysAgo);
    const prevMonthStats = getRangeStats(sixtyDaysAgo, thirtyDaysAgo);

    const pct = (cur, prev) => {
      if (prev === 0) return cur > 0 ? 100 : 0;
      return parseFloat((((cur - prev) / prev) * 100).toFixed(1));
    };

    // Calculate chart shapes dynamically based on actual active orders
    // Today chart shape (8 intervals)
    const todayChartSeries = Array(8).fill(0);
    activeOrders.filter(o => new Date(o.createdAt) >= startOfToday).forEach(o => {
      const h = new Date(o.createdAt).getHours();
      let idx = Math.floor(h / 3); // 8 intervals of 3 hours
      if (idx > 7) idx = 7;
      todayChartSeries[idx] += 1;
    });

    // Week chart shape (7 days)
    const weekChartSeries = Array(7).fill(0);
    activeOrders.filter(o => new Date(o.createdAt) >= sevenDaysAgo).forEach(o => {
      const day = new Date(o.createdAt).getDay(); // 0: Sun, 1: Mon...
      const idx = day === 0 ? 6 : day - 1; // Mon-Sun
      weekChartSeries[idx] += 1;
    });

    // Month chart shape (4 weeks)
    const monthChartSeries = Array(4).fill(0);
    activeOrders.filter(o => new Date(o.createdAt) >= thirtyDaysAgo).forEach(o => {
      const diffTime = Math.abs(now - new Date(o.createdAt));
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      const idx = Math.min(3, Math.floor((30 - diffDays) / 7.5));
      if (idx >= 0) monthChartSeries[idx] += 1;
    });

    const realStats = {
      today: {
        orders: todayStats.count,
        revenue: todayStats.revenue,
        trend: `${pct(todayStats.count, yesterdayStats.count) >= 0 ? '+' : ''}${pct(todayStats.count, yesterdayStats.count)}% vs yesterday`,
        chart: todayChartSeries
      },
      week: {
        orders: weekStats.count,
        revenue: weekStats.revenue,
        trend: `${pct(weekStats.count, prevWeekStats.count) >= 0 ? '+' : ''}${pct(weekStats.count, prevWeekStats.count)}% vs last week`,
        chart: weekChartSeries
      },
      month: {
        orders: monthStats.count,
        revenue: monthStats.revenue,
        trend: `${pct(monthStats.count, prevMonthStats.count) >= 0 ? '+' : ''}${pct(monthStats.count, prevMonthStats.count)}% vs last month`,
        chart: monthChartSeries
      }
    };

    return NextResponse.json({
      tenants: enriched,
      currentAdmin: session ? { email: session.email, name: session.name || session.email?.split('@')[0] || 'Admin', role: 'Admin' } : null,
      members: adminUsers.map(a => ({
        id: a._id.toString(),
        n: a.name || a.email?.split('@')[0] || 'Admin',
        e: a.email,
        role: 'Admin',
        status: a.status === 'deactivated' ? 'Deactivated' : (a.status === 'invited' ? 'Invited' : 'Active'),
        last: a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Never',
        brands: enriched.length,
        you: session && a.email === session.email
      })),
      admins: adminUsers.map(a => ({ id: a._id.toString(), name: a.name || a.email?.split('@')[0] || 'Admin', email: a.email, role: 'Admin', status: a.status === 'deactivated' ? 'Deactivated' : 'Active' })),
      stats: {
        totalOrders: totalOrdersCount,
        platformRevenue: platformRevenueSum,
        activeCount,
        suspendedCount
      },
      realStats
    });
  } catch (error) {
    console.error('Super tenants GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const {
      slug, name, brand, businessType, ownerName, phone, managerEmail, managerPassword,
      tier, billingCycle, enabledModes, languages, baseCurrency, defaultLanguage,
      assignedNotifications, logoUrl, billing, country, notes, brandNotes,
      trialMonths, trialEndsAt
    } = await request.json();

    if (!slug || !name || !managerEmail || !managerPassword) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    if (logoUrl && !isSafeImageUrl(String(logoUrl).trim())) {
      return NextResponse.json({ error: 'Invalid logoUrl' }, { status: 400 });
    }

    const cleanCandidate = cleanSlug(slug);
    const slugValidation = validateSlug(cleanCandidate);
    if (!slugValidation.valid) {
      return NextResponse.json({ error: slugValidation.error }, { status: 400 });
    }

    const db = await getDb();

    const existingTenant = await db.collection('tenants').findOne({ slug: cleanCandidate });
    if (existingTenant) {
      return NextResponse.json({ error: `Store slug 'dinelabs.co/${cleanCandidate}' is already taken` }, { status: 400 });
    }

    const cleanEmail = managerEmail.toLowerCase().trim();
    const existingUser = await db.collection('users').findOne({ email: cleanEmail });
    if (existingUser) {
      return NextResponse.json({ error: 'Manager email is already registered' }, { status: 400 });
    }

    // A free Premium trial: a length in months, or the end date of the brand's running trial.
    const sharedEnd = trialEndsAt ? new Date(trialEndsAt) : null;
    const trialEnd = TRIAL_MONTHS.includes(trialMonths) ? addMonths(new Date(), trialMonths)
      : sharedEnd && sharedEnd > new Date() && sharedEnd <= addMonths(new Date(), 12) ? sharedEnd : null;
    const parsedTier = trialEnd ? 2 : (parseTierNum(tier) ?? 0);
    const daysOfWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const tenantId = new ObjectId().toString();

    const newTenant = {
      _id: tenantId,
      slug: cleanCandidate,
      name: String(name).trim().slice(0, 120),
      restaurantName: String(name).trim().slice(0, 120),
      brandName: String(brand || name).trim().slice(0, 120),
      businessType: String(businessType || 'restaurant').trim().slice(0, 60),
      signupSource: 'team',
      ownerName: String(ownerName || '').trim().slice(0, 120),
      ownerEmail: cleanEmail,
      ownerPhone: String(phone || '').trim().slice(0, 40),
      logoUrl: logoUrl ? logoUrl.trim() : '',
      tier: parsedTier,
      status: 'active',
      enabledModes: enabledModes || { dineIn: parsedTier >= 2, pickup: true, delivery: parsedTier >= 2 },
      openingHours: daysOfWeek.map(day => ({ day, open: '09:00', close: '22:00', isOpen: true })),
      waitTimes: { delivery: 40, pickup: 20 },
      country: country || 'United States',
      baseCurrency: baseCurrency || 'USD',
      languages: Array.isArray(languages) && languages.length ? languages : ['en'],
      defaultLanguage: defaultLanguage || 'en',
      assignedNotifications: assignedNotifications || { email: true, telegram: parsedTier >= 2 },
      notes: String(notes || '').slice(0, 2000),
      brandNotes: String(brandNotes || '').slice(0, 2000),
      billing: billing || {
        cycle: billingCycle === 'annual' ? 'annual' : 'monthly',
        amount: parsedTier === 0 ? 0 : (billingCycle === 'annual' ? PREMIUM_TIER.priceAnnual : PREMIUM_TIER.price),
        start: new Date().toISOString().slice(0, 10),
        renewal: new Date(Date.now() + (billingCycle === 'annual' ? 365 : 30) * 86400000).toISOString().slice(0, 10)
      },
      ...(trialEnd ? trialFields(trialEnd) : {}),
      ledger: [
        {
          date: new Date().toISOString(),
          description: 'Ecosystem Registration Setup',
          amount: 0.00,
          status: 'Paid'
        }
      ],
      createdAt: new Date(),
    };

    const newUser = {
      _id: new ObjectId().toString(),
      name: String(ownerName || name).trim().slice(0, 120),
      email: cleanEmail,
      phone: String(phone || '').trim().slice(0, 40),
      password: hashPassword(managerPassword),
      role: 'manager',
      status: 'active',
      tenantId: tenantId,
      tenantIds: [tenantId],
      createdAt: new Date(),
    };

    await db.collection('tenants').insertOne(newTenant);
    await db.collection('users').insertOne(newUser);
    await db.collection('super_activity').insertOne({
      _id: new ObjectId().toString(),
      actor: session.email,
      action: 'brand.create',
      target: cleanCandidate,
      tenantId,
      detail: `Created ${newTenant.name} (Tier ${parsedTier})`,
      createdAt: new Date(),
    }).catch(() => {});

    return NextResponse.json({ success: true, tenant: newTenant });
  } catch (error) {
    console.error('Super tenants POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const {
      id, status, tier, billingCycle, notes, brandNotes, name, brandName,
      businessType, ownerName, phone, enabledModes, languages, baseCurrency,
      defaultLanguage, ledger, assignedNotifications, logoUrl, billing,
      managerPassword, country, paymentEntry, trialMonths
    } = body;

    if (!id) {
      return NextResponse.json({ error: 'Tenant ID is required' }, { status: 400 });
    }

    if (logoUrl && !isSafeImageUrl(String(logoUrl).trim())) {
      return NextResponse.json({ error: 'Invalid logoUrl' }, { status: 400 });
    }

    const db = await getDb();
    const queryId = id.toString();

    if (trialMonths !== undefined && !TRIAL_MONTHS.includes(trialMonths)) {
      return NextResponse.json({ error: 'Choose a trial of 1, 3 or 6 months' }, { status: 400 });
    }

    const current = await db.collection('tenants').findOne({ _id: queryId })
      || (ObjectId.isValid(queryId) ? await db.collection('tenants').findOne({ _id: new ObjectId(queryId) }) : null);
    if (!current) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }
    if (trialMonths !== undefined && !isFreeTierValue(current.tier) && !isOnTrial(current)) {
      return NextResponse.json({ error: 'This store is already on Premium' }, { status: 409 });
    }

    if (managerPassword !== undefined) {
      const newPassword = String(managerPassword).trim();
      if (newPassword.length < 8) {
        return NextResponse.json({ error: 'The password needs at least 8 characters' }, { status: 400 });
      }
      // A branch has no login of its own: its owner signs in with the account of the first store.
      const users = db.collection('users');
      const ids = [queryId, ...(ObjectId.isValid(queryId) ? [new ObjectId(queryId)] : [])];
      const owner = await users.findOne({ role: 'manager', tenantId: { $in: ids } })
        || (current.ownerEmail ? await users.findOne({ role: 'manager', email: String(current.ownerEmail).toLowerCase() }) : null);
      if (!owner) {
        return NextResponse.json({ error: 'This store has no owner login' }, { status: 404 });
      }
      await users.updateOne({ _id: owner._id }, { $set: { password: hashPassword(newPassword), passwordUpdatedAt: new Date() } });
    }

    const updateObj = {};
    if (name !== undefined) {
      updateObj.name = String(name).trim().slice(0, 120);
      updateObj.restaurantName = String(name).trim().slice(0, 120);
    }
    if (brandName !== undefined) updateObj.brandName = String(brandName).trim().slice(0, 120);
    if (businessType !== undefined) updateObj.businessType = String(businessType).trim().slice(0, 60);
    if (ownerName !== undefined) updateObj.ownerName = String(ownerName).trim().slice(0, 120);
    if (phone !== undefined) updateObj.ownerPhone = String(phone).trim().slice(0, 40);
    if (status !== undefined) updateObj.status = status;
    if (tier !== undefined) {
      const parsed = parseTierNum(tier);
      if (parsed !== undefined) updateObj.tier = parsed;
    }
    if (enabledModes !== undefined) updateObj.enabledModes = enabledModes;
    if (languages !== undefined) updateObj.languages = languages;
    if (baseCurrency !== undefined) updateObj.baseCurrency = baseCurrency;
    if (defaultLanguage !== undefined) updateObj.defaultLanguage = defaultLanguage;
    if (country !== undefined) updateObj.country = country;
    if (ledger !== undefined) updateObj.ledger = ledger;
    if (assignedNotifications !== undefined) updateObj.assignedNotifications = assignedNotifications;
    if (logoUrl !== undefined) updateObj.logoUrl = logoUrl.trim();
    if (billing !== undefined) updateObj.billing = billing;
    if (billingCycle !== undefined && billing === undefined) updateObj['billing.cycle'] = billingCycle;
    if (notes !== undefined) updateObj.notes = String(notes || '').slice(0, 2000);
    if (brandNotes !== undefined) updateObj.brandNotes = String(brandNotes || '').slice(0, 2000);

    const unset = { managerPasswordPlain: '' };
    // A store its owner deleted, set back to Live (or any status but Archived): the deletion is undone, so the
    // store isn't erased 30 days later (lib/account-deletion.js) and the owner can sign in again (below).
    const revive = status !== undefined && status !== 'archived' && (current.status === 'archived' || !!current.deletionRequestedAt);
    if (revive) Object.assign(unset, { deletionRequestedAt: '', deletionRequestedBy: '', archivedAt: '' });
    if (trialMonths !== undefined) {
      Object.assign(updateObj, trialFields(addMonths(new Date(), trialMonths)));
    } else if (tier !== undefined || paymentEntry) {
      // A chosen plan or a payment ends the trial, so it can't move the store to Free later.
      if (isOnTrial(current) && billing === undefined) updateObj['billing.trial'] = false;
      unset.trialEndsAt = '';
    }

    const updateDoc = {
      $set: updateObj,
      $unset: unset,
    };
    if (paymentEntry && typeof paymentEntry === 'object') {
      const cleanPayment = {
        _id: new ObjectId().toString(),
        date: String(paymentEntry.date || new Date().toISOString()),
        description: String(paymentEntry.description || 'Manual Payment').slice(0, 200),
        amount: Math.max(0, Number(paymentEntry.amount) || 0),
        status: String(paymentEntry.status || 'Paid').slice(0, 40),
        method: String(paymentEntry.method || 'Invoice').slice(0, 40),
      };
      updateDoc.$push = { ledger: cleanPayment };
      await db.collection('super_payments').insertOne({
        ...cleanPayment,
        tenantId: queryId,
        actor: session.email,
        createdAt: new Date(),
      }).catch(() => {});
    }

    let result = await db.collection('tenants').updateOne(
      { _id: queryId },
      updateDoc
    );

    if (result.matchedCount === 0) {
      try {
        result = await db.collection('tenants').updateOne(
          { _id: new ObjectId(queryId) },
          updateDoc
        );
      } catch (e) {}
    }

    if (result.matchedCount === 0) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // The owner's login, switched off when they deleted their account: on again. Only the store's owner: a staff
    // member who deleted their own login stays deleted. Stores made by the team may have no owner email saved:
    // then the person who deleted the account, if their login belongs to this store.
    const ownerEmail = String(current.ownerEmail || '').toLowerCase();
    const askedBy = String(current.deletionRequestedBy || '').toLowerCase();
    if (revive && (ownerEmail || askedBy)) {
      const sid = [String(current._id), ...(ObjectId.isValid(String(current._id)) ? [new ObjectId(String(current._id))] : [])];
      await db.collection('users').updateOne(
        ownerEmail
          ? { email: ownerEmail, role: 'manager', status: 'deactivated' }
          : { email: askedBy, role: 'manager', status: 'deactivated', $or: [{ tenantId: { $in: sid } }, { tenantIds: { $in: sid } }] },
        { $set: { status: 'active', updatedAt: new Date() }, $unset: { deletionRequestedAt: '', deletionRequestedBy: '', deactivatedAt: '' } }
      );
    }

    await db.collection('super_activity').insertOne({
      _id: new ObjectId().toString(),
      actor: session.email,
      action: status !== undefined ? 'tenant.status' : (tier !== undefined ? 'tenant.tier' : 'tenant.update'),
      tenantId: queryId,
      detail: `Updated store ${queryId}: ${Object.keys(updateObj).join(', ') || 'ledger'}`,
      createdAt: new Date(),
    }).catch(() => {});

    return NextResponse.json({ success: true, ...(trialMonths !== undefined ? { trialEndsAt: updateObj.trialEndsAt } : {}) });
  } catch (error) {
    console.error('Super tenants PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
