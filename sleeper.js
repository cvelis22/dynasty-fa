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
