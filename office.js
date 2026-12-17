// MY GM OFFICE: trade targets, player search, trade approval and signings. Private planning; nothing here changes a roster or alerts anyone.
// app.js passes its data and helpers in as `h`.
import { tradeImpact, fetchPoints } from './sleeper.js?v=42';

const FILTERS = () => ({ text: '', pos: [], from: 'all', minSalary: '', maxSalary: '', minAge: '', maxAge: '', ends: '', taxi: false, sort: 'salary' });
const NEW_TRADE = (team = null) => ({ id: null, team, partner: null, send: [], get: [], cashOut: {}, cashIn: {} });
let find = FILTERS();
let trade = NEW_TRADE();
const NEW_PLAN = (team = null) => ({ id: null, team, name: '', signings: [] });
let plan = NEW_PLAN();
let pool = { text: '', pos: [], sort: 'points' };
// what a contract is worth in bidding (same formula as the league sheet and the database)
const worth = (annual, years) => years * annual - 0.3 * annual * (years - 1) ** 1.5;
let scored = { season: null, points: {} };

export function drawOffice(root, sub, h) {
  const { esc, money, pos, headshot, dealText, pickName, dealEnd, isTaxi, capBar, capFor, teams, caps, capYears, contracts, picks, players, block, season, maxYears, auctions, me, toast, sb, q } = h;
  const seasons = [0, 1, 2, 3, 4].map((i) => season + i);
  if (trade.team !== me) trade = NEW_TRADE(me);
  if (plan.team !== me) plan = NEW_PLAN(me);
  const data = {
    targets: h.targets.map((t) => ({ player: t.player_id, note: t.note })),
    trades: h.trades.filter((t) => t.team_id === me).map((t) => ({ ...NEW_TRADE(me), ...t.details, id: t.id, partner: t.partner_id })),
    prices: { lows: [1, 6, 11, 21, 31], players: {}, ...h.prices },
    plans: h.plans.filter((p) => p.team_id === me).map((p) => ({ id: p.id, team: me, name: p.name, signings: p.signings })),
  };
  // keeps a change in the database; says so if it didn't stick
  const keep = (query) => q(query).catch((e) => { toast(`Not saved: ${e.message}`, 'bad'); throw e; });
  const saveNote = (t) => { clearTimeout(t.timer); t.timer = null; keep(sb.from('gm_targets').update({ note: t.note }).eq('player_id', t.player)).catch(() => {}); };
  const live = contracts.filter((c) => dealEnd(c) >= season);
  const byId = { c: new Map(live.map((c) => [c.id, c])), k: new Map(picks.map((k) => [k.id, k])) };
  const deal = new Map(live.map((c) => [c.player_id, c]));
  const onBlock = new Set(block.map((b) => (b.contract_id ? `c${b.contract_id}` : `k${b.pick_id}`)));
  const asset = (a) => byId[a[0]].get(Number(a.slice(1)));
  const others = Object.values(teams).filter((t) => t.id !== me).sort((a, b) => a.sort_order - b.sort_order);
  const name = (id) => esc(teams[id]?.name || '');
  const face = (p) => `<span class="thead ${p ? '' : 'bpick'}">${headshot(p) ? `<img src="${headshot(p)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  const isTarget = (pid) => data.targets.some((t) => t.player === pid);
  const star = (pid) => `<button type="button" class="ostar ${isTarget(pid) ? 'on' : ''}" data-do="star" data-id="${pid}" aria-pressed="${isTarget(pid)}" aria-label="Trade target"><svg viewBox="0 0 24 24"><path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7-6-3.4-6 3.4 1.3-6.7-5-4.6 6.8-.8z"/></svg></button>`;

  // ---------- does a trade work? ----------
  function check(t) {
    const items = [];
    const side = (list, from, to) => list.forEach((a) => {
      const x = asset(a);
      if (x) items.push(a[0] === 'c' ? { type: 'player', contract: x, from, to } : { type: 'pick', pick: x, from, to });
    });
    side(t.send, me, t.partner); side(t.get, t.partner, me);
    const cash = (o, from, to) => Object.entries(o).forEach(([y, v]) => { if (Number(v)) items.push({ type: 'cash', season: Number(y), amount: Number(v), from, to }); });
    cash(t.cashOut, me, t.partner); cash(t.cashIn, t.partner, me);
    const impact = tradeImpact(items, seasons);
    const gone = [...t.send.map((a) => [a, me]), ...t.get.map((a) => [a, t.partner])].some(([a, team]) => asset(a)?.team_id !== team);
    const bodies = (list) => list.filter((a) => { const x = asset(a); return x && (a[0] === 'k' ? x.draft_year === season : x.start_year <= season); }).length;
    const result = (id, adds, drops) => {
      const years = seasons.map((y) => {
        const was = Number(capYears.find((r) => r.team_id === id && r.season === y)?.total || 0);
        const i = impact[id]?.[y] || { total: 0, min: 0 };
        const min = y === season ? Number(caps[id]?.min_deals || 0) + i.min : 0;
        const total = was + i.total;
        return { season: y, was, total, min, over: Math.max(0, total - min - capFor(y)) };
      });
      const size = caps[id]?.roster_size || 0;
      const roster = size - (caps[id]?.roster_open || 0) + bodies(adds) - bodies(drops);
      return { id, years, roster, size, full: Math.max(0, roster - size) };
    };
    const sides = t.partner ? [result(me, t.get, t.send), result(t.partner, t.send, t.get)] : [];
    const stop = gone ? ['A player or pick has changed teams'] : sides.flatMap((s) => [
      s.years[0].over && `${teams[s.id].name}: ${money(s.years[0].over)} over the ${season} cap`,
      s.full && `${teams[s.id].name}: ${s.full} over the roster limit`,
    ]).filter(Boolean);
    const later = sides.flatMap((s) => s.years.slice(1).filter((y) => y.over).map((y) => `${teams[s.id].name}: cut ${money(y.over)} before ${y.season} free agency`));
    return { sides, stop, later, empty: !items.length || !t.partner };
  }
  const stamp = (r) => (r.empty ? `<span class="ostamp idle">${r.sides?.length === 1 ? 'No signings yet' : 'No deal yet'}</span>` : r.stop.length ? '<span class="ostamp no">Invalid</span>' : '<span class="ostamp yes">Valid</span>');
  const reasons = (r) => (r.empty ? '' : `<ul class="owhy">${r.stop.map((x) => `<li class="no">${esc(x)}</li>`).join('')}${r.later.map((x) => `<li class="later">${esc(x)}</li>`).join('')}</ul>`);
  const label = (a) => { const x = asset(a); return x ? (a[0] === 'c' ? x.player.name : pickName(x)) : 'Gone'; };
  const sums = (t, which) => [...t[which].map(label), ...Object.entries(which === 'send' ? t.cashOut : t.cashIn).filter(([, v]) => Number(v)).map(([y, v]) => `${money(v)} cash (${y})`)];

  // ---------- does a set of signings work? ----------
  const player = new Map(players.map((p) => [p.id, p]));
  function checkPlan(p) {
    const deals = p.signings.filter((s) => player.has(s.player));
    const years = seasons.map((y, i) => {
      const was = Number(capYears.find((r) => r.team_id === me && r.season === y)?.total || 0);
      const total = was + deals.reduce((sum, s) => sum + (i < s.years ? Number(s.annual) : 0), 0);
      const min = i ? 0 : Number(caps[me]?.min_deals || 0) + deals.filter((s) => s.years === 1 && Number(s.annual) === 1).length;
      return { season: y, was, total, min, over: Math.max(0, total - min - capFor(y)) };
    });
    const size = caps[me]?.roster_size || 0;
    const roster = size - (caps[me]?.roster_open || 0) + deals.length;
    const full = Math.max(0, roster - size);
    const stop = [
      ...deals.filter((s) => deal.has(s.player)).map((s) => `${player.get(s.player).name} is signed by ${teams[deal.get(s.player).team_id].name}`),
      years[0].over && `${money(years[0].over)} over the ${season} cap`,
      full && `${full} over the roster limit`,
    ].filter(Boolean);
    const later = years.slice(1).filter((y) => y.over).map((y) => `Cut ${money(y.over)} before ${y.season} free agency`);
    return { sides: [{ id: me, years, roster, size, full }], stop, later, empty: !deals.length };
  }

  // ---------- Trade Targets ----------
  function targetsHtml() {
    const rows = data.targets.map((t) => ({ t, p: players.find((p) => p.id === t.player), c: deal.get(t.player) })).filter((r) => r.p);
    if (!rows.length) return '<div class="card"><p class="empty">No targets yet.</p></div>';
    return `<div class="card olist"><h3>Trade Targets <span class="count">${rows.length}</span></h3>${rows.map(({ t, p, c }) => `
      <div class="orow otarget">
        ${face(p)}
        <div class="oname"><b>${esc(p.name)}</b><small>${pos(p.position)} ${esc(p.nfl_team || 'FA')} · ${p.age ?? '—'}</small></div>
        <div class="oteam">${c ? name(c.team_id) : 'Free agent'}${c && onBlock.has(`c${c.id}`) ? '<i class="oblock">ON THE BLOCK</i>' : ''}</div>
        <div class="odeal">${c ? `<b>${dealText(c.annual_amount, c.years)}</b><small>thru ${dealEnd(c)}</small>` : '<b>—</b>'}</div>
        <input class="onote" data-note="${p.id}" maxlength="140" value="${esc(t.note || '')}" placeholder="Note" aria-label="Note on ${esc(p.name)}" autocomplete="off">
        ${c && c.team_id !== me ? `<button type="button" class="primary tiny deskonly" data-do="build" data-id="${p.id}">Mock trade</button>` : c ? '<span class="deskonly"></span>' : `<button type="button" class="primary tiny deskonly" data-do="sign" data-id="${p.id}">Plan signing</button>`}
        ${star(p.id)}
      </div>`).join('')}</div>`;
  }

  // ---------- Player Search ----------
  const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K'];
  const points = (p) => scored.points[p.sleeper_id];
  function results() {
    const t = find.text.trim().toLowerCase();
    const n = (v) => (v === '' ? null : Number(v));
    const [minSalary, maxSalary, minAge, maxAge, ends] = ['minSalary', 'maxSalary', 'minAge', 'maxAge', 'ends'].map((k) => n(find[k]));
    const amount = (r) => (r.c ? Number(r.c.annual_amount) : -1);
    const total = (r) => points(r.p)?.total ?? -Infinity;
    const sorts = { points: (a, b) => (total(b) === total(a) ? 0 : total(b) - total(a)), old: (a, b) => (b.p.age ?? 0) - (a.p.age ?? 0), salary: (a, b) => amount(b) - amount(a), cheap: (a, b) => amount(a) - amount(b), young: (a, b) => (a.p.age ?? 99) - (b.p.age ?? 99), years: (a, b) => (b.c ? dealEnd(b.c) : 0) - (a.c ? dealEnd(a.c) : 0) };
    return players.map((p) => ({ p, c: deal.get(p.id) })).filter(({ p, c }) =>
      (!t || p.name.toLowerCase().includes(t)) && (!find.pos.length || find.pos.includes(p.position))
      && (find.from === 'all' || (find.from === 'others' ? c && c.team_id !== me : find.from === 'fa' ? !c : find.from === 'block' ? c && c.team_id !== me && onBlock.has(`c${c.id}`) : String(c?.team_id) === find.from))
      && (minSalary == null || (c && Number(c.annual_amount) >= minSalary)) && (maxSalary == null || (c && Number(c.annual_amount) <= maxSalary))
      && (minAge == null || (p.age != null && p.age >= minAge)) && (maxAge == null || (p.age != null && p.age <= maxAge))
      && (ends == null || (c && dealEnd(c) >= ends)) && (!find.taxi || isTaxi(p)))
      .sort((a, b) => sorts[find.sort](a, b) || a.p.name.localeCompare(b.p.name));
  }
  const resultsHtml = () => {
    const list = results();
    return `<h3>Players <span class="count">${list.length}</span></h3>${list.map(({ p, c }) => `
      <div class="orow ofound">
        ${face(p)}
        <div class="oname"><b>${esc(p.name)}</b></div>
        <div>${pos(p.position)}</div><div>${esc(p.nfl_team || 'FA')}</div><div>${p.age ?? '—'}</div>
        <div class="oteam">${c ? name(c.team_id) : 'Free agent'}${c && onBlock.has(`c${c.id}`) ? '<i class="oblock">ON THE BLOCK</i>' : ''}</div>
        <div class="odeal">${c ? `<b>${dealText(c.annual_amount, c.years)}</b><small>thru ${dealEnd(c)}</small>` : '<b>—</b>'}</div>
        ${c && c.team_id !== me ? `<button type="button" class="ghost tiny" data-do="build" data-id="${p.id}" aria-label="Mock trade for ${esc(p.name)}">+ Trade</button>` : c ? '<span></span>' : `<button type="button" class="ghost tiny" data-do="sign" data-id="${p.id}" aria-label="Plan a signing for ${esc(p.name)}">+ Sign</button>`}
        ${star(p.id)}
      </div>`).join('') || '<p class="empty">No players match.</p>'}`;
  };
  const option = (v, text, on) => `<option value="${v}" ${String(v) === String(on) ? 'selected' : ''}>${text}</option>`;
  const between = (label, k) => `<div class="obetween"><b>${label}</b>${['min', 'max'].map((m) => `<input name="${m}${k}" type="number" min="1" inputmode="numeric" value="${find[m + k]}" placeholder="${m === 'min' ? 'Min' : 'Max'}${k === 'Salary' ? ' $' : ''}" aria-label="${m === 'min' ? 'Lowest' : 'Highest'} ${label.toLowerCase()}">`).join('')}</div>`;
  const searchHtml = () => `
    <div class="osearch">
      <form class="card ofilters" id="ofilters">
        <input name="text" type="search" value="${esc(find.text)}" placeholder="Player name" aria-label="Player name" autocomplete="off">
        <div class="opos">${POSITIONS.map((p) => `<button type="button" class="mfilter pf-${p} ${find.pos.includes(p) ? 'on' : ''}" data-do="pos" data-id="${p}" aria-pressed="${find.pos.includes(p)}">${p}</button>`).join('')}</div>
        <label>Team<select name="from">${option('all', 'Everyone', find.from)}${option('others', 'Other teams', find.from)}${option('block', 'On the trade block', find.from)}${option('fa', 'Free agents', find.from)}${Object.values(teams).sort((a, b) => a.sort_order - b.sort_order).map((t) => option(t.id, esc(t.name), find.from)).join('')}</select></label>
        ${between('Contract', 'Salary')}${between('Age', 'Age')}
        <label>Signed through<select name="ends">${option('', 'Any year', find.ends)}${seasons.slice(0, 4).map((y) => option(y, `${y} or later`, find.ends)).join('')}</select></label>
        <label>Sort by<select name="sort">${option('points', 'Most points', find.sort)}${option('salary', 'Highest salary', find.sort)}${option('cheap', 'Lowest salary', find.sort)}${option('young', 'Youngest', find.sort)}${option('old', 'Oldest', find.sort)}${option('years', 'Most years left', find.sort)}</select></label>
        <label class="check"><input type="checkbox" name="taxi" ${find.taxi ? 'checked' : ''}><span>Taxi eligible</span></label>
        <button type="button" class="ghost wide" data-do="clear">Clear</button>
      </form>
      <div class="card olist" id="oresults">${resultsHtml()}</div>
    </div>`;

  // ---------- Trade Approval ----------
  const order = (c) => { const i = POSITIONS.indexOf(c.player.position); return i < 0 ? 9 : i; };
  function rosterHtml(team, which) {
    if (!team) return '<p class="empty">Pick a team.</p>';
    const line = (a, p, title, d) => `<button type="button" class="oasset ${trade[which].includes(a) ? 'on' : ''}" data-do="asset" data-side="${which}" data-id="${a}" aria-pressed="${trade[which].includes(a)}">
        <i class="oplus"></i>${face(p)}<span class="oname"><b>${esc(title)}</b></span>${p ? pos(p.position) : '<span class="pos">PICK</span>'}<span class="odeal">${d}</span></button>`;
    return live.filter((c) => c.team_id === team).sort((a, b) => order(a) - order(b) || b.annual_amount - a.annual_amount).map((c) => line(`c${c.id}`, c.player, c.player.name, dealText(c.annual_amount, c.years))).join('')
      + picks.filter((k) => k.team_id === team).sort((a, b) => a.draft_year - b.draft_year || a.round - b.round).map((k) => line(`k${k.id}`, null, pickName(k), dealText(k.annual_amount, k.years))).join('');
  }
  const cashHtml = (which) => `<div class="ocash"><b>Cash</b>${seasons.map((y) => `<label>'${String(y).slice(2)}<input type="number" min="0" inputmode="numeric" data-cash="${which}" data-year="${y}" value="${trade[which][y] || ''}" placeholder="0"></label>`).join('')}</div>`;
  const verdictHtml = () => {
    const r = check(trade);
    // what one team receives, each with an x to take it back out
    const haul = (team, which, cash) => {
      const cards = trade[which].map((a) => {
        const x = asset(a);
        if (!x) return '';
        const p = x.player;
        return `<div class="ohaul ${p ? `hp-${esc(p.position)}` : ''}">${face(p)}<div class="oname"><b>${esc(p ? p.name : pickName(x))}</b><small>${p ? `${pos(p.position)} ${esc(p.nfl_team || 'FA')}` : '<span class="pos">PICK</span>'}<em>${dealText(x.annual_amount, x.years)}</em></small></div>
          <button type="button" class="ox" data-do="drop" data-side="${which}" data-id="${a}" aria-label="Take out ${esc(label(a))}">×</button></div>`;
      }).join('') + Object.entries(trade[cash]).filter(([, v]) => Number(v)).map(([y, v]) => `<div class="ohaul hp-cash"><span class="thead ocoin">$</span><div class="oname"><b>${money(v)} cash</b><small>${y}</small></div><button type="button" class="ox" data-do="nocash" data-side="${cash}" data-id="${y}" aria-label="Take out the ${y} cash">×</button></div>`).join('');
      return `<section><h4>${team ? name(team) : 'They'} get</h4>${cards || '<div class="ohaul none"></div>'}</section>`;
    };
    return `${stamp(r)}${reasons(r)}
      <div class="oget">${haul(me, 'get', 'cashIn')}<span class="oarrows" aria-hidden="true">⇅</span>${haul(trade.partner, 'send', 'cashOut')}</div>
      <div class="btnrow"><button type="button" class="primary" data-do="save" ${r.empty ? 'disabled' : ''}>${trade.id ? 'Save changes' : 'Save mock trade'}</button><button type="button" class="ghost" data-do="new">Start over</button></div>`;
  };
  const impactHtml = (r) => r.sides.map((s) => `
      <div class="card oimpact">
        <h3>${name(s.id)}<span class="oroster ${s.full ? 'no' : ''}">${s.roster}/${s.size}</span></h3>
        <div class="cpbars">${s.years.map((y) => {
    const d = y.total - y.was;
    return `<div>${capBar(y, y.min)}<span class="odelta ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d ? `${d > 0 ? '+' : '−'}${money(Math.abs(d))}` : '—'}</span><span class="oroom ${y.over ? (y.season === season ? 'no' : 'later') : ''}">${y.over ? `${money(y.over)} over` : `${money(capFor(y.season) - y.total + y.min)} left`}</span></div>`;
  }).join('')}</div>
      </div>`).join('');
  const savedHtml = () => (data.trades.length ? `<div class="card olist osaved"><h3>Mock trades <span class="count">${data.trades.length}</span></h3>${data.trades.map((t) => {
    const r = check(t);
    return `<div class="osavedrow">${stamp(r)}<div class="oswap"><div><small>${name(me)} get</small><b>${esc(sums(t, 'get').join(', ') || '—')}</b></div><div><small>${name(t.partner)} get</small><b>${esc(sums(t, 'send').join(', ') || '—')}</b></div>${reasons(r)}</div>
        <div class="oacts"><button type="button" class="ghost tiny deskonly" data-do="open" data-id="${t.id}">Open</button><button type="button" class="danger tiny" data-do="delete" data-id="${t.id}">Delete</button></div></div>`;
  }).join('')}</div>` : '');
  const tradeHtml = () => `
    <div class="obuild deskonly">
      <div class="card oside"><h3>${name(me)}</h3><div class="oroll" id="oroll-send">${rosterHtml(me, 'send')}</div>${cashHtml('cashOut')}</div>
      <div class="card overdict" id="overdict">${verdictHtml()}</div>
      <div class="card oside"><select id="opartner" aria-label="Trade with"><option value="">Trade with…</option>${others.map((t) => option(t.id, esc(t.name), trade.partner)).join('')}</select><div class="oroll" id="oroll-get">${rosterHtml(trade.partner, 'get')}</div>${cashHtml('cashIn')}</div>
    </div>
    <div class="oimpacts deskonly" id="oimpacts">${impactHtml(check(trade))}</div>
    <div id="osaved">${savedHtml() || '<p class="empty phonetrades">No mock trades yet.</p>'}</div>`;

  // ---------- Signings ----------
  const highBid = new Map(auctions.filter((a) => a.status === 'open').map((a) => [a.player?.id ?? a.player_id, a.high]));
  // price ranges: lows[r] is where each one starts; players holds the most you'd go, [salary, years]
  const { prices } = data;
  const YEARS = [1, 2, 3, 4].slice(0, maxYears);
  const RANGES = prices.lows.map((_, r) => r).reverse();
  const maxOf = (pid) => prices.players[pid] || null;
  const maxWorth = (pid) => (maxOf(pid) ? worth(...maxOf(pid)) : 0);
  const cents = (v) => money(Math.round(v * 100) / 100);
  // a player lands in the range their max salary falls in
  const rangeOf = (pid) => (maxOf(pid) ? prices.lows.findLastIndex((low) => low <= maxOf(pid)[0]) : null);
  const rangeTop = (r) => (r + 1 < prices.lows.length ? prices.lows[r + 1] - 1 : null);
  const rangeText = (r) => (!rangeTop(r) ? `$${prices.lows[r]}+` : rangeTop(r) === prices.lows[r] ? `$${prices.lows[r]}` : `$${prices.lows[r]}–${rangeTop(r)}`);
  let saving = Promise.resolve();
  const savePrices = () => {
    const row = structuredClone({ lows: prices.lows, players: prices.players });
    saving = saving.then(() => keep(sb.from('gm_prices').upsert(row, { onConflict: 'user_id' }))).catch(() => {});
  };
  // a new signing starts at the most you'd go
  const newSigning = (pid) => { const [annual, years] = maxOf(pid) || [1, 1]; return { player: pid, annual, years }; };
  const inPlan = (pid) => plan.signings.some((s) => s.player === pid);
  const poolHtml = () => {
    const t = pool.text.trim().toLowerCase();
    const total = (p) => points(p)?.total ?? -1;
    const sorts = { points: (a, b) => total(b) - total(a), young: (a, b) => (a.age ?? 99) - (b.age ?? 99), name: () => 0 };
    const list = players.filter((p) => !deal.has(p.id) && (!t || p.name.toLowerCase().includes(t)) && (!pool.pos.length || pool.pos.includes(p.position)))
      .sort((a, b) => maxWorth(b.id) - maxWorth(a.id) || sorts[pool.sort](a, b) || a.name.localeCompare(b.name));
    const row = (p) => {
      const bid = highBid.get(p.id), max = maxOf(p.id);
      return `<div class="ofree ${inPlan(p.id) ? 'on' : ''}" data-key="${p.id}"><button type="button" class="oasset" data-do="sign" data-id="${p.id}" aria-pressed="${inPlan(p.id)}">
        <i class="oplus"></i>${face(p)}<span class="oname"><b>${esc(p.name)}</b>${bid ? `<small class="obid ${max ? (Number(bid.contract_value) < maxWorth(p.id) ? 'beats' : 'loses') : ''}">High bid ${dealText(bid.annual_amount, bid.years)}</small>` : ''}</span>${pos(p.position)}<span>${esc(p.nfl_team || 'FA')}</span><span>${p.age ?? '—'}</span></button>
        <div class="omax ${max ? 'set' : ''}"><span>$</span><input type="number" min="1" inputmode="numeric" placeholder="Max" data-max="${p.id}" value="${max?.[0] ?? ''}" aria-label="Most you would pay ${esc(p.name)}"><select data-len="${p.id}" aria-label="Years for ${esc(p.name)}">${YEARS.map((y) => option(y, `${y}yr`, max?.[1] ?? 1)).join('')}</select>${max ? `<small>Value ${cents(maxWorth(p.id))}</small>` : ''}</div></div>`;
    };
    const filtered = t || pool.pos.length;
    const groups = [...RANGES, null].map((r) => {
      const inside = list.filter((p) => rangeOf(p.id) === r);
      if (!inside.length && (filtered || r == null)) return '';
      return `<div class="orange ${r == null ? 'none' : ''}" data-key="r${r}">${r == null ? '<b>No price yet</b>' : `<b>$${r ? `<input type="number" min="${r + 1}" inputmode="numeric" data-low="${r}" value="${prices.lows[r]}" aria-label="Range starts at">` : prices.lows[0]}<span>${!rangeTop(r) ? 'and up' : rangeTop(r) > prices.lows[r] ? `to $${rangeTop(r)}` : ''}</span></b>`}<span class="count">${inside.length}</span></div>${inside.map(row).join('')}`;
    }).join('');
    return groups || '<p class="empty">No players match.</p>';
  };
  // moves one player to their new spot and leaves the rest of the list alone, so a click or tab into another row still lands
  let pressed = null;
  const settle = (pid) => {
    const list = el('opoollist');
    const anchor = list.contains(pressed) ? pressed : list.contains(document.activeElement) ? document.activeElement : null;
    const was = anchor?.getBoundingClientRect().top;
    const fresh = document.createElement('div');
    fresh.innerHTML = poolHtml();
    const at = new Map([...list.children].map((n) => [n.dataset.key, n]));
    at.get(String(pid))?.remove();
    at.delete(String(pid));
    let next = null;
    [...fresh.children].reverse().forEach((n) => {
      const have = at.get(n.dataset.key);
      at.delete(n.dataset.key);
      if (have) {
        const count = have.querySelector('.count');
        if (count) count.textContent = n.querySelector('.count').textContent;
        next = have;
      } else { list.insertBefore(n, next); next = n; }
    });
    at.forEach((n) => n.remove());
    if (anchor?.isConnected) list.scrollTop += anchor.getBoundingClientRect().top - was;
    const s = plan.signings.find((x) => x.player === pid);
    if (s) root.querySelector(`[data-sign="${pid}"] .onotes`).innerHTML = offerNote(s);
  };
  let moved = null;
  root.addEventListener('pointerdown', (e) => { pressed = e.target; });
  root.addEventListener('keydown', (e) => { pressed = null; if (e.key === 'Enter' && e.target.dataset.max) e.target.blur(); });
  root.addEventListener('focusout', (e) => {
    const row = e.target.closest('.ofree');
    if (moved == null || !row || row.contains(e.relatedTarget)) return;
    const pid = moved;
    moved = null;
    settle(pid);
  });
  // against a live auction: does this offer beat the high bid?
  const offerNote = (s) => {
    const bid = highBid.get(s.player);
    const v = worth(Number(s.annual), s.years);
    const max = maxOf(s.player);
    return `<span>Value <b>${cents(v)}</b></span>${max ? `<span class="${v > worth(...max) ? 'loses' : ''}">Max ${dealText(...max)}</span>` : ''}${bid ? `<span class="${v > Number(bid.contract_value) ? 'beats' : 'loses'}">High bid ${dealText(bid.annual_amount, bid.years)}</span>` : ''}`;
  };
  const signingsHtml = () => plan.signings.filter((s) => player.has(s.player)).map((s) => {
    const p = player.get(s.player);
    return `<div class="osign hp-${esc(p.position)}" data-sign="${p.id}">
        ${face(p)}<div class="oname"><b>${esc(p.name)}</b><small>${pos(p.position)} ${esc(p.nfl_team || 'FA')}</small></div>
        <label class="oamount"><span>$</span><input type="number" min="1" inputmode="numeric" data-amount="${p.id}" value="${s.annual}" aria-label="Salary for ${esc(p.name)}"></label>
        <div class="olen" role="group" aria-label="Years">${YEARS.map((y) => `<button type="button" class="${y === s.years ? 'on' : ''}" data-do="years" data-player="${p.id}" data-id="${y}" aria-pressed="${y === s.years}">${y}yr</button>`).join('')}</div>
        <button type="button" class="ox" data-do="sign" data-id="${p.id}" aria-label="Take out ${esc(p.name)}">×</button>
        <div class="onotes">${offerNote(s)}</div>
      </div>`;
  }).join('') || '<div class="ohaul none"></div>';
  const planTop = () => { const r = checkPlan(plan); return `${stamp(r)}${reasons(r)}`; };
  const savedPlansHtml = () => (data.plans.length ? `<div class="card olist osaved"><h3>Saved plans <span class="count">${data.plans.length}</span></h3>${data.plans.map((p) => {
    const r = checkPlan(p);
    return `<div class="osavedrow">${stamp(r)}<div class="oplan"><b>${esc(p.name || 'Plan')}</b><ul>${p.signings.filter((s) => player.has(s.player)).map((s) => `<li>${pos(player.get(s.player).position)} ${esc(player.get(s.player).name)} <em>${dealText(s.annual, s.years)}</em></li>`).join('')}</ul>${reasons(r)}</div>
        <div class="oacts"><button type="button" class="ghost tiny deskonly" data-do="openplan" data-id="${p.id}">Open</button><button type="button" class="danger tiny" data-do="deleteplan" data-id="${p.id}">Delete</button></div></div>`;
  }).join('')}</div>` : '');
  const rangesHtml = () => {
    const rows = RANGES.map((r) => [r, players.filter((p) => !deal.has(p.id) && rangeOf(p.id) === r).sort((a, b) => maxWorth(b.id) - maxWorth(a.id) || a.name.localeCompare(b.name))]).filter(([, l]) => l.length);
    return rows.length ? `<div class="card olist phonetrades"><h3>Price ranges</h3>${rows.map(([r, l]) => `<div class="orange"><b>${rangeText(r)}</b><span class="count">${l.length}</span></div>${l.map((p) => `<div class="orangerow">${face(p)}<span class="oname"><b>${esc(p.name)}</b></span>${pos(p.position)}<span>${esc(p.nfl_team || 'FA')}</span><span class="odeal">${dealText(...maxOf(p.id))}</span></div>`).join('')}`).join('')}</div>` : '';
  };
  const signHtml = () => `
    <div class="oplanner deskonly">
      <div class="card oside">
        <div class="opool"><h3>Free Agents</h3><input id="opooltext" type="search" value="${esc(pool.text)}" placeholder="Player name" aria-label="Player name" autocomplete="off">
          <select id="opoolsort" aria-label="Sort by">${option('points', 'Most points', pool.sort)}${option('young', 'Youngest', pool.sort)}${option('name', 'Name', pool.sort)}</select></div>
        <div class="opos">${POSITIONS.map((p) => `<button type="button" class="mfilter pf-${p} ${pool.pos.includes(p) ? 'on' : ''}" data-do="poolpos" data-id="${p}" aria-pressed="${pool.pos.includes(p)}">${p}</button>`).join('')}</div>
        <div class="oroll" id="opoollist">${poolHtml()}</div>
      </div>
      <div class="card overdict"><div id="oplantop">${planTop()}</div>
        <div class="osigns">${signingsHtml()}</div>
        <div class="osaveplan"><input id="oplanname" maxlength="40" value="${esc(plan.name)}" placeholder="Plan name" aria-label="Plan name" autocomplete="off">
          <button type="button" class="primary" data-do="saveplan" ${plan.signings.length ? '' : 'disabled'}>${plan.id ? 'Save changes' : 'Save plan'}</button><button type="button" class="ghost" data-do="newplan">Start over</button></div>
      </div>
    </div>
    <div class="oimpacts oone deskonly" id="oimpacts">${impactHtml(checkPlan(plan))}</div>
    <div>${savedPlansHtml() || '<p class="empty phonetrades">No saved plans yet.</p>'}${rangesHtml()}</div>`;
  const refreshPlan = () => { el('oplantop').innerHTML = planTop(); el('oimpacts').innerHTML = impactHtml(checkPlan(plan)); };
  // redraw without losing the player list's place
  const redrawPlan = () => { const at = el('opoollist')?.scrollTop || 0; draw(); if (el('opoollist')) el('opoollist').scrollTop = at; };

  const TABS = [['', 'TRADE TARGETS', 'TARGETS'], ['search', 'PLAYER SEARCH'], ['trade', 'TRADE APPROVAL', 'TRADES'], ['sign', 'SIGNINGS', 'SIGNINGS']];
  const current = TABS.some(([k]) => k === sub) ? sub : '';
  const draw = () => {
    root.innerHTML = `<div class="seg full oseg">${TABS.map(([k, text, short]) => `<a href="#/org/office${k && `/${k}`}" class="${k === current ? 'on' : ''} ${k === 'search' ? 'deskonly' : ''}"><span class="deskonly">${text}</span><span class="ophone">${short || ''}</span></a>`).join('')}</div>
      ${current === 'search' ? searchHtml() : current === 'sign' ? signHtml() : current === 'trade' ? tradeHtml() : targetsHtml()}`;
  };
  const el = (id) => root.querySelector(`#${id}`);
  const refreshTrade = () => { el('overdict').innerHTML = verdictHtml(); el('oimpacts').innerHTML = impactHtml(check(trade)); };
  draw();
  // points load the first time someone sorts by them
  const needPoints = () => {
    if (scored.season || !((current === 'search' && find.sort === 'points') || (current === 'sign' && pool.sort === 'points' && matchMedia('(min-width: 900px)').matches))) return;
    fetchPoints(h.sleeperLeague).then((s) => { scored = s; if (!root.isConnected) return; if (current === 'sign') el('opoollist').innerHTML = poolHtml(); else el('oresults').innerHTML = resultsHtml(); })
      .catch(() => toast("Couldn't load points from Sleeper.", 'bad'));
  };
  needPoints();

  const acts = {
    star(id) {
      const pid = Number(id);
      if (isTarget(pid)) {
        clearTimeout(data.targets.find((t) => t.player === pid).timer);
        data.targets = data.targets.filter((t) => t.player !== pid);
        keep(sb.from('gm_targets').delete().eq('player_id', pid)).catch(() => {});
      } else {
        data.targets.push({ player: pid, note: '' });
        keep(sb.from('gm_targets').upsert({ player_id: pid, note: '' }, { onConflict: 'user_id,player_id' })).catch(() => {});
      }
      if (current === 'search') root.querySelectorAll(`[data-do=star][data-id="${pid}"]`).forEach((b) => { b.outerHTML = star(pid); });
      else draw();
    },
    build(id) {
      const c = deal.get(Number(id));
      trade = { ...NEW_TRADE(me), partner: c.team_id, get: [`c${c.id}`] };
      location.hash = '#/org/office/trade';
    },
    pos(p) { find.pos = find.pos.includes(p) ? find.pos.filter((x) => x !== p) : [...find.pos, p]; draw(); },
    clear() { find = FILTERS(); draw(); },
    asset(id, b) {
      const list = trade[b.dataset.side];
      if (list.includes(id)) list.splice(list.indexOf(id), 1); else list.push(id);
      b.classList.toggle('on', list.includes(id));
      b.setAttribute('aria-pressed', list.includes(id));
      refreshTrade();
    },
    drop(id, b) { root.querySelector(`.oasset[data-side="${b.dataset.side}"][data-id="${id}"]`)?.click(); },
    nocash(y, b) { delete trade[b.dataset.side][y]; root.querySelector(`[data-cash="${b.dataset.side}"][data-year="${y}"]`).value = ''; refreshTrade(); },
    async save(_, b) {
      b.disabled = true;
      const { send, get, cashOut, cashIn } = trade;
      const row = { team_id: me, partner_id: trade.partner, details: { send, get, cashOut, cashIn } };
      let t;
      try {
        if (trade.id) await keep(sb.from('gm_trades').update(row).eq('id', trade.id));
        const id = trade.id || (await keep(sb.from('gm_trades').insert(row).select('id').single())).id;
        t = { ...trade, id };
      } catch { b.disabled = false; return; }
      data.trades = trade.id ? data.trades.map((x) => (x.id === t.id ? t : x)) : [t, ...data.trades];
      trade = NEW_TRADE(me);
      toast('Mock trade saved.', 'good');
      draw();
    },
    new() { trade = NEW_TRADE(me); draw(); },
    open(id) { trade = structuredClone(data.trades.find((t) => t.id === Number(id))); draw(); window.scrollTo(0, 0); },
    sign(id) {
      const pid = Number(id);
      if (current !== 'sign') {
        if (!inPlan(pid)) plan.signings.push(newSigning(pid));
        location.hash = '#/org/office/sign';
        return;
      }
      if (inPlan(pid)) plan.signings = plan.signings.filter((s) => s.player !== pid);
      else plan.signings.push(newSigning(pid));
      redrawPlan();
    },
    years(y, b) { plan.signings.find((s) => s.player === Number(b.dataset.player)).years = Number(y); redrawPlan(); },
    poolpos(p) { pool.pos = pool.pos.includes(p) ? pool.pos.filter((x) => x !== p) : [...pool.pos, p]; draw(); },
    async saveplan(_, b) {
      b.disabled = true;
      const row = { team_id: me, name: plan.name.trim() || `Plan ${data.plans.length + (plan.id ? 0 : 1)}`, signings: plan.signings };
      let p;
      try {
        if (plan.id) await keep(sb.from('gm_plans').update(row).eq('id', plan.id));
        const id = plan.id || (await keep(sb.from('gm_plans').insert(row).select('id').single())).id;
        p = { id, team: me, name: row.name, signings: row.signings };
      } catch { b.disabled = false; return; }
      data.plans = plan.id ? data.plans.map((x) => (x.id === p.id ? p : x)) : [p, ...data.plans];
      plan = NEW_PLAN(me);
      toast('Plan saved.', 'good');
      draw();
    },
    newplan() { plan = NEW_PLAN(me); draw(); },
    openplan(id) { plan = structuredClone(data.plans.find((p) => p.id === Number(id))); draw(); window.scrollTo(0, 0); },
    async deleteplan(id) {
      try { await keep(sb.from('gm_plans').delete().eq('id', Number(id))); } catch { return; }
      data.plans = data.plans.filter((p) => p.id !== Number(id));
      if (plan.id === Number(id)) plan = NEW_PLAN(me);
      draw();
    },
    async delete(id) {
      try { await keep(sb.from('gm_trades').delete().eq('id', Number(id))); } catch { return; }
      data.trades = data.trades.filter((t) => t.id !== Number(id));
      if (trade.id === Number(id)) trade = NEW_TRADE(me);
      draw();
    },
  };
  root.onclick = (e) => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do](b.dataset.id, b); };
  root.onchange = (e) => {
    if (e.target.dataset.amount) e.target.value = plan.signings.find((s) => s.player === Number(e.target.dataset.amount)).annual;
    const row = e.target.closest('.omax');
    if (row) {
      const price = row.querySelector('[data-max]'), len = row.querySelector('[data-len]');
      const pid = Number(price.dataset.max), annual = Math.round(Number(price.value));
      if (annual >= 1) prices.players[pid] = [annual, Number(len.value)];
      else if (prices.players[pid]) delete prices.players[pid];
      else return;
      savePrices();
      // after a price, wait until they leave the row so they can set the years; a change of years moves the player now
      if (e.target === len) { moved = null; settle(pid); } else moved = pid;
      return;
    }
    if (e.target.dataset.low) {
      // moving one range's start pushes its neighbors so they never overlap
      const r = Number(e.target.dataset.low), { lows } = prices;
      lows[r] = Math.max(r + 1, Math.round(Number(e.target.value)) || lows[r]);
      for (let i = r + 1; i < lows.length; i++) lows[i] = Math.max(lows[i], lows[i - 1] + 1);
      for (let i = r - 1; i > 0; i--) lows[i] = Math.min(lows[i], lows[i + 1] - 1);
      savePrices();
      redrawPlan();
      return;
    }
    const t = data.targets.find((y) => y.player === Number(e.target.dataset.note)); if (t?.timer) saveNote(t);
  };
  root.onsubmit = (e) => e.preventDefault();
  root.oninput = (e) => {
    const x = e.target;
    if (x.dataset.note) {
      const t = data.targets.find((y) => y.player === Number(x.dataset.note));
      t.note = x.value;
      clearTimeout(t.timer);
      t.timer = setTimeout(() => saveNote(t), 600);
    } else if (x.dataset.cash) {
      trade[x.dataset.cash][x.dataset.year] = Math.max(0, Math.round(Number(x.value) || 0));
      refreshTrade();
    } else if (x.dataset.amount) {
      const s = plan.signings.find((y) => y.player === Number(x.dataset.amount));
      s.annual = Math.max(1, Math.round(Number(x.value) || 1));
      root.querySelector(`[data-sign="${s.player}"] .onotes`).innerHTML = offerNote(s);
      refreshPlan();
    } else if (x.id === 'oplanname') {
      plan.name = x.value;
    } else if (x.id === 'opooltext' || x.id === 'opoolsort') {
      pool[x.id === 'opooltext' ? 'text' : 'sort'] = x.value;
      el('opoollist').innerHTML = poolHtml();
      needPoints();
    } else if (x.id === 'opartner') {
      trade = { ...trade, partner: Number(x.value) || null, get: [], cashIn: {} };
      draw();
    } else if (x.form?.id === 'ofilters') {
      find[x.name] = x.type === 'checkbox' ? x.checked : x.value;
      el('oresults').innerHTML = resultsHtml();
      needPoints();
    }
  };
}
