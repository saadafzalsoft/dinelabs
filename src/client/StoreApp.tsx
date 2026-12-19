"use client";
// The store page in the browser: owns the basket (kept on the device), the chosen branch, language and the order,
// and moves between menu → checkout → order status with real URLs. Everything device-specific is read after the
// first render, so the server-rendered HTML and the browser's first render match.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { presetOf, type Lang, type OrderType, type Store } from "@/data/types";
import { StorePage, type Extras, type Line, type PlacedOrder, type View } from "@/store/StorePage";
import { NO_EXTRAS } from "@/store/ctx";
import { FINAL, loadBasket, loadOrders, saveBasket, saveOrder } from "@/store/saved";
import { effectiveBranding, tokens } from "@/theme/engine";

/** The server shows an order's address and phone only to the store; the customer's own copy on this device keeps them. */
function withLocal(slug: string, x: PlacedOrder): PlacedOrder {
  const mine = loadOrders(slug).find((o) => o.id === x.id);
  if (!mine) return x;
  return { ...x, customer: mine.customer?.phone ? mine.customer : x.customer, address: mine.address?.street ? mine.address : x.address };
}
import { applyDoc, type BrandingDoc } from "@/branding/doc";
import { loadAutoTranslate } from "@/store/autoTranslate";

const LANG_KEY = "dinelabs.lang";
const wall = (s: string) => new Date(s); // "YYYY-MM-DDTHH:mm:ss" without a zone = the store's wall clock, read locally

export function StoreApp({ store: base0, view, orderId, table, now0, lang0, preview = false, embed = false }: {
  store: Store; view: View; orderId?: string; table?: number; now0: string; lang0: Lang; preview?: boolean; embed?: boolean;
}) {
  // Manager's phone preview sends each Branding change as a message, so the preview updates as the owner edits.
  const [live, setLive] = useState<BrandingDoc | null>(null);
  const base = useMemo(() => (live ? applyDoc(base0, live) : base0), [base0, live]);
  const router = useRouter();
  const slug = base.slug;
  const [ready, setReady] = useState(false);
  const [lang, setLangS] = useState<Lang>(lang0);
  const [allLines, setLines] = useState<Line[]>([]);
  // An item the store has since taken off its menu leaves the basket. It can't be shown or removed by hand, so it must
  // not block checkout either. Sold-out items are still on the menu: those stay, with a Remove button.
  const lines = useMemo(() => allLines.filter((l) => base.products.some((p) => p.id === l.id)), [allLines, base.products]);
  const [type, setType] = useState<OrderType>(presetOf(base.businessType) === "coffee" ? "pickup" : "delivery");
  const [area, setArea] = useState<string | undefined>();
  const [extras, setExtras] = useState<Extras>(NO_EXTRAS);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [placed, setPlaced] = useState<PlacedOrder | null>(null);
  const [now, setNow] = useState(() => wall(now0));
  const lastPlaced = useRef<PlacedOrder | null>(null);

  useEffect(() => {
    if (!embed) return;
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== "dl-branding") return;
      if (e.data.doc) setLive(e.data.doc as BrandingDoc);
      if (e.data.lang === "en" || e.data.lang === "ar") setLangS(e.data.lang);
    };
    addEventListener("message", on);
    parent.postMessage({ type: "dl-preview-ready" }, location.origin);
    return () => removeEventListener("message", on);
  }, [embed]);
  // A new font chosen in Manager's preview: load it.
  useEffect(() => {
    if (!live) return;
    const href = `https://fonts.googleapis.com/css2?family=${tokens(effectiveBranding(base.branding, base.branch.plan)).fontQuery}&display=swap`;
    let el = document.getElementById("dl-preview-font") as HTMLLinkElement | null;
    if (!el) { el = document.createElement("link"); el.id = "dl-preview-font"; el.rel = "stylesheet"; document.head.appendChild(el); }
    if (el.href !== href) el.href = href;
  }, [live, base]);

  // After the first render: what this device remembers.
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      const s = preview ? null : loadBasket(slug); // the preview never touches the owner's own basket
      if (s) { setLines(s.lines); setType(s.type); setArea(s.area); setExtras(s.extras); }
      try { const l = localStorage.getItem(LANG_KEY); if (l === "en" || l === "ar") setLangS(l); setBranchId(localStorage.getItem("dinelabs.branch." + slug)); } catch { /* not available */ }
      // Another of the store's languages chosen on this device: the English page, translated by Google.
      if (!embed && !preview && loadAutoTranslate(slug, base.branch.languages)) setLangS("en");
      setReady(true);
    });
    return () => { active = false; };
  }, [slug, preview]);
  useEffect(() => { if (ready && !preview) saveBasket(slug, { lines, type, area, extras }); }, [ready, preview, slug, lines, type, area, extras]);
  // Keep the store's wall clock ticking: the server sent the store's local time (its own timezone), so carry that offset forward.
  useEffect(() => { const off = wall(now0).getTime() - Date.now(); const id = setInterval(() => setNow(new Date(Date.now() + off)), 30000); return () => clearInterval(id); }, [now0]);
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = lang === "ar" ? "rtl" : "ltr"; }, [lang]);

  // Orders still in progress on this device (up to 3 at once): keep their status fresh on every page, so the
  // menu knows when one finishes and a new order can be placed.
  useEffect(() => {
    if (view === "placed" || !ready) return;
    const ids = loadOrders(slug).filter((o) => !FINAL.includes(o.status) && Date.now() - o.at < 12 * 36e5).map((o) => o.id);
    if (!ids.length) return;
    let stop = false;
    const later = () => { if (stop) return; if (document.hidden) document.addEventListener("visibilitychange", later, { once: true }); else pull(); };
    const pull = async () => {
      let still = 0;
      for (const id of ids) {
        try {
          const r = await fetch(`/api/orders/${id}`, { cache: "no-store" });
          if (r.ok) { const x = withLocal(slug, (await r.json()) as PlacedOrder); if (stop) return; saveOrder(x); if (id === ids[0]) setPlaced(x); if (!FINAL.includes(x.status)) still++; }
          else still++;
        } catch { still++; /* offline */ }
      }
      if (!stop && still) setTimeout(later, 20000);
    };
    pull();
    return () => { stop = true; };
  }, [view, ready, slug]);

  // The order on the status page: from the server, refreshed every 10 s until it's finished.
  useEffect(() => {
    if (view !== "placed" || !orderId) return;
    let stop = false;
    Promise.resolve().then(() => {
      if (stop) return;
      const local = loadOrders(slug).find((o) => o.id === orderId);
      if (local) setPlaced(local);
    });
    const later = () => { if (stop) return; if (document.hidden) document.addEventListener("visibilitychange", later, { once: true }); else pull(); };
    const pull = async () => {
      try { const r = await fetch(`/api/orders/${orderId}`, { cache: "no-store" }); if (r.ok) { const o = withLocal(slug, (await r.json()) as PlacedOrder); if (!stop) { setPlaced(o); saveOrder(o); if (FINAL.includes(o.status)) return; } } } catch { /* offline: keep what we have */ }
      if (!stop) setTimeout(later, 12000);
    };
    pull();
    return () => { stop = true; };
  }, [view, orderId, slug]);

  const multi = (base.branches?.length || 0) > 1, fixed = !!table;
  const store = useMemo(() => { const b = !fixed && branchId ? base.branches?.find((x) => x.id === branchId) : undefined; return b ? { ...base, branch: b } : base; }, [base, branchId, fixed]);
  const setBranch = (id: string) => { setBranchId(id); try { localStorage.setItem("dinelabs.branch." + slug, id); } catch { /* not available */ } };
  const setLang = (l: Lang) => { setLangS(l); try { localStorage.setItem(LANG_KEY, l); } catch { /* not available */ } };
  const q = table ? `?table=${table}` : preview ? `?preview=draft${embed ? "&embed=1" : ""}` : "";
  const setView = (v: View) => {
    const id = lastPlaced.current?.id || placed?.id;
    router.push(v === "checkout" ? `/${slug}/checkout${q}` : v === "placed" && id ? `/${slug}/order/${id}${q}` : `/${slug}${q}`);
  };
  const send = async (o: PlacedOrder) => {
    const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
    if (!r.ok) { const e = (await r.json().catch(() => ({}))) as { error?: string }; throw new Error(e.error === "order_open" || e.error === "store_closed" ? e.error : "order_failed_" + r.status); }
    const saved = (await r.json().catch(() => null)) as PlacedOrder | null;
    return saved?.number; // given by the server, so the customer and the store see the same one
  };

  return (
    <div style={embed ? { ["--safe-top" as string]: "44px" } : undefined}>
    <StorePage store={store} branding={store.branding} lang={lang} setLang={setLang} now={now} table={table}
      lines={lines} setLines={setLines} type={type} setType={setType} areaId={area} setArea={setArea}
      extras={extras} setExtras={setExtras} view={view} setView={setView} placed={placed}
      onPlaced={(o) => { lastPlaced.current = o; setPlaced(o); }} send={send}
      setBranch={multi && !fixed ? setBranch : undefined} chooseBranch={ready && multi && !fixed && !branchId && !preview} />
    </div>);
}
