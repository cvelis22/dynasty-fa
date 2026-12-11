// Inline SVG icons (stroke = currentColor so they follow the tab color)
const svg = (inner, vb = '0 0 24 24') =>
  `<svg viewBox="${vb}" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  // auctioneer's gavel
  gavel: svg(`
    <rect x="9.2" y="1.8" width="6" height="11" rx="1.3" transform="rotate(45 12.2 7.3)"/>
    <path d="M7.4 5.3l7.8 7.8"/>
    <path d="M12.6 10.4l7.2 7.2"/>
    <path d="M3 21h9"/>`),
  // clipboard with lines
  clipboard: svg(`
    <rect x="5" y="4" width="14" height="17" rx="2"/>
    <rect x="9" y="2.5" width="6" height="3.5" rx="1"/>
    <path d="M8.5 11h7M8.5 14.5h7M8.5 18h4"/>`),
  // bell
  bell: svg(`
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/>
    <path d="M10 20.5a2 2 0 0 0 4 0"/>`),
  // tag with $ (my bids)
  bids: svg(`
    <path d="M3 12V4h8l10 10-8 8z"/>
    <circle cx="7.5" cy="8" r="1.4"/>`),
  // gear
  gear: svg(`
    <circle cx="12" cy="12" r="3.2"/>
    <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>`),
  clock: svg(`<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`),
};

// generic player silhouette for cards without a headshot yet
export const SILHOUETTE = `
  <svg viewBox="0 0 100 100" class="sil" aria-hidden="true">
    <circle cx="50" cy="34" r="17" fill="currentColor"/>
    <path d="M14 100c2-22 17-36 36-36s34 14 36 36z" fill="currentColor"/>
  </svg>`;
