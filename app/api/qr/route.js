import { NextResponse } from 'next/server';
import qrcode from 'qrcode-generator';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const text = (searchParams.get('text') || 'https://dinelabs.co').slice(0, 500);
    const download = searchParams.get('download') === '1';

    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();

    const count = qr.getModuleCount();
    const cell = 6;
    const margin = 24;
    const size = count * cell + margin * 2;
    let paths = '';

    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          const x = margin + c * cell;
          const y = margin + r * cell;
          paths += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="#14110F"/>`;
        }
      }
    }

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges">
  <rect width="${size}" height="${size}" fill="#FFFFFF"/>
  ${paths}
</svg>`;

    const headers = {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    };
    if (download) {
      headers['Content-Disposition'] = 'attachment; filename="dinelabs-qr.svg"';
    }
    return new NextResponse(svg, { status: 200, headers });
  } catch (error) {
    console.error('QR generation error:', error);
    return NextResponse.json({ error: 'QR generation failed' }, { status: 500 });
  }
}
