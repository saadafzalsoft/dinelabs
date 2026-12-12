import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { createTranslationMap } from '@/lib/translate';

// A name sent per language ({ en, ar }) keeps only plain-text values: a nested object once saved as
// "[object Object]" and took the storefront down.
function cleanNameMap(name) {
  const out = {};
  for (const [k, v] of Object.entries(name)) {
    if (/^[a-z]{2}$/.test(k) && typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 120);
  }
  return Object.keys(out).length ? out : null;
}
import { ObjectId } from 'mongodb';

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const categories = await db.collection('categories')
      .find({ tenantId: tenantId.toString() })
      .sort({ order: 1 })
      .toArray();

    const response = NextResponse.json(categories);
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
    return response;
  } catch (error) {
    console.error('Categories API GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { name, isFeatured, isVisible, hidden, keep, lang = 'en' } = body;

    if (!name || (typeof name === 'string' && !name.trim())) {
      return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
    }

    const db = await getDb();

    const queryId = tenantId.toString();
    let tenant = await db.collection('tenants').findOne({ _id: queryId });
    if (!tenant) {
      try {
        tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
      } catch (e) {}
    }

    if (tenant && (tenant.tier !== undefined && tenant.tier !== null)) {
      const tierObj = await db.collection('tiers').findOne({
        $or: [
          { _id: 't' + tenant.tier },
          { _id: String(tenant.tier) },
          { lv: Number(tenant.tier) }
        ]
      });
      const maxCats = tierObj?.caps?.maxCategories;
      if (maxCats !== undefined && maxCats > 0) {
        const count = await db.collection('categories').countDocuments({ tenantId: tenantId.toString() });
        if (count >= maxCats) {
          return NextResponse.json({ error: `Category limit reached (${maxCats}). Please upgrade your plan to add more categories.` }, { status: 403 });
        }
      }
    }

    const tenantLangs = tenant?.languages || ['en', 'ar'];
    const nameMap = (typeof name === 'object' && name !== null)
      ? cleanNameMap(name)
      : await createTranslationMap(String(name).trim(), tenantLangs, lang);
    if (!nameMap) return NextResponse.json({ error: 'Category name is required' }, { status: 400 });

    // Get highest order
    const categories = await db.collection('categories')
      .find({ tenantId: tenantId.toString() })
      .sort({ order: -1 })
      .limit(1)
      .toArray();
    const nextOrder = categories.length > 0 ? (Number(categories[0].order || 0) + 1) : 0;

    const visible = isVisible !== undefined ? Boolean(isVisible) : !Boolean(hidden);
    const newCategory = {
      _id: new ObjectId().toString(),
      tenantId: tenantId.toString(),
      name: nameMap,
      order: nextOrder,
      isPinned: false,
      isFeatured: Boolean(isFeatured),
      isVisible: visible,
      hidden: !visible,
      keep: Boolean(keep),
      createdAt: new Date(),
    };

    await db.collection('categories').insertOne(newCategory);
    return NextResponse.json({ success: true, category: newCategory });
  } catch (error) {
    console.error('Categories API POST error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { id, name, isPinned, isFeatured, isVisible, hidden, keep, order, reorderedIds, lang = 'en' } = body;

    const db = await getDb();

    // Support drag and drop reordering of multiple categories at once
    if (reorderedIds && Array.isArray(reorderedIds)) {
      const promises = reorderedIds.map((cId, idx) => {
        return db.collection('categories').updateOne(
          { _id: cId.toString(), tenantId: tenantId.toString() },
          { $set: { order: idx } }
        );
      });
      await Promise.all(promises);
      return NextResponse.json({ success: true });
    }

    if (!id) {
      return NextResponse.json({ error: 'Category ID is required' }, { status: 400 });
    }

    const category = await db.collection('categories').findOne({ _id: id.toString(), tenantId: tenantId.toString() });
    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 });
    }

    const queryId = tenantId.toString();
    let tenant = await db.collection('tenants').findOne({ _id: queryId });
    if (!tenant) {
      try {
        tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
      } catch (e) {}
    }
    const tenantLangs = tenant?.languages || ['en', 'ar'];

    const updateObj = {};
    if (name !== undefined) {
      updateObj.name = (typeof name === 'object' && name !== null)
        ? cleanNameMap(name)
        : await createTranslationMap(String(name).trim(), tenantLangs, lang);
      if (!updateObj.name) return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
    }
    if (isPinned !== undefined) {
      // Pinned Category Feature: Staff can star a single category. The starred category is pinned to the top.
      if (isPinned === true) {
        await db.collection('categories').updateMany(
          { tenantId: tenantId.toString() },
          { $set: { isPinned: false } }
        );
      }
      updateObj.isPinned = Boolean(isPinned);
    }
    if (isFeatured !== undefined) {
      updateObj.isFeatured = Boolean(isFeatured);
    }
    if (isVisible !== undefined || hidden !== undefined) {
      const visible = isVisible !== undefined ? Boolean(isVisible) : !Boolean(hidden);
      updateObj.isVisible = visible;
      updateObj.hidden = !visible;
    }
    if (keep !== undefined) {
      updateObj.keep = Boolean(keep);
    }
    if (order !== undefined) {
      updateObj.order = parseInt(order, 10) || 0;
    }

    await db.collection('categories').updateOne(
      { _id: id.toString(), tenantId: tenantId.toString() },
      { $set: updateObj }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Categories API PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const id = body.id || new URL(request.url).searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Category ID is required' }, { status: 400 });
    }

    const db = await getDb();

    await db.collection('categories').deleteOne({ _id: id.toString(), tenantId: tenantId.toString() });

    // Also pull this category ID from all products categories arrays!
    await db.collection('products').updateMany(
      { tenantId: tenantId.toString(), categories: id.toString() },
      { $pull: { categories: id.toString() } }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Categories API DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
