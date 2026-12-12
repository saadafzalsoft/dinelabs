// Scrolling helpers that work both on the live page (window) and inside the review frames (a scaled, scrolling div).
export function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  // Stop at <body>: `overflow-x: hidden` there makes its overflow-y compute to "auto", but the page itself scrolls on window.
  let p = el?.parentElement || null;
  while (p && p !== document.body && p !== document.documentElement) {
    const s = getComputedStyle(p).overflowY;
    if ((s === "auto" || s === "scroll") && p.scrollHeight > p.clientHeight + 1) return p;
    p = p.parentElement;
  }
  return null;
}
const scaleOf = (sc: HTMLElement | null) => { if (!sc || !sc.offsetHeight) return 1; return sc.getBoundingClientRect().height / sc.offsetHeight; };
/** Distance in CSS px from the top of the visible scroll area to the element. */
export function offsetInView(el: HTMLElement, sc: HTMLElement | null) {
  const top = sc ? sc.getBoundingClientRect().top : 0;
  return (el.getBoundingClientRect().top - top) / scaleOf(sc);
}
export function scrollToEl(el: HTMLElement, gap: number) {
  const sc = scrollerOf(el); const d = offsetInView(el, sc) - gap;
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  (sc || window).scrollBy({ top: d, behavior: smooth ? "smooth" : "auto" });
}
export const safeTop = (el: HTMLElement) => parseFloat(getComputedStyle(el).getPropertyValue("--safe-top")) || 0;
