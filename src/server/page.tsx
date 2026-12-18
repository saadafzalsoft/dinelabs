import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { verifyToken } from "@/lib/auth";
import { getCountryTimezone } from "@/lib/timezone";
import { getStore, findTenantRecord } from "@/server/data";
import { storeNow } from "@/data/logic";
import { effectiveBranding, tokens } from "@/theme/engine";
import type { Lang } from "@/data/types";
import type { View } from "@/store/StorePage";
import { StoreApp } from "@/client/StoreApp";
import { storeJsonLd, storeSeo } from "@/server/storeSeo";

type P = {
  params: Promise<{ storename: string; id?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const pad = (n: number) => String(n).padStart(2, "0");
const wall = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

async function canPreviewDraft(slug: string): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("dinelabs_session")?.value;
    if (!token) return false;
    const session = verifyToken(token) as { role?: string; email?: string; tenantId?: string; tenantSlug?: string; iat?: number } | null;
    if (!session) return false;
    const db = await getDb();
    if (session.email) {
      const user = await db.collection("users").findOne({ email: String(session.email).toLowerCase() });
      if (!user || user.status === "deactivated") return false;
      if (user.passwordUpdatedAt && session.iat) {
        const pwSec = Math.floor(new Date(String(user.passwordUpdatedAt)).getTime() / 1000);
        if (session.iat < pwSec) return false;
      }
    }
    if (session.role === "superadmin") return true;
    const clean = String(slug || "").toLowerCase();
    if (String(session.tenantSlug || "").toLowerCase() === clean) return true;
    if (session.tenantId) {
      const target = await db.collection("tenants").findOne({ slug: clean });
      if (!target) return false;
      if (String(target._id) === String(session.tenantId)) return true;
      const mine = await db.collection("tenants").findOne({ _id: String(session.tenantId) });
      if (mine && mine.ownerEmail && target.ownerEmail && String(mine.ownerEmail).toLowerCase() === String(target.ownerEmail).toLowerCase()) {
        return true;
      }
    }
  } catch {}
  return false;
}

export async function storeMetadata({ params, searchParams }: P): Promise<Metadata> {
  const { storename, id } = await params;
  const store = await getStore(storename);
  if (!store) return { title: "Store not found | Dinelabs", robots: { index: false } };
  const seo = storeSeo(store);
  const image = { url: seo.image, width: 1200, height: 630, alt: seo.label };
  // Only a filled menu belongs in search results: not empty stores, order pages or Manager's preview.
  const hidden = !seo.hasMenu || Boolean(id) || "preview" in (await searchParams);
  return {
    title: seo.title,
    description: seo.description,
    openGraph: { type: "website", siteName: seo.label, title: seo.title, description: seo.description, url: seo.url, locale: seo.lang === "ar" ? "ar_AR" : "en_US", images: [image] },
    twitter: { card: "summary_large_image", title: seo.title, description: seo.description, images: [image] },
    icons: store.logo ? { icon: store.logo, shortcut: store.logo, apple: store.logo } : undefined,
    alternates: { canonical: seo.url },
    robots: hidden ? { index: false } : undefined,
  };
}

/** Checkout shows the customer's basket, so it stays out of search results. */
export async function checkoutMetadata(props: P): Promise<Metadata> {
  return { ...(await storeMetadata(props)), robots: { index: false } };
}

/** One server entry for menu, checkout and order status: loads the store, its fonts and cover, then hands over to StoreApp. */
export async function StoreRoute({ params, searchParams }: P, view: View) {
  const { storename, id } = await params;
  const sp = await searchParams;
  const wantsDraft = sp.preview === "draft" || "draft" in sp;
  const preview = wantsDraft ? await canPreviewDraft(storename) : false;
  const embed = preview && (sp.embed === "1" || "embed" in sp);

  const [store, tenantDoc] = await Promise.all([
    getStore(storename, preview ? "draft" : "published"),
    findTenantRecord(storename),
  ]);
  if (!store) notFound();

  if (view === "menu" && !preview && tenantDoc?._id) {
    try {
      const db = await getDb();
      db.collection("page_views")
        .insertOne({ tenantId: String(tenantDoc._id), createdAt: new Date() })
        .catch(() => {});
    } catch {}
  }

  const tk = tokens(effectiveBranding(store.branding, store.branch.plan));
  // "?table=3", and links printed from table names in any language: "Table 3", "T3", "Tabelle 1", "Mesa 4", "طاولة 2".
  // The table is the number at the end of the name (Manager puts the table's name in its QR link).
  const tm = typeof sp.table === "string" && sp.table.trim().length <= 40 ? sp.table.trim().match(/^[^\d]*?[\s#_-]*(\d{1,3})$/u) : null;
  const table = tm && +tm[1] > 0 ? +tm[1] : undefined;
  const lang0: Lang = sp.lang === "ar" || (!sp.lang && store.branch.languages[0] === "ar") ? "ar" : "en";
  const tz = (tenantDoc?.timezone && typeof tenantDoc.timezone === "string" && tenantDoc.timezone.includes("/"))
    ? tenantDoc.timezone
    : getCountryTimezone(store.branch.country);

  return (
    <>
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?family=${tk.fontQuery}&display=swap`} precedence="default" />
      {store.cover && store.branding.cover ? <link rel="preload" as="image" href={store.cover} fetchPriority="high" /> : null}
      {view === "menu" && !preview && store.products.length ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(storeJsonLd(store)).replace(/</g, "\\u003c") }} />
      ) : null}
      <StoreApp
        store={store}
        view={view}
        orderId={id}
        table={table}
        now0={wall(storeNow(tz))}
        lang0={lang0}
        preview={preview}
        embed={embed}
      />
    </>
  );
}
