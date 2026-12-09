import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/db';
import { hashPassword } from '@/lib/auth';
import { sendNotificationEmail } from '@/lib/notifications';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';

const OTP_SECRET = process.env.JWT_SECRET || 'dinelabs_dev_only_secret_change_in_prod';
const RESET_TTL_MS = 10 * 60 * 1000;
const MAX_RESET_ATTEMPTS = 5;

function hashResetCode(email, code) {
  return crypto
    .createHmac('sha256', OTP_SECRET)
    .update(`reset:${email}:${code}`)
    .digest('hex');
}

function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);
    const rl = rateLimit('reset_pw_ip', clientIp, 15, 15 * 60);
    const rlHeaders = getRateLimitHeaders(rl, 15);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset attempts. Please try again later.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const { action, email, code, newPassword } = await request.json();
    if (!email || typeof email !== 'string') {
      return NextResponse.json({ error: 'Email address is required.' }, { status: 400, headers: rlHeaders });
    }

    const normEmail = email.toLowerCase().trim();
    const emailRl = rateLimit('reset_pw_email', normEmail, 10, 15 * 60);
    if (!emailRl.allowed) {
      return NextResponse.json(
        { error: 'Too many attempts for this account. Please wait a few minutes.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const db = await getDb();
    const user = await db.collection('users').findOne({ email: normEmail });

    if (action === 'send_code' || action === 'request') {
      if (user && user.status !== 'deactivated') {
        const generatedCode = crypto.randomInt(100000, 1000000).toString();
        const codeHash = hashResetCode(normEmail, generatedCode);
        const now = Date.now();

        await db.collection('email_verifications').deleteMany({
          email: normEmail,
          purpose: 'password_reset',
        });

        await db.collection('email_verifications').insertOne({
          _id: new ObjectId().toString(),
          email: normEmail,
          purpose: 'password_reset',
          codeHash,
          attempts: 0,
          maxAttempts: MAX_RESET_ATTEMPTS,
          expiresAt: now + RESET_TTL_MS,
          createdAt: new Date(now),
        });

        if (process.env.NODE_ENV !== 'production') {
          console.log(`[DineLabs Reset Code] Email: ${normEmail} -> Code: ${generatedCode}`);
        }

        await sendNotificationEmail(
          normEmail,
          'DineLabs — Password Reset Verification Code',
          `<div style="font-family:sans-serif;padding:24px;color:#0a0a0a">
            <h2>DineLabs Password Reset</h2>
            <p>Your 6-digit verification code is:</p>
            <div style="font-size:28px;font-weight:700;letter-spacing:4px;padding:12px 18px;background:#f5f5f5;border-radius:8px;display:inline-block">
              ${generatedCode}
            </div>
            <p style="margin-top:16px;color:#6b6b6b;font-size:13px">This code expires in 10 minutes.</p>
          </div>`
        );
      }

      return NextResponse.json(
        { success: true, message: 'If an account exists for that email, a verification code has been sent.' },
        { headers: rlHeaders }
      );
    }

    if (!user) {
      return NextResponse.json({ error: 'Verification code expired or invalid.' }, { status: 400, headers: rlHeaders });
    }

    const record = await db.collection('email_verifications').findOne({
      email: normEmail,
      purpose: 'password_reset',
    });

    if (!record || !record.expiresAt || record.expiresAt < Date.now()) {
      return NextResponse.json(
        { error: 'Verification code expired or not found. Please request a new one.' },
        { status: 400, headers: rlHeaders }
      );
    }

    if ((record.attempts || 0) >= (record.maxAttempts || MAX_RESET_ATTEMPTS)) {
      return NextResponse.json(
        { error: 'Too many incorrect attempts. Please request a new code.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const cleanCode = String(code || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(cleanCode) || !safeEqualHex(hashResetCode(normEmail, cleanCode), record.codeHash)) {
      await db.collection('email_verifications').updateOne(
        { _id: record._id },
        { $set: { attempts: (record.attempts || 0) + 1 } }
      );
      return NextResponse.json(
        { error: 'That code is incorrect. Check the email and try again.' },
        { status: 400, headers: rlHeaders }
      );
    }

    if (action === 'verify_code') {
      await db.collection('email_verifications').updateOne(
        { _id: record._id },
        { $set: { verified: true, verifiedAt: Date.now() } }
      );
      return NextResponse.json({ success: true, verified: true }, { headers: rlHeaders });
    }

    if (action === 'set_password' || action === 'confirm') {
      if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
        return NextResponse.json(
          { error: 'Password must be at least 8 characters long.' },
          { status: 400, headers: rlHeaders }
        );
      }

      const nowDate = new Date();
      const hashedPassword = hashPassword(newPassword);
      await db.collection('users').updateOne(
        { email: normEmail },
        { $set: { password: hashedPassword, passwordUpdatedAt: nowDate, updatedAt: nowDate } }
      );

      await db.collection('email_verifications').deleteMany({
        email: normEmail,
        purpose: 'password_reset',
      });

      return NextResponse.json({ success: true, message: 'Password updated successfully.' }, { headers: rlHeaders });
    }

    return NextResponse.json({ error: 'Invalid action.' }, { status: 400, headers: rlHeaders });
  } catch (error) {
    console.error('Password reset API error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
