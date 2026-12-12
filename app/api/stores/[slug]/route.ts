import { NextResponse } from "next/server";
import { getStore } from "@/server/data";

/** GET /api/stores/:slug — storefront configuration, catalog, and published branding. */
export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const store = await getStore(slug);
  if (!store) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(store, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
  });
}
