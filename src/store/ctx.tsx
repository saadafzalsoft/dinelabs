// Everything the store page's parts share: the store, its theme, language, money formatting and the basket.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { Branding, Tokens } from "../theme/engine";
import type { Area, Lang, OrderType, Preset, Product, Store, Zone } from "../data/types";
import type { Spot } from "../data/logic";
import type { OpenState } from "../data/logic";
import type { Line } from "./lines";
import type { PlacedOrder } from "./saved";

/** Basket choices that aren't lines. Saved on the device with the lines. */
export interface Extras { promo: string | null; tip: number; oos: "call" | "remove" }
export const NO_EXTRAS: Extras = { promo: null, tip: 0, oos: "call" };
export interface LastOrder { lines: Line[]; when: string }

export type { Line };
export interface Ctx {
  store: Store; br: Branding; tk: Tokens; lang: Lang; ar: boolean; preset: Preset; os: OpenState;
  type: OrderType; area?: Area; zone: Zone | null; canOrder: boolean; table?: number;
  /** A table QR code was scanned but this branch isn't taking dine-in orders. */
  tableOff?: boolean;
  /** The customer's spot (location or picked address); decides the ring where the store has no area list. */
  spot: Spot | null; setSpot: (s: Spot | null) => void;
  /** Why ordering is off right now (closed, paused, out of zone), or null. */
  blocked: string | null;
  m: (v: number) => string;
  lines: Line[];
  /** Pieces (or kg) of a product across all its lines. */
  qtyOf: (id: string) => number;
  /** Items without choices: + / − straight from the card. `from` is where the fly-to-basket starts. */
  change: (p: Product, d: number, from?: Element | null) => void;
  /** Change one basket line's quantity by d steps (removes it at 0). */
  step: (key: string, d: number) => void;
  /** Add a line (merging with an identical one), or replace `replaces` when editing. */
  save: (l: Line, replaces?: string, from?: Element | null) => void;
  remove: (key: string) => void;
  openItem: (p: Product, edit?: Line) => void;
  extras: Extras; setExtras: (f: (e: Extras) => Extras) => void;
  /** The previous order placed on this device, for Order again. */
  lastOrder?: LastOrder; orderAgain: () => void;
  setType: (t: OrderType) => void; setArea: (id: string) => void;
  /** Short message at the bottom of the screen, optionally with Undo. */
  notify: (msg: string, action?: () => void, label?: string) => void;
  /** Add several lines at once (merging with identical ones): Your usual, Buy again. */
  addAll: (ls: Line[], from?: Element | null) => void;
  /** Open the item sheet for a basket line by key (latest quantity and choices). */
  editKey: (key: string) => void;
  checkout: () => void;
  /** Prototype only: back to the list of demo stores. */
  exit?: () => void;
  /** Several branches: switch the branch being ordered from. */
  setBranch?: (id: string) => void;
  /** Location for "Use my current location" when the browser has none (prototype). */
  geo?: () => Promise<{ lat: number; lng: number }>;
  unitLine: (p: Product) => string; stockLine: (p: Product) => string;
  open: (panel: Panel) => void;
  /** An order from this device that is still in progress: one open order per store, so ordering waits for it. */
  openOrder?: PlacedOrder | null; track?: () => void;
  /** How many orders from this device are still in progress here; ordering stops at MAX_OPEN (3). */
  openCount?: number;
}
export type Panel = null | "area" | "info" | "lang" | "basket" | "branch";
export const C = createContext<Ctx>(null!);
export const useC = () => useContext(C);
/** Counts the times a value goes up after the first render (0 until then): used to replay a small "added" cue only on real changes. */
export function useBumps(v: number) {
  const prev = useRef(v); const [n, setN] = useState(0);
  useEffect(() => { if (v > prev.current) setN((x) => x + 1); prev.current = v; }, [v]);
  return n;
}
