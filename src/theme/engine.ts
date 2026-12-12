// Store page theme engine. Reads the same model as Manager → Branding (MgrBrand) and resolves it to CSS variables.
// Colour maths (DERIVE, mix, contrast) is a straight port of Manager's, so the live store page and
// Branding's preview always match. Everything the store page adds on top (success, danger, focus, text-safe accent)
// is contrast-checked against the resolved background.

export type Hex = `#${string}`;
export type LayoutKey = "list" | "grid" | "text";
export type CornerKey = "sharp" | "soft" | "round";
export type HeaderKey = "logo" | "name" | "both";

/** Five ready styles (colours, fonts and corners chosen together), or "custom". Older ids map to the new ones. */
export type ThemeId = "minimal" | "bonbon" | "noir" | "sage" | "pop" | "custom";
export const OLD_THEMES: Record<string, ThemeId> = { terracotta: "bonbon", bistro: "bonbon", fine: "noir", cafe: "sage", street: "pop", market: "minimal" };
export interface Branding {
  theme: ThemeId;
  logoCols: [Hex, Hex, Hex]; // colours read from the logo (offered as swatches in Custom)
  custom: { bg: Hex; ink: Hex; accent: Hex };
  font: number; // index in FONTS (Custom only)
  /** Roundness, for every style. Choosing a style in Manager sets it to that style's suggestion. */
  corners: CornerKey;
  layout: LayoutKey;
  /** Show the cover photo at the top. */
  cover: boolean;
  header: HeaderKey;
}

// Every font covers English and Arabic. [name, body stack, heading stack, heading weight, Google Fonts families]
// The order matches Manager → Branding → Custom → Font.
const ALEX = "Alexandria:wght@400;500;600;700", PARK = "Parkinsans:wght@400;500;600;700", PLEX = "IBM+Plex+Sans+Arabic:wght@400;500;600;700";
export const FONTS: [string, string, string, number, string][] = [
  ["Clean", "'Parkinsans','Alexandria',system-ui,sans-serif", "'Parkinsans','Alexandria',system-ui,sans-serif", 700, `${PARK}&family=${ALEX}`],
  ["Modern", "'Manrope','IBM Plex Sans Arabic',system-ui,sans-serif", "'Manrope','IBM Plex Sans Arabic',system-ui,sans-serif", 800, `Manrope:wght@400;500;600;700;800&family=${PLEX}`],
  ["Friendly", "'Baloo Bhaijaan 2',system-ui,sans-serif", "'Baloo Bhaijaan 2',system-ui,sans-serif", 700, "Baloo+Bhaijaan+2:wght@400;500;600;700"],
  ["Elegant", "'IBM Plex Sans Arabic',system-ui,sans-serif", "'Cormorant Garamond','Amiri',Georgia,serif", 600, `Cormorant+Garamond:wght@500;600;700&family=Amiri:wght@400;700&family=${PLEX}`],
  ["Soft", "'Parkinsans','Alexandria',system-ui,sans-serif", "'Fraunces','Alexandria',Georgia,serif", 600, `Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=${PARK}&family=${ALEX}`],
  ["Bold", "'Rubik',system-ui,sans-serif", "'Rubik',system-ui,sans-serif", 800, "Rubik:wght@400;500;600;700;800"],
  ["Classic", "'Parkinsans','Alexandria',system-ui,sans-serif", "'DM Serif Display','Amiri',Georgia,serif", 400, `DM+Serif+Display&family=Amiri:wght@400;700&family=${PARK}&family=${ALEX}`],
];
/** The five styles. Each is a complete look; the menu layout and the cover photo stay the owner's choice. */
export const THEMES: { id: Exclude<ThemeId, "custom">; name: string; ar: string; note: string; noteAr: string; bg: Hex; ink: Hex; accent: Hex; font: number; corners: CornerKey }[] = [
  { id: "minimal", name: "Minimal", ar: "بسيط", note: "White, black and nothing extra. Your photos lead.", noteAr: "أبيض وأسود بلا زيادات. صورك هي البطلة.", bg: "#FFFFFF", ink: "#111111", accent: "#111111", font: 1, corners: "soft" },
  { id: "bonbon", name: "Bonbon", ar: "بونبون", note: "Pink and plum, sweet and soft. Desserts, crêpes and ice cream.", noteAr: "وردي وبنفسجي، حلو وناعم. للحلويات والكريب والبوظة.", bg: "#FFF0F5", ink: "#3A1631", accent: "#C2307A", font: 2, corners: "round" },
  { id: "noir", name: "Noir", ar: "نوار", note: "Dark and quiet with gold details. Fine dining and bars.", noteAr: "داكن وهادئ بلمسات ذهبية. للمطاعم الراقية والبارات.", bg: "#0E0D0C", ink: "#EFE9DF", accent: "#C8A46A", font: 3, corners: "sharp" },
  { id: "sage", name: "Sage", ar: "مريمية", note: "Soft greens, calm and natural. Cafés, brunch and bakeries.", noteAr: "أخضر ناعم وهادئ. للمقاهي والفطور والمخابز.", bg: "#F1F0E8", ink: "#1C2A21", accent: "#50704F", font: 4, corners: "round" },
  { id: "pop", name: "Pop", ar: "بوب", note: "Bright, bold and fun. Burgers, pizza and street food.", noteAr: "زاهٍ وجريء وممتع. للبرغر والبيتزا وأكل الشارع.", bg: "#FFF8E7", ink: "#17120E", accent: "#D92B1A", font: 5, corners: "round" },
];
export const themeOf = (b: Branding) => THEMES.find((t) => t.id === (OLD_THEMES[b.theme] || b.theme));
/** Roundness: the owner's setting for every style (a style only suggests one). sheet = the top of bottom sheets. */
export const CORNERS: Record<CornerKey, { card: number; img: number; btn: number; chip: number; logo: number; field: number; sheet: number }> = {
  sharp: { card: 6, img: 6, btn: 8, chip: 8, logo: 10, field: 8, sheet: 12 },
  soft: { card: 14, img: 12, btn: 12, chip: 99, logo: 16, field: 12, sheet: 20 },
  round: { card: 22, img: 18, btn: 99, chip: 99, logo: 99, field: 99, sheet: 28 },
};
export const LAYOUTS: [LayoutKey, string, string][] = [
  ["list", "Photo list", "Small photo beside each item"],
  ["grid", "Photo grid", "Big photos, two per row"],
  ["text", "Text only", "No photos needed"],
];

// ---- Colour maths (port of Manager) ---------------------------------------------------------------------------
const hx = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (a: number[]) => ("#" + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("").toUpperCase()) as Hex;
export const mix = (a: string, b: string, t: number) => { const x = hx(a), y = hx(b); return toHex(x.map((v, i) => v * t + y[i] * (1 - t))); };
export const lum = (h: string) => { const c = hx(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// Push a colour towards black or white (whichever contrasts with bg) until it reaches the minimum ratio.
export const fit = (c: string, bg: string, min: number) => { const t = lum(bg) > 0.35 ? "#14110F" : "#FFFFFF"; let o = c as Hex; for (let i = 0; i < 20 && ratio(o, bg) < min; i++) o = mix(t, o, 0.12); return o; };
export const DERIVE = (bg: Hex, ink: Hex, accent: Hex) => ({
  bg, ink, accent,
  surface: mix(ink, bg, 0.07), line: mix(ink, bg, 0.12), muted: mix(ink, bg, 0.62),
  onAccent: (ratio(accent, "#FFFFFF") >= ratio(accent, "#14110F") ? "#FFFFFF" : "#14110F") as Hex,
});
export const resolveColors = (b: Branding): [Hex, Hex, Hex] => {
  const th = themeOf(b); return th ? [th.bg, th.ink, th.accent] : [b.custom.bg, b.custom.ink, b.custom.accent];
};

// Same algorithm Manager uses to read up to three colours from an uploaded logo (hue buckets weighted by saturation × value).
export function readLogoColors(img: HTMLImageElement): Hex[] {
  const cv = document.createElement("canvas"); cv.width = cv.height = 48;
  const x = cv.getContext("2d", { willReadFrequently: true })!; x.drawImage(img, 0, 0, 48, 48);
  const d = x.getImageData(0, 0, 48, 48).data; const bk: Record<number, { n: number; r: number; g: number; b: number }> = {};
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, bl = d[i + 2] / 255, mx = Math.max(r, g, bl), dd = mx - Math.min(r, g, bl);
    const s = mx ? dd / mx : 0; if (s < 0.3 || mx < 0.25) continue;
    let h = 0; if (dd) h = mx === r ? 60 * (((g - bl) / dd) % 6) : mx === g ? 60 * ((bl - r) / dd + 2) : 60 * ((r - g) / dd + 4); if (h < 0) h += 360;
    const k = Math.round(h / 30) % 12, o = bk[k] || (bk[k] = { n: 0, r: 0, g: 0, b: 0 }), w = s * mx;
    o.n += w; o.r += d[i] * w; o.g += d[i + 1] * w; o.b += d[i + 2] * w;
  }
  return Object.values(bk).sort((p, q) => q.n - p.n).slice(0, 3).map((o) => toHex([o.r / o.n, o.g / o.n, o.b / o.n]));
}

// ---- Store page tokens -----------------------------------------------------------------------------------------
export interface Tokens {
  dark: boolean;
  bg: Hex; ink: Hex; accent: Hex; onAccent: Hex; surface: Hex; line: Hex;
  muted: Hex; // secondary text, ≥ 4.5:1 on bg and on surface
  accentText: Hex; // accent when used as text (links, highlighted prices), ≥ 4.5:1 on bg
  raised: Hex; // sheets, dialogs, the basket panel
  success: Hex; successBg: Hex; danger: Hex; dangerBg: Hex; warn: Hex; warnBg: Hex;
  focus: Hex; scrim: string;
  font: string; headFont: string; fontQuery: string; headWeight: number; fontName: string;
  r: (typeof CORNERS)[CornerKey];
}
export function tokens(b: Branding): Tokens {
  const [bg, ink, accent] = resolveColors(b); const d = DERIVE(bg, ink, accent); const dark = lum(bg) < 0.35;
  const raised = dark ? mix(ink, bg, 0.1) : (lum(bg) > 0.95 ? "#FFFFFF" as Hex : mix("#FFFFFF", bg, 0.6));
  const muted = fit(fit(d.muted, bg, 4.5), d.surface, 4.5);
  const tint = (c: Hex) => mix(c, bg, dark ? 0.18 : 0.12);
  // Status colours pass 4.5:1 on the page and on their own tinted chip ("✓ Done", "You've got free delivery").
  const sem = (light: Hex, darkC: Hex) => { let c = fit(dark ? darkC : light, bg, 4.5); for (let i = 0; i < 8 && ratio(c, tint(c)) < 4.5; i++) c = fit(c, tint(c), 4.5); return c; };
  const success = sem("#1F7A4D", "#7FD1A0"), danger = sem("#C2300B", "#FF8A70"), warn = sem("#7A5300", "#FFC52E");
  const th = themeOf(b), f = FONTS[th ? th.font : b.font], corners = b.corners || (th ? th.corners : "soft");
  return {
    dark, bg, ink, accent, onAccent: d.onAccent, surface: d.surface, line: d.line, muted,
    accentText: fit(accent, bg, 4.5), raised,
    success, successBg: tint(success), danger, dangerBg: tint(danger), warn, warnBg: tint(warn),
    focus: fit(accent, bg, 3), scrim: dark ? "rgba(0,0,0,.6)" : "rgba(20,17,15,.45)",
    font: f[1], headFont: f[2], fontQuery: f[4], headWeight: f[3], fontName: f[0], r: CORNERS[corners],
  };
}
export function cssVars(t: Tokens): Record<string, string> {
  return {
    "--bg": t.bg, "--ink": t.ink, "--accent": t.accent, "--on-accent": t.onAccent, "--surface": t.surface, "--line": t.line,
    "--muted": t.muted, "--accent-text": t.accentText, "--raised": t.raised,
    "--success": t.success, "--success-bg": t.successBg, "--danger": t.danger, "--danger-bg": t.dangerBg, "--warn": t.warn, "--warn-bg": t.warnBg,
    "--focus": t.focus, "--scrim": t.scrim, "--font": t.font, "--head-font": t.headFont, "--head": String(t.headWeight),
    "--r-card": t.r.card + "px", "--r-img": t.r.img + "px", "--r-btn": t.r.btn + "px", "--r-chip": t.r.chip + "px", "--r-logo": t.r.logo + "px", "--r-field": t.r.field + "px", "--r-sheet": t.r.sheet + "px",
  };
}
// Contrast checks shown in the review lab and used by QA (WCAG AA: 4.5 text, 3 large text and UI).
export function contrastReport(t: Tokens) {
  return [
    ["Text on background", t.ink, t.bg, 4.5], ["Secondary text on background", t.muted, t.bg, 4.5], ["Secondary text on fills", t.muted, t.surface, 4.5],
    ["Button text on accent", t.onAccent, t.accent, 4.5], ["Accent as text", t.accentText, t.bg, 4.5], ["Accent button against background", t.accent, t.bg, 3],
    ["Success text", t.success, t.bg, 4.5], ["Success on its chip", t.success, t.successBg, 4.5], ["Error on its chip", t.danger, t.dangerBg, 4.5], ["Error text", t.danger, t.bg, 4.5], ["Focus ring", t.focus, t.bg, 3], ["Text on sheets", t.ink, t.raised, 4.5],
  ].map(([label, fg, bg, min]) => ({ label: label as string, fg: fg as Hex, bg: bg as Hex, min: min as number, value: ratio(fg as string, bg as string) }));
}
// Free plan: logo only. Every other branding choice falls back to Dinelabs' default look.
export const FREE_LOOK: Omit<Branding, "logoCols" | "header"> = { theme: "custom", custom: { bg: "#FFFFFF", ink: "#14110F", accent: "#14110F" }, layout: "list", font: 0, corners: "soft", cover: false };
export const effectiveBranding = (b: Branding, plan: "free" | "premium"): Branding => (plan === "free" ? { ...b, ...FREE_LOOK } : b);
