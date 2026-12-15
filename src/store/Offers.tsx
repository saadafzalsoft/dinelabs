// Running promotions on the store page: a row of offers under the header, "Add $8 more for free delivery" in the
// basket and at checkout, and a "−15%" tag on products that have their own discount. The amounts come from the
// same promoTotals() the server uses, so what the customer is promised is what they're charged.
import { BadgePercent, Bike, Check } from "lucide-react";
import { type Lang, type OrderType, type Product, type Promotion } from "../data/types";
import { orderTypes } from "../data/logic";
import { t } from "../ui/strings";
import { useC } from "./ctx";

const pctOf = (v: number) => (Math.round(v * 10) / 10).toString();

/** What the offer gives, without its minimum: "15% off everything", "$5 off your order", "Free delivery". */
function gives(p: Promotion, lang: Lang, m: (v: number) => string) {
  if (p.kind === "free_delivery") return t(lang, "freeDelivery");
  if (p.pct) return t(lang, p.productIds?.length ? "offPctSome" : "offPctAll", { n: pctOf(p.value) });
  return t(lang, "offAmt", { v: m(p.value) });
}

/** One line for an offer: "Free delivery over $30", "10% off everything · Pickup only". */
export function offerText(p: Promotion, lang: Lang, m: (v: number) => string) {
  let x = p.kind === "free_delivery" && p.minOrder ? t(lang, "offFreeOver", { v: m(p.minOrder) }) : gives(p, lang, m);
  if (p.kind !== "free_delivery" && p.minOrder) x = t(lang, "offOver", { x, v: m(p.minOrder) });
  if (p.types?.length && p.types.length < 3) x = t(lang, "offOnly", { x, t: p.types.map((ty) => t(lang, ty)).join(" / ") });
  return x;
}

// Promo codes are never listed: the store gives them to the customers it wants, who type them at checkout.
const shown = (p: Promotion) => p.kind !== "bogo" && p.kind !== "code";

/** The offers row under the header: the offers everyone gets. */
export function Offers() {
  const { store, lang, m } = useC();
  const list = store.promotions.filter(shown);
  if (!list.length) return null;
  return (
    <div className="wrap">
      <ul className="offers" aria-label={t(lang, "offers")}>
        {list.map((p) => {
          const Ic = p.kind === "free_delivery" ? Bike : BadgePercent;
          return (
            <li key={p.id}>
              <span className="offer"><Ic size={16} aria-hidden /><span>{offerText(p, lang, m)}</span></span>
            </li>);
        })}
      </ul>
    </div>);
}

/** "−15%" on a product that has its own automatic discount (codes are only for checkout). */
export function OffTag({ p }: { p: Product }) {
  const { store, type } = useC();
  const best = store.promotions
    .filter((x) => x.kind === "pct_some" && x.pct && x.productIds?.includes(p.id) && (!x.types?.length || x.types.includes(type)))
    .reduce((a, x) => Math.max(a, x.value), 0);
  return best > 0 ? <span className="it-off">−{pctOf(best)}%</span> : null;
}

/**
 * The next offer the customer can reach by adding to the basket, with a bar: "Add $8.00 more for free delivery".
 * In the basket (before pickup or delivery is chosen) free delivery counts when the store delivers; at checkout,
 * only for delivery. Once reached: "You've unlocked free delivery".
 */
export function Unlock({ subtotal, stage }: { subtotal: number; stage: "basket" | "checkout" }) {
  const { store, lang, m, type } = useC();
  if (subtotal <= 0) return null;
  const delivers = orderTypes(store.branch).some((x) => x.type === "delivery" && !x.paused) && !!store.branch.delivery.zones.length;
  const forType = (p: Promotion, ty: OrderType) => !p.types?.length || p.types.includes(ty);
  type Goal = { min: number; free: boolean; x: string };
  const goals: Goal[] = [];
  for (const p of store.promotions) {
    if (!p.minOrder || p.kind === "code" || p.kind === "bogo" || p.kind === "pct_some") continue;
    if (p.kind === "free_delivery") { if (delivers && (stage === "basket" || type === "delivery")) goals.push({ min: p.minOrder, free: true, x: "" }); continue; }
    if (stage === "checkout" ? forType(p, type) : true) goals.push({ min: p.minOrder, free: false, x: gives(p, lang, m) });
  }
  if (!goals.length) return null;
  const next = goals.filter((g) => g.min > subtotal).sort((a, b) => a.min - b.min)[0];
  const got = goals.filter((g) => g.min <= subtotal).sort((a, b) => b.min - a.min)[0];
  return (
    <div className="unlock" role="status">
      {got ? <p className="unlock-got"><Check size={16} aria-hidden />{got.free ? t(lang, "gotFree") : t(lang, "gotDeal", { x: got.x })}</p> : null}
      {next ? <>
        <p className="unlock-next">{next.free ? t(lang, "unlockFree", { v: m(next.min - subtotal) }) : t(lang, "unlockDeal", { v: m(next.min - subtotal), x: next.x })}</p>
        <span className="unlock-bar" aria-hidden><i style={{ width: `${Math.min(100, Math.round((subtotal / next.min) * 100))}%` }} /></span>
      </> : null}
    </div>);
}

