// Texas County Hub — static SPA. No build step; data lives in /data.
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n == null ? '—' : Number(n).toLocaleString('en-US');
const compact = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 2) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const money = m => m == null ? '—' : '$' + (m >= 1000 ? (m / 1000).toFixed(2) + 'B' : m.toFixed(1) + 'M');

async function getJSON(path, fallback = null) {
  try { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw 0; return await r.json(); }
  catch { return fallback; }
}

const S = { counties: [], byFips: {}, bySlug: {}, profiles: {}, results: { rows: [] }, cities: { cities: [] }, disasters: null, federal: null, demo: null, intel: null, geo: null, mode: 'zone', q: '', majorsOnly: false };

// ---------- derived judge / commissioner info ----------
const isJudge = o => /^County Judge/i.test(o);
const isComm = o => /^County Commissioner/i.test(o);
const rowsFor = (fips, test) => S.results.rows.filter(r => r.fips === fips && test(r.office));
const partyOf = s => (String(s || '').match(/\((D|R)\b/) || [])[1] || null;

// One summary per race: winner, incumbent, status (flip | hold | open | unopposed | pending)
function raceSummary(list, prevPartyHint = null, reportedWinner = null) {
  if (!list.length) return null;
  const inc = list.find(r => r.type === 'I');
  let win = list.find(r => r.winner);
  let reported = false;
  if (!win && reportedWinner) { win = list.find(r => r.candidate.toLowerCase().includes(reportedWinner.toLowerCase().split(' ').slice(-1)[0].replace(/[^a-z']/g, ''))); reported = !!win; }
  const prev = inc?.party || prevPartyHint;
  let status;
  if (!win) status = 'pending';
  else if (win.uncontested) status = 'unopposed';
  else if (prev && prev !== win.party) status = 'flip';
  else if (prev) status = 'hold';
  else status = 'open';
  return { office: list[0].office, list: [...list].sort((a, b) => b.votes - a.votes), win, inc, status, reported, prev };
}
function judgeRace(c) {
  const p = S.profiles[c.fips];
  return raceSummary(rowsFor(c.fips, isJudge), partyOf(p?.judge?.outgoing), p?.race2026?.winner?.replace(/\s*\(.*$/, ''));
}
function commRaces(c) {
  const by = {};
  rowsFor(c.fips, isComm).forEach(r => (by[r.office] ||= []).push(r));
  return Object.values(by).map(l => raceSummary(l)).sort((a, b) => a.office.localeCompare(b.office));
}
function judgeFor(c) {
  const p = S.profiles[c.fips], r = judgeRace(c), extra = { outgoing: p?.judge?.outgoing, takesOffice: p?.judge?.takesOffice };
  if (r?.win) {
    const how = r.uncontested || r.status === 'unopposed' ? 'Unopposed' : r.reported ? 'Declared victory (reported)' : `${r.win.type === 'I' ? 'Re-elected' : 'Elected'} · ${r.win.pct}%`;
    return { name: r.win.candidate, party: r.win.party, status: `${how}${r.status === 'flip' ? ' · FLIP' : ''}`, ...(r.win.type === 'I' ? {} : extra) };
  }
  if (r?.inc) return { name: r.inc.candidate, party: r.inc.party, status: 'Incumbent on ballot · count pending' };
  if (r) return { name: 'Open seat', party: null, status: r.list.map(x => `${x.candidate} (${x.party})`).join(' vs ') + ' · count pending' };
  if (p?.judge) return p.judge;
  return null;
}
function raceStatus(c) {
  return judgeRace(c)?.status || 'none';
}
function commStatus(c) {
  const rs = commRaces(c);
  if (!rs.length) return 'none';
  if (rs.some(r => r.status === 'flip')) return 'flip';
  if (rs.every(r => r.status === 'pending')) return 'pending';
  return rs.some(r => r.status === 'pending') ? 'partial' : 'decided';
}

// ---------- color modes ----------
const ZONES = ['Panhandle', 'Far West', 'West Texas', 'North Texas', 'East Texas', 'Central Texas', 'Gulf Coast', 'Coastal Bend & South', 'South Texas & Valley'];
const ZONE_COLORS = ['#c8d1d8', '#d9c9a3', '#e3d8bf', '#b9cbe0', '#c9dfae', '#cfc8de', '#a9cfd3', '#e0c4c8', '#dfe8b8'];
const POP_STEPS = [[1e6, '#2b3138', 1], [3e5, '#3f5a1a', 1], [1e5, '#5f8f1f', 1], [3e4, '#8dc63f', 0], [1e4, '#c4e39a', 0], [0, '#e8f2d8', 0]];
const MODES = {
  zone: { label: 'Region (approx.)', color: c => [ZONE_COLORS[ZONES.indexOf(c.zone)] || '#ddd', 0], legend: () => ZONES.map((z, i) => [z, ZONE_COLORS[i]]) },
  pop: { label: 'Population', color: c => { const s = POP_STEPS.find(([t]) => c.population >= t); return [s[1], s[2]]; }, legend: () => [['1M+', '#2b3138'], ['300K+', '#3f5a1a'], ['100K+', '#5f8f1f'], ['30K+', '#8dc63f'], ['10K+', '#c4e39a'], ['<10K', '#e8f2d8']] },
  party: { label: 'Judge party (current / elect)', color: c => { const j = judgeFor(c); return j?.party === 'D' ? ['var(--dem)', 1] : j?.party === 'R' ? ['var(--rep)', 1] : ['var(--unk)', 0]; }, legend: () => [['Democrat', 'var(--dem)'], ['Republican', 'var(--rep)'], ['Not yet loaded', 'var(--unk)']] },
  race: { label: '2026 Judge race', color: c => RACE_COLORS[raceStatus(c)], legend: () => [['Party flip', '#6b5b95'], ['Incumbent party held', '#5f8f1f'], ['Open seat decided', '#8dc63f'], ['Unopposed', '#6c7882'], ['Count pending', '#b58a2b'], ['Not posted to TAC', 'var(--unk)']] },
  comm: { label: '2026 Commissioner races', color: c => ({ flip: ['#6b5b95', 1], decided: ['#5f8f1f', 1], partial: ['#8dc63f', 0], pending: ['#b58a2b', 1], none: ['var(--unk)', 0] }[commStatus(c)]), legend: () => [['Seat flipped', '#6b5b95'], ['All decided', '#5f8f1f'], ['Some decided', '#8dc63f'], ['Count pending', '#b58a2b'], ['Not posted', 'var(--unk)']] },
};
const RACE_COLORS = { flip: ['#6b5b95', 1], hold: ['#5f8f1f', 1], open: ['#8dc63f', 0], unopposed: ['#6c7882', 1], pending: ['#b58a2b', 1], none: ['var(--unk)', 0] };
const STATUS_LABEL = { flip: 'Flip', hold: 'Held', open: 'Open seat', unopposed: 'Unopposed', pending: 'Count pending', none: 'Not posted' };

// ---------- periodic layout ----------
function position(i) {
  if (i === 0) return [1, 1];
  if (i === 1) return [1, 18];
  if (i < 18) { const j = i - 2, row = 2 + Math.floor(j / 8), k = j % 8; return [row, k < 2 ? k + 1 : k + 11]; }
  const j = i - 18; return [4 + Math.floor(j / 18), (j % 18) + 1];
}

function tileInner(c, j) {
  return `<span class="rk"><span>${c.rank}</span></span><span class="sym">${esc(c.symbol)}</span><span class="nm">${esc(c.name)}</span><span class="pp">${j && j.party ? esc(j.name.split(' ').slice(-1)[0]) : j ? 'Open' : compact(c.population)}</span>`;
}

function matches(c) {
  if (S.majorsOnly && !c.major) return false;
  if (!S.q) return true;
  const q = S.q.toLowerCase(), j = judgeFor(c);
  return c.name.toLowerCase().includes(q) || c.symbol.toLowerCase() === q || (j?.name || '').toLowerCase().includes(q) || c.zone.toLowerCase().includes(q);
}

function renderKey(c) {
  const el = $('#keypanel'); if (!el) return;
  const [bg, dark] = MODES[S.mode].color(c), j = judgeFor(c), p = S.profiles[c.fips];
  el.innerHTML = `
    <div class="big" style="background:${bg};${dark ? 'color:#fff' : ''}"><span class="rk">${c.rank} · FIPS ${c.fips}</span><span class="sym">${esc(c.symbol)}</span><span class="nm">${esc(c.name)}</span><span class="pp">${fmt(c.population)}</span></div>
    <div class="info">
      <h2>${esc(c.name)} County</h2>
      <div class="meta">${esc(c.zone)} · ${fmt(c.areaSqMi)} sq mi · ${fmt(c.density)}/sq mi${p?.seat ? ' · Seat: ' + esc(p.seat) : ''}</div>
      <div><b>County Judge:</b> ${j ? `${esc(j.name)} ${j.party ? `<span class="pill ${esc(j.party)}">${esc(j.party)}</span>` : ''} <span class="muted">${esc(j.status || '')}</span>` : '<span class="muted">Not posted to TAC yet</span>'}</div>
      ${(() => { const cr = commRaces(c); return cr.length ? `<div><b>Commissioners:</b> ${cr.map(r => `Pct. ${esc(r.office.match(/\d+/)?.[0] || '?')} ${r.win ? `${esc(r.win.candidate)} <span class="pill ${esc(r.win.party)}">${esc(r.win.party)}</span>${r.status === 'flip' ? ' <b>flip</b>' : ''}` : '<span class="muted">pending</span>'}`).join(' · ')}</div>` : ''; })()}
      ${p ? '<div><span class="pill">Major-county profile</span></div>' : ''}
      <div class="hint">Atomic no. = population rank · Symbol = county · Bottom = judge (if loaded) or population. Click for the county page.</div>
    </div>`;
}

function viewTable() {
  const mode = MODES[S.mode];
  const tiles = S.counties.map((c, i) => {
    const [r, col] = position(i), [bg, dark] = mode.color(c), j = judgeFor(c);
    return `<a class="tile ${c.major ? 'major' : ''} ${matches(c) ? '' : 'dim'} ${dark ? 'dark-text' : ''}" data-fips="${c.fips}" href="#/county/${c.slug}" style="grid-row:${r};grid-column:${col};background:${bg}" title="${esc(c.name)} County — ${fmt(c.population)}">${tileInner(c, j)}</a>`;
  }).join('');
  $('#app').innerHTML = `
    ${controls()}
    <div class="legend" style="margin-bottom:12px">${mode.legend().map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}<span><i style="background:transparent;outline:3px solid var(--lime);outline-offset:-3px"></i>Major-county profile</span></div>
    <div class="ptable" id="ptable"><div class="keypanel" id="keypanel"></div>${tiles}</div>`;
  bindControls(viewTable);
  renderKey(S.counties[0]);
  $('#ptable').addEventListener('mouseover', e => { const t = e.target.closest('.tile'); if (t) renderKey(S.byFips[t.dataset.fips]); });
  $('#ptable').addEventListener('focusin', e => { const t = e.target.closest('.tile'); if (t) renderKey(S.byFips[t.dataset.fips]); });
}

function controls() {
  return `<div class="controls">
    <label class="field">Color by<select id="mode">${Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${k === S.mode ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
    <label class="field">Find county, judge or region<input id="q" type="search" value="${esc(S.q)}" placeholder="e.g. Bexar, Plummer, Panhandle"></label>
    <label class="field" style="flex-direction:row;align-items:center;gap:6px;text-transform:none;letter-spacing:0;font-size:14px;color:var(--ink-2)"><input id="majors" type="checkbox" ${S.majorsOnly ? 'checked' : ''}> Major counties only</label>
  </div>`;
}
function bindControls(rerender) {
  $('#mode').onchange = e => { S.mode = e.target.value; rerender(); };
  $('#q').oninput = e => { S.q = e.target.value; document.querySelectorAll('[data-fips]').forEach(t => t.classList.toggle('dim', !matches(S.byFips[t.dataset.fips]))); };
  $('#majors').onchange = e => { S.majorsOnly = e.target.checked; rerender(); };
}

// ---------- map ----------
async function viewMap() {
  S.geo = S.geo || await getJSON('data/tx-counties.geo.json');
  const mode = MODES[S.mode];
  const lat0 = 31 * Math.PI / 180, k = Math.cos(lat0);
  const proj = ([lon, lat]) => [(lon + 107) * k * 100, (37 - lat) * 100];
  const ring = r => 'M' + r.map(p => proj(p).map(v => v.toFixed(1)).join(',')).join('L') + 'Z';
  const pathOf = g => g.type === 'Polygon' ? g.coordinates.map(ring).join('') : g.coordinates.flatMap(p => p.map(ring)).join('');
  const paths = S.geo.features.map(f => {
    const c = S.byFips[f.id]; if (!c) return '';
    const [bg] = mode.color(c);
    return `<path d="${pathOf(f.geometry)}" fill="${bg}" data-fips="${c.fips}" opacity="${matches(c) ? 1 : .2}"><title>${esc(c.name)}</title></path>`;
  }).join('');
  $('#app').innerHTML = `${controls()}
    <div class="legend" style="margin-bottom:12px">${mode.legend().map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join('')}</div>
    <div class="mapwrap"><svg viewBox="0 0 1100 1100" role="img" aria-label="Map of Texas counties">${paths}</svg><div class="maptip" id="maptip">Hover a county · click to open</div></div>`;
  bindControls(viewMap);
  const svg = $('.mapwrap svg');
  svg.addEventListener('mousemove', e => { const f = e.target.dataset?.fips; if (!f) return; const c = S.byFips[f], j = judgeFor(c); $('#maptip').innerHTML = `<b>${esc(c.name)}</b> · ${fmt(c.population)} · ${j ? esc(j.name) + ' (' + esc(j.party) + ')' : 'judge not loaded'}`; });
  svg.addEventListener('click', e => { const f = e.target.dataset?.fips; if (f) location.hash = '#/county/' + S.byFips[f].slug; });
}

// ---------- results ----------
function raceTable(races, { showCounty = false } = {}) {
  if (!races.length) return '<p class="empty">No races match.</p>';
  return `<div class="tablewrap"><table class="data"><thead><tr>${showCounty ? '<th>County</th>' : ''}<th>Race</th><th>Candidate</th><th>Party</th><th style="text-align:right">Votes</th><th style="text-align:right">%</th><th>Status</th></tr></thead><tbody>${races.map(r => r.list.map((x, i) => {
    const c = S.byFips[x.fips];
    return `<tr class="${x.winner ? 'win' : ''} ${i === 0 ? 'race-start' : ''}">${showCounty ? `<td>${i === 0 ? `<a href="#/county/${c?.slug}">${esc(c?.name)}</a>` : ''}</td>` : ''}<td>${i === 0 ? esc(r.office.replace('County Commissioner ', 'Commissioner ')) : ''}</td><td>${esc(x.candidate)}${x.type === 'I' ? ' <span class="pill">Inc.</span>' : ''}${x.winner ? ' ✓' : ''}</td><td><span class="pill ${esc(x.party)}">${esc(x.party || '—')}</span></td><td class="num">${x.pending ? '—' : fmt(x.votes)}</td><td class="num">${x.pct == null ? '—' : x.pct.toFixed(1) + '%'}</td><td>${i === 0 ? `<span class="st st-${r.status}">${STATUS_LABEL[r.status]}${r.reported ? ' (reported)' : ''}</span>` : ''}</td></tr>`;
  }).join('')).join('')}</tbody></table></div>`;
}

function allRaces(group) {
  const out = [];
  for (const c of S.counties) {
    if (group !== 'comm') { const j = judgeRace(c); if (j) out.push({ ...j, fips: c.fips }); }
    if (group !== 'judge') commRaces(c).forEach(r => out.push({ ...r, fips: c.fips }));
  }
  return out;
}

function viewResults() {
  const st = { group: 'judge', status: '', q: '' };
  const m = S.results._meta || {};
  const judges = allRaces('judge'), comms = allRaces('comm');
  const count = (arr, s) => arr.filter(r => r.status === s).length;
  const flips = [...judges, ...comms].filter(r => r.status === 'flip');
  const draw = () => {
    const races = allRaces(st.group).filter(r => (!st.status || r.status === st.status) && (!st.q || S.byFips[r.fips].name.toLowerCase().includes(st.q) || r.list.some(x => x.candidate.toLowerCase().includes(st.q))))
      .sort((a, b) => S.byFips[a.fips].rank - S.byFips[b.fips].rank || a.office.localeCompare(b.office));
    $('#rtable').innerHTML = raceTable(races, { showCounty: true });
    $('#rcount').textContent = `${races.length} races · ${new Set(races.map(r => r.fips)).size} counties`;
  };
  $('#app').innerHTML = `<h1 class="page">2026 General — County Judge & Commissioners Court</h1>
    <p class="sub">${esc(m.source || '')} <span class="muted">Captured ${esc((m.updated || '').replace('T', ' ').slice(0, 16))}</span></p>
    <div class="grid4">
      <div class="card"><span class="muted">Counties posted to TAC</span><div class="kpi">${m.countiesPosted ?? '—'}<small>/254</small></div><span class="muted">${m.countiesWithVotes ?? '—'} with vote counts</span></div>
      <div class="card"><span class="muted">Judge races</span><div class="kpi">${judges.length}</div><span class="muted">${count(judges, 'unopposed')} unopposed · ${count(judges, 'pending')} pending</span></div>
      <div class="card"><span class="muted">Commissioner races</span><div class="kpi">${comms.length}</div><span class="muted">${count(comms, 'unopposed')} unopposed · ${count(comms, 'pending')} pending</span></div>
      <div class="card"><span class="muted">Party flips so far</span><div class="kpi">${flips.length}</div><span class="muted">${count(judges, 'flip')} judge · ${count(comms, 'flip')} commissioner</span></div>
    </div>
    ${flips.length ? `<h3>Flips</h3><div class="fliplist">${flips.map(r => { const c = S.byFips[r.fips]; return `<a class="flip" href="#/county/${c.slug}"><b>${esc(c.name)}</b> ${esc(r.office.replace('County ', ''))}<br><span class="pill ${esc(r.prev)}">${esc(r.prev)}</span> → <span class="pill ${esc(r.win.party)}">${esc(r.win.party)}</span> ${esc(r.win.candidate)} ${r.win.pct}%</a>`; }).join('')}</div>` : ''}
    ${m.notPosted?.length ? `<p class="muted">Not yet posted to TAC: ${m.notPosted.map(esc).join(', ')}.</p>` : ''}
    <div class="controls" style="margin-top:14px">
      <label class="field">Races<select id="rgroup"><option value="judge">County Judge</option><option value="comm">County Commissioners</option><option value="">Judge + Commissioners</option></select></label>
      <label class="field">Status<select id="rstatus"><option value="">Any</option>${Object.entries(STATUS_LABEL).filter(([k]) => k !== 'none').map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="field">County or candidate<input id="rq" type="search"></label>
      <span class="muted" id="rcount"></span>
    </div>
    <div id="rtable"></div>`;
  $('#rgroup').onchange = e => { st.group = e.target.value; draw(); };
  $('#rstatus').onchange = e => { st.status = e.target.value; draw(); };
  $('#rq').oninput = e => { st.q = e.target.value.toLowerCase(); draw(); };
  draw();
}

// ---------- major cities ----------
const cityCounties = ct => ct.counties.map(n => S.counties.find(c => c.name === n)).filter(Boolean);
function viewCities() {
  const m = S.cities._meta || {};
  $('#app').innerHTML = `<h1 class="page">Major cities</h1><p class="sub">Texas cities over ${fmt(m.threshold || 200000)} people (2020 Census) — ${S.cities.cities.length} cities. ${esc(m.note || '')}</p>
    <div class="citygrid">${S.cities.cities.map((ct, i) => {
      const home = cityCounties(ct)[0], j = home && judgeFor(home);
      return `<a class="card citycard" href="#/city/${ct.slug}"><div class="cityrank">${i + 1}</div><div><h3>${esc(ct.name)}</h3><div class="muted">${fmt(ct.pop2020)} · ${esc(ct.counties.join(', '))}</div>
        <div style="margin-top:6px"><b>Mayor:</b> ${ct.mayor ? esc(ct.mayor) + ' <span class="pill verify">verify</span>' : '<span class="muted">add</span>'}</div>
        <div><b>${esc(home?.name || '')} Co. Judge:</b> ${j ? `${esc(j.name)} ${j.party ? `<span class="pill ${esc(j.party)}">${esc(j.party)}</span>` : ''}` : '—'}</div></div></a>`;
    }).join('')}</div>
    ${m.watchList ? `<p class="muted" style="margin-top:14px">Watch list: ${m.watchList.map(esc).join(', ')} — ${esc(m.watchNote || '')}</p>` : ''}`;
}
function viewCity(slug) {
  const ct = S.cities.cities.find(x => x.slug === slug);
  if (!ct) { $('#app').innerHTML = '<p>City not found. <a href="#/cities">Back to cities</a></p>'; return; }
  const cos = cityCounties(ct);
  $('#app').innerHTML = `<div class="crumbs"><a href="#/cities">Major cities</a> / ${esc(ct.name)}</div>
    <h1 class="page">${esc(ct.name)}</h1><p class="sub">${fmt(ct.pop2020)} residents (2020) · ${esc(ct.government || '')}${ct.council ? ' · Council: ' + esc(ct.council) : ''}</p>
    <div class="grid2">
      <div class="card judge"><span class="muted">Mayor</span><span class="name">${ct.mayor ? esc(ct.mayor) : '—'}</span>${ct.confidence === 'verify' ? '<div><span class="pill verify">verify</span></div>' : ''}</div>
      <div class="card"><span class="muted">Counties the city sits in</span><ul class="plain" style="margin-top:8px">${cos.map(c => { const j = judgeFor(c); return `<li><a href="#/county/${c.slug}"><b>${esc(c.name)} County</b></a> — Judge ${j ? `${esc(j.name)} ${j.party ? `<span class="pill ${esc(j.party)}">${esc(j.party)}</span>` : ''} <span class="muted">${esc(j.status || '')}</span>` : '—'}</li>`; }).join('')}</ul></div>
    </div>
    ${cos.map(c => { const rs = [judgeRace(c), ...commRaces(c)].filter(Boolean).map(r => ({ ...r, fips: c.fips })); return `<h3 style="margin-top:22px">${esc(c.name)} County — 2026 county races</h3>${rs.length ? raceTable(rs) : '<p class="empty">Not posted to TAC yet.</p>'}`; }).join('')}
    <h3 style="margin-top:22px">City elections</h3><p class="empty">City offices and measures are run by the city (mostly May elections) and aren't in the TAC county report. Add them to data/cities.json under "results" from the city secretary or county elections office.</p>`;
}

// ---------- county page ----------
function conf(x) { return x ? `<span class="pill ${esc(x)}">${esc(x)}</span>` : ''; }
function viewCounty(slug) {
  const c = S.bySlug[slug]; if (!c) { $('#app').innerHTML = '<p>County not found. <a href="#/">Back to table</a></p>'; return; }
  const p = S.profiles[c.fips] || null, j = judgeFor(c), [bg, dark] = MODES[S.mode].color(c);
  const rows = S.results.rows.filter(r => r.fips === c.fips);
  const dis = (S.disasters?.byFips?.[c.fips]) || p?.disasters || [];
  const disSrc = S.disasters?.byFips?.[c.fips] ? 'OpenFEMA pipeline' : p?.disasters ? 'Seed — verify' : null;
  const fed = S.federal?.byFips?.[c.fips] || null;
  const demo = S.demo?.byFips?.[c.fips] || null;
  const intelRows = (S.intel?.rows || []).filter(r => r.county_fips === c.fips);
  const contracts = [...(p?.intel?.contracts || []), ...intelRows.map(r => ({ vendor: r.vendor, scope: r.description, status: [r.start, r.end].filter(Boolean).join(' → '), amount: r.amount, source: r.source_url, confidence: 'pipeline' }))];
  const subs = S.federal?.subawards?.[c.fips] || [];

  const tabs = [
    ['overview', 'Overview'], ['election', 'Election'],
    ...(p ? [['priorities', 'Priorities']] : []),
    ['disasters', 'Disasters'], ['federal', 'Federal funds'], ['demographics', 'Demographics'], ['intel', 'Competitive intel'],
  ];
  const panels = {
    overview: `<div class="grid2">
      <div class="card judge"><span class="muted">County Judge</span>${j ? `<span class="name">${esc(j.name)}</span><div>${j.party ? `<span class="pill ${esc(j.party)}">${esc(j.party)}</span>` : ''} <span class="muted">${esc(j.status || '')}</span></div>${j.outgoing ? `<div class="muted">Outgoing: ${esc(j.outgoing)}${j.takesOffice ? ' · takes office ' + esc(j.takesOffice) : ''}</div>` : ''}${j.challenger ? `<div class="muted">Challenger: ${esc(j.challenger)}</div>` : ''}` : '<span class="empty">Not yet loaded. The TAC results pipeline fills this for every county.</span>'}</div>
      <div class="card"><span class="muted">Snapshot</span><div class="stats" style="margin-top:8px"><div class="stat"><b>${fmt(c.population)}</b><span>Population</span></div><div class="stat"><b>#${c.rank}</b><span>of 254</span></div><div class="stat"><b>${fmt(c.areaSqMi)}</b><span>Sq mi</span></div><div class="stat"><b>${dis.length}</b><span>Disaster decl.</span></div></div></div>
      ${(() => { const cr = commRaces(c); return cr.length ? `<div class="card"><span class="muted">2026 Commissioners Court races</span><ul class="plain" style="margin-top:8px">${cr.map(r => `<li><b>${esc(r.office.replace('County Commissioner ', ''))}</b>${r.win ? `${esc(r.win.candidate)} <span class="pill ${esc(r.win.party)}">${esc(r.win.party)}</span> <span class="st st-${r.status}">${STATUS_LABEL[r.status]}</span>` : `<span class="muted">${r.list.map(x => esc(x.candidate) + ' (' + esc(x.party) + ')').join(' vs ')} · pending</span>`}</li>`).join('')}</ul></div>` : ''; })()}
      ${p ? `<div class="card"><span class="muted">Top priorities</span><ul class="plain" style="margin-top:8px">${p.priorities.slice(0, 3).map(x => `<li><b>${esc(x.title)}</b></li>`).join('')}</ul></div>` : ''}
    </div>`,
    election: (() => {
      const r = p?.race2026, jr = judgeRace(c), cr = commRaces(c);
      const ctx = r && (r.primary || r.poll || r.called || r.source) ? `<div class="card" style="margin-bottom:14px"><span class="muted">Race context</span>
        ${r.called ? `<div>${esc(r.called)}. ${conf(r.confidence)}</div>` : ''}${r.primary ? `<div class="muted">Primary: ${esc(r.primary)}</div>` : ''}${r.poll ? `<div class="muted">${esc(r.poll)}</div>` : ''}
        ${r.source ? `<div style="margin-top:6px"><a href="${esc(r.source)}" target="_blank" rel="noopener">News source</a></div>` : ''}</div>` : '';
      const others = {};
      rows.filter(x => !isJudge(x.office) && !isComm(x.office)).forEach(x => (others[x.office] ||= []).push(x));
      const otherRaces = Object.values(others).map(l => ({ ...raceSummary(l), fips: c.fips }));
      return ctx + `<h3>County Judge</h3>${jr ? raceTable([{ ...jr, fips: c.fips }]) : '<p class="empty">Not posted to TAC yet.</p>'}
        <h3 style="margin-top:20px">Commissioners Court</h3>${cr.length ? raceTable(cr.map(x => ({ ...x, fips: c.fips }))) : '<p class="empty">No commissioner races posted.</p>'}
        ${otherRaces.length ? `<h3 style="margin-top:20px">Other county offices</h3>${raceTable(otherRaces)}` : ''}
        <p class="muted" style="margin-top:10px">${esc(S.results._meta?.source || '')} · captured ${esc((S.results._meta?.updated || '').replace('T', ' ').slice(0, 16))}</p>`;
    })(),
    priorities: p ? `<ul class="plain">${p.priorities.map(x => `<li><b>${esc(x.title)} ${conf(x.confidence)}</b>${esc(x.detail)}</li>`).join('')}</ul>` : '',
    disasters: dis.length ? `<p class="muted">Source: ${esc(disSrc)}</p><div class="timeline">${dis.map(d => `<div class="ev"><span class="yr">${esc(d.year)}</span><span class="dr">${esc(d.kind || 'DR')}-${esc(d.dr)}</span><span>${esc(d.title)} <span class="muted">· ${esc(d.type || '')}</span></span></div>`).join('')}</div>` : '<p class="empty">No declarations loaded. Run scripts/fetch-fema.mjs to load every county from OpenFEMA.</p>',
    federal: `<div class="grid2">
      <div class="card"><span class="muted">ARPA State & Local Fiscal Recovery Funds</span><div class="kpi">${money(p?.federal?.arpaSlfrf)}</div>${conf(p?.federal?.confidence)}</div>
      <div class="card"><span class="muted">Federal obligations, place of performance (FY window)</span><div class="kpi">${fed ? money(fed.amount / 1e6) : '—'}</div>${fed ? `<span class="muted">${fed.perCapita ? '$' + fmt(Math.round(fed.perCapita)) + ' per capita · ' : ''}${esc(fed.window || '')}</span>` : '<span class="muted">Run scripts/fetch-usaspending.mjs</span>'}</div>
      </div>${p?.federal?.notes?.length ? `<ul class="plain" style="margin-top:14px">${p.federal.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`,
    demographics: `<div class="grid2"><div class="card"><div class="stats">
      <div class="stat"><b>${fmt(c.population)}</b><span>Population</span></div><div class="stat"><b>${fmt(c.density)}</b><span>Per sq mi</span></div>
      ${demo ? `<div class="stat"><b>$${fmt(demo.medianHHIncome)}</b><span>Median HH income</span></div><div class="stat"><b>${demo.pctHispanic}%</b><span>Hispanic</span></div><div class="stat"><b>${demo.pctWhiteNH}%</b><span>White non-Hisp.</span></div><div class="stat"><b>${demo.pctBlackNH}%</b><span>Black non-Hisp.</span></div><div class="stat"><b>${demo.pctPoverty}%</b><span>Poverty</span></div><div class="stat"><b>$${fmt(demo.medianHomeValue)}</b><span>Median home value</span></div>` : ''}
      </div>${demo ? `<p class="muted">ACS 5-year ${esc(S.demo.vintage)}</p>` : '<p class="muted">Income, race/ethnicity, poverty and housing load from scripts/fetch-acs.mjs (Census ACS 5-year).</p>'}</div></div>`,
    intel: `${contracts.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>Vendor</th><th>Scope</th><th>Status / term</th><th style="text-align:right">Amount</th><th>Basis</th></tr></thead><tbody>${contracts.map(x => `<tr><td><b>${esc(x.vendor)}</b></td><td>${esc(x.scope || '')}</td><td>${esc(x.status || '')}</td><td class="num">${x.amount ? '$' + fmt(x.amount) : '—'}</td><td>${conf(x.confidence)} ${x.source ? `<a href="${esc(x.source)}" target="_blank" rel="noopener">src</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No county-procurement contracts loaded yet. Add rows to data/intel/contracts.csv, then run scripts/build-intel.mjs.</p>'}
      <h3 style="margin-top:20px">Federally funded sub-awards (county as prime recipient, last 2 years)</h3>
      ${subs.length ? `<div class="tablewrap"><table class="data"><thead><tr><th>Sub-recipient</th><th>Description</th><th>Date</th><th style="text-align:right">Amount</th></tr></thead><tbody>${subs.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.desc)}</td><td>${esc(s.date)}</td><td class="num">$${fmt(Math.round(s.amount))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Run scripts/fetch-usaspending.mjs to pull sub-awards from USAspending.</p>'}
      ${p?.intel?.sources ? `<h3 style="margin-top:20px">Sources to monitor</h3><ul class="plain">${p.intel.sources.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}`,
  };

  $('#app').innerHTML = `<div class="crumbs"><a href="#/">Table</a> / ${esc(c.zone)} / ${esc(c.name)}</div>
    <div class="chead"><div class="big" style="background:${bg};${dark ? 'color:#fff' : ''}"><span class="rk">${c.rank}</span><span class="sym">${esc(c.symbol)}</span><span class="pp">${compact(c.population)}</span></div>
      <div><h1 class="page">${esc(c.name)} County</h1><div class="sub" style="margin:0">${p?.seat ? 'Seat: ' + esc(p.seat) + ' · ' : ''}${esc(c.zone)} · FIPS ${c.fips} ${p ? '· <span class="pill">Major-county profile</span>' : ''}</div></div></div>
    <div class="tabs" role="tablist">${tabs.map(([k, l], i) => `<button role="tab" data-tab="${k}" aria-selected="${i === 0}">${l}</button>`).join('')}</div>
    <div id="panel">${panels.overview}</div>`;
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    $('#panel').innerHTML = panels[b.dataset.tab];
  });
}

// ---------- sources ----------
function viewSources() {
  const st = (label, obj, how) => `<tr><td><b>${label}</b></td><td>${obj ? '<span class="pill" style="background:#5f8f1f;color:#fff;border:0">loaded</span>' : '<span class="pill verify">not loaded</span>'}</td><td>${how}</td></tr>`;
  $('#app').innerHTML = `<h1 class="page">Data & sources</h1><p class="sub">${esc(S.profiles._meta?.status || '')}</p>
    <div class="tablewrap"><table class="data"><thead><tr><th>Dataset</th><th>Status</th><th>Source / pipeline</th></tr></thead><tbody>
      ${st('Counties (254) & population', S.counties.length, 'Census county estimates CSV → scripts/build-base.mjs')}
      ${st('County shapes', true, 'US county GeoJSON (FIPS) filtered to Texas')}
      ${st('Election results', S.results._meta?.countiesPosted, 'TAC County Information Program — General Election Results (unofficial) → scripts/fetch-tac-results.mjs. Fallback: Texas SOS electionresults.sos.state.tx.us')}
      ${st('Disaster declarations', S.disasters, 'OpenFEMA DisasterDeclarationsSummaries v2 → scripts/fetch-fema.mjs')}
      ${st('Federal spending & sub-awards', S.federal, 'USAspending.gov API → scripts/fetch-usaspending.mjs')}
      ${st('Demographics (ACS)', S.demo, 'Census ACS 5-year API → scripts/fetch-acs.mjs')}
      ${st('County procurement intel', S.intel?.rows?.length, 'data/intel/contracts.csv (purchasing portals, court orders) → scripts/build-intel.mjs')}
    </tbody></table></div>`;
}

// ---------- router ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [view, arg] = h.split('/');
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === (view || 'table') || (view === 'county' && a.dataset.nav === 'table') || (view === 'city' && a.dataset.nav === 'cities')));
  ({ '': viewTable, table: viewTable, map: viewMap, results: viewResults, cities: viewCities, sources: viewSources, county: () => viewCounty(arg), city: () => viewCity(arg) }[view] || viewTable)();
  if (view === 'county' || view === 'city') window.scrollTo(0, 0);
}

(async function init() {
  const [base, profiles, results, cities, disasters, federal, demo, intel] = await Promise.all([
    getJSON('data/counties.json'), getJSON('data/profiles.json', {}), getJSON('data/results/2026-general.json', { rows: [] }), getJSON('data/cities.json', { cities: [] }),
    getJSON('data/disasters.json'), getJSON('data/federal.json'), getJSON('data/demographics.json'), getJSON('data/intel/contracts.json'),
  ]);
  if (!base) { $('#app').innerHTML = '<p>Could not load data/counties.json. Serve the site over HTTP (e.g. <code>npx serve</code>), not file://.</p>'; return; }
  Object.assign(S, { counties: base.counties, profiles, results, cities, disasters, federal, demo, intel });
  S.counties.forEach(c => { S.byFips[c.fips] = c; S.bySlug[c.slug] = c; });
  { const m = results._meta || {}, b = $('#banner'); b.hidden = false; b.textContent = m.countiesPosted ? `Unofficial 2026 results from TAC: ${m.countiesPosted} of 254 counties posted, ${m.countiesWithVotes} with vote counts (captured ${String(m.updated).replace('T', ' ').slice(0, 16)}). Counts update as counties report.` : 'Preliminary build: run the TAC pipeline to load results.'; }
  $('#build-stamp').textContent = 'Data as of ' + (profiles._meta?.asOf || base.generated.slice(0, 10));
  window.addEventListener('hashchange', route);
  route();
})();
