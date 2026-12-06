{
'use strict';
/* ================= stav, úložiště, API ================= */
const $ = (q, el = document) => el.querySelector(q);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem('pz.' + k)); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem('pz.' + k) : localStorage.setItem('pz.' + k, JSON.stringify(v)); } catch {} }
};
let S = null, D = null, mode = 'server', offset = 0, isAdmin = false, mailOn = false;
// API: Node server má /api/…, PHP hosting api.php?r=… (zjistí se při startu)
let API = 'api/';
const api = path => API + path;
let me = LS.get('me');            // {playerId, pin}
let adminPin = LS.get('admin');
const ui = { qr: null, past: false, ev: LS.get('ev') || 0, mxEv: 0, q: '', team: 0, bank: null };
const now = () => new Date(Date.now() + offset);
const P = id => S.players.find(p => p.id === Number(id));
const T = id => S.terms.find(t => t.id === Number(id));
const kc = n => Number(n).toLocaleString('cs-CZ') + ' Kč';
const WD = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'], MO = ['ledna', 'února', 'března', 'dubna', 'května', 'června', 'července', 'srpna', 'září', 'října', 'listopadu', 'prosince'];
const hm = d => d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
const dt = d => `${WD[d.getDay()]} ${d.getDate()}. ${d.getMonth() + 1}. ${hm(d)}`;
const teamNames = ids => (ids || []).map(id => (S.teams.find(t => t.id === id) || {}).name).filter(Boolean).join(', ');

async function init() {
  try {
    let j = null;
    for (const base of ['api/', 'api.php?r=']) {
      try {
        const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(base + 'state', { headers: adminPin ? { 'X-Admin-Pin': adminPin } : {}, signal: ctl.signal });
        const x = await r.json();
        if (x.state && x.state.app === 'prezencka') { j = x; API = base; break; }
      } catch {}
    }
    if (!j) throw 0;
    mode = 'server'; take(j); isAdmin = !!j.admin; if (adminPin && !isAdmin) { adminPin = null; LS.set('admin', null); }
  } catch {
    mode = 'demo'; D = LS.get('demo');
    if (!D || D.app !== 'prezencka') { D = Core.demo(new Date()); me = { playerId: 1001, pin: '1111' }; LS.set('me', me); saveDemo(); }
    isAdmin = !!adminPin && adminPin === D.settings.adminPin;
    S = Core.publicState(D, isAdmin);
    $('#demo').hidden = false;
  }
  if (me && !P(me.playerId)) { me = null; LS.set('me', null); }
  render();
  setInterval(() => { if (mode === 'server' && document.visibilityState === 'visible') refresh(); else render(true); }, 30000);
}
function take(j) { S = j.state; if (j.now) offset = new Date(j.now) - Date.now(); if (j.mail !== undefined) mailOn = !!j.mail; }
function saveDemo() { LS.set('demo', D); }
async function refresh() {
  try { const r = await fetch(api('state'), { headers: adminPin ? { 'X-Admin-Pin': adminPin } : {} }); take(await r.json()); render(true); } catch {}
}
/* asAdmin: akce správce (posílá PIN správce); jinak jedná přihlášený hráč */
async function act(name, payload = {}, asAdmin = false) {
  const auth = asAdmin ? { adminPin } : { playerId: me?.playerId, pin: me?.pin };
  if (mode === 'demo') {
    const draft = JSON.parse(JSON.stringify(D));
    const result = Core.act(draft, name, payload, auth, now());
    D = draft; saveDemo(); S = Core.publicState(D, isAdmin); return result;
  }
  const r = await fetch(api('action'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, payload, auth }) });
  const j = await r.json().catch(() => ({ error: 'Server neodpovídá.' }));
  if (!r.ok) throw new Error(j.error || 'Chyba');
  take(j); return j.result;
}
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); render(); return r; }
  catch (e) { toast(e.message, true); }
}
let tt; function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' err' : ''); clearTimeout(tt); tt = setTimeout(() => t.className = '', bad ? 5000 : 2800); }
function ask(text) {
  const d = $('#dlgAsk'); $('#askText').textContent = text; d.showModal();
  return new Promise(res => { $('#askYes').onclick = () => { d.close(); res(true); }; $('#askNo').onclick = () => { d.close(); res(false); }; });
}

/* ================= QR platba ================= */
function qrSvg(text) {
  try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); }
  catch { return '<p>QR kód nelze vytvořit.</p>'; }
}
function qrBlock({ amount, msg, termId, title, claimed }) {
  const iban = Core.toIban(S.settings.account);
  if (!iban) return `<div class="qr"><p>Správce zatím nenastavil číslo účtu (Správa → Nastavení).</p></div>`;
  const vs = me.playerId, spd = Core.spd({ iban, amount, vs, msg });
  return `<div class="qr"><div class="code" role="img" aria-label="QR kód pro platbu">${qrSvg(spd)}</div><div>
    <p class="muted sm" style="margin:0 0 6px">${esc(title || 'QR platba')} – naskenuj v bankovní aplikaci</p>
    <dl><dt>Částka</dt><dd class="big">${kc(amount)}</dd><dt>Účet</dt><dd>${esc(S.settings.account)}</dd><dt>VS</dt><dd>${vs} <span class="muted sm">(tvoje ID hráče)</span></dd><dt>Zpráva</dt><dd>${esc(msg)}</dd></dl>
    ${termId ? (claimed ? `<p class="muted">Platbu jsi nahlásil(a), čeká na spárování s účtem.</p>` : `<button class="pri" data-act="claim" data-term="${termId}">Zaplatil(a) jsem</button>`) : ''}
  </div></div>`;
}

/* ================= vykreslení ================= */
const VIEWS = { terminy: vTerms, prezencka: vMatrix, hraci: vPlayers, platby: vPay, sprava: vAdmin };
// #sprava-nastaveni = stránka Správa, posunutá na sekci Nastavení
function route() { const h = location.hash.slice(1), base = h.split('-')[0]; return VIEWS[h] ? h : VIEWS[base] ? base : 'terminy'; }
function render(soft) {
  if (!S) return;
  // při automatickém obnovení nepřekresluj, pokud uživatel právě něco vyplňuje
  if (soft && document.activeElement && document.activeElement.closest('form,textarea,input,select') && $('#view').contains(document.activeElement)) return;
  const r = route();
  $('#club').textContent = S.settings.club || 'Prezenčka';
  document.title = (S.settings.club || 'Prezenčka') + ' – docházka';
  for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('on', a.hash === '#' + r);
  const p = me && P(me.playerId);
  $('#who').textContent = p ? `${p.name} · VS ${p.id}` + (isAdmin ? ' · správce' : '') : isAdmin ? 'Správce · vyber hráče' : 'Kdo jsi? Přihlásit';
  const y = scrollY; $('#view').innerHTML = noticeBar() + VIEWS[r](); if (soft) scrollTo(0, y);
}
addEventListener('hashchange', () => {
  render();
  const el = document.getElementById(location.hash.slice(1));
  if (el && !VIEWS[location.hash.slice(1)]) el.scrollIntoView({ block: 'start' }); else scrollTo(0, 0);
});

/* ---------- Upozornění (postup z lavičky) ---------- */
function noticeBar() {
  if (!me || !S.notices) return '';
  const list = S.notices.filter(n => n.playerId === me.playerId && !n.read && n.type === 'promoted' && T(n.termId));
  if (!list.length) return '';
  return list.map(n => { const t = T(n.termId), ev = S.events.find(e => e.id === t.eventId) || {};
    return `<div class="notice" role="alert"><div><b>Postoupil(a) jsi z náhradníků do sestavy!</b><br>${esc(ev.name)} · ${dt(Core.parse(t.start))} <span class="muted sm">(${dt(new Date(n.at))})</span></div>
      <a class="btn" href="#terminy" data-act="goto" data-term="${t.id}">Zobrazit termín</a><button data-act="readn" data-id="${n.id}">Rozumím</button></div>`; }).join('');
}

/* ---------- Termíny ---------- */
function vTerms() {
  const evs = S.events.filter(e => !e.archived);
  if (!S.terms.length) return `<div class="empty"><h2>Zatím žádné termíny</h2><p>Správce je vytvoří v sekci <a href="#sprava">Správa</a>: nejdřív akci (např. Hokej Úvoz), pak řadu termínů.</p></div>`;
  const n = now(), list = S.terms.filter(t => (!ui.ev || t.eventId === ui.ev) && evs.some(e => e.id === t.eventId));
  const up = list.filter(t => Core.parse(t.start) > n);
  const past = list.filter(t => Core.parse(t.start) <= n).reverse();
  const p = me && P(me.playerId);
  const bal = p ? Core.balance(S, p.id, n) : 0;
  return `<div class="bar">
    <button class="chip ${!ui.ev ? 'on' : ''}" data-act="ev" data-id="0">Všechny akce</button>
    ${evs.map(e => `<button class="chip ${ui.ev === e.id ? 'on' : ''}" data-act="ev" data-id="${e.id}">${esc(e.name)}</button>`).join('')}
    ${p && bal > 0 ? `<a href="#platby" style="margin-left:auto">K zaplacení: <b>${kc(bal)}</b></a>` : ''}
  </div>
  ${up.length ? up.slice(0, 8).map(termCard).join('') : `<div class="empty">Žádné nadcházející termíny.</div>`}
  ${past.length ? `<div class="bar"><button data-act="past">${ui.past ? 'Skrýt odehrané' : `Zobrazit odehrané (${past.length})`}</button></div>${ui.past ? past.slice(0, 12).map(termCard).join('') : ''}` : ''}`;
}

function termCard(t) {
  const n = now(), i = Core.termInfo(S, t, n), ev = i.ev, d = i.start;
  const pct = Math.min(100, i.confirmed.length / Math.max(1, i.cap) * 100);
  const phaseTxt = { soon: `Přihlašování od ${dt(i.opens)}`, open: 'Přihlašování otevřeno', past: 'Odehráno', cancelled: 'Zrušeno' }[i.phase];
  const row = (sg, k) => {
    const pl = P(sg.playerId) || { name: '?' }, mine = me && sg.playerId === me.playerId;
    const pay = i.price ? (sg.paid === 'confirmed' ? ['ok', 'zaplaceno'] : sg.paid === 'claimed' ? ['cl', 'odesláno'] : ['no', 'nezapl.']) : null;
    const payEl = !pay || k >= i.cap ? '' : isAdmin ? `<button class="pay ${pay[0]}" data-act="paid" data-sg="${sg.id}" data-v="${sg.paid === 'confirmed' ? '' : '1'}" title="Přepnout platbu">${pay[1]}</button>` : `<span class="pay ${pay[0]}">${pay[1]}</span>`;
    return `<li class="${mine ? 'me' : ''}"><span class="n">${k + 1}</span><span class="nm" title="${esc(teamNames(pl.teamIds))}">${esc(pl.name)}${pl.nick ? ` <span class="muted">(${esc(pl.nick)})</span>` : ''}</span>${payEl}${isAdmin && i.phase !== 'cancelled' ? `<button class="x" data-act="kick" data-term="${t.id}" data-pid="${sg.playerId}" aria-label="Odebrat">✕</button>` : ''}</li>`;
  };
  const subs = i.subs.map((sg, k) => row(sg, i.cap + k)).join('');
  return `<article class="term ${i.phase}" id="t${t.id}">
  <div class="date"><b>${d.getDate()}</b><span>${MO[d.getMonth()]}</span><em>${['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'][d.getDay()]}</em></div>
  <div class="tb">
    <div class="th"><div><h3>${esc(ev.name)}</h3><p>${hm(d)}–${hm(i.end)} · ${esc(ev.place || '')}${i.price ? ' · ' + kc(i.price) : ''}${t.note ? ' · <b>' + esc(t.note) + '</b>' : ''}</p></div><span class="phase ${i.phase}">${phaseTxt}</span></div>
    <div><div class="meter"><i class="${pct >= 100 ? 'full' : ''}" style="width:${pct}%"></i></div>
      <div class="cap"><span><b>${i.confirmed.length}</b> / ${i.cap} hráčů${i.subs.length ? ` · ${i.subs.length} náhradník${i.subs.length > 1 ? 'ů' : ''}` : ''}${Number.isFinite(i.maxSubs) ? ` (max. ${i.maxSubs})` : ''}</span>
      <span>${i.phase === 'open' && ev.cancelHours ? `Odhlášení bez náhrady do ${dt(i.cancelBy)}` : i.phase === 'soon' ? `otevře se za ${Math.ceil((i.opens - n) / 864e5)} d.` : ''}</span></div></div>
    ${mine(t, i)}
    ${i.phase === 'soon' && !i.confirmed.length && !i.declined.length ? '' : `<div class="lists">
      <div><h4>Sestava (kdo dřív přijde, je výš)</h4>${i.confirmed.length ? `<ol class="roster">${i.confirmed.map(row).join('')}</ol>` : '<p class="muted sm">Zatím nikdo.</p>'}</div>
      <div class="bench"><h4>Náhradníci – postoupí automaticky</h4>${subs ? `<ol class="roster">${subs}</ol>` : '<p class="muted sm">Lavička je prázdná.</p>'}</div>
    </div>`}
    ${i.declined.length || i.late.length ? `<p class="sm muted" style="margin:0">${i.declined.length ? 'Nepřijdou: ' + i.declined.map(x => esc((P(x.playerId) || {}).name)).join(', ') : ''}${i.late.length ? ` · Odhlášeni po uzávěrce bez náhrady (platí): ${i.late.map(x => esc((P(x.playerId) || {}).name)).join(', ')}` : ''}</p>` : ''}
    ${isAdmin ? adminTermTools(t, i) : ''}
    ${t.log && t.log.length ? `<details><summary>Historie změn (${t.log.length})</summary><ol class="log" reversed>${t.log.slice().reverse().map(l => `<li>${dt(new Date(l.at))} – ${esc(l.text)}</li>`).join('')}</ol></details>` : ''}
  </div></article>`;
}

function mine(t, i) {
  if (i.phase === 'cancelled') return '';
  if (!me) return i.phase === 'past' ? '' : `<div class="mine"><p>Chceš si zahrát? Nejdřív se vyber ze seznamu hráčů.</p><button class="pri" data-act="identity">Přihlásit se</button></div>`;
  const r = Core.role(S, t, me.playerId, i), past = i.phase === 'past';
  const full = i.confirmed.length >= i.cap, benchFull = full && i.subs.length >= i.maxSubs;
  const btn = (st, label, cls = '') => `<button class="${cls}" data-act="st" data-term="${t.id}" data-st="${st}">${label}</button>`;
  let txt, btns = '', qr = '';
  if (r.role === 'in') {
    txt = past ? `Hrál(a) jsi (č. ${r.pos}).` : `Jsi v sestavě, místo č. ${r.pos}.`;
    if (!past) btns = btn('out', 'Odhlásit se', 'red');
    if (i.price && r.signup.paid !== 'confirmed') {
      btns += `<button class="pri" data-act="qr" data-term="${t.id}">${ui.qr === t.id ? 'Skrýt QR' : 'Zaplatit (QR)'}</button>`;
      if (ui.qr === t.id) qr = qrBlock({ amount: i.price, msg: Core.paymentMsg(S, t), termId: t.id, title: `${i.ev.name} ${Core.short(i.start)}`, claimed: r.signup.paid === 'claimed' });
    } else if (i.price) txt += ' Zaplaceno ✓';
  } else if (r.role === 'sub') {
    txt = past ? 'Byl(a) jsi náhradník, nehrál(a) jsi.' : `Jsi náhradník č. ${r.pos - i.cap}. Jakmile se někdo ze sestavy odhlásí, postoupíš automaticky.`;
    if (!past) btns = btn('out', 'Odhlásit se', 'red');
  } else if (r.signup && r.signup.late) {
    txt = `Odhlásil(a) ses po uzávěrce a nikdo nepostoupil – účast se platí (${kc(i.price)}).`;
    if (!past) btns = btn('in', 'Přece jen přijdu', 'pri');
  } else if (past) return r.role === 'no' ? `<div class="mine"><p>Omluven(a).</p></div>` : '';
  else {
    txt = r.role === 'no' ? 'Máš nahlášeno: nepřijdu.' : i.phase === 'soon' ? `Přihlašování se otevře ${dt(i.opens)} (${i.ev.advanceDays} dní předem).` : benchFull ? 'Sestava i lavička jsou plné.' : full ? 'Sestava je plná – můžeš jít na lavičku náhradníků.' : 'Přijdeš?';
    btns = (i.phase === 'soon' || benchFull ? `<button class="pri" disabled>Přijdu</button>` : btn('in', full ? 'Přihlásit jako náhradník' : 'Přijdu', 'pri')) + (r.role === 'no' ? '' : btn('no', 'Nepřijdu'));
  }
  return `<div class="mine"><p>${txt}</p>${btns}</div>${qr}`;
}

function adminTermTools(t, i) {
  const inIds = new Set(S.signups.filter(x => x.termId === t.id && x.status === 'in').map(x => x.playerId));
  const opts = S.players.filter(p => p.active !== false && !inIds.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  return `<details><summary>Správce: upravit termín</summary><div class="row" style="margin-top:8px">
    <select id="add${t.id}" aria-label="Přidat hráče" style="max-width:260px"><option value="">Přidat hráče…</option>${opts.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
    <button class="sm" data-act="addp" data-term="${t.id}">Přidat</button>
    <label style="display:flex;align-items:center;gap:6px">Kapacita <input id="cap${t.id}" type="number" min="1" value="${t.capacity ?? ''}" placeholder="${i.ev.capacity}" style="width:80px"></label>
    <input id="note${t.id}" value="${esc(t.note || '')}" placeholder="Poznámka k termínu" style="max-width:240px">
    <button class="sm" data-act="saveterm" data-term="${t.id}">Uložit</button>
    <button class="sm red" data-act="cancel" data-term="${t.id}" data-v="${t.cancelled ? '' : '1'}">${t.cancelled ? 'Obnovit termín' : 'Zrušit termín'}</button>
  </div></details>`;
}

/* ---------- Prezenčka (matice docházky) ---------- */
function vMatrix() {
  const evs = S.events; if (!evs.length) return `<div class="empty">Žádné akce.</div>`;
  const ev = evs.find(e => e.id === ui.mxEv) || evs[0]; ui.mxEv = ev.id;
  const n = now();
  const terms = S.terms.filter(t => t.eventId === ev.id && !t.cancelled && Core.termInfo(S, t, n).phase !== 'soon').slice(-14);
  const infos = terms.map(t => Core.termInfo(S, t, n));
  const ids = new Set(S.signups.filter(x => terms.some(t => t.id === x.termId)).map(x => x.playerId));
  const players = S.players.filter(p => ids.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  const cell = (p, t, i) => {
    const r = Core.role(S, t, p.id, i), past = i.phase === 'past';
    if (r.role === 'in' || (r.signup && r.signup.late)) {
      const paid = r.signup.paid === 'confirmed', cls = paid ? 'ok' : past || r.signup.late ? 'due' : 'up';
      const sym = r.signup.late ? '!' : paid ? '✓' : r.signup.paid === 'claimed' ? '?' : '●';
      return isAdmin && i.price ? `<button class="c ${cls}" data-act="paid" data-sg="${r.signup.id}" data-v="${paid ? '' : '1'}" title="${esc(p.name)}: přepnout platbu">${sym}</button>` : `<span class="c ${cls}">${sym}</span>`;
    }
    if (r.role === 'sub') return `<span class="c sub">N</span>`;
    if (r.role === 'no') return `<span class="c no">×</span>`;
    return '';
  };
  const rows = players.map(p => {
    const played = infos.filter((i, k) => i.phase === 'past' && i.confirmed.some(x => x.playerId === p.id)).length;
    const debt = Core.balance(S, p.id, n);
    return `<tr><td>${esc(p.name)} <span class="muted sm">${p.id}</span></td>${terms.map((t, k) => `<td>${cell(p, t, infos[k])}</td>`).join('')}<td class="r">${played}</td><td class="r">${debt ? kc(debt) : '–'}</td></tr>`;
  }).join('');
  const tot = infos.map(i => `<th>${i.confirmed.length}/${i.cap}</th>`).join('');
  return `<h2>Prezenčka</h2>
  <div class="bar">${evs.map(e => `<button class="chip ${e.id === ev.id ? 'on' : ''}" data-act="mxev" data-id="${e.id}">${esc(e.name)}</button>`).join('')}</div>
  <div class="legend"><span><span class="c ok">✓</span> hrál, zaplaceno</span><span><span class="c due">●</span> hrál, nezaplaceno</span><span><span class="c due">?</span> platba odeslána, čeká</span><span><span class="c up">●</span> přihlášen (nadcházející)</span><span><span class="c sub">N</span> náhradník</span><span><span class="c no">×</span> nepřijde</span><span><span class="c due">!</span> pozdní odhlášení, platí</span>${isAdmin ? '<span>Kliknutím na buňku správce potvrdí platbu.</span>' : ''}</div>
  ${players.length ? `<div class="card scroll" style="padding:0"><table class="mx"><thead><tr><th>Hráč · VS</th>${terms.map(t => `<th>${Core.short(Core.parse(t.start))}</th>`).join('')}<th class="r">Odehráno</th><th class="r">K úhradě</th></tr></thead>
  <tbody>${rows}</tbody><tfoot><tr><th>Obsazeno</th>${tot}<th></th><th></th></tr></tfoot></table></div>` : `<div class="empty">Na tuto akci se zatím nikdo nepřihlásil.</div>`}`;
}

/* ---------- Hráči ---------- */
function vPlayers() {
  const n = now(), q = ui.q.toLowerCase();
  const stats = new Map(S.players.map(p => [p.id, { played: 0, last: null }]));
  for (const t of S.terms) { const i = Core.termInfo(S, t, n); if (i.phase !== 'past') continue; for (const sg of i.confirmed) { const st = stats.get(sg.playerId); if (st) { st.played++; if (!st.last || i.start > st.last) st.last = i.start; } } }
  const list = S.players.filter(p => (!q || (p.name + ' ' + p.nick + ' ' + p.id).toLowerCase().includes(q)) && (!ui.team || p.teamIds.includes(ui.team))).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  return `<h2>Hráči <span class="muted" style="font-size:20px">${S.players.length}</span></h2>
  <p class="muted">Aplikace si pamatuje všechny hráče, kteří se kdy zaregistrovali. ID hráče je zároveň variabilní symbol pro platby.</p>
  <div class="bar"><input id="pq" type="search" placeholder="Hledat jméno nebo VS" value="${esc(ui.q)}" style="max-width:280px">
    <select id="pteam" style="max-width:200px"><option value="0">Všechny týmy</option>${S.teams.map(t => `<option value="${t.id}" ${ui.team === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
    <button class="pri" data-act="register" style="margin-left:auto">Nový hráč</button></div>
  <div class="card" style="padding:0 0 4px"><table class="stack"><thead><tr><th>VS</th><th>Jméno</th><th>Tým</th><th class="r">Odehráno</th><th>Naposledy</th><th class="r">K úhradě</th>${isAdmin ? '<th>Kontakt</th><th class="r">Kredit</th><th></th>' : ''}</tr></thead><tbody>
  ${list.map(p => { const st = stats.get(p.id), debt = Core.balance(S, p.id, n); return `<tr${p.active === false ? ' class="muted"' : ''}><td>${p.id}</td><td><b>${esc(p.name)}</b>${p.nick ? ` (${esc(p.nick)})` : ''}${p.active === false ? ' · neaktivní' : ''}</td><td>${esc(teamNames(p.teamIds))}</td><td class="r">${st.played}</td><td>${st.last ? Core.short(st.last) + st.last.getFullYear() : '–'}</td><td class="r">${debt ? kc(debt) : '–'}</td>${isAdmin ? `<td>${esc(p.email || '')} ${esc(p.phone || '')}</td><td class="r">${p.credit ? kc(p.credit) : ''}</td><td><button class="sm" data-act="editp" data-pid="${p.id}">Upravit</button></td>` : ''}</tr>`; }).join('') || '<tr><td colspan="9" class="muted">Nikdo neodpovídá hledání.</td></tr>'}
  </tbody></table></div>`;
}

/* ---------- Platby ---------- */
function vPay() {
  const n = now(); let h = '<h2>Platby</h2>';
  const p = me && P(me.playerId);
  if (p) {
    const dues = Core.dues(S, p.id, n), open = dues.filter(d => !d.paid), bal = open.reduce((a, d) => a + d.amount, 0);
    h += `<div class="card"><div class="stat"><div><small>K zaplacení</small><span class="big">${kc(bal)}</span></div><div><small>Kredit (přeplatek)</small><span class="big">${kc(p.credit || 0)}</span></div><div><small>Variabilní symbol</small><span class="big">${p.id}</span></div></div>
    ${bal > 0 ? qrBlock({ amount: bal, msg: C_msgAll(p), title: `Vše najednou (${open.length} termín${open.length > 1 ? 'y' : ''})` }) : '<p>Nic nedlužíš. Díky!</p>'}
    <p class="muted sm">Platby se párují podle variabilního symbolu. Přeplatek se uloží jako kredit a automaticky pokryje další termíny.</p></div>
    <form class="card" data-form="setMyNotify" id="upozorneni"><h3 style="margin-bottom:8px">Upozornění</h3>
      <p class="muted sm" style="margin:0 0 10px">Když se někdo ze sestavy odhlásí a ty postoupíš z lavičky, uvidíš to tady v aplikaci${mode === 'server' ? ' a dostaneš e-mail' : ''}.${p.hasEmail ? ' E-mail máš vyplněný.' : ' Zatím nemáš vyplněný e-mail.'}</p>
      <div class="row"><input name="email" type="email" autocomplete="email" placeholder="${p.hasEmail ? 'změnit e-mail' : 'tvůj@email.cz'}" style="max-width:280px" aria-label="E-mail">
      <label class="chk"><input type="checkbox" name="notify" ${p.notify !== false ? 'checked' : ''}>Posílat e-mail</label><button class="pri">Uložit</button></div></form>
    <h3 style="margin:20px 0 10px">Moje termíny</h3>
    <div class="card" style="padding:0 0 4px"><table class="stack"><thead><tr><th>Termín</th><th>Akce</th><th class="r">Částka</th><th>Stav</th><th></th></tr></thead><tbody>
    ${dues.slice().reverse().map(d => `<tr><td>${dt(d.info.start)}</td><td>${esc(d.info.ev.name)}${d.late ? ' · pozdní odhlášení' : ''}</td><td class="r">${kc(d.amount)}</td><td>${d.paid ? `<span class="pay ok">zaplaceno${d.signup.paidVia === 'credit' ? ' z kreditu' : d.signup.paidVia === 'bank' ? ' (banka)' : ''}</span>` : d.signup.paid === 'claimed' ? '<span class="pay cl">odesláno, čeká</span>' : '<span class="pay no">nezaplaceno</span>'}</td>
    <td>${!d.paid && d.signup.paid !== 'claimed' ? `<button class="sm" data-act="claim" data-term="${d.term.id}">Zaplatil(a) jsem</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Zatím žádná účast.</td></tr>'}
    </tbody></table></div>`;
  } else h += `<div class="mine"><p>Přihlas se, uvidíš svůj QR kód a historii plateb.</p><button class="pri" data-act="identity">Přihlásit se</button></div>`;
  if (isAdmin) {
    const claimed = S.signups.filter(x => x.paid === 'claimed');
    const debtors = S.players.map(x => ({ p: x, d: Core.balance(S, x.id, n) })).filter(x => x.d > 0).sort((a, b) => b.d - a.d);
    h += `<h3 style="margin:28px 0 10px">Správce: nahlášené platby ke kontrole (${claimed.length})</h3>
    <div class="card" style="padding:0 0 4px"><table class="stack"><thead><tr><th>Hráč</th><th>VS</th><th>Termín</th><th>Nahlášeno</th><th></th></tr></thead><tbody>
    ${claimed.map(sg => { const t = T(sg.termId), pl = P(sg.playerId) || {}; return `<tr><td>${esc(pl.name)}</td><td>${pl.id}</td><td>${t ? dt(Core.parse(t.start)) : ''}</td><td>${sg.paidAt ? dt(new Date(sg.paidAt)) : ''}</td><td><button class="sm pri" data-act="paid" data-sg="${sg.id}" data-v="1">Potvrdit</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">Nic nečeká.</td></tr>'}
    </tbody></table></div>
    <h3 style="margin:28px 0 10px">Dlužníci</h3>
    <div class="card" style="padding:0 0 4px"><table><thead><tr><th>Hráč</th><th>VS</th><th class="r">Dluh</th></tr></thead><tbody>
    ${debtors.map(x => `<tr><td>${esc(x.p.name)}</td><td>${x.p.id}</td><td class="r">${kc(x.d)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nikdo nedluží.</td></tr>'}
    </tbody></table></div>
    <p><button data-act="copydebt">Kopírovat seznam dlužníků</button></p>`;
  }
  return h;
}
const C_msgAll = p => Core.ascii(`${S.settings.club} ${p.name}`).slice(0, 60);

/* ---------- Správa ---------- */
function vAdmin() {
  if (!isAdmin) return `<h2>Správa</h2><form class="card" data-form="adminLogin" style="max-width:380px;display:grid;gap:12px">
    <label>PIN správce<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" required></label>
    <button class="pri">Přihlásit jako správce</button></form>`;
  const st = S.settings, today = Core.fmt(now()).slice(0, 10);
  const teamChecks = (sel = [], name = 'teamIds[]') => S.teams.map(t => `<label class="chk"><input type="checkbox" name="${name}" value="${t.id}" ${sel.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('') || '<span class="muted sm">Nejdřív vytvoř týmy.</span>';
  const evForm = (e = {}) => `<form class="card" data-form="saveEvent" data-admin="1"><input type="hidden" name="id" value="${e.id || ''}">
    <h3 style="margin-bottom:12px">${e.id ? esc(e.name) : 'Nová akce'}</h3>
    <div class="grid">
      <label>Název<input name="name" value="${esc(e.name || '')}" placeholder="Hokej Úvoz" required></label>
      <label>Místo<input name="place" value="${esc(e.place || '')}" placeholder="Zimní stadion Úvoz"></label>
      <label>Kapacita hráčů<input name="capacity" type="number" min="1" value="${e.capacity ?? 20}"></label>
      <label>Max. náhradníků (0 = bez omezení)<input name="maxSubs" type="number" min="0" value="${e.maxSubs ?? 5}"></label>
      <label>Přihlašování dní předem<input name="advanceDays" type="number" min="0" value="${e.advanceDays ?? 6}"></label>
      <label>Uzávěrka odhlášení (hodin před)<input name="cancelHours" type="number" min="0" value="${e.cancelHours ?? 24}"></label>
      <label>Cena za osobu (Kč)<input name="price" type="number" min="0" value="${e.price ?? 275}"></label>
      <label>Začátek<input name="time" type="time" value="${e.time || '19:30'}"></label>
      <label>Délka (min)<input name="duration" type="number" min="15" step="5" value="${e.duration ?? 60}"></label>
      <div class="full"><p class="muted sm" style="margin:0 0 4px">Mohou se hlásit týmy (nic nezaškrtnuto = všichni):</p><div class="teams">${teamChecks(e.teamIds)}</div></div>
      ${e.id ? `<label class="chk"><input type="checkbox" name="archived" ${e.archived ? 'checked' : ''}>Archivovat (skrýt z termínů)</label>` : ''}
      <div class="full"><button class="pri">${e.id ? 'Uložit akci' : 'Vytvořit akci'}</button></div>
    </div></form>`;
  const upcoming = S.terms.filter(t => Core.parse(t.start) > now());
  return `<h2>Správa</h2>
  <div class="bar"><a href="#sprava-akce">Akce</a> · <a href="#sprava-terminy">Termíny</a> · <a href="#sprava-tymy">Týmy</a> · <a href="#sprava-banka">Párování plateb</a> · <a href="#sprava-nastaveni">Nastavení</a><button style="margin-left:auto" data-act="adminLogout">Odhlásit správce</button></div>
  ${st.defaultAdminPin ? `<div class="notice warn" role="alert"><div><b>Změň PIN správce.</b> Pořád platí výchozí 1234, takže by se do správy dostal kdokoli.</div><a class="btn" href="#sprava-nastaveni">Do nastavení</a></div>` : ''}
  <h3 id="sprava-akce" style="margin:18px 0 10px">Akce</h3>
  ${S.events.map(evForm).join('')}
  ${S.events.length ? `<details class="card"><summary><b>+ Přidat další akci</b></summary>${evForm()}</details>` : `<p class="muted">Zatím tu není žádná akce. Začni vytvořením první (např. Hokej Úvoz), pak jí přidáš termíny.</p>${evForm()}`}

  <h3 id="sprava-terminy" style="margin:28px 0 10px">Termíny</h3>
  <form class="card" data-form="addTerms" data-admin="1"><div class="grid">
    <label>Akce<select name="eventId">${S.events.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
    <label>První termín<input name="from" type="date" value="${today}" required></label>
    <label>Čas (prázdné = podle akce)<input name="time" type="time"></label>
    <label>Počet termínů<input name="count" type="number" min="1" max="60" value="10"></label>
    <label>Opakovat každých (dní)<input name="every" type="number" min="1" value="7"></label>
    <div><button class="pri">Vytvořit termíny</button></div></div></form>
  <div class="card" style="padding:0 0 4px"><table class="stack"><thead><tr><th>Termín</th><th>Akce</th><th class="r">Přihlášeno</th><th>Stav</th><th></th></tr></thead><tbody>
  ${upcoming.map(t => { const i = Core.termInfo(S, t, now()); return `<tr><td>${dt(i.start)}</td><td>${esc(i.ev.name)}</td><td class="r">${i.confirmed.length}/${i.cap} + ${i.subs.length}</td><td>${{ soon: 'čeká na otevření', open: 'otevřeno', cancelled: 'zrušeno', past: '' }[i.phase]}</td>
  <td class="row"><a class="sm" href="#terminy" data-act="goto" data-term="${t.id}">Detail</a><button class="sm red" data-act="delterm" data-term="${t.id}">Smazat</button></td></tr>`; }).join('') || '<tr><td colspan="5" class="muted">Žádné budoucí termíny.</td></tr>'}
  </tbody></table></div>

  <h3 id="sprava-tymy" style="margin:28px 0 10px">Týmy</h3>
  <div class="card">${S.teams.map(t => `<form class="row" data-form="saveTeam" data-admin="1" style="margin-bottom:8px"><input type="hidden" name="id" value="${t.id}"><input name="name" value="${esc(t.name)}" style="max-width:260px" aria-label="Název týmu"><button class="sm">Přejmenovat</button><button type="button" class="sm red" data-act="delteam" data-id="${t.id}">Smazat</button><span class="muted sm">${S.players.filter(p => p.teamIds.includes(t.id)).length} hráčů</span></form>`).join('')}
    <form class="row" data-form="saveTeam" data-admin="1"><input name="name" placeholder="Nový tým" style="max-width:260px" required aria-label="Nový tým"><button class="sm pri">Přidat tým</button></form></div>

  <h3 id="sprava-banka" style="margin:28px 0 10px">Párování plateb z banky</h3>
  <form class="card" data-form="bankImport" data-admin="1" style="display:grid;gap:10px">
    <p class="muted sm" style="margin:0">Vlož řádky z výpisu ve tvaru <code>datum;částka;VS;poznámka</code> (CSV z internetového bankovnictví). Platba se přičte hráči s ID = VS a automaticky uhradí jeho nejstarší nezaplacené termíny; přebytek zůstane jako kredit. Stejný řádek se nezapočte dvakrát.</p>
    <textarea name="text" placeholder="04.12.2026;275,00;1003;Hokej Uvoz 10.12.&#10;05.12.2026;550;1007;"></textarea>
    <div><button class="pri">Spárovat platby</button></div>
    ${ui.bank ? `<p><b>Výsledek:</b> nových plateb ${ui.bank.added}, uhrazených termínů ${ui.bank.paidTerms}, duplicit ${ui.bank.duplicate}, neplatných řádků ${ui.bank.bad}${ui.bank.unknown.length ? `, neznámý VS: ${esc(ui.bank.unknown.join(', '))}` : ''}.</p>` : ''}
  </form>
  ${S.payments.length ? `<details class="card"><summary>Importované platby (${S.payments.length})</summary><table><thead><tr><th>Datum</th><th>VS</th><th class="r">Částka</th><th>Hráč</th></tr></thead><tbody>${S.payments.slice().reverse().slice(0, 100).map(x => `<tr><td>${esc(x.date)}</td><td>${esc(x.vs)}</td><td class="r">${kc(x.amount)}</td><td>${x.unmatched ? '<span class="pay no">nespárováno</span>' : esc((P(x.vs) || {}).name)}</td></tr>`).join('')}</tbody></table></details>` : ''}

  <h3 id="sprava-nastaveni" style="margin:28px 0 10px">Nastavení</h3>
  <form class="card" data-form="saveSettings" data-admin="1"><div class="grid">
    <label>Název skupiny<input name="club" value="${esc(st.club)}"></label>
    <label>Číslo účtu pro platby<input name="account" value="${esc(st.account)}" placeholder="123456789/0100 nebo CZ…"></label>
    <label>Zpráva pro příjemce<input name="msg" value="${esc(st.msg)}" placeholder="{akce} {datum}"></label>
    <label>Nový PIN správce<input name="newAdminPin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="ponechat"></label>
    <label class="chk"><input type="checkbox" name="selfRegister" ${st.selfRegister ? 'checked' : ''}>Hráči se mohou registrovat sami</label>
    <div><button class="pri">Uložit nastavení</button></div></div>
    ${st.account ? `<p class="muted sm">IBAN pro QR: ${esc(Core.toIban(st.account) || 'neplatné číslo účtu')}</p>` : ''}</form>
  <form class="card" data-form="testMail"><h3 style="margin-bottom:8px">E-mailová upozornění</h3>
    <p class="sm" style="margin:0 0 10px">${mode === 'demo' ? 'V ukázkovém režimu se e-maily neposílají, upozornění se zobrazí jen v aplikaci.' : mailOn ? '<span class="pay ok">zapnutá</span> Náhradník dostane e-mail, jakmile postoupí do sestavy.' : (API.startsWith('api.php') ? '<span class="pay no">vypnutá</span> V souboru config.php na hostingu doplň mail_from (případně smtp_…), viz NAVOD.txt.' : '<span class="pay no">vypnutá</span> Na serveru chybí proměnné SMTP_HOST, SMTP_USER, SMTP_PASS a MAIL_FROM (viz README).') + ' Upozornění se zatím ukazují jen v aplikaci.'}</p>
    ${mode === 'server' && mailOn ? '<div class="row"><input name="to" type="email" placeholder="kam poslat zkušební e-mail" style="max-width:280px" required aria-label="Adresa pro test"><button>Poslat zkušební e-mail</button></div>' : ''}
    ${S.notices && S.notices.length ? `<details style="margin-top:10px"><summary>Odeslaná upozornění (${S.notices.length})</summary><table><thead><tr><th>Kdy</th><th>Hráč</th><th>Termín</th><th>E-mail</th></tr></thead><tbody>${S.notices.slice().reverse().slice(0, 50).map(n => { const t = T(n.termId); return `<tr><td>${dt(new Date(n.at))}</td><td>${esc((P(n.playerId) || {}).name)}</td><td>${t ? dt(Core.parse(t.start)) : '–'}</td><td>${{ sent: 'odesláno', error: 'chyba', skipped: 'bez e-mailu' }[n.mail] || (mode === 'demo' ? '–' : 'čeká')}</td></tr>`; }).join('')}</tbody></table></details>` : ''}
  </form>
  <div class="card row"><button data-act="backup">Kopírovat zálohu dat (JSON)</button>${mode === 'demo' ? '<button class="red" data-act="resetdemo">Obnovit ukázková data</button>' : ''}</div>`;
}

/* ================= dialogy: identita a hráč ================= */
function openIdentity(tab = 'login') {
  const d = $('#dlgId'), body = $('#dlgIdBody');
  const players = S.players.filter(p => p.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  let sel = me ? me.playerId : null;
  const draw = (q = '') => {
    if (tab === 'login') body.innerHTML = `<h3>Kdo jsi?</h3>
      <input id="idq" type="search" placeholder="Hledej své jméno" value="${esc(q)}" autocomplete="off">
      <div class="plist">${players.filter(p => p.name.toLowerCase().includes(q.toLowerCase())).map(p => `<button type="button" data-pick="${p.id}" class="${sel === p.id ? 'on' : ''}"><span>${esc(p.name)}</span><span class="muted">${esc(teamNames(p.teamIds))} · ${p.id}</span></button>`).join('') || '<p class="muted" style="padding:10px">Nenalezeno – zaregistruj se.</p>'}</div>
      <label>PIN<input id="idpin" type="password" inputmode="numeric" autocomplete="current-password" placeholder="4–6 číslic"></label>
      <div class="row"><button class="pri" id="idgo">Přihlásit</button><button type="button" id="idreg">Jsem tu poprvé</button>${me ? '<button type="button" class="red" id="idout">Odhlásit</button>' : ''}<button type="button" id="idx">Zavřít</button></div>`;
    else body.innerHTML = `<h3>Registrace nového hráče</h3><form id="regf" style="display:grid;gap:10px;padding:0">
      <label>Jméno a příjmení<input name="name" required autocomplete="name"></label>
      <label>Přezdívka<input name="nick"></label>
      <div class="grid" style="grid-template-columns:1fr 1fr"><label>E-mail<input name="email" type="email" autocomplete="email"></label><label>Telefon<input name="phone" type="tel" autocomplete="tel"></label></div>
      <label class="chk"><input type="checkbox" name="notify" checked>Poslat e-mail, když postoupím z náhradníků do sestavy</label>
      <div><p class="muted sm" style="margin:0 0 4px">Tým</p><div class="teams">${S.teams.map(t => `<label class="chk"><input type="checkbox" name="teamIds[]" value="${t.id}">${esc(t.name)}</label>`).join('')}</div></div>
      <label>Zvol si PIN (4–6 číslic)<input name="pin" type="password" inputmode="numeric" pattern="\\d{4,6}" required autocomplete="new-password"></label>
      <p class="muted sm" style="margin:0">Dostaneš ID hráče, které slouží jako variabilní symbol pro platby.</p>
      <div class="row"><button class="pri">Zaregistrovat</button><button type="button" id="idback">Zpět</button></div></form>`;
  };
  draw(); if (!d.open) d.showModal();
  body.oninput = e => { if (e.target.id === 'idq') { const v = e.target.value; draw(v); const i = $('#idq'); i.focus(); i.setSelectionRange(v.length, v.length); } };
  body.onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.pick) { sel = Number(b.dataset.pick); body.querySelectorAll('[data-pick]').forEach(x => x.classList.toggle('on', x === b)); $('#idpin').focus(); }
    else if (b.id === 'idgo') {
      if (!sel) return toast('Vyber se ze seznamu.', true);
      const cand = { playerId: sel, pin: $('#idpin').value };
      try { const keep = me; me = cand; try { await act('login', { playerId: sel }); } catch (x) { me = keep; throw x; } LS.set('me', me); d.close(); toast(`Ahoj, ${P(sel).name}!`); render(); } catch (x) { toast(x.message, true); }
    }
    else if (b.id === 'idreg') { tab = 'reg'; draw(); }
    else if (b.id === 'idback') { tab = 'login'; draw(); }
    else if (b.id === 'idout') { me = null; LS.set('me', null); d.close(); render(); }
    else if (b.id === 'idx') d.close();
  };
  body.onsubmit = async e => {
    e.preventDefault(); const f = formData(e.target);
    try { const r = await act('register', f, isAdmin); if (!isAdmin || !me) { me = { playerId: r.id, pin: f.pin }; LS.set('me', me); } d.close(); toast(`Registrace hotová – tvé ID / VS je ${r.id}.`); render(); }
    catch (x) { toast(x.message, true); }
  };
}
function openPlayer(pid) {
  const p = P(pid), f = $('#playerForm');
  f.innerHTML = `<h3>${esc(p.name)} <span class="muted">VS ${p.id}</span></h3><input type="hidden" name="id" value="${p.id}">
    <label>Jméno<input name="name" value="${esc(p.name)}"></label>
    <div class="grid" style="grid-template-columns:1fr 1fr"><label>Přezdívka<input name="nick" value="${esc(p.nick || '')}"></label><label>Telefon<input name="phone" value="${esc(p.phone || '')}"></label></div>
    <label>E-mail<input name="email" value="${esc(p.email || '')}"></label>
    <div class="teams">${S.teams.map(t => `<label class="chk"><input type="checkbox" name="teamIds[]" value="${t.id}" ${p.teamIds.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}</div>
    <div class="grid" style="grid-template-columns:1fr 1fr"><label>Kredit (Kč)<input name="credit" type="number" min="0" value="${p.credit || 0}"></label><label>Nový PIN<input name="pin" inputmode="numeric" placeholder="${p.hasPin ? 'ponechat' : 'bez PINu'}"></label></div>
    <label class="chk"><input type="checkbox" name="active" ${p.active !== false ? 'checked' : ''}>Aktivní hráč</label>
    <label class="chk"><input type="checkbox" name="notify" ${p.notify !== false ? 'checked' : ''}>E-mailová upozornění</label>
    <div class="row"><button class="pri">Uložit</button><button type="button" onclick="this.closest('dialog').close()">Zavřít</button></div>`;
  $('#dlgPlayer').showModal();
}

/* ================= formuláře a kliknutí ================= */
function formData(f) {
  const o = {};
  for (const el of f.elements) {
    if (!el.name) continue;
    if (el.name.endsWith('[]')) { const k = el.name.slice(0, -2); o[k] = o[k] || []; if (el.checked) o[k].push(Number(el.value)); }
    else if (el.type === 'checkbox') o[el.name] = el.checked;
    else o[el.name] = el.value;
  }
  return o;
}
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault(); const name = f.dataset.form, data = formData(f);
  if (name === 'adminLogin') {
    const pin = data.pin; adminPin = pin;
    try { await act('adminLogin', { pin }, true); LS.set('admin', pin); isAdmin = true; if (mode === 'demo') S = Core.publicState(D, true); else await refresh(); toast('Přihlášen jako správce.'); render(); }
    catch (x) { adminPin = null; toast(x.message, true); }
    return;
  }
  if (name === 'savePlayer') {
    if (data.pin === '') delete data.pin;
    return run(() => act('savePlayer', data, true).then(r => { $('#dlgPlayer').close(); return r; }), 'Hráč uložen.');
  }
  if (name === 'setMyNotify') {
    const pl = { playerId: me.playerId, notify: data.notify }; if (data.email) pl.email = data.email;
    return run(() => act('setMyNotify', pl), 'Nastavení upozornění uloženo.');
  }
  if (name === 'testMail') {
    try { const r = await fetch(api('test-mail'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Pin': adminPin }, body: JSON.stringify({ to: data.to }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Chyba'); toast('Zkušební e-mail odeslán.'); } catch (x) { toast(x.message, true); }
    return;
  }
  if (name === 'bankImport') return run(async () => { ui.bank = await act('bankImport', data, true); }, 'Výpis zpracován.');
  if (name === 'addTerms') return run(() => act('addTerms', data, true), r => `Vytvořeno termínů: ${r.created}.`);
  if (name === 'saveSettings' && !data.newAdminPin) delete data.newAdminPin;
  const r = await run(() => act(name, data, f.dataset.admin === '1'), 'Uloženo.');
  if (name === 'saveSettings' && r && data.newAdminPin) { adminPin = data.newAdminPin; LS.set('admin', adminPin); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'pteam') { ui.team = Number(e.target.value); render(); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'pq') { ui.q = e.target.value; const pos = e.target.selectionStart; render(); const i = $('#pq'); i.focus(); i.setSelectionRange(pos, pos); }
});
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const d = b.dataset, tid = Number(d.term);
  switch (d.act) {
    case 'identity': return openIdentity();
    case 'register': return openIdentity('reg');
    case 'ev': ui.ev = Number(d.id); LS.set('ev', ui.ev); return render();
    case 'mxev': ui.mxEv = Number(d.id); return render();
    case 'past': ui.past = !ui.past; return render();
    case 'qr': ui.qr = ui.qr === tid ? null : tid; return render();
    case 'st': {
      if (d.st === 'out' && !(await ask('Opravdu se odhlásit? Pokud za tebe nepostoupí náhradník a je po uzávěrce, účast se platí.'))) return;
      return run(() => act('setStatus', { termId: tid, playerId: me.playerId, status: d.st }), r =>
        d.st === 'in' ? (r.role === 'sub' ? `Jsi na lavičce náhradníků (pořadí ${r.pos}).` : `Jsi v sestavě, místo č. ${r.pos}.`) : r.forfeit ? 'Odhlášeno po uzávěrce bez náhrady – účast se platí.' : d.st === 'no' ? 'Zapsáno: nepřijdeš.' : 'Odhlášeno.');
    }
    case 'claim': return run(() => act('claimPaid', { termId: tid, playerId: me.playerId }), 'Díky! Platba čeká na spárování s účtem.');
    case 'paid': return run(() => act('setPaid', { signupId: Number(d.sg), paid: !!d.v }, true), d.v ? 'Platba potvrzena.' : 'Platba zrušena.');
    case 'kick': if (!(await ask(`Odebrat ${(P(d.pid) || {}).name} z termínu?`))) return; return run(() => act('setStatus', { termId: tid, playerId: Number(d.pid), status: 'out' }, true), 'Odebráno.');
    case 'addp': { const v = $('#add' + tid).value; if (!v) return; return run(() => act('setStatus', { termId: tid, playerId: Number(v), status: 'in' }, true), 'Hráč přidán.'); }
    case 'saveterm': return run(() => act('updateTerm', { id: tid, capacity: $('#cap' + tid).value, note: $('#note' + tid).value }, true), 'Termín uložen.');
    case 'cancel': if (d.v && !(await ask('Zrušit tento termín? Nikdo za něj nebude platit.'))) return; return run(() => act('updateTerm', { id: tid, cancelled: !!d.v }, true), d.v ? 'Termín zrušen.' : 'Termín obnoven.');
    case 'delterm': if (!(await ask('Smazat termín i všechny přihlášky? Zaplacené částky se vrátí hráčům jako kredit.'))) return; return run(() => act('deleteTerm', { id: tid }, true), 'Termín smazán.');
    case 'delteam': if (!(await ask('Smazat tým? Hráči zůstanou, jen bez tohoto týmu.'))) return; return run(() => act('deleteTeam', { id: Number(d.id) }, true), 'Tým smazán.');
    case 'goto': e.preventDefault();
      if (me && S.notices) { const ids = S.notices.filter(n => n.playerId === me.playerId && !n.read && n.termId === tid).map(n => n.id); if (ids.length) act('readNotices', { playerId: me.playerId, ids }).then(() => render()).catch(() => {}); } ui.ev = 0; ui.past = true; location.hash = 'terminy'; setTimeout(() => { const el = $('#t' + tid); if (el) el.scrollIntoView({ block: 'start' }); }, 50); return;
    case 'editp': return openPlayer(Number(d.pid));
    case 'readn': return run(() => act('readNotices', { playerId: me.playerId, ids: [Number(d.id)] }));
    case 'adminLogout': adminPin = null; isAdmin = false; LS.set('admin', null); if (mode === 'demo') S = Core.publicState(D, false); else await refresh(); return render();
    case 'copydebt': {
      const n = now(), txt = S.players.map(p => [p, Core.balance(S, p.id, n)]).filter(x => x[1] > 0).map(([p, d]) => `${p.name}\tVS ${p.id}\t${d} Kč`).join('\n');
      try { await navigator.clipboard.writeText(txt || 'Nikdo nedluží.'); toast('Zkopírováno.'); } catch { toast('Kopírování prohlížeč nepovolil.', true); } return;
    }
    case 'backup': {
      let txt; if (mode === 'demo') txt = JSON.stringify(D, null, 1); else { const r = await fetch(api('backup'), { headers: { 'X-Admin-Pin': adminPin } }); txt = await r.text(); }
      try { await navigator.clipboard.writeText(txt); toast('Záloha zkopírována do schránky.'); } catch { toast('Kopírování prohlížeč nepovolil.', true); } return;
    }
    case 'resetdemo': if (!(await ask('Smazat změny a obnovit ukázková data?'))) return; D = Core.demo(new Date()); saveDemo(); S = Core.publicState(D, isAdmin); me = { playerId: 1001, pin: '1111' }; LS.set('me', me); toast('Ukázková data obnovena.'); return render();
  }
});

init();
}
