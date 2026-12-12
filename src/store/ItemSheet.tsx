import { useEffect, useRef, useState } from "react";
import { Check, Minus, NotebookPen, Plus, Trash2, X } from "lucide-react";
import { tr, type AddonGroup, type Product } from "../data/types";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { Sheet } from "./Sheet";
import { Labels } from "./Cards";
import { defaults, groupsOf, missing, mkLine, unitPrice, type Line, type Opts } from "./lines";

/** The item: photo, description, labels and the store's add-ons. Price updates as you choose. Tapping Add with a
 *  required choice missing scrolls to it instead of failing silently. Editing a basket line reuses the same sheet. */
export function ItemSheet({ open, onClose, p, edit }: { open: boolean; onClose: () => void; p: Product; edit?: Line }) {
  const { store, lang, m, canOrder, blocked, save, remove, preset, unitLine, stockLine } = useC();
  const groups = groupsOf(store, p);
  const stepBy = 1;
  const [opts, setOpts] = useState<Opts>(() => edit?.opts ? structuredClone(edit.opts) : defaults(store, p));
  const [qty, setQty] = useState(edit?.qty || stepBy);
  const [note, setNote] = useState(edit?.note || ""); const [noting, setNoting] = useState(!!edit?.note);
  const [miss, setMiss] = useState<{ id: string; n: number } | null>(null); // group to flag, n re-triggers the shake
  const [maxHit, setMaxHit] = useState<{ id: string; n: number } | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const body = useRef<HTMLDivElement>(null), addBtn = useRef<HTMLButtonElement>(null), gref = useRef<Record<string, HTMLElement | null>>({});
  const photo = p.photo;

  const total = unitPrice(store, p, opts) * qty;
  const todo = missing(store, p, opts);
  useEffect(() => { if (miss && !todo.some((g) => g.id === miss.id)) setMiss(null); }, [opts]); // eslint-disable-line

  const pick = (g: AddonGroup, id: string) => setOpts((o) => {
    const cur = o[g.id] || [];
    if (g.type === "one") return { ...o, [g.id]: cur[0] === id && !g.required ? [] : [id] };
    if (cur.includes(id)) return { ...o, [g.id]: cur.filter((x) => x !== id) };
    if (g.max && cur.length >= g.max) { setMaxHit((h) => ({ id: g.id, n: (h?.n || 0) + 1 })); return o; }
    return { ...o, [g.id]: [...cur, id] };
  });
  const submit = () => {
    if (todo.length) {
      const g = todo[0], el = gref.current[g.id], sc = body.current;
      if (el && sc) sc.scrollTo({ top: el.offsetTop - (photo ? 64 : 8), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      setMiss((x) => ({ id: g.id, n: (x?.n || 0) + 1 }));
      return;
    }
    save(mkLine(p.id, qty, opts, note), edit?.key, addBtn.current);
    onClose();
  };
  const qLabel = (q: number) => String(q);
  const sub = (g: AddonGroup) => (g.type === "one" ? t(lang, "pick1") : g.type === "remove" ? t(lang, "anyRemove") : g.max ? t(lang, "upTo", { n: g.max }) : t(lang, "any"));
  const name = tr(p.name, lang);

  return (
    <Sheet open={open} onClose={onClose} title={name} dialog bare cls={"isheet" + (photo ? "" : " nophoto")}>
      <button className="is-x" aria-label={t(lang, "close")} onClick={onClose}><X size={20} /></button>
      <div className="is-body" ref={body} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > (photo ? 180 : 8))}>
        <div className={"is-bar" + (scrolled ? " on" : "")} aria-hidden={!scrolled}><b>{name}</b></div>
        {photo ? <div className="is-ph"><img src={photo} alt="" /></div> : null}
        <div className="is-in">
          <h2 className="head is-name">{name}</h2>
          <div className="is-meta"><span className="is-price">{m(p.price)}</span>{unitLine(p) ? <span className="mute">{unitLine(p)}</span> : null}<Labels p={p} max={3} /></div>
          {p.desc ? <p className="is-desc">{tr(p.desc, lang)}</p> : null}

          {/* Sizes and add-ons are part of the menu: show them even while the store is closed, so customers
              can see what's on offer. The footer still explains why it can't be added right now. */}
          {!p.stock ? groups.map((g) => {
            const sel = opts[g.id] || [], done = sel.length > 0, full = !!g.max && sel.length >= g.max;
            const flag = miss?.id === g.id;
            return (
              <section key={g.id} className={"is-g" + (flag ? " miss" : "")} ref={(e) => { gref.current[g.id] = e; }} aria-labelledby={"g-" + g.id}>
                <div className="is-gh" key={flag ? miss!.n : 0}>
                  <div><h3 id={"g-" + g.id}>{tr(g.name, lang)}</h3><small>{flag ? t(lang, "missing") : sub(g)}</small></div>
                  {g.required ? <span className={"is-req" + (done ? " ok" : "")}>{done ? <><Check size={13} strokeWidth={3} />{t(lang, "done")}</> : t(lang, "required")}</span> : <span className="is-opt">{t(lang, "optional")}</span>}
                </div>
                {/* Coffee shops: short single choices (size, milk) as big tiles you tap with a thumb. */}
                {preset === "coffee" && g.type === "one" && g.options.length <= 4 ? (
                  <div role="radiogroup" aria-labelledby={"g-" + g.id} className={"is-tiles n" + g.options.length}>
                    {g.options.map((o) => { const on = sel.includes(o.id), [nm, sz] = tr(o.name, lang).split(" · ");
                      return (
                        <button key={o.id} role="radio" aria-checked={on} disabled={!o.inStock} className={"is-tile" + (on ? " on" : "")} onClick={() => o.inStock && pick(g, o.id)}>
                          <b>{nm}</b>{sz ? <small>{sz}</small> : null}
                          <small className="pr" dir={o.inStock && o.price ? "ltr" : undefined}>{!o.inStock ? t(lang, "soldOut") : o.price ? "+" + m(o.price) : "\u00a0"}</small>
                        </button>); })}
                  </div>
                ) : <div role={g.type === "one" ? "radiogroup" : "group"} aria-labelledby={"g-" + g.id}>
                  {g.options.map((o) => {
                    const on = sel.includes(o.id), off = !o.inStock || (full && !on && g.type === "several");
                    return (
                      <button key={o.id} className={"is-o" + (on ? " on" : "")} role={g.type === "one" ? "radio" : "checkbox"} aria-checked={on} disabled={!o.inStock} aria-disabled={off} onClick={() => o.inStock && pick(g, o.id)} data-dim={off || undefined}>
                        <span className={g.type === "one" ? "radio" : "check"} aria-hidden>{on && g.type !== "one" ? <Check size={14} strokeWidth={3} /> : null}</span>
                        <span className="nm">{tr(o.name, lang)}</span>
                        <span className="pr" dir={o.inStock && o.price ? "ltr" : undefined}>{!o.inStock ? t(lang, "soldOut") : o.price ? "+" + m(o.price) : ""}</span>
                      </button>);
                  })}
                </div>}
                {g.max && maxHit?.id === g.id ? <p className="is-max" key={maxHit.n} role="status">{t(lang, "maxHit", { n: g.max })}</p> : null}
              </section>);
          }) : null}

          {canOrder && !p.stock ? (noting ? (
            <label className="is-note"><span>{t(lang, "note")}</span>
              <textarea value={note} maxLength={140} rows={2} autoFocus={!edit?.note} placeholder={t(lang, preset === "coffee" ? "notePhCafe" : "notePh")} onChange={(e) => setNote(e.target.value)} />
              <small>{note.length}/140</small></label>
          ) : <button className="is-addnote" onClick={() => setNoting(true)}><NotebookPen size={17} />{t(lang, "addNote")}</button>) : null}
        </div>
      </div>

      <div className="is-foot">
        {p.stock ? <div className="is-why">{stockLine(p)}</div>
          : !canOrder ? <div className="is-why">{blocked}</div>
          : <>
            <div className="step lg" aria-label={t(lang, "qtyLabel")}>
              <button aria-label="−" disabled={qty <= stepBy && !edit} onClick={() => (qty <= stepBy && edit ? (remove(edit.key), onClose()) : setQty((q) => +(q - stepBy).toFixed(2)))}>{qty <= stepBy && edit ? <Trash2 size={17} /> : <Minus size={18} />}</button>
              <span key={qty} aria-live="polite">{qLabel(qty)}</span>
              <button aria-label="+" onClick={() => setQty((q) => +(q + stepBy).toFixed(2))}><Plus size={18} /></button>
            </div>
            <button ref={addBtn} className={"btn pri split is-add" + (todo.length ? " pending" : "")} onClick={submit}>
              <span className="lbl"><span className="lf">{edit ? t(lang, "updateBtn") : qty > 1 ? t(lang, "addNBtn", { n: qty }) : t(lang, "addBtn")}</span><span className="ls">{edit ? t(lang, "updateBtn") : qty > 1 ? t(lang, "addNShort", { n: qty }) : t(lang, "addShort")}</span></span>
              <span className="tot" key={total}>{m(total)}</span>
            </button>
          </>}
      </div>
    </Sheet>);
}
