import { useState } from "react";
import { AtSign, Bike, Check, ChevronRight, Copy, Globe, LoaderCircle, LocateFixed, MapPin, MessageCircle, Music2, Navigation, Phone, Search, ShoppingBag } from "lucide-react";
import { CITIES, tr, type Area, type Lang } from "../data/types";
import { DAYS_AR, DAYS_EN, openLine, openState, zoneFor } from "../data/logic";
import { kmBetween } from "../data/stores";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { Sheet } from "./Sheet";
import { langName } from "./Header";
import { Flag } from "./Flag";
import { startAutoTranslate, stopAutoTranslate, useAutoLang } from "./autoTranslate";

/** Where to deliver, without a map: "Use my current location" (the phone's GPS → nearest area and real distance),
 *  or pick from the list, grouped by city. Areas this branch doesn't reach say so, or point to a branch that does. */
export function AreaSheet({ open, onClose, setArea }: { open: boolean; onClose: () => void; setArea: (id: string) => void }) {
  const { store, lang, area, m, setType, setBranch, notify, geo } = useC();
  const [q, setQ] = useState(""); const [loc, setLoc] = useState<{ k: "busy" | "far"; text?: string } | null>(null);
  const b = store.branch, n = q.trim().toLowerCase(), sname = tr(store.brandName, lang);
  const hit = (a: Area) => !n || a.name.en.toLowerCase().includes(n) || a.name.ar.includes(q.trim()) || !!CITIES[a.city]?.en.toLowerCase().includes(n) || !!CITIES[a.city]?.ar.includes(q.trim());
  const list = b.delivery.areas.filter(hit);
  // Cities in a fixed order; inside each, areas this branch delivers to first, nearest first.
  const sortA = (as: Area[]) => as.sort((x, y) => (zoneFor(b, x) ? 0 : 1) - (zoneFor(b, y) ? 0 : 1) || x.km - y.km);
  const groups = [
    ...Object.keys(CITIES).map((c) => ({ c, as: sortA(list.filter((a) => a.city === c)) })),
    { c: "other", as: sortA(list.filter((a) => !CITIES[a.city])) }, // areas outside the known cities still show
  ].filter((g) => g.as.length);
  const otherFor = (id: string) => (store.branches || []).find((x) => x.id !== b.id && x.status.kind === "open" && x.delivery.on && (() => { const a = x.delivery.areas.find((y) => y.id === id); return a && zoneFor(x, a); })());
  const pick = (id: string) => { setArea(id); setType("delivery"); setLoc(null); onClose(); };
  const pickOther = (id: string, bid: string, bname: string) => { setBranch?.(bid); setArea(id); setType("delivery"); notify(t(lang, "switchedBranch", { b: bname })); onClose(); };
  const locate = async () => {
    setLoc({ k: "busy" });
    let pos: { lat: number; lng: number } | null = null;
    try { pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), rej, { timeout: 8000, maximumAge: 60000 })); } catch { /* not shared */ }
    if (!pos && geo) { try { pos = await geo(); } catch { pos = null; } }
    // No made-up fallback location: if the customer didn't share one, say so and let them pick.
    if (!pos) { setLoc({ k: "far", text: t(lang, "locDenied") }); return; }
    const near = [...b.delivery.areas].sort((x, y) => kmBetween(pos!, x) - kmBetween(pos!, y))[0], km = kmBetween(pos, b);
    const z = b.delivery.zones.find((x) => km <= x.km);
    if (z && near) { pick(near.id); notify(t(lang, "locFound2", { a: tr(near.name, lang) })); }
    else setLoc({ k: "far", text: t(lang, "locFar", { k: km, s: sname }) });
  };
  const wa = `https://wa.me/${b.whatsapp.replace(/\D/g, "")}`;
  const Row = ({ a }: { a: Area }) => {
    const z = zoneFor(b, a), other = !z ? otherFor(a.id) : undefined, on = area?.id === a.id;
    return (
      <button className={"row" + (z || other ? "" : " off")} aria-pressed={on} onClick={() => (z ? pick(a.id) : other ? pickOther(a.id, other.id, tr(other.name, lang)) : pick(a.id))}>
        <span className="tx"><b className="one">{tr(a.name, lang)}</b><small className="one">{z ? `${t(lang, "fee", { v: m(z.fee) })} · ${t(lang, "minutes", { a: z.time[0], b: z.time[1] })}` : other ? t(lang, "otherBranch", { b: tr(other.name, lang) }) : t(lang, "pickupOnly")}</small></span>
        {on ? <span className="end"><Check size={18} /></span> : null}
      </button>);
  };
  return (
    <Sheet open={open} onClose={() => { setLoc(null); onClose(); }} title={t(lang, "chooseArea")} side cls="full">
      <button className="row ar-gps" onClick={locate} disabled={loc?.k === "busy"}>
        <span className="ic">{loc?.k === "busy" ? <LoaderCircle size={18} className="spin" /> : <LocateFixed size={18} />}</span>
        <span className="tx"><b>{loc?.k === "busy" ? t(lang, "locating") : t(lang, "useLocation")}</b><small>{t(lang, "useLocationSub")}</small></span>
      </button>
      {loc?.k === "far" ? <p className="note bad" role="status">{loc.text}</p> : null}
      <label className="srch ar-srch"><Search size={18} /><span className="in-w"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(lang, "areaSearch2")} autoComplete="off" aria-label={t(lang, "areaSearch2")} /></span></label>
      {groups.map((g) => (
        <section key={g.c} aria-labelledby={"city-" + g.c}>
          <h3 id={"city-" + g.c} className="sh-h3 ar-city">{CITIES[g.c] ? tr(CITIES[g.c], lang) : t(lang, "otherAreas")}</h3>
          {g.as.map((a) => <Row key={a.id} a={a} />)}
        </section>))}
      {!list.length ? <p className="sh-empty">{t(lang, "noResults", { q })}</p> : null}
      <div className="ar-help">
        <b>{t(lang, "cantFind")}</b><span>{t(lang, "cantFindSub", { s: sname })}</span>
        <div>{b.whatsapp.replace(/\D/g, "") ? <a className="btn sm line" href={wa}><MessageCircle size={16} />{t(lang, "askWa")}</a> : null}{b.pickup.on ? <button className="btn sm line" onClick={() => { setType("pickup"); onClose(); }}><ShoppingBag size={16} />{t(lang, "switchPickup")}</button> : null}</div>
      </div>
    </Sheet>);
}

/** Choose a branch: nearest first once the customer shares their location, with distance, open status and what
 *  each branch offers. On a brand link's first visit it opens by itself over the menu; closing it keeps the main branch. */
export function BranchSheet({ open, onClose, first }: { open: boolean; onClose: () => void; first?: boolean }) {
  const { store, lang, setBranch, geo, ar } = useC();
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null); const [busy, setBusy] = useState(false);
  const list = (store.branches || []).map((x) => ({ x, os: openState(x, new Date()), km: pos ? kmBetween(pos, x) : null }));
  if (pos) list.sort((a, b) => (a.os.kind === "open" ? 0 : 1) - (b.os.kind === "open" ? 0 : 1) || a.km! - b.km!);
  const nearest = pos ? list.find((y) => y.os.kind === "open")?.x.id : undefined;
  const locate = async () => {
    setBusy(true); let p: { lat: number; lng: number } | null = null;
    try { p = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition((g) => res({ lat: g.coords.latitude, lng: g.coords.longitude }), rej, { timeout: 6000, maximumAge: 60000 })); } catch { /* not shared */ }
    if (!p && geo) { try { p = await geo(); } catch { p = null; } }
    setBusy(false); if (p) setPos(p);
  };
  const pick = (id: string) => { setBranch?.(id); onClose(); };
  const close = () => { if (first) setBranch?.(store.branch.id); onClose(); };
  return (
    <Sheet open={open} onClose={close} title={t(lang, "chooseBranch")} side>
      <p className="sh-sub">{first ? t(lang, "chooseBranchFirst", { s: tr(store.brandName, lang), n: list.length }) : t(lang, "chooseBranchSub")}</p>
      {!pos ? (
        <button className="row ar-gps" onClick={locate} disabled={busy}>
          <span className="ic">{busy ? <LoaderCircle size={18} className="spin" /> : <LocateFixed size={18} />}</span>
          <span className="tx"><b>{busy ? t(lang, "locating") : t(lang, "findNearest")}</b><small>{t(lang, "findNearestSub")}</small></span>
        </button>) : null}
      <div className="br-list">
        {list.map(({ x, os, km }, i) => {
          const on = x.id === store.branch.id && !first, okNow = os.kind === "open";
          const del = x.delivery.on && !(x.status.kind === "paused" && (x.status.types === "all" || x.status.types === "delivery"));
          const pk = x.pickup.on && !(x.status.kind === "paused" && (x.status.types === "all" || x.status.types === "pickup"));
          return (
            <button key={x.id} className={"br" + (okNow ? "" : " shut")} aria-pressed={on} onClick={() => pick(x.id)} style={{ ["--d" as string]: i * 40 + "ms" }}>
              <span className="ic" aria-hidden><MapPin size={18} /></span>
              <span className="tx">
                <span className="br-top"><b className="one">{tr(x.name, lang)}</b>{x.id === nearest ? <em className="br-near">{t(lang, "nearest")}</em> : null}{km != null ? <span className="br-km" dir="ltr">{ar ? `${km} كم` : `${km} km`}</span> : null}</span>
                <small className="one">{tr(x.address, lang)}</small>
                <span className="br-row">
                  <small className={okNow ? "ok" : "bad"}><i className="dot" aria-hidden />{openLine(os, lang)}</small>
                  {okNow ? <span className="br-offers">{del ? <span><Bike size={13} />{t(lang, "delivery")}</span> : null}{pk ? <span><ShoppingBag size={13} />{t(lang, "pickup")}</span> : null}</span> : null}
                </span>
              </span>
              {on ? <Check size={18} className="br-ck" /> : <ChevronRight size={18} className="flip br-go" />}
            </button>); })}
      </div>
    </Sheet>);
}

// Long links are shortened in the middle so the domain and the end stay readable: dinelabs.co/the-very-lo…-hamra
/** A social account as saved in Manager (a handle like "@name", a bare name, or a full link) → its link and a short label. */
function social(raw: string | undefined, base: string): { href: string; label: string } | null {
  const v = String(raw || "").trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) {
    try { const u = new URL(v); const id = u.searchParams.get("id"); const path = u.pathname.replace(/\/+$/, "").split("/").filter(Boolean).pop() || ""; return { href: v, label: path && path !== "profile.php" ? (path.startsWith("@") ? path : "@" + path) : id ? u.hostname.replace(/^www\./, "") : v }; } catch { return null; }
  }
  const name = v.replace(/^@/, "").replace(/[^\w.-]/g, "");
  return name ? { href: base + encodeURIComponent(name), label: "@" + name } : null;
}
const midTrunc = (s: string, n: number) => (s.length <= n ? s : s.slice(0, Math.ceil(n * 0.6)) + "…" + s.slice(-Math.floor(n * 0.4)));

/** Store info: open now, hours (today in bold), special dates, address, contact and sharing. */
export function InfoSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { store, lang, os, ar, exit } = useC();
  const [copied, setCopied] = useState(false);
  const b = store.branch, today = (new Date().getDay() + 6) % 7, days = ar ? DAYS_AR : DAYS_EN;
  const copy = async () => { try { await navigator.clipboard.writeText("https://" + b.link); } catch { /* preview */ } setCopied(true); setTimeout(() => setCopied(false), 1800); };
  const wa = b.whatsapp.replace(/\D/g, "");
  return (
    <Sheet open={open} onClose={onClose} title={tr(store.brandName, lang)} side>
      <div className="inf-top">{store.logo ? <img src={store.logo} alt="" /> : null}<div><b>{tr(b.name, lang)}</b><span className={os.kind === "open" ? "ok" : "bad"}>{openLine(os, lang)}</span></div></div>
      <div className="inf-acts">
        {b.phone.trim() ? <a className="btn sec" href={`tel:${b.phone.replace(/\s/g, "")}`}><Phone size={17} />{t(lang, "call")}</a> : null}
        {wa ? <a className="btn sec" href={`https://wa.me/${wa}`}><MessageCircle size={17} />{t(lang, "whatsapp")}</a> : null}
        <a className="btn sec" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address.en)}`}><Navigation size={17} />{t(lang, "directions")}</a>
      </div>
      <h3 className="sh-h3">{t(lang, "hours")}</h3>
      <div className="inf-hours">{b.hours.map((h, i) => (
        <div key={i} className={i === today ? "on" : ""}><span>{i === today ? `${days[i]} · ${t(lang, "today")}` : days[i]}</span><span dir="ltr">{h.open ? `${h.from}–${h.to}` : t(lang, "closedDay")}</span></div>))}</div>
      {b.special.length ? <><h3 className="sh-h3">{t(lang, "specials")}</h3><div className="inf-hours">{b.special.map((s) => <div key={s.date}><span>{s.date} · {tr(s.label, lang)}</span><span>{s.closed ? t(lang, "closedDay") : ""}</span></div>)}</div></> : null}
      <h3 className="sh-h3">{t(lang, "contact")}</h3>
      <div>
        <div className="row"><span className="ic"><MapPin size={17} /></span><span className="tx"><b>{tr(b.address, lang)}</b></span></div>
        {b.phone.trim() ? <div className="row"><span className="ic"><Phone size={17} /></span><span className="tx"><b dir="ltr">{b.phone}</b></span></div> : null}
        {wa ? <div className="row"><span className="ic"><MessageCircle size={17} /></span><span className="tx"><b dir="ltr">{b.whatsapp}</b></span></div> : null}
        {([[social(b.instagram, "https://www.instagram.com/"), AtSign, "Instagram"], [social(b.facebook, "https://www.facebook.com/"), Globe, "Facebook"], [social(b.tiktok, "https://www.tiktok.com/@"), Music2, "TikTok"]] as const).map(([sl, Icon, net]) => sl ? (
          <a key={net} className="row" href={sl.href} target="_blank" rel="noopener"><span className="ic"><Icon size={17} /></span><span className="tx"><b dir="ltr">{sl.label}</b><small>{net}</small></span></a>) : null)}
        <button className="row" onClick={copy}><span className="ic">{copied ? <Check size={17} /> : <Copy size={17} />}</span><span className="tx"><b>{copied ? t(lang, "copied") : t(lang, "share")}</b><small className="one" dir="ltr" title={b.link}>{midTrunc(b.link, 30)}</small></span></button>
      </div>
      <a className="inf-ad" href="https://dinelabs.co" target="_blank" rel="noopener"><span>{t(lang, "getPage")}</span><span className="wm"><img src="/img/dinelabs-mark.svg" alt="" />dinelabs</span></a>
      {exit ? <p className="inf-by"><button className="link mute" onClick={exit}>{t(lang, "allDemo")}</button></p> : null}
    </Sheet>);
}

/** The store's languages. English and Arabic are written by people; any other is the page translated by Google. */
export function LangSheet({ open, onClose, setLang }: { open: boolean; onClose: () => void; setLang: (l: Lang) => void }) {
  const { store, lang, ar } = useC();
  const auto = useAutoLang(store.slug);
  return (
    <Sheet open={open} onClose={onClose} title={t(lang, "language")} side>
      {store.branch.languages.map((l) => {
        const human = l === "en" || l === "ar";
        const on = auto ? auto === l : lang === l;
        return (
          <button key={l} className="row" aria-pressed={on} onClick={() => {
            if (on) { onClose(); return; }
            if (!human) { startAutoTranslate(store.slug, l); return; }
            setLang(l as Lang); onClose();
            if (auto) stopAutoTranslate(store.slug);
          }}>
            <Flag l={l} size={28} />
            <span className="tx"><b className="notranslate" translate="no">{langName(l, ar)}</b>{!human ? <small>{t(lang, "aiNote")}</small> : null}</span>
            {on ? <span className="end"><Check size={18} /></span> : null}
          </button>);
      })}
    </Sheet>);
}
