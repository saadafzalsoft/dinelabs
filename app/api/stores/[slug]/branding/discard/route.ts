import { NextResponse } from "next/server";
import { authorizeStoreAccess, discardBranding } from "@/server/data";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const auth = await authorizeStoreAccess(req, slug);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.status === 404 ? "store_not_found" : "Unauthorized" }, { status: auth.status });
  }
  const st = await discardBranding(slug);
  return st ? NextResponse.json(st) : NextResponse.json({ error: "store_not_found" }, { status: 404 });
}
