import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, LEAGUE_NAME, MONEY } from './config.js?v=23';
import { ICONS, SILHOUETTE } from './icons.js?v=28';
import { fetchSleeper, compareSleeper, fetchMoves, findPickups, readTrade, tradeImpact, releaseCost, fetchDraftOrderData, draftOrder, fetchSeason, seasonStandings } from './sleeper.js?v=42';
import { drawOffice } from './office.js?v=44';
import { ROOKIES } from './rookies.js?v=26';
import { GOLD_DEFS, TROPHIES, swettsCup } from './trophies.js?v=36';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const app = document.getElementById('app');
const nav = document.getElementById('nav');
const banner = document.getElementById('banner');
document.getElementById('leagueName').textContent = LEAGUE_NAME;
document.title = LEAGUE_NAME;

// S = app state
const S = {
  session: null, me: null, myTeam: null, myCap: null,
  teams: {}, caps: {}, owners: {}, allProfiles: [],
  settings: null, offset: 0, paused: false, resumesAt: null, live: null, unread: 0,
};

const AUCTION_SELECT =
  'id,status,opened_at,ends_at,closed_at,created_at,nominated_by,review_note,' +
  'player:players(id,name,position,nfl_team,age,sleeper_id,action_url),' +
  'high:bids!auctions_high_bid_fk(id,team_id,years,annual_amount,contract_value,created_at)';

const POS_ORDER = ['QB', 'RB', 'WR', 'TE', 'K'];
// which positions can fill each lineup slot
const SLOT_ELIGIBLE = {
  QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], DEF: ['DEF'],
  FLEX: ['RB', 'WR', 'TE'], WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'],
  SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'],
};
const SLOT_LABEL = { SUPER_FLEX: 'SF', WRRB_FLEX: 'W/R', REC_FLEX: 'W/T' };

// ======================================================================
// helpers
// ======================================================================
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString(undefined, { maximumFractionDigits: d }));
const money = (n) => (n == null ? '—' : (Number(n) < 0 ? '-' : '') + MONEY + num(Math.abs(Number(n))));
const nowMs = () => Date.now() + S.offset;
const teamName = (id) => (id ? S.teams[id]?.name || 'Unknown team' : '—');
const ownerName = (teamId) => S.owners[teamId]?.full_name || '';
const firstName = (full) => (full || '').trim().split(/\s+/)[0] || '';
const when = (t) => (t ? new Date(t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const yrs = (y) => `${y} yr${y > 1 ? 's' : ''}`;
const contractText = (b) => (b ? `${money(b.annual_amount)}/${b.years}yr` : 'No bids yet');
const STATUS = { queued: 'Up next', open: 'Live', pending_review: 'Awaiting approval', awarded: 'Signed', cancelled: 'Cancelled' };
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const toLocalInput = (d) => { const t = new Date(d); return new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const errMsg = (e) => e?.message || String(e);
const myTeamId = () => S.me?.team_id;
// the cap goes up $5 a season
const capFor = (y) => Number(S.settings.salary_cap) + 5 * (y - S.settings.season);
// how full a cap is, as a color: dark teal (empty), green, yellow, orange, pink-red (at the cap or over it)
const HEAT = [[0, [10, 62, 72]], [0.5, [0, 160, 146]], [0.7, [0, 206, 184]], [0.85, [255, 214, 10]], [0.95, [255, 138, 61]], [1, [255, 42, 77]]];
function heat(total, cap) {
  const x = Math.min(1, Math.max(0, total / cap));
  const i = Math.max(1, HEAT.findIndex(([at]) => x <= at));
  const [[a, from], [b, to]] = [HEAT[i - 1], HEAT[i]];
  const rgb = from.map((v, k) => Math.round(v + ((to[k] - v) * (x - a)) / (b - a)));
  return `background:rgb(${rgb});color:${x < 0.5 || x >= 1 ? '#fff' : '#05091d'}`;
}
const yearHead = (y) => `${y}<small>${money(capFor(y))}</small>`;
const isMinDeal = (years, annual) => Number(years) === 1 && Number(annual) === 1;
// Cole's rule: in the third NFL season or earlier
const isTaxi = (p) => !!p?.rookie_year && p.rookie_year >= S.settings.season - 2;
const splitName = (n) => { const parts = String(n || '').trim().split(/\s+/); const first = parts.shift() || ''; return [first, parts.join(' ')]; };
const shortName = (n) => { const [first, last] = splitName(n); return last ? `${first[0]}. ${last}` : first; };

// Sleeper-style position chip
const headshot = (p) => (p?.sleeper_id ? `https://sleepercdn.com/content/nfl/players/${encodeURIComponent(p.sleeper_id)}.jpg` : '');
const pos = (p) => (p ? `<span class="pos pos-${esc(String(p).toUpperCase())}">${esc(p)}</span>` : '');
const playerLine = (p) => `${pos(p?.position)}<span class="pmeta">${esc([p?.nfl_team, p?.age ? `Age ${p.age}` : ''].filter(Boolean).join(' · '))}</span>`;

async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

function countdownText(endsAt) {
  if (!endsAt) return '';
  let s = Math.floor((new Date(endsAt).getTime() - nowMs()) / 1000);
  if (s <= 0) return 'Closing…';
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;
  const p = (x) => String(x).padStart(2, '0');
  return (d ? d + 'd ' : '') + `${p(h)}:${p(m)}:${p(s)}`;
}
function urgency(endsAt) {
  const ms = new Date(endsAt).getTime() - nowMs();
  return ms <= 0 ? 'done' : ms < 3600e3 ? 'hot' : ms < 24 * 3600e3 ? 'warm' : '';
}
const clock = (endsAt) => `<span class="clock ${urgency(endsAt)}" data-ends="${esc(endsAt)}">${countdownText(endsAt)}</span>`;

setInterval(() => {
  document.querySelectorAll('[data-ends]').forEach((el) => {
    el.textContent = countdownText(el.dataset.ends);
    el.className = 'clock ' + urgency(el.dataset.ends);
  });
}, 1000);

function downloadCsv(filename, rows) {
  const cell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = rows.map((r) => r.map(cell).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ======================================================================
// data
// ======================================================================
async function loadLeague() {
  const [teams, caps, profiles] = await Promise.all([
    q(sb.from('teams').select('*').order('sort_order')),
    q(sb.from('team_caps').select('*')),
    q(sb.from('profiles').select('id,team_id,full_name,email,phone,is_approved,is_commissioner')),
  ]);
  S.teams = Object.fromEntries(teams.map((t) => [t.id, t]));
  S.caps = Object.fromEntries(caps.map((c) => [c.team_id, c]));
  S.owners = Object.fromEntries(profiles.filter((p) => p.team_id).map((p) => [p.team_id, p]));
  S.allProfiles = profiles;
  S.myTeam = S.teams[myTeamId()] || null;
  S.myCap = S.caps[myTeamId()] || null;
}
async function loadSettings() {
  S.settings = await q(sb.from('league_settings').select('*').eq('id', 1).single());
}
async function syncClock() {
  const t0 = Date.now();
  const { data, error } = await sb.rpc('clock_status');
  if (error || !data) return;
  const t1 = Date.now();
  S.offset = new Date(data.now).getTime() - (t0 + t1) / 2;
  S.paused = data.paused;
  S.resumesAt = data.resumes_at;
  renderBanner();
}
async function loadUnread() {
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
  S.unread = count || 0;
  renderNav();
}

function renderBanner() {
  if (S.settings && !S.settings.bidding_open) {
    banner.hidden = false;
    banner.textContent = 'Bidding is currently closed by the commissioner.';
  } else if (S.paused) {
    banner.hidden = false;
    banner.textContent = `Overnight pause: bidding reopens ${when(S.resumesAt)}.`;
  } else {
    banner.hidden = true;
  }
}

let channel;
function subscribeRealtime() {
  if (channel) return;
  let timer;
  const bump = () => { clearTimeout(timer); timer = setTimeout(() => { S.live?.(); S.modalLive?.(); loadUnread(); }, 300); };
  channel = sb
    .channel('auction-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'auctions' }, bump)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bids' }, bump)
    .subscribe();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.me?.is_approved) {
    syncClock(); loadUnread(); S.live?.(); S.modalLive?.();
  }
});

// ======================================================================
// startup + routing
// ======================================================================
// the opening cover: the trophy with the reigning champion on its plate, over the app while it loads
const lastChampion = () => { try { return JSON.parse(localStorage.champion || '[]'); } catch { return []; } };
function openCover() {
  const cover = document.getElementById('cover');
  if (!cover) return () => {};
  // an alert or saved link goes straight to its page
  if (location.hash.replace(/^#\/?/, '')) { cover.remove(); return () => {}; }
  cover.innerHTML = `<div class="covercup">${swettsCup(...lastChampion())}</div><h1>${esc(LEAGUE_NAME)}</h1>`;
  const shown = new Promise((r) => setTimeout(r, 1800));
  const close = () => { cover.classList.add('gone'); setTimeout(() => cover.remove(), 450); };
  cover.onclick = close;
  return () => shown.then(close);
}
// once a day, look up who holds the cup so the cover can show them right away next time
async function rememberChampion() {
  if (Date.now() - Number(localStorage.championAt || 0) < 864e5) return;
  const { seasons, champion } = await loadSeasons();
  for (const y of seasons) {
    const [all, err] = await loadStandings([y]);
    const c = champion(y, all);
    if (c.name) { localStorage.champion = JSON.stringify([c.name, y]); break; }
    if (err) return; // try again next time
  }
  localStorage.championAt = Date.now();
}

async function boot() {
  const closeCover = openCover();
  const { data } = await sb.auth.getSession();
  S.session = data.session;
  sb.auth.onAuthStateChange((event, session) => {
    S.session = session;
    if (event === 'SIGNED_OUT') setTimeout(start, 0);
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  window.addEventListener('hashchange', route);
  setInterval(() => S.me?.is_approved && syncClock(), 5 * 60 * 1000);
  await start().finally(closeCover);
  if (S.me?.is_approved) setTimeout(() => rememberChampion().catch(() => {}), 4000);
}

async function start() {
  S.live = null;
  if (!S.session) { S.me = null; renderNav(); banner.hidden = true; return renderTeamPicker(); }
  try {
    S.me = await q(sb.from('profiles').select('*').eq('id', S.session.user.id).single());
  } catch (e) {
    app.innerHTML = `<div class="card error">Couldn't load your account: ${esc(errMsg(e))}
      <button class="ghost wide" data-action="sign-out">Sign out</button></div>`;
    return;
  }
  if (!S.me.is_approved) { renderNav(); return renderPending(); }
  await Promise.all([loadLeague(), loadSettings(), syncClock()]);
  renderBanner();
  subscribeRealtime();
  loadUnread();
  resyncPush();
  route();
}

// old addresses still work (phone alerts and saved links use them)
const OLD_TABS = { auctions: 'center', board: 'center', my: 'center', depth: 'league', team: 'league', teams: 'league', me: 'alerts', commish: 'settings' };
let routeId = 0;
// a screen that finishes loading after the user moved on must not draw over the new one
const leftScreen = () => { const id = routeId; return () => id !== routeId; };

function route() {
  if (!S.me?.is_approved) return;
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  let tab = parts[0] || 'center';
  let popup = null;
  if (tab === 'commish' && !S.me.is_commissioner) tab = 'nicetry';
  if (tab === 'my') parts[1] = 'my';
  if (tab === 'a') { popup = Number(parts[1]); tab = 'center'; parts[1] = 'live'; }
  if (['depth', 'team', 'teams'].includes(tab)) parts[1] ||= 'rosters';
  tab = OLD_TABS[tab] || tab;
  if (modalId && popup !== modalId) closeAuction();
  S.live = null;
  routeId++;
  const views = {
    center: () => (parts[1] === 'draft' ? viewDraft(parts[2]) : parts[1] === 'my' ? viewMy() : viewAuctions(parts[1] || 'live')),
    league: () => (Number(parts[1]) ? viewTeam(Number(parts[1]), parts[2]) : (LEAGUE_VIEWS[parts[1]] || viewStandings)(parts[2])),
    org: () => (parts[1] === 'office' ? viewOffice(parts[2]) : viewTeam(myTeamId(), parts[1])),
    alerts: viewAlerts,
    settings: () => viewSettings(parts[1]),
    nicetry: async () => { app.innerHTML = '<div class="nicetry">Nice Try...</div>'; },
  };
  if (!views[tab]) tab = 'center';
  document.body.classList.toggle('madden', tab === 'center');
  document.body.classList.toggle('wide', (tab === 'league' && parts[1] === 'rosters') || (tab === 'center' && parts[1] === 'draft' && parts[2] === 'rankings'));
  document.body.classList.toggle('teamwide', tab === 'org' || (tab === 'league' && parts[1] !== 'rosters'));
  renderNav(tab === 'nicetry' ? 'settings' : tab);
  window.scrollTo(0, 0);
  const left = leftScreen();
  views[tab]().then(() => { if (popup && !left()) openAuction(popup); }).catch((e) => {
    if (!left()) app.innerHTML = `<div class="card error">Something went wrong: ${esc(errMsg(e))}</div>`;
  });
}

let activeTab = 'center';
function renderNav(tab) {
  if (tab) activeTab = tab;
  if (!S.me?.is_approved) { nav.hidden = true; return; }
  nav.hidden = false;
  const tabs = [
    ['center', ICONS.football, 'Off-Season Center'],
    ['league', ICONS.trophy, 'League'],
    ['org', ICONS.shield, 'My Organization'],
    ['alerts', ICONS.bell, 'Alerts'],
    ['settings', ICONS.gear, 'Settings'],
  ];
  nav.innerHTML = tabs.map(([k, icon, label]) =>
    `<a href="#/${k}" class="${k === 'org' ? 'org ' : ''}${k === activeTab ? 'active' : ''}"><span class="ico">${icon}${k === 'alerts' && S.unread ? `<i class="dot">${S.unread}</i>` : ''}</span><span class="nlabel">${label}</span></a>`
  ).join('');
}

// ======================================================================
// SIGN IN: "Which team do you run?" -> Next -> set up or sign in
// ======================================================================
async function renderTeamPicker(selected = '') {
  document.body.classList.remove('madden');
  app.innerHTML = `<div class="card auth"><p class="empty">Loading teams…</p></div>`;
  const { data: teams, error } = await sb.rpc('signup_teams');
  if (error) { app.innerHTML = `<div class="card auth error">Couldn't load teams: ${esc(errMsg(error))}</div>`; return; }
  app.innerHTML = `
    <div class="card auth">
      <div class="authcup">${swettsCup(...lastChampion())}</div>
      <h1>${esc(LEAGUE_NAME)}</h1>
      <form id="pickForm">
        <label>Which team do you run?
          <select name="team" required>
            <option value="">Choose your team…</option>
            ${teams.map((t) => `<option value="${t.id}" ${String(t.id) === String(selected) ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
        </label>
        <button class="primary big" ${selected ? '' : 'disabled'}>Next</button>
      </form>
    </div>`;
  const form = document.getElementById('pickForm');
  const btn = form.querySelector('button');
  form.team.onchange = () => { btn.disabled = !form.team.value; };
  form.onsubmit = (e) => {
    e.preventDefault();
    const t = teams.find((x) => String(x.id) === form.team.value);
    if (!t) return;
    t.claimed ? renderSignIn(t) : renderSetup(t);
  };
}

function renderSetup(team) {
  app.innerHTML = `
    <div class="card auth">
      <a href="#" class="back" data-action="pick-team" data-id="${team.id}">← Change team</a>
      <div class="teamhdr">${esc(team.name)}</div>
      <form id="setupForm">
        <label>Full name<input name="full_name" required autocomplete="name" maxlength="60"></label>
        <label>Phone number<input name="phone" type="tel" required autocomplete="tel" inputmode="tel"></label>
        <label>Email address<input name="email" type="email" required autocomplete="email"></label>
        <label>Create a password<input name="password" type="password" required minlength="6" autocomplete="new-password"></label>
        <label>Confirm password<input name="password2" type="password" required minlength="6" autocomplete="new-password"></label>
        <button class="primary big">Create my login</button>
      </form>
    </div>`;
  const form = document.getElementById('setupForm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.password.value !== form.password2.value) return toast("Passwords don't match.", 'bad');
    const btn = form.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.auth.signUp({
      email: form.email.value.trim(),
      password: form.password.value,
      options: { data: { team_id: team.id, full_name: form.full_name.value.trim(), phone: form.phone.value.trim() } },
    });
    btn.disabled = false;
    if (error) {
      const m = errMsg(error);
      return toast(/database error/i.test(m) ? 'Couldn\'t create your login. Someone may have just claimed this team. Ask the commissioner.' : m, 'bad');
    }
    if (!data.session) return toast('Check your email to confirm, then come back and sign in.');
    S.session = data.session;
    start();
  };
}

function renderSignIn(team) {
  app.innerHTML = `
    <div class="card auth">
      <a href="#" class="back" data-action="pick-team" data-id="${team.id}">← Change team</a>
      <div class="teamhdr">${esc(team.name)}</div>
      <form id="signinForm">
        <label>Email address<input name="email" type="email" required autocomplete="email"></label>
        <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
        <button class="primary big">Sign in</button>
      </form>
    </div>`;
  const form = document.getElementById('signinForm');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.auth.signInWithPassword({ email: form.email.value.trim(), password: form.password.value });
    if (error) { btn.disabled = false; return toast(/invalid/i.test(errMsg(error)) ? 'Wrong email or password.' : errMsg(error), 'bad'); }
    const { data: prof } = await sb.from('profiles').select('team_id').eq('id', data.user.id).single();
    if (prof?.team_id !== team.id) {
      await sb.auth.signOut();
      btn.disabled = false;
      return toast(`That login isn't linked to ${team.name}.`, 'bad');
    }
    S.session = data.session;
    start();
  };
}

function renderPending() {
  document.body.classList.remove('madden');
  app.innerHTML = `
    <div class="card auth">
      <h1>You're in line${S.me.full_name ? `, ${esc(firstName(S.me.full_name))}` : ''}!</h1>
      <p>The commissioner needs to confirm you run this team. You'll get in as soon as they approve you.</p>
      <p class="muted small">${esc(S.me.email)}</p>
      <button class="primary big" data-action="recheck">Check again</button>
      <button class="ghost" data-action="sign-out">Sign out</button>
    </div>`;
}

// ======================================================================
// AUCTIONS (Madden Mobile style)
// ======================================================================
let auctionPosFilter = 'ALL';

// top of every Off-Season Center screen. sub = live | my | results | draft
function centerHead(sub, counts = []) {
  const cap = S.myCap;
  const n = (st) => counts.filter((c) => c.status === st).length;
  const t = (k, label) => `<a href="#/center/${k}" class="${sub === k ? 'on' : ''}">${label}</a>`;
  return `
    <div class="mhead">
      <div class="mtitle">${ICONS.football}<span>OFF-SEASON<br>CENTER</span></div>
      <div class="mwallet">
        <span class="mpill" title="Roster"><span class="mpill-ico">▦</span>${cap ? `${filled(cap)}/${cap.roster_size}` : '—'}</span>
        <span class="mpill coin" title="Max offer"><span class="mcoin">$</span>${cap ? num(cap.max_offer) : '—'}</span>
      </div>
    </div>
    <div class="seg full">
      <a href="#/center" class="${sub !== 'draft' ? 'on' : ''}">Auction</a>
      <a href="#/center/draft" class="${sub === 'draft' ? 'on' : ''}">Draft</a>
    </div>
    ${sub === 'draft' ? '' : `<div class="mtabs">
      ${t('live', `LIVE <small>${n('open')}</small>`)}${t('my', 'MY BIDS')}${t('results', 'RESULTS')}
    </div>`}`;
}
const auctionCounts = () => q(sb.from('auctions').select('status').eq('status', 'open'));

let rookiePosFilter = 'ALL';
async function viewDraft(sub) {
  const left = leftScreen();
  const rankings = sub === 'rankings';
  await loadLeague();
  if (left()) return;
  app.innerHTML = `${centerHead('draft')}
    <div class="mtabs">
      <a href="#/center/draft" class="${rankings ? '' : 'on'}">DRAFT ORDER</a>
      <a href="#/center/draft/rankings" class="${rankings ? 'on' : ''}">ROOKIE RANKINGS</a>
    </div>
    <div id="dbody">${rankings ? rookieRankingsHtml() : '<p class="empty">Loading the draft order…</p>'}</div>`;
  if (rankings) return;
  let html;
  try {
    const season = S.settings.season;
    const [data, picks] = await Promise.all([
      fetchDraftOrderData(S.settings.sleeper_league_id, season),
      q(sb.from('draft_picks').select('*').eq('draft_year', season)),
    ]);
    html = draftOrderHtml(draftOrder({ ...data, teams: Object.values(S.teams), picks }), season);
  } catch (e) {
    html = `<div class="card error"><p>${esc(errMsg(e))}</p><button class="ghost" type="button" data-action="draft-retry">Try again</button></div>`;
  }
  if (!left()) document.getElementById('dbody').innerHTML = html;
}

function draftOrderHtml({ slots, playoffsDone, consolationDone }, season) {
  if (!slots.length) return `<p class="empty">No ${season} picks to show.</p>`;
  const byCode = Object.fromEntries(Object.values(S.teams).map((t) => [t.pick_code, t]));
  const done = playoffsDone && consolationDone;
  const row = (x) => {
    const orig = byCode[x.pick.original_team];
    const traded = orig?.id !== x.pick.team_id;
    const note = x.moved === 'first' ? 'Won the consolation bracket' : x.moved === 'five' ? 'Moved up 5: won the consolation bracket'
      : x.pick.round !== x.round ? `Originally a round ${x.pick.round} pick` : '';
    return `
      <div class="drow ${x.pick.team_id === myTeamId() ? 'me' : ''}">
        <span class="dslot">${x.round}.${String(x.slot).padStart(2, '0')}</span>
        <span class="dorig">${esc(orig?.name || x.pick.original_team)}</span>
        <span class="darrow">${traded ? '→' : ''}</span>
        <span class="downer ${traded ? 'traded' : ''}">${esc(teamName(x.pick.team_id))}</span>
        ${note ? `<span class="dnote">${note}</span>` : ''}
      </div>`;
  };
  const rounds = [...new Set(slots.map((x) => x.round))];
  return `
    ${rounds.map((r) => {
      const list = slots.filter((x) => x.round === r);
      const k = slots.find((x) => x.pick.round === r)?.pick;
      return `
    <div class="card dround">
      <h3>Round ${r} <span class="count">${done ? 'Final' : 'Presumed'}</span> ${k ? `<span class="count">${dealText(k.annual_amount, k.years)}</span>` : ''}</h3>
      <div class="drow dhead"><span>PICK</span><span>ORIGINAL TEAM</span><span></span><span>OWNED BY</span></div>
      ${list.map(row).join('')}
    </div>`;
    }).join('')}`;
}

const collegeShot = (id) => `https://a.espncdn.com/combiner/i?img=/i/headshots/college-football/players/full/${encodeURIComponent(id)}.png&w=200&h=146`;
function rookieRankingsHtml() {
  const { players, sources, season } = ROOKIES;
  const list = players.map((p, i) => ({ ...p, rank: i + 1 })).filter((p) => rookiePosFilter === 'ALL' || p.pos === rookiePosFilter);
  return `
    <div class="mfilters">
      ${['ALL', 'QB', 'RB', 'WR', 'TE'].map((p) => `<button class="mfilter ${p === rookiePosFilter ? 'on' : ''} ${p !== 'ALL' ? 'pf-' + p : ''}" data-action="rookie-filter" data-pos="${p}">${p}</button>`).join('')}
    </div>
    <div class="card">
      <h3>${season} Rookies <span class="count">Superflex</span></h3>
      <div class="rlist">
      <div class="rrow dhead"><span>#</span><span>PLAYER</span><span>AVG</span><span>RANGE</span></div>
      ${list.map((p) => `
      <div class="rrow">
        <span class="dslot">${p.rank}</span>
        <span class="rshot">${p.espn ? `<picture><source media="(min-width: 900px)" srcset="${collegeShot(p.espn)}"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" alt="" loading="lazy" onerror="this.remove()"></picture>` : ''}</span>
        <span><b>${esc(p.name)}</b><span class="prow">${pos(p.pos)}<span class="pmeta">${esc(p.college)}</span></span></span>
        <span class="ravg">${p.avg.toFixed(1)}</span>
        <span class="rrange">${p.hi === p.lo ? p.hi : `${p.hi}–${p.lo}`}<small>${p.n} of ${sources.length} sites</small></span>
      </div>`).join('')}
      </div>
    </div>
    <div class="card small">
      <h3>Sources</h3>
      ${sources.map((x) => `<p class="rsource"><a class="accent" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a> <span class="muted">${esc(x.date)}</span></p>`).join('')}
    </div>`;
}

async function viewAuctions(sub) {
  const left = leftScreen();
  if (!['live', 'results'].includes(sub)) sub = 'live';
  S.live = () => viewAuctions(sub);
  await loadLeague();
  const statuses = { live: ['open'], results: ['pending_review', 'awarded'] }[sub] || ['open'];
  const [auctions, mine, counts] = await Promise.all([
    q(sb.from('auctions').select(AUCTION_SELECT).in('status', statuses).order('id', { ascending: false }).limit(sub === 'results' ? 60 : 200)),
    q(sb.from('bids').select('auction_id').eq('team_id', myTeamId())),
    auctionCounts(),
  ]);
  if (left()) return;
  const myIds = new Set(mine.map((b) => b.auction_id));
  let list = auctions;
  if (sub === 'live') list.sort((x, y) => new Date(x.ends_at) - new Date(y.ends_at));
  const shown = auctionPosFilter === 'ALL' ? list : list.filter((a) => a.player?.position === auctionPosFilter);

  app.innerHTML = `
    ${centerHead(sub, counts)}
    <div class="mfilters">
      ${['ALL', ...POS_ORDER].map((p) => `<button class="mfilter ${p === auctionPosFilter ? 'on' : ''} ${p !== 'ALL' ? 'pf-' + p : ''}" data-action="pos-filter" data-pos="${p}">${p}</button>`).join('')}
    </div>
    ${shown.length
      ? `<div class="mstrip">${shown.map((a) => maddenCard(a, myIds)).join('')}</div>`
      : `<p class="empty">${sub === 'live' ? 'No live auctions right now.' : 'No results yet.'}</p>`}
  `;
}

// ======================================================================
// ACTION PHOTOS (auction cards only; the depth chart keeps headshots)
// The commissioner picks a photo, the background is removed right on the device
// (free img.ly tool, downloaded the first time it's used), and the cut-out is saved.
// ======================================================================
const ART_BUCKET = 'player-art';
const cardArt = (p) => p?.action_url || headshot(p);
const artImg = (p, cls) => {
  const src = cardArt(p);
  return src ? `<img class="${cls}${p.action_url ? ' action' : ''}" src="${esc(src)}" alt="" loading="lazy" onerror="this.parentNode.classList.remove('has-img');this.remove()">` : '';
};
let bgTool = null;
const loadBgTool = () => (bgTool ||= import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm'));

function alphaBox(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, see = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = d[(y * w + x) * 4 + 3];
    if (a < 250) see = true;
    if (a > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { see, box: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}
async function toCanvas(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return { c, ctx };
}
// returns a trimmed, resized cut-out (webp, or png where webp isn't supported)
async function makeCutout(file, status) {
  let { c, ctx } = await toCanvas(file);
  // already a cut-out (e.g. "Copy Subject" on iPhone)? use it as is
  if (!alphaBox(ctx, c.width, c.height).see) {
    status('Loading the cut-out tool… (first time only, about a minute)');
    const { removeBackground } = await loadBgTool();
    const out = await removeBackground(file, {
      output: { format: 'image/png' },
      progress: (key, cur, total) => status(key.startsWith('fetch')
        ? `Downloading the cut-out tool… ${total ? Math.round((cur / total) * 100) : 0}%`
        : 'Cutting out the player…'),
    });
    ({ c, ctx } = await toCanvas(out));
  }
  const { box } = alphaBox(ctx, c.width, c.height);
  if (!box) throw new Error("Couldn't find a player in that photo.");
  const scale = Math.min(1, 900 / Math.max(box.w, box.h));
  const o = document.createElement('canvas');
  o.width = Math.round(box.w * scale); o.height = Math.round(box.h * scale);
  o.getContext('2d').drawImage(c, box.x, box.y, box.w, box.h, 0, 0, o.width, o.height);
  let blob = await new Promise((r) => o.toBlob(r, 'image/webp', 0.88));
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => o.toBlob(r, 'image/png'));
  return blob;
}

const photoEditorHtml = (p) => `
  <div class="photoedit" data-player="${p.id}">
    <div class="peprev tint-${esc(p.position || 'X')}"><div class="mart ${cardArt(p) ? 'has-img' : ''}">${SILHOUETTE}${artImg(p, 'mphoto')}</div></div>
    <div class="peside">
      <b>Card photo</b>
      <p class="muted small pestatus">${p.action_url ? 'Using an action photo.' : 'Using the headshot.'}</p>
      <label class="ghost tiny filebtn">Choose photo<input type="file" accept="image/*" hidden></label>
      <div class="btnrow">
        <button type="button" class="primary tiny pesave" hidden>Save</button>
        ${p.action_url ? '<button type="button" class="ghost tiny peclear">Use headshot</button>' : ''}
      </div>
    </div>
  </div>`;

function wirePhotoEditor(root, p, onSaved) {
  const box = root.querySelector(`.photoedit[data-player="${p.id}"]`);
  if (!box) return;
  const status = (t) => { box.querySelector('.pestatus').textContent = t; };
  const art = box.querySelector('.mart');
  const save = box.querySelector('.pesave');
  let blob = null;
  box.querySelector('input[type=file]').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    save.hidden = true;
    try {
      blob = await makeCutout(file, status);
      art.classList.add('has-img');
      art.querySelector('.mphoto')?.remove();
      art.insertAdjacentHTML('beforeend', `<img class="mphoto action" src="${URL.createObjectURL(blob)}" alt="">`);
      status('Looks good? Save it.');
      save.hidden = false;
    } catch (err) {
      status('');
      toast(err.message || "Couldn't cut out that photo.", 'bad');
    }
  };
  const oldPath = () => (p.action_url?.split(`/${ART_BUCKET}/`)[1] || null);
  save.onclick = async () => {
    if (!blob) return;
    save.disabled = true;
    const path = `${p.id}-${Date.now()}.${blob.type === 'image/webp' ? 'webp' : 'png'}`;
    const up = await sb.storage.from(ART_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
    if (up.error) { save.disabled = false; return toast(errMsg(up.error), 'bad'); }
    const url = sb.storage.from(ART_BUCKET).getPublicUrl(path).data.publicUrl;
    const { error } = await sb.from('players').update({ action_url: url }).eq('id', p.id);
    if (error) { save.disabled = false; return toast(errMsg(error), 'bad'); }
    if (oldPath()) sb.storage.from(ART_BUCKET).remove([oldPath()]);
    p.action_url = url;
    toast(`${p.name}'s card photo is saved.`, 'good');
    onSaved?.();
  };
  box.querySelector('.peclear')?.addEventListener('click', async () => {
    const { error } = await sb.from('players').update({ action_url: null }).eq('id', p.id);
    if (error) return toast(errMsg(error), 'bad');
    if (oldPath()) sb.storage.from(ART_BUCKET).remove([oldPath()]);
    p.action_url = null;
    toast(`${p.name} is back to the headshot.`, 'good');
    onSaved?.();
  });
}

function maddenCard(a, myIds) {
  const p = a.player || {};
  const [first, last] = splitName(p.name);
  const h = a.high;
  const winning = h && h.team_id === myTeamId();
  const ribbon = a.status === 'open'
    ? (winning ? '<div class="mribbon win">WINNING</div>' : myIds.has(a.id) ? '<div class="mribbon out">OUTBID</div>' : '')
    : a.status === 'awarded' ? '<div class="mribbon signed">SIGNED</div>'
    : a.status === 'pending_review' ? '<div class="mribbon pend">CLOSED</div>' : '';
  const timer = a.status === 'open'
    ? `<span class="mclock">${ICONS.clock}</span>${clock(a.ends_at)}`
    : a.status === 'queued' ? '<span class="muted">IN QUEUE</span>'
    : `<span class="muted">${esc(STATUS[a.status].toUpperCase())}</span>`;
  return `
    <a class="mcard tint-${esc(p.position || 'X')}" href="#/a/${a.id}" data-action="open-auction" data-id="${a.id}">
      <div class="mframe">
        <div class="mart ${cardArt(p) ? 'has-img' : ''}">
          ${SILHOUETTE}
          ${artImg(p, 'mphoto')}
          <span class="mteam">${esc(p.nfl_team || '')}</span>
          ${ribbon}
        </div>
        <div class="mplate">
          <span class="mfirst">${esc(first)}</span>
          <span class="mlast">${esc(last || first)}</span>
        </div>
        <div class="mhex"><b>${esc(p.position || '')}</b><small>${p.age ? 'AGE ' + esc(p.age) : ''}</small></div>
      </div>
      <div class="mtimer">${timer}</div>
      <div class="mrow blue"><span>HIGH BID</span><b>${h ? `${money(h.annual_amount)}/${h.years}yr` : '---'}</b></div>
      <div class="mrow dark"><span>VALUE</span><b>${h ? num(h.contract_value) : '---'}</b></div>
      <div class="mrow blue"><span>LEADER</span><b class="mleader">${h ? esc(teamName(h.team_id)) : '---'}</b></div>
    </a>`;
}

// ======================================================================
// BID POP-UP: bid history on top (newest first), then the bid box
// ======================================================================
const LOW_BID = 'Bid is not higher than current winner. Place higher bid or move on.';
const stamp = (t) => new Date(t).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let modalId = null;

function closeAuction() {
  modalId = null;
  S.modalLive = null;
  document.getElementById('modal')?.remove();
  document.body.classList.remove('modal-open');
  if (location.hash.startsWith('#/a/')) history.replaceState(null, '', '#/center');
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalId) closeAuction(); });

function bidLog(a, bids, commish) {
  if (!bids.length) return '<p class="bidempty">No bids yet.</p>';
  const canVoid = commish && ['open', 'pending_review'].includes(a.status);
  return `
    <div class="bidrow bidhdr"><span>DATE / TIME · TEAM</span><span>BID</span><span>VALUE</span></div>
    ${bids.map((b) => `
      <div class="bidrow ${b.id === a.high?.id ? 'top' : ''} ${b.team_id === myTeamId() ? 'me' : ''}">
        <span class="bwho"><span class="bwhen">${stamp(b.created_at)}</span><b class="bteam">${esc(teamName(b.team_id))}</b></span>
        <span class="bamt">${dealText(b.annual_amount, b.years)}</span>
        <span class="bval">${num(b.contract_value)}${canVoid ? ` <button class="ghost tiny" data-action="void-bid" data-id="${b.id}" title="Remove bid">✕</button>` : ''}</span>
      </div>`).join('')}`;
}

async function openAuction(id) {
  modalId = id;
  let m = document.getElementById('modal');
  if (!m) { m = document.createElement('div'); m.id = 'modal'; document.body.append(m); }
  document.body.classList.add('modal-open');
  m.innerHTML = '<div class="mback" data-action="close-auction"></div><div class="msheet"><p class="empty">Loading…</p></div>';
  const sheet = m.querySelector('.msheet');
  let a;
  try { a = await q(sb.from('auctions').select(AUCTION_SELECT).eq('id', id).single()); }
  catch (e) { sheet.innerHTML = `<p class="empty">Couldn't load that auction.</p>`; return; }
  if (modalId !== id) return;
  const s = S.settings;
  const commish = S.me.is_commissioner;
  const p = a.player || {};
  let current = a;

  sheet.innerHTML = `
    <div class="mhd tint-${esc(p.position || 'X')}">
      ${cardArt(p) ? `<img class="mhdphoto${p.action_url ? ' action' : ''}" src="${esc(cardArt(p))}" alt="" onerror="this.remove()">` : ''}
      <div class="mhdtext"><div class="mhdname">${esc(p.name)}</div><div class="prow">${playerLine(p)}</div></div>
      <button type="button" class="mclose" data-action="close-auction" aria-label="Close">✕</button>
    </div>
    <div class="mclockrow" id="mClock"></div>
    <div class="bidlog" id="mBids"></div>
    ${a.status === 'open' ? `
      <form id="bidForm" class="mform">
        <div class="row2">
          <label>Years<select name="years">${range(s.min_years, s.max_years).map((y) => `<option value="${y}">${yrs(y)}</option>`).join('')}</select></label>
          <label>Per year (${esc(MONEY)})<input name="annual" type="number" inputmode="numeric" min="${s.min_annual_amount}" step="${s.whole_amounts ? 1 : 'any'}" required placeholder="0"></label>
        </div>
        <div id="preview" class="preview muted"></div>
        <div class="mmax">Max offer <b class="accent" id="maxLeft">—</b></div>
        <button class="primary big">Place bid</button>
      </form>` : ''}
    ${commish ? commishAuctionTools(a) : ''}
    ${commish ? `<div class="card commish">${photoEditorHtml(p)}</div>` : ''}`;
  if (commish) wirePhotoEditor(sheet, p, () => { openAuction(id); S.live?.(); });

  const form = sheet.querySelector('#bidForm');
  let available = null;
  const refresh = async () => {
    let fresh, bids, committed;
    try {
      [fresh, bids, committed] = await Promise.all([
        q(sb.from('auctions').select(AUCTION_SELECT).eq('id', id).single()),
        q(sb.from('bids').select('*').eq('auction_id', id).order('created_at', { ascending: false })),
        form ? sb.rpc('team_committed', { p_team_id: myTeamId(), p_except_auction: id }).then((r) => r.data) : null,
      ]);
    } catch (e) {
      if (modalId === id) { closeAuction(); toast('That auction was removed.'); S.live?.(); }
      return;
    }
    if (modalId !== id) return;
    if (fresh.status !== current.status) return openAuction(id);
    current = fresh;
    const lead = fresh.high;
    sheet.querySelector('#mClock').innerHTML = `
      <div class="mclockline">${fresh.status === 'open'
        ? `<span class="mclock">${ICONS.clock}</span>${clock(fresh.ends_at)}`
        : `<span class="status ${fresh.status}">${STATUS[fresh.status]}</span>`}</div>
      <div class="mleaderline ${lead?.team_id === myTeamId() ? 'me' : ''}">
        <span>${fresh.status === 'open' ? 'CURRENT LEADER' : 'WINNER'}</span>
        <b>${lead ? `${esc(teamName(lead.team_id))}${lead.team_id === myTeamId() ? ' (you)' : ''}` : 'No bids yet'}</b>
      </div>`;
    sheet.querySelector('#mBids').innerHTML = bidLog(fresh, bids, commish);
    if (form) {
      await loadLeague();
      const cap = Number(S.myCap?.max_offer ?? 0);
      available = s.count_leading_bids_against_cap ? cap - Number(committed || 0) : cap;
      sheet.querySelector('#maxLeft').textContent = money(available);
      updatePreview();
    }
  };
  S.modalLive = refresh;

  let previewTimer;
  async function updatePreview() {
    if (!form) return;
    const years = Number(form.years.value);
    const annual = Number(form.annual.value);
    const box = sheet.querySelector('#preview');
    if (!annual) { box.className = 'preview muted'; box.textContent = ''; return; }
    const { data: v, error } = await sb.rpc('contract_value', { p_years: years, p_annual: annual });
    if (error || modalId !== id) return;
    const beat = current.high?.contract_value;
    const mine = current.high?.team_id === myTeamId();
    const overCap = s.enforce_cap && !isMinDeal(years, annual) && available != null && annual > available;
    const low = beat != null && Number(v) <= Number(beat);
    box.className = 'preview ' + (!mine && !overCap && !low ? 'good' : 'bad');
    box.innerHTML = `Contract value <b>${num(v)}</b>` +
      (mine ? ' · your team already holds the high bid'
        : overCap ? ` · over your max offer (${money(available)})`
        : low ? ' · not higher than the current winner'
        : beat != null ? ` · beats <b>${num(beat)}</b>` : ' · first bid');
  }
  if (form) {
    form.oninput = () => { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 200); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const years = Number(form.years.value);
      const annual = Number(form.annual.value);
      const { data: v } = await sb.rpc('contract_value', { p_years: years, p_annual: annual });
      if (current.high && v != null && Number(v) <= Number(current.high.contract_value)) return toast(LOW_BID, 'bad');
      if (!confirm(`Bid ${dealText(annual, years)} on ${p.name}?\n\nBids are binding.`)) return;
      const btn = form.querySelector('button');
      btn.disabled = true;
      const { error } = await sb.rpc('place_bid', { p_auction_id: id, p_years: years, p_annual: annual });
      btn.disabled = false;
      if (error) return toast(errMsg(error), 'bad');
      toast("Bid placed. You're winning!", 'good');
      form.reset();
      refresh();
      S.live?.();
    };
  }
  await refresh();
}

function commishAuctionTools(a) {
  if (!['queued', 'open', 'pending_review'].includes(a.status)) return '';
  return `
    <div class="card commish">
      <h3>Commissioner</h3>
      ${a.status === 'pending_review' ? `
        <div class="btnrow">
          ${a.high ? `<button class="primary" data-action="approve" data-id="${a.id}">Approve result</button>` : ''}
          <button class="danger" data-action="cancel-auction" data-id="${a.id}">Cancel (no signing)</button>
        </div>` : ''}
      ${a.status === 'open' ? `
        <label>Change end time<input type="datetime-local" id="endInput" value="${toLocalInput(a.ends_at)}"></label>
        <div class="btnrow">
          <button class="ghost" data-action="set-end" data-id="${a.id}">Save end time</button>
          <button class="danger" data-action="cancel-auction" data-id="${a.id}">Cancel auction</button>
        </div>` : ''}
      ${a.status === 'queued' ? `<button class="danger" data-action="cancel-auction" data-id="${a.id}">Remove from queue</button>` : ''}
    </div>`;
}

// ======================================================================
// DEPTH CHART: Team mode (one roster, rows + yearly salaries) and
// League mode (every roster side by side, like Sleeper's slow auction board)
// ======================================================================

function buildDepthChart(contracts, lineup) {
  const pool = [...contracts].sort((a, b) => b.annual_amount - a.annual_amount || a.player.name.localeCompare(b.player.name));
  const used = new Set();
  // fill strict slots first (QB, RB...), then flex slots, keeping lineup order for display
  const order = lineup.map((slot, i) => ({ slot, i })).sort((x, y) =>
    (SLOT_ELIGIBLE[x.slot]?.length || 9) - (SLOT_ELIGIBLE[y.slot]?.length || 9));
  const starters = new Array(lineup.length).fill(null);
  for (const { slot, i } of order) {
    const ok = SLOT_ELIGIBLE[slot] || [slot];
    const pick = pool.find((c) => !used.has(c.id) && ok.includes(c.player.position));
    if (pick) { used.add(pick.id); starters[i] = pick; }
  }
  return { starters, bench: pool.filter((c) => !used.has(c.id)) };
}

const posRank = (p) => { const i = POS_ORDER.indexOf(p); return i < 0 ? 99 : i; };
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
const pickName = (k) => `${k.draft_year} ${ORD[k.round] || k.round + 'th'} Rd (${k.original_team})`;
const dealText = (amount, years) => `${money(amount)}/${years}yr`;

// one list of rows: starters, bench (players QB-RB-WR-TE-K, then picks, then empty spots), taxi.
// The taxi spots are part of bench_slots. Picks after the 1st round go to taxi; if they don't all fit, the highest go to the bench.
const TAXI_SLOTS = 4;
function depthRows(contracts, picks) {
  const s = S.settings;
  const lineup = s.lineup || [];
  const benchSize = s.bench_slots - TAXI_SLOTS;
  const { starters, bench } = buildDepthChart(contracts, lineup);
  bench.sort((a, b) => posRank(a.player.position) - posRank(b.player.position) || b.annual_amount - a.annual_amount || a.player.name.localeCompare(b.player.name));
  const pk = [...picks].sort((a, b) => a.draft_year - b.draft_year || a.round - b.round || a.original_team.localeCompare(b.original_team));
  const later = pk.filter((k) => k.round > 1);
  const extra = later.splice(0, Math.max(0, later.length - TAXI_SLOTS));
  const benchPicks = [...pk.filter((k) => k.round === 1), ...extra];
  const taxi = later.map((k) => ({ slot: 'TAXI', k }));
  const over = () => bench.length + benchPicks.length > benchSize;
  // bench too full: the cheapest taxi-eligible players take open taxi spots
  const young = bench.filter((c) => isTaxi(c.player)).sort((a, b) => a.annual_amount - b.annual_amount);
  while (over() && taxi.length < TAXI_SLOTS && young.length) {
    const c = young.shift();
    bench.splice(bench.indexOf(c), 1);
    taxi.push({ slot: 'TAXI', c });
  }
  const rows = starters.map((c, i) => ({ slot: lineup[i], c, starter: true }));
  // still too full: a pick holds any empty starting spot (latest pick first)
  for (let i = rows.length - 1; i >= 0 && over() && benchPicks.length; i--) {
    if (!rows[i].c) rows[i].k = benchPicks.pop();
  }
  bench.forEach((c) => rows.push({ slot: 'BN', c }));
  benchPicks.forEach((k) => rows.push({ slot: 'BN', k }));
  while (rows.length < lineup.length + benchSize) rows.push({ slot: 'BN' });
  while (taxi.length < TAXI_SLOTS) taxi.push({ slot: 'TAXI' });
  return [...rows, ...taxi];
}
const deal = (r) => r.c || (r.k && { annual_amount: r.k.annual_amount, years: r.k.years, start_year: r.k.draft_year, option: r.k.round === 1 });
// what goes in a year box: the salary, then OPT (1st-round picks) and FA the year after the deal ends
function yearCell(r, y) {
  const d = deal(r);
  if (!d) return { cls: '', text: '' };
  const last = d.start_year + d.years - 1;
  if (y >= d.start_year && y <= last) return { cls: 'on', text: money(d.annual_amount) };
  if (d.option && y === last + 1) return { cls: 'opt', text: 'OPT' };
  if (y === last + (d.option ? 2 : 1)) return { cls: 'fa', text: 'FA' };
  return { cls: '', text: '' };
}

const activeIn = (c, season) => season >= c.start_year && season < c.start_year + c.years;
const slotText = (slot) => SLOT_LABEL[slot] || slot;
const filled = (cap) => (cap ? cap.roster_size - cap.roster_open : 0);

function tileInner(r) {
  if (r.k) return `<span class="dtag">PICK</span><span class="dname">${esc(pickName(r.k))}</span>`;
  if (!r.c) return `<span class="dname dempty">Empty</span>`;
  const p = r.c.player;
  return `<span class="dtag">${esc(p.position)} - ${esc(p.nfl_team || 'FA')}${isTaxi(p) ? '<i class="dtaxi">TAXI</i>' : ''}</span>
    <span class="dname"><span class="nfull">${esc(p.name)}</span><span class="nshort">${esc(shortName(p.name))}</span></span>`;
}
const tileClass = (r) => (r.k ? 'pick' : !r.c ? 'empty' : `dpos-${esc(r.c.player.position)}`);

const orgHead = (t) => `<div class="orghead"><span class="orgbadge">${ICONS.shield}</span><div><span class="orgtag">MY ORGANIZATION</span><h1>${esc(t.name)}</h1></div></div>`;
const teamTabs = (base, sub, own) => `
    <div class="mtabs">${[['', 'DEPTH CHART'], ['salary', 'SALARY'], ...(own ? [['office', 'MY GM OFFICE']] : [])]
    .map(([k, label]) => `<a href="${base}${k && `/${k}`}" class="${k === (sub || '') ? 'on' : ''}">${label}</a>`).join('')}</div>`;

// My GM Office: private planning (office.js)
async function viewOffice(sub) {
  const left = leftScreen();
  await Promise.all([loadLeague(), loadSettings()]);
  const [contracts, picks, capYears, players, block, targets, trades, plans, prices, auctions] = await Promise.all([
    q(sb.from('contracts').select('*,player:players(name,position,nfl_team,age,sleeper_id,rookie_year)')),
    q(sb.from('draft_picks').select('*')),
    q(sb.from('team_cap_years').select('*').order('season')),
    q(sb.from('players').select('id,name,position,nfl_team,age,sleeper_id,rookie_year')),
    q(sb.from('trade_block').select('contract_id,pick_id')),
    q(sb.from('gm_targets').select('player_id,note').order('created_at')),
    q(sb.from('gm_trades').select('*').order('created_at', { ascending: false })),
    q(sb.from('gm_plans').select('*').order('created_at', { ascending: false })),
    q(sb.from('gm_prices').select('lows,players')),
    q(sb.from('auctions').select(AUCTION_SELECT).eq('status', 'open')),
  ]);
  if (left()) return;
  app.innerHTML = `${orgHead(S.myTeam)}${teamTabs('#/org', 'office', true)}<div id="office"></div>`;
  drawOffice(document.getElementById('office'), sub || '', {
    esc, money, pos, headshot, dealText, pickName, dealEnd, isTaxi, capBar, capFor, toast, contracts, picks, capYears, players, block, targets, trades, plans, prices: prices[0], auctions, sb, q, maxYears: S.settings.max_years, sleeperLeague: S.settings.sleeper_league_id,
    teams: S.teams, caps: S.caps, season: S.settings.season, me: myTeamId(),
  });
}

// one team: depth chart + salary. Mine is My Organization; the rest open from League.
async function viewTeam(teamId, sub) {
  const left = leftScreen();
  await Promise.all([loadLeague(), loadSettings()]);
  if (left()) return;
  const t = S.teams[teamId];
  if (!t) { app.innerHTML = '<p class="empty">Team not found.</p>'; return; }
  const own = activeTab === 'org';
  const base = own ? '#/org' : `#/league/${t.id}`;
  const salary = sub === 'salary';
  const s = S.settings;
  const [contracts, picks, capYears] = await Promise.all([
    q(sb.from('contracts').select('*,player:players(name,position,nfl_team,age,sleeper_id,rookie_year)').eq('team_id', t.id)),
    q(sb.from('draft_picks').select('*').eq('team_id', t.id)),
    q(sb.from('team_cap_years').select('*').eq('team_id', t.id).order('season')),
  ]);
  if (left()) return;
  const cap = S.caps[t.id];
  const teams = Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order);

  app.innerHTML = `
    ${own ? orgHead(t) : `
    <div class="dtoolbar">
      <a class="dback" href="#/league/rosters" aria-label="Back to League Rosters">‹</a>
      <select class="teamselect" id="depthTeam">
        ${teams.map((x) => `<option value="${x.id}" ${x.id === t.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}
      </select>
    </div>`}
    ${teamTabs(base, sub, own)}
    ${salary ? salaryHtml(contracts, picks, capYears, cap) : depthHtml(contracts, picks)}`;
  // phone: tap a season's bar to see what makes up its number
  app.querySelectorAll('.cpbars button').forEach((b) => {
    b.onclick = () => {
      app.querySelectorAll('.cpbars button').forEach((x) => x.setAttribute('aria-pressed', x === b));
      app.querySelectorAll('.cptiles').forEach((x) => { x.hidden = x.dataset.capyear !== b.dataset.capyear; });
    };
  });
  const pick = document.getElementById('depthTeam');
  if (pick) pick.onchange = (e) => { location.hash = `#/league/${e.target.value}${salary ? '/salary' : ''}`; };
}

// cap bars by season, then every contract and pick that adds up to them
function capBar(y, min) {
  const full = y.total / capFor(y.season);
  const tint = heat(y.total - min, capFor(y.season)); // same color as the League salary board
  // the bar's track is the cap; a short bar's number sits above it, so it stays white
  return `<span class="cbar" style="${tint};background:none"><span class="cfill" style="height:${Math.min(1.06, Math.max(0, full)) * 100}%;${tint}"></span>
    <b${full < 0.3 ? ' class="low"' : ''}>${money(y.total)}</b></span>
    <span class="cyear" style="${tint}">${y.season}</span>`;
}
function salaryHtml(contracts, picks, capYears, cap) {
  const seasons = capYears.map((y) => y.season);
  const inRange = (d) => d.start_year + d.years - 1 >= seasons[0] && d.start_year <= seasons.at(-1);
  const rows = [
    ...contracts.map((c) => ({ c })).filter((r) => inRange(deal(r)))
      .sort((a, b) => b.c.annual_amount - a.c.annual_amount || b.c.years - a.c.years || a.c.player.name.localeCompare(b.c.player.name)),
    ...picks.map((k) => ({ k })).filter((r) => inRange(deal(r)))
      .sort((a, b) => a.k.draft_year - b.k.draft_year || a.k.round - b.k.round || a.k.original_team.localeCompare(b.k.original_team)),
  ];
  const heads = seasons.map((y) => `<th class="yr"><span class="nfull">${y}</span><span class="nshort">'${String(y).slice(2)}</span></th>`).join('');
  const line = (label, f) => `<tr><td>${label}</td>${capYears.map((y) => `<td>${f(y)}</td>`).join('')}</tr>`;
  const byCode = Object.fromEntries(Object.values(S.teams).map((t) => [t.pick_code, t.name]));
  const bar = (y) => capBar(y, y.season === S.settings.season ? Number(cap?.min_deals || 0) : 0);
  const face = (p) => `<span class="thead">${headshot(p) ? `<img src="${headshot(p)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  const row = (r) => {
    const p = r.c?.player;
    const d = deal(r);
    return `
        <tr class="${p ? '' : 'pick'}"><td><div class="scell">${face(p)}<div><b>${esc(p ? p.name : pickName(r.k))}</b>${p ? `<small>${pos(p.position)} ${esc(p.nfl_team || 'FA')}</small>` : ''}</div></div></td>
          ${p ? `<td class="xtra">${pos(p.position)}</td><td class="xtra">${esc(p.nfl_team || 'FA')}</td><td class="xtra">${p.age ?? '—'}</td>` : `<td class="xtra from" colspan="3">${esc(byCode[r.k.original_team] || r.k.original_team)}</td>`}
          <td class="xtra">${dealText(d.annual_amount, d.years)}</td>
          ${seasons.map((y) => { const c = yearCell(r, y); return `<td class="yr"><span class="ycell ${c.cls}">${c.text}</span></td>`; }).join('')}</tr>`;
  };
  const block = (title, cols, list) => (list.length ? `
    <div class="card">
      <h3>${title} <span class="count">${list.length}</span></h3>
      <table class="captable saltable"><tr>${cols}<th class="xtra deal">Contract</th>${heads}</tr>${list.map(row).join('')}</table>
    </div>` : '');
  return `
    <div class="card">
      <h3>Cap by season</h3>
      <div class="capphone">
        <div class="cpbars">${capYears.map((y) => `<button type="button" data-capyear="${y.season}" aria-pressed="${y.season === S.settings.season}">${bar(y)}</button>`).join('')}</div>
        ${capYears.map((y) => `<div class="cptiles" data-capyear="${y.season}" ${y.season === S.settings.season ? '' : 'hidden'}>
          ${[['Salaries', money(y.salaries)], ['Received', Number(y.received) ? money(-y.received) : '—'], ['Dead cap', Number(y.dead) ? money(y.dead) : '—'], ['Salary cap', money(capFor(y.season))]]
    .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`).join('')}
      </div>
      <table class="captable capyears">
        <tr class="cbars"><td>Cap number</td>${capYears.map((y) => `<td>${bar(y)}</td>`).join('')}</tr>
        ${line('Salary cap', (y) => money(capFor(y.season)))}
        ${line('Salaries + picks', (y) => money(y.salaries))}
        ${line('Received cap', (y) => (Number(y.received) ? money(-y.received) : '—'))}
        ${line('Dead cap', (y) => (Number(y.dead) ? money(y.dead) : '—'))}
      </table>
    </div>
    ${block('Contracts', '<th>Player</th><th class="xtra">Pos</th><th class="xtra">Team</th><th class="xtra">Age</th>', rows.filter((r) => r.c))}
    ${block('Draft picks', '<th>Pick</th><th class="xtra from" colspan="3">From</th>', rows.filter((r) => r.k))}`;
}

function depthHtml(contracts, allPicks) {
  const s = S.settings;
  const rows = depthRows(contracts.filter((c) => activeIn(c, s.season)), allPicks.filter((k) => k.draft_year === s.season));
  const seasons = range(s.season, s.season + s.max_years - 1);
  const card = (r) => `
    <div class="tcard">
      <div class="ttop dtile ${tileClass(r)}">
        ${r.c || r.k ? `<span class="thead">${headshot(r.c?.player) ? `<img src="${headshot(r.c.player)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>` : ''}
        <div class="tinfo">${tileInner(r)}</div>
        ${r.starter ? `<span class="tslot">${esc(slotText(r.slot))}</span>` : ''}
      </div>
      <div class="tyears">${seasons.map((y) => { const c = yearCell(r, y); return `<span class="${c.cls}">${c.text}</span>`; }).join('')}</div>
    </div>`;
  const head = (title, cls = '') => `<div class="tcolhead ${cls}"><b>${title}</b><div class="tyears hdr">${seasons.map((y) => `<span>'${String(y).slice(2)}</span>`).join('')}</div></div>`;
  const column = (title, cls, list) => `
    <div class="tcol ${cls}">
      ${head(title)}${cls === 'taxi' ? head('', 'thead2') : ''}
      ${list.map(card).join('')}
    </div>`;
  return `
    <div class="tcols">
      ${column('STARTERS', 'starters', rows.filter((r) => r.starter))}
      ${column('BENCH', 'bench', rows.filter((r) => r.slot === 'BN'))}
      ${column('TAXI', 'taxi', rows.filter((r) => r.slot === 'TAXI'))}
    </div>`;
}

// top of every League page
const leagueHead = (sub) => `
    <div class="dtoolbar"><h1 class="ltitle">League</h1></div>
    <div class="mtabs ltabs">${[['', 'STANDINGS'], ['rosters', 'LEAGUE ROSTERS'], ['block', 'TRADE BLOCK'], ['salary', 'SALARIES'], ['trophies', 'HALL OF RECORDS']]
    .map(([k, label]) => `<a href="#/league${k && `/${k}`}" class="${k === sub ? 'on' : ''}">${label}</a>`).join('')}</div>`;

async function viewLeague() {
  const left = leftScreen();
  await Promise.all([loadLeague(), loadSettings()]);
  const s = S.settings;
  const [contracts, picks] = await Promise.all([
    q(sb.from('contracts').select('*,player:players(name,position,nfl_team,age,sleeper_id,rookie_year)')),
    q(sb.from('draft_picks').select('*').eq('draft_year', s.season)),
  ]);
  if (left()) return;
  const nStart = (s.lineup || []).length;
  const teams = Object.values(S.teams).sort((a, b) => (b.id === myTeamId()) - (a.id === myTeamId()) || a.sort_order - b.sort_order);
  const col = (t) => {
    const cap = S.caps[t.id];
    const rows = depthRows(contracts.filter((c) => c.team_id === t.id && activeIn(c, s.season)), picks.filter((k) => k.team_id === t.id));
    return `
      <div class="lcol ${t.id === myTeamId() ? 'me' : ''}">
        <a class="lhead" href="${t.id === myTeamId() ? '#/org' : `#/league/${t.id}`}">
          <b>${esc(t.name)}</b>
          <span class="lstats"><span>${filled(cap)}/${cap?.roster_size ?? '—'}</span><span>${money(cap?.cap_hit)}</span><span class="${Number(cap?.max_offer) < 0 ? 'neg' : 'accent'}">${money(cap?.max_offer)}</span></span>
        </a>
        ${rows.map((r, i) => `${i === nStart || (r.slot === 'TAXI' && rows[i - 1].slot !== 'TAXI') ? '<div class="lgap"></div>' : ''}
          <div class="ltile ${tileClass(r)} ${r.starter ? 'st' : ''}">
            <span class="lslot">${esc(slotText(r.slot))}</span>
            ${tileInner(r)}
            ${deal(r) ? `<span class="lfoot">${dealText(deal(r).annual_amount, deal(r).years)}</span>` : ''}
          </div>`).join('')}
      </div>`;
  };
  app.innerHTML = `
    ${leagueHead('rosters')}
    <div class="lboard">${teams.map(col).join('')}</div>`;
}


// ---------- League: Trade Block ----------
let blockFilter = 'ALL';
let blockForm = ''; // '' | 'add' | 'needs'
let blockEdit = false; // the pencil on my card
let offerFor = null; // listing with its offer form open
const OFFERS_ON = false; // Make Offer stays hidden until its tab in My Organization is built
const NEED_OPTIONS = ['QB', 'RB', 'WR', 'TE', 'K', 'PICKS'];
const posFilters = (list, on, action) => `<div class="mfilters">${list.map((p) => `<button class="mfilter ${p === on ? 'on' : ''} ${p !== 'ALL' ? 'pf-' + p : ''}" data-action="${action}" data-pos="${p}">${p}</button>`).join('')}</div>`;
const dealEnd = (c) => c.start_year + c.years - 1;
const needChip = (p) => (p === 'PICKS' ? '<span class="pos">PICKS</span>' : pos(p));

async function viewBlock() {
  const left = leftScreen();
  await Promise.all([loadLeague(), loadSettings()]);
  const [block, needs, contracts, picks, replies] = await Promise.all([
    q(sb.from('trade_block').select('*,contract:contracts(*,player:players(name,position,nfl_team,age,sleeper_id)),pick:draft_picks(*)').order('created_at', { ascending: false })),
    q(sb.from('trade_needs').select('*')),
    q(sb.from('contracts').select('*,player:players(name,position)').eq('team_id', myTeamId())),
    q(sb.from('draft_picks').select('*').eq('team_id', myTeamId())),
    q(sb.from('trade_block_replies').select('*').order('created_at')),
  ]);
  if (left()) return;
  const mine = myTeamId();
  const need = Object.fromEntries(needs.map((n) => [n.team_id, n]));
  const shown = block.filter((b) => (blockFilter === 'ALL' ? true : blockFilter === 'PICKS' ? b.pick : b.contract?.player?.position === blockFilter));
  const teams = Object.values(S.teams)
    .map((t) => ({ t, list: shown.filter((b) => b.team_id === t.id), need: need[t.id] }))
    .filter((x) => x.list.length || (blockFilter === 'ALL' && (x.need?.positions.length || x.need?.note)))
    .sort((a, b) => !!b.list.length - !!a.list.length || new Date(b.list[0]?.created_at || 0) - new Date(a.list[0]?.created_at || 0) || a.t.sort_order - b.t.sort_order);
  const item = (b) => {
    const c = b.contract, k = b.pick;
    const name = esc(c ? c.player.name : pickName(k));
    const own = b.team_id === mine;
    const got = replies.filter((r) => r.block_id === b.id);
    const interested = got.filter((r) => r.kind === 'interest'), offers = got.filter((r) => r.kind === 'offer');
    const myOffer = !own && offers.find((r) => r.team_id === mine);
    const myInterest = !own && interested.some((r) => r.team_id === mine);
    const side = own
      ? (blockEdit ? `<button type="button" class="danger tiny" data-action="block-remove" data-id="${b.id}" data-name="${name}">Remove</button>`
        : `<span class="bcount ${got.length ? 'on' : ''}">${got.length ? [interested.length && `${interested.length} interested`, offers.length && `${offers.length} offer${offers.length > 1 ? 's' : ''}`].filter(Boolean).join('<br>') : 'No replies yet'}</span>`)
      : `<button type="button" class="tiny bint ${myInterest ? 'on' : ''}" aria-pressed="${myInterest}" data-action="block-interest" data-id="${b.id}" data-on="${myInterest ? 1 : ''}">${myInterest ? '✓ Interested' : 'Express Interest'}</button>
         ${OFFERS_ON ? `<button type="button" class="primary tiny" data-action="block-offer" data-id="${b.id}">${offerFor === b.id ? 'Close' : myOffer ? 'Edit Offer' : 'Make Offer'}</button>` : ''}`;
    const offerText = (r) => [r.summary && esc(r.summary), r.note && `“${esc(r.note)}”`].filter(Boolean).join(' · ');
    return `
      <div class="bitem">
        <div class="bmain">
          <span class="thead ${k ? 'bpick' : ''}">${headshot(c?.player) ? `<img src="${headshot(c.player)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
          <div class="binfo"><b>${name}</b><div class="prow">${c ? playerLine(c.player) : '<span class="pmeta">Draft pick</span>'}</div></div>
          <div class="bdeal"><b>${dealText((c || k).annual_amount, (c || k).years)}</b><small>thru ${c ? dealEnd(c) : k.draft_year + k.years - 1}</small></div>
        </div>
        <div class="bside ${own ? 'own' : ''}">${side}</div>
        ${b.note ? `<p class="bnote">“${esc(b.note)}”</p>` : ''}
        ${own && interested.length ? `<p class="breply"><span class="blabel">INTERESTED</span> ${interested.map((r) => esc(teamName(r.team_id))).join(', ')}</p>` : ''}
        ${own ? offers.map((r) => `<div class="breply boffer"><div><span class="blabel">OFFER</span> <b>${esc(teamName(r.team_id))}</b><br>${offerText(r)}</div><button type="button" class="ghost tiny" data-action="block-reply-remove" data-id="${b.id}" data-team="${r.team_id}">Dismiss</button></div>`).join('') : ''}
        ${myOffer && offerFor !== b.id ? `<p class="breply"><span class="blabel">YOUR OFFER</span> ${offerText(myOffer)}</p>` : ''}
        ${offerFor === b.id && !own ? blockOfferHtml(b, name, myOffer, contracts, picks) : ''}
      </div>`;
  };
  app.innerHTML = `
    ${leagueHead('block')}
    <div class="btnrow bactions">
      <button type="button" class="${blockForm === 'add' ? 'ghost' : 'primary'}" data-action="block-form" data-form="add">${blockForm === 'add' ? 'Close' : '+ Add to Block'}</button>
      <button type="button" class="ghost" data-action="block-form" data-form="needs">${blockForm === 'needs' ? 'Close' : 'What I need'}</button>
    </div>
    ${blockForm === 'add' ? blockAddHtml(block, contracts, picks) : blockForm === 'needs' ? blockNeedsHtml(need[mine]) : ''}
    ${posFilters(['ALL', ...NEED_OPTIONS], blockFilter, 'block-filter')}
    <div class="bteams">${teams.map(({ t, list, need: n }) => `
      <div class="card bteam ${t.id === mine ? 'me' : ''}">
        <div class="top"><h3><a href="${t.id === mine ? '#/org' : `#/league/${t.id}`}">${esc(t.name)}</a></h3>${list.length ? (t.id === mine ? `<button type="button" class="bpencil ${blockEdit ? 'on' : ''}" data-action="block-edit" aria-label="${blockEdit ? 'Done editing' : 'Edit my trade block'}">${blockEdit ? 'Done' : ICONS.pencil}</button>` : `<span class="count">${list.length}</span>`) : ''}</div>
        ${n && (n.positions.length || n.note) ? `<p class="bneeds"><span>LOOKING FOR</span>${n.positions.map(needChip).join('')}${n.note ? ` <em>${esc(n.note)}</em>` : ''}</p>` : ''}
        ${list.map(item).join('')}
      </div>`).join('')}</div>
    ${teams.length ? '' : `<p class="empty">${blockFilter === 'ALL' ? 'Nothing on the trade block yet.' : `No ${blockFilter === 'PICKS' ? 'draft picks' : `${blockFilter}s`} on the block right now.`}</p>`}`;

  const add = document.getElementById('blockAdd');
  if (add) {
    const btn = add.querySelector('button.primary');
    const ids = (name) => [...add.querySelectorAll(`[name=${name}]:checked`)].map((x) => Number(x.value));
    add.onchange = () => {
      const n = ids('c').length + ids('k').length;
      btn.disabled = !n;
      btn.textContent = n ? `Post ${n} and alert the league` : 'Pick who to post';
    };
    add.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      const { error } = await sb.rpc('trade_block_add', { p_contract_ids: ids('c'), p_pick_ids: ids('k'), p_note: add.note.value.trim() || null });
      if (error) { btn.disabled = false; return toast(errMsg(error), 'bad'); }
      toast('Posted. The other owners were alerted.', 'good');
      blockForm = '';
      blockFilter = 'ALL';
      if (!left()) viewBlock();
    };
  }
  const nf = document.getElementById('blockNeeds');
  if (nf) nf.onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.rpc('trade_needs_save', { p_positions: [...nf.querySelectorAll('[name=p]:checked')].map((x) => x.value), p_note: nf.note.value.trim() || null });
    if (error) return toast(errMsg(error), 'bad');
    toast('Saved.', 'good');
    blockForm = '';
    if (!left()) viewBlock();
  };

  const of = document.getElementById('blockOffer');
  if (of) {
    const btn = of.querySelector('button.primary');
    const ids = (name) => [...of.querySelectorAll(`[name=${name}]:checked`)].map((x) => Number(x.value));
    const ready = () => { btn.disabled = !(ids('c').length + ids('k').length || of.note.value.trim()); };
    of.oninput = ready;
    ready();
    of.onsubmit = async (e) => {
      e.preventDefault();
      btn.disabled = true;
      const { error } = await sb.rpc('trade_block_reply', { p_block_id: Number(of.dataset.id), p_kind: 'offer', p_contract_ids: ids('c'), p_pick_ids: ids('k'), p_note: of.note.value.trim() || null });
      if (error) { btn.disabled = false; return toast(errMsg(error), 'bad'); }
      toast('Offer sent.', 'good');
      offerFor = null;
      if (!left()) viewBlock();
    };
  }
}

// checkboxes for my players and picks
function assetGrid(contracts, picks, checked = () => false) {
  const opt = (name, id, label, sub) => `<label class="check"><input type="checkbox" name="${name}" value="${id}" ${checked(name, id) ? 'checked' : ''}><span>${label}</span><small>${sub}</small></label>`;
  const cs = contracts.filter((c) => dealEnd(c) >= S.settings.season).sort((a, b) => posRank(a.player.position) - posRank(b.player.position) || b.annual_amount - a.annual_amount);
  const ks = [...picks].sort((a, b) => a.draft_year - b.draft_year || a.round - b.round);
  return `<div class="bpickgrid">
        ${cs.map((c) => opt('c', c.id, `${pos(c.player.position)} ${esc(c.player.name)}`, dealText(c.annual_amount, c.years))).join('')}
        ${ks.map((k) => opt('k', k.id, esc(pickName(k)), dealText(k.annual_amount, k.years))).join('')}
      </div>`;
}

// name is already escaped
const blockOfferHtml = (b, name, offer, contracts, picks) => `
    <form class="bofferform" id="blockOffer" data-id="${b.id}">
      <h3>Your offer for ${name}</h3>
      ${assetGrid(contracts, picks, (n, id) => !!offer && (n === 'c' ? offer.contract_ids : offer.pick_ids).includes(id))}
      <label>Note (optional)<input name="note" maxlength="140" value="${esc(offer?.note || '')}" placeholder="Plus $5 cash for 2027" autocomplete="off"></label>
      <div class="btnrow"><button class="primary">${offer ? 'Update offer' : 'Send offer'}</button>${offer ? `<button type="button" class="danger" data-action="block-reply-remove" data-id="${b.id}" data-team="${offer.team_id}">Withdraw</button>` : ''}</div>
    </form>`;

function blockAddHtml(block, contracts, picks) {
  const on = new Set(block.map((b) => (b.contract_id ? `c${b.contract_id}` : `k${b.pick_id}`)));
  return `
    <form class="card" id="blockAdd">
      <h3>Add to the block</h3>
      ${assetGrid(contracts.filter((c) => !on.has(`c${c.id}`)), picks.filter((k) => !on.has(`k${k.id}`)))}
      <label>Note (optional)<input name="note" maxlength="140" placeholder="Looking for a young RB" autocomplete="off"></label>
      <button class="primary wide" disabled>Pick who to post</button>
    </form>`;
}

const blockNeedsHtml = (n) => `
    <form class="card" id="blockNeeds">
      <h3>What I need</h3>
      <div class="bneedopts">${NEED_OPTIONS.map((p) => `<label class="check"><input type="checkbox" name="p" value="${p}" ${n?.positions.includes(p) ? 'checked' : ''}>${needChip(p)}</label>`).join('')}</div>
      <label>Note (optional)<input name="note" maxlength="140" value="${esc(n?.note || '')}" placeholder="Win-now pieces only" autocomplete="off"></label>
      <button class="primary wide">Save</button>
    </form>`;

// ---------- League: Salary Tables ----------
let teamSort = ['order', 1]; // column, direction
let salOrder = 'salary';
let salPos = 'ALL';
let salTeam = '';
const SAL_ORDERS = { salary: 'Highest salary', years: 'Most years left', name: 'Name' };

async function viewSalaries(sub) {
  const left = leftScreen();
  await Promise.all([loadLeague(), loadSettings()]);
  const players = sub === 'players';
  const data = players
    ? await q(sb.from('contracts').select('*,player:players(name,position,nfl_team,age,sleeper_id,rookie_year)'))
    : await q(sb.from('team_cap_years').select('*').order('season'));
  if (left()) return;
  app.innerHTML = `
    ${leagueHead('salary')}
    <div class="seg full"><a href="#/league/salary" class="${players ? '' : 'on'}">Teams</a><a href="#/league/salary/players" class="${players ? 'on' : ''}">Players</a></div>
    ${players ? salPlayersHtml(data) : salTeamsHtml(data)}`;
  if (!players) return;
  document.getElementById('salTeam').onchange = (e) => { salTeam = e.target.value; viewSalaries(sub); };
  document.getElementById('salOrder').onchange = (e) => { salOrder = e.target.value; viewSalaries(sub); };
}

function salTeamsHtml(capYears) {
  const { season } = S.settings;
  const seasons = [...new Set(capYears.map((y) => y.season))].sort();
  const rows = Object.values(S.teams).map((t) => {
    const c = S.caps[t.id] || {};
    return { id: t.id, name: t.name, order: t.sort_order, roster: filled(S.caps[t.id]), size: c.roster_size, min: c.min_deals ?? 0, max: Number(c.max_offer ?? 0),
      ...Object.fromEntries(seasons.map((y) => [`y${y}`, Number(capYears.find((x) => x.team_id === t.id && x.season === y)?.total ?? 0)])) };
  });
  const [key, dir] = teamSort;
  rows.sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name) : a[key] - b[key]) * dir || a.order - b.order);
  const head = (k, label, cls = '') => `<th class="${cls}" ${k === key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-action="sal-sort" data-key="${k}">${label}</button></th>`;
  return `
    <div class="scrollx"><table class="capboard">
      <thead><tr>${head('name', 'Team')}${head('roster', 'Roster')}${head('min', 'Min<br>players')}${head('max', 'Max<br>offer')}${seasons.map((y) => head(`y${y}`, yearHead(y), 'yr')).join('')}</tr></thead>
      <tbody>${rows.map((r) => `
        <tr class="${r.id === myTeamId() ? 'me' : ''}">
          <td><a href="${r.id === myTeamId() ? '#/org/salary' : `#/league/${r.id}/salary`}">${esc(r.name)}</a></td>
          <td>${r.roster}<small>/${r.size ?? '—'}</small></td><td>${r.min}</td><td class="${r.max < 0 ? 'neg' : 'cmax'}">${money(r.max)}</td>
          ${seasons.map((y) => `<td class="yr"><span class="heat" style="${heat(r[`y${y}`] - (y === season ? r.min : 0), capFor(y))}">${money(r[`y${y}`])}</span></td>`).join('')}
        </tr>`).join('')}</tbody>
    </table></div>`;
}

function salPlayersHtml(contracts) {
  const { season } = S.settings;
  const seasons = range(season, season + 4);
  const bySalary = (a, b) => b.annual_amount - a.annual_amount || dealEnd(b) - dealEnd(a) || a.player.name.localeCompare(b.player.name);
  const order = { salary: bySalary, years: (a, b) => dealEnd(b) - dealEnd(a) || bySalary(a, b), name: (a, b) => a.player.name.localeCompare(b.player.name) }[salOrder];
  const rows = contracts.filter((c) => dealEnd(c) >= season && (salPos === 'ALL' || c.player.position === salPos) && (!salTeam || String(c.team_id) === salTeam)).sort(order);
  const head = `<div class="salhead"><div class="tinfo"><span>Player</span><span>Team</span></div><div class="tyears hdr">${seasons.map((y) => `<span>${y}</span>`).join('')}</div></div>`;
  return `
    ${posFilters(['ALL', ...POS_ORDER], salPos, 'sal-pos')}
    <div class="row2 salpick">
      <select id="salTeam" aria-label="Team"><option value="">All teams</option>${Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order).map((t) => `<option value="${t.id}" ${String(t.id) === salTeam ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      <select id="salOrder" aria-label="Sort by">${Object.entries(SAL_ORDERS).map(([k, label]) => `<option value="${k}" ${k === salOrder ? 'selected' : ''}>${label}</option>`).join('')}</select>
    </div>
    ${rows.length ? `<div class="salgrid">${head}${rows.map((c) => `
      <div class="tcard ${c.team_id === myTeamId() ? 'me' : ''}">
        <div class="ttop dtile dpos-${esc(c.player.position)}">
          <span class="thead">${headshot(c.player) ? `<img src="${headshot(c.player)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
          <div class="tinfo"><span class="dname">${esc(c.player.name)}</span><span class="dtag">${esc(teamName(c.team_id))}${isTaxi(c.player) ? '<i class="dtaxi">TAXI</i>' : ''}</span></div>
        </div>
        <div class="tyears">${seasons.map((y) => { const cell = yearCell({ c }, y); return `<span class="${cell.cls}">${cell.text}</span>`; }).join('')}</div>
      </div>`).join('')}</div>` : '<p class="empty">No players match.</p>'}`;
}

// ---------- League: awards ----------
// kind: who wins it. A player award also shows the winner's team.
const AWARDS = [
  ['cup', 'Swetts Cup Winner', 'League champion', 'team'],
  ['coach', 'Coach of the Year', '', 'team'],
  ['consolation', 'Consolation Bracket Winner', '', 'team'],
  ['improved', 'Most Improved Team', '', 'team'],
  ['mvp', 'Most Valuable Player', '', 'player'],
  ['rookie', 'Rookie of the Year', '', 'player'],
  ['post_mvp', 'Most Valuable Player', 'Postseason', 'player'],
  ['qb', 'Shame Moriarty Award', 'Best QB', 'player'],
  ['rb', 'Stevan Ridley Award', 'Best RB', 'player'],
  ['wr', "Helman's Mayo Award", 'Best WR', 'player'],
  ['te', "Supercut's Award", 'Best TE', 'player'],
  ['k', 'Golden Boot Award', 'Best K', 'player'],
  ['bench', 'Jamal Crawford Award', 'Best bench/flex option', 'player'],
  ['deal', "Mario's Best Deal in Town Award", 'Best value deal', 'player'],
].map(([key, name, sub, kind]) => ({ key, name, sub, kind }));
// shelves of the trophy case, top to bottom
const SHELVES = [['cup'], ['coach', 'consolation', 'improved'], ['mvp', 'rookie', 'post_mvp', 'bench', 'deal'], ['qb', 'rb', 'wr', 'te', 'k']];
let trophySeason = null;
let histSort = ['pct', -1]; // column, direction
const nameKey = (n) => String(n || '').toLowerCase().replace(/[^a-z]/g, '');

// what Standings and the Hall of Records share: the seasons on file, and who won each one
async function loadSeasons() {
  await Promise.all([loadLeague(), loadSettings()]);
  const [teams, awards, players] = await Promise.all([
    q(sb.from('season_teams').select('*')), q(sb.from('season_awards').select('*')), q(sb.from('players').select('name,position,sleeper_id')),
  ]);
  const byRoster = Object.fromEntries(Object.values(S.teams).map((t) => [t.sleeper_roster_id, t.id]));
  // what a team was called that season
  const nameIn = (y, id) => teams.find((t) => t.season === y && t.team_id === id)?.team_name || teamName(id);
  return {
    teams, awards, players, byRoster, nameIn,
    seasons: [...new Set(teams.map((t) => t.season))].sort((a, b) => b - a),
    // all: each season's standings from Sleeper, once they load
    champion(y, all) {
      const a = awards.find((x) => x.season === y && x.award === 'cup');
      const id = a?.winner_team_id || byRoster[all[y]?.champion];
      return { id, name: id ? nameIn(y, id) : a?.winner_player };
    },
  };
}
async function loadStandings(seasons) {
  let err = null;
  const loaded = await Promise.all(seasons.map((y) => fetchSeason(S.settings.sleeper_league_id, y).then((data) => [y, seasonStandings(data)]).catch((e) => { err = errMsg(e); return null; })));
  return [Object.fromEntries(loaded.filter(Boolean)), err];
}
const winPct = (x) => { const games = x.w + x.l + x.t; return games ? (x.w + x.t / 2) / games : 0; };
const pctText = (x) => (x.w + x.l + x.t ? winPct(x).toFixed(3).replace(/^0/, '') : '—');
// rulebook 4e: the pool is everyone's spending; champion, runner-up and the winner of the 3rd place game are paid
const PAYOUT = { 1: 0.7, 2: 0.2, 3: 0.1 };
const recordText = (x) => `${x.w}-${x.l}${x.t ? `-${x.t}` : ''}`;

// ---------- League: Standings ----------
async function viewStandings() {
  const left = leftScreen();
  const { teams, byRoster, nameIn, seasons, champion } = await loadSeasons();
  if (left()) return;
  const season = seasons[0];
  if (!season) { app.innerHTML = `${leagueHead('')}<p class="empty">No seasons yet.</p>`; return; }
  const draw = (all, err) => {
    const st = all[season];
    const champ = champion(season, all);
    const standRow = (x, i) => {
      const id = byRoster[x.roster_id];
      const t = teams.find((y) => y.season === season && y.team_id === id);
      return `<tr class="${id === myTeamId() ? 'me' : ''}"><td><div class="steam"><span class="place p${i + 1}">${i + 1}</span><span><b>${esc(nameIn(season, id))}</b>${t?.mvp ? `<small>MVP ${esc(t.mvp)}</small>` : ''}</span></div></td>
        <td>${pctText(x)}</td><td>${recordText(x)}</td><td>${num(x.pf, 0)}</td><td>${num(x.pa, 0)}</td><td class="cmax">${money(t?.spent)}</td></tr>`;
    };
    const GROUPS = [['playoff', 'Playoffs'], ['consolation', 'Consolation bracket'], ['out', 'Missed both']];
    app.innerHTML = `
      ${leagueHead('')}${GOLD_DEFS}
      <div class="cup ${champ.name ? 'won' : ''}">
        <div class="cupart">${swettsCup(champ.name, champ.name && season)}</div>
        <div class="cuptext"><span>${season} SWETTS CUP</span><b>${esc(champ.name || 'To be decided')}</b>
          ${champ.name ? '<i>LEAGUE CHAMPION</i>' : st ? `<i>STILL ALIVE</i><div class="alive">${st.alive.map((r) => `<em>${esc(nameIn(season, byRoster[r]))}</em>`).join('')}</div>` : ''}</div>
      </div>
      <h2 class="awhead">${season} ${st?.done ? 'Final standings' : 'Standings'}</h2>
      ${st ? `<table class="capboard standings">
        <thead><tr><th>Team</th><th>Win %</th><th>W-L</th><th>PF</th><th>PA</th><th>Spent</th></tr></thead>
        ${GROUPS.map(([g, label]) => { const list = st.rows.map((x, i) => [x, i]).filter(([x]) => x.group === g); return list.length ? `<tbody class="g-${g}"><tr class="grp"><th colspan="6">${label}</th></tr>${list.map(([x, i]) => standRow(x, i)).join('')}</tbody>` : ''; }).join('')}
      </table>` : `<p class="muted">${err ? `Couldn't load the standings. ${esc(err)}` : 'Loading from Sleeper…'}</p>`}`;
  };
  draw({});
  const [all, err] = await loadStandings([season]);
  if (!left()) draw(all, err);
}

// ---------- League: Hall of Records ----------
async function viewTrophies() {
  const left = leftScreen();
  const { teams, awards, players, byRoster, nameIn, seasons, champion } = await loadSeasons();
  if (left()) return;
  if (!seasons.length) { app.innerHTML = `${leagueHead('trophies')}<p class="empty">No seasons yet.</p>`; return; }
  if (!seasons.includes(trophySeason)) trophySeason = seasons[0];
  const photo = (n) => headshot(players.find((p) => nameKey(p.name) === nameKey(n)));
  let all = {}, err = null, turning = false;

  // one season's trophy case
  const caseHtml = (season) => {
    const award = (key) => {
      const w = AWARDS.find((x) => x.key === key);
      let a = awards.find((x) => x.season === season && x.award === key);
      // the two bracket winners come from Sleeper unless the commissioner typed something else
      if (!a?.winner_team_id && !a?.winner_player) {
        const r = key === 'cup' ? all[season]?.champion : key === 'consolation' ? all[season]?.consolation : null;
        if (r) a = { ...a, winner_team_id: byRoster[r] };
      }
      const nameThen = (id) => nameIn(season, id);
      const none = a?.winner_player === 'N/A';
      const who = none ? 'Not awarded' : a?.winner_player || (a?.winner_team_id && nameThen(a.winner_team_id));
      const pic = !none && a?.winner_player && photo(a.winner_player);
      const second = [a?.runner_player, a?.runner_team_id && nameThen(a.runner_team_id)].filter((x) => x && x !== 'N/A').join(', ');
      return `
        <div class="award ${key === 'cup' ? 'acup' : ''} ${who && !none ? 'won' : ''}">
          <div class="niche ${pic ? 'pic' : ''}">${key === 'cup' ? swettsCup(none ? '' : who, who && season) : TROPHIES[key]}${pic ? `<span class="thead"><img src="${pic}" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>` : ''}</div>
          <span class="awname">${esc(w.name)}</span>${w.sub ? `<small>${esc(w.sub)}</small>` : ''}
          <b>${esc(who || 'To be decided')}</b>
          ${a?.winner_player && !none && a.winner_team_id ? `<small>${esc(nameThen(a.winner_team_id))}</small>` : ''}
          ${second ? `<small class="second">Runner-up: ${esc(second)}</small>` : ''}
        </div>`;
    };
    return `<div class="tcase"><div class="tplate"><span>${season}</span></div>${SHELVES.map((keys) => `<div class="shelf">${keys.map(award).join('')}</div>`).join('')}</div>`;
  };
  // seasons run newest first, so next year is one step back in the list
  const arrows = () => {
    const i = seasons.indexOf(trophySeason);
    const arrow = (y, dir, label) => (y ? `<button type="button" class="tturn ${dir}" data-turn="${y}" aria-label="${label}, ${y}">${dir === 'prev' ? '<i>‹</i>' : ''}<span>${label}</span>${dir === 'next' ? '<i>›</i>' : ''}</button>` : '');
    return arrow(seasons[i + 1], 'prev', 'Last year') + arrow(seasons[i - 1], 'next', 'Next year');
  };
  // spin the case a quarter turn: this year's side swings away as the other year's side comes around
  const turn = async (y) => {
    if (turning) return;
    turning = true;
    const dir = y > trophySeason ? 1 : -1;
    trophySeason = y;
    const stage = document.getElementById('caseStage'), box = stage.firstElementChild;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const half = box.offsetWidth / 2;
      const [from] = box.children;
      box.insertAdjacentHTML('beforeend', caseHtml(y));
      const to = box.lastElementChild;
      from.style.transform = `translateZ(${half}px)`;
      to.style.transform = `rotateY(${dir * 90}deg) translateZ(${half}px)`;
      stage.classList.add('turning');
      const at = (deg, back) => ({ transform: `translateZ(${-half - back}px) rotateY(${deg}deg)` });
      await box.animate([at(0, 0), at(dir * -45, half * 0.9), at(dir * -90, 0)], { duration: 1100, easing: 'cubic-bezier(.45,.05,.25,1)' }).finished.catch(() => {});
    }
    turning = false;
    if (!left()) showCase();
  };
  const showCase = () => {
    const stage = document.getElementById('caseStage');
    stage.classList.remove('turning');
    stage.innerHTML = `<div class="casebox">${caseHtml(trophySeason)}</div>`;
    const bar = document.getElementById('caseArrows');
    bar.innerHTML = arrows();
    bar.querySelectorAll('button').forEach((b) => { b.onclick = () => turn(Number(b.dataset.turn)); });
  };

  // every season added together, one row per organization
  const historyHtml = () => {
    if (seasons.some((y) => !all[y])) return `<p class="muted">${err ? `Couldn't load the league history. ${esc(err)}` : 'Loading from Sleeper…'}</p>`;
    const rows = Object.values(S.teams).map((t) => {
      const r = { id: t.id, name: t.name, order: t.sort_order, w: 0, l: 0, t: 0, pf: 0, pa: 0, spent: 0, won: 0 };
      for (const y of seasons) {
        const x = all[y].rows.find((z) => byRoster[z.roster_id] === t.id);
        if (x) for (const k of ['w', 'l', 't', 'pf', 'pa']) r[k] += x[k];
        r.won += Math.round((PAYOUT[x?.finish] || 0) * teams.filter((z) => z.season === y).reduce((sum, z) => sum + Number(z.spent || 0), 0));
        r.spent += Number(teams.find((z) => z.season === y && z.team_id === t.id)?.spent || 0);
      }
      return { ...r, pct: winPct(r), net: r.won - r.spent };
    });
    // 1st to 10th is the all-time record, and stays with the team however the table is sorted
    rows.sort((a, b) => b.pct - a.pct || b.pf - a.pf || a.order - b.order).forEach((r, i) => { r.place = i + 1; });
    const [key, dir] = histSort;
    rows.sort((a, b) => (key === 'name' ? a.name.localeCompare(b.name) : a[key] - b[key]) * dir || a.place - b.place);
    const head = (k, label) => `<th ${k === key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''}><button type="button" data-hist="${k}">${label}</button></th>`;
    return `<div class="scrollx"><table class="capboard standings history">
      <thead><tr>${head('name', 'Team')}${head('pct', 'Win %')}${head('w', 'W-L')}${head('pf', 'PF')}${head('pa', 'PA')}${head('won', 'Winnings')}${head('spent', 'Spent')}${head('net', 'Difference')}</tr></thead>
      <tbody>${rows.map((r) => `
        <tr class="${r.id === myTeamId() ? 'me' : ''}"><td><div class="steam"><span class="place">${r.place}${ORD[r.place]?.slice(1) || 'th'}</span><a href="${r.id === myTeamId() ? '#/org' : `#/league/${r.id}`}">${esc(r.name)}</a></div></td>
          <td>${pctText(r)}</td><td>${recordText(r)}</td><td>${num(r.pf, 0)}</td><td>${num(r.pa, 0)}</td><td>${money(r.won)}</td><td>${money(r.spent)}</td><td class="${r.net < 0 ? 'neg' : 'cmax'}">${r.net > 0 ? '+' : ''}${money(r.net)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  };
  const showHistory = () => {
    const box = document.getElementById('leagueHistory');
    box.innerHTML = historyHtml();
    box.querySelectorAll('[data-hist]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.hist;
        histSort = [k, histSort[0] === k ? -histSort[1] : k === 'name' ? 1 : -1];
        showHistory();
      };
    });
  };

  const draw = () => {
    app.innerHTML = `
      ${leagueHead('trophies')}${GOLD_DEFS}
      <h2 class="awhead first">Champions</h2>
      <div class="wall">${[...seasons].reverse().map((y) => {
        const c = champion(y, all);
        const r = all[y]?.rows.find((x) => byRoster[x.roster_id] === c.id);
        return `<div class="banner ${c.name ? 'won' : ''}"><span>${y}</span>${ICONS.trophy}<b>${esc(c.name || 'To be decided')}</b>${c.name && r ? `<small>${recordText(r)}</small>` : ''}</div>`;
      }).join('')}</div>
      <div class="dtoolbar casehead"><h2 class="awhead">Trophy case</h2>${S.me.is_commissioner ? '<a class="accent small" href="#/settings/awards">Enter winners →</a>' : ''}</div>
      <div class="casewrap"><div id="caseStage"></div><div id="caseArrows"></div></div>
      <h2 class="awhead">League history</h2>
      <div id="leagueHistory"></div>`;
    showCase();
    showHistory();
  };
  draw();
  const loading = loadStandings(seasons);
  [all, err] = await loading;
  while (turning) await new Promise((r) => setTimeout(r, 100));
  if (!left()) draw();
}

const LEAGUE_VIEWS = { rosters: viewLeague, block: viewBlock, salary: viewSalaries, standings: viewStandings, trophies: viewTrophies };

// Commish -> Awards: Cole and Aidan enter the winners. Only what changed is saved, so two people can fill it in.
async function cAwards(body) {
  const [teams, awards, players] = await Promise.all([
    q(sb.from('season_teams').select('*')), q(sb.from('season_awards').select('*')), q(sb.from('players').select('name').order('name')),
  ]);
  if (!document.body.contains(body)) return;
  const seasons = [...new Set(teams.map((t) => t.season))].sort((a, b) => b - a);
  const season = seasons.includes(trophySeason) ? trophySeason : seasons[0];
  if (!season) { body.innerHTML = '<p class="empty">No seasons yet.</p>'; return; }
  const have = Object.fromEntries(awards.filter((a) => a.season === season).map((a) => [a.award, a]));
  const roster = teams.filter((t) => t.season === season).sort((a, b) => (S.teams[a.team_id]?.sort_order ?? 0) - (S.teams[b.team_id]?.sort_order ?? 0));
  const teamSel = (name, val, label, na) => `<select name="${name}" aria-label="${label}"><option value="">Team…</option>${na == null ? '' : `<option value="na" ${na ? 'selected' : ''}>Not awarded</option>`}${roster.map((t) => `<option value="${t.team_id}" ${t.team_id === val ? 'selected' : ''}>${esc(t.team_name)}</option>`).join('')}</select>`;
  const text = (name, val, label) => `<input name="${name}" list="awardPlayers" maxlength="80" value="${esc(val || '')}" placeholder="${label}" aria-label="${label}" autocomplete="off">`;
  const side = (w, who, label) => {
    const a = have[w.key] || {};
    return `<div class="awside"><span class="muted small">${label}</span>${w.kind === 'player' ? text(`${w.key}.${who}_player`, a[`${who}_player`], who === 'winner' ? 'Player or N/A' : 'Player') : ''}${teamSel(`${w.key}.${who}_team_id`, a[`${who}_team_id`], `${label} team`, w.kind === 'team' ? a[`${who}_player`] === 'N/A' : null)}</div>`;
  };
  body.innerHTML = `
    ${seasons.length > 1 ? `<div class="subtabs">${seasons.map((y) => `<button type="button" class="mfilter ${y === season ? 'on' : ''}" data-action="award-season" data-season="${y}">${y}</button>`).join('')}</div>` : ''}
    <form id="awardForm">
      <datalist id="awardPlayers">${players.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist>
      ${AWARDS.map((w) => `
      <div class="card awedit"><h3>${esc(w.name)} ${w.sub ? `<span class="count">${esc(w.sub)}</span>` : ''}</h3>
        <div class="row2">${side(w, 'winner', 'Winner')}${side(w, 'runner', 'Runner-up')}</div></div>`).join('')}
      <div class="card"><h3>Team MVPs</h3><div class="row2">${roster.map((t) => `<label>${esc(t.team_name)}<input name="mvp.${t.team_id}" list="awardPlayers" maxlength="80" value="${esc(t.mvp || '')}" autocomplete="off"></label>`).join('')}</div></div>
      <button class="primary wide">Save awards</button>
    </form>`;
  const f = document.getElementById('awardForm');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button.primary');
    const FIELDS = ['winner_player', 'winner_team_id', 'runner_player', 'runner_team_id'];
    const rows = AWARDS.map((w) => {
      const a = have[w.key] || {};
      const row = { season, award: w.key };
      for (const k of FIELDS) {
        const el = f.elements[`${w.key}.${k}`];
        const v = el ? el.value.trim() : '';
        // team awards have no player box; "Not awarded" is kept as N/A in the player column
        if (!el) row[k] = f.elements[`${w.key}.${k.replace('_player', '_team_id')}`].value === 'na' ? 'N/A' : null;
        else row[k] = v === '' || v === 'na' ? null : k.endsWith('_id') ? Number(v) : v;
      }
      return FIELDS.some((k) => (row[k] ?? null) !== (a[k] ?? null)) ? { ...row, updated_at: new Date().toISOString() } : null;
    }).filter(Boolean);
    const mvps = roster.map((t) => ({ t, v: f.elements[`mvp.${t.team_id}`].value.trim() || null })).filter((x) => x.v !== (x.t.mvp || null));
    if (!rows.length && !mvps.length) return toast('Nothing has changed.');
    btn.disabled = true;
    try {
      if (rows.length) await q(sb.from('season_awards').upsert(rows));
      for (const { t, v } of mvps) await q(sb.from('season_teams').update({ mvp: v }).eq('season', season).eq('team_id', t.team_id));
      toast('Awards saved.', 'good');
      if (document.body.contains(body)) await cAwards(body);
    } catch (err) { btn.disabled = false; toast(errMsg(err), 'bad'); }
  };
}

// ======================================================================
// MY BIDS
// ======================================================================
async function viewMy() {
  const left = leftScreen();
  S.live = viewMy;
  await loadLeague();
  const [mine, counts] = await Promise.all([q(sb.from('bids').select('auction_id').eq('team_id', myTeamId())), auctionCounts()]);
  const ids = [...new Set(mine.map((b) => b.auction_id))];
  const auctions = ids.length ? await q(sb.from('auctions').select(AUCTION_SELECT).in('id', ids)) : [];
  if (left()) return;
  const ours = (a) => a.high?.team_id === myTeamId();
  const byEnd = (x, y) => new Date(x.ends_at) - new Date(y.ends_at);
  const leading = auctions.filter((a) => a.status === 'open' && ours(a)).sort(byEnd);
  const outbid = auctions.filter((a) => a.status === 'open' && !ours(a)).sort(byEnd);
  const pending = auctions.filter((a) => a.status === 'pending_review' && ours(a));
  const won = auctions.filter((a) => a.status === 'awarded' && ours(a));
  const lost = auctions.filter((a) => a.status !== 'open' && !ours(a));
  const committed = [...leading, ...pending]
    .filter((a) => !isMinDeal(a.high.years, a.high.annual_amount))
    .reduce((t, a) => t + Number(a.high.annual_amount), 0);
  const cap = Number(S.myCap?.max_offer ?? 0);
  const myIds = new Set(ids);

  const section = (title, list) => list.length ? `
    <h2>${title} <span class="count">${list.length}</span></h2>
    <div class="grid">${list.map((a) => listCard(a, myIds)).join('')}</div>` : '';

  app.innerHTML = `
    ${centerHead('my', counts)}
    <div class="card stats">
      <div><div class="muted tiny">MAX OFFER</div><div class="big accent">${money(cap)}</div></div>
      <div><div class="muted tiny">IN WINNING BIDS</div><div class="big">${money(committed)}</div></div>
      <div><div class="muted tiny">LEFT TO BID</div><div class="big">${money(cap - committed)}</div></div>
    </div>
    ${!ids.length ? '<p class="empty">You haven\'t bid on anyone yet.</p>' : ''}
    ${section('Outbid: raise your offer', outbid)}
    ${section('Winning', leading)}
    ${section('Won: waiting for approval', pending)}
    ${section('Signed', won)}
    ${section('Lost / closed', lost)}
  `;
}

function listCard(a, myIds) {
  const h = a.high;
  const leading = h && h.team_id === myTeamId();
  const badge = a.status !== 'open' ? `<span class="status ${a.status}">${STATUS[a.status]}</span>`
    : leading ? '<span class="badge lead">Winning</span>' : myIds.has(a.id) ? '<span class="badge out">Outbid</span>' : '';
  return `
    <a class="card auction ${leading && a.status === 'open' ? 'mine' : ''}" href="#/a/${a.id}" data-action="open-auction" data-id="${a.id}">
      <div class="top">
        <div><div class="pname">${esc(a.player?.name)}</div><div class="prow">${playerLine(a.player)}</div></div>
        ${a.status === 'open' ? clock(a.ends_at) : ''}
      </div>
      <div class="bidline">
        ${h ? `<div><b>${contractText(h)}</b> <span class="muted small">value ${num(h.contract_value)}</span>
               <div class="muted small">${esc(teamName(h.team_id))}</div></div>`
            : '<div class="muted">No bids yet</div>'}
        ${badge}
      </div>
    </a>`;
}

// ======================================================================
// PHONE NOTIFICATIONS (Web Push from the home-screen app)
// ======================================================================
const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function currentPushSub() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}
async function savePushSub(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
async function enablePush() {
  const { data: cfg } = await sb.from('push_config').select('vapid_public').maybeSingle();
  if (!cfg?.vapid_public) throw new Error('Notifications are still being set up. Try again in a minute.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed.');
  const reg = await navigator.serviceWorker.ready;
  const key = b64uBytes(cfg.vapid_public);
  let sub = await reg.pushManager.getSubscription();
  const sameKey = (k) => k && new Uint8Array(k).every((b, i) => b === key[i]);
  if (sub && !sameKey(sub.options?.applicationServerKey)) { await sub.unsubscribe(); sub = null; }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await savePushSub(sub);
  S.me.notify_push = true;
}
async function disablePush() {
  const sub = await currentPushSub();
  if (!sub) return;
  await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}
// on every launch: keep this phone linked to whoever is signed in
async function resyncPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const sub = await currentPushSub();
    if (sub) await savePushSub(sub);
  } catch (_) { /* not important enough to bother anyone */ }
}

function pushCardHtml(state, isIOS, standalone) {
  const body = {
    install: '<p class="muted small">Add this app to your home screen first (steps below), then open it from there to turn on notifications.</p>',
    unsupported: '<p class="muted small">This browser can\'t get notifications. Open the app from your home screen instead.</p>',
    denied: `<p class="muted small">Notifications are blocked for this app. ${isIOS ? 'Turn them on in your iPhone\'s <b>Settings → Notifications</b>, under this app.' : 'Allow them in your browser\'s site settings for this page.'}</p>`,
    off: '<button class="primary big" type="button" data-action="push-on">Turn on notifications</button>',
    on: '<p class="small"><span class="pushdot"></span>On for this phone</p><div class="btnrow"><button class="ghost" type="button" data-action="push-test">Send a test</button><button class="ghost" type="button" data-action="push-off">Turn off</button></div>',
  }[state];
  return `<div class="card" id="pushCard"><h3>Notifications</h3>${body}</div>`;
}
async function pushState(isIOS, standalone) {
  if (!pushSupported()) return isIOS && !standalone ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentPushSub()) && Notification.permission === 'granted' ? 'on' : 'off';
}

// ======================================================================
// ALERTS
// ======================================================================
async function viewAlerts() {
  const left = leftScreen();
  const notes = await q(sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(40));
  if (left()) return;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const pstate = await pushState(isIOS, standalone);
  if (left()) return;
  app.innerHTML = `
    ${pushCardHtml(pstate, isIOS, standalone)}
    <div class="card">
      <div class="top"><h3>Alerts</h3>${notes.some((n) => !n.read_at) ? '<button class="ghost tiny" data-action="mark-read">Mark all read</button>' : ''}</div>
      ${notes.length ? `<div class="notes">${notes.map((n) => `
        <a class="note ${n.read_at ? '' : 'unread'}" href="${n.auction_id ? `#/a/${n.auction_id}` : n.link?.startsWith('#/') ? esc(n.link) : '#/alerts'}">
          <b>${esc(n.title)}</b><span class="muted small">${esc(n.body || '')}</span><span class="muted tiny">${when(n.created_at)}</span></a>`).join('')}</div>`
        : '<p class="muted">No alerts yet.</p>'}
    </div>
    ${standalone ? '' : `
    <div class="card">
      <h3>Put this on your home screen</h3>
      ${isIOS
        ? '<p>In Safari, tap the <b>Share</b> button, then <b>Add to Home Screen</b>. Open the app from your home screen to get phone alerts.</p>'
        : '<p>In Chrome, open the <b>⋮</b> menu and tap <b>Add to Home screen</b> (or <b>Install app</b>).</p>'}
    </div>`}
  `;
}

// ======================================================================
// SETTINGS: my account for everyone, plus the commissioner's tools for Cole
// ======================================================================
async function viewSettings(tab) {
  if (S.me.is_commissioner) return viewCommish(tab || 'review');
  app.innerHTML = '<div class="dtoolbar"><h1 class="ltitle">Settings</h1></div><div id="cbody"></div>';
  cAccount(document.getElementById('cbody'));
}

async function cAccount(body) {
  const me = S.me;
  body.innerHTML = `
    <form class="card" id="profileForm">
      <h3>My account</h3>
      <p class="muted small">${esc(S.myTeam?.name || '')} · ${esc(me.email)}</p>
      <label>Full name<input name="full_name" value="${esc(me.full_name)}" maxlength="60" required></label>
      <label>Phone number<input name="phone" type="tel" value="${esc(me.phone)}"></label>
      <button class="primary">Save</button>
    </form>
    <button class="ghost wide" data-action="sign-out">Sign out</button>
  `;
  document.getElementById('profileForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const patch = { full_name: f.full_name.value.trim(), phone: f.phone.value.trim() || null, };
    const { error } = await sb.from('profiles').update(patch).eq('id', S.me.id);
    if (error) return toast(errMsg(error), 'bad');
    Object.assign(S.me, patch);
    toast('Saved.', 'good');
  };
}

// ======================================================================
// COMMISSIONER (Huxton Giants only; everyone else gets "Nice Try...")
// ======================================================================
const NFL_TEAMS = ['ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE', 'DAL', 'DEN', 'DET', 'GNB', 'HOU', 'IND', 'JAX', 'KAN', 'LAC', 'LAR', 'LVR', 'MIA', 'MIN', 'NOR', 'NWE', 'NYG', 'NYJ', 'PHI', 'PIT', 'SEA', 'SFO', 'TAM', 'TEN', 'WAS'];
const teamSelect = (val, attrs = '') => `<select class="nflsel" ${attrs}>
  <option value="" ${!val ? 'selected' : ''}>FA</option>
  ${NFL_TEAMS.map((t) => `<option ${t === val ? 'selected' : ''}>${t}</option>`).join('')}
  ${val && !NFL_TEAMS.includes(val) ? `<option selected>${esc(val)}</option>` : ''}
</select>`;
const likeSafe = (s) => s.replace(/[%_,()]/g, ' ').trim();

async function viewCommish(tab) {
  const left = leftScreen();
  const tabs = [['review', 'Review'], ['nominate', 'Nominate'], ['players', 'Players'], ['trades', 'Moves'], ['sleeper', 'Sleeper'], ['awards', 'Awards'], ['owners', 'Teams & Owners'], ['rules', 'Rules'], ['export', 'Export'], ['account', 'My Account']];
  app.innerHTML = `
    <div class="dtoolbar"><h1 class="ltitle">Commish Settings</h1></div>
    <div class="subtabs">${tabs.map(([k, l]) => `<a href="#/settings/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="cbody"><p class="empty">Loading…</p></div>`;
  const body = document.getElementById('cbody');
  const views = { review: cReview, nominate: cNominate, owners: cOwners, players: cPlayers, trades: cTrades, sleeper: cSleeper, awards: cAwards, rules: cRules, export: cExport, account: cAccount };
  await loadLeague();
  if (left()) return;
  await (views[tab] || cReview)(body);
}

async function cReview(body) {
  S.live = () => cReview(body);
  const list = await q(sb.from('auctions').select(AUCTION_SELECT).eq('status', 'pending_review').order('closed_at'));
  if (!document.body.contains(body)) return;
  body.innerHTML = `
    <h2>Closed auctions to review <span class="count">${list.length}</span></h2>
    ${list.length ? list.map((a) => `
      <div class="card">
        <div class="top"><div><b>${esc(a.player?.name)}</b> ${pos(a.player?.position)}</div><a href="#/a/${a.id}" data-action="open-auction" data-id="${a.id}" class="small accent">Bid history →</a></div>
        ${a.high ? `<p><b>${esc(teamName(a.high.team_id))}</b>: ${contractText(a.high)} (value ${num(a.high.contract_value)})</p>` : '<p class="muted">No bids were placed.</p>'}
        <p class="muted small">Closed ${when(a.closed_at)}</p>
        <div class="btnrow">
          ${a.high ? `<button class="primary" data-action="approve" data-id="${a.id}">Approve</button>` : ''}
          <button class="danger" data-action="cancel-auction" data-id="${a.id}">${a.high ? 'Reject' : 'Close (unsigned)'}</button>
        </div>
      </div>`).join('') : '<p class="empty">Nothing waiting for review.</p>'}`;
}

// league players + who they're on + whether they're in an auction
async function leaguePlayers() {
  const s = S.settings;
  const [players, live, contracts] = await Promise.all([
    q(sb.from('players').select('id,name,position,nfl_team,age,fa_year,sleeper_id,action_url').order('name')),
    q(sb.from('auctions').select('player_id,status').in('status', ['queued', 'open', 'pending_review', 'awarded'])),
    q(sb.from('contracts').select('player_id,team_id,start_year,years')),
  ]);
  const owner = {};
  contracts.filter((c) => activeIn(c, s.season)).forEach((c) => { owner[c.player_id] = c.team_id; });
  const auction = {};
  live.forEach((a) => { auction[a.player_id] = a.status; });
  const inApp = new Set(players.map((p) => p.sleeper_id).filter(Boolean));
  players.forEach((p) => { p.owner = owner[p.id] || null; p.auction = auction[p.id] || null; p.available = !p.owner && !p.auction; });
  return { players, inApp };
}

async function searchNfl(text, inApp, limit = 12) {
  if (likeSafe(text).length < 2) return [];
  const rows = await q(sb.from('nfl_players').select('sleeper_id,name,position,nfl_team,age')
    .ilike('name', `%${likeSafe(text)}%`).order('nfl_team', { nullsFirst: false }).order('search_rank').limit(limit + 10));
  return rows.filter((r) => !inApp.has(r.sleeper_id)).slice(0, limit);
}

async function addFromNfl(n) {
  const [row] = await q(sb.from('players').insert({
    name: n.name, position: n.position, nfl_team: n.nfl_team, age: n.age, sleeper_id: n.sleeper_id, fa_year: S.settings.season,
  }).select('id'));
  return row.id;
}

const resultRow = (p, sub, action, data) => `
  <button type="button" class="sresult" data-action="${action}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>
    <span class="thead">${headshot(p) ? `<img src="${headshot(p)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
    <span class="sname"><b>${esc(p.name)}</b><span class="prow">${pos(p.position)}<span class="pmeta">${esc(p.nfl_team || 'FA')}</span></span></span>
    <span class="ssub">${sub}</span>
  </button>`;

async function cNominate(body) {
  const [{ players, inApp }, counts] = await Promise.all([
    leaguePlayers(),
    q(sb.from('auctions').select('status').in('status', ['queued', 'open'])),
  ]);
  const openN = counts.filter((c) => c.status === 'open').length;
  const queuedN = counts.filter((c) => c.status === 'queued').length;
  const pool = players.filter((p) => p.available);
  const teams = Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order);
  let picked = null;
  let nfl = [];
  body.innerHTML = `
    <div class="card stats">
      <div><div class="muted tiny">LIVE</div><div class="big">${openN} / ${S.settings.max_open_auctions}</div></div>
      <div><div class="muted tiny">IN QUEUE</div><div class="big">${queuedN}</div></div>
      <div><div class="muted tiny">FREE AGENTS</div><div class="big">${pool.length}</div></div>
    </div>
    <div class="card">
      <h3>Nominate a player</h3>
      <input id="nomSearch" class="search" type="search" placeholder="Type a player's name…" autocomplete="off">
      <div id="nomResults" class="sresults"></div>
      <div id="nomPicked"></div>
    </div>`;
  const input = body.querySelector('#nomSearch');
  const results = body.querySelector('#nomResults');
  const pickedBox = body.querySelector('#nomPicked');
  let timer;
  const draw = async () => {
    const t = input.value.trim().toLowerCase();
    if (t.length < 2) { results.innerHTML = ''; return; }
    const mine = pool.filter((p) => p.name.toLowerCase().includes(t)).slice(0, 12);
    const taken = players.filter((p) => !p.available && p.name.toLowerCase().includes(t)).slice(0, 5);
    nfl = await searchNfl(t, inApp);
    if (input.value.trim().toLowerCase() !== t) return;
    results.innerHTML =
      mine.map((p) => resultRow(p, 'Free agent', 'nom-pick', { kind: 'pool', id: p.id })).join('') +
      nfl.map((n, i) => resultRow(n, 'Adds to pool', 'nom-pick', { kind: 'nfl', idx: i })).join('') +
      taken.map((p) => resultRow(p, p.owner ? esc(teamName(p.owner)) : STATUS[p.auction], 'noop', {})).join('').replace(/class="sresult"/g, 'class="sresult off" disabled') ||
      '<p class="muted small">No players match.</p>';
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(draw, 200); };
  actions['nom-pick'] = ({ kind, id, idx }) => {
    picked = kind === 'pool' ? { kind, p: pool.find((x) => String(x.id) === id) } : { kind, p: nfl[Number(idx)] };
    if (!picked.p) return;
    results.innerHTML = '';
    input.value = picked.p.name;
    pickedBox.innerHTML = `
      <div class="picked">
        ${resultRow(picked.p, picked.kind === 'nfl' ? 'Adds to pool' : 'Free agent', 'noop', {})}
        <label>Nominated by<select id="nomTeam"><option value="">Pick a team…</option>
          ${teams.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></label>
        <div class="row2">
          <label>Opening bid: years<select id="nomYears">${range(S.settings.min_years, S.settings.max_years).map((y) => `<option value="${y}">${yrs(y)}</option>`).join('')}</select></label>
          <label>Per year (${esc(MONEY)})<input id="nomAnnual" type="number" inputmode="numeric" min="${S.settings.min_annual_amount}" step="${S.settings.whole_amounts ? 1 : 'any'}" value="1"></label>
        </div>
        <p class="muted small" id="nomOpen"></p>
        <button class="primary big" type="button" data-action="nom-go">Nominate ${esc(picked.p.name)}</button>
      </div>`;
    const openLine = () => {
      const t = S.teams[body.querySelector('#nomTeam').value];
      const y = Number(body.querySelector('#nomYears').value);
      const amt = Number(body.querySelector('#nomAnnual').value) || 0;
      const cap = S.caps?.[t?.id];
      body.querySelector('#nomOpen').textContent = t
        ? `${t.name} opens the bidding at ${dealText(amt, y)}${cap && !isMinDeal(y, amt) ? ` · their Max Offer is ${money(cap.max_offer)}` : ''}`
        : '';
    };
    pickedBox.oninput = openLine;
    pickedBox.onchange = openLine;
  };
  actions['nom-go'] = async () => {
    if (!picked?.p) return;
    const teamId = body.querySelector('#nomTeam').value;
    if (!teamId) return toast('Pick which team is nominating.', 'bad');
    const years = Number(body.querySelector('#nomYears').value);
    const annual = Number(body.querySelector('#nomAnnual').value);
    const playerId = picked.kind === 'pool' ? picked.p.id : await addFromNfl(picked.p);
    picked = { kind: 'pool', p: { ...picked.p, id: playerId } };
    const { data, error } = await sb.rpc('nominate', { p_player_id: Number(playerId), p_team_id: Number(teamId), p_years: years, p_annual: annual });
    if (error) return toast(errMsg(error), 'bad');
    toast(data.status === 'open' ? 'Nominated. The auction is live.' : 'Nominated. It\'s in the queue.', 'good');
    cNominate(body);
  };
  input.focus();
}

async function cPlayers(body) {
  const { players, inApp } = await leaguePlayers();
  let nfl = [];
  body.innerHTML = `
    <div class="card">
      <div class="top"><h3>NFL teams</h3><button class="ghost tiny" type="button" data-action="nfl-sync">Sync from NFL</button></div>
      <div id="syncOut"></div>
    </div>
    <div class="card">
      <h3>Find a player</h3>
      <input id="plSearch" class="search" type="search" placeholder="Type a player's name…" autocomplete="off">
      <div id="plResults" class="sresults"></div>
    </div>
    <form class="card" id="addPlayer">
      <h3>Add by hand</h3>
      <div class="row3">
        <label>Name<input name="name" required></label>
        <label>Pos<select name="position">${POS_ORDER.map((x) => `<option>${x}</option>`).join('')}</select></label>
        <label>NFL team${teamSelect('', 'name="nfl_team"')}</label>
      </div>
      <button class="primary">Add to free agents</button>
    </form>`;
  const input = body.querySelector('#plSearch');
  const out = body.querySelector('#plResults');
  let timer;
  const draw = async () => {
    const t = input.value.trim().toLowerCase();
    if (t.length < 2) { out.innerHTML = ''; return; }
    const mine = players.filter((p) => p.name.toLowerCase().includes(t)).slice(0, 15);
    nfl = await searchNfl(t, inApp, 8);
    if (input.value.trim().toLowerCase() !== t) return;
    out.innerHTML = mine.map((p) => `
      <div class="sresult row">
        <span class="thead">${headshot(p) ? `<img src="${headshot(p)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
        <span class="sname"><b>${esc(p.name)}</b><span class="prow">${pos(p.position)}<span class="pmeta">${p.owner ? esc(teamName(p.owner)) : p.auction ? STATUS[p.auction] : 'Free agent'}</span></span></span>
        ${teamSelect(p.nfl_team, `data-player="${p.id}"`)}
        <button class="ghost tiny" type="button" data-action="photo-edit" data-id="${p.id}">Photo</button>
        ${p.available ? `<button class="ghost tiny" type="button" data-action="delete-player" data-id="${p.id}">Delete</button>` : ''}
      </div>`).join('') +
      nfl.map((n, i) => resultRow(n, '+ Add to free agents', 'pl-add', { idx: i })).join('') ||
      '<p class="muted small">No players match.</p>';
  };
  input.oninput = () => { clearTimeout(timer); timer = setTimeout(draw, 200); };
  actions['photo-edit'] = ({ id }, btn) => {
    const p = players.find((x) => String(x.id) === id);
    const row = btn.closest('.sresult');
    if (!p || !row) return;
    if (row.nextElementSibling?.classList.contains('photoedit')) return row.nextElementSibling.remove();
    row.insertAdjacentHTML('afterend', photoEditorHtml(p));
    wirePhotoEditor(out, p, () => draw());
  };
  body.onchange = async (e) => {
    const sel = e.target.closest('select[data-player]');
    if (!sel) return;
    const { error } = await sb.from('players').update({ nfl_team: sel.value || null }).eq('id', Number(sel.dataset.player));
    if (error) return toast(errMsg(error), 'bad');
    const p = players.find((x) => String(x.id) === sel.dataset.player);
    if (p) p.nfl_team = sel.value || null;
    toast(`${p?.name || 'Player'} → ${sel.value || 'FA'}`, 'good');
  };
  actions['pl-add'] = async ({ idx }) => {
    const n = nfl[Number(idx)];
    if (!n) return;
    await addFromNfl(n);
    toast(`${n.name} added to free agents.`, 'good');
    cPlayers(body);
  };
  actions['nfl-sync'] = async (_d, btn) => {
    const box = body.querySelector('#syncOut');
    btn.disabled = true;
    box.innerHTML = '<p class="muted small">Checking every NFL roster…</p>';
    const { data, error } = await sb.functions.invoke('sync-nfl-players', { body: {} });
    btn.disabled = false;
    if (error || data?.error) { box.innerHTML = ''; return toast(data?.error || errMsg(error), 'bad'); }
    const ch = data.changes || [];
    box.innerHTML = ch.length ? `
      <div class="sresults">${ch.map((c) => `
        <div class="sresult row"><span class="sname"><b>${esc(c.name)}</b><span class="pmeta">${esc(c.from || 'FA')} → <b>${esc(c.to || 'FA')}</b></span></span>
          <button class="ghost tiny" type="button" data-action="nfl-apply" data-id="${c.id}" data-to="${esc(c.to || '')}">Update</button></div>`).join('')}
      </div>
      <button class="primary" type="button" data-action="nfl-apply-all">Update all ${ch.length}</button>`
      : '<p class="small">Every player\'s NFL team is up to date.</p>';
    actions['nfl-apply-all'] = async () => {
      for (const c of ch) {
        const { error: err } = await sb.from('players').update({ nfl_team: c.to }).eq('id', c.id);
        if (err) return toast(errMsg(err), 'bad');
      }
      toast(`Updated ${ch.length} player${ch.length > 1 ? 's' : ''}.`, 'good');
      cPlayers(body);
    };
  };
  actions['nfl-apply'] = async ({ id, to }, btn) => {
    const { error } = await sb.from('players').update({ nfl_team: to || null }).eq('id', Number(id));
    if (error) return toast(errMsg(error), 'bad');
    btn.closest('.sresult').remove();
    toast('Updated.', 'good');
  };
  body.querySelector('#addPlayer').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from('players').insert({
      name: f.name.value.trim(), position: f.position.value, nfl_team: f.nfl_team.value || null, fa_year: S.settings.season,
    });
    if (error) return toast(errMsg(error), 'bad');
    toast('Player added.', 'good');
    cPlayers(body);
  };
  input.focus();
}

async function cOwners(body) {
  await loadLeague();
  const teams = Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order);
  const unlinked = S.allProfiles.filter((p) => !p.team_id);
  const waiting = teams.filter((t) => S.owners[t.id] && !S.owners[t.id].is_approved).length;
  body.innerHTML = `
    ${waiting ? `<p class="callout">${waiting} owner${waiting > 1 ? 's' : ''} waiting for approval.</p>` : ''}
    ${teams.map((t) => {
      const o = S.owners[t.id];
      const c = S.caps[t.id] || {};
      return `
      <form class="card owner" data-team="${t.id}">
        <div class="top"><div class="teamhdr sm">${esc(t.name)}</div>
          ${o ? (o.is_approved ? '<span class="badge lead">Approved</span>' : '<span class="badge out">Waiting</span>') : '<span class="badge">Not signed up</span>'}</div>
        ${o ? `
          <p class="small"><b>${esc(o.full_name || '—')}</b><br><span class="muted">${esc(o.email || '')}${o.phone ? ' · ' + esc(o.phone) : ''}</span></p>
          <div class="btnrow">
            ${o.is_approved ? '' : `<button type="button" class="primary" data-action="approve-owner" data-id="${o.id}">Approve</button>`}
            ${o.id !== S.me.id ? `<button type="button" class="danger tiny" data-action="release-team" data-id="${t.id}">Unlink login</button>` : '<span class="muted small">You (commissioner)</span>'}
          </div>` : '<p class="muted small">Nobody has claimed this team yet.</p>'}
        <p class="small" style="margin-top:12px">Cap number <b>${money(c.cap_hit)}</b> · Max offer <b class="accent">${money(c.max_offer)}</b> · Roster <b>${filled(c)}/${c.roster_size ?? '—'}</b></p>
        <label>Extra cap this season (+/-)<input name="cap_adjust" type="number" step="any" value="${esc(t.cap_adjust)}"></label>
        <button class="ghost">Save</button>
      </form>`;
    }).join('')}
    ${unlinked.length ? `<div class="card"><h3>Logins not linked to a team</h3>${unlinked.map((p) => `<p class="small">${esc(p.full_name || '')} <span class="muted">${esc(p.email)}</span></p>`).join('')}</div>` : ''}`;
  body.querySelectorAll('form.owner').forEach((f) => {
    f.onsubmit = async (e) => {
      e.preventDefault();
      const { error } = await sb.from('teams').update({
        cap_adjust: Number(f.cap_adjust.value || 0),
      }).eq('id', Number(f.dataset.team));
      if (error) return toast(errMsg(error), 'bad');
      toast('Saved.', 'good');
      cOwners(body);
    };
  });
}

// confirm the dead cap, then release
async function releaseContract(c) {
  if (!c) return false;
  const first = Math.max(c.start_year, S.settings.season);
  const last = c.start_year + c.years - 1;
  const cost = releaseCost(c.annual_amount, last - first + 1);
  const years = first === last ? `${first}` : `each season from ${first} to ${last}`;
  if (!confirm(`Release ${c.player.name} (${contractText(c)}) from ${teamName(c.team_id)}?\n\n${cost ? `Dead cap: ${money(cost)} in ${years}.` : 'No dead cap (minimum contract).'}`)) return false;
  const { error } = await sb.rpc('release_player', { p_contract_id: c.id });
  if (error) { toast(errMsg(error), 'bad'); return false; }
  toast(`${c.player.name} released.`, 'good');
  return true;
}

// Moves: Sleeper trades, drops and pickups to approve, moves entered by hand, and the history with Undo.
async function cTrades(body) {
  const s = S.settings;
  const seasons = range(s.season, s.season + 4);
  const [contracts, picks, capYears, history] = await Promise.all([
    q(sb.from('contracts').select('id,team_id,years,annual_amount,start_year,signed_at,player:players(id,name,position,nfl_team,sleeper_id)')),
    q(sb.from('draft_picks').select('*')),
    q(sb.from('team_cap_years').select('*')),
    q(sb.from('transactions').select('*').order('created_at', { ascending: false }).limit(50)),
  ]);
  const live = contracts.filter((c) => c.start_year + c.years - 1 >= s.season);
  const teams = Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order);
  const since = new Date(s.trades_since).getTime();
  let trades = [], pickups = [], dropped = [], sleeperError = '', clearDays = 2, inSeason = false;
  try {
    const [sl, moves, done, rel] = await Promise.all([
      fetchSleeper(s.sleeper_league_id), fetchMoves(s.sleeper_league_id),
      q(sb.from('transactions').select('sleeper_transaction_id').not('sleeper_transaction_id', 'is', null)),
      q(sb.from('transactions').select('details').eq('kind', 'release')),
    ]);
    const recorded = new Set(done.map((x) => x.sleeper_transaction_id));
    const relIds = new Set(rel.map((x) => x.details[0]?.contract?.player_id).filter(Boolean));
    const relPlayers = relIds.size ? await q(sb.from('players').select('sleeper_id').in('id', [...relIds])) : [];
    clearDays = sl.league.settings?.waiver_clear_days ?? 2;
    inSeason = Number(sl.league.season) === s.season; // new $1/1yr deals only count once Sleeper is on the app's season
    trades = moves.filter((t) => t.type === 'trade' && t.status_updated >= since && !recorded.has(t.transaction_id));
    const found = findPickups({
      moves, teams, contracts: live, recorded, since, clearDays, inSeason,
      released: new Set(relPlayers.map((p) => p.sleeper_id)),
    });
    pickups = found.pickups;
    const rostered = new Set(sl.rosters.flatMap((x) => x.players || []));
    dropped = live.filter((c) => c.player.sleeper_id && !rostered.has(c.player.sleeper_id))
      .map((c) => ({ c, drop: found.lastDrop.get(c.player.sleeper_id) }));
  } catch (e) { sleeperError = errMsg(e); }
  if (!document.body.contains(body)) return;

  const read = trades.map((tx) => ({ tx, ...readTrade(tx, { teams, contracts: live, picks }) }));
  const unknownIds = [...read.flatMap((t) => t.unknown.map((u) => u.sleeper_id).filter(Boolean)), ...pickups.filter((x) => !x.contract).map((x) => x.sleeper_id)];
  const names = unknownIds.length ? Object.fromEntries((await q(sb.from('nfl_players').select('sleeper_id,name').in('sleeper_id', unknownIds))).map((p) => [p.sleeper_id, p.name])) : {};

  const itemText = (i) => (i.type === 'player' ? `${esc(i.contract.player.name)} <span class="muted">${contractText(i.contract)}</span>` : esc(pickName(i.pick)));
  const unknownText = (u) => `${esc(u.label || names[u.sleeper_id] || `Sleeper player ${u.sleeper_id}`)} <span class="muted">(${u.label ? 'not in the app' : pickups.some((x) => x.sleeper_id === u.sleeper_id) ? 'approve the pickup first' : `no ${s.season} contract`})</span>`;
  const gets = (t) => t.teamIds.map((id) => `
    <p class="small"><b>${esc(teamName(id))}</b> gets: ${[
      ...[...t.items, ...t.done].filter((i) => i.to === id).map(itemText),
      ...t.unknown.filter((u) => u.to === id).map(unknownText),
    ].join(', ') || 'nothing listed'}</p>`).join('');
  const pickupName = (x) => esc(x.contract?.player.name || names[x.sleeper_id] || `Sleeper player ${x.sleeper_id}`);
  const plain = pickups.filter((x) => !x.hasDeal);
  const yearsLeft = (c) => c.start_year + c.years - Math.max(c.start_year, s.season);
  const isFree = (c) => releaseCost(c.annual_amount, yearsLeft(c)) === 0;
  const costText = (c) => (isFree(c) ? 'no dead cap' : `${money(releaseCost(c.annual_amount, yearsLeft(c)))} dead × ${yearsLeft(c)} yr`);
  const clearsAt = (d) => d.at + clearDays * 86400e3;
  const dealPickup = (x, n) => {
    const old = x.contract ? `${esc(teamName(x.contract.team_id))}, ${contractText(x.contract)}` : 'released here';
    const how = x.onWaivers ? 'Claimed before clearing waivers' : x.tx.type === 'commissioner' ? 'Added by the commissioner in Sleeper' : 'Picked up after clearing waivers';
    const inherit = `<button class="${x.onWaivers ? 'primary' : 'ghost'}" type="button" data-action="pickup-inherit" data-n="${n}">Inherit contract</button>`;
    const clear = `<button class="${!x.onWaivers && x.tx.type !== 'commissioner' ? 'primary' : 'ghost'}" type="button" data-action="pickup-clear" data-n="${n}">Cleared waivers</button>`;
    return `<div class="tradebox">
      <p class="muted small">${when(x.tx.status_updated)}</p>
      <p class="small"><b>${esc(teamName(x.team_id))}</b> picked up ${pickupName(x)} <span class="muted">(${old})</span></p>
      <p class="muted small">${how}${x.drop ? `. Dropped ${when(x.drop.at)} by ${esc(teamName(x.drop.team_id))}` : ''}.</p>
      <div class="btnrow">${x.onWaivers ? inherit + clear : clear + inherit}</div>
    </div>`;
  };
  const logText = (d) => {
    if (d.type === 'pickup') return `${esc(teamName(d.to))} signed ${esc(d.name)} (${dealText(d.annual, d.years)})`;
    if (d.claim) return `${esc(teamName(d.to))} claimed ${esc(d.name)} from ${esc(teamName(d.from))} and inherited ${dealText(d.annual, d.years)}`;
    if (d.type === 'cash') return `${esc(teamName(d.from))} → ${esc(teamName(d.to))}: ${money(d.amount)} cash (${d.season})`;
    if (d.type === 'release') return `${esc(teamName(d.from))} released ${esc(d.name)} (${dealText(d.annual, d.years)}). ${d.dead ? `Dead cap ${money(d.dead)}, ${d.first_season === d.last_season ? d.first_season : `${d.first_season}–${d.last_season}`}` : 'No dead cap'}`;
    return `${esc(teamName(d.from))} → ${esc(teamName(d.to))}: ${d.type === 'pick' ? esc(pickName(d)) : `${esc(d.name)} ${dealText(d.annual, d.years)}`}`;
  };
  const teamOptions = (val) => teams.map((t) => `<option value="${t.id}" ${t.id === val ? 'selected' : ''}>${esc(t.name)}</option>`).join('');

  const drawList = () => {
    body.innerHTML = `
      <div class="card">
        <div class="top"><h3>New Sleeper trades <span class="count">${read.length}</span></h3><button class="ghost tiny" type="button" data-action="trades-refresh">Refresh</button></div>
        ${sleeperError ? `<p class="small">${esc(sleeperError)}</p>` : read.length ? '' : '<p class="muted small">No trades waiting.</p>'}
        ${read.map((t, n) => `
          <div class="tradebox">
            <p class="muted small">${when(t.tx.status_updated)}</p>
            ${gets(t)}
            <div class="btnrow"><button class="primary" type="button" data-action="trade-open" data-n="${n}">Add cash + approve</button>
            <button class="ghost" type="button" data-action="trade-skip" data-n="${n}">Already handled</button></div>
          </div>`).join('')}
      </div>
      ${sleeperError ? '' : `
      <div class="card">
        <h3>Dropped in Sleeper <span class="count">${dropped.length}</span></h3>
        ${dropped.length ? '' : '<p class="muted small">Nobody under contract has been dropped.</p>'}
        ${dropped.map(({ c, drop }) => `
          <div class="tradebox">
            <p class="small"><b>${esc(teamName(c.team_id))}</b> dropped ${esc(c.player.name)} <span class="muted">${contractText(c)}, ${costText(c)}</span></p>
            <p class="muted small">${drop ? (clearsAt(drop) > nowMs() ? `On waivers until ${when(clearsAt(drop))}.` : `Cleared waivers ${when(clearsAt(drop))}.`) : 'Not on any Sleeper roster.'}</p>
            <div class="btnrow"><button class="${drop && clearsAt(drop) > nowMs() ? 'ghost' : 'primary'}" type="button" data-action="release" data-id="${c.id}">Release</button></div>
          </div>`).join('')}
        ${dropped.filter((x) => isFree(x.c)).length > 1 ? `<button class="ghost" type="button" data-action="release-free">Release all ${dropped.filter((x) => isFree(x.c)).length} minimum deals</button>` : ''}
      </div>
      <div class="card">
        <h3>Pickups <span class="count">${pickups.length}</span></h3>
        ${pickups.length ? '' : '<p class="muted small">No pickups waiting.</p>'}
        ${pickups.map((x, n) => (x.hasDeal ? dealPickup(x, n) : '')).join('')}
        ${plain.length ? `<div class="tradebox">${plain.map((x) => `<p class="small"><b>${esc(teamName(x.team_id))}</b> picked up ${pickupName(x)} <span class="muted">$1/1yr</span></p>`).join('')}
          <button class="primary" type="button" data-action="pickup-all">Add ${plain.length === 1 ? 'this $1/1yr deal' : `all ${plain.length} at $1/1yr`}</button></div>` : ''}
      </div>`}
      <div class="card">
        <h3>Enter it yourself</h3>
        <div class="btnrow"><button class="ghost" type="button" data-action="trade-new">Trade or cash deal</button><button class="ghost" type="button" data-action="release-open">Release a player</button></div>
      </div>
      <div class="card">
        <h3>History</h3>
        ${history.length ? history.map((h) => `
          <div class="tradebox">
            <div class="top"><span class="muted small">${{ trade: 'Trade', release: 'Release', pickup: 'Pickup' }[h.kind]} · ${when(h.happened_at)}</span><button class="ghost tiny" type="button" data-action="tx-undo" data-id="${h.id}">Undo</button></div>
            ${h.details.length ? h.details.map((d) => `<p class="small">${logText(d)}</p>`).join('') : `<p class="small">${h.kind === 'trade' ? 'Sleeper trade marked as already handled.' : 'Player cleared waivers before this pickup.'}</p>`}
            ${h.note ? `<p class="muted small">${esc(h.note)}</p>` : ''}
          </div>`).join('') : '<p class="muted small">Nothing yet.</p>'}
      </div>`;
  };

  // the trade form: fixed items for a Sleeper trade, checkboxes for one entered by hand
  const openForm = (t) => {
    const manual = !t;
    let ids = manual ? [teams[0].id, teams[1].id] : t.teamIds;
    const formItems = () => {
      const items = manual ? [] : [...t.items];
      if (manual) {
        body.querySelectorAll('[data-asset]:checked').forEach((el) => {
          const [type, id] = el.dataset.asset.split(':');
          const from = Number(el.dataset.from), to = ids.find((x) => x !== from);
          items.push(type === 'player' ? { type, contract: live.find((c) => c.id === Number(id)), from, to } : { type, pick: picks.find((k) => k.id === Number(id)), from, to });
        });
      }
      body.querySelectorAll('[data-cash]').forEach((el) => {
        const amount = Number(el.value || 0);
        if (amount > 0) items.push({ type: 'cash', season: Number(el.dataset.season), amount, from: Number(el.dataset.from), to: Number(el.dataset.to) });
      });
      return items;
    };
    const drawPreview = () => {
      const impact = tradeImpact(formItems(), seasons);
      let over = [];
      const rows = ids.map((id) => {
        const cells = seasons.map((y) => {
          const before = Number(capYears.find((c) => c.team_id === id && c.season === y)?.total || 0);
          const d = impact[id]?.[y] || { total: 0, min: 0 };
          const after = before + d.total;
          const isOver = y === s.season && Number(S.caps[id].counted_cap) + d.total - d.min > Number(s.salary_cap);
          if (isOver) over.push(teamName(id));
          return `<td class="${isOver ? 'neg' : ''}">${money(after)}${d.total ? `<small>${d.total > 0 ? '+' : '−'}${num(Math.abs(d.total))}</small>` : ''}</td>`;
        });
        return `<tr><td>${esc(teamName(id))}</td>${cells.join('')}</tr>`;
      });
      body.querySelector('#tradePreview').innerHTML = `
        <table class="captable"><tr><th></th>${seasons.map((y) => `<th>${y}</th>`).join('')}</tr>${rows.join('')}</table>
        ${over.length ? `<p class="small neg">${esc(over.join(' and '))} would be over the ${money(s.salary_cap)} cap for ${s.season}.</p>` : ''}`;
    };
    const assets = (id) => `
      <div><b class="small">${esc(teamName(id))} sends</b>
        ${live.filter((c) => c.team_id === id).sort((a, b) => b.annual_amount - a.annual_amount).map((c) => `<label class="check"><input type="checkbox" data-asset="player:${c.id}" data-from="${id}"> <span>${esc(c.player.name)} <span class="muted">${contractText(c)}</span></span></label>`).join('')}
        ${picks.filter((k) => k.team_id === id).sort((a, b) => a.draft_year - b.draft_year || a.round - b.round).map((k) => `<label class="check"><input type="checkbox" data-asset="pick:${k.id}" data-from="${id}"> <span>${esc(pickName(k))}</span></label>`).join('')}
      </div>`;
    const drawForm = () => {
      const pairs = ids.flatMap((a) => ids.filter((b) => b !== a).map((b) => [a, b]));
      body.innerHTML = `
        <form class="card" id="tradeForm">
          <div class="top"><h3>${manual ? 'New trade' : 'Sleeper trade'}</h3><button class="ghost tiny" type="button" data-action="trade-back">Back</button></div>
          ${manual ? `<div class="row2"><label>Team 1<select data-team="0">${teamOptions(ids[0])}</select></label><label>Team 2<select data-team="1">${teamOptions(ids[1])}</select></label></div>
            <div class="tradecols">${ids.map(assets).join('')}</div>` : `${gets(t)}
            ${t.done.length ? `<p class="muted small">Already with the new team here: ${t.done.map(itemText).join(', ')}</p>` : ''}
            ${t.unknown.length ? `<p class="muted small">Nothing to move here: ${t.unknown.map(unknownText).join(', ')}</p>` : ''}`}
          <h3>Cash considerations</h3>
          ${pairs.map(([a, b]) => `
            <p class="small cashhead">${esc(teamName(a))} sends ${esc(teamName(b))}</p>
            <div class="cashrow">${seasons.map((y) => `<label>${y}<input type="number" inputmode="numeric" min="0" step="1" placeholder="0" data-cash data-season="${y}" data-from="${a}" data-to="${b}"></label>`).join('')}</div>`).join('')}
          <h3>Cap after the trade</h3>
          <div id="tradePreview"></div>
          <label>Note (optional)<input name="note" maxlength="200"></label>
          <button class="primary">Approve trade</button>
        </form>`;
      const form = body.querySelector('#tradeForm');
      form.oninput = drawPreview;
      form.onchange = (e) => {
        const k = e.target.dataset.team;
        if (k === undefined) return;
        const next = Number(e.target.value), other = 1 - Number(k);
        if (next === ids[other]) ids = [ids[1], ids[0]]; else ids[Number(k)] = next;
        drawForm();
      };
      form.onsubmit = async (e) => {
        e.preventDefault();
        const items = formItems();
        if (!items.length) return toast('Pick at least one player, pick or cash amount.', 'bad');
        const btn = form.querySelector('button.primary');
        btn.disabled = true;
        const { error } = await sb.rpc('record_trade', {
          p_items: items.map((i) => (i.type === 'cash' ? i : { type: i.type, from: i.from, to: i.to, ...(i.type === 'player' ? { contract_id: i.contract.id } : { pick_id: i.pick.id }) })),
          p_sleeper_id: manual ? null : t.tx.transaction_id,
          p_happened_at: new Date(manual ? nowMs() : t.tx.status_updated).toISOString(),
          p_note: form.note.value || null,
        });
        if (error) { btn.disabled = false; return toast(errMsg(error), 'bad'); }
        toast('Trade recorded. Contracts and caps are updated.', 'good');
        reload();
      };
      drawPreview();
      window.scrollTo(0, 0);
    };
    drawForm();
  };

  const openRelease = () => {
    let team = teams[0].id;
    const draw = () => {
      body.innerHTML = `
        <div class="card">
          <div class="top"><h3>Release a player</h3><button class="ghost tiny" type="button" data-action="trade-back">Back</button></div>
          <label>Team<select id="relTeam">${teamOptions(team)}</select></label>
          <div class="sresults">${live.filter((c) => c.team_id === team).sort((a, b) => b.annual_amount - a.annual_amount).map((c) => {
            const left = c.start_year + c.years - Math.max(c.start_year, s.season);
            const cost = releaseCost(c.annual_amount, left);
            return `<div class="sresult"><span class="sname"><b>${esc(c.player.name)}</b><span class="prow">${pos(c.player.position)}<span class="pmeta">${contractText(c)}</span></span></span>
              <span class="ssub">${cost ? `${money(cost)} dead × ${left} yr` : 'No dead cap'}</span>
              <button class="ghost tiny" type="button" data-action="release" data-id="${c.id}">Release</button></div>`;
          }).join('')}</div>
        </div>`;
      body.querySelector('#relTeam').onchange = (e) => { team = Number(e.target.value); draw(); };
    };
    draw();
  };

  const reload = async () => { await loadLeague(); if (document.body.contains(body)) await cTrades(body); };
  const recordPickup = (x, inherit) => sb.rpc('record_pickup', {
    p_sleeper_player_id: x.sleeper_id, p_team_id: x.team_id, p_sleeper_id: x.tx.transaction_id,
    p_happened_at: new Date(x.tx.status_updated).toISOString(), p_inherit: inherit, p_sign: !inherit && inSeason,
  });
  actions.release = async ({ id }) => { if (await releaseContract(live.find((c) => String(c.id) === id))) reload(); };
  actions['release-free'] = async () => {
    const list = dropped.filter((x) => isFree(x.c)).map((x) => x.c);
    if (!confirm(`Release ${list.length} minimum deals with no dead cap?\n\n${list.map((c) => c.player.name).join(', ')}`)) return;
    for (const c of list) {
      const { error } = await sb.rpc('release_player', { p_contract_id: c.id });
      if (error) { toast(`${c.player.name}: ${errMsg(error)}`, 'bad'); break; }
    }
    reload();
  };
  actions['pickup-inherit'] = async ({ n }) => {
    const x = pickups[Number(n)];
    if (!confirm(`${teamName(x.team_id)} takes over the full contract, and the old team owes no dead cap?`)) return;
    const { error } = await recordPickup(x, true);
    if (error) return toast(errMsg(error), 'bad');
    toast('Contract moved.', 'good');
    reload();
  };
  actions['pickup-clear'] = async ({ n }) => {
    const x = pickups[Number(n)];
    const c = x.contract;
    if (!confirm(`${c ? `${teamName(c.team_id)} releases ${c.player.name}: ${costText(c)}.` : 'The earlier release stands.'}${inSeason ? `\n${teamName(x.team_id)} gets a new $1/1yr deal.` : ''}`)) return;
    const { error } = await recordPickup(x, false);
    if (error) return toast(errMsg(error), 'bad');
    toast('Pickup recorded.', 'good');
    reload();
  };
  actions['pickup-all'] = async (_d, btn) => {
    btn.disabled = true;
    for (const x of plain) {
      const { error } = await recordPickup(x, false);
      if (error) { toast(errMsg(error), 'bad'); break; }
    }
    reload();
  };
  actions['trades-refresh'] = reload;
  actions['trade-back'] = drawList;
  actions['trade-new'] = () => openForm(null);
  actions['release-open'] = openRelease;
  actions['trade-open'] = ({ n }) => openForm(read[Number(n)]);
  actions['trade-skip'] = async ({ n }) => {
    if (!confirm('Mark this trade as already handled? No contracts or caps will change.')) return;
    const { tx } = read[Number(n)];
    const { error } = await sb.rpc('record_trade', { p_items: [], p_sleeper_id: tx.transaction_id, p_happened_at: new Date(tx.status_updated).toISOString() });
    if (error) return toast(errMsg(error), 'bad');
    reload();
  };
  actions['tx-undo'] = async ({ id }) => {
    if (!confirm('Undo this? Players, picks, cash and dead cap go back to how they were.')) return;
    const { error } = await sb.rpc('undo_transaction', { p_id: Number(id) });
    if (error) return toast(errMsg(error), 'bad');
    toast('Undone.', 'good');
    reload();
  };
  drawList();
}

// Sleeper vs. our contracts. Looks only: nothing here changes a contract, and Sleeper can't be written to.
async function cSleeper(body) {
  let busy = false;
  const section = (title, items) => `
    <div class="card">
      <h3>${title} <span class="count">${items.length}</span></h3>
      ${items.length ? `<div class="sresults">${items.join('')}</div>` : ''}
    </div>`;
  const row = (p, sub, btn = '') => `
    <div class="sresult">
      <span class="thead">${headshot(p) ? `<img src="${headshot(p)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>
      <span class="sname"><b>${esc(p.name)}</b><span class="prow">${pos(p.position)}<span class="pmeta">${esc(p.nfl_team || 'FA')}</span></span></span>
      <span class="ssub">${sub}</span>${btn}
    </div>`;
  const draw = async () => {
    if (busy) return;
    busy = true;
    try {
      const s = S.settings;
      const [sl, contracts, picks] = await Promise.all([
        fetchSleeper(s.sleeper_league_id),
        q(sb.from('contracts').select('id,team_id,years,annual_amount,start_year,player:players(id,name,position,nfl_team,sleeper_id)')),
        q(sb.from('draft_picks').select('id,team_id,draft_year,round,original_team')),
      ]);
      const r = compareSleeper({
        teams: Object.values(S.teams), contracts: contracts.filter((c) => activeIn(c, s.season)), picks,
        rosters: sl.rosters, traded: sl.traded,
      });
      actions.release = async ({ id }) => { if (await releaseContract(contracts.find((c) => String(c.id) === id))) draw(); };
      const ids = r.uncontracted.map((u) => u.sleeper_id);
      const cols = 'sleeper_id,name,position,nfl_team';
      const [ours, nfl] = ids.length ? await Promise.all([
        q(sb.from('players').select(cols).in('sleeper_id', ids)),
        q(sb.from('nfl_players').select(cols).in('sleeper_id', ids)),
      ]) : [[], []];
      if (!document.body.contains(body)) return;
      const known = Object.fromEntries([...nfl, ...ours].map((p) => [p.sleeper_id, p]));
      const byTeam = (a, b) => (S.teams[a.team_id]?.sort_order ?? 99) - (S.teams[b.team_id]?.sort_order ?? 99);
      const deals = (c) => `${esc(teamName(c.team_id))} · ${contractText(c)}`;
      body.innerHTML = `
        <div class="card">
          <div class="top"><h3>${esc(sl.league.name)}</h3><button class="ghost tiny" type="button" data-action="sleeper-refresh">Refresh</button></div>
          <p class="small">${r.matched.length} of ${r.matched.length + r.moved.length + r.unrostered.length} contracts (${s.season}) match the ${esc(sl.league.season)} Sleeper rosters.</p>
        </div>
        ${section('On a different team', r.moved.map((m) => row(m.contract.player, `${deals(m.contract)}<br>Sleeper: ${esc(teamName(m.sleeperTeamId))}`)))}
        ${section('Under contract, not on a Sleeper roster', r.unrostered.map((c) => row(c.player, deals(c), `<button class="ghost tiny" type="button" data-action="release" data-id="${c.id}">Release</button>`)))}
        ${section('Draft picks that disagree', r.pickDiffs.map((d) => `<div class="sresult"><span class="sname"><b>${esc(pickName(d.pick))}</b></span><span class="ssub">${esc(teamName(d.pick.team_id))}<br>Sleeper: ${esc(teamName(d.sleeperTeamId))}</span></div>`))}
        ${section(`No ${s.season} contract`, r.uncontracted.sort(byTeam).map((u) => row(known[u.sleeper_id] || { name: `Sleeper player ${u.sleeper_id}`, sleeper_id: u.sleeper_id }, esc(teamName(u.team_id)))))}`;
    } catch (e) {
      // keep the last good result on screen if a later refresh fails
      if (document.body.contains(body)) {
        if (body.querySelector('[data-action="sleeper-refresh"]')) toast(errMsg(e), 'bad');
        else body.innerHTML = `<div class="card error"><p>${esc(errMsg(e))}</p><button class="ghost" type="button" data-action="sleeper-refresh">Try again</button></div>`;
      }
    } finally { busy = false; }
  };
  actions['sleeper-refresh'] = draw;
  await draw();
  const timer = setInterval(() => {
    if (!document.body.contains(body)) return clearInterval(timer);
    if (document.visibilityState === 'visible') draw();
  }, 60000);
}

async function cRules(body) {
  await loadSettings();
  const s = S.settings;
  const n = (name, label) => `<label>${label}<input name="${name}" type="number" step="any" value="${esc(s[name] ?? '')}"></label>`;
  const c = (name, label) => `<label class="check"><input type="checkbox" name="${name}" ${s[name] ? 'checked' : ''}> ${label}</label>`;
  body.innerHTML = `
    <form class="card" id="rulesForm">
      <h3>Auction rules</h3>
      ${c('bidding_open', 'Bidding open')}
      <div class="row2">
        ${n('max_open_auctions', 'Live auctions at once')}
        ${n('initial_clock_hours', 'Starting clock (hours)')}
        ${n('reset_threshold_hours', 'Late-bid window (hours)')}
        ${n('reset_to_hours', 'Reset clock to (hours)')}
        ${n('alert_hours_left', 'Ending-soon alert (hours left)')}
        ${n('min_annual_amount', `Minimum per year (${esc(MONEY)})`)}
        ${n('min_years', 'Min years')}
        ${n('max_years', 'Max years')}
      </div>
      ${c('whole_amounts', 'Whole numbers only')}
      <h3>Overnight pause</h3>
      ${c('pause_enabled', 'Pause bidding overnight')}
      <div class="row2">
        <label>Pause starts<input name="pause_start" type="time" value="${esc(s.pause_start?.slice(0, 5))}"></label>
        <label>Pause ends<input name="pause_end" type="time" value="${esc(s.pause_end?.slice(0, 5))}"></label>
      </div>
      <h3>Cap + roster</h3>
      <div class="row2">
        ${n('salary_cap', `Salary cap (${esc(MONEY)})`)}
        ${n('bench_slots', 'Bench spots')}
      </div>
      <label>Starting lineup slots<input name="lineup" value="${esc((s.lineup || []).join(', '))}"></label>
      ${c('enforce_cap', 'Block bids over a team\'s Max Offer')}
      ${c('count_leading_bids_against_cap', 'Count bids a team is currently winning against its Max Offer')}
      ${c('enforce_roster', 'Block bids when a team has no roster spots left')}
      <button class="primary">Save rules</button>
    </form>`;
  document.getElementById('rulesForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const numVal = (k) => (f[k].value === '' ? null : Number(f[k].value));
    const lineup = f.lineup.value.split(',').map((x) => x.trim().toUpperCase().replace(/\s+/g, '_')).filter(Boolean);
    const bad = lineup.filter((x) => !SLOT_ELIGIBLE[x]);
    if (bad.length) return toast(`Unknown lineup slot: ${bad.join(', ')}. Use ${Object.keys(SLOT_ELIGIBLE).join(', ')}.`, 'bad');
    const patch = {
      bidding_open: f.bidding_open.checked,
      max_open_auctions: numVal('max_open_auctions'),
      initial_clock_hours: numVal('initial_clock_hours'),
      reset_threshold_hours: numVal('reset_threshold_hours'),
      reset_to_hours: numVal('reset_to_hours'),
      alert_hours_left: numVal('alert_hours_left'),
      min_annual_amount: numVal('min_annual_amount'),
      min_years: numVal('min_years'),
      max_years: numVal('max_years'),
      whole_amounts: f.whole_amounts.checked,
      pause_enabled: f.pause_enabled.checked,
      pause_start: f.pause_start.value,
      pause_end: f.pause_end.value,
      salary_cap: numVal('salary_cap'),
      bench_slots: numVal('bench_slots'),
      lineup,
      enforce_cap: f.enforce_cap.checked,
      count_leading_bids_against_cap: f.count_leading_bids_against_cap.checked,
      enforce_roster: f.enforce_roster.checked,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('league_settings').update(patch).eq('id', 1);
    if (error) return toast(errMsg(error), 'bad');
    await loadSettings();
    syncClock();
    toast('Rules saved.', 'good');
  };
}

async function cExport(body) {
  body.innerHTML = `
    <div class="card">
      <h3>Download for your spreadsheet</h3>
      <div class="btnstack">
        <button class="primary" data-action="export" data-kind="signings">Free agent signings</button>
        <button class="ghost" data-action="export" data-kind="results">All auctions + results</button>
        <button class="ghost" data-action="export" data-kind="bids">Every bid</button>
        <button class="ghost" data-action="export" data-kind="teams">Teams, owners + cap</button>
      </div>
    </div>`;
}

async function exportCsv(kind) {
  await loadLeague();
  const stamp = new Date().toISOString().slice(0, 10);
  if (kind === 'signings') {
    const rows = await q(sb.from('contracts').select('*,player:players(name,position,nfl_team)').eq('source', 'auction').order('signed_at'));
    downloadCsv(`fa-signings-${stamp}.csv`, [['Team', 'Player', 'Pos', 'NFL', 'Years', 'Per year', 'Contract value', 'Signed'],
      ...rows.map((c) => [teamName(c.team_id), c.player?.name, c.player?.position, c.player?.nfl_team, c.years, c.annual_amount, c.contract_value, c.signed_at])]);
  } else if (kind === 'results') {
    const rows = await q(sb.from('auctions').select(AUCTION_SELECT).order('id'));
    downloadCsv(`auction-results-${stamp}.csv`, [['Player', 'Pos', 'NFL', 'Status', 'High bidder', 'Years', 'Per year', 'Contract value', 'Nominated by', 'Opened', 'Closed', 'Note'],
      ...rows.map((a) => [a.player?.name, a.player?.position, a.player?.nfl_team, STATUS[a.status], a.high ? teamName(a.high.team_id) : '', a.high?.years, a.high?.annual_amount, a.high?.contract_value, a.nominated_by ? teamName(a.nominated_by) : '', a.opened_at, a.closed_at, a.review_note])]);
  } else if (kind === 'bids') {
    const rows = await q(sb.from('bids').select('*,auction:auctions!bids_auction_id_fkey(player:players(name))').order('created_at'));
    downloadCsv(`all-bids-${stamp}.csv`, [['Player', 'Team', 'Years', 'Per year', 'Contract value', 'Time'],
      ...rows.map((b) => [b.auction?.player?.name, teamName(b.team_id), b.years, b.annual_amount, b.contract_value, b.created_at])]);
  } else if (kind === 'teams') {
    downloadCsv(`teams-${stamp}.csv`, [['Team', 'Owner', 'Email', 'Phone', 'Cap hit', 'Min deals', 'Cap number', 'Max offer', 'Players', 'Picks', 'Roster open', 'Approved'],
      ...Object.values(S.teams).sort((a, b) => a.sort_order - b.sort_order).map((t) => {
        const o = S.owners[t.id];
        const c = S.caps[t.id] || {};
        return [t.name, o?.full_name, o?.email, o?.phone, c.cap_hit, c.min_deals, c.counted_cap, c.max_offer, c.players, c.picks_on_roster, c.roster_open, o ? (o.is_approved ? 'yes' : 'no') : 'not signed up'];
      })]);
  }
}

// ======================================================================
// button actions (one shared click handler)
// ======================================================================
const actions = {
  'open-auction': ({ id }) => openAuction(Number(id)),
  'close-auction': () => closeAuction(),
  noop: () => {},
  'block-form': ({ form }) => { blockForm = blockForm === form ? '' : form; viewBlock(); },
  'block-filter': ({ pos: p }) => { blockFilter = p; viewBlock(); },
  'block-remove': async ({ id, name }) => {
    if (!confirm(`Take ${name} off the block?`)) return;
    const { error } = await sb.rpc('trade_block_remove', { p_id: Number(id) });
    if (error) throw error;
    toast(`${name} is off the block.`, 'good');
    viewBlock();
  },
  'block-edit': () => { blockEdit = !blockEdit; viewBlock(); },
  'block-offer': ({ id }) => { offerFor = offerFor === Number(id) ? null : Number(id); viewBlock(); },
  'block-interest': async ({ id, on }, btn) => {
    btn.disabled = true;
    const { error } = on
      ? await sb.rpc('trade_block_reply_remove', { p_block_id: Number(id), p_team_id: myTeamId(), p_kind: 'interest' })
      : await sb.rpc('trade_block_reply', { p_block_id: Number(id), p_kind: 'interest' });
    if (error) { btn.disabled = false; throw error; }
    toast(on ? 'Interest taken back.' : "They've been told you're interested.", 'good');
    viewBlock();
  },
  'block-reply-remove': async ({ id, team }) => {
    const own = Number(team) === myTeamId();
    if (!confirm(own ? 'Withdraw your offer?' : `Dismiss the offer from ${teamName(Number(team))}?`)) return;
    const { error } = await sb.rpc('trade_block_reply_remove', { p_block_id: Number(id), p_team_id: Number(team), p_kind: 'offer' });
    if (error) throw error;
    offerFor = null;
    viewBlock();
  },
  'sal-pos': ({ pos: p }) => { salPos = p; viewSalaries('players'); },
  'sal-sort': ({ key }) => {
    teamSort = [key, teamSort[0] === key ? -teamSort[1] : key === 'name' ? 1 : -1];
    viewSalaries('');
  },
  'award-season': ({ season }) => { trophySeason = Number(season); cAwards(document.getElementById('cbody')); },
  'sign-out': async () => { await disablePush().catch(() => {}); await sb.auth.signOut(); location.hash = '#/'; },
  'push-on': async (_d, btn) => {
    btn.disabled = true;
    try { await enablePush(); toast('Notifications are on for this phone.', 'good'); }
    catch (e) { toast(e.message || errMsg(e), 'bad'); }
    route();
  },
  'push-off': async () => { await disablePush(); toast('Notifications are off for this phone.'); route(); },
  'push-test': async () => {
    const { error } = await sb.rpc('send_test_push');
    if (error) return toast(errMsg(error), 'bad');
    toast('Test sent. It should pop up in a few seconds.', 'good');
  },
  recheck: () => start(),
  'pick-team': ({ id }) => renderTeamPicker(id),
  'rookie-filter': ({ pos: p }) => { rookiePosFilter = p; route(); },
  'draft-retry': () => route(),
  'pos-filter': ({ pos: p }) => { auctionPosFilter = p; S.live?.(); },
  'mark-read': async () => {
    const { error } = await sb.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) throw error;
    await loadUnread();
    viewAlerts();
  },
  'void-bid': async ({ id }) => {
    if (!confirm('Remove this bid? The next-highest bid becomes the high bid. The clock is not changed.')) return;
    const { error } = await sb.rpc('void_bid', { p_bid_id: Number(id) });
    if (error) throw error;
    toast('Bid removed.', 'good');
    S.live?.();
    S.modalLive?.();
  },
  approve: async ({ id }) => {
    const note = prompt('Approve this result? Optional note:', '');
    if (note === null) return;
    const { error } = await sb.rpc('approve_result', { p_auction_id: Number(id), p_note: note || null });
    if (error) throw error;
    toast('Approved. The player is signed.', 'good');
    closeAuction();
    await loadLeague();
    route();
  },
  'cancel-auction': async ({ id }) => {
    const note = prompt('Cancel this auction? No one will be signed. Optional reason:', '');
    if (note === null) return;
    const { error } = await sb.rpc('cancel_auction', { p_auction_id: Number(id), p_note: note || null });
    if (error) throw error;
    toast('Auction cancelled.', 'good');
    closeAuction();
    route();
  },
  'set-end': async ({ id }) => {
    const v = document.getElementById('endInput').value;
    if (!v) return;
    const { error } = await sb.rpc('set_auction_end', { p_auction_id: Number(id), p_ends_at: new Date(v).toISOString() });
    if (error) throw error;
    toast('End time updated.', 'good');
    S.live?.();
    S.modalLive?.();
  },
  'approve-owner': async ({ id }) => {
    const { error } = await sb.rpc('set_member', { p_user_id: id, p_is_approved: true });
    if (error) throw error;
    toast('Owner approved.', 'good');
    route();
  },
  'release-team': async ({ id }) => {
    if (!confirm(`Unlink the login from ${teamName(Number(id))}? The team becomes available to claim again.`)) return;
    const { error } = await sb.rpc('release_team', { p_team_id: Number(id) });
    if (error) throw error;
    toast('Team released.', 'good');
    route();
  },
  'delete-player': async ({ id }) => {
    if (!confirm('Delete this player from the free agent pool?')) return;
    const { error } = await sb.from('players').delete().eq('id', Number(id));
    if (error) throw error;
    route();
  },
  export: ({ kind }) => exportCsv(kind),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  const fn = actions[el.dataset.action];
  if (fn) Promise.resolve(fn(el.dataset, el)).catch((err) => toast(errMsg(err), 'bad'));
});

boot();
