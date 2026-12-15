/** Hand-drawn outline icon set (no external icon font or CDN needed). */

const PATHS = {
  home: `<path d="M3.5 10.8 12 3.8l8.5 7"/><path d="M5.5 9.6v9.1a1 1 0 0 0 1 1H10v-5.4h4v5.4h3.5a1 1 0 0 0 1-1V9.6"/>`,
  wind: `<path d="M3 8.2h10.2a2.6 2.6 0 1 0-2.5-3.3"/><path d="M3 12h16a2.4 2.4 0 1 1-2.3 3"/><path d="M3 15.8h8"/>`,
  sparkles: `<path d="m12 3 1.35 4.1L17.5 8.5l-4.15 1.4L12 14l-1.35-4.1L6.5 8.5l4.15-1.4L12 3Z"/><path d="m18.5 14.5.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7.7-2.1Z"/><path d="m5 15 .55 1.65L7.2 17.2l-1.65.55L5 19.4l-.55-1.65L2.8 17.2l1.65-.55L5 15Z"/>`,
  pulse: `<path d="M2.8 12h4l2-5.2 4.4 10.4 2-5.2h6"/>`,
  tuning: `<path d="M5 4v7a3 3 0 0 0 6 0V4"/><path d="M8 4v7"/><path d="M8 17v3"/><path d="M16.5 4v16"/><path d="M14 8h5"/><path d="M14 12h5"/><path d="M14 16h5"/>`,
  history: `<path d="M3.2 12a8.8 8.8 0 1 0 2.6-6.2L3.2 8.4"/><path d="M3.2 4.4v4h4"/><path d="M12 7.8v4.6l3.1 1.8"/>`,
  cpu: `<rect x="6.4" y="6.4" width="11.2" height="11.2" rx="2"/><rect x="9.4" y="9.4" width="5.2" height="5.2" rx="0.8"/><path d="M9 2.8v3.4M15 2.8v3.4M9 17.8v3.4M15 17.8v3.4M2.8 9h3.4M2.8 15h3.4M17.8 9h3.4M17.8 15h3.4"/>`,
  arrowRight: `<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>`,
  arrowLeft: `<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>`,
  chevronRight: `<path d="m9 5 7 7-7 7"/>`,
  chevronDown: `<path d="m5 9 7 7 7-7"/>`,
  play: `<path d="M8 5.2v13.6L19.5 12 8 5.2Z"/>`,
  mic: `<rect x="8.6" y="2.6" width="6.8" height="11.4" rx="3.4"/><path d="M5.4 11.4a6.6 6.6 0 0 0 13.2 0"/><path d="M12 18v3.2M8.8 21.2h6.4"/>`,
  stop: `<rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/>`,
  check: `<path d="m4.8 12.5 4.5 4.6L19.4 6.8"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 10.8v5.4"/><path d="M12 7.6h.01"/>`,
  shield: `<path d="M12 2.8 19 5v6.2c0 4.4-2.9 7.8-7 9.8-4.1-2-7-5.4-7-9.8V5l7-2.2Z"/><path d="m8.6 11.8 2.3 2.3 4.5-4.6"/>`,
  headphones: `<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="13.4" width="4.2" height="6.8" rx="1.6"/><rect x="16.8" y="13.4" width="4.2" height="6.8" rx="1.6"/>`,
  timer: `<circle cx="12" cy="13" r="8"/><path d="M12 8.6V13l2.8 1.8"/><path d="M9 2.8h6M12 2.8V5"/>`,
  flame: `<path d="M12.2 2.8c.6 3-1.9 4.4-3.1 6.3-1.1 1.7-1.4 3.4-.2 5.1 1.1 1.7 3 2.3 4.8 1.6 1.9-.8 2.8-2.6 2.4-4.6 1.8 1.4 2.8 3.2 2.7 5.3-.2 3.2-2.8 5.7-6.3 5.9-3.8.2-6.9-2.3-7.2-5.9-.2-2.7 1.1-5.1 3.1-7.2 1.1-1.1 2.5-2.3 3.8-4.5.1-.7.1-1.4 0-2Z"/>`,
  trend: `<path d="m3.5 17 5.4-5.4 3.5 3.5 7.6-8.1"/><path d="M15 7h5v5"/>`,
  refresh: `<path d="M20 6.5v5h-5"/><path d="M19.2 11.5a7.8 7.8 0 1 1-1.4-5.8L20 8.2"/>`,
  trash: `<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="m6.5 7 .9 13h9.2l.9-13"/><path d="M10 11v5.5M14 11v5.5"/>`,
  close: `<path d="m6 6 12 12M18 6 6 18"/>`,
  volume: `<path d="M4 9.5v5h3.5l4.5 4V5.5l-4.5 4H4Z"/><path d="M15.3 9a4.4 4.4 0 0 1 0 6"/><path d="M18 6.4a8 8 0 0 1 0 11.2"/>`,
  target: `<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>`,
  music: `<path d="M9 18V5.5l10-2v12.3"/><circle cx="6.4" cy="18" r="2.7"/><circle cx="16.4" cy="15.8" r="2.7"/>`,
  quote: `<path d="M9.5 6.2C6 7.4 4.2 10 4.2 13.4v3.9h5.4v-5.2H6.9c.1-1.8.9-3.1 2.6-4V6.2Zm10 0c-3.5 1.2-5.3 3.8-5.3 7.2v3.9h5.4v-5.2h-2.7c.1-1.8.9-3.1 2.6-4V6.2Z"/>`,
  eye: `<path d="M2.7 12s3.3-6.3 9.3-6.3S21.3 12 21.3 12s-3.3 6.3-9.3 6.3S2.7 12 2.7 12Z"/><circle cx="12" cy="12" r="2.7"/>`,
  wave: `<path d="M2.5 12h2.8l1.7-5 2.6 10 3-14 2.8 14 2.2-8 1.4 3h3.5"/>`,
  book: `<path d="M4 5.4c2.6-.7 5.1-.6 8 .7 2.9-1.3 5.4-1.4 8-.7v13.2c-2.6-.7-5.1-.6-8 .7-2.9-1.3-5.4-1.4-8-.7V5.4Z"/><path d="M12 6.1v13.2"/>`,
  micOff: `<path d="M4 4l16 16"/><path d="M9 9v2.4a3 3 0 0 0 5.1 2.1M15 11V6a3 3 0 0 0-5.6-1.5"/><path d="M5.4 11.4a6.6 6.6 0 0 0 9.4 5.9M18.6 11.4a6.6 6.6 0 0 1-.8 3.1"/><path d="M12 18v3.2M8.8 21.2h6.4"/>`,
  trophy: `<path d="M7 4h10v4.8a5 5 0 0 1-10 0V4Z"/><path d="M7 6.2H4.3v1.5a3 3 0 0 0 3 3M17 6.2h2.7v1.5a3 3 0 0 1-3 3"/><path d="M12 13.8v3.5M8.4 20.2h7.2M9.2 17.3h5.6"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  download: `<path d="M12 3.5v11.2"/><path d="m7.6 10.3 4.4 4.4 4.4-4.4"/><path d="M4.5 19.5h15"/>`,
};

export function icon(name, size = 20, extraClass = "") {
  const content = PATHS[name] || PATHS.info;
  return `<svg class="icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
}

export function logoMark(size = 40) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" role="img" aria-label="VOXA">
    <defs>
      <linearGradient id="voxaLogoFill" x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
        <stop stop-color="#ff9c6b"/><stop offset=".52" stop-color="#ff6f91"/><stop offset="1" stop-color="#7a8cff"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="44" height="44" rx="14" fill="url(#voxaLogoFill)"/>
    <g fill="#081016">
      <rect x="12" y="20" width="3.4" height="8" rx="1.7"/>
      <rect x="18" y="15" width="3.4" height="18" rx="1.7"/>
      <rect x="24" y="10.5" width="3.4" height="27" rx="1.7"/>
      <rect x="30" y="16.5" width="3.4" height="15" rx="1.7"/>
      <rect x="36" y="21" width="3.4" height="6" rx="1.7"/>
    </g>
    <circle cx="36.8" cy="11" r="3.3" fill="#7fdc99"/>
  </svg>`;
}

export function waveformMarkup(count = 32, seed = 1) {
  let value = seed * 9301 + 49297;
  const heights = [];
  for (let i = 0; i < count; i++) {
    value = (value * 9301 + 49297) % 233280;
    const noise = value / 233280;
    const envelope = Math.sin((Math.PI * (i + 0.5)) / count);
    heights.push(Math.max(3, 3 + envelope * (6 + noise * 20)));
  }
  return heights;
}
