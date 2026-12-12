// Pieces only some presets show: coffee shops get "Your usual".
import { RotateCcw } from "lucide-react";
import { tr } from "../data/types";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { linePrice, summary } from "./lines";

/** Coffee shops: the last order on this device, one tap to add it again (people order the same drink most days). */
export function Usual() {
  const { store, lang, m, lastOrder, addAll, canOrder, notify } = useC();
  if (!lastOrder || !canOrder) return null;
  const ls = lastOrder.lines.filter((l) => { const p = store.products.find((x) => x.id === l.id); return p && !p.stock; });
  if (!ls.length) return null;
  const first = store.products.find((x) => x.id === ls[0].id)!;
  const text = ls.map((l) => { const p = store.products.find((x) => x.id === l.id)!; const s = summary(store, l, lang); return tr(p.name, lang) + (s ? ` · ${s}` : "") + (l.qty > 1 ? ` ×${l.qty}` : ""); }).join(", ");
  const total = ls.reduce((a, l) => a + linePrice(store, l), 0);
  return (
    <section className="usual" aria-labelledby="usual-h">
      {first.photo ? <img src={first.photo} alt="" /> : <span className="ic" aria-hidden><RotateCcw size={20} /></span>}
      <div className="tx"><h2 id="usual-h"><RotateCcw size={14} />{t(lang, "yourUsual")}</h2><p>{text}</p></div>
      <button className="btn pri sm" onClick={(e) => { addAll(ls, e.currentTarget); notify(t(lang, "usualAdded")); }}>{t(lang, "addUsual", { v: m(total) })}</button>
    </section>);
}
