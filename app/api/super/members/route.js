import { NextResponse } from 'next/server';
import { getAuthorizedSuperAdmin, hashPassword } from '@/lib/auth';
import { escapeHtml } from '@/lib/security';
import { getDb } from '@/lib/db';
import { sendNotificationEmail } from '@/lib/notifications';
import { ObjectId } from 'mongodb';
import crypto from 'crypto';

export async function POST(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const body = await request.json();
    const cleanEmail = (body.email || '').toLowerCase().trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
    }

    const db = await getDb();
    const existing = await db.collection('users').findOne({ email: cleanEmail });
    if (existing) {
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    }

    const name = (body.name || '').trim() || cleanEmail.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const providedPw = (body.password || '').trim();
    const tempPassword = providedPw || crypto.randomBytes(9).toString('base64url');
    const hashedPassword = hashPassword(tempPassword);

    const doc = {
      name,
      email: cleanEmail,
      password: hashedPassword,
      role: 'superadmin',
      status: 'invited',
      invitedBy: session.email,
      createdAt: new Date()
    };

    const result = await db.collection('users').insertOne(doc);
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://dinelabs.co';

    let emailSent = false;
    try {
      await sendNotificationEmail(
        cleanEmail,
        'You are invited to DineLabs Super Admin',
        `<div style="font-family:sans-serif;padding:24px;color:#14110F;max-width:520px">
          <h2 style="margin:0 0 12px">Welcome to DineLabs Super</h2>
          <p style="margin:0 0 16px;color:#5A5A57"><strong>${escapeHtml(session.name || session.email)}</strong> invited you to join the DineLabs Super Admin team.</p>
          <div style="background:#F4F4F3;padding:16px;border-radius:10px;margin-bottom:20px">
            <p style="margin:0 0 6px"><strong>Portal:</strong> <a href="${escapeHtml(baseUrl)}/super">${escapeHtml(baseUrl)}/super</a></p>
            <p style="margin:0 0 6px"><strong>Email:</strong> ${escapeHtml(cleanEmail)}</p>
            <p style="margin:0"><strong>Temporary password:</strong> <code>${escapeHtml(tempPassword)}</code></p>
          </div>
          <p style="margin:0;font-size:13px;color:#5A5A57">Sign in at ${escapeHtml(baseUrl)}/super and change your password after logging in.</p>
        </div>`
      );
      emailSent = true;
    } catch (e) {
      console.warn('Invite email failed:', e.message);
    }

    return NextResponse.json({
      success: true,
      emailSent,
      member: {
        id: result.insertedId.toString(),
        n: name,
        e: cleanEmail,
        role: 'Admin',
        status: 'Invited',
        last: 'Never',
        brands: 0,
        you: false
      }
    });
  } catch (error) {
    console.error('Super members POST error:', error);
    return NextResponse.json({ error: 'Failed to invite member' }, { status: 500 });
  }
}

export async function PUT(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id, email, action } = await request.json();
    const db = await getDb();
    const filter = id && ObjectId.isValid(id) ? { _id: new ObjectId(id), role: 'superadmin' } : { email: (email || '').toLowerCase().trim(), role: 'superadmin' };
    const target = await db.collection('users').findOne(filter);
    if (!target) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }
    if (target.email === session.email) {
      return NextResponse.json({ error: 'You cannot modify your own account here.' }, { status: 400 });
    }

    if (action === 'toggle') {
      const nextStatus = target.status === 'deactivated' ? 'active' : 'deactivated';
      await db.collection('users').updateOne({ _id: target._id }, { $set: { status: nextStatus } });
      return NextResponse.json({ success: true, status: nextStatus === 'deactivated' ? 'Deactivated' : 'Active' });
    }

    if (action === 'reset') {
      const tempPassword = crypto.randomBytes(9).toString('base64url');
      const hashedPassword = hashPassword(tempPassword);
      await db.collection('users').updateOne(
        { _id: target._id },
        { $set: { password: hashedPassword, passwordUpdatedAt: new Date() } }
      );
      const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://dinelabs.co';
      let emailSent = false;
      try {
        await sendNotificationEmail(
          target.email,
          'DineLabs Super Admin — Password Reset',
          `<div style="font-family:sans-serif;padding:24px;color:#14110F;max-width:520px">
            <h2 style="margin:0 0 12px">Password Reset</h2>
            <p style="margin:0 0 16px;color:#5A5A57">An admin reset your DineLabs Super password.</p>
            <div style="background:#F4F4F3;padding:16px;border-radius:10px;margin-bottom:20px">
              <p style="margin:0 0 6px"><strong>Email:</strong> ${escapeHtml(target.email)}</p>
              <p style="margin:0"><strong>New temporary password:</strong> <code>${escapeHtml(tempPassword)}</code></p>
            </div>
            <p style="margin:0;font-size:13px;color:#5A5A57">Sign in at <a href="${escapeHtml(baseUrl)}/super">${escapeHtml(baseUrl)}/super</a>.</p>
          </div>`
        );
        emailSent = true;
      } catch (e) {
        console.warn('Password reset email failed:', e.message);
      }
      return NextResponse.json({ success: true, emailSent });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (error) {
    console.error('Super members PUT error:', error);
    return NextResponse.json({ error: 'Failed to update member' }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const session = await getAuthorizedSuperAdmin(request, getDb);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const email = (searchParams.get('email') || '').toLowerCase().trim();
    const db = await getDb();
    const filter = id && ObjectId.isValid(id) ? { _id: new ObjectId(id), role: 'superadmin' } : { email, role: 'superadmin' };
    const target = await db.collection('users').findOne(filter);
    if (!target) {
      return NextResponse.json({ error: 'Member not found' }, { status: 404 });
    }
    if (target.email === session.email) {
      return NextResponse.json({ error: 'You cannot remove your own account.' }, { status: 400 });
    }

    await db.collection('users').deleteOne({ _id: target._id });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Super members DELETE error:', error);
    return NextResponse.json({ error: 'Failed to remove member' }, { status: 500 });
  }
}
