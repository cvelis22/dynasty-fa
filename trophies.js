// Drawings for League -> Trophies. Gold comes from the shared gradients in GOLD_DEFS, which the page adds once.
export const GOLD_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".35" stop-color="#ffd24a"/><stop offset=".7" stop-color="#e09a12"/><stop offset="1" stop-color="#ffdf7a"/></linearGradient>
  <linearGradient id="goldDeep" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8a5a06"/><stop offset=".4" stop-color="#ffcf4d"/><stop offset=".65" stop-color="#c9850c"/><stop offset="1" stop-color="#7a4d04"/></linearGradient>
  <linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5b3a22"/><stop offset="1" stop-color="#2c1a0e"/></linearGradient>
</defs></svg>`;

const D = '#6b4300'; // engraved lines
const trophy = (figure) => `<svg viewBox="0 0 64 68" aria-hidden="true">
  <path d="M28 44h8l2 7H26z" fill="url(#goldDeep)"/><rect x="19" y="50" width="26" height="4" rx="1.5" fill="url(#gold)"/>
  <rect x="14" y="54" width="36" height="13" rx="2" fill="url(#wood)"/><rect x="22" y="57.500" width="20" height="6" rx="1" fill="url(#gold)"/>
  ${figure}</svg>`;

export const TROPHIES = {
  // whistle
  coach: trophy(`<path d="M22 14h30v9H38.500A14 14 0 1 1 22 16z" fill="url(#gold)"/><circle cx="25" cy="30" r="5.500" fill="${D}"/><path d="M14 18l-5-6" stroke="url(#goldDeep)" stroke-width="3" stroke-linecap="round"/>`),
  // medal for the first pick
  consolation: trophy(`<path d="M20 2h10l4 14-8 4zM44 2H34l-4 14 8 4z" fill="#58a7ff"/><circle cx="32" cy="30" r="15" fill="url(#gold)"/><circle cx="32" cy="30" r="11.500" fill="none" stroke="${D}" stroke-width="1.200"/><text x="32" y="33.700" text-anchor="middle" font-size="10" font-weight="900" fill="${D}">1.01</text>`),
  // arrow going up
  improved: trophy(`<path d="M32 3l17 18H39v7H25v-7H15z" fill="url(#gold)"/><rect x="25" y="31" width="14" height="5" fill="url(#gold)"/><rect x="25" y="39" width="14" height="5" fill="url(#gold)"/>`),
  mvp: trophy(`<path d="M32 2l6.500 14 15.500 1.800-11.500 10.400L45.600 43.500 32 36l-13.600 7.500 3.100-15.300L10 17.800 25.500 16z" fill="url(#gold)"/>`),
  // rookie badge
  rookie: trophy(`<path d="M32 3l17 5v14c0 11-7 18-17 22-10-4-17-11-17-22V8z" fill="url(#gold)"/><path d="M32 7.500l13 3.800v11c0 8.300-5.200 13.700-13 17-7.800-3.300-13-8.700-13-17v-11z" fill="none" stroke="${D}" stroke-width="1.200"/><text x="32" y="30" text-anchor="middle" font-size="19" font-weight="900" fill="${D}">R</text>`),
  // crown
  post_mvp: trophy(`<path d="M12 14l10 10L32 6l10 18 10-10-4 28H16z" fill="url(#gold)"/><path d="M17.500 36h29" stroke="${D}" stroke-width="1.500"/><circle cx="12" cy="12" r="3" fill="#ff2a6d"/><circle cx="32" cy="5" r="3" fill="#58a7ff"/><circle cx="52" cy="12" r="3" fill="#ff2a6d"/>`),
  // football
  qb: trophy(`<g transform="rotate(-38 32 24)"><path d="M9 24c8-15 38-15 46 0-8 15-38 15-46 0z" fill="url(#gold)"/><path d="M24 24h16M27 20.500v7M32 20.500v7M37 20.500v7M15 18v12M49 18v12" stroke="${D}" stroke-width="1.800" stroke-linecap="round"/></g>`),
  // lightning bolt
  rb: trophy(`<path d="M37 1L15 26h13l-5 19 25-27H34z" fill="url(#gold)"/>`),
  // jar of mayo
  wr: trophy(`<rect x="20" y="3" width="24" height="7" rx="2" fill="#58a7ff"/><path d="M21 10h22c4 3 5 6 5 10v19c0 3-2 5-5 5H21c-3 0-5-2-5-5V20c0-4 1-7 5-10z" fill="url(#gold)"/><rect x="18" y="20" width="28" height="15" fill="#fff6d8"/><text x="32" y="30.800" text-anchor="middle" font-size="8.600" font-weight="900" fill="#1b4fa0">MAYO</text>`),
  // scissors
  te: trophy(`<path d="M20 3l14.500 25-4 4zM44 3L29.500 28l4 4z" fill="url(#gold)"/><circle cx="23.500" cy="37" r="6" fill="none" stroke="url(#gold)" stroke-width="4"/><circle cx="40.500" cy="37" r="6" fill="none" stroke="url(#gold)" stroke-width="4"/><circle cx="32" cy="26" r="1.700" fill="${D}"/>`),
  // boot
  k: trophy(`<path d="M19 5h15v17c5 4 16 4 18 11v5H19z" fill="url(#gold)"/><path d="M19 11h15M34 17l-5 2M37 23l-4 3" stroke="${D}" stroke-width="1.600" stroke-linecap="round"/><path d="M21 38h6v5h-6zM31 38h6v5h-6zM43 38h6v5h-6z" fill="url(#goldDeep)"/>`),
  // basketball, for the sixth man
  bench: trophy(`<circle cx="32" cy="25" r="20" fill="url(#gold)"/><path d="M12 25h40M32 5v40M18 11c8 8 8 20 0 28M46 11c-8 8-8 20 0 28" fill="none" stroke="${D}" stroke-width="1.700"/>`),
  // price tag
  deal: trophy(`<path d="M12 8h18l22 20-17 17-23-20z" fill="url(#gold)"/><circle cx="19" cy="15" r="3" fill="${D}"/><text x="33" y="33" text-anchor="middle" font-size="17" font-weight="900" fill="${D}" transform="rotate(42 33 28)">$</text>`),
};

export const SWETTS_CUP = `<svg viewBox="0 0 200 220" aria-hidden="true">
  <path d="M48 42H22c-6 0-9 4-8 10 3 26 18 46 46 50M152 42h26c6 0 9 4 8 10-3 26-18 46-46 50" fill="none" stroke="url(#goldDeep)" stroke-width="10" stroke-linecap="round"/>
  <path d="M44 22h112c2 60-12 104-56 112-44-8-58-52-56-112z" fill="url(#gold)"/>
  <path d="M56 32c0 42 8 72 28 88" fill="none" stroke="#fff8d6" stroke-width="6" stroke-linecap="round" opacity=".7"/>
  <rect x="38" y="14" width="124" height="13" rx="6.500" fill="url(#goldDeep)"/>
  <g transform="rotate(-32 102 72)"><path d="M68 72c12-23 56-23 68 0-12 23-56 23-68 0z" fill="#6b4300"/><path d="M90 72h24M95 66v12M102 66v12M109 66v12" stroke="#ffe596" stroke-width="3" stroke-linecap="round"/></g>
  <path d="M90 132h20l4 28H86z" fill="url(#goldDeep)"/><ellipse cx="100" cy="146" rx="17" ry="7" fill="url(#gold)"/>
  <path d="M70 160h60l8 14H62z" fill="url(#gold)"/>
  <rect x="50" y="174" width="100" height="38" rx="5" fill="url(#wood)"/><rect x="66" y="183" width="68" height="20" rx="3" fill="url(#gold)"/>
  <text x="100" y="197.500" text-anchor="middle" font-size="12" font-weight="900" fill="#4a2e00" letter-spacing="1">SWETTS</text>
</svg>`;
