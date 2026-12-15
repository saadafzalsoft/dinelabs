import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionFromRequest, getMasqueradeFromRequest, signToken, getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { cleanSlug, validateSlug } from '@/lib/slug';
import { signupSourceOf } from '@/lib/signup-source';
import { isOnTrial } from '@/lib/trials';

/**
 * Whose branches this request is about: the signed-in owner, or with "Log in as store" from Super the
 * owner of the opened store. The admin's own account owns no stores.
 */
async function branchOwner(request, session, db) {
  const users = db.collection('users');
  if (session.role !== 'superadmin') {
    return { email: session.email, tenantId: session.tenantId, user: await users.findOne({ email: session.email }) };
  }
  const tenantId = getMasqueradeFromRequest(request, session)?.tenantId;
  const tenant = tenantId ? await db.collection('tenants').findOne({ _id: String(tenantId) }) : null;
  if (!tenant) return null;
  const user = (tenant.ownerEmail ? await users.findOne({ role: 'manager', email: String(tenant.ownerEmail).toLowerCase() }) : null)
    || await users.findOne({ role: 'manager', $or: [{ tenantId: String(tenantId) }, { tenantIds: String(tenantId) }] });
  const email = user?.email || tenant.ownerEmail;
  return email ? { email, tenantId: String(tenantId), user } : null;
}

export async function GET(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const owner = await branchOwner(request, session, db);
    if (!owner) return NextResponse.json([]);
    const { user } = owner;
    const tenantIds = [];
    if (owner.tenantId) tenantIds.push(owner.tenantId.toString());
    if (user?.tenantId && !tenantIds.includes(user.tenantId.toString())) {
      tenantIds.push(user.tenantId.toString());
    }
    if (Array.isArray(user?.tenantIds)) {
      user.tenantIds.forEach(id => {
        if (id && !tenantIds.includes(id.toString())) tenantIds.push(id.toString());
      });
    }

    const tenants = await db.collection('tenants').find({
      status: { $ne: 'archived' },
      $or: [
        { _id: { $in: tenantIds } },
        { ownerEmail: owner.email },
      ],
    }).toArray();

    const activeTid = await getAuthorizedTenantId(request, getDb);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const branches = await Promise.all(
      tenants.map(async (t) => {
        const tid = t._id.toString();
        const todayOrders = await db.collection('orders').find({
          tenantId: tid,
          createdAt: { $gte: startOfToday },
          status: { $nin: ['declined', 'rejected', 'cancelled'] },
        }).toArray();
        const sales = todayOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);

        return {
          id: tid,
          slug: t.slug,
          name: t.restaurantName || t.name || t.slug,
          where: t.address || t.country || '',
          country: t.country || '',
          status: t.status === 'active' ? 'Open' : 'Paused',
          open: t.status === 'active',
          orders: todayOrders.length,
          sales: Math.round(sales * 100) / 100,
          isCurrent: tid === (activeTid?.toString() || session.tenantId?.toString() || user?.tenantId?.toString()),
        };
      })
    );

    return NextResponse.json(branches);
  } catch (error) {
    console.error('Branches GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// Branch names being created right now, per owner. A second click while the first is still copying
// the menu must not make a second branch.
const creating = globalThis.__dlBranchCreating || (globalThis.__dlBranchCreating = new Set());

export async function POST(request) {
  let lockKey = '';
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { name, address, country, baseCurrency, timezone, copyFromId, copyFrom } = body;
    if (!name?.trim()) {
      return NextResponse.json({ error: 'Branch name is required' }, { status: 400 });
    }

    const db = await getDb();
    const owner = await branchOwner(request, session, db);
    if (!owner) {
      return NextResponse.json({ error: 'Open a store that has an owner first' }, { status: 400 });
    }
    const { user } = owner;
    const ownedFilter = {
      $or: [
        ...(owner.tenantId ? [{ _id: owner.tenantId.toString() }] : []),
        ...(user?.tenantId ? [{ _id: user.tenantId.toString() }] : []),
        { ownerEmail: owner.email },
      ],
    };
    const ownedTenants = await db.collection('tenants').find(ownedFilter).toArray();
    const currentTenant = ownedTenants.find(t => t._id.toString() === (owner.tenantId?.toString() || user?.tenantId?.toString())) || ownedTenants[0];

    const cleanName = name.trim().slice(0, 120);
    lockKey = `${owner.email}|${cleanName.toLowerCase()}`;
    if (creating.has(lockKey)) {
      return NextResponse.json({ error: 'This branch is already being created. Wait a moment.' }, { status: 409 });
    }
    creating.add(lockKey);

    // One branch per name for each owner: repeated clicks or a retry must not make copies.
    const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const sameName = await db.collection('tenants').findOne({
      ownerEmail: owner.email,
      status: { $ne: 'archived' },
      $or: [{ restaurantName: { $regex: `^${escaped}$`, $options: 'i' } }, { name: { $regex: `^${escaped}$`, $options: 'i' } }],
    });
    if (sameName) {
      return NextResponse.json({ error: `You already have a branch called "${cleanName}".`, id: sameName._id.toString(), slug: sameName.slug }, { status: 409 });
    }

    // Check the menu source before creating anything, so a refused copy leaves no half-made branch.
    const reqCopy = copyFromId || copyFrom;
    let sourceTenant = null;
    if (reqCopy && reqCopy !== 'Blank menu') {
      const reqStr = String(reqCopy).trim();
      sourceTenant = ownedTenants.find(t =>
        t._id.toString() === reqStr ||
        (t.restaurantName || t.name || '').toLowerCase() === reqStr.toLowerCase() ||
        (t.slug || '').toLowerCase() === reqStr.toLowerCase()
      );
      if (!sourceTenant) {
        return NextResponse.json({ error: 'Unauthorized source branch for menu copy' }, { status: 403 });
      }
    }

    let slugBase = cleanSlug(name) || `branch-${Date.now()}`;
    const vSlug = validateSlug(slugBase);
    if (!vSlug.valid) {
      slugBase = `${slugBase}-branch`;
    }
    let slug = slugBase;
    const existing = await db.collection('tenants').findOne({ slug });
    if (existing) {
      slug = `${slugBase}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const newTenantId = new ObjectId().toString();
    const newTenant = {
      _id: newTenantId,
      name: cleanName,
      restaurantName: cleanName,
      brandName: currentTenant?.brandName || currentTenant?.name || '',
      ownerName: currentTenant?.ownerName || user?.name || '',
      ownerPhone: currentTenant?.ownerPhone || user?.phone || '',
      slug,
      address: address?.trim().slice(0, 300) || '',
      country: country || currentTenant?.country || '',
      timezone: timezone || currentTenant?.timezone || '',
      // Another country means another currency: leave it empty so the storefront uses that country's own
      // currency, instead of copying this store's (a German branch of a Lebanese store showed USD).
      baseCurrency: baseCurrency || (country && country !== currentTenant?.country ? '' : (currentTenant?.baseCurrency || '')),
      languages: currentTenant?.languages || ['en'],
      defaultLanguage: currentTenant?.defaultLanguage || 'en',
      tier: currentTenant?.tier ?? 't0',
      // A branch added during a Premium trial shares that trial and its end date.
      ...(isOnTrial(currentTenant) ? { billing: currentTenant.billing, trialEndsAt: currentTenant.trialEndsAt } : {}),
      ownerEmail: owner.email,
      status: 'active',
      signupSource: session.role === 'superadmin' ? 'team' : signupSourceOf(request),
      enabledModes: currentTenant?.enabledModes || { delivery: false, pickup: true, dineIn: false },
      createdAt: new Date(),
    };

    await db.collection('tenants').insertOne(newTenant);

    // Update owner user record to track multiple branch tenantIds
    if (user) {
      const existingIds = Array.isArray(user.tenantIds) ? user.tenantIds.map(String) : [];
      if (user.tenantId && !existingIds.includes(user.tenantId.toString())) existingIds.push(user.tenantId.toString());
      if (!existingIds.includes(newTenantId)) existingIds.push(newTenantId);
      await db.collection('users').updateOne({ _id: user._id }, { $set: { tenantIds: existingIds } });
    }

    if (sourceTenant) {
      const srcId = sourceTenant._id.toString();
      const [cats, modGroups, prods] = await Promise.all([
        db.collection('categories').find({ tenantId: srcId }).toArray(),
        db.collection('modifierGroups').find({ tenantId: srcId }).toArray(),
        db.collection('products').find({ tenantId: srcId }).toArray(),
      ]);
      const catIdMap = new Map();
      const newCats = cats.map(c => {
        const newCid = new ObjectId().toString();
        catIdMap.set(c._id.toString(), newCid);
        return { ...c, _id: newCid, tenantId: newTenantId, createdAt: new Date() };
      });
      if (newCats.length) await db.collection('categories').insertMany(newCats);
      const modIdMap = new Map();
      const newGroups = modGroups.map(mg => {
        const newMgId = new ObjectId().toString();
        modIdMap.set(mg._id.toString(), newMgId);
        return { ...mg, _id: newMgId, tenantId: newTenantId, createdAt: new Date() };
      });
      if (newGroups.length) await db.collection('modifierGroups').insertMany(newGroups);
      const newProds = prods.map(p => {
        const newPid = new ObjectId().toString();
        const mappedCategories = Array.isArray(p.categories)
          ? p.categories.map(cid => catIdMap.get(String(cid)) || String(cid))
          : [];
        const mappedMods = Array.isArray(p.modifierGroups)
          ? p.modifierGroups.map(mid => modIdMap.get(String(mid)) || String(mid))
          : [];
        const mappedCat = p.categoryId ? (catIdMap.get(String(p.categoryId)) || p.categoryId) : undefined;
        return {
          ...p,
          _id: newPid,
          tenantId: newTenantId,
          categories: mappedCategories,
          modifierGroups: mappedMods,
          ...(mappedCat ? { categoryId: mappedCat } : {}),
          createdAt: new Date(),
        };
      });
      if (newProds.length) await db.collection('products').insertMany(newProds);
    }

    return NextResponse.json({
      id: newTenantId,
      slug,
      name: newTenant.restaurantName,
      where: newTenant.address || newTenant.country || '',
      status: 'Open',
      open: true,
      orders: 0,
      sales: 0,
      isCurrent: false,
    });
  } catch (error) {
    console.error('Branches POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  } finally {
    if (lockKey) creating.delete(lockKey);
  }
}

export async function PUT(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { branchId, tenantId } = await request.json();
    const targetId = String(branchId || tenantId || '').trim();
    if (!targetId) {
      return NextResponse.json({ error: 'Branch ID is required' }, { status: 400 });
    }

    const db = await getDb();
    const user = await db.collection('users').findOne({ email: session.email });
    const allowedIds = new Set(
      [session.tenantId, user?.tenantId, ...(Array.isArray(user?.tenantIds) ? user.tenantIds : [])]
        .filter(Boolean)
        .map(String)
    );

    const target = await db.collection('tenants').findOne({ _id: targetId });
    if (!target || target.status === 'archived') {
      return NextResponse.json({ error: 'Branch not found' }, { status: 404 });
    }

    const ownsBranch =
      session.role === 'superadmin' ||
      allowedIds.has(target._id.toString()) ||
      (target.ownerEmail && target.ownerEmail.toLowerCase() === String(session.email || '').toLowerCase());

    if (!ownsBranch) {
      return NextResponse.json({ error: 'Unauthorized branch switch' }, { status: 403 });
    }

    if (user && session.role !== 'superadmin') {
      const ids = Array.from(new Set([...allowedIds, targetId]));
      await db.collection('users').updateOne(
        { _id: user._id },
        { $set: { tenantId: targetId, tenantIds: ids } }
      );
    }

    // "Log in as store": keep the admin's own sign-in and point the store session at the new branch.
    const storeToken = session.role === 'superadmin' ? signToken({
      tenantId: target._id.toString(),
      tenantSlug: target.slug,
      masquerader: session.userId,
    }, '1d') : null;

    const token = session.role !== 'superadmin' ? signToken({
      userId: session.userId,
      email: session.email,
      name: session.name,
      role: session.role || 'manager',
      tenantId: target._id.toString(),
      tenantSlug: target.slug,
    }) : null;

    const res = NextResponse.json({
      success: true,
      branch: {
        id: target._id.toString(),
        slug: target.slug,
        name: target.restaurantName || target.name || target.slug,
      },
      ...(token ? { token } : {}), // the mobile app swaps its Bearer session to the new branch
    });

    if (token) {
      res.cookies.set('dinelabs_session', token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 60 * 60 * 24 * 7,
      });
    }

    if (storeToken) {
      res.cookies.set('dinelabs_masquerade', storeToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 24 * 60 * 60,
      });
    }

    return res;
  } catch (error) {
    console.error('Branches PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
