import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { ObjectId } from 'mongodb';
import { getDb } from '@/lib/db';
import { getSessionFromRequest } from '@/lib/auth';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { escapeHtml, stripHeaderNewlines } from '@/lib/security';

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);
    const rl = rateLimit('support_ip', clientIp, 10, 15 * 60);
    const rlHeaders = getRateLimitHeaders(rl, 10);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many support requests. Please wait a few minutes.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const session = getSessionFromRequest(request);
    const body = await request.json();
    const { ticketNo, name, reachMethod, phone, email, message } = body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json({ error: 'Message is required' }, { status: 400, headers: rlHeaders });
    }

    const cleanTicketNo = stripHeaderNewlines(ticketNo || `DL-${Date.now().toString().slice(-6)}`);
    const cleanName = stripHeaderNewlines(name || session?.name || 'Restaurant Manager').slice(0, 120);
    const cleanReach = stripHeaderNewlines(reachMethod || 'Email').slice(0, 40);
    const cleanPhone = stripHeaderNewlines(phone || 'N/A').slice(0, 40);
    const cleanEmail = stripHeaderNewlines(email || session?.email || 'N/A').slice(0, 120);
    const cleanMessage = String(message).trim().slice(0, 5000);

    try {
      const db = await getDb();
      await db.collection('support_tickets').insertOne({
        _id: new ObjectId().toString(),
        ticketNo: cleanTicketNo,
        userId: session?.userId || null,
        tenantId: session?.tenantId || null,
        name: cleanName,
        reachMethod: cleanReach,
        phone: cleanPhone,
        email: cleanEmail,
        message: cleanMessage,
        status: 'open',
        createdAt: new Date(),
      });
    } catch (dbErr) {
      console.warn('Could not persist support ticket:', dbErr.message);
    }

    const supportRecipient = 'support@dinelabs.co';
    const subject = `[Support Ticket ${cleanTicketNo}] Request from ${cleanName}`;

    const textContent = [
      'New Support Ticket Request',
      '----------------------------------',
      `Ticket ID: ${cleanTicketNo}`,
      `Name: ${cleanName}`,
      `Preferred Reach Method: ${cleanReach}`,
      `Contact Phone / WhatsApp: ${cleanPhone}`,
      `Contact Email: ${cleanEmail}`,
      '',
      'Message / Request Details:',
      cleanMessage,
      '----------------------------------',
      'Sent via Dinelabs Manager Portal',
    ].join('\n');

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; padding: 20px; color: #111827;">
        <h2 style="color: #dc2626; margin-bottom: 16px;">New Support Ticket (${escapeHtml(cleanTicketNo)})</h2>
        <div style="background-color: #f9fafb; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb; margin-bottom: 20px;">
          <p><strong>Name:</strong> ${escapeHtml(cleanName)}</p>
          <p><strong>Preferred Contact:</strong> ${escapeHtml(cleanReach)}</p>
          <p><strong>Phone / WhatsApp:</strong> ${escapeHtml(cleanPhone)}</p>
          <p><strong>Email:</strong> ${escapeHtml(cleanEmail)}</p>
        </div>
        <h4 style="margin-bottom: 8px;">Message Details:</h4>
        <div style="background-color: #ffffff; padding: 16px; border-radius: 8px; border: 1px solid #d1d5db; white-space: pre-wrap;">${escapeHtml(cleanMessage)}</div>
      </div>
    `;

    const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const resendApiKey = process.env.RESEND_API_KEY;

    let sent = false;

    if (smtpUser && smtpPass) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: parseInt(process.env.SMTP_PORT || '465'),
          secure: process.env.SMTP_SECURE !== 'false',
          auth: { user: smtpUser, pass: smtpPass }
        });
        await transporter.sendMail({
          from: `"Dinelabs Support Portal" <${smtpUser}>`,
          to: supportRecipient,
          subject,
          text: textContent,
          html: htmlContent
        });
        sent = true;
      } catch (smtpErr) {
        console.warn('⚠️ SMTP send failed for support ticket, trying fallback:', smtpErr.message);
      }
    }

    if (!sent && resendApiKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM || process.env.SMTP_USER || 'team@dinelabs.co',
            to: supportRecipient,
            subject,
            text: textContent,
            html: htmlContent
          })
        });
        if (res.ok) sent = true;
      } catch (resendErr) {
        console.warn('⚠️ Resend email failed for support ticket:', resendErr.message);
      }
    }

    return NextResponse.json({ success: true, ticketNo: cleanTicketNo, sent }, { headers: rlHeaders });
  } catch (error) {
    console.error('Error handling support request:', error);
    return NextResponse.json({ error: 'Failed processing support request' }, { status: 500 });
  }
}
