import { Bike, ChevronDown, MapPin, Megaphone, ShoppingBag, Utensils } from "lucide-react";
import { tr } from "../data/types";
import { openLine, orderTypes } from "../data/logic";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { Flag, MenuLines } from "./Flag";
import { Offers } from "./Offers";
import { useAutoLang } from "./autoTranslate";

const LNAME: Record<string, [string, string]> = { en: ["English", "الإنجليزية"], ar: ["Arabic", "العربية"], fr: ["French", "الفرنسية"] };
/** Any other language a store adds ("tr" → "Turkish" / "التركية"), from the browser's own list of language names. */
const anyLangName = (l: string, ar: boolean) => {
  try { return new Intl.DisplayNames([ar ? "ar" : "en"], { type: "language" }).of(l) || l; } catch { return l; }
};
export const langName = (l: string, ar: boolean) => LNAME[l]?.[ar ? 1 : 0] || anyLangName(l, ar);

/** Language: the round flag of the current language and a ▾, so it reads as something to choose. */
export function LangPill({ plain }: { plain?: boolean }) {
  const { store, lang, ar, open } = useC();
  const shown = useAutoLang(store.slug) || lang;
  return <button className={"tl tl-lang" + (plain ? " plain" : "")} aria-label={`${t(lang, "language")}: ${langName(shown, ar)}`} onClick={() => open("lang")}><Flag l={shown} /><ChevronDown size={15} strokeWidth={2.4} /></button>;
}
/** The store's info (hours, contact, sharing) behind a "menu" icon. */
export function InfoBtn({ plain }: { plain?: boolean }) {
  const { lang, open } = useC();
  return <button className={"tl tl-ic" + (plain ? " plain" : "")} aria-label={t(lang, "info")} onClick={() => open("info")}><MenuLines /></button>;
}
/** "Hamra ▾": only for brands with several branches. */
export function BranchPill({ plain }: { plain?: boolean }) {
  const { store, lang, open, setBranch } = useC();
  if ((store.branches?.length || 0) < 2 || !setBranch) return null;
  return (
    <button className={"tl tl-br" + (plain ? " plain" : "")} aria-label={`${t(lang, "branch")}: ${tr(store.branch.name, lang)}`} onClick={() => open("branch")}>
      <MapPin size={15} strokeWidth={2.2} /><span className="one">{tr(store.branch.name, lang)}</span><ChevronDown size={15} strokeWidth={2.4} />
    </button>);
}

/** One line of facts under the name, like delivery apps: open status · delivery time · delivery fee (or pickup time). */
function Meta() {
  const { store, lang, os, m } = useC();
  const b = store.branch, types = orderTypes(b).filter((x) => x.type !== "dinein");
  const del = types.find((x) => x.type === "delivery"), pick = types.find((x) => x.type === "pickup"), zones = b.delivery.zones;
  const statusCls = os.kind === "open" ? (os.closingSoon ? "warn" : "ok") : "bad";
  const until = (x: { until?: string }) => (x.until ? t(lang, "pausedUntil", { t: x.until }) : t(lang, "paused"));
  const fee = zones.length ? Math.min(...zones.map((z) => z.fee)) : 0;
  return (<>
    <p className={"hd-st " + statusCls}><i className="dot" aria-hidden />{openLine(os, lang)}</p>
    <p className="hd-meta">
      {del && !del.paused && zones.length ? <>
        <span className="mi"><Bike size={16} aria-hidden /><span className="sr">{t(lang, "delivery")}: </span>{t(lang, "minutes", { a: zones[0].time[0], b: zones[zones.length - 1].time[1] })}</span>
        <span className="mi">{fee ? t(lang, "fee", { v: m(fee) }) : t(lang, "freeDelivery")}</span>
      </> : null}
      {del && del.paused ? <span className="mi warn"><Bike size={16} aria-hidden />{t(lang, "delivery")} · {until(del)}</span> : null}
      {pick && (!del || del.paused) ? <span className="mi"><ShoppingBag size={16} aria-hidden />{pick.paused ? until(pick) : t(lang, "pickupIn", { n: b.pickup.readyMin })}</span> : null}
    </p>
  </>);
}

/** The top of the menu: cover (optional), identity and one line of facts. Pickup or delivery is chosen at checkout;
 *  dine-in only appears after scanning a table's QR code. */
export function Header() {
  const { store, br, lang, table, tableOff } = useC();
  const b = store.branch;
  const cover = br.cover && !!store.cover;
  const showLogo = br.header !== "name" && !!store.logo, showName = br.header !== "logo" || !store.logo;
  return (
    <header className={"hd " + (cover ? "cov" : "flat") + (showLogo ? "" : " nologo")}>
      {cover ? <div className="hd-cover"><img src={store.cover} alt="" fetchPriority="high" /></div> : null}
      <div className="wrap hd-bar"><BranchPill plain={!cover} /><span className="grow" /><LangPill plain={!cover} /><InfoBtn plain={!cover} /></div>
      <div className="wrap hd-main">
        {showLogo ? <img className="hd-logo" src={store.logo} alt={showName ? "" : tr(store.brandName, lang)} /> : null}
        <div className="hd-id">
          <h1 className={"head hd-name notranslate" + (showName ? "" : " sr")} translate="no">{tr(store.brandName, lang)}</h1>
          <Meta />
        </div>
      </div>
      {table ? <div className="wrap"><p className="note hd-table"><Utensils size={18} /><span><b>{t(lang, "table", { n: table })}</b> · {tableOff ? t(lang, "tableOffBar") : t(lang, "dineinHere", { n: table })}</span></p></div> : null}
      {store.announcement && b.plan === "premium" ? <div className="wrap"><p className="hd-ann"><Megaphone size={16} />{tr(store.announcement, lang)}</p></div> : null}
      <Offers />
    </header>);
}
