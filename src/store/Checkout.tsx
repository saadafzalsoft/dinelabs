import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Banknote, Bike, Check, ChevronDown, CreditCard, LoaderCircle, LocateFixed, MapPin, Navigation, Plus, ShoppingBag, Store as StoreIcon, Tag, TriangleAlert, Utensils, X } from "lucide-react";
import { tr, type OrderType } from "../data/types";
import { areaAt, needsSpot, orderTypes, zoneFor, type Spot } from "../data/logic";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { useTotals } from "./Basket";
import { linePrice, summary } from "./lines";
import { loadCustomer, type Address } from "./saved";
import { Unlock } from "./Offers";
import { DIALS, dialFor, flagOf, isoFor } from "../data/dial";

export interface CheckoutData {
  name: string; phone: string; cc: string; address?: Address; saveAddr: boolean; note: string; payWith: number | null; card: boolean;
}
/** Every country's code, sorted by name; codes shared by several countries (+1, +7) appear once per country. */
const CC = DIALS.slice().sort((a, b) => a.name.localeCompare(b.name));
const digits = (s: string) => s.replace(/\D/g, "");
/** Lebanese numbers: mobiles 3xxxxxx / 7x xxx xxx / 81 xxx xxx, landlines 0x xxx xxx. A leading 0 or 961 is dropped. */
/** The next `n` round amounts (1, 2, 5 × 10^k) above a total. */
export function roundAbove(total: number, n: number): number[] {
  const out: number[] = [];
  if (!(total > 0)) return out;
  for (let p = Math.pow(10, Math.floor(Math.log10(total))); out.length < n; p *= 10)
    for (const k of [1, 2, 5]) if (k * p > total && out.length < n) out.push(k * p);
  return out;
}
export function normPhone(cc: string, raw: string) { let d = digits(raw); if (cc === "+961") { d = d.replace(/^961/, "").replace(/^0/, ""); } return d; }
export function validPhone(cc: string, raw: string) { const d = normPhone(cc, raw); return cc === "+961" ? /^(3\d{6}|(7\d|81)\d{6}|[1-9]\d{6})$/.test(d) : d.length >= 6 && d.length <= 12; }
const showPhone = (cc: string, raw: string) => { const d = normPhone(cc, raw); if (cc !== "+961") return d; return d.length === 7 ? d.replace(/^(\d)(\d{3})(\d{0,3})$/, "$1 $2 $3").trim() : d.replace(/^(\d{2})(\d{0,3})(\d{0,3})$/, "$1 $2 $3").trim(); };

type Field = "name" | "phone" | "area" | "areaText" | "street" | "building";

/** A labelled field with its error or hint underneath. (Top level, so inputs keep focus while typing.) */
function Fld({ label, opt, hint, err, id, setRef, lang, children }: { label: string; opt?: boolean; hint?: string; err?: string; id?: string; setRef?: (e: HTMLElement | null) => void; lang: "en" | "ar"; children: React.ReactNode }) {
  return (
    <div className={"fld" + (err ? " err" : "")} ref={setRef}>
      <label htmlFor={"f-" + id}>{label}{opt ? <small> · {t(lang, "optional2")}</small> : null}</label>
      {children}
      {err ? <span className="err-t" id={"e-" + id} role="alert"><TriangleAlert size={14} />{err}</span> : hint ? <span className="hint" id={"h-" + id}>{hint}</span> : null}
    </div>);
}

/** Promo code: a row that opens into a field. */
function Promo() {
  const { store, lang, m, setExtras } = useC();
  const { promo, promoOk } = useTotals();
  const [openF, setOpenF] = useState(false); const [code, setCode] = useState(""); const [err, setErr] = useState("");
  const codes = store.promotions.filter((p) => p.kind === "code");
  if (!codes.length) return null;
  if (promo) return (
    <div className={"row co-promo" + (promoOk ? "" : " warn")}>
      <span className="ic"><Tag size={18} /></span>
      <span className="tx"><b>{promo.code} · {tr(promo.label, lang)}</b>{!promoOk ? <small>{t(lang, "promoOff", { c: promo.code!, v: m(promo.minOrder || 0) })}</small> : <small>{t(lang, "promoApplied")}</small>}</span>
      <button className="sh-x" aria-label={t(lang, "removePromo")} onClick={() => setExtras((e) => ({ ...e, promo: null }))}><X size={16} /></button>
    </div>);
  const apply = (e: React.FormEvent) => {
    e.preventDefault(); const c = code.trim().toUpperCase(); if (!c) return;
    const p = codes.find((x) => x.code === c);
    if (!p) { setErr(t(lang, "promoBad", { c })); return; }
    setErr(""); setCode(""); setOpenF(false); setExtras((x) => ({ ...x, promo: p.code! }));
  };
  if (!openF) return <button className="row" onClick={() => setOpenF(true)}><span className="ic"><Tag size={18} /></span><span className="tx"><b>{t(lang, "promo")}</b></span><span className="end"><Plus size={18} /></span></button>;
  return (
    <form className={"fld co-promof" + (err ? " err" : "")} onSubmit={apply}>
      <label htmlFor="f-promo">{t(lang, "promo")}</label>
      <div className="co-inrow"><input id="f-promo" className="in" value={code} onChange={(e) => { setCode(e.target.value); setErr(""); }} placeholder={t(lang, "promoPh")} autoFocus autoCapitalize="characters" autoComplete="off" aria-invalid={!!err} aria-describedby="promo-err" />
        <button type="submit" className="btn sec">{t(lang, "apply")}</button></div>
      {err ? <span id="promo-err" className="err-t" role="alert"><TriangleAlert size={14} />{err}</span> : null}
    </form>);
}

/** Tip: percentage and amount on every option. */
function Tips() {
  const { store, lang, m, extras, setExtras } = useC();
  const { tipOn, subtotal, round } = useTotals();
  if (!tipOn) return null;
  return (
    <div className="co-tips">
      <div className="lb">{t(lang, "tip")} <small className="mute">· {t(lang, "tipNote")}</small></div>
      <div className="co-tipr" role="radiogroup" aria-label={t(lang, "tip")}>
        {[0, ...store.branch.tips.pcts].map((p) => (
          <button key={p} role="radio" aria-checked={extras.tip === p} onClick={() => setExtras((e) => ({ ...e, tip: p }))}>
            {p ? <><b>{p}%</b><small>{m(round((subtotal * p) / 100))}</small></> : <b>{t(lang, "noTip")}</b>}
          </button>))}
      </div>
    </div>);
}

/** One address suggestion from /api/geo/search or /api/geo/reverse. */
interface Found { id: string; label: string; sub: string; street: string; house: string; place: string; area: string; city: string; lat: number; lng: number; km?: number;
  /** Google suggestions come without a position: ref is the place id that /api/geo/place turns into one. */
  ref?: string }
/** One token per search: Google bills the typing and the pick together as one session. */
const newSession = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, "");

/** "Search your address": suggestions while typing (near the store first); picking one fills the form and sets the spot. */
function AddressSearch({ onPick }: { onPick: (f: Found) => void }) {
  const { store, lang, m } = useC();
  const b = store.branch;
  const [q, setQ] = useState(""); const [list, setList] = useState<Found[]>([]); const [state, setState] = useState<"" | "busy" | "none" | "down">("");
  const [openL, setOpenL] = useState(false); const [hi, setHi] = useState(-1);
  const seq = useRef(0); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const session = useRef("");
  useEffect(() => () => clearTimeout(timer.current), []);
  // Searches 300 ms after the last key; only the newest answer is shown.
  const type = (v: string) => {
    setQ(v); setOpenL(true); clearTimeout(timer.current);
    const text = v.trim(), my = ++seq.current;
    if (text.length < 3) { setList([]); setState(""); return; }
    setState("busy");
    timer.current = setTimeout(() => {
      // With a pin: places near the store. Without one: places in the store's country, wherever that is.
      const where = b.pinned !== false ? `&lat=${b.lat}&lng=${b.lng}` : `&country=${isoFor(b.country)}`;
      if (!session.current) session.current = newSession();
      fetch(`/api/geo/search?q=${encodeURIComponent(text)}${where}&lang=${lang}&s=${session.current}`)
        .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
        .then(({ ok, d }) => { if (my !== seq.current) return; const rs: Found[] = Array.isArray(d.results) ? d.results : []; setList(rs); setHi(-1); setState(!ok ? "down" : rs.length ? "" : "none"); })
        .catch(() => { if (my === seq.current) { setList([]); setState("down"); } });
    }, 300);
  };
  const done = (f: Found) => { onPick(f); seq.current++; setQ(""); setList([]); setOpenL(false); setState(""); session.current = ""; };
  const pick = (f: Found) => {
    if (!f.ref) { done(f); return; }
    // A Google suggestion: fetch its position and address parts first.
    const my = ++seq.current; setState("busy"); setOpenL(false);
    fetch(`/api/geo/place?id=${encodeURIComponent(f.ref)}&s=${session.current}&lang=${lang}&label=${encodeURIComponent(f.label)}`)
      .then((r) => r.json())
      .then((d) => { if (my !== seq.current) return; if (d && d.result) done({ ...(d.result as Found), km: f.km }); else { setState("down"); setOpenL(true); } })
      .catch(() => { if (my === seq.current) { setState("down"); setOpenL(true); } });
  };
  const ringFee = (km?: number) => { if (km === undefined) return ""; const z = b.delivery.zones.find((x) => km <= x.km); return z ? (z.fee ? m(z.fee) : t(lang, "freeDelivery")) : ""; };
  const key = (e: React.KeyboardEvent) => {
    if (!list.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(list.length - 1, h + 1)); setOpenL(true); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter" && hi >= 0) { e.preventDefault(); pick(list[hi]); }
    else if (e.key === "Escape") setOpenL(false);
  };
  return (
    <div className="fld co-search">
      <label htmlFor="f-addrsearch">{t(lang, "addrSearch")}</label>
      <div className="co-search-in">
        <MapPin size={18} aria-hidden />
        <input id="f-addrsearch" className="in" value={q} onChange={(e) => type(e.target.value)} onFocus={() => setOpenL(true)} onKeyDown={key}
          onBlur={() => setTimeout(() => setOpenL(false), 150)} placeholder={t(lang, "addrSearchPh")} autoComplete="off" role="combobox"
          aria-expanded={openL && list.length > 0} aria-controls="addr-list" aria-autocomplete="list" aria-activedescendant={hi >= 0 ? `addr-${hi}` : undefined} />
        {state === "busy" ? <LoaderCircle size={18} className="spin" aria-label={t(lang, "addrSearching")} /> : null}
      </div>
      {openL && list.length ? (
        <ul id="addr-list" className="co-sugg" role="listbox">
          {list.map((f, i) => (
            <li key={f.id + i} id={`addr-${i}`} role="option" aria-selected={i === hi} onMouseDown={(e) => { e.preventDefault(); pick(f); }}>
              <MapPin size={16} aria-hidden />
              <span className="tx"><b>{f.label}</b><small>{f.sub}</small></span>
              {f.km !== undefined ? <span className="end"><small>{t(lang, "kmAway", { k: f.km })}</small>{ringFee(f.km) ? <b>{ringFee(f.km)}</b> : null}</span> : null}
            </li>))}
        </ul>) : null}
      {openL && (state === "none" || state === "down") && q.trim().length >= 3 ? <span className="hint">{t(lang, "addrNone")}</span> : null}
    </div>);
}

/** Checkout, one page: how (delivery or pickup), where, who, payment, and Place order.
 *  The store is checked again as you place the order; if it stopped taking orders meanwhile, the basket is kept. */
export function Checkout({ place, back, geo }: { place: (d: CheckoutData) => Promise<void>; back: () => void; geo?: () => Promise<{ lat: number; lng: number }> }) {
  const c = useC();
  const { store, lang, m, type, table, area, zone, canOrder, os, open, ar, setType } = c;
  const b = store.branch, sname = tr(store.brandName, lang);
  const tot = useTotals();
  const saved = useMemo(() => loadCustomer(), []);
  const storeCc = dialFor(b.country) || "+961";
  // The store's own country code first; a returning customer keeps the code they used last time.
  const [name, setName] = useState(saved?.name || ""); const [cc, setCc] = useState(saved?.cc || storeCc);
  const [ccIso, setCcIso] = useState(() => (CC.find((d) => d.dial === (saved?.cc || storeCc) && d.name.toLowerCase() === b.country.toLowerCase()) || CC.find((d) => d.dial === (saved?.cc || storeCc)))?.iso || "");
  const freeArea = !!b.delivery.freeArea;
  const [areaText, setAreaText] = useState(""); const [phone, setPhone] = useState(saved ? showPhone(saved.cc, saved.phone) : "");
  const [known, setKnown] = useState(!!saved?.name);
  const usable = (saved?.addresses || []);
  const [addrSel, setAddrSel] = useState<string>(() => usable.find((a) => a.area === area?.id)?.id || (usable.length && !area ? usable[0].id : "new"));
  const [street, setStreet] = useState(""); const [building, setBuilding] = useState(""); const [floor, setFloor] = useState(""); const [landmark, setLandmark] = useState("");
  const [saveAddr, setSaveAddr] = useState(true);
  // The customer's spot lives in the store page, so the basket and the fee use it too.
  const loc = c.spot, setLoc = c.setSpot; const [locState, setLocState] = useState<"" | "getting" | "fail" | "denied">("");
  const [note, setNote] = useState(""); const [payWith, setPayWith] = useState<number | null>(null); const [byCard, setByCard] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({}); const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false); const [failed, setFailed] = useState<"" | "fail" | "open" | "closed">("");
  const refs = useRef<Partial<Record<Field, HTMLElement | null>>>({});

  const types = orderTypes(b).filter((x) => x.type !== "dinein");
  const delivery = type === "delivery", dine = type === "dinein" || !!table;
  const cardOk = !delivery && !!b.cardAtStore; // the card machine is at the store
  const savedAddr = addrSel !== "new" ? usable.find((a) => a.id === addrSel) : undefined;
  // A saved address picks its area the first time checkout opens.
  useEffect(() => { if (savedAddr && savedAddr.area !== area?.id) c.setArea(savedAddr.area); }, []); // eslint-disable-line
  const errs: Partial<Record<Field, string>> = {};
  if (!dine && !name.trim()) errs.name = t(lang, "errName");
  if (!dine && !validPhone(cc, phone)) errs.phone = t(lang, cc === "+961" ? "errPhone" : "errPhoneIntl");
  if (delivery && !savedAddr) {
    if (!area) errs.area = t(lang, "errArea");
    if (freeArea && !areaText.trim()) errs.areaText = t(lang, "errAreaText");
    if (!street.trim()) errs.street = t(lang, "errStreet");
    if (!building.trim()) errs.building = t(lang, "errBuilding");
  }
  const show = (f: Field) => (tried || touched[f]) && errs[f];
  const blur = (f: Field) => () => setTouched((x) => ({ ...x, [f]: true }));
  const chooseSaved = (a: Address) => { setAddrSel(a.id); if (a.area !== area?.id) c.setArea(a.area); setLoc(a.loc || null); };
  // A saved address brings its spot back the first time checkout opens.
  useEffect(() => { if (savedAddr?.loc && !loc) setLoc(savedAddr.loc); }, []); // eslint-disable-line
  // Fill the empty fields from a picked suggestion or the customer's location; what they typed stays.
  const fillFrom = (f: Found, overwrite: boolean) => {
    const put = (cur: string, set: (v: string) => void, v: string) => { if (v && (overwrite || !cur.trim())) set(v); };
    put(street, setStreet, f.street || f.place);
    put(building, setBuilding, f.house || (f.street && f.place ? f.place : ""));
    if (freeArea) put(areaText, setAreaText, [f.area, f.city].filter((x, i, a) => x && a.indexOf(x) === i).join(", "));
    setTouched((x) => ({ ...x, street: true, building: true, areaText: true }));
  };
  const pickFound = (f: Found) => { setAddrSel("new"); setLoc({ lat: f.lat, lng: f.lng }); fillFrom(f, true); };

  const getLoc = () => {
    setLocState("getting");
    const ok = (p: Spot) => {
      setLoc(p); setLocState("");
      // Fill street and area from the location where they're still empty.
      fetch(`/api/geo/reverse?lat=${p.lat}&lng=${p.lng}&lang=${lang}`).then((r) => r.json()).then((d) => { if (d && d.result) fillFrom(d.result as Found, false); }).catch(() => {});
    };
    if (geo) { geo().then(ok, () => setLocState("fail")); return; }
    if (!("geolocation" in navigator) || !window.isSecureContext) { setLocState("fail"); return; }
    try {
      navigator.geolocation.getCurrentPosition((p) => ok({ lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }),
        (e) => setLocState(e && e.code === 1 ? "denied" : "fail"), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
    } catch { setLocState("fail"); }
  };

  const stopNow = !canOrder ? (os.kind === "closed" ? t(lang, "closedNow", { s: sname }) : c.tableOff ? t(lang, "tableOffBar") : t(lang, "stopped", { s: sname })) : null;
  const stopMsg = stopNow || (tot.stop && canOrder && !errs.area ? tot.stop : null);
const makeAddrId = (seq: number) => (typeof crypto !== "undefined" && crypto.randomUUID ? "a" + crypto.randomUUID().slice(0, 8) : "a" + String(seq));

  const regField = useCallback((f: Field) => (e: HTMLElement | null) => { refs.current[f] = e; }, []);
  const addrSeqRef = useRef(0);
  const submit = async () => {
    setTried(true); setFailed("");
    const first = (["area", "areaText", "street", "building", "name", "phone"] as Field[]).find((f) => errs[f]); // page order
    if (first) { const el = refs.current[first]; el?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); setTimeout(() => (el?.querySelector("input,button") as HTMLElement | null)?.focus({ preventScroll: true }), 300); return; }
    if (stopNow || (tot.stop && canOrder)) return;
    addrSeqRef.current += 1;
    const address: Address | undefined = !delivery ? undefined : savedAddr ? { ...savedAddr, loc: loc || savedAddr.loc }
      : { id: makeAddrId(addrSeqRef.current), area: area!.id, areaText: freeArea ? areaText.trim() : undefined, street: street.trim(), building: building.trim(), floor: floor.trim() || undefined, landmark: landmark.trim() || undefined, loc: loc || undefined };
    setSending(true);
    try { await place({ name: name.trim(), cc, phone: normPhone(cc, phone), address, saveAddr: !savedAddr && saveAddr, note: note.trim(), payWith: delivery ? payWith : null, card: byCard && cardOk }); }
    catch (e) { const k = e instanceof Error ? e.message : ""; setFailed(k === "order_open" ? "open" : k === "store_closed" ? "closed" : "fail"); setSending(false); }
  };

  // Need change? Exact amount, or the next two round amounts a customer might pay with, in any currency:
  // 1-2-5 steps (23.50 → 50, 100; 1,850,000 → 2,000,000, 5,000,000; 740 → 1,000, 2,000).
  const notes = roundAbove(tot.total, 2);
  const fp = (f: Field) => ({ err: show(f) ? errs[f] : undefined, id: f, setRef: regField(f) });
  const dist = needsSpot(b) && loc && area ? t(lang, "kmAway", { k: area.km }) + " · " : "";
  const zoneLine = zone ? `${dist}${tot.fee ? t(lang, "fee", { v: m(tot.fee) }) : t(lang, "freeDelivery")} · ${t(lang, "minutes", { a: zone.time[0], b: zone.time[1] })} · ${t(lang, "minOrder", { v: m(zone.min) })}` : "";
  const ringFees = b.delivery.zones.map((z) => z.fee);
  const feeRangeLine = needsSpot(b) && !loc && ringFees.length ? t(lang, "feeRange", { a: m(Math.min(...ringFees)), b: m(Math.max(...ringFees)) }) : "";
  const outLine = needsSpot(b) && loc && area && !zone ? t(lang, "outRange", { k: area.km, s: sname, max: Math.max(...b.delivery.zones.map((z) => z.km)) }) : "";
  const i = Math.max(0, types.findIndex((x) => x.type === type)), zs = b.delivery.zones;
  const sub = (k: OrderType) => (k === "delivery" ? t(lang, "minutes", { a: zs[0]?.time[0], b: zs[zs.length - 1]?.time[1] }) : t(lang, "nMin", { n: b.pickup.readyMin }));

  const placeBlock = (where: string) => (
    <div className={"co-place " + where}>
      {tot.busy ? <p className="note warn bk-busy" role="status"><span>{tot.busy}</span>{c.track ? <button className="link" onClick={c.track}>{t(lang, "trackIt")}</button> : null}</p>
        : failed ? <p className="note bad">{t(lang, failed === "open" ? "oneOrderSrv" : failed === "closed" ? "closedSend" : "sendFailShort")}</p> : stopMsg ? <p className="note bad" role="status">{stopMsg}</p> : tried && Object.keys(errs).length ? <p className="note bad">{t(lang, "fixAbove")}</p> : null}
      <button className="btn pri block split" onClick={submit} disabled={sending || !!stopNow || !!tot.busy} aria-busy={sending}>
        {sending ? <span className="co-sending"><LoaderCircle size={18} className="spin" />{t(lang, "sending")}</span> : <><span>{failed === "fail" && !stopNow ? t(lang, "tryAgain") : t(lang, "placeOrder2")}</span><span>{m(tot.total)}</span></>}
      </button>
    </div>);

  return (
    <div className="co">
      <div className="co-top">
        <button className="ibtn" onClick={back} aria-label={t(lang, "back")}>{ar ? <ArrowRight size={20} /> : <ArrowLeft size={20} />}</button>
        <div className="tx"><h1 className="head">{t(lang, "co")}</h1><small className="one">{sname} · {tr(b.name, lang)}</small></div>
      </div>
      {stopNow ? <p className="note bad co-banner" role="alert"><TriangleAlert size={18} /><span>{stopNow}</span></p> : null}

      <div className="co-grid">
        <div className="co-main">
          {/* How and where */}
          <section className="co-sec" aria-labelledby="co-where">
            {dine ? <>
              <h2 id="co-where" className="co-h">{t(lang, "dineinWhere")}</h2>
              <div className="row"><span className="ic"><Utensils size={18} /></span><span className="tx"><b>{t(lang, "table", { n: table || "" })}</b><small>{tr(b.name, lang)}</small></span></div>
            </> : <>
              <h2 id="co-where" className="co-h">{t(lang, "howGet")}</h2>
              {types.length > 1 ? (
                <div className="seg co-seg" role="radiogroup" aria-label={t(lang, "orderType")} style={{ ["--i" as string]: i, ["--n" as string]: types.length }}>
                  {types.map((x) => (
                    <button key={x.type} role="radio" aria-checked={type === x.type} disabled={x.paused} onClick={() => setType(x.type)}>
                      {x.type === "pickup" ? <ShoppingBag size={17} /> : <Bike size={18} />}<span>{t(lang, x.type)}</span><small>{x.paused ? t(lang, "paused") : sub(x.type)}</small>
                    </button>))}
                </div>) : null}

              {delivery ? <>
                {usable.length ? (
                  <div className="co-addrs" role="radiogroup" aria-label={t(lang, "deliverWhere")}>
                    {usable.map((a) => { const ar2 = areaAt(b, b.delivery.areas.find((x) => x.id === a.area), a.loc), ok = ar2 && (!needsSpot(b) || a.loc ? zoneFor(b, ar2) : true);
                      return (
                        <button key={a.id} role="radio" aria-checked={addrSel === a.id} disabled={!ok} className="row" onClick={() => chooseSaved(a)}>
                          <span className="radio" aria-hidden />
                          <span className="tx"><b>{a.areaText || tr(ar2?.name, lang)}</b><small className="two">{[a.street, a.building, a.floor].filter(Boolean).join(", ")}{a.landmark ? ` · ${a.landmark}` : ""}</small>
                            {!ok ? <small className="bad">{t(lang, "addrPickupOnly", { s: sname })}</small> : null}</span>
                        </button>); })}
                    <button role="radio" aria-checked={addrSel === "new"} className="row" onClick={() => setAddrSel("new")}>
                      <span className="radio" aria-hidden /><span className="tx"><b>{t(lang, "newAddr")}</b></span>
                    </button>
                  </div>) : null}
                {addrSel === "new" ? (
                  <div className="co-fields">
                    <AddressSearch onPick={pickFound} />
                    {freeArea ? (
                      <Fld {...fp("areaText")} lang={lang} label={t(lang, "areaText")}><input id="f-areaText" className="in" value={areaText} onChange={(e) => setAreaText(e.target.value)} onBlur={blur("areaText")} placeholder={t(lang, "areaTextPh")} autoComplete="address-level2" aria-invalid={!!show("areaText")} aria-describedby="e-areaText" /></Fld>
                    ) : (
                      <Fld {...fp("area")} lang={lang} label={t(lang, "area")}>
                        <button id="f-area" className="in" onClick={() => { setTouched((x) => ({ ...x, area: true })); open("area"); }} aria-invalid={!!show("area")}>
                          <MapPin size={18} /><span className={"one" + (area ? "" : " mute")}>{area ? tr(area.name, lang) : t(lang, "chooseYourArea")}</span><ChevronDown size={16} />
                        </button>
                      </Fld>)}
                    {area && zone ? <p className="co-zone">{zoneLine}</p> : outLine ? <p className="note bad">{outLine}</p> : feeRangeLine ? <p className="co-zone">{feeRangeLine}</p> : area ? <p className="note bad">{t(lang, "outZoneBar", { a: tr(area.name, lang) })}</p> : null}
                    <Fld {...fp("street")} lang={lang} label={t(lang, "street")}><input id="f-street" className="in" value={street} onChange={(e) => setStreet(e.target.value)} onBlur={blur("street")} placeholder={t(lang, "streetPh")} autoComplete="address-line1" aria-invalid={!!show("street")} aria-describedby="e-street" /></Fld>
                    <div className="pair">
                      <Fld {...fp("building")} lang={lang} label={t(lang, "building")}><input id="f-building" className="in" value={building} onChange={(e) => setBuilding(e.target.value)} onBlur={blur("building")} placeholder={t(lang, "buildingPh")} autoComplete="address-line2" aria-invalid={!!show("building")} aria-describedby="e-building" /></Fld>
                      <Fld lang={lang} id="floor" label={t(lang, "floor")} opt><input id="f-floor" className="in" value={floor} onChange={(e) => setFloor(e.target.value)} placeholder={t(lang, "floorPh")} /></Fld>
                    </div>
                    <Fld lang={lang} id="landmark" label={t(lang, "landmark")} opt hint={t(lang, "landmarkWhy")}><input id="f-landmark" aria-describedby="h-landmark" className="in" value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder={t(lang, "landmarkPh")} /></Fld>
                    <button className="row co-save" role="checkbox" aria-checked={saveAddr} onClick={() => setSaveAddr(!saveAddr)}><span className="check" aria-hidden>{saveAddr ? <Check size={14} strokeWidth={3} /> : null}</span><span className="tx"><b>{t(lang, "saveAddr")}</b></span></button>
                  </div>) : zone ? <p className="co-zone">{zoneLine}</p> : outLine ? <p className="note bad">{outLine}</p> : feeRangeLine ? <p className="co-zone">{feeRangeLine}</p> : null}
                {/* Optional map pin for the driver; there's no map on the page. */}
                {loc ? (
                  <div className="row"><span className="ic good"><Check size={18} strokeWidth={3} /></span><span className="tx"><b>{t(lang, "locDone")}</b><small dir="ltr">{loc.lat}, {loc.lng}</small></span><button className="sh-x" onClick={() => setLoc(null)} aria-label={t(lang, "locRemove")}><X size={16} /></button></div>
                ) : (
                  <button className="row" onClick={getLoc} disabled={locState === "getting"}>
                    <span className="ic">{locState === "getting" ? <LoaderCircle size={18} className="spin" /> : <LocateFixed size={18} />}</span>
                    <span className="tx"><b>{locState === "getting" ? t(lang, "locGetting") : t(lang, "locAdd")}</b><small className={locState === "fail" || locState === "denied" ? "bad" : undefined}>{locState === "denied" ? t(lang, "locBlocked") : locState === "fail" ? t(lang, "locFail") : t(lang, needsSpot(b) ? "locWhyFee" : "locWhy")}</small></span>
                  </button>)}
              </> : (
                <div className="row"><span className="ic"><StoreIcon size={18} /></span><span className="tx"><b>{tr(b.name, lang)}</b><small>{tr(b.address, lang)} · {t(lang, "readyIn", { n: b.pickup.readyMin })}</small></span>
                  <a className="link end" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address.en)}`}><Navigation size={14} />{t(lang, "directions")}</a></div>)}
            </>}
          </section>

          {/* Who (table orders need nothing: the table number is enough) */}
          {!dine ? <section className="co-sec" aria-labelledby="co-who">
            <div className="co-hrow"><h2 id="co-who" className="co-h">{t(lang, "yourDetails")}</h2>{known ? <button className="link mute" onClick={() => { setKnown(false); setName(""); setPhone(""); }}>{t(lang, "notYou")}</button> : null}</div>
            <div className="co-fields">
              <Fld {...fp("name")} lang={lang} label={t(lang, "name")}><input id="f-name" className="in" value={name} onChange={(e) => setName(e.target.value)} onBlur={blur("name")} placeholder={t(lang, "namePh")} autoComplete="name" aria-invalid={!!show("name")} aria-describedby="e-name" /></Fld>
              <Fld {...fp("phone")} lang={lang} label={t(lang, "phone")} hint={t(lang, "phoneWhy", { s: sname })}>
                  <div className={"co-tel" + (show("phone") ? " bad" : "")} dir="ltr">
                    <select value={ccIso} onChange={(e) => { const d = CC.find((x) => x.iso === e.target.value); if (d) { setCcIso(d.iso); setCc(d.dial); } }} aria-label={t(lang, "countryCode")}>
                      {!ccIso ? <option value="">{cc}</option> : null}
                      {CC.map((d) => <option key={d.iso} value={d.iso}>{flagOf(d.iso)} {d.dial}</option>)}
                    </select>
                    <input id="f-phone" value={phone} onChange={(e) => setPhone(showPhone(cc, e.target.value))} onBlur={blur("phone")} placeholder={cc === "+961" ? t(lang, "phonePh") : ""} inputMode="tel" autoComplete="tel-national" aria-invalid={!!show("phone")} aria-describedby="e-phone" />
                  </div>
              </Fld>
            </div>
          </section> : null}

          {/* Payment, promo, tip, note */}
          <section className="co-sec" aria-labelledby="co-pay">
            <h2 id="co-pay" className="co-h">{t(lang, "payment")}</h2>
            {cardOk ? (
              <div className="co-addrs" role="radiogroup" aria-label={t(lang, "payment")}>
                <button role="radio" aria-checked={!byCard} className="row" onClick={() => setByCard(false)}><span className="radio" aria-hidden /><span className="tx"><b>{t(lang, dine ? "cashTable" : "cashPick")}</b></span><Banknote size={20} aria-hidden /></button>
                <button role="radio" aria-checked={byCard} className="row" onClick={() => setByCard(true)}><span className="radio" aria-hidden /><span className="tx"><b>{t(lang, dine ? "cardTable" : "cardPick")}</b><small>{t(lang, "cardSub")}</small></span><CreditCard size={20} aria-hidden /></button>
              </div>) : (
              <div className="row"><span className="ic"><Banknote size={18} /></span><span className="tx"><b>{dine ? t(lang, "cashTable") : delivery ? t(lang, "cashDel") : t(lang, "cashPick")}</b><small>{t(lang, "cashOnly")}</small></span></div>)}
            {delivery && notes.length ? (
              <div className="co-chips">
                <div className="lb">{t(lang, "payWith")} <small className="mute">· {t(lang, "optional2")}</small></div>
                <div className="co-chipr" role="radiogroup" aria-label={t(lang, "payWith")}>
                  <button className="chip" role="radio" aria-checked={payWith === null} onClick={() => setPayWith(null)}>{t(lang, "exact")}</button>
                  {notes.map((n) => <button key={n} className="chip" role="radio" aria-checked={payWith === n} onClick={() => setPayWith(n)}>{m(n)}</button>)}
                </div>
              </div>) : null}
            <Promo />
            <Tips />
            <div className="co-fields co-note">
              <Fld lang={lang} id="note" label={t(lang, "noteStore")} opt><textarea id="f-note" className="in" rows={2} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t(lang, delivery ? "noteDriverPh" : "notePickPh")} /></Fld>
            </div>
          </section>
        </div>

        {/* Summary + Place order: a sticky column on desktop, the end of the page on phones */}
        <aside className="co-side">
          <section className="co-sum" aria-labelledby="co-sum">
            <div className="co-hrow"><h2 id="co-sum" className="co-h">{t(lang, "summary")}</h2><button className="link" onClick={back}>{t(lang, "editBasket")}</button></div>
            <ul className="co-lines">{c.lines.filter((l) => !tot.bad.includes(l)).map((l) => { const p = store.products.find((x) => x.id === l.id)!; const s = summary(store, l, lang);
              return <li key={l.key}><span className="q">{l.qty}×</span><span className="n"><span className="two">{tr(p.name, lang)}</span>{s ? <small className="two">{s}</small> : null}</span><span className="p">{m(linePrice(store, l))}</span></li>; })}</ul>
            <dl className="bill">
              <div><dt>{t(lang, "subtotal")}</dt><dd>{m(tot.subtotal)}</dd></div>
              {tot.discount ? <div className="good"><dt>{t(lang, "discount")}{tot.promoOk && tot.promo?.code ? ` · ${tot.promo.code}` : tot.autoPromo ? ` · ${tr(tot.autoPromo.label, lang)}` : ""}</dt><dd>−{m(tot.discount)}</dd></div> : null}
              {delivery ? <div><dt>{t(lang, "deliveryFee")}</dt><dd>{zone ? (tot.fee ? m(tot.fee) : t(lang, "freeDelivery")) : "—"}</dd></div> : null}
              {tot.tip ? <div><dt>{t(lang, "tipLine")}</dt><dd>{m(tot.tip)}</dd></div> : null}
              <div className="tot"><dt>{t(lang, "total")}</dt><dd>{m(tot.total)}</dd></div>
            </dl>
            <Unlock subtotal={tot.subtotal} stage="checkout" />
          </section>
          {placeBlock("desk")}
          <p className="co-terms">{t(lang, "terms", { s: sname })}</p>
        </aside>
      </div>
      {placeBlock("mob")}
    </div>);
}
