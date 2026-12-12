import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { createTranslationMap } from '@/lib/translate';
import { ObjectId } from 'mongodb';

async function translateOptions(options, tenantLangs, lang) {
  const translatedOptions = [];
  for (const opt of options) {
    const rawName = typeof opt === 'string' ? opt : opt?.name;
    let optNameMap;
    if (typeof rawName === 'object' && rawName !== null && (rawName[lang] || rawName.en || rawName.ar)) {
      optNameMap = rawName;
    } else {
      optNameMap = await createTranslationMap(String(rawName || '').trim(), tenantLangs, lang);
    }
    const avail = opt?.isAvailable !== undefined ? Boolean(opt.isAvailable) : (opt?.available !== undefined ? Boolean(opt.available) : true);
    translatedOptions.push({
      id: String(opt?.id || opt?._id || new ObjectId().toString()),
      name: optNameMap,
      price: Math.max(0, parseFloat(opt?.price) || 0),
      isAvailable: avail,
      available: avail,
      ...(opt?.isDefault ? { isDefault: true } : {}),
    });
  }
  return translatedOptions;
}

export async function GET(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const db = await getDb();
    const modifierGroups = await db.collection('modifierGroups')
      .find({ tenantId: tenantId.toString() })
      .toArray();

    const response = NextResponse.json(modifierGroups);
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
    return response;
  } catch (error) {
    console.error('ModifierGroups API GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const tenantId = await getAuthorizedTenantId(request, getDb);
    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { name, type = 'multiple', options, required, minSelections, maxSelections, description, lang = 'en' } = await request.json();

    if (!name || !options || !Array.isArray(options)) {
      return NextResponse.json({ error: 'Name and options are required' }, { status: 400 });
    }

    const db = await getDb();
    const queryId = tenantId.toString();
    let tenant = await db.collection('tenants').findOne({ _id: queryId });
    if (!tenant) {
      try {
        tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
      } catch (e) {}
    }
    const tenantLangs = tenant?.languages || ['en', 'ar'];

    const nameMap = (typeof name === 'object' && name !== null)
      ? name
      : await createTranslationMap(String(name).trim(), tenantLangs, lang);
    const translatedOptions = await translateOptions(options, tenantLangs, lang);

    const newGroup = {
      _id: new ObjectId().toString(),
      tenantId: tenantId.toString(),
      name: nameMap,
      type: type || 'multiple',
      required: Boolean(required),
      minSelections: Math.max(0, parseInt(minSelections, 10) || 0),
      maxSelections: Math.max(0, parseInt(maxSelections, 10) || 0),
      description: String(description || '').trim().slice(0, 200),
      options: translatedOptions,
      createdAt: new Date()
    };

    await db.collection('modifierGroups').insertOne(newGroup);
    return NextResponse.json({ success: true, modifierGroup: newGroup });
  } catch (error) {
    console.error('ModifierGroups API POST error:', error);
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
    const { id, name, type, options, required, minSelections, maxSelections, description, lang = 'en' } = body;

    if (!id) {
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }

    const db = await getDb();
    const group = await db.collection('modifierGroups').findOne({
      _id: id.toString(),
      tenantId: tenantId.toString()
    });

    if (!group) {
      return NextResponse.json({ error: 'Modifier group not found' }, { status: 404 });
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
        ? name
        : await createTranslationMap(String(name).trim(), tenantLangs, lang);
    }
    if (type !== undefined) updateObj.type = type;
    if (required !== undefined) updateObj.required = Boolean(required);
    if (minSelections !== undefined) updateObj.minSelections = Math.max(0, parseInt(minSelections, 10) || 0);
    if (maxSelections !== undefined) updateObj.maxSelections = Math.max(0, parseInt(maxSelections, 10) || 0);
    if (description !== undefined) updateObj.description = String(description || '').trim().slice(0, 200);
    if (options !== undefined && Array.isArray(options)) {
      updateObj.options = await translateOptions(options, tenantLangs, lang);
    }

    await db.collection('modifierGroups').updateOne(
      { _id: id.toString(), tenantId: tenantId.toString() },
      { $set: updateObj }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('ModifierGroups API PUT error:', error);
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
      return NextResponse.json({ error: 'ID is required' }, { status: 400 });
    }

    const db = await getDb();

    // 1. Delete the modifier group
    await db.collection('modifierGroups').deleteOne({
      _id: id.toString(),
      tenantId: tenantId.toString()
    });

    // 2. Remove reference from products
    await db.collection('products').updateMany(
      { tenantId: tenantId.toString() },
      { $pull: { modifierGroups: id.toString() } }
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('ModifierGroups API DELETE error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
