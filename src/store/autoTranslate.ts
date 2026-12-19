// Languages a store adds beyond English and Arabic are shown with Google's free website translator: the page is
// written in English and Google translates what is on screen. The choice is kept on the device (and in Google's own
// "googtrans" cookie, which its script reads), so it stays on while the customer moves to checkout and back.

import { useEffect, useState } from "react";

const key = (slug: string) => "dinelabs.mt." + slug;
const SCRIPT_ID = "dl-gtranslate";

/** The language Google is translating this store into on this device, or null. */
export function autoLang(slug: string): string | null {
  try { return localStorage.getItem(key(slug)); } catch { return null; }
}

function setCookie(value: string, maxAge: number) {
  const host = location.hostname;
  const domains = ["", host, host.includes(".") ? "." + host.split(".").slice(-2).join(".") : ""].filter((d, i, a) => a.indexOf(d) === i);
  for (const d of domains) document.cookie = `googtrans=${value}; path=/; max-age=${maxAge}${d ? `; domain=${d}` : ""}`;
}

/** Translate the page into `to` (a language code such as "tr"): saved, then the page reloads translated. */
export function startAutoTranslate(slug: string, to: string) {
  try { localStorage.setItem(key(slug), to); } catch { /* not available */ }
  setCookie(`/en/${to}`, 60 * 60 * 24 * 365);
  location.reload();
}

/** Back to the store's own English or Arabic. */
export function stopAutoTranslate(slug: string, reload = true) {
  try { localStorage.removeItem(key(slug)); } catch { /* not available */ }
  setCookie("", 0);
  if (reload) location.reload();
}

/** The translated language for this store, read after the first render (the server can't know it). */
export function useAutoLang(slug: string): string | null {
  const [l, setL] = useState<string | null>(null);
  useEffect(() => { setL(autoLang(slug)); }, [slug]);
  return l;
}

/**
 * Google's translator replaces text on the page with its own elements, which React doesn't know about: removing or
 * inserting next to a node Google moved would throw and break the page (often at checkout). Ignore those cases,
 * the usual fix for React pages that are translated in the browser.
 */
function guardDom() {
  const w = window as unknown as { __dlGuard?: boolean };
  if (w.__dlGuard) return;
  w.__dlGuard = true;
  const remove = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child;
    return remove.call(this, child) as T;
  };
  const insert = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(this: Node, node: T, ref: Node | null): T {
    if (ref && ref.parentNode !== this) return node;
    return insert.call(this, node, ref) as T;
  };
}

/**
 * Prices must never be translated: Google turns "$5.00" into "5,00 TL" (Turkish lira). Any short text with a number
 * and a currency is marked "notranslate", now and as new parts of the page appear (checkout, the basket).
 */
const MONEY = /^(?=.*\d)(?=.*(?:[$€£¥₺]|\b[A-Z]{3}\b|ل\.ل|د\.ع|ر\.س|د\.إ)).{1,28}$/u;
function keepPrices() {
  const mark = (root: Node) => {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el && !el.classList.contains("notranslate") && MONEY.test((el.textContent || "").trim())) el.classList.add("notranslate");
    }
  };
  mark(document.body);
  new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach((x) => mark(x)); }).observe(document.body, { childList: true, subtree: true });
}

/** Load Google's translator when one of the store's languages was chosen here; returns that language, or null. */
export function loadAutoTranslate(slug: string, languages: string[]): string | null {
  const to = autoLang(slug);
  if (!to) return null;
  if (!languages.includes(to) || to === "en" || to === "ar") { stopAutoTranslate(slug, false); return null; }
  if (document.getElementById(SCRIPT_ID)) return to;
  setCookie(`/en/${to}`, 60 * 60 * 24 * 365);
  guardDom();
  keepPrices();
  // Google's bar at the top and its hover boxes: hidden, the store's own language button is enough.
  const css = document.createElement("style");
  css.textContent = ".goog-te-banner-frame,.skiptranslate>iframe,#goog-gt-tt,.goog-te-balloon-frame,.VIpgJd-ZVi9od-ORHb-OEVmcd{display:none!important}"
    + "body{top:0!important}font{background:none!important;box-shadow:none!important}#dl-gt{display:none}";
  document.head.appendChild(css);
  const box = document.createElement("div");
  box.id = "dl-gt";
  document.body.appendChild(box);
  (window as unknown as Record<string, unknown>).dlGtInit = () => {
    const g = (window as unknown as { google?: { translate?: { TranslateElement: new (o: object, id: string) => unknown } } }).google;
    if (g?.translate) new g.translate.TranslateElement({ pageLanguage: "en", autoDisplay: false }, "dl-gt");
  };
  const s = document.createElement("script");
  s.id = SCRIPT_ID;
  s.src = "https://translate.google.com/translate_a/element.js?cb=dlGtInit";
  s.async = true;
  document.body.appendChild(s);
  return to;
}
