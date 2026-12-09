import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/db';
import { signToken } from '@/lib/auth';
import { sendNotificationEmail } from '@/lib/notifications';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

function getOtpSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be configured in production');
  }
  return 'dinelabs_dev_only_secret_change_in_prod';
}
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const MAX_OTP_ATTEMPTS = 5;

function hashOtp(email, code) {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${email}:${code}`)
    .digest('hex');
}

function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);
    const MAX_IP_REQUESTS = 25;
    const rl = rateLimit('signup_otp_ip', clientIp, MAX_IP_REQUESTS, 15 * 60);
    const rlHeaders = getRateLimitHeaders(rl, MAX_IP_REQUESTS);

    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many verification attempts. Please try again in ' + Math.ceil(rl.retryAfter / 60) + ' minutes.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const body = await request.json();
    const { action = 'send', email, password, code } = body;

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'Email address is required.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const normEmail = email.toLowerCase().trim();
    if (!/^\S+@\S+\.\S+$/.test(normEmail)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const db = await getDb();

    // Check if an account already exists with this email
    const existingUser = await db.collection('users').findOne({ email: normEmail });
    if (existingUser) {
      return NextResponse.json(
        {
          error: 'An account with this email address already exists. Please sign in instead.',
          existingUser: true,
        },
        { status: 409, headers: rlHeaders }
      );
    }

    if (action === 'send' || action === 'resend') {
      if (action === 'send' && password !== undefined) {
        if (typeof password !== 'string' || password.length < 8) {
          return NextResponse.json(
            { error: 'Password must be at least 8 characters long.' },
            { status: 400, headers: rlHeaders }
          );
        }
      }

      const emailRl = rateLimit('signup_otp_send_email', normEmail, 6, 15 * 60);
      if (!emailRl.allowed) {
        return NextResponse.json(
          { error: 'Too many verification emails requested for this address. Please wait a few minutes.' },
          { status: 429, headers: rlHeaders }
        );
      }

      const existingRecord = await db.collection('email_verifications').findOne({
        email: normEmail,
        purpose: 'signup',
      });

      if (
        action === 'resend' &&
        existingRecord &&
        existingRecord.lastSentAt &&
        Date.now() - existingRecord.lastSentAt < RESEND_COOLDOWN_MS
      ) {
        const waitSecs = Math.ceil((RESEND_COOLDOWN_MS - (Date.now() - existingRecord.lastSentAt)) / 1000);
        return NextResponse.json(
          { error: `Please wait ${waitSecs}s before requesting another code.`, retryAfter: waitSecs },
          { status: 429, headers: rlHeaders }
        );
      }

      const otp = crypto.randomInt(100000, 1000000).toString();
      const codeHash = hashOtp(normEmail, otp);
      const verificationId = new ObjectId().toString();
      const now = Date.now();

      await db.collection('email_verifications').deleteMany({
        email: normEmail,
        purpose: 'signup',
      });

      await db.collection('email_verifications').insertOne({
        _id: verificationId,
        email: normEmail,
        purpose: 'signup',
        codeHash,
        attempts: 0,
        maxAttempts: MAX_OTP_ATTEMPTS,
        verified: false,
        used: false,
        lastSentAt: now,
        expiresAt: now + OTP_TTL_MS,
        createdAt: new Date(now),
      });

      if (process.env.NODE_ENV !== 'production') {
        console.log(`[DineLabs Signup OTP] Email: ${normEmail} -> Code: ${otp}`);
      }

      const mailResult = await sendNotificationEmail(
        normEmail,
        'DineLabs — Verify your email address',
        `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#14110F">
          <h2 style="margin:0 0 12px">Verify your email</h2>
          <p style="margin:0 0 16px;color:#5A5A57;line-height:1.5">Enter this 6-digit verification code to continue creating your DineLabs storefront:</p>
          <div style="font-size:30px;font-weight:700;letter-spacing:6px;padding:14px 20px;background:#F4F4F3;border-radius:10px;display:inline-block">
            ${otp}
          </div>
          <p style="margin:18px 0 0;color:#5A5A57;font-size:13px">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
        </div>`
      );

      if (!mailResult?.sent && !mailResult?.emulated && process.env.NODE_ENV === 'production') {
        return NextResponse.json(
          { error: 'Unable to send verification email right now. Please check your email address and try again.' },
          { status: 502, headers: rlHeaders }
        );
      }

      return NextResponse.json(
        {
          success: true,
          message: 'Verification code sent.',
          expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
          cooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000),
        },
        { headers: rlHeaders }
      );
    }

    if (action === 'verify') {
      const cleanCode = String(code || '').replace(/\D/g, '');
      if (!/^\d{6}$/.test(cleanCode)) {
        return NextResponse.json(
          { error: 'Please enter the 6-digit verification code.' },
          { status: 400, headers: rlHeaders }
        );
      }

      const record = await db.collection('email_verifications').findOne({
        email: normEmail,
        purpose: 'signup',
      });

      if (!record || !record.expiresAt || record.expiresAt < Date.now()) {
        return NextResponse.json(
          { error: 'Verification code expired or not found. Please request a new code.' },
          { status: 400, headers: rlHeaders }
        );
      }

      if ((record.attempts || 0) >= (record.maxAttempts || MAX_OTP_ATTEMPTS)) {
        return NextResponse.json(
          { error: 'Too many incorrect attempts. Please request a new verification code.' },
          { status: 429, headers: rlHeaders }
        );
      }

      const candidateHash = hashOtp(normEmail, cleanCode);
      if (!safeEqualHex(candidateHash, record.codeHash)) {
        const nextAttempts = (record.attempts || 0) + 1;
        await db.collection('email_verifications').updateOne(
          { _id: record._id },
          { $set: { attempts: nextAttempts } }
        );
        const remaining = Math.max(0, (record.maxAttempts || MAX_OTP_ATTEMPTS) - nextAttempts);
        return NextResponse.json(
          {
            error: remaining > 0
              ? `That code is incorrect. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
              : 'Too many incorrect attempts. Please request a new verification code.',
          },
          { status: remaining > 0 ? 400 : 429, headers: rlHeaders }
        );
      }

      await db.collection('email_verifications').updateOne(
        { _id: record._id },
        { $set: { verified: true, verifiedAt: Date.now() } }
      );

      const verificationToken = signToken(
        {
          email: normEmail,
          purpose: 'signup_email_verified',
          verificationId: record._id.toString(),
        },
        '24h'
      );

      return NextResponse.json(
        {
          success: true,
          verified: true,
          verificationToken,
        },
        { headers: rlHeaders }
      );
    }

    return NextResponse.json(
      { error: 'Invalid verification action.' },
      { status: 400, headers: rlHeaders }
    );
  } catch (error) {
    console.error('Signup OTP API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
