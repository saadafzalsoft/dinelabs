// Server-side data layer backed by MongoDB (via lib/db.js) with demo fallback for blockparty / junipercoffee.
import "server-only";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/db";
import { getAuthorizedTenantId, getSessionFromRequest } from "@/lib/auth";
import { STORES } from "@/data/stores";
import type { Store } from "@/data/types";
import { applyDoc, docFromStore, type BrandingDoc, type BrandingState } from "@/branding/doc";
import { FINAL, type OrderStatus, type PlacedOrder } from "@/store/saved";
import { adaptStoreFromDb, extractBrandingDoc } from "./storeAdapter";

const gb = globalThis as unknown as {
  __dlBranding?: Map<string, BrandingState>;
  __dlOrders?: { orders: Map<string, PlacedOrder> };
};
const brandingBox: Map<string, BrandingState> = gb.__dlBranding ?? (gb.__dlBranding = new Map());
const memOrdersBox: { orders: Map<string, PlacedOrder> } = gb.__dlOrders ?? (gb.__dlOrders = { orders: new Map() });

async function findTenantSiblings(db: Awaited<ReturnType<typeof getDb>>, tenant: Record<string, unknown>) {
  const queries: Record<string, unknown>[] = [{ _id: tenant._id }];
  if (tenant.brandGroupId) {
    queries.push({ brandGroupId: tenant.brandGroupId });
  } else if (tenant.ownerEmail) {
    queries.push({ ownerEmail: tenant.ownerEmail });
  }
  if (queries.length === 1) return [tenant];
  // A deleted (archived) branch doesn't show in the branch list of the others.
  const siblings = (await db.collection("tenants").find({ $or: queries }).toArray()).filter((x) => x.status !== "archived" || String(x._id) === String(tenant._id));
  return siblings.length ? (siblings as Record<string, unknown>[]) : [tenant];
}

function tenantBrandFilter(tenant: Record<string, unknown>) {
  const ors: Record<string, unknown>[] = [{ _id: tenant._id }];
  if (tenant.brandGroupId) ors.push({ brandGroupId: tenant.brandGroupId });
  if (tenant.ownerEmail) ors.push({ ownerEmail: tenant.ownerEmail });
  return ors.length > 1 ? { $or: ors } : { _id: tenant._id };
}

export async function findTenantRecord(slug: string): Promise<Record<string, unknown> | null> {
  if (!slug) return null;
  try {
    const db = await getDb();
    const doc = await db.collection("tenants").findOne({ slug: String(slug).toLowerCase() });
    return (doc as Record<string, unknown> | null) ?? null;
  } catch {
    return null;
  }
}

/** Checks whether the caller has manager (or superadmin) rights to inspect/edit `:slug`'s Branding. */
export async function authorizeStoreAccess(request: Request, slug: string) {
  const session = getSessionFromRequest(request);
  if (!session) {
    return { ok: false as const, status: 401 };
  }
  const cleanSlug = String(slug || "").toLowerCase();
  const db = await getDb();
  const target = await db.collection("tenants").findOne({ slug: cleanSlug });

  if (session.role === "superadmin") {
    return { ok: true as const, session, tenant: target as Record<string, unknown> | null };
  }

  const authTenantId = await getAuthorizedTenantId(request, getDb);
  if (!authTenantId) {
    return { ok: false as const, status: 401 };
  }

  if (!target) {
    // Allow demo stores if logged-in manager matches slug directly
    if (String(session.tenantSlug || "").toLowerCase() === cleanSlug) {
      return { ok: true as const, session, tenant: null };
    }
    return { ok: false as const, status: 404 };
  }

  if (String(target._id) === String(authTenantId)) {
    return { ok: true as const, session, tenant: target as Record<string, unknown> };
  }

  // Also allow switching/editing Branding for sibling branches belonging to the same owner
  let myTenant = await db.collection("tenants").findOne({ _id: String(authTenantId) });
  if (!myTenant) {
    try {
      myTenant = await db.collection("tenants").findOne({ _id: new ObjectId(String(authTenantId)) });
    } catch {}
  }
  const sameOwner = Boolean(
    myTenant &&
      ((myTenant.ownerEmail && target.ownerEmail && String(myTenant.ownerEmail).toLowerCase() === String(target.ownerEmail).toLowerCase()) ||
        (myTenant.brandGroupId && target.brandGroupId && String(myTenant.brandGroupId) === String(target.brandGroupId)))
  );
  if (!sameOwner) {
    return { ok: false as const, status: 403 };
  }
  return { ok: true as const, session, tenant: target as Record<string, unknown> };
}

/** The store's own data, without Manager's Branding applied. */
export async function getStoreRaw(slug: string): Promise<Store | null> {
  const clean = String(slug || "").toLowerCase();
  if (!clean) return null;

  try {
    const db = await getDb();
    const tenant = (await db.collection("tenants").findOne(
      { slug: clean },
      { projection: { managerPasswordPlain: 0, billing: 0, ledger: 0, notifications: 0, assignedNotifications: 0, heard: 0, signupSource: 0, notes: 0, pin: 0, pushTokens: 0 } }
    )) as Record<string, unknown> | null;

    // A store whose owner deleted their account is gone for customers straight away (its data is erased after 30 days).
    if (tenant && tenant.status === "archived") return null;
    if (tenant) {
      const tid = String(tenant._id);
      const [siblings, categories, products, modifierGroups, promotions, tablesCount] = await Promise.all([
        findTenantSiblings(db, tenant),
        db.collection("categories").find({ tenantId: tid }).sort({ order: 1 }).toArray(),
        db.collection("products").find({ tenantId: tid }).sort({ order: 1 }).toArray(),
        db.collection("modifierGroups").find({ tenantId: tid }).toArray(),
        db.collection("promotions").find({ tenantId: tid }).toArray().catch(() => []),
        db.collection("tables").countDocuments({ tenantId: tid }).catch(() => 0),
      ]);

      return adaptStoreFromDb({
        tenant,
        siblingTenants: siblings,
        categories: categories as Record<string, unknown>[],
        products: products as Record<string, unknown>[],
        modifierGroups: modifierGroups as Record<string, unknown>[],
        promotions: promotions as Record<string, unknown>[],
        tablesCount,
      });
    }
  } catch (err) {
    console.error("getStoreRaw DB error:", err);
  }

  return STORES.find((x) => x.slug === clean) ?? null;
}

/** GET /stores/{slug} — the brand, its branches, menu, add-ons, promotions and Branding applied. */
export async function getStore(slug: string, version: "published" | "draft" = "published"): Promise<Store | null> {
  const raw = await getStoreRaw(slug);
  if (!raw) return null;

  const st = await getBranding(slug);
  const applied = st ? applyDoc(raw, version === "draft" ? st.draft : st.published) : raw;
  return process.env.DEMO_ALWAYS_OPEN === "1" ? alwaysOpen(applied) : applied;
}

/** GET /stores/{slug}/branding — what customers see (published) and what Manager is editing (draft). */
export async function getBranding(slug: string): Promise<BrandingState | null> {
  const clean = String(slug || "").toLowerCase();
  try {
    const db = await getDb();
    const tenant = (await db.collection("tenants").findOne({ slug: clean })) as Record<string, unknown> | null;
    if (tenant) {
      const base = await getStoreRaw(clean);
      if (!base) return null;
      const published = tenant.brandingPublished
        ? extractBrandingDoc(tenant, base, "published")
        : docFromStore(base);
      const draft = tenant.brandingDraft
        ? extractBrandingDoc(tenant, base, "draft")
        : published;
      return {
        published,
        draft,
        updatedAt: Number(tenant.brandingUpdatedAt) || 0,
        publishedAt: Number(tenant.brandingPublishedAt) || 0,
      };
    }
  } catch (err) {
    console.error("getBranding DB error:", err);
  }

  const mem = brandingBox.get(clean);
  if (mem) return mem;
  const raw = await getStoreRaw(clean);
  if (!raw) return null;
  const d = docFromStore(raw);
  return { published: d, draft: d, updatedAt: 0, publishedAt: 0 };
}

/** PUT /stores/{slug}/branding — save draft (debounced) across brand sibling branches. */
export async function saveDraft(slug: string, draft: BrandingDoc): Promise<BrandingState | null> {
  const clean = String(slug || "").toLowerCase();
  const cur = await getBranding(clean);
  if (!cur) return null;
  const now = Date.now();
  const next: BrandingState = { ...cur, draft, updatedAt: now };

  try {
    const db = await getDb();
    const tenant = (await db.collection("tenants").findOne({ slug: clean })) as Record<string, unknown> | null;
    if (tenant) {
      await db.collection("tenants").updateMany(tenantBrandFilter(tenant), {
        $set: {
          brandingDraft: draft,
          brandingUpdatedAt: now,
        },
      });
      return next;
    }
  } catch (err) {
    console.error("saveDraft DB error:", err);
  }

  brandingBox.set(clean, next);
  return next;
}

/** POST /stores/{slug}/branding/publish — publish draft across all brand branches. */
export async function publishBranding(slug: string): Promise<BrandingState | null> {
  const clean = String(slug || "").toLowerCase();
  const cur = await getBranding(clean);
  if (!cur) return null;
  const now = Date.now();
  const pub = cur.draft;
  const next: BrandingState = { ...cur, published: pub, publishedAt: now };

  try {
    const db = await getDb();
    const tenant = (await db.collection("tenants").findOne({ slug: clean })) as Record<string, unknown> | null;
    if (tenant) {
      const texts = Object.values(pub.announcement?.text || {}).map((x) => x.trim()).filter(Boolean);
      const annObj = pub.announcement?.on && texts.length ? pub.announcement.text : null;
      await db.collection("tenants").updateMany(tenantBrandFilter(tenant), {
        $set: {
          brandingDraft: pub,
          brandingPublished: pub,
          brandingUpdatedAt: now,
          brandingPublishedAt: now,
          branding: pub.branding,
          brandName: pub.brandName,
          businessType: pub.businessType,
          announcement: annObj,
          featuredCategory: pub.featured || "popular",
        },
      });
      return next;
    }
  } catch (err) {
    console.error("publishBranding DB error:", err);
  }

  brandingBox.set(clean, next);
  return next;
}

/** POST /stores/{slug}/branding/discard — discard draft back to published. */
export async function discardBranding(slug: string): Promise<BrandingState | null> {
  const clean = String(slug || "").toLowerCase();
  const cur = await getBranding(clean);
  if (!cur) return null;
  const now = Date.now();
  const next: BrandingState = { ...cur, draft: cur.published, updatedAt: now };

  try {
    const db = await getDb();
    const tenant = (await db.collection("tenants").findOne({ slug: clean })) as Record<string, unknown> | null;
    if (tenant) {
      await db.collection("tenants").updateMany(tenantBrandFilter(tenant), {
        $set: {
          brandingDraft: cur.published,
          brandingUpdatedAt: now,
        },
      });
      return next;
    }
  } catch (err) {
    console.error("discardBranding DB error:", err);
  }

  brandingBox.set(clean, next);
  return next;
}

/** Demo and testing only (DEMO_ALWAYS_OPEN=1): every branch open all day. */
function alwaysOpen(s: Store): Store {
  const one = (b: Store["branch"]): Store["branch"] => ({
    ...b,
    hours: b.hours.map(() => ({ open: true, from: "00:00", to: "23:59" })),
  });
  return { ...s, branch: one(s.branch), branches: s.branches?.map(one) };
}

export async function listStores(): Promise<Store[]> {
  return Promise.all(STORES.map(async (s) => (await getStore(s.slug)) ?? s));
}

// ---- Order persistence helpers bridged to MongoDB orders collection -----------------------------------------
const LEGACY_TO_STORE_STATUS: Record<string, OrderStatus> = {
  pending: "sent",
  accepted: "preparing",
  ready: "ready",
  shipped: "onway",
  completed: "done",
  declined: "rejected",
  cancelled: "cancelled",
  sent: "sent",
  preparing: "preparing",
  onway: "onway",
  done: "done",
  rejected: "rejected",
};

export function toStoreOrderStatus(raw: unknown): OrderStatus {
  return LEGACY_TO_STORE_STATUS[String(raw || "").toLowerCase()] || "sent";
}

export function adaptDbOrderToPlaced(doc: Record<string, unknown>): PlacedOrder {
  const rawType = String(doc.type || "pickup").toLowerCase();
  const type = rawType === "dine-in" || rawType === "dinein" ? "dinein" : rawType === "delivery" ? "delivery" : "pickup";
  const status = toStoreOrderStatus(doc.status);
  const totals = (doc.totals as PlacedOrder["totals"] | undefined) || {
    subtotal: Number(doc.subtotal) || 0,
    discount: Number(doc.discount) || 0,
    fee: Number(doc.deliveryFee) || 0,
    tip: Number(doc.tip) || 0,
    total: Number(doc.total) || 0,
  };
  const cust = (doc.customer as Record<string, unknown> | undefined) || {};
  const at = Number(doc.at) || (doc.createdAt ? new Date(String(doc.createdAt)).getTime() : Date.now());
  const rawLines = Array.isArray(doc.lines) ? (doc.lines as PlacedOrder["lines"]) : [];
  const rawItems = Array.isArray(doc.items) ? (doc.items as PlacedOrder["items"]) : [];

  return {
    id: String(doc.id || doc._id),
    // The number Manager shows. Older orders also carry a separate one made on the customer's phone.
    number: String(doc.orderNo || doc.number || doc._id),
    store: String(doc.store || doc.tenantSlug || ""),
    type,
    table: doc.table !== undefined ? Number(doc.table) || undefined : (cust.tableNo ? Number(cust.tableNo) || undefined : undefined),
    customer: {
      name: String(cust.name || "Guest"),
      phone: String(cust.phone || ""),
    },
    address: doc.address && typeof doc.address === "object" ? (doc.address as PlacedOrder["address"]) : undefined,
    note: doc.note ? String(doc.note) : doc.notes ? String(doc.notes) : undefined,
    payWith: doc.payWith !== undefined ? (doc.payWith as number | null) : null,
    paymentMethod: doc.paymentMethod === "card_store" ? "card_store" : "cash",
    lines: rawLines,
    extras: (doc.extras as PlacedOrder["extras"]) || { promo: null, tip: 0, oos: "remove" },
    totals,
    at,
    status,
    readyAt: doc.readyAt ? String(doc.readyAt) : undefined,
    reason: doc.reason ? String(doc.reason) : doc.cancellationReason ? String(doc.cancellationReason) : undefined,
    reasonAr: doc.reasonAr ? String(doc.reasonAr) : undefined,
    items: rawItems,
    storeName: doc.storeName ? String(doc.storeName) : undefined,
    areaName: doc.areaName ? String(doc.areaName) : undefined,
    times: (doc.times as PlacedOrder["times"]) || { sent: at },
  };
}

export async function createOrder(o: PlacedOrder): Promise<PlacedOrder> {
  const saved: PlacedOrder = { ...o, status: "sent", times: { sent: Date.now() } as PlacedOrder["times"] };
  memOrdersBox.orders.set(saved.id, saved);
  return saved;
}

/** How many orders one customer may have in progress at a store at once (e.g. a pickup and a dine-in). */
export const MAX_OPEN_ORDERS = 3;

/** The customer's orders still in progress at this store, newest first. */
export async function openOrdersFor(store: string, phone: string, tenantId?: string): Promise<PlacedOrder[]> {
  const norm = phone.replace(/\D/g, "");
  if (!norm) return [];
  const out: PlacedOrder[] = [];
  try {
    const db = await getDb();
    const query: Record<string, unknown> = tenantId ? { tenantId: String(tenantId) } : { store: String(store).toLowerCase() };
    const orders = await db.collection("orders").find(query).sort({ createdAt: -1 }).limit(100).toArray();
    for (const raw of orders) {
      if (FINAL.includes(toStoreOrderStatus(raw.status))) continue;
      const oPhone = String((raw.customer as Record<string, unknown> | undefined)?.phone || "").replace(/\D/g, "");
      if (oPhone && oPhone === norm) out.push(adaptDbOrderToPlaced(raw as Record<string, unknown>));
    }
  } catch {}
  for (const o of memOrdersBox.orders.values()) {
    if (o.store === store && !FINAL.includes(o.status) && o.customer.phone.replace(/\D/g, "") === norm && !out.some((x) => x.id === o.id)) out.push(o);
  }
  return out;
}

export async function openOrderFor(store: string, phone: string, tenantId?: string): Promise<PlacedOrder | null> {
  const norm = phone.replace(/\D/g, "");
  if (!norm) return null;

  try {
    const db = await getDb();
    const query: Record<string, unknown> = tenantId ? { tenantId: String(tenantId) } : { store: String(store).toLowerCase() };
    const orders = await db.collection("orders").find(query).sort({ createdAt: -1 }).limit(50).toArray();
    for (const raw of orders) {
      const st = toStoreOrderStatus(raw.status);
      if (FINAL.includes(st)) continue;
      const oPhone = String((raw.customer as Record<string, unknown> | undefined)?.phone || "").replace(/\D/g, "");
      if (oPhone && oPhone === norm) {
        return adaptDbOrderToPlaced(raw as Record<string, unknown>);
      }
    }
  } catch {}

  for (const o of memOrdersBox.orders.values()) {
    if (o.store === store && !FINAL.includes(o.status) && o.customer.phone.replace(/\D/g, "") === norm) {
      return o;
    }
  }
  return null;
}

export async function getOrder(id: string): Promise<PlacedOrder | null> {
  try {
    const db = await getDb();
    const matchIds: (string | ObjectId)[] = [String(id)];
    try { matchIds.push(new ObjectId(String(id))); } catch {}
    const found = await db.collection("orders").findOne({ $or: [{ _id: { $in: matchIds } }, { id: String(id) }] });
    if (found) return adaptDbOrderToPlaced(found as Record<string, unknown>);
  } catch {}
  return memOrdersBox.orders.get(id) ?? null;
}

export async function moveOrder(id: string, status: OrderStatus, extra: Partial<PlacedOrder> = {}): Promise<PlacedOrder | null> {
  const mem = memOrdersBox.orders.get(id);
  if (mem) {
    const next: PlacedOrder = { ...mem, ...extra, status, times: { ...(mem.times || {}), [status]: Date.now() } as PlacedOrder["times"] };
    memOrdersBox.orders.set(id, next);
    return next;
  }
  return null;
}
