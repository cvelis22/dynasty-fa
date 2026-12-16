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

// The real trophy: the blue Swetts CT Legacy Cup. The champion's name and year go on the small plate; it stays blank until there is one.
const xml = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const screw = (x, y, r = 4.5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#0b0c0e" stroke="#4a4e54" stroke-width="1"/><path d="M${x - r * 0.5} ${y}h${r}M${x} ${y - r * 0.5}v${r}" stroke="#6b7077" stroke-width="1.100"/>`;
// one line, or two balanced lines for a long name
function plateLines(name) {
  if (name.length <= 15) return [name];
  const words = name.split(/\s+/);
  let best = [name], size = name.length;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const n = Math.max(two[0].length, two[1].length);
    if (n < size) { best = two; size = n; }
  }
  return best;
}
function plateText(name, year) {
  if (!name) return '';
  const lines = plateLines(name);
  const size = Math.min(lines.length > 1 ? 19 : 25, 300 / Math.max(...lines.map((l) => l.length)));
  const y = lines.length > 1 ? 247 : 256;
  return `<g text-anchor="middle" fill="#f4f1e8" font-family="Baskerville, 'Libre Baskerville', Georgia, 'Times New Roman', serif" font-weight="700">
    ${lines.map((l, i) => `<text x="213" y="${y + i * (size + 1)}" font-size="${size}">${xml(l)}</text>`).join('')}
    ${year ? `<text x="213" y="${lines.length > 1 ? 283 : 278}" font-size="12.500" letter-spacing="3" fill="#8fd0f2">${xml(year)}</text>` : ''}</g>`;
}
export const swettsCup = (name = '', year = '') => `<svg class="swetts" viewBox="0 0 426 340" role="img" aria-label="Swetts CT Legacy Cup${name ? `, ${xml(name)}` : ''}">
  <defs>
    <linearGradient id="cupBowl" x1="0" x2="1"><stop offset="0" stop-color="#3a8fbf"/><stop offset=".22" stop-color="#58b4e4"/><stop offset=".5" stop-color="#5cb9ea"/><stop offset=".58" stop-color="#8fd6f8"/><stop offset=".68" stop-color="#55afdf"/><stop offset="1" stop-color="#23688f"/></linearGradient>
    <linearGradient id="cupShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#06263a" stop-opacity=".5"/></linearGradient>
    <linearGradient id="cupBody" x1="0" y1="0" x2="1" y2=".35"><stop offset="0" stop-color="#63bcea"/><stop offset=".6" stop-color="#4fa9da"/><stop offset="1" stop-color="#3688b6"/></linearGradient>
    <linearGradient id="cupFoot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c93c4"/><stop offset=".75" stop-color="#66c0ee"/><stop offset="1" stop-color="#2f7ba6"/></linearGradient>
    <linearGradient id="cupPlate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3e43"/><stop offset=".14" stop-color="#202225"/><stop offset=".86" stop-color="#191a1d"/><stop offset="1" stop-color="#0a0a0c"/></linearGradient>
  </defs>
  <path d="M102 84h20v56h-20zM308 84h20v56h-20z" fill="#2f7fab"/><path d="M102 84h7v56h-7zM308 84h7v56h-7z" fill="#4fa9da"/>
  <path d="M136 112h158v24H136z" fill="#2c7aa6"/><path d="M136 128h158v10H136z" fill="#4a9fcd"/>
  <path d="M73 24C118 1 316 1 361 27l-4 14C343 88 322 112 296 121H136C109 109 86 80 76 38z" fill="url(#cupBowl)"/>
  <path d="M73 24C118 1 316 1 361 27l-4 14C343 88 322 112 296 121H136C109 109 86 80 76 38z" fill="url(#cupShade)"/>
  <path d="M73 24C118 1 316 1 361 27" fill="none" stroke="#a5e0fb" stroke-width="2.500" stroke-linecap="round"/>
  <path d="M203 92l9-9h12l7 9v50h-28z" fill="#2c7aa6"/><path d="M203 92l9-9h8v59h-17z" fill="#6cc5f2"/>
  <path d="M30 143h12v67H30zM30 226h12v58H30zM386 143h12v67h-12zM386 226h12v58h-12z" fill="#121316"/>
  <path d="M27 170h4v10h-4zM27 250h4v10h-4zM397 170h4v10h-4zM397 250h4v10h-4z" fill="#2b2d31"/>
  <path d="M47 136h334l8 8v146H39V144z" fill="url(#cupBody)"/><path d="M47 136h334l5 5H42z" fill="#8bd3f7"/>
  <path d="M39 288h350l29 34H9z" fill="url(#cupFoot)"/><path d="M9 322h409v11H9z" fill="#3d93c3"/>
  <path d="M50 148h328v66H50z" fill="url(#cupPlate)" stroke="#08090a" stroke-width="1.500"/><path d="M50 154h328M50 208h328" stroke="#45484d" stroke-width=".8" opacity=".6"/>
  ${screw(60, 181)}${screw(368, 181)}
  <text x="214" y="189.500" text-anchor="middle" textLength="284" lengthAdjust="spacingAndGlyphs" font-family="Baskerville, 'Libre Baskerville', Georgia, 'Times New Roman', serif" font-size="25" font-weight="700" fill="#f4f1e8">SWETTS CT LEGACY CUP</text>
  <path d="M104 222h218v68H104z" fill="url(#cupPlate)" stroke="#08090a" stroke-width="1.500"/>
  <path d="M129 227h168l8 8v42l-8 8H129l-8-8v-42z" fill="#141518" stroke="#3d4046" stroke-width="1.500"/>
  ${screw(112.5, 256, 3.6)}${screw(313.5, 256, 3.6)}
  ${plateText(name, year)}
</svg>`;
