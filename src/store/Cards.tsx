import { useState } from "react";
import { Flame, Leaf, Plus, Sparkles, Utensils } from "lucide-react";
import { tr, type Product } from "../data/types";
import { t } from "../ui/strings";
import { useBumps, useC } from "./ctx";
import { OffTag } from "./Offers";
import { defaults, hasChoices, missing, mkLine, summary } from "./lines";

const LAB: Record<string, [string, string]> = { Spicy: ["Spicy", "حار"], Vegetarian: ["Vegetarian", "نباتي"], Vegan: ["Vegan", "نباتي صرف"], Meat: ["Meat", "لحوم"], New: ["New", "جديد"], "Chef's pick": ["Chef's pick", "اختيار الشيف"] };

/** Photos fade in once they've loaded instead of popping in (already-cached photos show at once). */
export function Img({ src, lazy, w, h, cls }: { src: string; lazy?: boolean; w?: number; h?: number; cls?: string }) {
  const [ok, setOk] = useState(false);
  return <img className={"fi" + (ok ? " ok" : "") + (cls ? " " + cls : "")} src={src} alt="" width={w} height={h} loading={lazy ? "lazy" : "eager"} decoding="async"
    ref={(el) => { if (el && el.complete && el.naturalWidth && !ok) setOk(true); }} onLoad={() => setOk(true)} />;
}

/** Round + ; shows the quantity once the item is in the basket. Hidden when the store can't take orders. */
export function AddCtl({ p }: { p: Product }) {
  const { canOrder, qtyOf, change, lang, store, openItem, preset, save, notify, editKey } = useC();
  const q = qtyOf(p.id), hits = useBumps(q);
  if (!canOrder || p.stock) return null;
  const choices = hasChoices(store, p);
  return (
    <button className={"add" + (q ? " on" : "")} aria-label={`${t(lang, "add")} ${tr(p.name, lang)}${q ? ` (${t(lang, "inBasket", { n: q })})` : ""}`} onClick={(e) => {
      e.stopPropagation();
      if (!choices) { change(p, 1, e.currentTarget); return; }
      // Coffee shops: + adds the drink the usual way (owner's defaults) and offers Change; restaurants open the sheet.
      const d = defaults(store, p);
      if (preset === "coffee" && !missing(store, p, d).length) {
        const l = mkLine(p.id, 1, d); save(l, undefined, e.currentTarget);
        const s = summary(store, l, lang); notify(t(lang, "addedX", { x: tr(p.name, lang) + (s ? " · " + s : "") }), () => editKey(l.key), t(lang, "change"));
      } else openItem(p);
    }}>
      {q > 0 ? <span className={"q" + (hits ? " hit" : "")} key={"q" + q}>{q}</span> : <Plus size={18} strokeWidth={2.6} />}
    </button>);
}
/** At most one quiet label per item (dietary first): more than that is noise on a menu. */
export function Labels({ p, max = 1 }: { p: Product; max?: number }) {
  const { ar } = useC();
  const order = ["Vegan", "Vegetarian", "Spicy", "New", "Chef's pick"];
  const ls = [...p.labels].filter((l) => l !== "Meat").sort((a, b) => order.indexOf(a) - order.indexOf(b)).slice(0, max);
  return <>{ls.map((l) => (
    <span key={l} className={"tag " + (l === "Spicy" ? "hot" : l === "Vegetarian" || l === "Vegan" ? "veg" : "new")}>
      {l === "Spicy" ? <Flame size={12} /> : l === "Vegetarian" || l === "Vegan" ? <Leaf size={12} /> : <Sparkles size={12} />}{LAB[l][ar ? 1 : 0]}</span>))}</>;
}
/** Search: the matching part of a name is marked. */
function Hl({ s, q }: { s: string; q?: string }) {
  const i = q ? s.toLowerCase().indexOf(q) : -1;
  return i < 0 ? <>{s}</> : <>{s.slice(0, i)}<mark>{s.slice(i, i + q!.length)}</mark>{s.slice(i + q!.length)}</>;
}
/** Invisible button over the whole card: tap anywhere to open the item. The + sits above it. */
function Hit({ p }: { p: Product }) {
  const { lang, m, openItem, stockLine } = useC();
  return <button className="hit" aria-label={`${tr(p.name, lang)}, ${m(p.price)}${p.stock ? ", " + stockLine(p) : ""}`} onClick={() => openItem(p)} />;
}
/** A menu item in the store's layout: photo list (photo on the side), photo grid, or text only. */
export function Card({ p, hl, i = 9 }: { p: Product; hl?: string; i?: number }) {
  const { br, lang, m, stockLine } = useC();
  const layout = br.layout, photo = layout !== "text" && p.photo;
  return (
    <article className={["it", layout, p.stock ? "out" : "", photo ? "" : "nophoto"].join(" ")}>
      <Hit p={p} />
      {layout === "grid" && photo ? <div className="it-ph"><Img src={p.photo!} lazy={i > 3} /><AddCtl p={p} /></div> : null}
      <div className="it-tx">
        <h3 className="it-nm two"><Hl s={tr(p.name, lang)} q={hl} /></h3>
        {p.desc && layout !== "grid" ? <p className="it-ds two">{tr(p.desc, lang)}</p> : null}
        <div className="it-meta"><span className="it-pr">{m(p.price)}</span><OffTag p={p} />{p.stock ? <span className="it-so">{stockLine(p)}</span> : <Labels p={p} />}</div>
      </div>
      {layout === "list" && photo ? <div className="it-ph"><Img src={p.photo!} lazy={i > 3} /><AddCtl p={p} /></div> : null}
      {!photo ? <div className="it-end"><AddCtl p={p} /></div> : null}
    </article>);
}
/** Popular: a smaller card in a sideways row. */
export function PopCard({ p, i = 0 }: { p: Product; i?: number }) {
  const { lang, m } = useC();
  return (
    <article className="pc">
      <Hit p={p} />
      <div className="pc-ph">{p.photo ? <Img src={p.photo} w={312} h={224} lazy={i > 2} /> : <span className="pc-no" aria-hidden><Utensils size={26} /></span>}<AddCtl p={p} /></div>
      <h3 className="pc-nm one">{tr(p.name, lang)}</h3>
      <p className="pc-pr">{m(p.price)} <OffTag p={p} /></p>
    </article>);
}
/** Loading placeholders in the store's own colours, shaped like the real layout. */
export function Skeleton() {
  const { br, lang } = useC();
  return (
    <div aria-busy="true" aria-label={t(lang, "loadingMenu")}>
      <div className="sk" style={{ width: 120, height: 22, margin: "28px 0 12px" }} />
      <div className={"items " + br.layout}>
        {Array.from({ length: 6 }, (_, i) => br.layout === "grid"
          ? <div key={i}><div className="sk" style={{ aspectRatio: "1", borderRadius: "var(--r-img)" }} /><div className="sk" style={{ height: 14, width: "70%", marginTop: 10 }} /><div className="sk" style={{ height: 12, width: "40%", marginTop: 8 }} /></div>
          : <div key={i} className="it" style={{ pointerEvents: "none" }}><div className="it-tx"><div className="sk" style={{ height: 15, width: "60%" }} /><div className="sk" style={{ height: 12, width: "90%", marginTop: 8 }} /><div className="sk" style={{ height: 12, width: "35%", marginTop: 12 }} /></div>{br.layout === "list" ? <div className="sk" style={{ width: 96, height: 96, borderRadius: "var(--r-img)", flex: "none" }} /> : null}</div>)}
      </div>
    </div>);
}
