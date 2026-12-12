import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getSessionFromRequest, signToken, getAuthorizedTenantId } from '@/lib/auth';
import { ObjectId } from 'mongodb';
import { cleanSlug, validateSlug } from '@/lib/slug';

export async function GET(request) {
  try {
    const session = getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const user = await db.collection('users').findOne({ email: session.email });
    const tenantIds = [];
    if (session.tenantId) tenantIds.push(session.tenantId.toString());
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
        { ownerEmail: session.email },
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

export async function POST(request) {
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
    const user = await db.collection('users').findOne({ email: session.email });
    const ownedFilter = {
      $or: [
        ...(session.tenantId ? [{ _id: session.tenantId.toString() }] : []),
        ...(user?.tenantId ? [{ _id: user.tenantId.toString() }] : []),
        { ownerEmail: session.email },
      ],
    };
    const ownedTenants = await db.collection('tenants').find(ownedFilter).toArray();
    const currentTenant = ownedTenants.find(t => t._id.toString() === (session.tenantId?.toString() || user?.tenantId?.toString())) || ownedTenants[0];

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
      name: name.trim().slice(0, 120),
      restaurantName: name.trim().slice(0, 120),
      brandName: currentTenant?.brandName || currentTenant?.name || '',
      ownerName: currentTenant?.ownerName || user?.name || '',
      ownerPhone: currentTenant?.ownerPhone || user?.phone || '',
      slug,
      address: address?.trim().slice(0, 300) || '',
      country: country || currentTenant?.country || '',
      timezone: timezone || currentTenant?.timezone || '',
      baseCurrency: baseCurrency || currentTenant?.baseCurrency || '$',
      languages: currentTenant?.languages || ['en'],
      defaultLanguage: currentTenant?.defaultLanguage || 'en',
      tier: currentTenant?.tier ?? 't0',
      ownerEmail: session.email,
      status: 'active',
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

    // Resolve copy source ONLY from caller's owned tenants (prevents cross-tenant menu theft)
    const reqCopy = copyFromId || copyFrom;
    if (reqCopy && reqCopy !== 'Blank menu') {
      const reqStr = String(reqCopy).trim();
      const sourceTenant = ownedTenants.find(t =>
        t._id.toString() === reqStr ||
        (t.restaurantName || t.name || '').toLowerCase() === reqStr.toLowerCase() ||
        (t.slug || '').toLowerCase() === reqStr.toLowerCase()
      );
      if (!sourceTenant) {
        return NextResponse.json({ error: 'Unauthorized source branch for menu copy' }, { status: 403 });
      }
      const srcId = sourceTenant._id.toString();
      const [cats, modGroups, prods] = await Promise.all([
        db.collection('categories').find({ tenantId: srcId }).toArray(),
        db.collection('modifierGroups').find({ tenantId: srcId }).toArray(),
        db.collection('products').find({ tenantId: srcId }).toArray(),
      ]);
      const catIdMap = new Map();
      for (const c of cats) {
        const newCid = new ObjectId().toString();
        catIdMap.set(c._id.toString(), newCid);
        await db.collection('categories').insertOne({ ...c, _id: newCid, tenantId: newTenantId, createdAt: new Date() });
      }
      const modIdMap = new Map();
      for (const mg of modGroups) {
        const newMgId = new ObjectId().toString();
        modIdMap.set(mg._id.toString(), newMgId);
        await db.collection('modifierGroups').insertOne({ ...mg, _id: newMgId, tenantId: newTenantId, createdAt: new Date() });
      }
      for (const p of prods) {
        const newPid = new ObjectId().toString();
        const mappedCategories = Array.isArray(p.categories)
          ? p.categories.map(cid => catIdMap.get(String(cid)) || String(cid))
          : [];
        const mappedMods = Array.isArray(p.modifierGroups)
          ? p.modifierGroups.map(mid => modIdMap.get(String(mid)) || String(mid))
          : [];
        const mappedCat = p.categoryId ? (catIdMap.get(String(p.categoryId)) || p.categoryId) : undefined;
        await db.collection('products').insertOne({
          ...p,
          _id: newPid,
          tenantId: newTenantId,
          categories: mappedCategories,
          modifierGroups: mappedMods,
          ...(mappedCat ? { categoryId: mappedCat } : {}),
          createdAt: new Date(),
        });
      }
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

    return res;
  } catch (error) {
    console.error('Branches PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
