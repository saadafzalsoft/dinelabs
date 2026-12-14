// Store-page logic shared by every screen: open / closed / paused states, order types, delivery areas → zones.
import type { Area, Branch, Lang, OrderType, Promotion, Zone } from "./types";
import { kmBetween } from "./stores";

export const DAYS_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const DAYS_AR = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
const mins = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const mondayIndex = (d: Date) => (d.getDay() + 6) % 7;

export type OpenState =
  | { kind: "open"; closesAt: string; closingSoon: boolean; minsLeft: number; allDay?: boolean }
  | { kind: "closed"; opensAt: string; when: "today" | "tomorrow" | number; reason?: "special" }
  | { kind: "paused"; until?: string };

/** Where the store is right now. Hours can pass midnight (closes next day), like Manager's opening hours. */
export function openState(b: Branch, now = new Date()): OpenState {
  if (b.status.kind === "paused" && b.status.types === "all") return { kind: "paused", until: b.status.until };
  const day = mondayIndex(now), t = now.getHours() * 60 + now.getMinutes();
  // Open 24 hours (00:00–23:59): no gap at midnight, and it only "closes" when a later day isn't open all day.
  const allDay = (h: { open: boolean; from: string; to: string }) => h.open && h.from === "00:00" && (h.to === "23:59" || h.to === "24:00" || h.to === "00:00");
  if (allDay(b.hours[day])) {
    let left = 1440 - t, i = 1;
    for (; i <= 7 && allDay(b.hours[(day + i) % 7]); i++) left += 1440;
    if (i > 7) return { kind: "open", closesAt: "", closingSoon: false, minsLeft: 10080, allDay: true };
    const nx = b.hours[(day + i) % 7]; // the first day that isn't all-day: runs on into its hours if it opens at midnight
    if (nx.open && nx.from === "00:00") return { kind: "open", closesAt: nx.to, closingSoon: left + mins(nx.to) <= 30, minsLeft: left + mins(nx.to) };
    return { kind: "open", closesAt: "00:00", closingSoon: left <= 30, minsLeft: left };
  }
  // Yesterday's hours that run past midnight
  const y = b.hours[(day + 6) % 7];
  if (y.open && mins(y.to) <= mins(y.from) && t < mins(y.to)) { const left = mins(y.to) - t; return { kind: "open", closesAt: y.to, closingSoon: left <= 30, minsLeft: left }; }
  const h = b.hours[day];
  if (h.open) {
    const from = mins(h.from), to = mins(h.to), overnight = to <= from;
    if (t >= from && (overnight || t < to)) { const left = (overnight ? to + 1440 : to) - t; return { kind: "open", closesAt: h.to, closingSoon: left <= 30, minsLeft: left }; }
    if (t < from) return { kind: "closed", opensAt: h.from, when: "today" };
  }
  for (let i = 1; i <= 7; i++) { const d = (day + i) % 7; if (b.hours[d].open) return { kind: "closed", opensAt: b.hours[d].from, when: i === 1 ? "tomorrow" : d }; }
  return { kind: "closed", opensAt: "", when: "today" };
}
export function openLine(s: OpenState, lang: Lang): string {
  const ar = lang === "ar";
  if (s.kind === "open" && s.allDay) return ar ? "مفتوح 24 ساعة" : "Open 24 hours";
  if (s.kind === "open") return s.closingSoon ? (ar ? `يُغلق الساعة ${s.closesAt} · اطلب خلال ${s.minsLeft} د` : `Closes at ${s.closesAt} · order in the next ${s.minsLeft} min`) : (ar ? `مفتوح حتى ${s.closesAt}` : `Open until ${s.closesAt}`);
  if (s.kind === "paused") return s.until ? (ar ? `لا نستقبل طلبات الآن · نعود الساعة ${s.until}` : `Not taking orders right now · back at ${s.until}`) : (ar ? "لا نستقبل طلبات الآن · نعود قريباً" : "Not taking orders right now · back soon");
  const when = s.when === "today" ? (ar ? "اليوم" : "today") : s.when === "tomorrow" ? (ar ? "غداً" : "tomorrow") : (ar ? DAYS_AR[s.when] : DAYS_EN[s.when]);
  return ar ? `مغلق الآن · يفتح ${when} الساعة ${s.opensAt}` : `Closed now · opens ${when} at ${s.opensAt}`;
}

/** Order types the customer can choose. Free plan = pickup only. Paused types stay visible but disabled. */
export function orderTypes(b: Branch) {
  const all: OrderType[] = ["pickup", "delivery", "dinein"];
  return all.filter((k) => (k === "pickup" ? b.pickup.on : k === "delivery" ? b.delivery.on && b.plan === "premium" : b.dinein.on && b.plan === "premium"))
    .map((k) => ({ type: k, paused: b.status.kind === "paused" && (b.status.types === "all" || b.status.types === k), until: b.status.kind === "paused" ? b.status.until : undefined }));
}

/** The zone an area falls in, or null when it's beyond the last ring. */
export const zoneFor = (b: Branch, a: Area): Zone | null => b.delivery.zones.find((z) => a.km <= z.km) || null;

/** A customer's spot: from "Add my current location" or a picked address suggestion. */
export type Spot = { lat: number; lng: number };
export const validSpot = (s: unknown): Spot | null => {
  const o = s as { lat?: unknown; lng?: unknown } | null;
  const lat = Number(o?.lat), lng = Number(o?.lng);
  return o && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : null;
};
/** Stores without an area list but with several distance rings: the fee depends on how far the customer is,
 *  so their spot is needed (one ring, or an area list, decides without it). */
export const needsSpot = (b: Branch) => !!b.delivery.freeArea && b.pinned !== false && b.delivery.zones.length > 1;
/** The delivery area measured from the customer's spot when the store has no area list. */
export const areaAt = (b: Branch, a: Area | undefined, spot?: Spot | null): Area | undefined =>
  // Only ring stores measure the distance: a store with one zone delivers to its whole area, wherever the spot is.
  a && spot && needsSpot(b) ? { ...a, km: kmBetween({ lat: b.lat, lng: b.lng }, spot) } : a;

/** The store's wall-clock time, whatever time zone the server or the customer's phone is in.
 *  Opening hours are compared against this, so a server in UTC and a phone in Beirut show the same status. */
export function storeNow(tz = "Asia/Beirut", at: Date = new Date()): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    .formatToParts(at).map((x) => [x.type, x.value]));
  return new Date(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
}

/**
 * The discount and free delivery an order gets. Used by the basket and by the server when it re-prices an order,
 * so the customer is charged exactly what they saw. Automatic promotions don't stack (the best one wins);
 * a promo code adds on top. `lines` are product id and line total (after options and quantity).
 */
export function promoTotals(promos: Promotion[], o: { sub: number; lines: { id: string; total: number }[]; type: OrderType; code?: string | null; round: (v: number) => number }) {
  const forType = (p: Promotion) => !p.types?.length || p.types.includes(o.type);
  const base = (p: Promotion) => (p.productIds?.length ? o.lines.filter((l) => p.productIds!.includes(l.id)).reduce((s, l) => s + l.total, 0) : o.sub);
  const off = (p: Promotion) => { const b = base(p); if (b <= 0 || o.sub < (p.minOrder || 0)) return 0; return Math.min(b, o.round(p.pct ? (b * p.value) / 100 : p.value)); };
  let auto = 0, free = false;
  for (const p of promos) {
    if (!forType(p) || p.kind === "code" || p.kind === "bogo") continue;
    if (p.kind === "free_delivery") { if (o.type === "delivery" && o.sub >= (p.minOrder || 0)) free = true; continue; }
    auto = Math.max(auto, off(p));
  }
  const code = o.code ? promos.find((p) => p.kind === "code" && p.code === o.code && forType(p)) : undefined;
  const codeOff = code ? off(code) : 0;
  const best = promos.filter((p) => p.kind !== "code" && p.kind !== "free_delivery" && p.kind !== "bogo" && forType(p)).reduce<Promotion | undefined>((a, p) => (off(p) > (a ? off(a) : 0) ? p : a), undefined);
  return { discount: Math.min(o.sub, auto + codeOff), auto, autoPromo: auto > 0 ? best : undefined, code, codeOk: !!code && codeOff > 0, freeDelivery: free };
}
