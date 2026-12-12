import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { authorizeStoreAccess, publishBranding } from "@/server/data";

export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const auth = await authorizeStoreAccess(req, slug);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.status === 404 ? "store_not_found" : "Unauthorized" }, { status: auth.status });
  }
  const st = await publishBranding(slug);
  if (!st) return NextResponse.json({ error: "store_not_found" }, { status: 404 });
  try {
    revalidatePath(`/${slug}`);
    revalidatePath(`/${slug}/checkout`);
  } catch {}
  return NextResponse.json(st);
}
