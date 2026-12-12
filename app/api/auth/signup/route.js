import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { hashPassword, signToken, verifyToken } from '@/lib/auth';
import { sendMetaCapiEvent } from '@/lib/meta-capi';
import { ObjectId } from 'mongodb';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { cleanSlug, validateSlug, generateSlugSuggestions } from '@/lib/slug';
import { COUNTRIES, CURRENCIES } from '@/lib/countries-data';
import { getCountryTimezone } from '@/lib/timezone';

function resolveCountryAndCurrency(rawCountry, rawCountryCode, rawCurrency) {
  const input = (rawCountry || '').toString().trim();
  const codeInput = (rawCountryCode || '').toString().trim().toUpperCase();
  const upper = input.toUpperCase();
  const lower = input.toLowerCase();

  let matched = codeInput ? COUNTRIES.find(([code]) => code === codeInput) : null;
  if (!matched) {
    matched = COUNTRIES.find(
      ([code, name]) => code === upper || name.toLowerCase() === lower
    );
  }
  if (!matched && lower) {
    matched = COUNTRIES.find(([, name]) => name.toLowerCase().includes(lower));
  }

  const countryCode = matched ? matched[0] : (codeInput.length === 2 ? codeInput : (upper.length === 2 ? upper : 'US'));
  const countryName = matched ? matched[1] : (input || 'United States');
  const defaultCurrency = matched ? matched[2] : 'USD';

  const currCand = (rawCurrency || '').toString().trim().toUpperCase();
  const baseCurrency = CURRENCIES[currCand] ? currCand : defaultCurrency;

  return { countryCode, countryName, baseCurrency };
}

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);

    // SECURITY: Limit account creations per IP (Stops mass bot account creation)
    const MAX_SIGNUPS_PER_HOUR = 20;
    const rl = rateLimit('signup_ip', clientIp, MAX_SIGNUPS_PER_HOUR, 3600);
    const rlHeaders = getRateLimitHeaders(rl, MAX_SIGNUPS_PER_HOUR);

    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many account creation requests from this IP. Please try again in ' + Math.ceil(rl.retryAfter / 60) + ' minutes.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const body = await request.json();
    const {
      name,
      email,
      password,
      store,
      slug,
      country,
      countryCode: rawCountryCode,
      currency,
      region,
      timezone,
      channels,
      eventId,
      phone,
      heard,
      businessType,
      kind,
      signupMenu,
      verificationToken,
      website_hp,
      googleId,
      googlePicture,
      appleId,
      authProvider,
      tier,
      plan,
    } = body;

    // SECURITY: Honeypot check. Hidden field in registration forms. Legitimate users leave it blank; automated bots fill it.
    if (website_hp) {
      console.warn('[Security Alert] Bot trapped in signup honeypot from IP: ' + clientIp);
      return NextResponse.json(
        { error: 'Registration request could not be processed.' },
        { status: 400, headers: rlHeaders }
      );
    }

    // Say exactly what's missing, so the app can send the person back to the right step.
    const missing = [[name, 'your name'], [email, 'your email'], [password, 'a password'], [store, 'your restaurant name'], [slug, 'your storefront link']]
      .filter(([v]) => !String(v || '').trim()).map(([, label]) => label);
    if (missing.length) {
      return NextResponse.json(
        { error: `Please add ${missing.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, missing },
        { status: 400, headers: rlHeaders }
      );
    }

    if (String(name).trim().length < 2) {
      return NextResponse.json(
        { error: 'Please enter your full name.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const normEmail = String(email).toLowerCase().trim();
    if (!/^\S+@\S+\.\S+$/.test(normEmail)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400, headers: rlHeaders }
      );
    }

    if (typeof password !== 'string' || password.length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters long.' },
        { status: 400, headers: rlHeaders }
      );
    }

    if (phone !== undefined && String(phone).trim() !== '') {
      const digits = String(phone).replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 18) {
        return NextResponse.json(
          { error: 'Please enter a valid phone number.' },
          { status: 400, headers: rlHeaders }
        );
      }
    }

    const normalizedSlug = cleanSlug(slug);
    const slugValidation = validateSlug(normalizedSlug);
    if (!slugValidation.valid) {
      return NextResponse.json(
        { error: slugValidation.error, reason: slugValidation.reason },
        { status: 400, headers: rlHeaders }
      );
    }

    // SECURITY: Verify email ownership proof (OTP verification token or Google verification token)
    const verifiedClaims = verifyToken(verificationToken);
    if (!verifiedClaims || verifiedClaims.email !== normEmail) {
      return NextResponse.json(
        { error: 'Please verify your email address with the 6-digit code before creating your account.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const db = await getDb();

    let verificationRecordId = null;
    if (verifiedClaims.purpose === 'signup_email_verified') {
      const verRec = await db.collection('email_verifications').findOne({
        _id: verifiedClaims.verificationId,
        email: normEmail,
        purpose: 'signup',
      });
      if (!verRec || !verRec.verified || verRec.used || (verRec.expiresAt && verRec.expiresAt < Date.now() - 30 * 60 * 1000)) {
        return NextResponse.json(
          { error: 'Your email verification has expired. Please verify your email again.' },
          { status: 400, headers: rlHeaders }
        );
      }
      verificationRecordId = verRec._id;
    } else if (verifiedClaims.purpose === 'signup_google_verified') {
      if (authProvider !== 'google' || !googleId || googleId !== verifiedClaims.googleId) {
        return NextResponse.json(
          { error: 'Google account verification mismatch. Please try again.' },
          { status: 400, headers: rlHeaders }
        );
      }
      const alreadyUsed = await db.collection('email_verifications').findOne({
        email: normEmail,
        purpose: 'signup_google_used',
        googleId: String(googleId),
      });
      if (alreadyUsed) {
        return NextResponse.json(
          { error: 'This Google verification token has already been used.' },
          { status: 400, headers: rlHeaders }
        );
      }
    } else if (verifiedClaims.purpose === 'signup_apple_verified') {
      if (authProvider !== 'apple' || !appleId || appleId !== verifiedClaims.appleId) {
        return NextResponse.json(
          { error: 'Apple account verification mismatch. Please try again.' },
          { status: 400, headers: rlHeaders }
        );
      }
      const appleUsed = await db.collection('email_verifications').findOne({
        email: normEmail,
        purpose: 'signup_apple_used',
        appleId: String(appleId),
      });
      if (appleUsed) {
        return NextResponse.json(
          { error: 'This Apple verification has already been used.' },
          { status: 400, headers: rlHeaders }
        );
      }
    } else {
      return NextResponse.json(
        { error: 'Email verification is required before creating an account.' },
        { status: 400, headers: rlHeaders }
      );
    }

    // Check if user already exists
    const existingUser = await db.collection('users').findOne({ email: normEmail });
    if (existingUser) {
      return NextResponse.json(
        { error: 'An account with this email address already exists. Please sign in.' },
        { status: 409, headers: rlHeaders }
      );
    }

    // Check if store slug already exists
    const existingTenant = await db.collection('tenants').findOne({ slug: normalizedSlug });
    if (existingTenant) {
      const suggestions = await generateSlugSuggestions(normalizedSlug, async (cand) => {
        const match = await db.collection('tenants').findOne({ slug: cand });
        return !!match;
      }, 3);
      return NextResponse.json(
        {
          error: `The storefront link 'dinelabs.co/${normalizedSlug}' is already taken. Please choose another.`,
          suggestions
        },
        { status: 409, headers: rlHeaders }
      );
    }

    // Self-service signup starts on Free tier (t0) with a 30-day trial; paid tiers require billing/Super Admin
    const targetTierId = 't0';
    let chosenTier = await db.collection('tiers').findOne({ _id: targetTierId });

    if (!chosenTier) {
      chosenTier = {
        _id: 't0',
        name: 'Tier 0',
        tag: 'Free',
        price: 0,
        priceAnnual: 0,
        lv: 0,
        caps: {
          maxProducts: 10,
          maxTables: 3,
          maxTranslations: 1,
          langs: ['en', 'ar', 'ka', 'ru'],
          modes: { delivery: 0, pickup: 1, dinein: 0 },
          channels: { email: 1, telegram: 0 }
        },
        createdAt: new Date()
      };
      await db.collection('tiers').insertOne(chosenTier);
    }

    const { countryCode, countryName, baseCurrency } = resolveCountryAndCurrency(country, rawCountryCode, currency);
    const resolvedTimezone = (timezone && typeof timezone === 'string' && timezone.trim())
      ? timezone.trim()
      : getCountryTimezone(countryName);

    const tenantId = new ObjectId().toString();
    const daysOfWeek = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

    const allowedModes = chosenTier.caps?.modes || { delivery: 0, pickup: 1, dinein: 0 };
    const cleanPhone = phone ? String(phone).trim() : '';

    const newTenant = {
      _id: tenantId,
      slug: normalizedSlug,
      name: store.trim(),
      restaurantName: store.trim(),
      logoUrl: '',
      tier: chosenTier._id,
      tierTag: planCandidate.includes('prem') ? 'Premium' : (chosenTier.tag || 'Free'),
      status: 'active',
      ownerName: name.trim(),
      ownerEmail: normEmail,
      whatsappNumber: cleanPhone,
      phone: cleanPhone,
      heard: heard ? String(heard).trim() : '',
      businessType: (businessType || kind || 'Restaurant').toString().trim(),
      enabledModes: {
        pickup: allowedModes.pickup ? !!(channels?.pickup ?? true) : false,
        delivery: allowedModes.delivery ? !!(channels?.delivery ?? false) : false,
        dineIn: allowedModes.dinein ? !!(channels?.dinein ?? false) : false
      },
      openingHours: daysOfWeek.map(day => ({
        day,
        open: '10:00',
        close: '23:00',
        isOpen: true
      })),
      waitTimes: { delivery: 30, pickup: 15 },
      baseCurrency,
      country: countryName,
      countryCode,
      region: (region && typeof region === 'string' && region.trim()) ? region.trim() : countryName,
      timezone: resolvedTimezone,
      languages: ['en'],
      defaultLanguage: 'en',
      ...(signupMenu && (signupMenu.link || (Array.isArray(signupMenu.files) && signupMenu.files.length > 0)) ? { signupMenu } : {}),
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      createdAt: new Date()
    };

    await db.collection('tenants').insertOne(newTenant);

    // Create Manager User with rollback if user creation fails
    const userId = new ObjectId().toString();
    const newUser = {
      _id: userId,
      email: normEmail,
      name: name.trim(),
      phone: cleanPhone,
      password: hashPassword(password),
      role: 'manager',
      tenantId,
      emailVerified: true,
      ...(authProvider ? { authProvider } : {}),
      ...(googleId ? { googleId } : {}),
      ...(appleId && verifiedClaims.purpose === 'signup_apple_verified' ? { appleId: String(appleId) } : {}),
      ...(googlePicture ? { picture: googlePicture } : {}),
      createdAt: new Date()
    };

    try {
      await db.collection('users').insertOne(newUser);
    } catch (userInsertErr) {
      await db.collection('tenants').deleteOne({ _id: tenantId }).catch(() => {});
      throw userInsertErr;
    }

    if (verificationRecordId) {
      await db.collection('email_verifications').updateOne(
        { _id: verificationRecordId },
        { $set: { used: true, usedAt: Date.now() } }
      ).catch(() => {});
    } else if (verifiedClaims.purpose === 'signup_google_verified') {
      await db.collection('email_verifications').insertOne({
        _id: new ObjectId().toString(),
        email: normEmail,
        purpose: 'signup_google_used',
        googleId: String(googleId),
        used: true,
        usedAt: Date.now(),
        createdAt: new Date(),
      }).catch(() => {});
    } else if (verifiedClaims.purpose === 'signup_apple_verified') {
      await db.collection('email_verifications').insertOne({
        _id: new ObjectId().toString(),
        email: normEmail,
        purpose: 'signup_apple_used',
        appleId: String(appleId),
        used: true,
        usedAt: Date.now(),
        createdAt: new Date(),
      }).catch(() => {});
    }

    // Sign session token
    const token = signToken({
      userId,
      email: newUser.email,
      name: newUser.name,
      role: 'manager',
      tenantId,
      tenantSlug: normalizedSlug,
    });

    // Extract IP, User Agent, and cookies for Meta Conversions API
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || '';
    const userAgent = request.headers.get('user-agent') || '';
    const fbp = request.cookies.get('_fbp')?.value;
    const fbc = request.cookies.get('_fbc')?.value;

    if (eventId) {
      sendMetaCapiEvent({
        eventName: 'CompleteRegistration',
        eventId,
        email: newUser.email,
        phone: cleanPhone,
        ip,
        userAgent,
        fbp,
        fbc,
      }).catch(err => console.error('Meta CAPI trigger error:', err));
    }

    const response = NextResponse.json({
      success: true,
      restaurantId: tenantId,
      tenantId,
      tenantSlug: normalizedSlug,
      role: 'manager',
      email: newUser.email,
      country: countryName,
      countryCode,
      baseCurrency,
      timezone: resolvedTimezone,
      token, // the mobile app keeps this as its Bearer session (web uses the cookie below)
    });

    // Set HTTP-only session cookie
    response.cookies.set({
      name: 'dinelabs_session',
      value: token,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 days
    });

    return response;
  } catch (error) {
    if (error && error.code === 11000) {
      return NextResponse.json(
        { error: 'An account with this email or storefront link already exists. Please sign in or choose another link.' },
        { status: 409 }
      );
    }
    console.error('Signup API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const planParam = (searchParams.get('plan') || searchParams.get('tier') || '').trim().toLowerCase();

    const db = await getDb();
    let tiers = await db.collection('tiers').find({}).toArray();

    if (!tiers || tiers.length === 0) {
      const TIERS_SEED = [
        { _id: 't0', name: 'Tier 0', tag: 'Free', price: 0, priceAnnual: 0, lv: 0,
          caps: { maxProducts: 10, maxTables: 3, maxTranslations: 1, langs: ['en', 'ar', 'ka', 'ru'],
                  modes: { delivery: 0, pickup: 1, dinein: 0 }, channels: { email: 1, telegram: 0 } } },
        { _id: 't1', name: 'Tier 1', tag: 'Starter', price: 29, priceAnnual: 290, lv: 1,
          caps: { maxProducts: 30, maxTables: 6, maxTranslations: 1, langs: ['en', 'ar', 'ka', 'ru'],
                  modes: { delivery: 0, pickup: 1, dinein: 0 }, channels: { email: 1, telegram: 0 } } },
        { _id: 't2', name: 'Tier 2', tag: 'Pro', price: 79, priceAnnual: 790, lv: 2,
          caps: { maxProducts: 150, maxTables: 20, maxTranslations: 3, langs: ['en', 'ar', 'ka', 'ru', 'es', 'fr', 'de', 'it'],
                  modes: { delivery: 1, pickup: 1, dinein: 1 }, channels: { email: 1, telegram: 0 } } },
        { _id: 't3', name: 'Tier 3', tag: 'Enterprise', price: 199, priceAnnual: 1990, lv: 3,
          caps: { maxProducts: 0, maxTables: 0, maxTranslations: 8, langs: ['en', 'ar', 'ka', 'ru', 'es', 'fr', 'de', 'it'],
                  modes: { delivery: 1, pickup: 1, dinein: 1 }, channels: { email: 1, telegram: 1 } } },
      ];
      await db.collection('tiers').insertMany(TIERS_SEED);
      tiers = TIERS_SEED;
    }

    let selectedTier = null;

    if (planParam) {
      // 1. Direct match by _id, tag or name
      selectedTier = tiers.find(t =>
        t._id?.toLowerCase() === planParam ||
        t.tag?.toLowerCase() === planParam ||
        t.name?.toLowerCase() === planParam
      );

      // 2. Synonyms mapping
      if (!selectedTier) {
        if (planParam.includes('prem') || planParam.includes('pro')) {
          selectedTier = tiers.find(t => t._id === 't2' || t.tag?.toLowerCase() === 'pro') || tiers.find(t => t.lv === 2);
        } else if (planParam.includes('enter') || planParam.includes('biz') || planParam.includes('business')) {
          selectedTier = tiers.find(t => t._id === 't3' || t.tag?.toLowerCase() === 'enterprise') || tiers.find(t => t.lv === 3);
        } else if (planParam.includes('start') || planParam.includes('basic')) {
          selectedTier = tiers.find(t => t._id === 't1' || t.tag?.toLowerCase() === 'starter') || tiers.find(t => t.lv === 1);
        } else if (planParam.includes('free')) {
          selectedTier = tiers.find(t => t._id === 't0' || t.tag?.toLowerCase() === 'free') || tiers.find(t => t.lv === 0);
        }
      }
    }

    if (!selectedTier) {
      selectedTier = tiers.find(t => t._id === 't0' || t.lv === 0 || t.tag?.toLowerCase() === 'free') || tiers[0];
    }

    // Preserve "Premium" label in tag if user requested premium
    let displayTag = selectedTier.tag || 'Free';
    if (planParam.includes('prem') && selectedTier._id === 't2') {
      displayTag = 'Premium';
    }

    return NextResponse.json({
      tier: {
        ...selectedTier,
        tag: displayTag
      },
      plan: planParam
    });
  } catch (error) {
    console.error('Signup GET tier error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

