// The Branding document: what Manager → Branding saves and what the store page reads. One per brand (it applies to
// every branch). Manager edits a draft; Publish copies the draft to "published", which is what customers see.
// docs/branding.md describes the API around it.
import { OLD_THEMES, THEMES, type Branding, type Hex } from "@/theme/engine";
import type { BusinessType, Store, T } from "@/data/types";

export interface BrandingDoc {
  /** One name for every language. Left as the store's own name, the store keeps its per-language names. */
  brandName: string;
  businessType: BusinessType;
  /** Style (theme or custom colours + font), roundness, menu layout, cover on/off, header (logo, name or both). */
  branding: Branding;
  /** One short line above the menu, written in each of the store's languages (keys are language codes). */
  announcement: { on: boolean; text: Record<string, string> };
  /** The photo row at the top of the menu: "popular" (automatic) or a category id. */
  featured: string;
}

export interface BrandingState { published: BrandingDoc; draft: BrandingDoc; updatedAt: number; publishedAt: number }

/** The document a store has today, read from its data (first load, before Manager ever saved Branding). */
export function docFromStore(s: Store): BrandingDoc {
  const text: Record<string, string> = {};
  if (s.announcement) { text.en = s.announcement.en; text.ar = s.announcement.ar; }
  return { brandName: s.brandName.en, businessType: s.businessType, branding: normalise(s.branding), announcement: { on: !!s.announcement, text }, featured: s.featured || "popular" };
}

/** Older saved values: retired style ids map to today's (terracotta → bonbon …); unknown values fall back. */
export function normalise(b: Branding): Branding {
  const theme = (OLD_THEMES[b.theme] || b.theme) as Branding["theme"];
  const ok = theme === "custom" || THEMES.some((t) => t.id === theme);
  return { ...b, theme: ok ? theme : "minimal", font: b.font >= 0 && b.font < 7 ? b.font : 0 };
}

/** The store as customers see it with this document applied. */
export function applyDoc(base: Store, d: BrandingDoc | null | undefined): Store {
  if (!d) return base;
  const name = d.brandName.trim();
  const brandName: T = name && name !== base.brandName.en ? { en: name, ar: name } : base.brandName;
  const texts = Object.values(d.announcement.text).map((x) => x.trim()).filter(Boolean);
  const pick = (k: string) => d.announcement.text[k]?.trim() || texts[0] || "";
  const announcement: T | undefined = d.announcement.on && texts.length ? { en: pick("en"), ar: pick("ar") } : undefined;
  return { ...base, brandName, businessType: d.businessType, branding: normalise(d.branding), announcement, featured: d.featured || "popular" };
}

export const sameDoc = (a: BrandingDoc, b: BrandingDoc) => JSON.stringify(a) === JSON.stringify(b);
export const isHex = (v: string): v is Hex => /^#[0-9A-F]{6}$/i.test(v);

/** Checks a document sent by Manager. Returns the cleaned document, or the first problem found. */
export function validateDoc(x: unknown): { ok: true; doc: BrandingDoc } | { ok: false; error: string } {
  const d = x as BrandingDoc;
  if (!d || typeof d !== "object") return { ok: false, error: "missing" };
  const b = d.branding;
  if (typeof d.brandName !== "string" || !d.brandName.trim() || d.brandName.length > 60) return { ok: false, error: "brandName" };
  if (!["restaurant", "coffee", "bakery", "cloud", "bar", "dessert", "grocery"].includes(d.businessType)) return { ok: false, error: "businessType" };
  if (!b || !(b.theme === "custom" || THEMES.some((t) => t.id === b.theme))) return { ok: false, error: "branding.theme" };
  if (!b.custom || ![b.custom.bg, b.custom.ink, b.custom.accent].every((c) => typeof c === "string" && isHex(c))) return { ok: false, error: "branding.custom" };
  if (!Number.isInteger(b.font) || b.font < 0 || b.font > 6) return { ok: false, error: "branding.font" };
  if (!["sharp", "soft", "round"].includes(b.corners)) return { ok: false, error: "branding.corners" };
  if (!["list", "grid", "text"].includes(b.layout)) return { ok: false, error: "branding.layout" };
  if (!["logo", "name", "both"].includes(b.header)) return { ok: false, error: "branding.header" };
  if (typeof b.cover !== "boolean") return { ok: false, error: "branding.cover" };
  const a = d.announcement;
  if (!a || typeof a.on !== "boolean" || typeof a.text !== "object") return { ok: false, error: "announcement" };
  for (const [k, v] of Object.entries(a.text)) if (!/^[a-z]{2}$/.test(k) || typeof v !== "string" || v.length > 80) return { ok: false, error: "announcement.text" };
  if (typeof d.featured !== "string" || !d.featured) return { ok: false, error: "featured" };
  const logoCols = Array.isArray(b.logoCols) && b.logoCols.length === 3 && b.logoCols.every((c) => typeof c === "string" && isHex(c)) ? b.logoCols : (["#14110F", "#14110F", "#14110F"] as Branding["logoCols"]);
  return { ok: true, doc: { ...d, brandName: d.brandName.trim(), branding: { ...b, logoCols } } };
}
