// Search and share details of one store page: title, description, share image link and schema.org data.
// Everything comes from what the store already filled in, so new stores need no extra work.
import { createHash } from "node:crypto";
import { DOMAIN } from "@/lib/routes";
import { tr, type Lang, type Store } from "@/data/types";

const clean = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}️‍]/gu, "").replace(/\s+/g, " ").trim();
const NO_ADDRESS = "Address on file";
const web = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);

/** The language of the store page when no ?lang is given. */
export const seoLang = (store: Store): Lang => (store.branch.languages[0] === "ar" ? "ar" : "en");
export const storeUrl = (store: Store) => `${DOMAIN}/${store.slug}`;

/** "Brimm Coffee + Community, Hamra": the brand, plus the branch when the brand has several. */
export function storeLabel(store: Store, lang: Lang): string {
  const brand = clean(tr(store.brandName, lang)), branch = clean(tr(store.branch.name, lang));
  if ((store.branches?.length || 1) < 2 || !branch || branch === brand) return brand;
  if (branch.toLowerCase().includes(brand.toLowerCase())) return branch;
  return brand + (lang === "ar" ? "، " : ", ") + branch;
}

export const storeAddress = (store: Store, lang: Lang) => {
  const a = clean(tr(store.branch.address, lang));
  return a === NO_ADDRESS ? "" : a;
};

/** The order types the store takes, in words. */
export function orderTypes(store: Store, lang: Lang): string {
  const b = store.branch, ar = lang === "ar";
  const on = [b.pickup.on && (ar ? "للاستلام" : "pickup"), b.delivery.on && (ar ? "للتوصيل" : "delivery"), b.dinein.on && (ar ? "من الطاولة" : "dine-in")].filter(Boolean) as string[];
  if (ar) return on.join(" أو ");
  return on.length > 2 ? on.slice(0, -1).join(", ") + " or " + on[on.length - 1] : on.join(" or ");
}

const shownCategories = (store: Store) => store.categories.filter((c) => !c.hidden && store.products.some((p) => p.cats.includes(c.id)));

export function storeSeo(store: Store) {
  const lang = seoLang(store), ar = lang === "ar";
  const label = storeLabel(store, lang), address = storeAddress(store, lang), types = orderTypes(store, lang);
  const cats = shownCategories(store).map((c) => clean(tr(c.name, lang))).filter(Boolean).slice(0, 3);
  const title = ar ? `${label} | المنيو والطلب أونلاين` : `${label} | Menu & Online Ordering`;
  const parts = ar
    ? [`شاهد منيو ${label} واطلب أونلاين${types ? " " + types : ""}.`, address ? address + "." : "", cats.length ? cats.join("، ") + " والمزيد." : "", "بدون تحميل تطبيق."]
    : [`See the ${label} menu and order online${types ? " for " + types : ""}.`, address ? address + "." : "", cats.length ? cats.join(", ") + " and more." : "", "No app to download."];
  // Search results cut descriptions at about 160 characters: keep only whole sentences that fit.
  const description = parts.filter(Boolean).reduce((s, p) => (!s ? p : s.length + p.length + 1 <= 160 ? s + " " + p : s), "");
  return { lang, label, title, description, url: storeUrl(store), image: shareImageUrl(store), hasMenu: store.products.length > 0 };
}

/** Up to four product photos for the share image; popular ones first. */
export const sharePhotos = (store: Store): string[] => {
  const shown = new Set(shownCategories(store).map((c) => c.id));
  const list = store.products.filter((p) => web(p.photo) && p.cats.some((c) => shown.has(c)));
  return [...new Set([...list.filter((p) => p.popular), ...list].map((p) => p.photo as string))].slice(0, 4);
};

/** Changes whenever something on the share image changes, so apps that keep a copy load the new one. */
export function shareVersion(store: Store): string {
  const lang = seoLang(store);
  const seen = [storeLabel(store, lang), storeAddress(store, lang), orderTypes(store, lang), store.logo || "", store.cover || "", sharePhotos(store), store.branding.custom, store.branding.theme];
  return createHash("sha1").update(JSON.stringify(seen)).digest("hex").slice(0, 10);
}
export const shareImageUrl = (store: Store) => `${storeUrl(store)}/share-image?v=${shareVersion(store)}`;

const TYPE: Record<string, string> = { coffee: "CafeOrCoffeeShop", bakery: "Bakery", bar: "BarOrPub", grocery: "GroceryStore", dessert: "FoodEstablishment" };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** schema.org data of the store page: the place, its hours and its menu. */
export function storeJsonLd(store: Store) {
  const { lang, label, description, url, image, hasMenu } = storeSeo(store);
  const b = store.branch, type = TYPE[store.businessType] || "Restaurant", address = storeAddress(store, lang);
  const food = type !== "GroceryStore";
  const sections = shownCategories(store).map((c) => ({
    "@type": "MenuSection", name: clean(tr(c.name, lang)),
    hasMenuItem: store.products.filter((p) => p.cats[0] === c.id).map((p) => ({
      "@type": "MenuItem", name: clean(tr(p.name, lang)),
      ...(tr(p.desc, lang) ? { description: clean(tr(p.desc, lang)) } : {}),
      ...(web(p.photo) ? { image: p.photo } : {}),
      ...(p.price > 0 ? { offers: { "@type": "Offer", price: p.price.toFixed(b.currency.decimals), priceCurrency: b.currency.code } } : {}),
    })),
  })).filter((s) => s.hasMenuItem.length);
  return {
    "@context": "https://schema.org", "@type": type, "@id": url + "#store", name: label, description, url, image: [image],
    ...(web(store.logo) ? { logo: store.logo } : {}),
    ...(b.phone ? { telephone: b.phone } : {}),
    ...(address ? { address: { "@type": "PostalAddress", streetAddress: address, addressCountry: b.country } } : {}),
    ...(b.pinned ? { geo: { "@type": "GeoCoordinates", latitude: b.lat, longitude: b.lng } } : {}),
    openingHoursSpecification: b.hours.flatMap((h, i) => (h.open ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: DAYS[i], opens: h.from, closes: h.to }] : [])),
    ...([b.instagram, b.facebook, b.tiktok].some(web) ? { sameAs: [b.instagram, b.facebook, b.tiktok].filter(web) } : {}),
    ...(food && hasMenu ? { hasMenu: { "@type": "Menu", name: label, url, hasMenuSection: sections } } : {}),
    potentialAction: { "@type": "OrderAction", target: url },
  };
}
