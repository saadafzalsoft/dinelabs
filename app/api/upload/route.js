import { NextResponse } from 'next/server';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getClientIp, rateLimit, getRateLimitHeaders } from '@/lib/rate-limit';
import { getSessionFromRequest, verifyToken } from '@/lib/auth';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB max upload

function detectImageSignature(buffer) {
  if (!buffer || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) return 'image/png';
  // GIF: GIF87a or GIF89a
  const gifHdr = buffer.subarray(0, 6).toString('ascii');
  if (gifHdr === 'GIF87a' || gifHdr === 'GIF89a') return 'image/gif';
  // WEBP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export async function POST(request) {
  try {
    const clientIp = getClientIp(request);

    const MAX_UPLOADS = 20;
    const rl = rateLimit('upload_ip', clientIp, MAX_UPLOADS, 10 * 60);
    const rlHeaders = getRateLimitHeaders(rl, MAX_UPLOADS);

    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Upload rate limit exceeded. Please wait a few minutes before uploading more images.' },
        { status: 429, headers: rlHeaders }
      );
    }

    const session = getSessionFromRequest(request);
    const headerToken = request.headers.get('x-signup-token');
    const headerClaims = headerToken ? verifyToken(String(headerToken)) : null;
    const isVerifiedHeader = headerClaims && (headerClaims.purpose === 'signup_email_verified' || headerClaims.purpose === 'signup_google_verified');

    const contentType = request.headers.get('content-type') || '';
    if (!session && !isVerifiedHeader && !contentType.includes('multipart/form-data')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: rlHeaders });
    }

    let formData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Invalid multipart upload request' }, { status: 400, headers: rlHeaders });
    }
    const signupToken = formData.get('verificationToken') || headerToken;
    const signupClaims = signupToken ? verifyToken(String(signupToken)) : null;
    const isVerifiedSignup = signupClaims && (signupClaims.purpose === 'signup_email_verified' || signupClaims.purpose === 'signup_google_verified');

    if (!session && !isVerifiedSignup) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: rlHeaders });
    }

    const file = formData.get('file');
    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400, headers: rlHeaders });
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'File size exceeds 5MB limit. Please compress your image.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const mimeType = (file.type || '').toLowerCase();
    const originalName = file.name || 'upload.png';
    const ext = (originalName.split('.').pop() || '').toLowerCase();

    if (!mimeType || !ALLOWED_MIME_TYPES.has(mimeType) || !ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        { error: 'Invalid file type. Only JPG, PNG, WEBP, and GIF images are allowed.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectImageSignature(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'File contents do not match a valid JPG, PNG, WEBP, or GIF image.' },
        { status: 400, headers: rlHeaders }
      );
    }

    const safeExt = detectedMime === 'image/jpeg' ? 'jpg' : detectedMime.split('/')[1];
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${safeExt}`;

    const r2AccessKeyId = process.env.R2_ACCESS_KEY_ID;
    const r2SecretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
    const r2Endpoint = process.env.R2_ENDPOINT;
    const r2BucketName = process.env.R2_BUCKET_NAME;
    const r2PublicUrl = process.env.R2_PUBLIC_URL;

    if (!r2AccessKeyId || !r2SecretAccessKey || !r2Endpoint || !r2BucketName) {
      console.warn('Cloudflare R2 credentials missing. Falling back to Base64 Data URL.');
      const base64 = buffer.toString('base64');
      const dataUrl = `data:${detectedMime};base64,${base64}`;
      return NextResponse.json({ url: dataUrl });
    }

    const s3 = new S3Client({
      region: 'auto',
      endpoint: r2Endpoint,
      credentials: {
        accessKeyId: r2AccessKeyId,
        secretAccessKey: r2SecretAccessKey,
      },
    });

    await s3.send(
      new PutObjectCommand({
        Bucket: r2BucketName,
        Key: fileName,
        Body: buffer,
        ContentType: detectedMime,
      })
    );

    const publicUrl = r2PublicUrl
      ? `${r2PublicUrl.replace(/\/$/, '')}/${fileName}`
      : `${r2Endpoint.replace(/\/$/, '')}/${r2BucketName}/${fileName}`;

    return NextResponse.json({ url: publicUrl });
  } catch (error) {
    console.error('R2 Upload error:', error);
    return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
  }
}
