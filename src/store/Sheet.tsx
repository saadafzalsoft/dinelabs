import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { useC } from "./ctx";
import { t } from "../ui/strings";
import { scrollerOf } from "./scroll";

/** Bottom sheet on phones; from 640 px a side panel (side) or a centred dialog (dialog).
 *  `bare` leaves the layout to the content (the item sheet has its own photo, scroll and footer).
 *  Closes on the scrim, Escape or ×. The page behind doesn't scroll while it's open. */
export function Sheet({ open, onClose, title, side, dialog, bare, cls, children, foot }: {
  open: boolean; onClose: () => void; title: string; side?: boolean; dialog?: boolean; bare?: boolean; cls?: string; children: ReactNode; foot?: ReactNode;
}) {
  const { lang } = useC();
  const [shown, setShown] = useState(open); const [leaving, setLeaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    let active = true;
    if (open) {
      Promise.resolve().then(() => {
        if (active) { setShown(true); setLeaving(false); }
      });
      return () => { active = false; };
    }
    if (!shown) return;
    Promise.resolve().then(() => { if (active) setLeaving(true); });
    const id = setTimeout(() => { if (active) { setShown(false); setLeaving(false); } }, 200);
    return () => { active = false; clearTimeout(id); };
  }, [open, shown]);
  useEffect(() => {
    if (!open) return;
    // Focus moves into the sheet, stays inside it while it's open (Tab cycles), and goes back where it was after.
    const back = document.activeElement as HTMLElement | null;
    ref.current?.focus({ preventScroll: true });
    const sc = ref.current ? scrollerOf(ref.current) : null, el = sc || document.documentElement, prev = el.style.overflow;
    el.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close.current(); return; }
      if (e.key !== "Tab" || !ref.current) return;
      const f = [...ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
      if (!f.length) return; const first = f[0], last = f[f.length - 1], a = document.activeElement;
      if (e.shiftKey && (a === first || a === ref.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    };
    addEventListener("keydown", k);
    return () => { removeEventListener("keydown", k); el.style.overflow = prev; if (back && document.contains(back)) back.focus({ preventScroll: true }); };
  }, [open]);
  if (!shown) return null;
  return (
    <div className={"sh-root" + (leaving ? " leaving" : "")} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sh-scrim" onClick={onClose} />
      <div className={["sh", side ? "side" : "", dialog ? "dialog" : "", cls || ""].join(" ")} tabIndex={-1} ref={ref}>
        {bare ? children : <>
          <div className="sh-grip" aria-hidden />
          <div className="sh-head"><h2 className="head">{title}</h2><button className="sh-x" aria-label={t(lang, "close")} onClick={onClose}><X size={20} /></button></div>
          <div className="sh-body">{children}</div>
          {foot ? <div className="sh-foot">{foot}</div> : null}
        </>}
      </div>
    </div>
  );
}
