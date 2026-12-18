import { useEffect, useRef, useState, type ReactNode } from "react";
import { History, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { tr, type Product } from "../data/types";
import { t } from "../ui/strings";
import { useBumps, useC } from "./ctx";
import { hasChoices, linePrice, summary, type Line } from "./lines";
import { needsSpot, promoTotals } from "../data/logic";
import { Sheet } from "./Sheet";
import { useEdgeFade } from "./fade";
import { Img } from "./Cards";
import { Unlock } from "./Offers";

/** How many orders a customer can have in progress at once here (matches the server). */
export const MAX_OPEN = 3;

// ---------------------------------------------------------------------------------------------------------------
// Totals: subtotal, promo, delivery fee (free over the store's threshold), tip, and what still blocks the order.
// The basket shows only the subtotal; checkout adds delivery, promo and tip once the customer has chosen them.
export function useTotals() {
  const { store, type, zone, area, spot, lines, extras, canOrder, blocked, lang, m, openOrder, openCount = 0 } = useC();
  const cur = store.branch.currency;
  const byId = (id: string) => store.products.find((p) => p.id === id);
  // Sold out since it was added, or a chosen option has run out. Those lines don't count towards totals.
  const issue = (l: Line): string | null => {
    const p = byId(l.id); if (!p || p.stock) return t(lang, "soldOutLine");
    for (const g of store.addonGroups) for (const o of l.opts?.[g.id] || []) { const op = g.options.find((x) => x.id === o); if (op && !op.inStock) return t(lang, "optGone", { o: tr(op.name, lang) }); }
    return null;
  };
  const bad = lines.filter(issue), good = lines.filter((l) => !bad.includes(l));
  const subtotal = good.reduce((s, l) => s + linePrice(store, l), 0);
  const count = good.reduce((s, l) => s + l.qty, 0);
  const round = (v: number) => (cur.decimals ? Math.round(v * 100) / 100 : Math.round(v / 1000) * 1000);
  const pt = promoTotals(store.promotions, { sub: subtotal, lines: good.map((l) => ({ id: l.id, total: linePrice(store, l) })), type, code: extras.promo, round });
  const promo = pt.code, promoOk = pt.codeOk, discount = pt.discount, autoPromo = pt.autoPromo;
  const freeOver = store.promotions.find((p) => p.kind === "free_delivery")?.minOrder;
  const delivery = type === "delivery" && !!zone;
  const fee = delivery ? (pt.freeDelivery ? 0 : zone!.fee) : 0;
  const short = delivery ? Math.max(0, zone!.min - subtotal) : 0;
  const tipOn = store.branch.tips.on; // tips are on every plan
  const tip = tipOn && extras.tip ? round((subtotal * extras.tip) / 100) : 0;
  const total = subtotal - discount + fee + tip;
  const noArea = type === "delivery" && !area;
  const noSpot = type === "delivery" && !!area && needsSpot(store.branch) && !spot;
  // Checkout's blockers (closed, sold out, area, minimum); the basket only stops for the first two.
  // Area and distance only matter for delivery: a pickup or table order never waits for a delivery zone.
  // Up to MAX_OPEN orders at once (say a pickup and a dine-in); only the next one waits.
  const busy = openOrder && openCount >= MAX_OPEN ? t(lang, "oneOrder", { n: openCount }) : null;
  const stop = !canOrder ? blocked : busy ? busy : bad.length ? t(lang, "fixLines") : noArea ? t(lang, "areaFirst") : noSpot ? t(lang, "spotFirst") : type === "delivery" && area && !zone ? (store.branch.delivery.freeArea ? t(lang, "outRange", { k: area.km, s: tr(store.brandName, lang), max: Math.max(...store.branch.delivery.zones.map((z) => z.km)) }) : t(lang, "outZone", { a: tr(area.name, lang) })) : short > 0 ? t(lang, "needMore", { v: m(short) }) : null;
  const basketStop = !canOrder ? blocked : busy ? busy : bad.length ? t(lang, "fixLines") : null;
  const zones = store.branch.delivery.zones, minDel = zones.length && type === "delivery" ? Math.min(...zones.map((z) => z.min)) : 0;
  return { busy, byId, subtotal, count, fee, short, freeOver, delivery, discount, promo, promoOk, autoPromo, tip, tipOn, total, issue, bad, stop, basketStop, minDel, round };
}

// ---------------------------------------------------------------------------------------------------------------
function LineRow({ l }: { l: Line }) {
  const { store, lang, m, step, remove, openItem } = useC();
  const { byId, issue } = useTotals();
  const flashes = useBumps(l.qty);
  const p = byId(l.id); if (!p) return null;
  const sum = summary(store, l, lang), last = l.qty <= 1, prob = issue(l), canEdit = !p.stock;
  return (
    <li className={"bl" + (prob ? " bad" : "")}>
      {flashes ? <span className="bl-flash" key={flashes} aria-hidden /> : null}
      {p.photo ? <Img src={p.photo} cls="bl-ph" /> : <span className="bl-ph none" aria-hidden><ShoppingBag size={18} /></span>}
      <div className="bl-tx">
        <b className="two">{tr(p.name, lang)}</b>
        {sum ? <small className="two">{sum}</small> : null}
        {l.note ? <small className="one">“{l.note}”</small> : null}
        {prob ? <small className="bl-err">{prob}</small> : canEdit ? <button className="link bl-ed" onClick={() => openItem(p, l)} aria-label={`${t(lang, "edit")} ${tr(p.name, lang)}`}>{t(lang, "edit")}</button> : null}
      </div>
      <div className="bl-end">
        <span className="bl-pr" key={l.qty}>{m(linePrice(store, l))}</span>
        {prob ? <button className="btn sm sec" onClick={() => remove(l.key)}><Trash2 size={14} />{t(lang, "removeItem")}</button> : (
          <span className="step">
            <button aria-label={`${last ? t(lang, "removeItem") : "−"} ${tr(p.name, lang)}`} onClick={() => step(l.key, -1)}>{last ? <Trash2 size={15} /> : <Minus size={15} />}</button>
            <span className="qn" key={l.qty} aria-live="polite">{l.qty}</span>
            <button aria-label={`+ ${tr(p.name, lang)}`} onClick={() => step(l.key, 1)}><Plus size={15} /></button>
          </span>)}
      </div>
    </li>);
}

/** Items that go with what's in the basket: drinks, sides and sweets from categories it doesn't have yet. */
function Suggest() {
  const { store, lang, m, lines, change, openItem, canOrder } = useC();
  const fade = useEdgeFade<HTMLDivElement>();
  if (!canOrder) return null;
  const inCats = new Set(lines.flatMap((l) => store.products.find((p) => p.id === l.id)?.cats || []));
  const inB = new Set(lines.map((l) => l.id));
  const pool = store.products.filter((p) => !inB.has(p.id) && !p.stock && p.photo);
  const score = (p: Product) => (p.cats.some((c) => !inCats.has(c)) ? 2 : 0) + (p.popular ? 1 : 0) + (hasChoices(store, p) ? 0 : 0.5);
  const picks = [...pool].sort((a, b) => score(b) - score(a)).slice(0, 6);
  if (!picks.length) return null;
  return (
    <section className="bk-sec" aria-labelledby="sg-h"><h3 id="sg-h" className="bk-h">{t(lang, "goesWith")}</h3>
      <div className="hscroll fade sg-row" ref={fade}>{picks.map((p) => (
        <article className="sg" key={p.id}>
          <button className="hit" aria-label={`${tr(p.name, lang)}, ${m(p.price)}`} onClick={() => openItem(p)} />
          <div className="sg-ph"><Img src={p.photo!} lazy />
            <button className="add" aria-label={`${t(lang, "add")} ${tr(p.name, lang)}`} onClick={(e) => (hasChoices(store, p) ? openItem(p) : change(p, 1, e.currentTarget))}><Plus size={18} strokeWidth={2.6} /></button>
          </div>
          <b className="two">{tr(p.name, lang)}</b>
          <span className="sg-pr">{m(p.price)}</span>
        </article>))}</div>
    </section>);
}

function Empty() {
  const { store, lang, m, lastOrder, orderAgain, canOrder } = useC();
  const all = lastOrder ? lastOrder.lines.filter((l) => store.products.some((p) => p.id === l.id)) : [];
  const lo = all.filter((l) => !store.products.find((p) => p.id === l.id)!.stock);
  return (
    <div className="empty bk-empty">
      <span className="ic" aria-hidden><ShoppingBag size={24} /></span>
      <b>{t(lang, "basketEmpty")}</b><span>{t(lang, "basketEmptySub")}</span>
      {lo.length && canOrder ? (
        <div className="again">
          <div className="again-h"><History size={16} /><b>{t(lang, "lastOrder")}</b><span className="mute">· {lastOrder!.when}</span></div>
          <p className="two">{lo.map((l) => { const p = store.products.find((x) => x.id === l.id)!; return tr(p.name, lang) + (l.qty > 1 ? ` ×${l.qty}` : ""); }).join(", ")}</p>
          <button className="btn sec sm" onClick={orderAgain}>{t(lang, "orderAgainBtn")} · {m(lo.reduce((s, l) => s + linePrice(store, l), 0))}</button>
        </div>) : null}
    </div>);
}

/** Subtotal and one button. Delivery, promo and tip are added at checkout. */
function Foot() {
  const { lang, m, checkout, type, track } = useC();
  const { subtotal, basketStop, minDel, busy } = useTotals();
  return (
    <div className="bk-foot">
      <Unlock subtotal={subtotal} stage="basket" />
      {busy ? <p className="note warn bk-busy" role="status"><span>{busy}</span>{track ? <button className="link" onClick={track}>{t(lang, "trackIt")}</button> : null}</p>
        : basketStop ? <p className="note bad" role="status">{basketStop}</p>
        : minDel && subtotal < minDel ? <p className="bk-min">{t(lang, "minFrom", { v: m(minDel) })}</p>
        : <p className="bk-min">{type === "delivery" ? t(lang, "feesAtCheckout") : t(lang, "tipAtCheckout")}</p>}
      <button className="btn pri block split" disabled={!!basketStop} onClick={checkout}><span className="lbl"><span className="lf">{t(lang, "goCheckout")}</span><span className="ls">{t(lang, "checkoutShort")}</span></span><span key={subtotal}>{m(subtotal)}</span></button>
    </div>);
}

/** The basket: what you chose, things that go with it, and the way to checkout. Nothing else. */
function Body({ onMore }: { onMore?: () => void }) {
  const { lines, lang } = useC();
  if (!lines.length) return <Empty />;
  return <>
    <ul className="bk-lines">{lines.map((l) => <LineRow key={l.key} l={l} />)}</ul>
    {onMore ? <button className="bk-more" onClick={onMore}><Plus size={16} />{t(lang, "addMore")}</button> : null}
    <Suggest />
  </>;
}
function Head({ close }: { close?: ReactNode }) {
  const { store, lang, lines } = useC();
  const { count } = useTotals();
  return (
    <div className="bk-head">
      <div className="tx"><h2 className="head">{t(lang, "basket")}</h2>{lines.length ? <small>{tr(store.brandName, lang)} · {count === 1 ? t(lang, "item1") : t(lang, "itemsN", { n: count })}</small> : null}</div>
      {close}
    </div>);
}
/** Desktop: the basket beside the menu. */
export function BasketPanel() {
  const { lines } = useC();
  return (
    <div className="bk panel">
      <Head />
      <div className="bk-body"><Body /></div>
      {lines.length ? <Foot /> : null}
    </div>);
}
/** Phones and tablets: the basket as a tall sheet. */
export function BasketSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lang, lines } = useC();
  return (
    <Sheet open={open} onClose={onClose} title={t(lang, "basket")} side bare cls="full bk">
      <div className="sh-grip" aria-hidden />
      <Head close={<button className="sh-x" aria-label={t(lang, "close")} onClick={onClose}><X size={20} /></button>} />
      <div className="bk-body"><Body onMore={onClose} /></div>
      {lines.length ? <Foot /> : null}
    </Sheet>);
}

/** Phone and tablet: bar pinned to the bottom. Explains why ordering is off when it is. */
export function BasketBar() {
  const { lang, m, canOrder, lines, blocked, open } = useC();
  const { count, subtotal } = useTotals();
  const prev = useRef(count); const [bump, setBump] = useState(0);
  useEffect(() => { if (count > prev.current) setBump((b) => b + 1); prev.current = count; }, [count]);
  const can = canOrder;
  if (!lines.length && can) return null;
  return (
    <div className="bbar">
      {can ? <button className={"btn pri block bbar-btn" + (bump ? " bump" + (bump % 2) : "")} onClick={() => open("basket")}><span className="n" key={count}>{count}</span><span className="grow">{t(lang, "viewBasket")}</span><span key={subtotal}>{m(subtotal)}</span></button>
        : lines.length ? <button className="btn sec block" onClick={() => open("basket")}>{blocked}</button> : <div className="btn sec block" role="status">{blocked}</div>}
    </div>);
}
