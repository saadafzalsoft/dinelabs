"use client";
// Manager → Branding. Four sections (one open at a time, each showing what's set while closed), and beside them the
// real store page in a phone frame, updated as the owner edits. Every change is saved as a draft; Publish puts the
// draft live on every branch; Discard goes back to what's published.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleCheck, ExternalLink, Image as ImageIcon, Info, LayoutTemplate, Monitor, Palette, Pencil, Smartphone, SquareDashed, Store as StoreIcon, TriangleAlert, Type, Upload } from "lucide-react";
import { CORNERS, DERIVE, FONTS, THEMES, mix, ratio, readLogoColors, resolveColors, type Branding, type CornerKey, type Hex, type LayoutKey } from "@/theme/engine";
import type { Store } from "@/data/types";
import { isHex, sameDoc, type BrandingDoc, type BrandingState } from "./doc";
import { FONT_AR, KIND_NOTE, KINDS, LANG_NAMES, RTL_LANGS, mt, type MKey, type MLang } from "./strings";
import "./branding.css";

type Role = "bg" | "ink" | "accent";
const ROLE_SW: Record<Role, Hex[]> = {
  bg: ["#FFFFFF", "#FAFAF7", "#FFF7F3", "#FFFAEE", "#F7F7EF", "#F6F9FC", "#FFF6F7", "#F4F1FF", "#14110F", "#1E1412", "#0F1A15", "#0F1626"],
  ink: ["#14110F", "#2B1410", "#2A1E05", "#1E2414", "#0F2233", "#2E0F16", "#3A3A38", "#FFFFFF", "#F4F4F3", "#FFF7E6", "#EEF3EF", "#E8EEF8"],
  accent: ["#C2300B", "#E3A21A", "#56702F", "#1E5FA8", "#B8325A", "#6B3FD1", "#0E8A7E", "#14110F", "#FF6A3D", "#FFC52E", "#7FD1A0", "#8FB8FF"],
};
// Small details each style draws on its card (the store page has the full set).
const LOOK_X: Record<string, { ls?: string; tt?: "uppercase"; sls?: string; stt?: "uppercase"; hs?: string }> = {
  minimal: { ls: "-0.03em" }, noir: { sls: "0.14em", stt: "uppercase" }, pop: { tt: "uppercase", hs: "2px 2px 0 #17120E" },
};
const MANAGER_FONTS = "https://fonts.googleapis.com/css2?family=" + FONTS.map((f) => f[4]).join("&family=") + "&family=Parkinsans:wght@400;500;600;700&family=Alexandria:wght@400;500;600;700&display=swap";

export function BrandingEditor({ slug, store, initial, lang = "en" }: { slug: string; store: Store; initial: BrandingState; lang?: MLang }) {
  const t = (k: MKey, v?: Record<string, string | number>) => mt(lang, k, v);
  const ar = lang === "ar";
  const [published, setPublished] = useState(initial.published);
  const [draft, setDraft] = useState(initial.draft);
  const [sec, setSec] = useState(2);
  const [role, setRole] = useState<Role>("accent");
  const [hexText, setHexText] = useState<string | null>(null);
  const [pvLang, setPvLang] = useState<"en" | "ar">(lang);
  const [pvOpen, setPvOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [logoCols, setLogoCols] = useState<Hex[]>(draft.branding.logoCols);
  const [logoSrc, setLogoSrc] = useState(store.logo || "");
  const [coverSrc, setCoverSrc] = useState(store.cover || "");
  const [uploadingKind, setUploadingKind] = useState<"logo" | "cover" | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // Full-screen preview on narrow screens: scale the phone to fit.
  const [k, setK] = useState(1);
  useEffect(() => {
    if (!pvOpen) {
      let active = true;
      Promise.resolve().then(() => { if (active) setK(1); });
      return () => { active = false; };
    }
    const fit = () => setK(Math.max(0.55, Math.min(1, (innerHeight - 200) / 651, (innerWidth - 32) / 300)));
    fit(); addEventListener("resize", fit); return () => removeEventListener("resize", fit);
  }, [pvOpen]);

  const b = draft.branding;
  const dirty = !sameDoc(draft, published);
  const branches = store.branches?.length ? store.branches : [store.branch];
  const n = branches.length;
  const free = branches.filter((x) => x.plan === "free").map((x) => x.name[ar ? "ar" : "en"]);
  const langs = store.branch.languages.length ? store.branch.languages : ["en"];
  const [bg, ink, accent] = resolveColors(b);
  const tr = ratio(ink, bg), acr = ratio(accent, bg);

  const set = (f: (d: BrandingDoc) => BrandingDoc) => setDraft((d) => f(d));
  const setB = (p: Partial<Branding>) => set((d) => ({ ...d, branding: { ...d.branding, ...p } }));
  const say = (m: string) => { setToast(m); setTimeout(() => setToast((x) => (x === m ? null : x)), 2600); };

  // Save the draft (debounced), so the full-size preview and other devices see it too.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!draft.brandName.trim()) return; // the field shows the problem; nothing invalid is saved
    const id = setTimeout(async () => {
      try { const r = await fetch(`/api/stores/${slug}/branding`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft }) }); if (!r.ok) throw new Error(); }
      catch { say(t("toastFailed")); }
    }, 400);
    return () => clearTimeout(id);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps

  // The phone preview: send it every change, and the language to show.
  const post = () => frame.current?.contentWindow?.postMessage({ type: "dl-branding", doc: draft, lang: pvLang }, location.origin);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: "dl-branding", doc: draft, lang: pvLang }, location.origin);
  }, [draft, pvLang]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.origin === location.origin && e.data?.type === "dl-preview-ready") {
        frame.current?.contentWindow?.postMessage({ type: "dl-branding", doc: draft, lang: pvLang }, location.origin);
      }
    };
    addEventListener("message", on); return () => removeEventListener("message", on);
  }, [draft, pvLang]);

  // Colours from the logo, offered first in Custom.
  useEffect(() => {
    if (!logoSrc) return;
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = readLogoColors(img);
        if (c.length) {
          const cols = c.slice(0, 3);
          setLogoCols(cols);
          const pad = (cols.length === 3 ? cols : [cols[0] || "#14110F", cols[1] || "#14110F", cols[2] || "#14110F"]) as Branding["logoCols"];
          setDraft((d) => ({ ...d, branding: { ...d.branding, logoCols: pad } }));
        }
      } catch { /* cross-origin logo: keep the saved ones */ }
    };
    img.src = logoSrc;
  }, [logoSrc]);

  const handleImageReplace = async (kind: "logo" | "cover", file?: File | null) => {
    if (!file || uploadingKind) return;
    setUploadingKind(kind);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const up = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await up.json().catch(() => ({}));
      if (!up.ok || !data?.url) throw new Error(data?.error || "Upload failed");
      const saveRes = await fetch("/api/tenant/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(kind === "logo" ? { logoUrl: data.url } : { coverUrl: data.url }),
      });
      if (!saveRes.ok) throw new Error("Could not update store settings");
      if (kind === "logo") setLogoSrc(data.url);
      else setCoverSrc(data.url);
      post();
      say(ar ? "تم تحديث الصورة" : "Image updated");
    } catch {
      say(t("toastFailed"));
    } finally {
      setUploadingKind(null);
    }
  };

  // Manager's own fonts and the seven store fonts (for the style cards and the font picker).
  useEffect(() => {
    if (document.getElementById("mb-fonts")) return;
    const l = document.createElement("link"); l.id = "mb-fonts"; l.rel = "stylesheet"; l.href = MANAGER_FONTS; document.head.appendChild(l);
  }, []);

  const publish = async () => {
    if (!dirty || busy || !draft.brandName.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/stores/${slug}/branding`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft }) });
      const r = await fetch(`/api/stores/${slug}/branding/publish`, { method: "POST" }); if (!r.ok) throw new Error();
      const st = (await r.json()) as BrandingState; setPublished(st.published); setPvOpen(false);
      say(n > 1 ? t("toastPublished", { n }) : t("toastPublishedOne"));
    } catch { say(t("toastFailed")); } finally { setBusy(false); }
  };
  const discard = async () => {
    setDraft(published); setHexText(null);
    try { await fetch(`/api/stores/${slug}/branding/discard`, { method: "POST" }); } catch { /* the next change saves the draft again */ }
    say(t("toastDiscarded"));
  };

  // What each closed section shows.
  const theme = THEMES.find((x) => x.id === b.theme);
  const headerSum = { logo: t("sumLogo"), name: t("sumName"), both: t("sumBoth") }[b.header];
  const catName = (id: string) => store.categories.find((c) => c.id === id)?.name[ar ? "ar" : "en"] || id;
  const featLabel = draft.featured === "popular" ? t("popular") : catName(draft.featured);
  const fontName = (i: number) => (ar ? FONT_AR[i] : FONTS[i][0]);
  const sums = [
    [draft.brandName || "—", b.cover ? t("coverOn") : t("coverOff"), headerSum].join(" · "),
    b.theme === "custom" ? t("custom") + " · " + fontName(b.font) : theme ? (ar ? theme.ar : theme.name) : "",
    [t(b.corners), t(b.layout)].join(" · "),
    [draft.announcement.on ? t("annOn") : t("annOff"), t("featuredSum", { x: featLabel })].join(" · "),
  ];
  const tog = (i: number) => setSec((x) => (x === i ? 0 : i));
  const roleHex = b.custom[role];
  const setColour = (hex: Hex) => { setB({ custom: { ...b.custom, [role]: hex.toUpperCase() as Hex } }); setHexText(null); };
  const logoSw = useMemo(() => [...logoCols, mix(logoCols[0], "#FFFFFF", 0.08), mix(logoCols[0], "#14110F", 0.15)], [logoCols]);
  const pvSrc = `/${slug}?preview=draft&embed=1&lang=${lang}`;

  return (
    <div className="mb" dir={ar ? "rtl" : "ltr"} lang={lang}>
      <header className="mb-top">
        <div className="mb-top-t">
          <h1>{t("title")}</h1>
          <p>{n > 1 ? t("sub", { n }) : t("subOne")}</p>
          {free.length && free.length < n ? <p className="mb-warn-t"><Info size={14} aria-hidden />{t("freeNote", { names: free.join(", ") })}</p> : null}
        </div>
        <div className="mb-top-a">
          <span className={"mb-pill" + (dirty ? " warn" : "")}><span className="dot" aria-hidden />{dirty ? t("unpublished") : n > 1 ? t("liveOn", { n }) : t("liveOne")}</span>
          {dirty ? <button className="mb-btn" onClick={discard}>{t("discard")}</button> : null}
          <button className="mb-btn pri mb-wide-only" onClick={publish} disabled={!dirty || busy || !draft.brandName.trim()}>
            {dirty ? <Upload size={16} aria-hidden /> : <Check size={16} aria-hidden />}{busy ? t("publishing") : dirty ? t("publishChanges") : t("published")}
          </button>
        </div>
      </header>

      <div className="mb-cols">
        <div className="mb-left">
          <Sec i={1} open={sec === 1} toggle={tog} sum={sums[0]} icon={<ImageIcon size={18} />} title={t("s1")}>
            <div className="mb-pad mb-fields">
              <label className="mb-fld">{t("brandName")}
                <input value={draft.brandName} maxLength={60} aria-invalid={!draft.brandName.trim()} onChange={(e) => set((d) => ({ ...d, brandName: e.target.value }))} />
                {!draft.brandName.trim() ? <span className="mb-err">{t("brandNameErr")}</span> : null}
              </label>
              <label className="mb-fld">{t("businessType")}
                <select value={draft.businessType} onChange={(e) => set((d) => ({ ...d, businessType: e.target.value as BrandingDoc["businessType"] }))}>
                  {KINDS.map(([v, en, a]) => <option key={v} value={v}>{ar ? a : en}</option>)}
                </select>
              </label>
            </div>
            <p className="mb-note mb-pad-x">{t("brandNote")}</p>
            <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: "none" }}
              onChange={(e) => { handleImageReplace("logo", e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={coverInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" style={{ display: "none" }}
              onChange={(e) => { handleImageReplace("cover", e.target.files?.[0]); e.target.value = ""; }} />
            <div className="mb-row">
              <span className="mb-thumb" style={{ backgroundImage: logoSrc ? `url(${logoSrc})` : undefined }} aria-hidden />
              <span className="mb-row-t"><b>{t("logo")}</b><span>{t("logoNote")}</span></span>
              <button className="mb-btn sm" type="button" disabled={uploadingKind === "logo"} onClick={() => logoInputRef.current?.click()}>
                {uploadingKind === "logo" ? "..." : t("replace")}
              </button>
            </div>
            <div className="mb-row">
              <span className={"mb-thumb wide" + (b.cover ? "" : " off")} style={{ backgroundImage: coverSrc ? `url(${coverSrc})` : undefined }} aria-hidden />
              <span className="mb-row-t"><b>{t("cover")}</b><span>{t("coverNote")}</span></span>
              {b.cover ? (
                <button className="mb-btn sm" type="button" disabled={uploadingKind === "cover"} onClick={() => coverInputRef.current?.click()}>
                  {uploadingKind === "cover" ? "..." : t("replace")}
                </button>
              ) : null}
              <Switch on={b.cover} label={t("showCover")} set={(v) => setB({ cover: v })} />
            </div>
            <div className="mb-row wrap">
              <span className="mb-row-t"><b>{t("headerShows")}</b><span>{t("headerNote")}</span></span>
              <Seg value={b.header} set={(v) => setB({ header: v })} items={[["logo", t("hLogo"), <ImageIcon key="i" size={15} />], ["name", t("hName"), <Type key="t" size={15} />], ["both", t("hBoth"), <LayoutTemplate key="b" size={15} />]]} />
            </div>
          </Sec>

          <Sec i={2} open={sec === 2} toggle={tog} sum={sums[1]} icon={<Palette size={18} />} title={t("s2")}>
            <div className="mb-pad mb-looks">
              {THEMES.map((l) => {
                const on = b.theme === l.id, d = DERIVE(l.bg, l.ink, l.accent), c = CORNERS[l.corners], x = LOOK_X[l.id] || {}, f = FONTS[l.font];
                return (
                  <button key={l.id} className="mb-look" aria-pressed={on} onClick={() => setB({ theme: l.id, corners: l.corners })}>
                    <span className="mb-look-pv" style={{ background: l.bg, color: l.ink, borderRadius: c.card }}>
                      <span className="mb-look-n" dir="auto" style={{ fontFamily: f[2], fontWeight: f[3], letterSpacing: x.ls || "-0.01em", textTransform: x.tt }}>{draft.brandName || store.brandName.en}</span>
                      <span className="mb-look-s" style={{ fontFamily: f[1], letterSpacing: x.sls, textTransform: x.stt, color: d.muted }}>{ar ? "مفتوح · 25–60 د" : "Open · 25–60 min"}</span>
                      <span className="mb-look-b">
                        <span style={{ background: l.accent, color: d.onAccent, borderRadius: c.btn, boxShadow: x.hs, fontFamily: f[1] }}>{ar ? "أضف" : "Add"}</span>
                        <span style={{ background: d.surface, borderRadius: c.btn }} />
                      </span>
                    </span>
                    <span className="mb-look-t"><b>{ar ? l.ar : l.name}{on ? <Check size={15} aria-hidden /> : null}</b><span>{ar ? l.noteAr : l.note}</span></span>
                  </button>);
              })}
              <button className="mb-look" aria-pressed={b.theme === "custom"} onClick={() => { if (b.theme === "custom") return; setB({ theme: "custom", custom: { bg, ink, accent }, font: theme ? theme.font : b.font }); }}>
                <span className="mb-look-pv mb-custom-pv">
                  <span className="mb-sw3">{[bg, ink, accent].map((c, i) => <span key={i} style={{ background: c }} />)}</span>
                  <span style={{ fontFamily: FONTS[b.theme === "custom" ? b.font : theme?.font ?? 0][2], fontWeight: FONTS[b.theme === "custom" ? b.font : theme?.font ?? 0][3] }}>Aa</span>
                </span>
                <span className="mb-look-t"><b>{t("custom")}{b.theme === "custom" ? <Check size={15} aria-hidden /> : null}</b><span>{t("customNote")}</span></span>
              </button>
            </div>
            {b.theme === "custom" ? (
              <div className="mb-custom">
                <b className="mb-h3">{t("yourColours")}</b>
                <div role="tablist" aria-label={t("colourToEdit")} className="mb-roles">
                  {(["bg", "ink", "accent"] as Role[]).map((k) => {
                    const warn = (k === "ink" && tr < 4.5) || (k === "accent" && acr < 3);
                    return (
                      <button key={k} role="tab" aria-selected={role === k} className="mb-role" onClick={() => { setRole(k); setHexText(null); }}>
                        <span className="mb-role-sw" style={{ background: b.custom[k] }} />
                        <span className="mb-role-t"><b>{t(k)}{warn ? <TriangleAlert size={13} aria-hidden className="mb-warn-ic" /> : null}</b><span dir="ltr">{b.custom[k]}</span></span>
                      </button>);
                  })}
                </div>
                <div className="mb-sws" aria-label={t("fromLogo")}>
                  {logoSw.map((h, i) => <Swatch key={"l" + i} hex={h} on={h === roleHex} pick={setColour} />)}
                  <span className="mb-sws-sep" aria-hidden />
                  {ROLE_SW[role].map((h) => <Swatch key={h} hex={h} on={h === roleHex} pick={setColour} />)}
                </div>
                <label className="mb-hex">
                  <input type="color" value={roleHex} onChange={(e) => setColour(e.target.value as Hex)} aria-label={t("pickAny")} />
                  <span>{t("hex")}</span>
                  <input dir="ltr" value={hexText ?? roleHex} maxLength={7} spellCheck={false} aria-label={t(role) + " " + t("hex")}
                    onChange={(e) => { const v = e.target.value; setHexText(v); const h = "#" + v.trim().replace(/^#/, ""); if (isHex(h)) setB({ custom: { ...b.custom, [role]: h.toUpperCase() as Hex } }); }}
                    onBlur={() => setHexText(null)} />
                </label>
                <div className="mb-checks">
                  {([[tr >= 4.5, "okText", "badText", tr], [acr >= 3, "okBtn", "badBtn", acr]] as [boolean, MKey, MKey, number][]).map(([ok, a, bad, v]) => (
                    <span key={a} className={"mb-check" + (ok ? "" : " warn")} title={v.toFixed(1) + ":1"}>{ok ? <CircleCheck size={14} aria-hidden /> : <TriangleAlert size={14} aria-hidden />}{t(ok ? a : bad)}</span>))}
                  <span className="mb-note">{tr < 4.5 ? t("hintText") : acr < 3 ? t("hintBtn") : t("hintOk")}</span>
                </div>
                <b className="mb-h3">{t("font")}</b>
                <div className="mb-fonts">
                  {FONTS.map((f, i) => (
                    <button key={f[0]} className="mb-font" aria-pressed={b.font === i} onClick={() => setB({ font: i })}>
                      <span style={{ fontFamily: f[2], fontWeight: f[3] }}><span className="aa">Aa</span><span className="ab">أب</span></span>
                      <b>{fontName(i)}</b>
                    </button>))}
                </div>
              </div>) : null}
          </Sec>

          <Sec i={3} open={sec === 3} toggle={tog} sum={sums[2]} icon={<SquareDashed size={18} />} title={t("s3")}>
            <div className="mb-row wrap">
              <span className="mb-row-t"><b>{t("roundness")}</b><span>{t("roundNote")}</span></span>
              <Seg value={b.corners} set={(v) => setB({ corners: v })}
                items={(["sharp", "soft", "round"] as CornerKey[]).map((k) => [k, t(k), <span key={k} className="mb-corner" style={{ borderStartStartRadius: { sharp: 1, soft: 5, round: 12 }[k] }} />])} />
            </div>
            <div className="mb-pad mb-layout">
              <b className="mb-h3">{t("menuLayout")}</b>
              <div className="mb-layouts">
                {(["list", "grid", "text"] as LayoutKey[]).map((k) => (
                  <button key={k} className="mb-ly" aria-pressed={b.layout === k} onClick={() => setB({ layout: k })}>
                    <span className={"mb-ly-pv " + k} aria-hidden>{k === "grid" ? [0, 1, 2, 3].map((i) => <span key={i} />) : [0, 1, 2, k === "text" ? 3 : -1].filter((i) => i >= 0).map((i) => <span key={i}><i /><em /></span>)}</span>
                    <span className="mb-ly-t"><b>{t(k)}</b><span>{t((k + "Sub") as MKey)}</span></span>
                  </button>))}
              </div>
              <p className="mb-info"><Info size={15} aria-hidden /><span>{t((b.layout + "Note") as MKey)}</span></p>
            </div>
          </Sec>

          <Sec i={4} open={sec === 4} toggle={tog} sum={sums[3]} icon={<StoreIcon size={18} />} title={t("s4")}>
            <div className="mb-row">
              <span className="mb-row-t"><b>{t("announcement")}</b><span>{free.length === n ? t("annFree") : t("annNote")}</span></span>
              <Switch on={draft.announcement.on} label={t("showAnn")} set={(v) => set((d) => ({ ...d, announcement: { ...d.announcement, on: v } }))} />
            </div>
            {draft.announcement.on ? (
              <div className="mb-pad-x mb-ann">
                <div className="mb-fields">
                  {langs.map((code, i) => {
                    const name = LANG_NAMES[code]?.[ar ? 1 : 0] || code;
                    return (
                      <label key={code} className="mb-fld">{i === 0 ? t("main", { lang: name }) : name}
                        <input value={draft.announcement.text[code] || ""} maxLength={80} dir={RTL_LANGS.includes(code) ? "rtl" : "ltr"} placeholder={i === 0 ? t("annPh") : undefined}
                          onChange={(e) => { const v = e.target.value; set((d) => ({ ...d, announcement: { ...d.announcement, text: { ...d.announcement.text, [code]: v } } })); }} />
                        <span className="mb-count">{(draft.announcement.text[code] || "").length}/80</span>
                      </label>);
                  })}
                </div>
                <p className="mb-note">{t("annLangs")}</p>
              </div>) : null}
            <div className="mb-row wrap">
              <span className="mb-row-t"><b>{t("featured")}</b><span>{t("featuredNote")}</span></span>
              <select className="mb-select" value={draft.featured} onChange={(e) => set((d) => ({ ...d, featured: e.target.value }))}>
                <option value="popular">{t("popular")}</option>
                {store.categories.filter((c) => !c.hidden).map((c) => <option key={c.id} value={c.id}>{c.name[ar ? "ar" : "en"]}</option>)}
              </select>
            </div>
            <p className="mb-info mb-pad-x mb-pb"><Info size={15} aria-hidden /><span>{(KIND_NOTE[draft.businessType] || KIND_NOTE.restaurant)[ar ? 1 : 0]}</span></p>
          </Sec>
        </div>

        <section className={"mb-pv" + (pvOpen ? " open" : "")} aria-label={t("previewTitle")} style={{ ["--k" as string]: k }}>
          <div className="mb-pv-h">
            <b>{t("preview")}</b>
            {dirty ? <span className="mb-draft">{t("draft")}</span> : null}
            <span className="sp" />
            <span className="mb-seg sm">
              {(["en", "ar"] as const).map((l) => <button key={l} aria-pressed={pvLang === l} onClick={() => setPvLang(l)}>{l === "en" ? "EN" : "ع"}</button>)}
            </span>
          </div>
          <div className="mb-pv-b">
            <div className="mb-phone-box">
              <div className="mb-phone">
                <div className="mb-phone-in">
                  <div className="mb-screen" style={{ background: bg }}>
                    <span className="mb-island" aria-hidden />
                    <span className="mb-sb" aria-hidden style={{ color: b.cover && coverSrc ? "#fff" : ink }}><span>9:41</span><span className="mb-sb-i"><i /><i /><i /><i /></span></span>
                    <iframe ref={frame} src={pvSrc} title={t("previewTitle")} onLoad={post} />
                  </div>
                </div>
              </div>
            </div>
            <div className="mb-pv-links">
              <a className="mb-btn sm" href={`/${slug}?preview=draft`} target="_blank" rel="noopener"><Monitor size={15} aria-hidden />{t("fullPreview")}</a>
              <a className="mb-btn sm" href={`/${slug}`} target="_blank" rel="noopener"><ExternalLink size={15} aria-hidden />{t("liveStore")}</a>
            </div>
            <p className="mb-note mb-c">{dirty ? t("pvDirty") : t("pvClean")}</p>
          </div>
        </section>
      </div>

      <div className="mb-bar">
        <button className="mb-btn lg" onClick={() => setPvOpen(!pvOpen)}>{pvOpen ? <Pencil size={18} aria-hidden /> : <Smartphone size={18} aria-hidden />}{pvOpen ? t("backToEdit") : t("preview")}</button>
        <button className="mb-btn lg pri" onClick={publish} disabled={!dirty || busy || !draft.brandName.trim()}>{dirty ? <Upload size={18} aria-hidden /> : <Check size={18} aria-hidden />}{busy ? t("publishing") : dirty ? t("publish") : t("published")}</button>
      </div>
      {toast ? <div className="mb-toast" role="status">{toast}</div> : null}
    </div>);
}

function Sec({ i, open, toggle, icon, title, sum, children }: { i: number; open: boolean; toggle: (i: number) => void; icon: React.ReactNode; title: string; sum: string; children: React.ReactNode }) {
  return (
    <section className="mb-sec">
      <button className="mb-sec-h" aria-expanded={open} aria-controls={"mb-s" + i} onClick={() => toggle(i)}>
        <span className="mb-sec-ic" aria-hidden>{icon}</span>
        <span className="mb-sec-t"><b>{title}</b><span>{sum}</span></span>
        <ChevronDown className={"mb-chev" + (open ? " on" : "")} size={18} aria-hidden />
      </button>
      {open ? <div className="mb-sec-b" id={"mb-s" + i}>{children}</div> : null}
    </section>);
}
function Switch({ on, label, set }: { on: boolean; label: string; set: (v: boolean) => void }) {
  return <button className="mb-switch" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)}><span /></button>;
}
function Seg<K extends string>({ value, set, items }: { value: K; set: (v: K) => void; items: [K, string, React.ReactNode][] }) {
  return <span className="mb-seg">{items.map(([k, label, icon]) => <button key={k} aria-pressed={value === k} onClick={() => set(k)}>{icon}{label}</button>)}</span>;
}
function Swatch({ hex, on, pick }: { hex: Hex; on: boolean; pick: (h: Hex) => void }) {
  return <button className={"mb-swatch" + (on ? " on" : "")} style={{ background: hex }} aria-label={hex} aria-pressed={on} title={hex} onClick={() => pick(hex)} />;
}
