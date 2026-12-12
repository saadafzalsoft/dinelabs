import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { getAuthorizedTenantId } from '@/lib/auth';
import { isSafeHttpUrl, isSafeImageUrl } from '@/lib/security';
import { ObjectId } from 'mongodb';
import { cleanSlug, validateSlug } from '@/lib/slug';

function sanitizeOptionalHttpUrl(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  return isSafeHttpUrl(s) ? s : null;
}

function sanitizeOptionalSocial(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (/^(javascript|data|vbscript):/i.test(s)) return null;
  if (/^https?:\/\//i.test(s) && !isSafeHttpUrl(s)) return null;
  return s.slice(0, 300);
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const tenantSlug = url.searchParams.get('tenantSlug');

    const db = await getDb();
    let tenant = null;

    if (tenantSlug) {
      tenant = await db.collection('tenants').findOne({ slug: tenantSlug.toLowerCase() });
    } else {
      const tenantId = await getAuthorizedTenantId(request, getDb);
      if (!tenantId) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      const queryId = tenantId.toString();
      tenant = await db.collection('tenants').findOne({ _id: queryId });
      if (!tenant) {
        try {
          tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
        } catch (e) {}
      }
    }

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }
    delete tenant.managerPasswordPlain;
    if (tenantSlug) {
      delete tenant.billing;
      delete tenant.ledger;
      delete tenant.notifications;
      delete tenant.assignedNotifications;
      delete tenant.ownerEmail;
      delete tenant.ownerPhone;
      delete tenant.email;
      delete tenant.heard;
      delete tenant.notes;
      delete tenant.pin;
      delete tenant.pushTokens;
    }

    // Lookup tenant's tier configuration to provide mode/channel capabilities
    let tier = null;
    if (tenant.tier !== undefined && tenant.tier !== null) {
      tier = await db.collection('tiers').findOne({
        $or: [
          { _id: tenant.tier.toString() },
          { lv: Number(tenant.tier) },
          { name: tenant.tier }
        ]
      });
    }
    if (!tier) {
      tier = await db.collection('tiers').findOne({
        $or: [{ _id: 't0' }, { lv: 0 }, { tag: 'Free' }]
      });
    }

    const tierCaps = tier?.caps || {
      modes: { delivery: 0, pickup: 1, dinein: 0 },
      channels: { email: 1, telegram: 0 }
    };
    const isFreeTier = !tier || tier._id === 't0' || tier.lv === 0 || tier.tag?.toLowerCase() === 'free' || tenant.tier === 't0' || tenant.tier === 0;

    const responseData = {
      ...tenant,
      tierCaps,
      tierInfo: {
        id: tier?._id || 't0',
        name: tier?.name || 'Tier 0',
        tag: tier?.tag || 'Free',
        isFree: isFreeTier
      }
    };

    const response = NextResponse.json(responseData);
    response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    response.headers.set('Pragma', 'no-cache');
    response.headers.set('Expires', '0');
    return response;
  } catch (error) {
    console.error('Tenant settings GET error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const body = await request.json();
    const tenantId = await getAuthorizedTenantId(request, getDb);
    const db = await getDb();

    if (!tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { name, logoUrl, openingHours, waitTimes, baseCurrency, languages, defaultLanguage, enabledModes, address, notifications, deliveryFee } = body;

    const queryId = tenantId.toString();
    let tenant = await db.collection('tenants').findOne({ _id: queryId });
    if (!tenant) {
      try {
        tenant = await db.collection('tenants').findOne({ _id: new ObjectId(queryId) });
      } catch (e) {}
    }
    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // Lookup tier caps
    let tier = null;
    if (tenant.tier !== undefined && tenant.tier !== null) {
      tier = await db.collection('tiers').findOne({
        $or: [
          { _id: tenant.tier.toString() },
          { lv: Number(tenant.tier) },
          { name: tenant.tier }
        ]
      });
    }
    if (!tier) {
      tier = await db.collection('tiers').findOne({
        $or: [{ _id: 't0' }, { lv: 0 }, { tag: 'Free' }]
      });
    }
    const tierCaps = tier?.caps || {
      modes: { delivery: 0, pickup: 1, dinein: 0 },
      channels: { email: 1, telegram: 0 }
    };

    const updateObj = {};
    if (body.slug !== undefined) {
      const candidateSlug = cleanSlug(body.slug);
      if (candidateSlug && candidateSlug !== tenant.slug) {
        const v = validateSlug(candidateSlug);
        if (!v.valid) {
          return NextResponse.json({ error: v.error }, { status: 400 });
        }
        const existing = await db.collection('tenants').findOne({ slug: candidateSlug });
        if (existing && existing._id.toString() !== tenant._id.toString()) {
          return NextResponse.json({ error: `The link 'dinelabs.co/${candidateSlug}' is already taken.` }, { status: 400 });
        }
        updateObj.slug = candidateSlug;
      }
    }
    if (name !== undefined) {
      const cleanName = String(name).trim().slice(0, 120);
      if (cleanName) {
        updateObj.name = cleanName;
        if (body.restaurantName === undefined) updateObj.restaurantName = cleanName;
      }
    }
    if (body.restaurantName !== undefined) {
      const cleanRest = String(body.restaurantName).trim().slice(0, 120);
      if (cleanRest) updateObj.restaurantName = cleanRest;
    }
    if (body.branchName !== undefined) updateObj.branchName = String(body.branchName || '').trim().slice(0, 120);
    if (body.brandName !== undefined) updateObj.brandName = String(body.brandName || '').trim().slice(0, 120);
    if (body.ownerName !== undefined) updateObj.ownerName = String(body.ownerName || '').trim().slice(0, 120);
    if (body.phone !== undefined) updateObj.phone = String(body.phone || '').trim().slice(0, 40);
    if (body.email !== undefined) updateObj.email = String(body.email || '').trim().toLowerCase().slice(0, 160);
    if (logoUrl !== undefined) {
      const sLogo = String(logoUrl || '').trim();
      if (sLogo && !isSafeImageUrl(sLogo)) {
        return NextResponse.json({ error: 'Invalid logoUrl' }, { status: 400 });
      }
      updateObj.logoUrl = sLogo;
    }
    if (body.coverUrl !== undefined) {
      const sCover = String(body.coverUrl || '').trim();
      if (sCover && !isSafeImageUrl(sCover)) {
        return NextResponse.json({ error: 'Invalid coverUrl' }, { status: 400 });
      }
      updateObj.coverUrl = sCover;
    }
    if (body.theme !== undefined && typeof body.theme === 'object' && body.theme !== null) {
      updateObj.theme = body.theme;
    }
    if (body.businessType !== undefined) updateObj.businessType = String(body.businessType || '').trim().slice(0, 60);
    if (body.pin !== undefined) updateObj.pin = String(body.pin || '').trim().slice(0, 20);
    if (body.lat !== undefined && Number.isFinite(Number(body.lat))) updateObj.lat = Number(body.lat);
    if (body.lng !== undefined && Number.isFinite(Number(body.lng))) updateObj.lng = Number(body.lng);
    if (body.tips !== undefined) updateObj.tips = Boolean(body.tips);
    if (body.tipOptions !== undefined && Array.isArray(body.tipOptions)) {
      updateObj.tipOptions = body.tipOptions.map(n => Math.max(0, Math.min(100, Number(n) || 0))).slice(0, 8);
    }
    if (body.allowCustomTip !== undefined) updateObj.allowCustomTip = Boolean(body.allowCustomTip);
    if (body.paymentMethods !== undefined && Array.isArray(body.paymentMethods)) {
      updateObj.paymentMethods = body.paymentMethods.map(String).slice(0, 12);
    }
    if (openingHours !== undefined) updateObj.openingHours = openingHours;
    if (waitTimes !== undefined) updateObj.waitTimes = waitTimes;
    if (body.prepMinutes !== undefined) updateObj.prepMinutes = Math.max(1, Math.min(240, parseInt(body.prepMinutes, 10) || 15));
    if (baseCurrency !== undefined) updateObj.baseCurrency = String(baseCurrency).trim().slice(0, 12);
    if (languages !== undefined && Array.isArray(languages)) updateObj.languages = languages.map(String).slice(0, 20);
    if (defaultLanguage !== undefined) updateObj.defaultLanguage = String(defaultLanguage).trim().slice(0, 12);
    if (address !== undefined) updateObj.address = String(address || '').trim().slice(0, 300);
    if (body.googleMapsLink !== undefined) {
      const gLink = sanitizeOptionalHttpUrl(body.googleMapsLink);
      if (gLink === null) return NextResponse.json({ error: 'Invalid googleMapsLink URL' }, { status: 400 });
      updateObj.googleMapsLink = gLink;
    }
    if (body.pausedUntil !== undefined) updateObj.pausedUntil = body.pausedUntil;
    if (body.pausedTypes !== undefined) updateObj.pausedTypes = ['all', 'delivery', 'pickup', 'dinein'].includes(body.pausedTypes) ? body.pausedTypes : null;
    if (body.pauseReason !== undefined) updateObj.pauseReason = String(body.pauseReason || '').trim().slice(0, 200);
    if (body.specialDates !== undefined) {
      updateObj.specialDates = Array.isArray(body.specialDates) ? body.specialDates.slice(0, 100) : [];
    }
    if (body.menuLabels !== undefined && Array.isArray(body.menuLabels)) {
      updateObj.menuLabels = body.menuLabels.slice(0, 30);
    }
    if (body.customLabels !== undefined && Array.isArray(body.customLabels)) {
      updateObj.customLabels = body.customLabels.slice(0, 30);
    }
    if (body.onboardingDone !== undefined) updateObj.onboardingDone = Boolean(body.onboardingDone);
    if (body.checklistDismissed !== undefined) updateObj.checklistDismissed = Boolean(body.checklistDismissed);
    if (body.minOrderValue !== undefined) updateObj.minOrderValue = Math.max(0, parseFloat(body.minOrderValue) || 0);
    if (deliveryFee !== undefined) updateObj.deliveryFee = Math.max(0, parseFloat(deliveryFee) || 0);
    if (body.deliveryMode !== undefined) updateObj.deliveryMode = String(body.deliveryMode || 'flat').slice(0, 20);
    if (body.deliveryZones !== undefined) {
      updateObj.deliveryZones = Array.isArray(body.deliveryZones)
        ? body.deliveryZones.slice(0, 50).map(z => ({
            id: String(z.id || new ObjectId().toString()),
            name: String(z.name || '').trim().slice(0, 100),
            fee: Math.max(0, Number(z.fee) || 0),
            minOrder: Math.max(0, Number(z.minOrder ?? z.min) || 0),
            // Ring zones (from the app and Manager): how far the ring reaches and the delivery time range.
            ...(Number(z.km) > 0 ? { km: Math.min(100, Number(z.km)) } : {}),
            ...(Array.isArray(z.time) && z.time.length === 2 ? { time: [Math.max(0, Number(z.time[0]) || 0), Math.max(0, Number(z.time[1]) || 0)] } : {}),
          }))
        : [];
    }

    // Persist social media links safely
    for (const key of ['instagram', 'tiktok', 'facebook', 'x', 'youtube']) {
      if (body[key] !== undefined) {
        const cleaned = sanitizeOptionalSocial(body[key]);
        if (cleaned === null) return NextResponse.json({ error: `Invalid ${key} link` }, { status: 400 });
        updateObj[key] = cleaned;
      }
    }
    const waNum = body.whatsapp !== undefined ? body.whatsapp : body.whatsappNumber;
    if (waNum !== undefined) {
      const cleanWa = String(waNum || '').trim().slice(0, 40);
      updateObj.whatsapp = cleanWa;
      updateObj.whatsappNumber = cleanWa;
      if (!updateObj.notifications) {
        updateObj.notifications = { ...(tenant.notifications || {}), whatsappNumber: cleanWa };
      } else {
        updateObj.notifications.whatsappNumber = cleanWa;
      }
    }
    if (body.country !== undefined) updateObj.country = String(body.country || '').trim().slice(0, 64);
    if (body.timezone !== undefined) updateObj.timezone = String(body.timezone || '').trim().slice(0, 80);
    if (body.managerLanguage !== undefined) updateObj.managerLanguage = String(body.managerLanguage || '').trim().slice(0, 12);
    if (body.website !== undefined) {
      const web = sanitizeOptionalHttpUrl(body.website);
      if (web === null) return NextResponse.json({ error: 'Invalid website URL' }, { status: 400 });
      updateObj.website = web;
    }
    if (body.pushToken && typeof body.pushToken === 'string' && body.pushToken.length <= 512) {
      const existing = Array.isArray(tenant.pushTokens) ? tenant.pushTokens : [];
      if (!existing.includes(body.pushToken)) {
        updateObj.pushTokens = [...existing, body.pushToken].slice(-20);
      }
    }
    
    // Validate ordering modes against tier caps
    if (enabledModes !== undefined) {
      if (enabledModes.delivery && !tierCaps.modes?.delivery) {
        return NextResponse.json({
          error: 'Delivery is disabled on the Free tier. Upgrade in Super Admin to unlock delivery.'
        }, { status: 403 });
      }
      if (enabledModes.dineIn && !tierCaps.modes?.dinein) {
        return NextResponse.json({
          error: 'Dine-in is disabled on the Free tier. Upgrade in Super Admin to unlock dine-in.'
        }, { status: 403 });
      }
      if (enabledModes.pickup && !tierCaps.modes?.pickup) {
        return NextResponse.json({
          error: 'Pick-up is disabled on the Free tier. Upgrade in Super Admin to unlock pick-up.'
        }, { status: 403 });
      }

      updateObj.enabledModes = {
        pickup: tierCaps.modes?.pickup ? Boolean(enabledModes.pickup) : false,
        delivery: tierCaps.modes?.delivery ? Boolean(enabledModes.delivery) : false,
        dineIn: tierCaps.modes?.dinein ? Boolean(enabledModes.dineIn) : false
      };
    }

    // Validate notification channels against tier caps
    if (notifications !== undefined) {
      if (notifications.telegramEnabled && !tierCaps.channels?.telegram) {
        return NextResponse.json({
          error: 'Telegram notifications are disabled on the Free tier. Upgrade in Super Admin to unlock.'
        }, { status: 403 });
      }
      if (notifications.emailEnabled && !tierCaps.channels?.email) {
        return NextResponse.json({
          error: 'Email notifications are disabled on the Free tier. Upgrade in Super Admin to unlock.'
        }, { status: 403 });
      }

      updateObj.notifications = {
        ...(tenant.notifications || {}),
        ...notifications,
        emailEnabled: tierCaps.channels?.email ? Boolean(notifications.emailEnabled) : false,
        telegramEnabled: tierCaps.channels?.telegram ? Boolean(notifications.telegramEnabled) : false
      };
    }

    const updateResult = await db.collection('tenants').updateOne(
      { _id: queryId },
      { $set: updateObj }
    );
    if (updateResult.matchedCount === 0) {
      try {
        await db.collection('tenants').updateOne(
          { _id: new ObjectId(queryId) },
          { $set: updateObj }
        );
      } catch (e) {}
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Tenant settings PUT error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
