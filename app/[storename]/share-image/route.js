// The picture shown when a store link is shared (WhatsApp, Instagram, Facebook, X): logo, name and menu photos, 1200 x 630.
import { ImageResponse } from 'next/og';
import { getStore } from '@/server/data';
import { assertSafeExternalUrl } from '@/lib/security';
import { effectiveBranding, tokens } from '@/theme/engine';
import { orderTypes, seoLang, sharePhotos, shareVersion, storeAddress, storeLabel } from '@/server/storeSeo';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 8 * 1024 * 1024;
// Drawing takes a moment, so finished pictures are kept; the version changes when the store changes.
const done = globalThis.__dlShareImages || (globalThis.__dlShareImages = new Map());

async function loadSharp() {
  try { return (await import('sharp')).default; } catch { return null; }
}

/** A store's own picture as a small PNG/JPEG data link, or null when it can't be loaded. */
async function picture(url, w, h, fit, sharp) {
  if (!url) return null;
  try {
    let bytes;
    if (url.startsWith('data:image/')) bytes = Buffer.from(url.split(',')[1] || '', 'base64');
    else {
      const safe = await assertSafeExternalUrl(url);
      const res = await fetch(safe, { redirect: 'error', signal: AbortSignal.timeout(6000) });
      if (!res.ok || Number(res.headers.get('content-length') || 0) > MAX_BYTES) return null;
      bytes = Buffer.from(await res.arrayBuffer());
    }
    if (!bytes.length || bytes.length > MAX_BYTES) return null;
    if (sharp) {
      const png = await sharp(bytes, { limitInputPixels: 50e6 }).rotate().resize(w, h, { fit, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      return 'data:image/png;base64,' + png.toString('base64');
    }
    const type = bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : null;
    return type ? `data:${type};base64,${bytes.toString('base64')}` : null;
  } catch { return null; }
}

// The drawing tool can't join Arabic letters or write right to left: those names are left to the logo.
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;

async function draw(store, plain = false) {
  const sharp = await loadSharp();
  const tk = tokens(effectiveBranding(store.branding, store.branch.plan));
  const text = (fn) => [fn(store, seoLang(store)), fn(store, 'en')].find((t) => t && !RTL.test(t)) || '';
  const label = plain ? '' : text(storeLabel), address = plain ? '' : text(storeAddress), types = orderTypes(store, 'en');
  const link = `dinelabs.co/${store.slug}`, title = label || link;
  const [logo, cover] = await Promise.all([picture(store.logo, 280, 280, 'contain', sharp), picture(store.cover, 560, 630, 'cover', sharp)]);
  const photos = cover ? [] : (await Promise.all(sharePhotos(store).map((u) => picture(u, 280, 315, 'cover', sharp)))).filter(Boolean);
  const grid = photos.length >= 4 ? photos : photos.slice(0, 1);
  const side = cover || grid.length;
  const size = title.length > 40 ? 46 : title.length > 24 ? 58 : 74;
  const line = `Order online${types ? ' for ' + types : ''}`, mark = label ? 140 : 220;

  const image = new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: tk.bg, color: tk.ink }}>
        <div style={{ width: side ? 640 : 1200, height: 630, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start', padding: '56px 60px' }}>
          {logo ? <img src={logo} width={mark} height={mark} alt="" style={{ borderRadius: 28, objectFit: 'contain', marginBottom: 34 }} /> : null}
          <div style={{ display: 'flex', fontSize: size, fontWeight: 700, lineHeight: 1.12, letterSpacing: '-0.03em', overflowWrap: 'anywhere' }}>{title}</div>
          <div style={{ display: 'flex', marginTop: 24, fontSize: 32, lineHeight: 1.3 }}>{line}</div>
          {address ? <div style={{ display: 'flex', marginTop: 12, fontSize: 25, lineHeight: 1.35, color: tk.muted }}>{address.slice(0, 90)}</div> : null}
        </div>
        {cover ? <img src={cover} width={560} height={630} alt="" style={{ objectFit: 'cover' }} /> : null}
        {!cover && grid.length === 1 ? <img src={grid[0]} width={560} height={630} alt="" style={{ objectFit: 'cover' }} /> : null}
        {grid.length >= 4 ? (
          <div style={{ width: 560, height: 630, display: 'flex', flexWrap: 'wrap' }}>
            {grid.map((src, i) => <img key={i} src={src} width={280} height={315} alt="" style={{ objectFit: 'cover' }} />)}
          </div>
        ) : null}
      </div>
    ),
    { width: 1200, height: 630 }
  );
  const png = Buffer.from(await image.arrayBuffer());
  // WhatsApp skips large pictures, so send a light JPEG.
  return sharp ? { body: await sharp(png).jpeg({ quality: 82, mozjpeg: true }).toBuffer(), type: 'image/jpeg' } : { body: png, type: 'image/png' };
}

export async function GET(_request, { params }) {
  const { storename } = await params;
  const store = await getStore(storename);
  if (!store) return new Response('Not found', { status: 404 });
  const key = store.slug + ':' + shareVersion(store);
  try {
    let job = done.get(key);
    if (!job) {
      job = draw(store).catch(() => draw(store, true)); // a letter no font has: try again without the name
      done.set(key, job);
      if (done.size > 100) done.delete(done.keys().next().value);
    }
    const { body, type } = await job;
    return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400, s-maxage=86400' } });
  } catch (error) {
    done.delete(key);
    console.error('Share image error:', error);
    return new Response(null, { status: 302, headers: { Location: '/assets/brand/og-en.png' } });
  }
}
