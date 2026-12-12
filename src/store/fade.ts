// Sideways rows (categories, filters, Popular, suggestions) fade out at an edge only while there's more to scroll
// that way, instead of cutting the last chip in half. Works in Arabic (scrollLeft runs negative there).
import { useEffect, useRef } from "react";

export function useEdgeFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const on = () => {
      const max = el.scrollWidth - el.clientWidth, x = Math.abs(el.scrollLeft);
      el.dataset.fs = x > 2 ? "1" : ""; el.dataset.fe = x < max - 2 ? "1" : "";
    };
    on(); el.addEventListener("scroll", on, { passive: true });
    const ro = new ResizeObserver(on); ro.observe(el); const mo = new MutationObserver(on); mo.observe(el, { childList: true });
    return () => { el.removeEventListener("scroll", on); ro.disconnect(); mo.disconnect(); };
  }, []);
  return ref;
}
