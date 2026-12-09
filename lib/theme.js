// Shared theme resolver for SSR + Client Storefront, Checkout, and Order Tracking

const PRESETS = [
  ['#FFFFFF', '#14110F', '#14110F'], // Paper
  ['#FFF7F3', '#2B1410', '#C2300B'], // Tomato
  ['#F6F9FC', '#0F2233', '#1E5FA8'], // Ocean
  ['#14110F', '#F4F4F3', '#FFC52E'], // Night
];

function parseHex(h) {
  const s = typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h.trim()) ? h.trim() : '#14110F';
  return [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
}

function toHex(rgb) {
  return '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function mixHex(a, b, t) {
  const x = parseHex(a);
  const y = parseHex(b);
  return toHex(x.map((v, i) => v * t + y[i] * (1 - t)));
}

function lum(h) {
  const c = parseHex(h).map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a, b) {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function sanitizeCssColor(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const s = val.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^(rgb|hsl)a?\(\s*[\d.,%\s]+\)$/i.test(s)) return s;
  return fallback;
}

function sanitizeCssFont(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const s = val.trim();
  if (!s || s.length > 120) return fallback;
  if (/[;<>{}()\\@]|url\s*\(|expression\s*\(/i.test(s)) return fallback;
  return s;
}

function sanitizeCssRadius(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const s = val.trim();
  if (/^\d{1,3}(px|rem|em|%)$/i.test(s)) return s;
  return fallback;
}

export function resolveTenantTheme(tenant) {
  const th = tenant?.theme || {};
  let bg = '#FFFFFF';
  let ink = '#14110F';
  let accent = '#C2300B';

  if (th.resolved && th.resolved.bg) {
    bg = sanitizeCssColor(th.resolved.bg, bg);
    ink = sanitizeCssColor(th.resolved.ink, ink);
    accent = sanitizeCssColor(th.resolved.accent, accent);
  } else if (th.mode === 'custom' && th.custom) {
    bg = sanitizeCssColor(th.custom.bg, bg);
    ink = sanitizeCssColor(th.custom.ink, ink);
    accent = sanitizeCssColor(th.custom.accent, accent);
  } else if (typeof th.preset === 'number' && PRESETS[th.preset]) {
    [bg, ink, accent] = PRESETS[th.preset];
  }

  // Guarantee readable text on bg
  const isDark = lum(bg) < 0.25;
  if (contrast(ink, bg) < 4.0) {
    ink = isDark ? '#F5F5F4' : '#14110F';
  }

  const surface = mixHex(ink, bg, isDark ? 0.08 : 0.045);
  const surface2 = mixHex(ink, bg, isDark ? 0.14 : 0.085);
  const border = mixHex(ink, bg, isDark ? 0.18 : 0.12);
  const muted = mixHex(ink, bg, 0.62);
  const onAccent = contrast(accent, '#FFFFFF') >= contrast(accent, '#14110F') ? '#FFFFFF' : '#14110F';
  const inputBg = isDark ? mixHex(ink, bg, 0.10) : '#FFFFFF';
  const inputInk = isDark ? '#FFFFFF' : '#14110F';
  const r = th.resolved?.radius || {};

  return {
    bg,
    ink,
    accent,
    onAccent,
    surface,
    surface2,
    border,
    muted,
    inputBg,
    inputInk,
    isDark,
    fontFamily: sanitizeCssFont(th.resolved?.fontFamily, "'Inter', sans-serif"),
    radiusCard: sanitizeCssRadius(r.card, '14px'),
    radiusBtn: sanitizeCssRadius(r.btn, '12px'),
    radiusChip: sanitizeCssRadius(r.chip, '99px'),
    layout: ['list', 'grid', 'cards'].includes(th.layout) ? th.layout : 'list',
    showCover: th.cover !== false,
  };
}

export function getThemeCss(tenant) {
  const t = resolveTenantTheme(tenant);
  return `
    :root {
      --dl-bg: ${t.bg};
      --dl-ink: ${t.ink};
      --dl-surface: ${t.surface};
      --dl-surface2: ${t.surface2};
      --dl-border: ${t.border};
      --dl-muted: ${t.muted};
      --dl-accent: ${t.accent};
      --dl-on-accent: ${t.onAccent};
      --dl-input-bg: ${t.inputBg};
      --dl-input-ink: ${t.inputInk};
      --dl-radius: ${t.radiusCard};
      --dl-btn-radius: ${t.radiusBtn};
      --dl-chip-radius: ${t.radiusChip};
      --bg-main: ${t.bg};
      --bg-secondary: ${t.surface};
      --bg-active-pill: ${t.accent};
      --text-main: ${t.ink};
      --text-muted: ${t.muted};
      --text-active-pill: ${t.onAccent};
      --brand-red: ${t.accent};
      --border-light: ${t.border};
      --font-body: ${t.fontFamily};
      --font-heading: ${t.fontFamily};
    }
    html, body {
      background-color: var(--dl-bg) !important;
      color: var(--dl-ink) !important;
      font-family: var(--font-body) !important;
    }
    .main-viewport, .header, .categories-row-wrapper, .search-container, .left-panel, .right-panel {
      background-color: var(--dl-bg) !important;
      color: var(--dl-ink) !important;
      border-color: var(--dl-border) !important;
    }
    .product-card, .offer-card, .modal-card, .checkout-card, .summary-card, .order-card,
    .tracking-card, .confirmation-card, .info-card, .option-row, .remove-option-row {
      background-color: var(--dl-surface) !important;
      color: var(--dl-ink) !important;
      border-color: var(--dl-border) !important;
      border-radius: var(--dl-radius) !important;
    }
    .product-desc, .basket-empty-sub, .modal-desc, .toggle-desc, .basket-item-customizations,
    .basket-summary-row, .option-row-price {
      color: var(--dl-muted) !important;
    }
    .product-title, .offer-title, .section-title, .basket-title, .basket-item-name,
    .basket-item-price, .basket-summary-row.total, .modal-title, .modal-price,
    .modal-section-title, .toggle-header, .basket-empty-title, .basket-qty-num, .modal-qty-num {
      color: var(--dl-ink) !important;
    }
    .modal-footer-bar, .basket-footer {
      background-color: var(--dl-bg) !important;
      color: var(--dl-ink) !important;
      border-top: 1px solid var(--dl-border) !important;
    }
    .search-input, .search-bar input, input, textarea, select {
      background-color: var(--dl-input-bg) !important;
      color: var(--dl-input-ink) !important;
      border-color: var(--dl-border) !important;
    }
    .search-input::placeholder, input::placeholder, textarea::placeholder {
      color: var(--dl-muted) !important;
    }
    .category-pill, .filter-sliders-btn, .carousel-arrow, .delivery-toggle-wrapper,
    .basket-qty-control, .modal-qty-selector {
      background-color: var(--dl-surface2) !important;
      color: var(--dl-ink) !important;
      border-color: var(--dl-border) !important;
    }
    .category-pill {
      border-radius: var(--dl-chip-radius) !important;
    }
    .toggle-option {
      background-color: transparent !important;
      color: var(--dl-ink) !important;
    }
    .toggle-option.active {
      background-color: var(--dl-surface) !important;
      color: var(--dl-ink) !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14) !important;
      border: 1px solid var(--dl-accent) !important;
    }
    .category-pill.active, .checkout-btn, .modal-add-btn, .mobile-cart-float,
    .place-order-btn, .primary-btn {
      background-color: var(--dl-accent) !important;
      color: var(--dl-on-accent) !important;
      border-color: var(--dl-accent) !important;
      border-radius: var(--dl-btn-radius) !important;
    }
    .modal-close-btn, .basket-qty-btn, .modal-qty-btn {
      background-color: var(--dl-surface2) !important;
      color: var(--dl-ink) !important;
      border: 1px solid var(--dl-border) !important;
    }
    .plus-overlay-btn {
      background-color: var(--dl-accent) !important;
      color: var(--dl-on-accent) !important;
      border: none !important;
      box-shadow: 0 2px 8px rgba(0,0,0,0.22) !important;
    }
    .bg-white {
      background-color: var(--dl-surface) !important;
      color: var(--dl-ink) !important;
      border-color: var(--dl-border) !important;
    }
    .text-gray-900, .text-gray-800, .text-black {
      color: var(--dl-ink) !important;
    }
    .text-gray-600, .text-gray-500, .text-gray-400 {
      color: var(--dl-muted) !important;
    }
    .border-gray-200, .border-gray-300, .border-gray-100 {
      border-color: var(--dl-border) !important;
    }
    .hamburger-btn, .menu-toggle-btn, .filter-sliders-btn, .carousel-arrow,
    .modal-close-btn, .plus-overlay-btn, .flag-selector {
      color: var(--dl-ink) !important;
    }
    .hamburger-btn svg, .menu-toggle-btn svg, .filter-sliders-btn svg,
    .carousel-arrow svg, .modal-close-btn svg, .plus-overlay-btn svg,
    .flag-selector svg, .checkout-btn svg, .modal-add-btn svg {
      stroke: currentColor !important;
    }
  `;
}

/**
 * Browser-safe href sanitizer (allows http(s) URLs or clean root-relative paths; blocks javascript:/data:/vbscript:).
 */
export function sanitizeHref(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    if (/^\/[^/\\]/.test(trimmed)) return trimmed;
    return '';
  }
}
