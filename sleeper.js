// Sleeper: read-only. Contracts live only in this app; Sleeper just says who is on which team.
// Both functions are free of app state so they can be tested on their own.
const SLEEPER_API = 'https://api.sleeper.app/v1';

export async function fetchSleeper(leagueId) {
  const get = async (path) => {
    const res = await fetch(`${SLEEPER_API}/league/${encodeURIComponent(leagueId)}${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Sleeper didn't answer (${res.status}). Try again in a minute.`);
    return res.json();
  };
  const [league, rosters, traded] = await Promise.all([get(''), get('/rosters'), get('/traded_picks')]);
  if (!league || !Array.isArray(rosters) || !rosters.length) throw new Error('Sleeper has no rosters for that league ID.');
  return { league, rosters, traded: traded || [] };
}

// teams: {id, sleeper_roster_id, pick_code}; contracts: {team_id, player:{sleeper_id}}; picks: {team_id, draft_year, round, original_team}
export function compareSleeper({ teams, contracts, picks, rosters, traded }) {
  const teamByRoster = new Map(teams.filter((t) => t.sleeper_roster_id).map((t) => [t.sleeper_roster_id, t.id]));
  const sleeperTeam = new Map();
  for (const r of rosters) for (const id of r.players || []) sleeperTeam.set(String(id), teamByRoster.get(r.roster_id) ?? null);

  const signed = new Set();
  const matched = [], moved = [], unrostered = [];
  for (const c of contracts) {
    const id = String(c.player?.sleeper_id ?? '');
    signed.add(id);
    if (!sleeperTeam.has(id)) unrostered.push(c);
    else if (sleeperTeam.get(id) !== c.team_id) moved.push({ contract: c, sleeperTeamId: sleeperTeam.get(id) });
    else matched.push(c);
  }
  const uncontracted = [...sleeperTeam].filter(([id]) => !signed.has(id)).map(([sleeper_id, team_id]) => ({ sleeper_id, team_id }));

  // a pick belongs to its original team unless Sleeper lists a trade for it
  const tradedTo = new Map(traded.map((t) => [`${t.season}|${t.round}|${t.roster_id}`, t.owner_id]));
  const teamByCode = new Map(teams.map((t) => [t.pick_code, t]));
  const pickDiffs = [];
  for (const k of picks) {
    const orig = teamByCode.get(k.original_team);
    if (!orig) { pickDiffs.push({ pick: k, sleeperTeamId: null }); continue; }
    const owner = tradedTo.get(`${k.draft_year}|${k.round}|${orig.sleeper_roster_id}`) ?? orig.sleeper_roster_id;
    if (teamByRoster.get(owner) !== k.team_id) pickDiffs.push({ pick: k, sleeperTeamId: teamByRoster.get(owner) ?? null });
  }
  return { matched, moved, unrostered, uncontracted, pickDiffs };
}

// NFL regular-season points for every player under this league's own scoring: { season, points: { sleeper_id: { total, games } } }
let pointsCache = null;
export function fetchPoints(leagueId) {
  if (pointsCache?.id === leagueId) return pointsCache.load;
  const get = async (path) => {
    const res = await fetch(`${SLEEPER_API}${path}`);
    if (!res.ok) throw new Error(`Sleeper didn't answer (${res.status}).`);
    return res.json();
  };
  const load = (async () => {
    const league = await get(`/league/${encodeURIComponent(leagueId)}`);
    const rules = Object.entries(league.scoring_settings).filter(([, v]) => v);
    // before a new season's first game, last season's points are the latest
    for (const season of [Number(league.season), Number(league.season) - 1]) {
      const stats = await get(`/stats/nfl/regular/${season}`);
      const points = {};
      for (const [id, s] of Object.entries(stats || {})) {
        if (s.gp) points[id] = { total: rules.reduce((sum, [k, v]) => sum + v * (s[k] || 0), 0), games: s.gp };
      }
      if (Object.keys(points).length) return { season, points };
    }
    return { season: null, points: {} };
  })();
  pointsCache = { id: leagueId, load };
  load.catch(() => { pointsCache = null; });
  return load;
}

// standings and playoff brackets of the season that sets the order for `draftSeason`'s rookie draft (the season before it)
export async function fetchDraftOrderData(leagueId, draftSeason) {
  const get = async (id, path) => {
    const res = await fetch(`${SLEEPER_API}/league/${encodeURIComponent(id)}${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Sleeper didn't answer (${res.status}). Try again in a minute.`);
    return res.json();
  };
  let league = await get(leagueId, '');
  // once the new Sleeper season is connected, the order still comes from the one before it
  if (Number(league?.season) >= draftSeason && league.previous_league_id) league = await get(league.previous_league_id, '');
  if (Number(league?.season) !== draftSeason - 1) throw new Error(`Sleeper's ${draftSeason - 1} season isn't connected, so there's no draft order yet.`);
  const [rosters, winners, losers] = await Promise.all([get(league.league_id, '/rosters'), get(league.league_id, '/winners_bracket'), get(league.league_id, '/losers_bracket')]);
  return { league, rosters, winners: winners || [], losers: losers || [] };
}

// Rulebook 3f. Rounds go in reverse standings, playoff teams last in reverse order of finish (no snake).
// The consolation winner's own 1st moves to 1.01. If they traded it, the highest pick they hold moves up five spots.
// picks: our draft_picks for that season. Returns [{pick, slot, round, moved}] in draft order.
export function draftOrder({ league, rosters, winners, losers, teams, picks }) {
  const pts = (r) => Number(r.settings.fpts || 0) + Number(r.settings.fpts_decimal || 0) / 100;
  const worstFirst = [...rosters].sort((a, b) => a.settings.wins + (a.settings.ties || 0) / 2 - b.settings.wins - (b.settings.ties || 0) / 2 || pts(a) - pts(b)).map((r) => r.roster_id);
  const first = winners.filter((m) => m.r === 1).flatMap((m) => [m.t1, m.t2]).filter(Number.isInteger);
  const inPlayoffs = new Set(first.length ? first : worstFirst.slice(-(league.settings?.playoff_teams || 4)));
  // finish among playoff teams: 1 = champion. Undecided teams share a middle value and keep their standings order.
  const finish = Object.fromEntries([...inPlayoffs].map((id) => [id, inPlayoffs.size / 2 + 0.5]));
  for (const m of [...winners].sort((a, b) => a.r - b.r)) {
    if (!m.w || !m.l) continue;
    if (m.p) { finish[m.w] = m.p; finish[m.l] = m.p + 1; } else { finish[m.w] -= 0.1; finish[m.l] += 0.1; }
  }
  const order = [...worstFirst.filter((id) => !inPlayoffs.has(id)), ...worstFirst.filter((id) => inPlayoffs.has(id)).sort((a, b) => finish[b] - finish[a])];
  const final = (b) => b.find((m) => m.p === 1);
  const consolation = final(losers)?.w || null;

  const teamByRoster = new Map(teams.map((t) => [t.sleeper_roster_id, t]));
  const rounds = [...new Set(picks.map((k) => k.round))].sort((a, b) => a - b);
  const list = rounds.flatMap((round) => order.map((id) => picks.find((k) => k.round === round && k.original_team === teamByRoster.get(id)?.pick_code)).filter(Boolean).map((pick) => ({ pick })));
  const champ = consolation && teamByRoster.get(consolation);
  if (champ) {
    const own = list.findIndex((x) => x.pick.round === 1 && x.pick.original_team === champ.pick_code && x.pick.team_id === champ.id);
    const from = own >= 0 ? own : list.findIndex((x) => x.pick.team_id === champ.id);
    if (from >= 0) {
      const [x] = list.splice(from, 1);
      x.moved = own >= 0 ? 'first' : 'five';
      list.splice(own >= 0 ? 0 : Math.max(0, from - 5), 0, x);
    }
  }
  const size = order.length;
  return {
    slots: list.map((x, i) => ({ ...x, round: Math.floor(i / size) + 1, slot: (i % size) + 1 })),
    playoffsDone: !!final(winners)?.w, consolationDone: !!consolation, consolationTeamId: champ?.id || null,
  };
}

// every completed move this season, oldest first so a player who moves twice is handled in order.
// Sleeper files moves by week, so every week is checked.
export async function fetchMoves(leagueId) {
  const weeks = await Promise.all(Array.from({ length: 18 }, async (_, i) => {
    const res = await fetch(`${SLEEPER_API}/league/${encodeURIComponent(leagueId)}/transactions/${i + 1}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Sleeper didn't answer (${res.status}). Try again in a minute.`);
    return (await res.json()) || [];
  }));
  return weeks.flat()
    .filter((t) => t.status === 'complete')
    .sort((a, b) => a.status_updated - b.status_updated);
}

// turn a Sleeper trade into our own items. done = already with the new team here; unknown = no contract or pick here.
export function readTrade(tx, { teams, contracts, picks }) {
  const team = new Map(teams.map((t) => [t.sleeper_roster_id, t]));
  const items = [], done = [], unknown = [];
  for (const [pid, to] of Object.entries(tx.adds || {})) {
    const from = team.get(tx.drops?.[pid])?.id, dest = team.get(to)?.id;
    const c = contracts.find((x) => String(x.player?.sleeper_id) === pid);
    if (!c) unknown.push({ sleeper_id: pid, from, to: dest });
    else if (c.team_id === dest) done.push({ type: 'player', contract: c, from, to: dest });
    else items.push({ type: 'player', contract: c, from: c.team_id, to: dest });
  }
  for (const p of tx.draft_picks || []) {
    const dest = team.get(p.owner_id)?.id, orig = team.get(p.roster_id);
    const k = picks.find((x) => x.draft_year === Number(p.season) && x.round === p.round && x.original_team === orig?.pick_code);
    if (!k) unknown.push({ label: `${p.season} round ${p.round} pick (${orig?.pick_code || '?'})`, from: team.get(p.previous_owner_id)?.id, to: dest });
    else if (k.team_id === dest) done.push({ type: 'pick', pick: k, from: team.get(p.previous_owner_id)?.id, to: dest });
    else items.push({ type: 'pick', pick: k, from: k.team_id, to: dest });
  }
  const teamIds = [...new Set((tx.roster_ids || []).map((r) => team.get(r)?.id).filter(Boolean))];
  return { items, done, unknown, teamIds };
}

// how a trade changes each team's cap: { teamId: { season: { total, min } } }, min = change in $1 last-year deals
export function tradeImpact(items, seasons) {
  const out = {};
  const add = (t, y, total, min = 0) => {
    const x = ((out[t] ??= {})[y] ??= { total: 0, min: 0 });
    x.total += total; x.min += min;
  };
  for (const i of items) {
    for (const y of seasons) {
      if (i.type === 'cash') {
        if (i.season === y) { add(i.from, y, i.amount); add(i.to, y, -i.amount); }
        continue;
      }
      const start = i.type === 'player' ? i.contract.start_year : i.pick.draft_year;
      const { annual_amount, years } = i.type === 'player' ? i.contract : i.pick;
      if (y < start || y >= start + years) continue;
      const amt = Number(annual_amount);
      const min = i.type === 'player' && amt === 1 && y === start + years - 1 ? 1 : 0;
      add(i.from, y, -amt, -min); add(i.to, y, amt, min);
    }
  }
  return out;
}

// dead cap per remaining season. Same rule as release_cost() in the database: $1 in its last year is free, else 75% to the nearest dollar.
export const releaseCost = (annual, yearsLeft) =>
  (Number(annual) === 1 && yearsLeft === 1 ? 0 : Math.round((Number(annual) * 3) / 4));

const DAY = 86400e3;
// Pickups since a date that still need a decision. Sleeper's "waiver" label also covers claims of players who
// cleared long ago, so a contract is only inherited when the claim lands within the waiver window after the drop.
// recorded: Set of "transaction_id:player_id". released: Set of player ids whose deal was already released here.
export function findPickups({ moves, teams, contracts, released, recorded, since, clearDays, inSeason }) {
  const teamOf = new Map(teams.map((t) => [t.sleeper_roster_id, t.id]));
  const lastDrop = new Map(), adds = new Map();
  for (const m of moves) {
    if (m.type !== 'trade') {
      for (const [pid, rid] of Object.entries(m.adds || {})) adds.set(pid, { tx: m, rid, drop: lastDrop.get(pid) || null });
      for (const [pid, rid] of Object.entries(m.drops || {})) { lastDrop.set(pid, { at: m.status_updated, team_id: teamOf.get(rid) }); adds.delete(pid); }
    }
  }
  const out = [];
  for (const [pid, { tx, rid, drop }] of adds) {
    if (tx.status_updated < since || recorded.has(`${tx.transaction_id}:${pid}`)) continue;
    const contract = contracts.find((c) => String(c.player?.sleeper_id) === pid) || null;
    // already signed here by this team since any drop (an auction winner added in Sleeper): not a pickup
    if (contract && contract.team_id === teamOf.get(rid) && (!drop || new Date(contract.signed_at).getTime() > drop.at)) continue;
    const onWaivers = tx.type === 'waiver' && !!drop && tx.status_updated - drop.at <= (clearDays + 0.5) * DAY;
    const hasDeal = !!contract || (released.has(pid) && onWaivers);
    if (!hasDeal && !inSeason) continue;
    out.push({ sleeper_id: pid, team_id: teamOf.get(rid), tx, drop, contract, hasDeal, onWaivers });
  }
  return { pickups: out, lastDrop };
}

// one past or current season: its standings and playoff brackets. Older seasons are found by walking back from the connected league.
export async function fetchSeason(leagueId, season) {
  const get = async (id, path) => {
    const res = await fetch(`${SLEEPER_API}/league/${encodeURIComponent(id)}${path}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Sleeper didn't answer (${res.status}). Try again in a minute.`);
    return res.json();
  };
  let league = await get(leagueId, '');
  for (let i = 0; i < 30 && Number(league?.season) > season && Number(league.previous_league_id); i++) league = await get(league.previous_league_id, '');
  if (Number(league?.season) !== season) throw new Error(`Sleeper's ${season} season isn't connected.`);
  const [rosters, winners, losers] = await Promise.all([get(league.league_id, '/rosters'), get(league.league_id, '/winners_bracket'), get(league.league_id, '/losers_bracket')]);
  return { league, rosters, winners: winners || [], losers: losers || [] };
}

// Best to worst. Playoff teams first, in order of finish once their games are decided; everyone else by record, then points.
export function seasonStandings({ league, rosters, winners, losers }) {
  const pts = (s, k) => Number(s[k] || 0) + Number(s[`${k}_decimal`] || 0) / 100;
  const rows = rosters.map(({ roster_id, settings: s }) => ({ roster_id, w: s.wins, l: s.losses, t: s.ties || 0, pf: pts(s, 'fpts'), pa: pts(s, 'fpts_against') }))
    .sort((a, b) => b.w + b.t / 2 - a.w - a.t / 2 || b.pf - a.pf);
  const first = winners.filter((m) => m.r === 1).flatMap((m) => [m.t1, m.t2]).filter(Number.isInteger);
  const playoff = new Set(first.length ? first : rows.slice(0, league.settings?.playoff_teams || 4).map((r) => r.roster_id));
  const place = {};
  for (const m of winners) if (m.p && m.w && m.l) { place[m.w] = m.p; place[m.l] = m.p + 1; }
  const done = [...playoff].every((id) => place[id]);
  rows.sort((a, b) => playoff.has(b.roster_id) - playoff.has(a.roster_id) || (done && playoff.has(a.roster_id) ? place[a.roster_id] - place[b.roster_id] : 0));
  const top = (b) => b.find((m) => m.p === 1)?.w || null;
  const second = new Set(losers.filter((m) => m.r === 1).flatMap((m) => [m.t1, m.t2]).filter(Number.isInteger));
  for (const x of rows) x.finish = place[x.roster_id] || null; // only once that game is decided
  for (const x of rows) x.group = playoff.has(x.roster_id) ? 'playoff' : second.has(x.roster_id) ? 'consolation' : 'out';
  // can still win it all: no loss yet in a game that leads to the final
  const lost = new Set(winners.filter((m) => m.l && (!m.p || m.p === 1)).map((m) => m.l));
  return { rows, done, champion: top(winners), consolation: top(losers), alive: rows.filter((x) => playoff.has(x.roster_id) && !lost.has(x.roster_id)).map((x) => x.roster_id) };
}
