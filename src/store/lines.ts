// Basket lines. The same item with different choices (or a different note) is a separate line; identical ones merge.
import { tr, type AddonGroup, type Lang, type Product, type Store } from "../data/types";

export type Opts = Record<string, string[]>; // group id → chosen option ids
export type Line = { key: string; id: string; qty: number; opts?: Opts; note?: string }; // qty in pieces

export function keyOf(id: string, opts: Opts = {}, note = "") {
  const o = Object.keys(opts).sort().filter((g) => opts[g].length).map((g) => g + ":" + [...opts[g]].sort().join(",")).join(";");
  return `${id}|${o}|${note.trim().toLowerCase()}`;
}
export const mkLine = (id: string, qty: number, opts: Opts = {}, note = ""): Line => ({ key: keyOf(id, opts, note), id, qty, opts, note: note.trim() || undefined });

export const groupsOf = (s: Store, p: Product): AddonGroup[] => p.addons.map((g) => s.addonGroups.find((x) => x.id === g)).filter(Boolean) as AddonGroup[];
export const hasChoices = (s: Store, p: Product) => groupsOf(s, p).length > 0;

/** One unit's price with its choices. */
export function unitPrice(s: Store, p: Product, opts: Opts = {}) {
  return groupsOf(s, p).reduce((sum, g) => sum + (opts[g.id] || []).reduce((a, o) => a + (g.options.find((x) => x.id === o)?.price || 0), 0), p.price);
}
export const linePrice = (s: Store, l: Line) => unitPrice(s, s.products.find((p) => p.id === l.id)!, l.opts) * l.qty;

/** "Large · Cheese-stuffed crust · Jalapeños, Sujuk · No onion" */
export function summary(s: Store, l: Line, lang: Lang) {
  const p = s.products.find((x) => x.id === l.id)!;
  return groupsOf(s, p).map((g) => (l.opts?.[g.id] || []).map((o) => tr(g.options.find((x) => x.id === o)?.name, lang).replace(/ · .*$/, "")).join(", ")).filter(Boolean).join(" · ");
}

/** Owner's defaults, when they're in stock. */
export function defaults(s: Store, p: Product): Opts {
  const o: Opts = {};
  for (const g of groupsOf(s, p)) { const d = g.options.find((x) => x.default && x.inStock); if (d) o[g.id] = [d.id]; }
  return o;
}
/** Required groups that still need a choice. */
export const missing = (s: Store, p: Product, opts: Opts) => groupsOf(s, p).filter((g) => g.required && !(opts[g.id] || []).length);
