// Round flags for the language button. Arabic uses Saudi Arabia's flag, English the UK's.
import { FLAGS } from "./flags";

const uri = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
const SRC: Record<string, string> = Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, uri(v)]));

export function Flag({ l, size = 22 }: { l: string; size?: number }) {
  const src = SRC[l];
  return src
    ? <img className="flag-c" src={src} alt="" width={size} height={size} />
    : <span className="flag-c none" style={{ width: size, height: size }} aria-hidden>{l.toUpperCase()}</span>;
}

/** "Menu" as three lines of different lengths (opens the store's info). Mirrors in Arabic through CSS. */
export function MenuLines({ size = 20 }: { size?: number }) {
  return (
    <svg className="ic-lines" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M3 5.5h14" /><path d="M3 10h9" /><path d="M3 14.5h12" />
    </svg>);
}
