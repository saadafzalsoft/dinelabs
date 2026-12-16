// The basket is kept on the customer's device (no accounts): lines, order type, area and extras, per store.
// Dropped after 3 days so nobody comes back to last week's half-finished order. Every access is guarded: private
// windows and blocked storage simply mean nothing is remembered.
import type { OrderType } from "../data/types";
import type { Extras } from "./ctx";
import type { Line } from "./lines";

export interface Saved { lines: Line[]; type: OrderType; area?: string; extras: Extras; at: number }
const KEY = (slug: string) => `dinelabs.basket.${slug}`;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;

export function loadBasket(slug: string): Saved | null {
  try {
    const raw = localStorage.getItem(KEY(slug)); if (!raw) return null;
    const v = JSON.parse(raw) as Saved;
    if (!v || !Array.isArray(v.lines) || Date.now() - v.at > MAX_AGE || v.lines.some((l) => typeof l.key !== "string")) return null;
    return v;
  } catch { return null; }
}
export function saveBasket(slug: string, v: Omit<Saved, "at">) { try { localStorage.setItem(KEY(slug), JSON.stringify({ ...v, at: Date.now() })); } catch { /* not available */ } }
export function clearBasket(slug: string) { try { localStorage.removeItem(KEY(slug)); } catch { /* not available */ } }

// ---- The customer on this device (no accounts): name, phone and delivery addresses, shared by every store on
// dinelabs.co. Written when an order is placed, editable at checkout, cleared with "Not you?".
export interface Address { id: string; /** older saves only; no longer asked */ label?: string; area: string; /** typed area/neighbourhood where the store has no area list */ areaText?: string; street: string; building: string; floor?: string; landmark?: string; loc?: { lat: number; lng: number } }
export interface Customer { name: string; cc: string; phone: string; addresses: Address[] }
const CUST = "dinelabs.customer";
export function loadCustomer(): Customer | null { try { const r = localStorage.getItem(CUST); return r ? (JSON.parse(r) as Customer) : null; } catch { return null; } }
export function saveCustomer(c: Customer) { try { localStorage.setItem(CUST, JSON.stringify(c)); } catch { /* not available */ } }
export function clearCustomer() { try { localStorage.removeItem(CUST); } catch { /* not available */ } }

export type OrderStatus = "sent" | "preparing" | "ready" | "onway" | "done" | "rejected" | "cancelled";
export const FINAL: OrderStatus[] = ["done", "rejected", "cancelled"];

// ---- Placed orders (for Order again now, and the status page in milestone 6).
export interface PlacedOrder {
  id: string; number: string; store: string; type: OrderType; table?: number;
  customer: { name: string; phone: string }; address?: Address; note?: string; payWith?: number | null;
  /** card_store: by card on the store's own machine. Not "card", which Manager and the app read as already paid. */
  paymentMethod?: "cash" | "card_store";
  lines: Line[]; extras: Extras; totals: { subtotal: number; discount: number; fee: number; tip: number; total: number };
  at: number; status: OrderStatus; readyAt?: string; reason?: string; reasonAr?: string;
  /** Readable lines for the store (Manager / App): name, unit price with choices, choices, note. */
  items?: { qty: number; name: string; price: number; opts: string[]; note?: string }[];
  storeName?: string; areaName?: string;
  /** When each step happened (ms), set as the store moves the order. */
  times?: Partial<Record<OrderStatus, number>>;
}
const ORD = (slug: string) => `dinelabs.orders.${slug}`;
export function loadOrders(slug: string): PlacedOrder[] { try { const r = localStorage.getItem(ORD(slug)); return r ? (JSON.parse(r) as PlacedOrder[]) : []; } catch { return []; } }
export function saveOrder(o: PlacedOrder) { try { const all = loadOrders(o.store).filter((x) => x.id !== o.id); localStorage.setItem(ORD(o.store), JSON.stringify([o, ...all].slice(0, 10))); } catch { /* not available */ } }
