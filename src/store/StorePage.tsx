import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { cssVars, effectiveBranding, themeOf, tokens, type Branding } from "../theme/engine";
import { money, presetOf, tr, type Lang, type OrderType, type Product, type Store } from "../data/types";
import { areaAt, needsSpot, openState, orderTypes, zoneFor, type Spot } from "../data/logic";
import { t } from "../ui/strings";
import { C, useC, type Ctx, type Extras, type LastOrder, type Panel } from "./ctx";
import { scrollerOf } from "./scroll";
import { keyOf, mkLine, summary, unitPrice, type Line } from "./lines";
import { Header } from "./Header";
import { Menu } from "./Menu";
import { BasketBar, BasketPanel, BasketSheet, useTotals } from "./Basket";
import { Checkout, type CheckoutData } from "./Checkout";
import { ActiveOrder, SendOverlay, StatusPage } from "./Status";
import { FINAL, loadCustomer, loadOrders, saveCustomer, saveOrder, type PlacedOrder } from "./saved";
import { NO_EXTRAS } from "./ctx";
import { DAYS_AR, DAYS_EN } from "../data/logic";
import { AreaSheet, BranchSheet, InfoSheet, LangSheet } from "./Panels";
import { ItemSheet } from "./ItemSheet";
import "./ui.css";
import "./screens.css";

export type { Line, Extras, LastOrder, PlacedOrder };
export type View = "menu" | "checkout" | "placed";
export interface StorePageProps {
  store: Store; branding: Branding; lang: Lang; setLang: (l: Lang) => void; now: Date; table?: number; loading?: boolean;
  /** Basket, order type and area are owned by the parent so several frames (phone, desktop) share them. */
  lines: Line[]; setLines: (f: (l: Line[]) => Line[]) => void; type: OrderType; setType: (t: OrderType) => void; areaId?: string; setArea: (id: string) => void;
  extras: Extras; setExtras: (f: (e: Extras) => Extras) => void; lastOrder?: LastOrder;
  /** Menu → checkout → placed. Owned by the parent (the URL on the live site). */
  view: View; setView: (v: View) => void; placed?: PlacedOrder | null; onPlaced: (o: PlacedOrder) => void;
  /** Sends the order (milestone 8: to Manager). Rejects when it couldn't be sent. Defaults to a short wait. */
  /** Resolves to the order number the server gave. */
  send?: (o: PlacedOrder) => Promise<string | undefined>;
  /** Location for "Add my current location" when the browser can't give one (review frames). */
  geo?: () => Promise<{ lat: number; lng: number }>;
  exit?: () => void;
  /** Brands with several branches: switch branch; and whether to ask first (brand link, nothing remembered yet). */
  setBranch?: (id: string) => void; chooseBranch?: boolean;
}

export function StorePage(p: StorePageProps) {
  const { store, lang, now, table, lines, setLines, type, setType } = p;
  const b = store.branch;
  const br = useMemo(() => effectiveBranding(p.branding, b.plan), [p.branding, b.plan]);
  const tk = useMemo(() => tokens(br), [br]);
  const [panel, setPanelS] = useState<Panel>(null);
  // Choosing the area (or branch) from the basket brings the customer back to the basket afterwards.
  const from = useRef<Panel>(null);
  const setPanel = (x: Panel) => { if (x) from.current = panel === "basket" ? "basket" : null; setPanelS(x); };
  const back = () => { const f = from.current; from.current = null; setPanelS(f); };
  const [item, setItem] = useState<{ p: Product; edit?: Line } | null>(null); const [itemOpen, setItemOpen] = useState(false);
  const [said, setSaid] = useState(""); // screen-reader announcement
  const [toast, setToast] = useState<{ msg: string; undo?: () => void; label?: string; n: number } | null>(null);
  const linesRef = useRef(lines);
  useEffect(() => { linesRef.current = lines; }, [lines]);
  const root = useRef<HTMLDivElement>(null);
  // --vh: the visible height (window, or the review frame), so the desktop basket panel can scroll inside itself.
  const [vh, setVh] = useState(800);
  useEffect(() => { const el = root.current; if (!el) return; const sc = scrollerOf(el);
    const on = () => setVh(sc ? sc.clientHeight : window.innerHeight); on(); addEventListener("resize", on); return () => removeEventListener("resize", on); }, []);
  useEffect(() => { if (!toast) return; const id = setTimeout(() => setToast(null), toast.undo ? 5000 : 3200); return () => clearTimeout(id); }, [toast]);
  const notify = (msg: string, undo?: () => void, label?: string) => setToast((x) => ({ msg, undo, label, n: (x?.n || 0) + 1 }));
  // Removing a line can be undone for a few seconds; it goes back where it was.
  const removeWithUndo = (key: string) => {
    const i = lines.findIndex((l) => l.key === key), l = lines[i]; if (!l) return;
    const pr = store.products.find((x) => x.id === l.id);
    setLines((ls) => ls.filter((x) => x.key !== key));
    notify(t(lang, "removed", { x: pr ? tr(pr.name, lang) : "" }), () => setLines((ls) => (ls.some((x) => x.key === key) ? ls : [...ls.slice(0, i), l, ...ls.slice(i)])));
  };
  const os = openState(b, now);
  // A type the store doesn't offer (e.g. delivery on the Free plan) falls back to the first one it does.
  // The order type: the customer's choice at checkout, or the first one that's taking orders right now.
  const avail = orderTypes(b), live = avail.filter((x) => !x.paused);
  const pick = avail.some((x) => x.type === type && !x.paused) ? type : (live[0] || avail[0])?.type || "pickup";
  const eType: OrderType = table ? "dinein" : pick;
  // Where there's no area list (freeArea) the single delivery area is always the one; the customer types theirs at checkout.
  // Stores with distance rings and no area list measure from the customer's spot (location or picked address).
  const [spot, setSpot] = useState<Spot | null>(null);
  const area = areaAt(b, b.delivery.areas.find((a) => a.id === p.areaId) || (b.delivery.freeArea ? b.delivery.areas[0] : undefined), spot);
  const zone = area && !(needsSpot(b) && !spot) ? zoneFor(b, area) : null;
  const paused = !table && avail.length > 0 && !live.length;
  // A table's QR code where dine-in isn't on (switched off, paused, or not on the Free plan): say so on the menu,
  // instead of letting the customer fill a basket the server then refuses at the last step.
  const dineType = avail.find((x) => x.type === "dinein");
  const tableOff = !!table && (!dineType || dineType.paused);
  const canOrder = os.kind === "open" && !paused && !tableOff;
  const ar = lang === "ar";
  const blocked = canOrder ? null
    : os.kind === "closed" ? t(lang, "closedBar", { w: os.when === "today" ? (ar ? "اليوم" : "today") : os.when === "tomorrow" ? (ar ? "غداً" : "tomorrow") : "", t: os.opensAt })
    : tableOff ? t(lang, "tableOffBar")
    : t(lang, "pausedBar");

  // Order again: the last order placed on this device, else what the parent passes (the review page's returning customer).
  // Orders on this device are read after the first render, so a server-rendered page and the browser agree.
  const [stored, setStored] = useState<PlacedOrder | null>(null); const [mine, setMine] = useState<PlacedOrder[]>([]);
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) { const all = loadOrders(store.slug); setStored(all[0] || null); setMine(all); }
    });
    return () => { active = false; };
    // Re-read on the clock's 30 s tick too: an older order finishing frees a slot for a new one.
  }, [store.slug, p.placed, now]);
  const lastOrder = useMemo<LastOrder | undefined>(() => {
    const o = stored; if (!o) return p.lastOrder;
    const d = new Date(o.at), days = (now.getTime() - o.at) / 864e5;
    const when = days < 1 && d.getDate() === now.getDate() ? t(lang, "today") : (ar ? DAYS_AR : DAYS_EN)[(d.getDay() + 6) % 7];
    return { lines: o.lines, when };
  }, [stored, p.lastOrder, lang, now, ar]);
  // The latest order on this device: shown on the status page, and as a bar on the menu while it's still open (12 h).
  const current = p.placed || stored;
  const inProgress = (o: PlacedOrder) => !FINAL.includes(o.status) && now.getTime() - o.at < 12 * 36e5;
  const open = current && inProgress(current) ? current : null;
  // Orders still in progress from this device (the one just placed may not be saved yet).
  // Every order still in progress from this device, newest first (the one just placed may not be saved yet).
  const openList = [...(open ? [open] : []), ...mine.filter((o) => inProgress(o) && o.id !== open?.id)].sort((a, b) => b.at - a.at);
  const openCount = openList.length;
  // Open one order's status page: it becomes "the" placed order, so the URL and the page follow it.
  const viewOrder = (o: PlacedOrder) => { p.onPlaced(o); p.setView("placed"); };
  // Back to the top whenever the view changes.
  useEffect(() => { const el = root.current; if (!el) return; const sc = scrollerOf(el); (sc || window).scrollTo({ top: 0 }); }, [p.view]);
  // Adding is confirmed where you look: the + turns into the quantity and the basket count and total update.
  const added = (pr: Product, _from?: Element | null) => { setSaid(t(lang, "added") + ": " + tr(pr.name, lang) + " "); };
  const ctx: Ctx = {
    store, br, tk, lang, ar, preset: presetOf(store.businessType), os, type: eType, area, zone, spot, setSpot, canOrder, table, tableOff, blocked,
    m: (v) => money(v, b.currency, lang), lines,
    qtyOf: (id) => +lines.filter((l) => l.id === id).reduce((s, l) => s + l.qty, 0).toFixed(2),
    change: (pr, d, from) => {
      const key = keyOf(pr.id);
      setLines((ls) => {
        const cur = ls.find((l) => l.key === key)?.qty || 0, q = Math.max(0, cur + d);
        return q ? (cur ? ls.map((l) => (l.key === key ? { ...l, qty: q } : l)) : [...ls, mkLine(pr.id, q)]) : ls.filter((l) => l.key !== key);
      });
      if (d > 0) added(pr, from);
    },
    step: (key, d) => { const l = lines.find((x) => x.key === key); if (!l) return; const q = l.qty + d;
      if (q <= 0) removeWithUndo(key); else setLines((ls) => ls.map((x) => (x.key === key ? { ...x, qty: q } : x))); },
    save: (l, replaces, from) => {
      setLines((ls) => {
        const rest = replaces ? ls.filter((x) => x.key !== replaces) : ls;
        const same = rest.find((x) => x.key === l.key);
        if (!same) { // keep the edited line where it was
          if (replaces) { const i = ls.findIndex((x) => x.key === replaces); const out = [...rest]; out.splice(Math.max(0, i), 0, l); return out; }
          return [...rest, l];
        }
        return rest.map((x) => (x.key === l.key ? { ...x, qty: +(x.qty + l.qty).toFixed(2) } : x));
      });
      const pr = store.products.find((x) => x.id === l.id)!;
      if (!replaces) added(pr, from); else setSaid(t(lang, "updated"));
    },
    remove: removeWithUndo,
    extras: p.extras, setExtras: p.setExtras, lastOrder, setType, notify,
    addAll: (ls) => {
      const ok = ls.filter((l) => { const x = store.products.find((y) => y.id === l.id); return x && !x.stock; });
      if (!ok.length) return;
      setLines((cur) => { let out = [...cur]; for (const l of ok) { const same = out.find((x) => x.key === l.key); out = same ? out.map((x) => (x.key === l.key ? { ...x, qty: +(x.qty + l.qty).toFixed(2) } : x)) : [...out, { ...l }]; } return out; });
    },
    editKey: (key) => { const l = linesRef.current.find((x) => x.key === key); const pr = l && store.products.find((x) => x.id === l.id); if (l && pr) { setItem({ p: pr, edit: l }); setItemOpen(true); } },
    orderAgain: () => {
      const lo = p.lastOrder?.lines || [], ok = lo.filter((l) => { const x = store.products.find((y) => y.id === l.id); return x && !x.stock; });
      const gone = lo.filter((l) => !ok.includes(l)).map((l) => tr(store.products.find((y) => y.id === l.id)?.name, lang)).filter(Boolean);
      setLines(() => ok.map((l) => ({ ...l })));
      notify(gone.length ? t(lang, "againSkipped", { x: gone.join(", ") }) : t(lang, "againAdded"));
    },
    checkout: () => { setPanel(null); p.setView("checkout"); },
    setArea: p.setArea, exit: p.exit, setBranch: p.setBranch, geo: p.geo,
    openItem: (pr, edit) => { setItem({ p: pr, edit }); setItemOpen(true); },
    unitLine: (pr) => (pr.unit?.size ? tr(pr.unit.size, lang) : ""),
    stockLine: (pr) => (!pr.stock ? "" : pr.stock.until === "time" && pr.stock.at ? t(lang, "backAt", { t: pr.stock.at }) : t(lang, "soldOutToday")),
    open: setPanel,
    openOrder: open, openCount, track: () => { setPanel(null); p.setView("placed"); },
  };
  return (
    <C.Provider value={ctx}>
      <div className="sp" ref={root} dir={ar ? "rtl" : "ltr"} lang={lang} data-look={themeOf(br)?.id || "custom"} style={{ ...(cssVars(tk) as CSSProperties), ["--vh" as string]: vh + "px" }}>
        {p.view === "checkout" && lines.length ? (
          <main className="wrap co-wrap"><Place {...p} root={root} back={() => { p.setView("menu"); if ((root.current?.offsetWidth || 0) < 1024) setPanel("basket"); }} /></main>
        ) : p.view === "placed" && current ? (
          <main className="wrap os-wrap"><StatusPage o={current} back={() => p.setView("menu")} again={() => { ctx.orderAgain(); p.setView("menu"); }} /></main>
        ) : <>
          <a className="skip" href="#menu" onClick={(e) => { e.preventDefault(); const el = document.getElementById("menu"); el?.focus(); el?.scrollIntoView(); }}>{t(lang, "skipMenu")}</a>
          <Header />
          {openList.length ? <div className="wrap os-bars">{openList.filter((o) => o.id).map((o) => <ActiveOrder key={o.id} o={o} open={() => viewOrder(o)} />)}</div> : null}
          <main className="wrap" id="menu" tabIndex={-1}>
            <div className="page">
              <Menu loading={p.loading} />
              <aside className="page-side" aria-label={t(lang, "basket")}><BasketPanel /></aside>
            </div>
          </main>
          <BasketBar />
        </>}
        <BasketSheet open={panel === "basket"} onClose={() => setPanel(null)} />
        <AreaSheet open={panel === "area"} onClose={back} setArea={p.setArea} />
        <BranchSheet open={panel === "branch" || !!p.chooseBranch} first={p.chooseBranch} onClose={p.chooseBranch ? () => {} : back} />
        <InfoSheet open={panel === "info"} onClose={() => setPanel(null)} />
        <LangSheet open={panel === "lang"} onClose={() => setPanel(null)} setLang={p.setLang} />
        {item ? <ItemSheet key={item.p.id + (item.edit?.key || "")} open={itemOpen} p={item.p} edit={item.edit} onClose={() => setItemOpen(false)} /> : null}
        <p className="sr" aria-live="polite">{said}</p>
        {toast ? <div className="toast" key={toast.n} role="status"><span>{toast.msg}</span>{toast.undo ? <button onClick={() => { toast.undo!(); setToast(null); }}>{toast.label || t(lang, "undo")}</button> : null}</div> : null}
      </div>
    </C.Provider>);
}

/** Checkout plus what happens on Place order: send, then remember the customer and the order on this device. */
function Place(p: StorePageProps & { root: React.RefObject<HTMLDivElement | null>; back: () => void }) {
  const tot = useTotals();
  const [phase, setPhase] = useState<"sending" | "done" | null>(null);
  const { store, lines, table, extras } = p;
  // The order type the checkout shows (e.g. pickup when delivery is off), not the raw default the page started with.
  const { type } = useC();
  const place = async (d: CheckoutData) => {
    const o: PlacedOrder = {
      id: "o" + Date.now().toString(36), number: "", store: store.slug,
      type: table ? "dinein" : type, table, customer: table ? { name: `Table ${table}`, phone: "" } : { name: d.name, phone: d.cc + " " + d.phone }, address: d.address, note: d.note || undefined, payWith: d.payWith, paymentMethod: d.card ? "card_store" : "cash",
      lines, extras, totals: { subtotal: tot.subtotal, discount: tot.discount, fee: tot.fee, tip: tot.tip, total: tot.total }, at: Date.now(), status: "sent",
      storeName: store.brandName.en, areaName: d.address ? d.address.areaText || store.branch.delivery.areas.find((a) => a.id === d.address!.area)?.name.en : undefined,
      items: lines.map((l) => { const pr = store.products.find((x) => x.id === l.id)!; const s = summary(store, l, "en");
        return { qty: l.qty, name: pr.name.en, price: unitPrice(store, pr, l.opts), opts: s ? s.split(" · ") : [], note: l.note }; }),
    };
    setPhase("sending");
    try { if (p.send) o.number = (await p.send(o)) || ""; else await new Promise((r) => setTimeout(r, 900)); } catch (e) { setPhase(null); throw e; }
    const c = loadCustomer(), addrs = c?.addresses || [];
    let next = addrs;
    if (d.address && d.saveAddr) next = [d.address, ...addrs.filter((a) => !(a.area === d.address!.area && a.street === d.address!.street && a.building === d.address!.building))].slice(0, 5);
    else if (d.address) next = addrs.map((a) => (a.id === d.address!.id ? d.address! : a));
    if (!table) saveCustomer({ name: d.name, cc: d.cc, phone: d.phone || c?.phone || "", addresses: next }); // table orders ask for nothing, so nothing is remembered
    saveOrder(o);
    // Confirmed: the check animation plays, then the status page takes over.
    setPhase("done");
    await new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? 700 : 1700));
    p.setLines(() => []); p.setExtras((e) => ({ ...NO_EXTRAS, oos: e.oos }));
    p.onPlaced(o); p.setView("placed");
    void extras;
  };
  return <><Checkout place={place} back={p.back} geo={p.geo} />{phase ? <SendOverlay phase={phase} photos={[...new Set(lines.map((l) => store.products.find((x) => x.id === l.id)?.photo).filter((x): x is string => !!x))]} /> : null}</>;
}
