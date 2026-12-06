/* Prezenčka – doménová logika sdílená serverem (Node) i prohlížečem (ukázkový režim).
   Stav je jeden JSON objekt; každá akce ho mění a při chybě vyhodí Error s českou zprávou. */
(function (root) {
  'use strict';
  const C = {};
  const pad = n => String(n).padStart(2, '0');
  const err = m => Object.assign(new Error(m), { user: true });
  const byId = (arr, id) => arr.find(x => String(x.id) === String(id));
  const str = (v, max = 120) => String(v ?? '').trim().slice(0, max);
  const num = (v, d = 0) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : d; };

  /* ---------- datum a čas (místní čas, server běží s TZ=Europe/Prague) ---------- */
  C.parse = s => { const [d, t = '00:00'] = String(s).split('T'); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h || 0, mi || 0); };
  C.fmt = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
  C.addDays = (dt, n) => { const x = new Date(dt); x.setDate(x.getDate() + n); return x; };
  C.short = dt => `${dt.getDate()}.${dt.getMonth() + 1}.`;
  C.ascii = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\*/g, '');

  C.empty = () => ({
    app: 'prezencka', v: 1,
    seq: { player: 1000, team: 0, event: 0, term: 0, signup: 0, payment: 0, notice: 0 },
    settings: { club: 'Hokejová parta', account: '', msg: '{akce} {datum}', adminPin: '1234', currency: 'CZK', selfRegister: true },
    teams: [], players: [], events: [], terms: [], signups: [], payments: [], notices: []
  });

  /* ---------- odvozené údaje ---------- */
  C.termInfo = (s, t, now = new Date()) => {
    const ev = byId(s.events, t.eventId) || {};
    const start = C.parse(t.start);
    const opens = C.addDays(start, -(ev.advanceDays ?? 6));
    const cancelBy = new Date(start.getTime() - (ev.cancelHours || 0) * 36e5);
    const cap = t.capacity ?? ev.capacity ?? 0;
    const list = s.signups.filter(x => x.termId === t.id);
    const ins = list.filter(x => x.status === 'in').sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.id - b.id);
    const phase = t.cancelled ? 'cancelled' : now < opens ? 'soon' : now < start ? 'open' : 'past';
    const maxSubs = ev.maxSubs ? ev.maxSubs : Infinity;
    return { ev, start, end: new Date(start.getTime() + (ev.duration || 60) * 6e4), opens, cancelBy, cap, maxSubs, phase, price: ev.price || 0,
      confirmed: ins.slice(0, cap), subs: ins.slice(cap), declined: list.filter(x => x.status === 'no'), late: list.filter(x => x.status !== 'in' && x.late) };
  };

  C.role = (s, t, pid, info = C.termInfo(s, t)) => {
    const i = info.confirmed.findIndex(x => x.playerId === pid);
    if (i >= 0) return { role: 'in', pos: i + 1, signup: info.confirmed[i] };
    const j = info.subs.findIndex(x => x.playerId === pid);
    if (j >= 0) return { role: 'sub', pos: info.cap + j + 1, signup: info.subs[j] };
    const sg = s.signups.find(x => x.termId === t.id && x.playerId === pid);
    return { role: sg ? sg.status : null, signup: sg };
  };

  /* Co hráč dluží: potvrzená účast (v kapacitě) na nezrušeném termínu
     + pozdní odhlášení, za které nepostoupil žádný náhradník (místo propadá). */
  C.dues = (s, pid, now = new Date()) => {
    const out = [];
    for (const t of s.terms) {
      if (t.cancelled) continue;
      const info = C.termInfo(s, t, now);
      const sg = info.confirmed.find(x => x.playerId === pid) || info.late.find(x => x.playerId === pid);
      if (sg && info.price > 0) out.push({ term: t, info, signup: sg, amount: info.price, paid: sg.paid === 'confirmed', late: !!sg.late });
    }
    return out.sort((a, b) => a.info.start - b.info.start);
  };
  C.balance = (s, pid, now) => C.dues(s, pid, now).filter(d => !d.paid).reduce((a, d) => a + d.amount, 0);

  C.paymentMsg = (s, t) => {
    const ev = byId(s.events, t.eventId) || {};
    return C.ascii((s.settings.msg || '{akce} {datum}').replace('{akce}', ev.name || '').replace('{datum}', C.short(C.parse(t.start)))).slice(0, 60);
  };

  /* ---------- QR platba (formát SPD 1.0, Česká bankovní asociace) ---------- */
  C.toIban = acc => {
    const a = String(acc || '').replace(/\s/g, '').toUpperCase();
    if (/^CZ\d{22}$/.test(a)) return a;
    const m = a.match(/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/);
    if (!m) return null;
    const bban = m[3] + (m[1] || '').padStart(6, '0') + m[2].padStart(10, '0');
    const chk = 98n - (BigInt(bban + '123500') % 97n);
    return 'CZ' + String(chk).padStart(2, '0') + bban;
  };
  C.spd = ({ iban, amount, vs, msg, currency = 'CZK' }) =>
    ['SPD*1.0', 'ACC:' + iban, 'AM:' + Number(amount).toFixed(2), 'CC:' + currency, 'X-VS:' + vs, msg ? 'MSG:' + C.ascii(msg).slice(0, 60) : null].filter(Boolean).join('*');

  /* Kredit hráče (přeplatky, platby předem) se automaticky použije na nejstarší nezaplacené termíny. */
  C.settle = (s, pid, now = new Date()) => {
    const p = byId(s.players, pid); if (!p) return;
    for (const d of C.dues(s, pid, now)) {
      if (d.paid || (p.credit || 0) < d.amount) continue;
      p.credit -= d.amount;
      Object.assign(d.signup, { paid: 'confirmed', paidVia: 'credit', paidAmount: d.amount, paidAt: now.toISOString() });
    }
  };
  const settleAll = (s, now) => s.players.forEach(p => (p.credit || 0) > 0 && C.settle(s, p.id, now));

  /* Odstraní PINy a (pro nesprávce) kontakty. */
  C.publicState = (s, admin = false) => {
    const o = JSON.parse(JSON.stringify(s));
    o.settings.hasAdminPin = !!o.settings.adminPin; o.settings.defaultAdminPin = String(o.settings.adminPin) === '1234'; delete o.settings.adminPin;
    o.notices = o.notices || [];
    o.players.forEach(p => { p.hasPin = !!p.pin; p.hasEmail = !!p.email; delete p.pin; if (!admin) { delete p.email; delete p.phone; } });
    if (!admin) o.payments = [];
    return o;
  };

  /* Upozornění: uloží se do stavu; prohlížeč je ukáže hráči, server je navíc pošle e-mailem. */
  const notify = (s, playerId, t, type, now) => {
    s.notices.push({ id: ++s.seq.notice, playerId, termId: t.id, type, at: now.toISOString(), read: false });
    if (s.notices.length > 1000) s.notices.splice(0, s.notices.length - 1000);
  };
  /* Provede změnu (např. navýšení kapacity) a ohlásí každého, kdo díky ní postoupil z lavičky do sestavy. */
  const promoting = (s, now, change) => {
    const live = s.terms.filter(t => !t.cancelled && C.parse(t.start) > now);
    const subs = new Map(live.map(t => [t.id, new Set(C.termInfo(s, t, now).subs.map(x => x.playerId))]));
    const out = change();
    for (const t of live) {
      if (t.cancelled || !s.terms.includes(t)) continue;
      for (const x of C.termInfo(s, t, now).confirmed) if (subs.get(t.id).has(x.playerId)) {
        log(t, now, `${pname(s, x.playerId)} postoupil(a) z náhradníků do sestavy`);
        notify(s, x.playerId, t, 'promoted', now);
      }
    }
    return out;
  };
  const log = (t, now, text) => { (t.log = t.log || []).push({ at: now.toISOString(), text }); if (t.log.length > 200) t.log.shift(); };
  const pname = (s, id) => (byId(s.players, id) || {}).name || ('#' + id);
  const pinOk = p => /^\d{4,6}$/.test(p);

  /* ---------- akce ---------- */
  C.act = (s, name, p = {}, auth = {}, now = new Date()) => {
    if (!s.notices) { s.notices = []; s.seq.notice = 0; }
    const admin = !!auth.adminPin && String(auth.adminPin) === String(s.settings.adminPin);
    const needAdmin = () => { if (!admin) throw err('Tuto akci smí provést jen správce.'); };
    const asPlayer = pid => {
      const pl = byId(s.players, pid); if (!pl) throw err('Hráč neexistuje.');
      if (admin) return pl;
      if (String(auth.playerId) !== String(pid)) throw err('Můžeš měnit jen svou vlastní účast.');
      if (pl.pin && String(pl.pin) !== String(auth.pin)) throw err('Nesprávný PIN.');
      return pl;
    };
    const term = id => { const t = byId(s.terms, id); if (!t) throw err('Termín neexistuje.'); return t; };

    switch (name) {
      case 'login': { asPlayer(p.playerId); return { ok: true }; }
      case 'adminLogin': { if (String(p.pin) !== String(s.settings.adminPin)) throw err('Nesprávný PIN správce.'); return { ok: true }; }

      case 'register': {
        if (!s.settings.selfRegister) needAdmin();
        const nm = str(p.name, 60); if (nm.length < 3) throw err('Vyplň jméno a příjmení.');
        if (s.players.some(x => x.name.toLowerCase() === nm.toLowerCase())) throw err('Hráč s tímto jménem už je registrovaný – vyber se ze seznamu.');
        if (p.pin && !pinOk(String(p.pin))) throw err('PIN musí mít 4–6 číslic.');
        const pl = { id: ++s.seq.player, name: nm, nick: str(p.nick, 30), email: str(p.email, 80), phone: str(p.phone, 30),
          teamIds: (p.teamIds || []).map(Number).filter(id => byId(s.teams, id)), pin: p.pin ? String(p.pin) : '', active: true, credit: 0, notify: p.notify !== false, created: now.toISOString() };
        s.players.push(pl); return { id: pl.id };
      }

      case 'setStatus': {
        const t = term(p.termId), pl = asPlayer(p.playerId), st = p.status;
        if (!['in', 'out', 'no'].includes(st)) throw err('Neplatný stav.');
        const info = C.termInfo(s, t, now);
        if (t.cancelled) throw err('Termín je zrušený.');
        if (!admin) {
          if (info.phase === 'past') throw err('Termín už začal, změny jsou uzavřené.');
          const teams = info.ev.teamIds || [];
          if (st === 'in' && teams.length && !pl.teamIds.some(id => teams.includes(id))) throw err('Na tuto akci se hlásí jen hráči vybraných týmů.');
          if (st === 'in' && info.phase === 'soon') throw err(`Přihlašování se otevře ${info.opens.toLocaleString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}.`);
        }
        let sg = s.signups.find(x => x.termId === t.id && x.playerId === pl.id);
        const was = sg ? sg.status : null;
        if (was === st) return { unchanged: true };
        if (st === 'in' && info.confirmed.length >= info.cap && info.subs.length >= info.maxSubs) throw err(`Sestava i lavička náhradníků (${info.maxSubs}) jsou plné.`);
        const before = new Set(info.confirmed.map(x => x.playerId)), wasIn = before.has(pl.id);
        if (!sg) { sg = { id: ++s.seq.signup, termId: t.id, playerId: pl.id }; s.signups.push(sg); }
        sg.status = st;
        if (st === 'in') { sg.at = now.toISOString(); delete sg.outAt; delete sg.late; }
        else sg.outAt = now.toISOString();
        const after = C.termInfo(s, t, now);
        const promoted = after.confirmed.filter(x => !before.has(x.playerId) && x.playerId !== pl.id);
        // Pozdní odhlášení bez náhrady: místo propadá, hráč platí (pravidlo „domluv si náhradu“).
        const forfeit = st !== 'in' && wasIn && !admin && !promoted.length && now > info.cancelBy && info.price > 0;
        if (st !== 'in') {
          if (forfeit) sg.late = true;
          else {
            delete sg.late;
            if (sg.paid === 'confirmed') { pl.credit = (pl.credit || 0) + (sg.paidAmount || info.price); log(t, now, `${pl.name}: zaplacená částka převedena do kreditu`); }
            delete sg.paid; delete sg.paidVia; delete sg.paidAmount;
          }
        }
        const role = C.role(s, t, pl.id, after);
        log(t, now, st === 'in' ? `${pl.name} se přihlásil(a)${role.role === 'sub' ? ' jako náhradník č. ' + (role.pos - after.cap) : ''}` : (st === 'no' ? `${pl.name}: nepřijde` : `${pl.name} se odhlásil(a)`) + (forfeit ? ' po uzávěrce bez náhrady – platba propadá' : ''));
        for (const x of promoted) { log(t, now, `${pname(s, x.playerId)} postoupil(a) z náhradníků do sestavy`); notify(s, x.playerId, t, 'promoted', now); }
        settleAll(s, now);
        return { role: role.role, pos: role.pos, forfeit };
      }

      case 'readNotices': {
        const pl = asPlayer(p.playerId);
        for (const n of s.notices) if (n.playerId === pl.id && (!p.ids || p.ids.includes(n.id))) n.read = true;
        return { ok: true };
      }

      case 'claimPaid': {
        const t = term(p.termId), pl = asPlayer(p.playerId);
        const r = C.role(s, t, pl.id, C.termInfo(s, t, now));
        if (r.role !== 'in' && !(r.signup && r.signup.late)) throw err('Platí se jen za potvrzenou účast.');
        if (r.signup.paid !== 'confirmed') Object.assign(r.signup, { paid: 'claimed', paidAt: now.toISOString() });
        return { ok: true };
      }
      case 'setPaid': {
        needAdmin(); const sg = byId(s.signups, p.signupId); if (!sg) throw err('Záznam nenalezen.');
        const pl = byId(s.players, sg.playerId), t = term(sg.termId), price = C.termInfo(s, t, now).price;
        if (p.paid) Object.assign(sg, { paid: 'confirmed', paidVia: 'manual', paidAmount: price, paidAt: now.toISOString() });
        else { if (sg.paid === 'confirmed' && sg.paidVia !== 'manual' && pl) pl.credit = (pl.credit || 0) + (sg.paidAmount || price); delete sg.paid; delete sg.paidVia; delete sg.paidAmount; }
        return { ok: true };
      }

      case 'saveTeam': {
        needAdmin(); const nm = str(p.name, 40); if (!nm) throw err('Zadej název týmu.');
        if (p.id) { const tm = byId(s.teams, p.id); if (!tm) throw err('Tým neexistuje.'); tm.name = nm; return { id: tm.id }; }
        const tm = { id: ++s.seq.team, name: nm }; s.teams.push(tm); return { id: tm.id };
      }
      case 'deleteTeam': {
        needAdmin(); const id = Number(p.id);
        s.teams = s.teams.filter(x => x.id !== id);
        s.players.forEach(x => x.teamIds = x.teamIds.filter(t => t !== id));
        s.events.forEach(x => x.teamIds = x.teamIds.filter(t => t !== id));
        return { ok: true };
      }

      case 'savePlayer': {
        needAdmin(); const pl = byId(s.players, p.id); if (!pl) throw err('Hráč neexistuje.');
        if (p.name !== undefined) { const nm = str(p.name, 60); if (nm.length < 3) throw err('Jméno je příliš krátké.'); pl.name = nm; }
        for (const k of ['nick', 'email', 'phone']) if (p[k] !== undefined) pl[k] = str(p[k], 80);
        if (p.teamIds) pl.teamIds = p.teamIds.map(Number).filter(id => byId(s.teams, id));
        if (p.active !== undefined) pl.active = !!p.active;
        if (p.notify !== undefined) pl.notify = !!p.notify;
        if (p.pin !== undefined) { if (p.pin && !pinOk(String(p.pin))) throw err('PIN musí mít 4–6 číslic.'); pl.pin = String(p.pin || ''); }
        if (p.credit !== undefined) { pl.credit = Math.max(0, num(p.credit)); C.settle(s, pl.id, now); }
        return { ok: true };
      }
      case 'setMyNotify': { const pl = asPlayer(p.playerId); pl.notify = !!p.notify; if (p.email !== undefined) pl.email = str(p.email, 80); return { ok: true }; }
      case 'setMyPin': {
        const pl = asPlayer(p.playerId); if (!pinOk(String(p.newPin))) throw err('PIN musí mít 4–6 číslic.');
        pl.pin = String(p.newPin); return { ok: true };
      }

      case 'saveEvent': {
        needAdmin(); const nm = str(p.name, 60); if (!nm) throw err('Zadej název akce.');
        const data = { name: nm, place: str(p.place, 80), capacity: Math.max(1, Math.round(num(p.capacity, 20))),
          maxSubs: Math.max(0, Math.round(num(p.maxSubs, 5))), duration: Math.max(15, Math.round(num(p.duration, 60))),
          advanceDays: Math.max(0, Math.round(num(p.advanceDays, 6))), cancelHours: Math.max(0, num(p.cancelHours, 0)),
          price: Math.max(0, num(p.price, 0)), time: /^\d\d:\d\d$/.test(p.time) ? p.time : '20:00',
          teamIds: (p.teamIds || []).map(Number).filter(id => byId(s.teams, id)), archived: !!p.archived };
        if (p.id) { const ev = byId(s.events, p.id); if (!ev) throw err('Akce neexistuje.'); return promoting(s, now, () => { Object.assign(ev, data); settleAll(s, now); return { id: ev.id }; }); }
        const ev = { id: ++s.seq.event, ...data }; s.events.push(ev); return { id: ev.id };
      }

      case 'addTerms': {
        needAdmin(); const ev = byId(s.events, p.eventId); if (!ev) throw err('Vyber akci.');
        if (!/^\d{4}-\d\d-\d\d$/.test(p.from || '')) throw err('Zadej datum prvního termínu.');
        const time = /^\d\d:\d\d$/.test(p.time) ? p.time : ev.time, count = Math.min(60, Math.max(1, Math.round(num(p.count, 1)))), every = Math.max(1, Math.round(num(p.every, 7)));
        const made = [];
        for (let i = 0; i < count; i++) {
          const start = C.fmt(C.addDays(C.parse(p.from + 'T' + time), i * every));
          if (s.terms.some(t => t.eventId === ev.id && t.start === start)) continue;
          const t = { id: ++s.seq.term, eventId: ev.id, start, capacity: null, note: str(p.note, 140), cancelled: false, log: [] };
          s.terms.push(t); made.push(t.id);
        }
        s.terms.sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : a.id - b.id);
        return { created: made.length };
      }
      case 'updateTerm': {
        needAdmin(); const t = term(p.id);
        return promoting(s, now, () => {
        if (p.capacity !== undefined) t.capacity = p.capacity === '' || p.capacity === null ? null : Math.max(1, Math.round(num(p.capacity)));
        if (p.note !== undefined) t.note = str(p.note, 140);
        if (p.cancelled !== undefined) { t.cancelled = !!p.cancelled; log(t, now, t.cancelled ? 'Termín zrušen správcem' : 'Termín obnoven'); }
        if (p.start && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(p.start)) t.start = p.start;
        settleAll(s, now); return { ok: true };
        });
      }
      case 'deleteTerm': {
        needAdmin(); const t = term(p.id);
        for (const sg of s.signups.filter(x => x.termId === t.id && x.paid === 'confirmed')) { const pl = byId(s.players, sg.playerId); if (pl) pl.credit = (pl.credit || 0) + (sg.paidAmount || 0); }
        s.signups = s.signups.filter(x => x.termId !== t.id); s.terms = s.terms.filter(x => x !== t); return { ok: true };
      }

      case 'saveSettings': {
        needAdmin(); const st = s.settings;
        if (p.club !== undefined) st.club = str(p.club, 60) || st.club;
        if (p.account !== undefined) { const a = str(p.account, 40); if (a && !C.toIban(a)) throw err('Číslo účtu zadej jako 123456789/0800 nebo IBAN CZ…'); st.account = a; }
        if (p.msg !== undefined) st.msg = str(p.msg, 60);
        if (p.selfRegister !== undefined) st.selfRegister = !!p.selfRegister;
        if (p.newAdminPin) { if (!pinOk(String(p.newAdminPin))) throw err('PIN správce musí mít 4–6 číslic.'); st.adminPin = String(p.newAdminPin); }
        return { ok: true };
      }

      /* Import výpisu: každý řádek „datum;částka;VS;poznámka“. Platba se připíše hráči s ID = VS jako kredit a hned se spáruje s nejstaršími nezaplacenými termíny. */
      case 'bankImport': {
        needAdmin(); const rows = String(p.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const res = { added: 0, duplicate: 0, unknown: [], bad: 0, paidTerms: 0 };
        for (const line of rows) {
          const f = (line.includes(';') || line.includes('\t') ? line.split(/;|\t/) : line.split(',')).map(x => x.trim().replace(/^"|"$/g, ''));
          const amount = num((f[1] || '').replace(/\s/g, ''), NaN), vs = (f[2] || '').replace(/\D/g, '');
          if (!(amount > 0) || !vs) { res.bad++; continue; }
          const key = [f[0], amount, vs, f[3] || ''].join('|');
          if (s.payments.some(x => x.key === key)) { res.duplicate++; continue; }
          const pay = { id: ++s.seq.payment, key, date: f[0], amount, vs, note: str(f[3], 80), at: now.toISOString() };
          s.payments.push(pay); res.added++;
          const pl = byId(s.players, vs);
          if (!pl) { res.unknown.push(vs); pay.unmatched = true; continue; }
          const before = s.signups.filter(x => x.playerId === pl.id && x.paid === 'confirmed').length;
          pl.credit = (pl.credit || 0) + amount; C.settle(s, pl.id, now);
          res.paidTerms += s.signups.filter(x => x.playerId === pl.id && x.paid === 'confirmed').length - before;
        }
        return res;
      }
      default: throw err('Neznámá akce: ' + name);
    }
  };

  /* ---------- ukázková data ---------- */
  C.demo = (now = new Date()) => {
    const s = C.empty(); const A = (n, p, a, t) => C.act(s, n, p, a || { adminPin: '1234' }, t || now);
    Object.assign(s.settings, { club: 'Hokejová parta Úvoz', account: '123456789/0800', msg: '{akce} {datum}' });
    A('saveTeam', { name: 'Áčko' }); A('saveTeam', { name: 'Veteráni' }); A('saveTeam', { name: 'Brankáři' });
    const names = ['Jan Novák', 'Petr Svoboda', 'Tomáš Dvořák', 'Martin Černý', 'Jakub Procházka', 'Lukáš Kučera', 'Ondřej Veselý', 'David Horák', 'Michal Němec', 'Pavel Marek', 'Filip Pokorný', 'Vojtěch Pospíšil', 'Adam Hájek', 'Jiří Král', 'Marek Jelínek', 'Radek Růžička', 'Karel Beneš', 'Zdeněk Fiala', 'Roman Sedláček', 'Aleš Doležal', 'Vladimír Zeman', 'Daniel Kolář', 'Libor Navrátil', 'Stanislav Čermák', 'Ivan Bartoš', 'Josef Kopecký'];
    names.forEach((n, i) => A('register', { name: n, pin: '1111', teamIds: [i >= 24 ? 3 : i % 3 === 2 ? 2 : 1] }));
    A('saveEvent', { name: 'Hokej Úvoz', place: 'Zimní stadion Úvoz', capacity: 20, maxSubs: 5, advanceDays: 6, cancelHours: 24, price: 275, time: '19:30', duration: 60, teamIds: [1, 2, 3] });
    A('saveEvent', { name: 'Florbal Lesná', place: 'Hala ZŠ Lesná', capacity: 12, maxSubs: 4, advanceDays: 3, cancelHours: 4, price: 90, time: '19:00', duration: 90, teamIds: [] });
    // čtvrtky: 4 minulé, 4 budoucí
    let thu = new Date(now); thu.setHours(19, 30, 0, 0);
    while (thu.getDay() !== 4 || thu < now) thu = C.addDays(thu, 1);
    const first = C.addDays(thu, -28);
    A('addTerms', { eventId: 1, from: C.fmt(first).slice(0, 10), time: '19:30', count: 8, every: 7 });
    let mon = new Date(now); mon.setHours(19, 0, 0, 0); while (mon.getDay() !== 1 || mon < now) mon = C.addDays(mon, 1);
    A('addTerms', { eventId: 2, from: C.fmt(mon).slice(0, 10), time: '19:00', count: 3, every: 7 });
    let r = 7; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    for (const t of s.terms.filter(t => t.eventId === 1)) {
      const st = C.parse(t.start), info = C.termInfo(s, t, now);
      if (info.phase === 'soon') continue;
      const n = st < now ? 17 + Math.floor(rnd() * 5) : 24;
      const order = s.players.map(p => p.id).sort(() => rnd() - .5).slice(0, n);
      if (st > now) { const k = order.indexOf(1001); if (k >= 0) order.splice(k, 1); order.splice(20, 0, 1001); order.length = n; } // ukázka: Jan Novák je první náhradník
      let tc = info.opens.getTime();
      order.forEach((pid, i) => {
        tc += 47 * 6e4 * (1 + rnd()); // časy přihlášek jdou po sobě
        const at = new Date(Math.min(tc, now - 36e5 - (order.length - i) * 6e4));
        A('setStatus', { termId: t.id, playerId: pid, status: 'in' }, undefined, at);
      });
      if (st < now) {
        for (const sg of C.termInfo(s, t, now).confirmed) if (rnd() < .82) A('setPaid', { signupId: sg.id, paid: true });
      } else {
        const cf = C.termInfo(s, t, now).confirmed;
        A('setPaid', { signupId: cf[0].id, paid: true }); A('setPaid', { signupId: cf[2].id, paid: true });
        for (const k of [1, 3, 6]) A('claimPaid', { termId: t.id, playerId: cf[k].playerId });
        const out = cf[4];
        A('setStatus', { termId: t.id, playerId: out.playerId, status: 'out' }, undefined, new Date(now - 18e5));
        const absent = s.players.find(p => !order.includes(p.id));
        if (absent) A('setStatus', { termId: t.id, playerId: absent.id, status: 'no' }, undefined, new Date(now - 9e5));
      }
    }
    return s;
  };

  C.byId = byId;
  root.Core = C;
  if (typeof module !== 'undefined' && module.exports) module.exports = C;
})(typeof globalThis !== 'undefined' ? globalThis : this);
