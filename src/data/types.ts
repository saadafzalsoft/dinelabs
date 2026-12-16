// What the store page reads from Manager. Field names follow docs/03-data-model-and-api.md; additions are marked.
import type { Branding } from "../theme/engine";

export type Lang = "en" | "ar";
/** Owner-written text. English and Arabic are written by people; other languages are filled by AI translation later. */
export type T = { en: string; ar: string };
export type OrderType = "pickup" | "delivery" | "dinein";
export type BusinessType = "restaurant" | "coffee" | "bakery" | "cloud" | "bar" | "dessert" | "grocery";
/** Business types share two tuned presets on the store page. */
export type Preset = "restaurant" | "coffee";
export const presetOf = (b: BusinessType): Preset => (b === "coffee" || b === "bakery" || b === "dessert" ? "coffee" : "restaurant");

export interface Currency { code: string; decimals: 0 | 2; ar: string }
export interface Hours { open: boolean; from: string; to: string } // Monday first, like Manager
export interface Zone { id: string; km: number; fee: number; min: number; time: [number, number] }
/** Delivery areas the customer picks from (no map). km = distance from the branch pin, computed by Dinelabs from a
 *  localities dataset; the matching zone gives the fee, minimum and time. Areas beyond the last zone show as "pickup only". */
/** A neighbourhood the customer picks (searchable list, no map). lat/lng from OpenStreetMap; km = straight-line distance
 *  from the branch's pin, which decides the delivery zone. */
export interface Area { id: string; name: T; km: number; lat: number; lng: number; city: string }
/** Cities (districts) that group the area list, in the order they're shown. */
export const CITIES: Record<string, T> = { beirut: { en: "Beirut", ar: "بيروت" }, baabda: { en: "Baabda", ar: "بعبدا" }, metn: { en: "Metn", ar: "المتن" }, keserwan: { en: "Keserwan", ar: "كسروان" } };
export type Status = { kind: "open" } | { kind: "paused"; types: "all" | OrderType; until?: string };

export interface Branch {
  id: string; name: T; link: string; address: T; lat: number; lng: number;
  /** false when the store never set its map pin: lat/lng are then only a placeholder, so no distance is measured from them. */
  pinned?: boolean; phone: string; whatsapp: string; instagram?: string; tiktok?: string; facebook?: string;
  country: string; currency: Currency; languages: string[]; // first = main language
  hours: Hours[]; special: { date: string; label: T; closed: boolean }[]; status: Status;
  pickup: { on: boolean; readyMin: number };
  /** freeArea: no curated area list for this country yet; the customer types their area instead of picking it. */
  delivery: { on: boolean; zones: Zone[]; areas: Area[]; freeArea?: boolean };
  dinein: { on: boolean; tables: number };
  tips: { on: boolean; pcts: number[] };
  /** The store has a card machine: pickup and table orders can be paid by card there. Nothing is charged online. */
  cardAtStore?: boolean;
  plan: "free" | "premium";
}
export interface AddonOption { id: string; name: T; price: number; inStock: boolean; default?: boolean }
export interface AddonGroup { id: string; name: T; type: "one" | "several" | "remove"; required: boolean; max?: number; options: AddonOption[] }
export type Label = "Spicy" | "Vegetarian" | "Vegan" | "Meat" | "New" | "Chef's pick";
export interface Product {
  id: string; name: T; desc?: T; price: number; photo?: string; cats: string[]; labels: Label[]; addons: string[];
  stock: null | { until: "today" | "time" | "manual"; at?: string };
  popular?: boolean;
  /** A size shown under the name (e.g. "250 ml"). */
  unit?: { size?: T };
}
export interface Category { id: string; name: T; featured?: boolean; hidden?: boolean }
/** A "code" promotion is typed in at the basket; pct = value is a percentage, otherwise an amount off. */
export interface Promotion { id: string; kind: "pct_all" | "pct_some" | "amount" | "free_delivery" | "bogo" | "code"; value: number; pct?: boolean; minOrder?: number; code?: string; label: T;
  /** Only these products are discounted (empty or missing = everything). */
  productIds?: string[];
  /** Only these order types (empty or missing = all). */
  types?: OrderType[] }
export interface Store {
  slug: string; brandName: T; businessType: BusinessType; logo?: string; cover?: string;
  branding: Branding;
  /** New Branding fields (milestone 8): a short line shown above the menu. */
  announcement?: T;
  /** Branding → Featured: the photo row at the top of the menu. "popular" (automatic) or a category id. */
  featured?: string;
  /** The branch being ordered from, and every branch of the brand (the customer picks one when there are several). */
  branch: Branch; branches?: Branch[]; categories: Category[]; products: Product[]; addonGroups: AddonGroup[]; promotions: Promotion[];
}

export const USD: Currency = { code: "USD", decimals: 2, ar: "$" };
export const LBP: Currency = { code: "LBP", decimals: 0, ar: "ل.ل." };
/** $10.00 · LBP 900,000 (English) · 900,000 ل.ل. (Arabic). Western digits in both languages. */
const SYM: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", GEL: "₾", TRY: "₺", INR: "₹", JPY: "¥", CNY: "¥", KRW: "₩", ILS: "₪", NGN: "₦", UAH: "₴", PHP: "₱", VND: "₫", THB: "฿", PKR: "Rs" };
export function money(v: number, c: Currency, lang: Lang = "en") {
  const n = v.toLocaleString("en-US", { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
  if (lang === "ar") return c.code === "USD" ? "$" + n : `${n} ${c.ar}`;
  const sym = SYM[c.code];
  if (!sym) return `${c.code} ${n}`;
  return sym.length > 1 || c.code === "GEL" ? `${n} ${sym}` : sym + n;
}
export const tr = (t: T | undefined, lang: Lang) => (t ? t[lang] || t.en : "");
