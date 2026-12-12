import { notFound, redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { verifyToken } from "@/lib/auth";
import { getBranding, getStoreRaw } from "@/server/data";
import { BrandingEditor } from "@/branding/BrandingEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Branding · Dinelabs Manager" };

export default async function BrandingPage({ params, searchParams }) {
  const { slug } = await params;
  const sp = await searchParams;

  const cookieStore = await cookies();
  const token = cookieStore.get("dinelabs_session")?.value;
  const session = token ? verifyToken(token) : null;
  if (!session) {
    redirect("/manager");
  }

  const db = await getDb();
  if (session.email) {
    const user = await db.collection("users").findOne({ email: String(session.email).toLowerCase() });
    if (!user || user.status === "deactivated") {
      redirect("/manager");
    }
    if (user.passwordUpdatedAt && session.iat) {
      const pwSec = Math.floor(new Date(user.passwordUpdatedAt).getTime() / 1000);
      if (session.iat < pwSec) {
        redirect("/manager");
      }
    }
  }

  const cleanSlug = String(slug || "").toLowerCase();
  if (session.role !== "superadmin") {
    const target = await db.collection("tenants").findOne({ slug: cleanSlug });
    if (target) {
      const sameId = session.tenantId && String(target._id) === String(session.tenantId);
      let sameOwner = false;
      if (!sameId && session.tenantId) {
        const mine = await db.collection("tenants").findOne({ _id: String(session.tenantId) });
        sameOwner = Boolean(
          mine?.ownerEmail &&
            target.ownerEmail &&
            String(mine.ownerEmail).toLowerCase() === String(target.ownerEmail).toLowerCase()
        );
      }
      if (!sameId && !sameOwner) {
        redirect("/manager");
      }
    } else if (String(session.tenantSlug || "").toLowerCase() !== cleanSlug) {
      redirect("/manager");
    }
  }

  const [store, state] = await Promise.all([getStoreRaw(cleanSlug), getBranding(cleanSlug)]);
  if (!store || !state) notFound();

  return (
    <main style={{ minHeight: "100dvh", background: "#FAFAFA", padding: "32px max(16px, 4vw) 48px" }}>
      <div style={{ maxWidth: 1180, margin: "0 auto" }}>
        <BrandingEditor
          slug={cleanSlug}
          store={store}
          initial={state}
          lang={sp?.lang === "ar" ? "ar" : "en"}
        />
      </div>
    </main>
  );
}
