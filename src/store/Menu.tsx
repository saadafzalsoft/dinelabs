import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpLeft, Search, SearchX, X } from "lucide-react";
import { tr, type Label, type Product } from "../data/types";
import { t } from "../ui/strings";
import { useC } from "./ctx";
import { Card, PopCard, Skeleton } from "./Cards";
import { InfoBtn, LangPill } from "./Header";
import { offsetInView, safeTop, scrollToEl, scrollerOf } from "./scroll";
import { useEdgeFade } from "./fade";
import { Usual } from "./Presets";

type Filter = "veg" | "vegan" | "nospicy";
const FILTERS: [Filter, "fVeg" | "fVegan" | "fNoSpicy", (p: Product) => boolean][] = [
  ["veg", "fVeg", (p) => p.labels.some((l: Label) => l === "Vegetarian" || l === "Vegan")],
  ["vegan", "fVegan", (p) => p.labels.includes("Vegan")],
  ["nospicy", "fNoSpicy", (p) => !p.labels.includes("Spicy")],
];
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The search placeholder cycles through real dishes ("Try “Pepperoni Party”") so people see what they can type. */
function useRotating(words: string[], on: boolean) {
  const [i, setI] = useState(0);
  useEffect(() => { if (!on || words.length < 2 || reduced()) return; const id = setInterval(() => setI((x) => (x + 1) % words.length), 2600); return () => clearInterval(id); }, [on, words.length]);
  return words[i % Math.max(1, words.length)] || "";
}
function SearchField({ q, setQ, inputRef, words, onEnter }: { q: string; setQ: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>; words: string[]; onEnter?: () => void }) {
  const { lang } = useC();
  const word = useRotating(words, !q);
  return (
    <label className="srch">
      <Search size={18} />
      <span className="in-w">
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoComplete="off" aria-label={t(lang, "search")}
          onKeyDown={(e) => { if (e.key === "Enter") onEnter?.(); }} />
        {!q ? <span className="ph" aria-hidden><span key={word}>{word ? t(lang, "tryX", { x: word }) : t(lang, "searchFood")}</span></span> : null}
      </span>
      {q ? <button type="button" className="x" aria-label={t(lang, "clear")} onClick={() => setQ("")}><X size={15} /></button> : null}
    </label>);
}

/** A sideways row of photo cards above the menu: a featured category, or the popular items. */
function PhotoRow({ id, title, items }: { id: string; title: string; items: Product[] }) {
  const fade = useEdgeFade<HTMLDivElement>();
  return (
    <section className="msec pop" aria-labelledby={"pop-" + id}><h2 id={"pop-" + id} className="sec-h head">{title}</h2>
      <div className="hscroll fade" ref={fade}>{items.map((p, i) => <PopCard key={p.id} p={p} i={i} />)}</div></section>);
}

export function Menu({ loading }: { loading?: boolean }) {
  const { store, lang, preset, br } = useC();
  const [q, setQ] = useState(""); const [searching, setSearching] = useState(false); const [filters, setFilters] = useState<Filter[]>([]);
  const [active, setActive] = useState<string>(""); const [stuck, setStuck] = useState(false); const [minH, setMinH] = useState(0);
  const nav = useRef<HTMLElement>(null), sentinel = useRef<HTMLDivElement>(null), chips = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const secs = useRef<Record<string, HTMLElement | null>>({});
  const chipsFadeRef = useEdgeFade<HTMLDivElement>(), sugFade = useEdgeFade<HTMLDivElement>();
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);

  const cats = useMemo(() => store.categories.filter((c) => !c.hidden), [store]);
  // A dish whose categories are all hidden is hidden too: it mustn't surface in the photo row or search ideas.
  const shown = useMemo(() => { const ok = new Set(cats.map((c) => c.id)); return store.products.filter((p) => p.cats.some((id) => ok.has(id))); }, [store, cats]);
  const n = q.trim().toLowerCase();
  const match = (p: Product) => (!n || [p.name.en, p.name.ar, p.desc?.en, p.desc?.ar].some((x) => x?.toLowerCase().includes(n))) && filters.every((f) => FILTERS.find((x) => x[0] === f)![2](p));
  const filtering = !!n || filters.length > 0;
  const sections = cats.map((c) => ({ c, ps: store.products.filter((p) => p.cats.includes(c.id)).filter(match) })).filter((s) => s.ps.length);
  const hits = new Set(sections.flatMap((s) => s.ps.map((p) => p.id))).size;
  // The photo rows: Branding's pick first, then every category switched to Featured in Manager → Categories, then the
  // popular items unless Branding picked a category instead. Items with a photo lead; the ones without still show.
  const rows = useMemo(() => {
    const pick = store.featured && store.featured !== "popular" ? cats.find((c) => c.id === store.featured) : undefined;
    const feat = [...(pick ? [pick] : []), ...cats.filter((c) => c.featured && c !== pick)]
      .map((c) => { const ps = shown.filter((p) => p.cats.includes(c.id) && !p.stock); return { id: c.id, title: tr(c.name, lang), items: [...ps.filter((p) => p.photo), ...ps.filter((p) => !p.photo)] }; })
      .filter((r) => r.items.length);
    const popular = pick ? [] : shown.filter((p) => p.popular && p.photo && !p.stock);
    return popular.length > 1 ? [...feat, { id: "popular", title: t(lang, "popular"), items: popular }] : feat;
  }, [store, cats, shown, lang]);
  // Ideas for the search box: popular dishes first.
  const words = useMemo(() => [...shown.filter((p) => p.popular), ...shown.filter((p) => !p.popular)].filter((p) => !p.stock).slice(0, 6).map((p) => tr(p.name, lang)), [shown, lang]);

  // Pinned bar: shows the store's name once the header has scrolled away; the category chip follows the section on screen.
  useEffect(() => {
    const el = nav.current; if (!el) return; const sc = scrollerOf(el); const tgt: HTMLElement | Window = sc || window;
    let raf = 0;
    const tick = () => { raf = 0; if (!nav.current || !sentinel.current) return;
      const st = safeTop(nav.current); setStuck(offsetInView(sentinel.current, sc) < st + 1);
      const vh = sc ? sc.clientHeight : window.innerHeight; const line = st + nav.current.offsetHeight + Math.min(160, vh * 0.25); let cur = "";
      for (const s of sections) { const e = secs.current[s.c.id]; if (e && offsetInView(e, sc) <= line) cur = s.c.id; }
      setActive(cur || sections[0]?.c.id || ""); };
    const on = () => { if (!raf) raf = requestAnimationFrame(tick); };
    tgt.addEventListener("scroll", on, { passive: true }); tick();
    return () => { tgt.removeEventListener("scroll", on); if (raf) cancelAnimationFrame(raf); };
  }, [sections.map((s) => s.c.id).join()]); // eslint-disable-line
  // The dark pill slides from chip to chip, and the row scrolls to keep the active chip in view.
  useLayoutEffect(() => {
    const row = chips.current, c = row?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (!row || !c || searching) { setInd(null); return; }
    setInd({ x: c.offsetLeft, w: c.offsetWidth });
    const cr = c.getBoundingClientRect(), rr = row.getBoundingClientRect();
    if (cr.left < rr.left + 8 || cr.right > rr.right - 8) row.scrollBy({ left: (cr.left + cr.width / 2 - (rr.left + rr.width / 2)) / (rr.width / row.offsetWidth || 1), behavior: reduced() ? "auto" : "smooth" });
  }, [active, searching, lang, sections.length]);
  const go = (id: string) => { const e = secs.current[id], nv = nav.current; if (e && nv) scrollToEl(e, safeTop(nv) + nv.offsetHeight + 8); };
  // While searching, the results area keeps at least a screen of height so the bar stays pinned as results shrink.
  const startSearch = () => { const sc = nav.current && scrollerOf(nav.current); setMinH(sc ? sc.clientHeight : window.innerHeight); setSearching(true);
    setTimeout(() => { const nv = nav.current, sn = sentinel.current; if (nv && sn) scrollToEl(sn, safeTop(nv) - 18); input.current?.focus({ preventScroll: true }); }, 30); };
  const endSearch = () => { setQ(""); setFilters([]); setSearching(false); setMinH(0); };
  const toggle = (f: Filter) => setFilters((fs) => (fs.includes(f) ? fs.filter((x) => x !== f) : [...fs, f]));
  const showFilters = store.products.some((p) => p.labels.length);

  return (
    <div className="mn">
      {preset === "coffee" && !loading ? <Usual /> : null}
      {!searching && !loading ? rows.map((r) => <PhotoRow key={r.id} {...r} />) : null}
      <div ref={sentinel} aria-hidden style={{ height: 1 }} />
      <nav ref={nav} className={"nav" + (stuck ? " stuck" : "") + (searching ? " searching" : "")} aria-label={t(lang, "categories")}>
        <div className="nav-id" aria-hidden={!stuck} inert={!stuck}>
          {store.logo && br.header !== "name" ? <img src={store.logo} alt="" /> : null}<b className="one">{tr(store.brandName, lang)}</b><span className="grow" /><LangPill plain /><InfoBtn plain />
        </div>
        {searching ? (
          <div className="nav-srch">
            <SearchField q={q} setQ={setQ} inputRef={input} words={words} onEnter={() => input.current?.blur()} />
            <button className="link" onClick={endSearch}>{t(lang, "cancel")}</button>
          </div>) : null}
        <div className="tabs fade" ref={(e) => { chips.current = e; chipsFadeRef.current = e; }}>
          {ind ? <span className="tab-ind" aria-hidden style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} /> : null}
          {!searching ? <button className="ibtn tab-srch" aria-label={t(lang, "search")} onClick={startSearch}><Search size={18} /></button> : null}
          {searching && showFilters ? FILTERS.map(([f, k]) => <button key={f} className="chip" aria-pressed={filters.includes(f)} onClick={() => toggle(f)}>{t(lang, k)}</button>)
            : !searching ? sections.map((s) => <button key={s.c.id} data-id={s.c.id} className="tab" aria-current={active === s.c.id} onClick={() => go(s.c.id)}>{tr(s.c.name, lang)}</button>) : null}
        </div>
      </nav>
      <div style={{ minHeight: searching ? minH : undefined }}>
      {searching && !n && !filters.length ? (
        <div className="sugg">
          <h2 className="sh-h3">{t(lang, "popularSearches")}</h2>
          <div className="hscroll fade sugg-tags" ref={sugFade}>{words.map((w) => <button key={w} className="chip" onClick={() => setQ(w)}><ArrowUpLeft size={14} className="flip" />{w}</button>)}</div>
          <h2 className="sh-h3">{t(lang, "browseCats")}</h2>
          <div>{sections.map((s) => <button key={s.c.id} className="row" onClick={() => { endSearch(); setTimeout(() => go(s.c.id), 60); }}><span className="tx"><b>{tr(s.c.name, lang)}</b></span><span className="end">{s.ps.length}</span></button>)}</div>
        </div>
      ) : loading ? <Skeleton /> : filtering && !hits ? (
        <div className="empty" role="status"><span className="ic"><SearchX size={24} /></span><b>{n ? t(lang, "noResults", { q }) : t(lang, "noFilterResults")}</b><span>{t(lang, "noResultsSub")}</span><button className="link" onClick={() => { setQ(""); setFilters([]); }}>{t(lang, "clear")}</button></div>
      ) : !sections.length ? (
        <div className="empty"><b>{t(lang, "menuSoon")}</b><span>{t(lang, "menuSoonSub")}</span></div>
      ) : <>
        {filtering ? <p className="count" role="status">{hits === 1 ? t(lang, "result1") : t(lang, "results", { n: hits })}</p> : null}
        {sections.map(({ c, ps }) => (
          <section className="msec" key={c.id} ref={(e) => { secs.current[c.id] = e; }} aria-labelledby={"h-" + c.id}>
            <h2 id={"h-" + c.id} className="sec-h head">{tr(c.name, lang)}</h2>
            <div className={"items " + br.layout}>{ps.map((p, i) => <Card key={p.id} p={p} hl={n} i={i} />)}</div>
          </section>))}
      </>}
      </div>
      <div style={{ height: 32 }} />
    </div>);
}
