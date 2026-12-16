import type {
  AddonGroup,
  Area,
  Branch,
  BusinessType,
  Category,
  Currency,
  Hours,
  Label,
  OrderType,
  Product,
  Promotion,
  Status,
  Store,
  T,
  Zone,
} from "@/data/types";
import type { Branding } from "@/theme/engine";
import { docFromStore, normalise, type BrandingDoc } from "@/branding/doc";
import { AREAS, kmBetween } from "@/data/stores";
import { COUNTRIES, COUNTRY_TO_CURRENCY } from "@/lib/countries-data";

const DAYS_SUN_FIRST = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAYS_MON_FIRST = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const CURRENCY_META: Record<string, { decimals: 0 | 2; ar: string }> = {
  USD: { decimals: 2, ar: "$" },
  LBP: { decimals: 0, ar: "ل.ل." },
  EUR: { decimals: 2, ar: "€" },
  GBP: { decimals: 2, ar: "£" },
  AED: { decimals: 2, ar: "د.إ" },
  SAR: { decimals: 2, ar: "ر.س" },
  QAR: { decimals: 2, ar: "ر.ق" },
  KWD: { decimals: 2, ar: "د.ك" },
  BHD: { decimals: 2, ar: "د.ب" },
  OMR: { decimals: 2, ar: "ر.ع" },
  JOD: { decimals: 2, ar: "د.أ" },
  EGP: { decimals: 2, ar: "ج.م" },
  GEL: { decimals: 2, ar: "₾" },
};

const VALID_BIZ: BusinessType[] = ["restaurant", "coffee", "bakery", "cloud", "bar", "dessert", "grocery"];
const BIZ_MAP: Record<string, BusinessType> = {
  restaurant: "restaurant",
  "coffee shop": "coffee",
  coffee: "coffee",
  cafe: "coffee",
  bakery: "bakery",
  "cloud kitchen": "cloud",
  cloud: "cloud",
  bar: "bar",
  "dessert shop": "dessert",
  dessert: "dessert",
  "grocery market": "grocery",
  grocery: "grocery",
  market: "grocery",
};

const VALID_LABELS = new Set<Label>(["Spicy", "Vegetarian", "Vegan", "Meat", "New", "Chef's pick"]);
const LABEL_MAP: Record<string, Label> = {
  spicy: "Spicy",
  vegetarian: "Vegetarian",
  veg: "Vegetarian",
  vegan: "Vegan",
  meat: "Meat",
  new: "New",
  "chef's pick": "Chef's pick",
  chef: "Chef's pick",
  chefs_pick: "Chef's pick",
  signature: "Chef's pick",
};

export function normalizeBusinessType(raw: unknown): BusinessType {
  const k = String(raw || "").trim().toLowerCase();
  if (BIZ_MAP[k]) return BIZ_MAP[k];
  if (VALID_BIZ.includes(k as BusinessType)) return k as BusinessType;
  return "restaurant";
}

export function toT(val: unknown, fallback = ""): T {
  if (!val) return { en: fallback, ar: fallback };
  if (typeof val === "string") return { en: val, ar: val };
  if (typeof val === "object") {
    // Only plain-text values count: bad saved data (a nested object) must not print "[object Object]".
    const rec = val as Record<string, unknown>;
    const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
    const en = s(rec.en) || s(rec.fr) || Object.values(rec).map(s).find(Boolean) || fallback || "";
    const ar = s(rec.ar) || en || fallback || "";
    return { en, ar };
  }
  return { en: String(val), ar: String(val) };
}

/** The store's currency: what Manager saved, else the country's own currency, else USD. */
function toCurrency(codeRaw: unknown, country?: unknown): Currency {
  let code = String(codeRaw || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    const c = String(country || "").trim().toLowerCase();
    const row = (COUNTRIES as string[][]).find((r) => r[1].toLowerCase() === c || r[0].toLowerCase() === c);
    code = (row && (COUNTRY_TO_CURRENCY as Record<string, string>)[row[0]]) || "USD";
  }
  const meta = CURRENCY_META[code];
  if (meta) return { code, decimals: meta.decimals, ar: meta.ar };
  let decimals: 0 | 2 = 2;
  try { decimals = new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits === 0 ? 0 : 2; } catch { /* unknown code */ }
  return { code, decimals, ar: code };
}

function toHours(openingHours: unknown): Hours[] {
  const list = Array.isArray(openingHours) ? openingHours : [];
  return DAYS_MON_FIRST.map((day) => {
    const found = list.find((h: Record<string, unknown>) => String(h?.day || "") === day) as Record<string, unknown> | undefined;
    if (!found) {
      return { open: list.length === 0, from: "09:00", to: "23:00" };
    }
    const is24 = Boolean(found.is24Hours || found.mode === "24h");
    return {
      open: Boolean(found.isOpen),
      from: is24 ? "00:00" : String(found.open || "09:00"),
      to: is24 ? "23:59" : String(found.close || "23:00"),
    };
  });
}

function toStatus(t: Record<string, unknown>): Status {
  if (t.status && t.status !== "active") {
    return { kind: "paused", types: "all" };
  }
  if (t.pausedUntil) {
    const dt = new Date(String(t.pausedUntil));
    if (!Number.isNaN(dt.getTime()) && dt.getTime() > Date.now()) {
      const hh = String(dt.getHours()).padStart(2, "0");
      const mm = String(dt.getMinutes()).padStart(2, "0");
      return {
        kind: "paused",
        types: (["all", "delivery", "pickup", "dinein"].includes(String(t.pausedTypes || ""))
          ? String(t.pausedTypes)
          : "all") as "all" | "delivery" | "pickup" | "dinein",
        until: `${hh}:${mm}`,
      };
    }
  }
  return { kind: "open" };
}

/** Lebanon is the one country with a curated area list; the country may be stored by name or ISO code. */
const isLebanon = (country: unknown) => ["lebanon", "lb", "lbn", "لبنان"].includes(String(country || "Lebanon").trim().toLowerCase());

function buildDeliveryZonesAndAreas(t: Record<string, unknown>, lat: number, lng: number, pinned = true): { zones: Zone[]; areas: Area[]; freeArea?: boolean } {
  // The curated area list covers Beirut, Metn, Baabda and Keserwan. A Lebanese store pinned far from all of them
  // (Zahlé, Tripoli, Saida…) measures distance from its pin instead, like stores in any other country.
  const curated = isLebanon(t.country) && (!pinned || Math.min(...AREAS.map(([, , , alat, alng]) => kmBetween({ lat, lng }, { lat: alat, lng: alng }))) <= 25);
  const rawZones = Array.isArray(t.deliveryZones) ? (t.deliveryZones as Record<string, unknown>[]) : [];
  const baseFee = Number(t.deliveryFee) || 0;
  const baseMin = Number(t.minOrderValue) || 0;
  const baseTime = Number((t.waitTimes as Record<string, unknown> | undefined)?.delivery) || 35;

  if (rawZones.length === 0 || String(t.deliveryMode || "") === "general") {
    const zones: Zone[] = [{ id: "z1", km: 50, fee: baseFee, min: baseMin, time: [baseTime, baseTime + 15] }];
    const areas: Area[] =
      curated
        ? AREAS.map(([id, en, ar, alat, alng]) => ({
            id,
            name: { en, ar },
            lat: alat,
            lng: alng,
            city: "beirut",
            km: kmBetween({ lat, lng }, { lat: alat, lng: alng }),
          }))
        : [
            // No curated area list for this country yet: one area covering the store's delivery zone.
            // The customer types their own area at checkout (freeArea), nothing is picked from a fake list.
            {
              id: "local",
              name: toT(t.city || t.country || "Delivery area", "منطقة التوصيل"),
              km: 0,
              lat,
              lng,
              city: "local",
            },
          ];
    return { zones, areas, freeArea: !curated };
  }

  const zones: Zone[] = rawZones.map((z, idx) => {
    const zt = Array.isArray(z.time) ? [Number(z.time[0]) || baseTime, Number(z.time[1]) || baseTime + 10] as [number, number]
      : (() => { // "20–30 min" (Manager's zone editor) or a single number of minutes
          const n = String(z.time ?? "").match(/\d+/g)?.map(Number) || [];
          return (n.length >= 2 ? [n[0], n[1]] : n.length === 1 ? [n[0], n[0] + 10] : [baseTime, baseTime + 10]) as [number, number];
        })();
    return {
      id: String(z.id || z._id || `z${idx + 1}`),
      km: Number(z.km) || (idx + 1) * 5,
      fee: Number(z.fee ?? baseFee) || 0,
      min: Number(z.min ?? z.minOrder ?? baseMin) || 0,
      time: zt,
    };
  });

  const lebanon = curated;
  const ringZones = rawZones.every((z) => Number(z.km) > 0);
  // Ring zones measure distance from the store pin. In Lebanon every neighbourhood is in the list, so its distance
  // picks the ring. Elsewhere there's no list yet: the customer types their area and the nearest ring applies.
  if (ringZones && !(Array.isArray(t.deliveryAreas) && t.deliveryAreas.length > 0)) {
    zones.sort((a, b) => a.km - b.km);
    if (lebanon) {
      return {
        zones,
        areas: AREAS.map(([id, en, ar, alat, alng]) => ({ id, name: { en, ar }, lat: alat, lng: alng, city: "beirut", km: kmBetween({ lat, lng }, { lat: alat, lng: alng }) })),
      };
    }
    const local: Area[] = [{ id: "local", name: toT(t.city || t.country || "Delivery area", "منطقة التوصيل"), km: 0, lat, lng, city: "local" }];
    // No map pin yet: distances can't be measured, so the outer ring's terms apply to every order (never undercharged)
    // until the store sets its pin in Manager.
    if (!pinned) { const outer = zones[zones.length - 1]; return { zones: [{ ...outer, km: 50 }], areas: local, freeArea: true }; }
    return { zones, areas: local, freeArea: true };
  }

  const areas: Area[] = Array.isArray(t.deliveryAreas) && t.deliveryAreas.length > 0
    ? (t.deliveryAreas as Record<string, unknown>[]).map((a, idx) => ({
        id: String(a.id || `area-${idx}`),
        name: toT(a.name, `Area ${idx + 1}`),
        km: Number(a.km) || 1,
        lat: Number(a.lat) || lat,
        lng: Number(a.lng) || lng,
        city: String(a.city || "beirut"),
      }))
    : rawZones.map((z, idx) => ({
        id: String(z.id || z._id || `z${idx + 1}`),
        name: toT(z.name, `Zone ${idx + 1}`),
        km: Number(z.km) || (idx + 1) * 5,
        lat,
        lng,
        city: String(z.city || "beirut"),
      }));

  return { zones, areas };
}

export function adaptBranch(t: Record<string, unknown>): Branch {
  // A store that never set its pin keeps a placeholder spot (Beirut) for the map, but nothing is measured from it.
  const pinned = Number.isFinite(Number(t.lat)) && Number.isFinite(Number(t.lng)) && !(Number(t.lat) === 0 && Number(t.lng) === 0) && t.lat != null && t.lat !== "" && t.lng != null && t.lng !== "";
  const lat = pinned ? Number(t.lat) : 33.8966;
  const lng = pinned ? Number(t.lng) : 35.4823;
  const { zones, areas, freeArea } = buildDeliveryZonesAndAreas(t, lat, lng, pinned);
  const modes = (t.enabledModes as Record<string, unknown> | undefined) || {};
  const waits = (t.waitTimes as Record<string, unknown> | undefined) || {};
  const tierNum = Number(t.tier);
  const plan: "free" | "premium" = tierNum === 0 || String(t.plan || "").toLowerCase() === "free" ? "free" : "premium";
  const tipOpts = Array.isArray(t.tipOptions) ? t.tipOptions.map(Number).filter((n) => n > 0) : [10, 15, 20];
  const langs = Array.isArray(t.languages) && t.languages.length > 0 ? t.languages.map(String) : ["en", "ar"];
  const specials = Array.isArray(t.specialDates)
    ? (t.specialDates as Record<string, unknown>[]).map((sd) => ({
        date: String(sd.date || ""),
        label: toT(sd.label || "Special hours", "أوقات خاصة"),
        closed: Boolean(sd.closed || sd.isOpen === false || sd.mode === "closed"),
      }))
    : [];

  return {
    id: String(t._id || t.slug),
    name: toT(t.branchName || t.name, String(t.slug || "Main")),
    link: `dinelabs.co/${String(t.slug || "")}`,
    address: toT(t.address, "Address on file"),
    lat,
    lng,
    pinned,
    phone: String(t.phone || t.ownerPhone || t.whatsappNumber || ""),
    whatsapp: String(t.whatsappNumber || (t.notifications as Record<string, unknown> | undefined)?.whatsappNumber || t.phone || ""),
    instagram: t.instagram ? String(t.instagram) : undefined,
    tiktok: t.tiktok ? String(t.tiktok) : undefined,
    facebook: t.facebook ? String(t.facebook) : undefined,
    country: String(t.country || "Lebanon"),
    currency: toCurrency(t.baseCurrency || t.currency, t.country),
    languages: langs,
    hours: toHours(t.openingHours),
    special: specials,
    status: toStatus(t),
    pickup: { on: modes.pickup !== false, readyMin: Number(waits.pickup) || 15 },
    delivery: { on: modes.delivery !== false, zones, areas, freeArea },
    dinein: { on: modes.dineIn !== false, tables: Number(t.tableCount) || 12 },
    tips: { on: t.tips !== false && t.tipsEnabled !== false, pcts: tipOpts.length ? tipOpts : [10, 15, 20] },
    // Manager → Payments. On until the owner turns it off.
    cardAtStore: !Array.isArray(t.paymentMethods) || !t.paymentMethods.length || t.paymentMethods.some((x) => /card/i.test(String(x))),
    plan,
  };
}

function adaptBranding(t: Record<string, unknown>): Branding {
  const b = (t.branding as Record<string, unknown> | undefined) || {};
  const legacyCols = t.colors as Record<string, unknown> | undefined;
  const themeRaw = String(b.theme || t.themePreset || t.theme || "minimal").toLowerCase();
  const customRaw = (b.custom as Record<string, unknown> | undefined) || legacyCols || {};
  const hexOr = (val: unknown, fb: `#${string}`): `#${string}` =>
    typeof val === "string" && /^#[0-9A-F]{6}$/i.test(val.trim()) ? (val.trim().toUpperCase() as `#${string}`) : fb;

  const rawCols = Array.isArray(b.logoCols) && b.logoCols.length === 3
    ? (b.logoCols.map((c) => hexOr(c, "#14110F")) as [`#${string}`, `#${string}`, `#${string}`])
    : (["#14110F", "#5A5A57", "#C2300B"] as [`#${string}`, `#${string}`, `#${string}`]);

  return normalise({
    theme: themeRaw as Branding["theme"],
    logoCols: rawCols,
    custom: {
      bg: hexOr(customRaw.bg, "#FFFFFF"),
      ink: hexOr(customRaw.ink, "#14110F"),
      accent: hexOr(customRaw.accent || t.primaryColor, "#14110F"),
    },
    font: Number.isInteger(Number(b.font)) ? Number(b.font) : 0,
    corners: (["sharp", "soft", "round"].includes(String(b.corners || "")) ? String(b.corners) : "soft") as Branding["corners"],
    layout: (["list", "grid", "text"].includes(String(b.layout || "")) ? String(b.layout) : "list") as Branding["layout"],
    cover: b.cover !== undefined ? Boolean(b.cover) : Boolean(t.coverUrl),
    header: (["logo", "name", "both"].includes(String(b.header || "")) ? String(b.header) : "both") as Branding["header"],
  });
}

function mapLabels(raw: unknown): Label[] {
  if (!Array.isArray(raw)) return [];
  const out: Label[] = [];
  for (const item of raw) {
    const str = String(item || "").trim();
    if (VALID_LABELS.has(str as Label)) {
      out.push(str as Label);
    } else {
      const m = LABEL_MAP[str.toLowerCase()];
      if (m) out.push(m);
    }
  }
  return out;
}

export function adaptStoreFromDb(params: {
  tenant: Record<string, unknown>;
  siblingTenants?: Record<string, unknown>[];
  categories: Record<string, unknown>[];
  products: Record<string, unknown>[];
  modifierGroups: Record<string, unknown>[];
  promotions?: Record<string, unknown>[];
  tablesCount?: number;
}): Store {
  const { tenant, siblingTenants = [], categories, products, modifierGroups, promotions = [], tablesCount } = params;
  const mainBranch = adaptBranch(tenant);
  if (typeof tablesCount === "number" && tablesCount > 0) {
    mainBranch.dinein.tables = tablesCount;
  }

  const allBranches = siblingTenants.length > 1
    ? siblingTenants.map((sib) => adaptBranch(sib))
    : [mainBranch];

  const addonGroups: AddonGroup[] = modifierGroups.map((mg) => {
    const rawType = String(mg.type || "addons").toLowerCase();
    const mappedType: AddonGroup["type"] =
      rawType === "variations" || rawType === "single" || rawType === "one"
        ? "one"
        : rawType === "removals" || rawType === "remove"
        ? "remove"
        : "several";

    return {
      id: String(mg._id || mg.id),
      name: toT(mg.name, "Options"),
      type: mappedType,
      required: mg.required !== undefined ? Boolean(mg.required) : mappedType === "one",
      max: Number(mg.maxSelections) > 0 ? Number(mg.maxSelections) : undefined,
      options: (Array.isArray(mg.options) ? (mg.options as Record<string, unknown>[]) : []).map((opt, idx) => ({
        id: String(opt.id || opt._id || `opt-${idx}`),
        name: toT(opt.name, `Option ${idx + 1}`),
        price: Math.max(0, Number(opt.price) || 0),
        inStock: opt.isAvailable !== false && opt.inStock !== false,
        default: mappedType === "one" && (opt.isDefault ? true : idx === 0 && !(mg.options as Record<string, unknown>[]).some((o) => o.isDefault)),
      })),
    };
  });

  // Synthesize per-product variations/addons/removals into addonGroups so every product works identically
  const adaptedProducts: Product[] = products.map((p) => {
    const pid = String(p._id || p.id);
    const addonIds: string[] = Array.isArray(p.modifierGroups) ? p.modifierGroups.map(String) : [];

    const vars = Array.isArray(p.variations) ? (p.variations as Record<string, unknown>[]) : [];
    const baseP = Number(p.discountedPrice) > 0 ? Number(p.discountedPrice) : Number(p.price) || 0;
    // Variation prices come in two conventions: a change from the base price (Small -1, Large +2)
    // or the size's full price (Large 17.99). Any negative value can only be a change.
    // The product shows its cheapest size; each size is a non-negative surcharge on that.
    let varFrom = baseP;
    if (vars.length > 0) {
      const raw = vars.map((v) => {
        const d = Number(v.discountedPrice);
        return d > 0 ? d : Number(v.price) || 0;
      });
      const relative = raw.some((n) => n < 0);
      const abs = raw.map((n) => Math.max(0, relative ? baseP + n : n > 0 ? n : baseP));
      varFrom = Math.min(...abs);
      const vgId = `pv-${pid}`;
      addonGroups.push({
        id: vgId,
        name: { en: "Size", ar: "الحجم" },
        type: "one",
        required: true,
        options: vars.map((v, idx) => ({
          id: String(v.id || v._id || `v-${idx}`),
          name: toT(v.name || v.label, `Size ${idx + 1}`),
          price: Number((abs[idx] - varFrom).toFixed(2)),
          inStock: v.isAvailable !== false,
          default: idx === abs.indexOf(varFrom),
        })),
      });
      addonIds.unshift(vgId);
    }

    const pAddons = Array.isArray(p.addons) ? (p.addons as Record<string, unknown>[]) : [];
    if (pAddons.length > 0) {
      const agId = `pa-${pid}`;
      addonGroups.push({
        id: agId,
        name: { en: "Add-ons", ar: "إضافات" },
        type: "several",
        required: false,
        options: pAddons.map((a, idx) => ({
          id: String(a.id || a._id || `a-${idx}`),
          name: toT(a.name, `Add-on ${idx + 1}`),
          price: Math.max(0, Number(a.price) || 0),
          inStock: a.isAvailable !== false,
        })),
      });
      addonIds.push(agId);
    }

    const pRemovals = Array.isArray(p.removals) ? (p.removals as unknown[]) : [];
    if (pRemovals.length > 0) {
      const rgId = `pr-${pid}`;
      addonGroups.push({
        id: rgId,
        name: { en: "Remove", ar: "إزالة" },
        type: "remove",
        required: false,
        options: pRemovals.map((r, idx) => ({
          id: `r-${idx}`,
          name: toT(r, `Remove ${idx + 1}`),
          price: 0,
          inStock: true,
        })),
      });
      addonIds.push(rgId);
    }

    const effectivePrice = vars.length > 0 ? varFrom : baseP;

    // Out of stock "until end of today" / "until a time" (set from the app) comes back by itself once that time passes.
    const av = p.availability && typeof p.availability === "object" ? (p.availability as Record<string, unknown>) : null;
    const back = av?.backAt ? new Date(String(av.backAt)).getTime() : 0;
    const isOos = (p.isAvailable === false || String(p.availability || "").toLowerCase() === "off") && !(back && back <= Date.now());
    return {
      id: pid,
      name: toT(p.name, "Item"),
      desc: p.description ? toT(p.description, "") : undefined,
      price: Math.max(0, effectivePrice),
      photo: p.imageUrl ? String(p.imageUrl) : undefined,
      cats: Array.isArray(p.categories) ? p.categories.map(String) : [],
      labels: mapLabels(p.labels || p.tags),
      addons: addonIds,
      stock: isOos ? { until: "manual" } : null,
      popular: Boolean(p.isFeatured),
      unit: p.unitSize ? { size: toT(p.unitSize, "") } : undefined,
    };
  });

  const adaptedCategories: Category[] = categories.map((c) => ({
    id: String(c._id || c.id),
    name: toT(c.name, "Category"),
    featured: Boolean(c.isFeatured),
    hidden: c.isVisible === false || Boolean(c.hidden),
  }));

  const today = new Date().toISOString().slice(0, 10);
  const day = (v: unknown) => { const d = String(v || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ""; };
  const normType = (v: unknown): OrderType | null => { const s = String(v || "").toLowerCase().replace(/[\s_-]+/g, ""); return s === "delivery" || s === "pickup" || s === "dinein" ? s : null; };
  const adaptedPromos: Promotion[] = promotions
    .filter((pr) => pr.on !== false && pr.active !== false)
    // Dated promotions only run between their dates (inclusive).
    .filter((pr) => { const f = day(pr.from), to = day(pr.to); return (!f || today >= f) && (!to || today <= to); })
    .flatMap((pr): Promotion[] => {
      const val = parseFloat(String(pr.value ?? 0).replace(/[^0-9.]/g, "")) || 0;
      const ks = String(pr.kind ?? "").toLowerCase();
      const isFreeDel = pr.kind === 4 || ks === "4" || ks === "free delivery" || ks === "free_delivery";
      const isBogo = pr.kind === 3 || ks === "3" || ks === "bogo" || ks === "buy one get one free";
      const isAmount = pr.kind === 1 || pr.kind === 2 || ks === "1" || ks === "2" || ks === "fixed" || ks === "amount" || ks === "amount off the order";
      const hasCode = Boolean(pr.code && String(pr.code).trim());
      // Buy-one-get-one isn't priced by the storefront yet, so it isn't offered rather than shown and not applied.
      if (isBogo && !hasCode) return [];
      const productIds = Array.isArray(pr.productIds) ? pr.productIds.map(String).filter(Boolean) : [];
      const types = (Array.isArray(pr.types) ? pr.types.map(normType).filter((x): x is OrderType => !!x) : []);
      const kind: Promotion["kind"] = hasCode ? "code" : isFreeDel ? "free_delivery" : isAmount ? "amount" : productIds.length ? "pct_some" : "pct_all";
      if (!isFreeDel && val <= 0) return [];
      return [{
        id: String(pr._id || pr.id),
        kind,
        value: val,
        pct: !isAmount && !isFreeDel,
        minOrder: Number(pr.minOrder) > 0 ? Number(pr.minOrder) : undefined,
        code: hasCode ? String(pr.code).trim().toUpperCase() : undefined,
        label: toT(pr.title || pr.sub || "Offer", "عرض"),
        productIds: productIds.length ? productIds : undefined,
        types: types.length && !isFreeDel ? types : undefined,
      }];
    });

  const ann = tenant.announcement;
  const adaptedAnn = ann && (typeof ann === "string" || typeof ann === "object")
    ? toT(ann, "")
    : undefined;

  return {
    slug: String(tenant.slug || ""),
    brandName: toT(tenant.brandName || tenant.restaurantName || tenant.name, String(tenant.slug || "Store")),
    businessType: normalizeBusinessType(tenant.businessType),
    logo: tenant.logoUrl ? String(tenant.logoUrl) : undefined,
    cover: tenant.coverUrl ? String(tenant.coverUrl) : undefined,
    branding: adaptBranding(tenant),
    announcement: adaptedAnn && (adaptedAnn.en || adaptedAnn.ar) ? adaptedAnn : undefined,
    featured: String(tenant.featuredCategory || "popular"),
    branch: mainBranch,
    branches: allBranches,
    categories: adaptedCategories,
    products: adaptedProducts,
    addonGroups,
    promotions: adaptedPromos,
  };
}

export function extractBrandingDoc(tenant: Record<string, unknown>, baseStore: Store, key: "draft" | "published"): BrandingDoc {
  const raw = (key === "draft" ? tenant.brandingDraft : tenant.brandingPublished) as BrandingDoc | undefined;
  if (raw && typeof raw === "object" && raw.branding) {
    return {
      ...raw,
      businessType: normalizeBusinessType(raw.businessType || baseStore.businessType),
      branding: normalise(raw.branding),
    };
  }
  return docFromStore(baseStore);
}

export { DAYS_SUN_FIRST };
