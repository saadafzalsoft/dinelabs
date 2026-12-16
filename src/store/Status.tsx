import { useEffect, useRef, useState } from "react";
import { Banknote, Bike, Check, ChefHat, ChevronRight, CircleX, Clock, CreditCard, MapPin, MessageCircle, Navigation, Phone, ShoppingBag, Store as StoreIcon, Utensils, X } from "lucide-react";
import { tr } from "../data/types";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { linePrice, summary } from "./lines";
import { FINAL, type OrderStatus, type PlacedOrder } from "./saved";

const hm = (ms?: number) => (ms ? new Date(ms).toTimeString().slice(0, 5) : "");

// ---------------------------------------------------------------------------------------------------------------
/** Full-screen moment after Place order: a paper bag with the store's logo on it. While sending, the order's own
 *  dishes drop into it. Once the store's server confirms, the top folds down, a sticker in the store's colour
 *  seals it with a check, and the bag gives a little hop. (Each end state is the element's own style, so reduced
 *  motion shows the sealed bag straight away.) */
export function SendOverlay({ phase, photos }: { phase: "sending" | "done"; photos: string[] }) {
  const { lang, store } = useC();
  const items = [0, 1, 2].map((i) => photos[i % Math.max(1, photos.length)]);
  const initials = store.brandName.en.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <div className={"so " + phase} role="status" aria-live="assertive">
      <svg viewBox="0 0 200 200" width="188" height="188" aria-hidden>
        <defs>{[0, 1, 2].map((i) => <clipPath key={i} id={"so-c" + i}><circle cx="100" cy="40" r="15" /></clipPath>)}
          <clipPath id="so-logo"><rect x="82" y="120" width="36" height="36" rx="8" /></clipPath></defs>
        <ellipse className="so-shadow" cx="100" cy="182" rx="50" ry="6" />
        <g className="so-bag">
          <path className="so-back" d="M60 64 H140 L146 84 H54 Z" />
          <g className="so-items">
            {items.map((src, i) => (
              <g key={i} className={"so-it i" + i} style={{ ["--x" as string]: (i - 1) * 22 + "px" }}>
                <circle cx="100" cy="40" r="16" className="so-it-bg" />
                {src ? <image href={src} x="85" y="25" width="30" height="30" preserveAspectRatio="xMidYMid slice" clipPath={`url(#so-c${i})`} /> : null}
              </g>))}
          </g>
          <path className="so-front" d="M54 84 H146 V170 a4 4 0 0 1 -4 4 H58 a4 4 0 0 1 -4 -4 Z" />
          <path className="so-crease" d="M64 88 V170 M136 88 V170" />
          <rect className="so-label" x="78" y="116" width="44" height="44" rx="11" />
          {store.logo ? <image href={store.logo} x="82" y="120" width="36" height="36" preserveAspectRatio="xMidYMid meet" clipPath="url(#so-logo)" />
            : <text x="100" y="144" textAnchor="middle" className="so-ini">{initials}</text>}
          <g className="so-fold"><path d="M52 76 H148 V96 L144 100 L140 96 L136 100 L132 96 L128 100 L124 96 L120 100 L116 96 L112 100 L108 96 L104 100 L100 96 L96 100 L92 96 L88 100 L84 96 L80 100 L76 96 L72 100 L68 96 L64 100 L60 96 L56 100 L52 96 Z" /></g>
          <g className="so-seal">
            <circle cx="100" cy="98" r="17" />
            <path d="M92 98 L97.5 103.5 L108 92.5" fill="none" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
        <g className="so-spark">{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M100 66 V54" style={{ transform: `rotate(${a}deg)` }} />)}</g>
      </svg>
      <p className="head">{phase === "sending" ? t(lang, "sendingT") : t(lang, "sentT")}</p>
    </div>);
}

// ---------------------------------------------------------------------------------------------------------------
type Step = { k: OrderStatus; label: string };
function steps(o: PlacedOrder, lang: "en" | "ar"): Step[] {
  const mid: Step = o.type === "delivery" ? { k: "onway", label: t(lang, "tWay") } : o.type === "dinein" ? { k: "ready", label: t(lang, "tTable") } : { k: "ready", label: t(lang, "tReady") };
  const end = o.type === "delivery" ? t(lang, "tDone") : o.type === "dinein" ? t(lang, "tDoneTable") : t(lang, "tDonePick");
  return [{ k: "sent", label: t(lang, "tSent") }, { k: "preparing", label: t(lang, "tPrep") }, mid, { k: "done", label: end }];
}

/** The order after it's placed. It only moves when the store moves it (accept → ready / on its way → done);
 *  there's no live tracking. Kept on this device, so the store page can bring the customer back here. */
export function StatusPage({ o, back, again }: { o: PlacedOrder; back: () => void; again: () => void }) {
  const { store, lang, m } = useC();
  const b = store.branch, sname = tr(store.brandName, lang);
  const st = o.status, bad = st === "rejected" || st === "cancelled";
  const list = steps(o, lang);
  const cur = st === "done" ? list.length - 1 : st === "onway" || st === "ready" ? 2 : st === "preparing" ? 1 : 0;
  const area = o.address ? b.delivery.areas.find((a) => a.id === o.address!.area) : undefined;

  // Announce changes, and give the hero a fresh entrance each time the status moves.
  const [said, setSaid] = useState(""); const first = useRef(true);
  const hero = (() => {
    if (st === "rejected") return { icon: <CircleX size={40} />, cls: "bad", title: t(lang, "stRej", { s: sname }), sub: t(lang, "stNoCharge") };
    if (st === "cancelled") return { icon: <CircleX size={40} />, cls: "bad", title: t(lang, "stCan"), sub: t(lang, "stNoCharge") };
    if (st === "sent") return { icon: <Clock size={40} />, cls: "wait", title: t(lang, "stSent", { s: sname }), sub: t(lang, "stSentSub") };
    if (st === "preparing") return { icon: <ChefHat size={40} />, cls: "prep", title: t(lang, "stPrep"), sub: o.readyAt ? t(lang, o.type === "delivery" ? "stPrepSubDel" : "stPrepSub", { t: o.readyAt }) : "" };
    if (st === "onway") return { icon: <Bike size={40} />, cls: "way", title: t(lang, "stWay"), sub: t(lang, "stWaySub", { s: sname, t: hm(o.times?.onway) }) };
    if (st === "ready") return o.type === "dinein"
      ? { icon: <Utensils size={40} />, cls: "way", title: t(lang, "stTable"), sub: t(lang, "stTableSub", { n: o.table || "" }) }
      : { icon: <ShoppingBag size={40} />, cls: "ready", title: t(lang, "stReady"), sub: t(lang, "stReadySub", { n: o.number, a: tr(b.address, lang) }) };
    return { icon: <Check size={40} strokeWidth={3} />, cls: "done", title: t(lang, "stDone"), sub: t(lang, o.type === "delivery" ? "stDoneDel" : o.type === "dinein" ? "stDoneTable" : "stDonePick", { t: hm(o.times?.done) }) };
  })();
  useEffect(() => { if (first.current) { first.current = false; return; } setSaid(hero.title + ". " + hero.sub); try { navigator.vibrate?.([10, 60, 10]); } catch { /* not supported */ } }, [st]); // eslint-disable-line

  const wa = `https://wa.me/${b.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(t(lang, "waMsg", { n: o.number }))}`;
  return (
    <div className="os">
      <div className="os-top">
        {store.logo ? <img src={store.logo} alt="" /> : null}
        <div><b>{sname}</b><small>{t(lang, "orderNo", { n: o.number })} · {t(lang, "placedAt", { t: hm(o.at) })}</small></div>
        <button className="ibtn os-x" onClick={back} aria-label={t(lang, "backMenu")}><X size={20} /></button>
      </div>

      <div className="os-grid">
        <div>
          <section className={"os-hero " + hero.cls} key={st}>
            <span className="ic" aria-hidden>{hero.icon}</span>
            <h1 className="head">{hero.title}</h1>
            {hero.sub ? <p>{hero.sub}</p> : null}
            {bad && o.reason ? <p className="why">{t(lang, "reason", { r: lang === "ar" && o.reasonAr ? o.reasonAr : o.reason })}</p> : null}
          </section>

          {!bad ? (
            <ol className="os-steps" aria-label={t(lang, "progress")}>
              {list.map((s, i) => {
                const done = i < cur || st === "done", now = i === cur && st !== "done";
                const time = s.k === "sent" ? o.at : o.times?.[s.k];
                return (
                  <li key={s.label} className={(done ? "done " : "") + (now ? "now" : "")} aria-current={now ? "step" : undefined}>
                    <span className="dot" aria-hidden>{done ? <Check size={14} strokeWidth={3.5} /> : null}</span>
                    <span className="lb">{s.label}</span>
                    <span className="tm" dir="ltr">{done || now ? hm(time) : ""}{now && s.k === "preparing" && o.readyAt ? ` → ${o.readyAt}` : ""}</span>
                  </li>);
              })}
            </ol>) : null}
          {!FINAL.includes(st) ? <p className="os-note">{t(lang, "updatesNote", { s: sname })}</p> : null}

          <div className="os-acts">
            {b.phone.trim() ? <a className="os-act" href={`tel:${b.phone.replace(/\s/g, "")}`}><Phone size={18} /><span>{t(lang, "callStore", { s: sname })}<small dir="ltr">{b.phone}</small></span></a> : null}
            {b.whatsapp.replace(/\D/g, "") ? <a className="os-act" href={wa}><MessageCircle size={18} /><span>{t(lang, "waStore")}<small dir="ltr">{b.whatsapp}</small></span></a> : null}
          </div>
          {FINAL.includes(st) ? <button className="btn pri block os-again" onClick={st === "done" ? again : back}>{st === "done" ? t(lang, "orderAgain") : t(lang, "backMenu")}</button> : null}
        </div>

        <aside className="os-card">
          <h2>{t(lang, "details")}</h2>
          <div className="os-where">
            {o.type === "delivery" && o.address ? <><MapPin size={18} /><span><small>{t(lang, "deliverTo2")}</small><b>{o.address.areaText || tr(area?.name, lang)}{o.address.street ? ` · ${[o.address.street, o.address.building].filter(Boolean).join(", ")}` : ""}</b>{o.address.floor || o.address.landmark ? <small>{[o.address.floor, o.address.landmark].filter(Boolean).join(" · ")}</small> : null}</span></>
              : o.type === "dinein" ? <><Utensils size={18} /><span><small>{t(lang, "dinein")}</small><b>{t(lang, "table", { n: o.table || "" })}</b></span></>
              : <><StoreIcon size={18} /><span><small>{t(lang, "pickupAt")}</small><b>{tr(b.address, lang)}</b><a className="lnk" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address.en)}`}><Navigation size={13} /> {t(lang, "directions")}</a></span></>}
          </div>
          <ul className="os-items">{o.lines.map((l) => { const p = store.products.find((x) => x.id === l.id); if (!p) return null; const s = summary(store, l, lang);
            return <li key={l.key}><span className="q">{`${l.qty}×`}</span><span className="n">{tr(p.name, lang)}{s ? <small>{s}</small> : null}{l.note ? <small>“{l.note}”</small> : null}</span><span className="p">{m(linePrice(store, l))}</span></li>; })}</ul>
          <dl className="bill">
            <div><dt>{t(lang, "subtotal")}</dt><dd>{m(o.totals.subtotal)}</dd></div>
            {o.totals.discount ? <div className="good"><dt>{t(lang, "discount")}</dt><dd>−{m(o.totals.discount)}</dd></div> : null}
            {o.type === "delivery" ? <div><dt>{t(lang, "deliveryFee")}</dt><dd>{o.totals.fee ? m(o.totals.fee) : t(lang, "freeDelivery")}</dd></div> : null}
            {o.totals.tip ? <div><dt>{t(lang, "tipLine")}</dt><dd>{m(o.totals.tip)}</dd></div> : null}
            <div className="tot"><dt>{t(lang, "total")}</dt><dd>{m(o.totals.total)}</dd></div>
          </dl>
          <div className="os-pay">{o.paymentMethod === "card_store" ? <CreditCard size={18} /> : <Banknote size={18} />}<span>{t(lang, o.paymentMethod === "card_store" ? "payCard" : "payCash", { v: m(o.totals.total) })}{o.payWith ? <small>{t(lang, "bringChange", { v: m(o.payWith) })}</small> : null}</span></div>
          {o.note ? <p className="os-onote">“{o.note}”</p> : null}
        </aside>
      </div>
      <p className="sr" aria-live="polite">{said}</p>
    </div>);
}

/** On the menu, while an order is still open: one line back to its status. */
export function ActiveOrder({ o, open }: { o: PlacedOrder; open: () => void }) {
  const { lang } = useC();
  const label = o.status === "sent" ? t(lang, "tSent") : o.status === "preparing" ? t(lang, "tPrep") : o.status === "onway" ? t(lang, "tWay") : o.type === "dinein" ? t(lang, "tTable") : t(lang, "tReady");
  return (
    <button className={"os-bar " + o.status} onClick={open}>
      <span className="pulse" aria-hidden />
      <span className="tx">{t(lang, "yourOrder", { n: o.number, st: label })}</span>
      <span className="v">{t(lang, "view")}<ChevronRight size={16} className="flip" /></span>
    </button>);
}
