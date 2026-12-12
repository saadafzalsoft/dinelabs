import { NextResponse } from "next/server";
import { authorizeStoreAccess, getBranding, saveDraft } from "@/server/data";
import { validateDoc } from "@/branding/doc";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const auth = await authorizeStoreAccess(req, slug);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.status === 404 ? "store_not_found" : "Unauthorized" }, { status: auth.status });
  }
  const st = await getBranding(slug);
  return st
    ? NextResponse.json(st, { headers: { "Cache-Control": "no-store" } })
    : NextResponse.json({ error: "store_not_found" }, { status: 404 });
}

export async function PUT(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const auth = await authorizeStoreAccess(req, slug);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.status === 404 ? "store_not_found" : "Unauthorized" }, { status: auth.status });
  }
  const body = (await req.json().catch(() => null)) as { draft?: unknown } | null;
  const v = validateDoc(body?.draft);
  if (!v.ok) return NextResponse.json({ error: "invalid", field: "error" in v ? v.error : "unknown" }, { status: 422 });
  const st = await saveDraft(slug, v.doc);
  return st ? NextResponse.json(st) : NextResponse.json({ error: "store_not_found" }, { status: 404 });
}
