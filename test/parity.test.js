// Test shody JS a PHP verze logiky: náhodné scénáře se pustí přes public/core.js i php/core.php
// a porovná se každý výsledek, výsledný stav, veřejný stav i dluhy hráčů.
// Spuštění: node test/parity.test.js [počet scénářů]   (vyžaduje php v PATH; jinak se přeskočí)
process.env.TZ = 'Europe/Prague';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const C = require('../public/core.js');

if (spawnSync('php', ['-v']).status !== 0) { console.log('- PHP není nainstalované, test shody přeskočen'); process.exit(0); }

const SEEDS = Number(process.argv[2]) || 40;
const ADM = { adminPin: '1234' };

function scenario(seed) {
  let r = seed * 7919 + 13; const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const bases = ['2026-11-20T08:00', '2027-03-15T07:00', '2026-10-15T09:00', '2026-12-28T10:00'];
  let now = C.parse(bases[seed % bases.length]).getTime();
  const steps = [], sim = C.empty();
  // Kroky se zároveň přehrávají v JS kopii, aby generátor mohl mířit na právě otevřené termíny.
  const add = (name, payload, auth = ADM) => { steps.push({ name, payload, auth, now }); try { C.act(sim, name, payload, auth, new Date(now)); } catch {} };
  const openTerms = () => sim.terms.filter(t => C.termInfo(sim, t, new Date(now)).phase === 'open').map(t => t.id);
  const first = new Date(now); first.setDate(first.getDate() + 2);
  const day = C.fmt(first).slice(0, 10);

  add('saveSettings', { club: 'Parta ' + seed, account: pick(['123456789/0800', '19-2000145399/0800', '']), msg: pick(['{akce} {datum}', 'Hokej {datum} *', '']) });
  ['Áčko', 'Béčko', 'Brankáři'].forEach(n => add('saveTeam', { name: n }));
  const names = ['Jan Novák', 'Petr Svoboda', 'Tomáš Dvořák', 'Martin Černý', 'Jakub Procházka', 'Lukáš Kučera', 'Ondřej Veselý', 'David Horák', 'Řehoř Šťastný', 'Žofie Ďurišová', 'Ivan Bartoš', 'Josef Kopecký'];
  names.forEach((n, i) => add('register', { name: n, pin: i % 5 === 4 ? '' : '1111', teamIds: [1 + (i % 3)], email: i % 2 ? `h${i}@example.cz` : '', notify: i % 3 !== 0 }, {}));
  add('register', { name: 'Jan Novák', pin: '1111' }, {});
  add('register', { name: 'ab', pin: '1111' }, {});
  add('register', { name: 'Špatný Pin', pin: '12a4' }, {});
  const cap = 2 + Math.floor(rnd() * 5);
  add('saveEvent', { name: 'Hokej Úvoz', place: 'Zimák', capacity: String(cap), maxSubs: pick(['2', '0', '3', '']), advanceDays: pick(['6', '2', '0']), cancelHours: pick(['24', '12', '1,5', '']), price: pick(['275', '0', '90,50']), time: '19:30', duration: '60', teamIds: pick([[1, 2, 3], [1, 2], []]) });
  add('saveEvent', { name: 'Florbal', place: 'Hala', capacity: '3', maxSubs: '1', advanceDays: '3', cancelHours: '4', price: '90', time: '19:00', teamIds: [] });
  add('addTerms', { eventId: 1, from: day, time: '', count: '6', every: '7' });
  add('addTerms', { eventId: 2, from: day, time: '19:00', count: '4', every: pick(['7', '3']) });
  add('addTerms', { eventId: 1, from: day, time: '19:30', count: '2', every: '7' }); // duplicity

  for (let k = 0; k < 400; k++) {
    now += rnd() < 0.1 ? Math.floor(rnd() * 20 * 3600e3) : Math.floor(rnd() * 90 * 6e4);
    let open = openTerms();
    if (open.length && rnd() < 0.12) { // skok těsně k hranici: uzávěrka odhlášení / otevření / začátek
      const id = pick(open), i = C.termInfo(sim, sim.terms.find(t => t.id === id), new Date(now));
      const edge = pick([i.cancelBy, i.cancelBy, i.start]).getTime() + pick([-61e3, -1, 0, 1, 59e3, 30 * 6e4, -30 * 6e4]);
      if (edge > now) now = edge;
      const t = sim.terms.find(t => t.id === id), cf = C.termInfo(sim, t, new Date(now)).confirmed;
      if (cf.length && rnd() < 0.7) { const who = pick(cf).playerId; add('setStatus', { termId: id, playerId: who, status: pick(['out', 'no']) }, { playerId: who, pin: '1111' }); continue; }
      open = openTerms();
    }
    const pid = 1001 + Math.floor(rnd() * 13), tid = open.length && rnd() < 0.85 ? pick(open) : 1 + Math.floor(rnd() * 11);
    const self = { playerId: pid, pin: rnd() < 0.06 ? '9999' : '1111' };
    const x = rnd();
    if (x < 0.5) add('setStatus', { termId: tid, playerId: pid, status: pick(['in', 'in', 'in', 'in', 'out', 'out', 'no', rnd() < 0.2 ? 'bad' : 'in']) }, rnd() < 0.1 ? ADM : rnd() < 0.03 ? { playerId: pid + 1, pin: '1111' } : self);
    else if (x < 0.57) add('claimPaid', { termId: tid, playerId: pid }, self);
    else if (x < 0.64) add('setPaid', { signupId: 1 + Math.floor(rnd() * Math.max(1, sim.signups.length + 2)), paid: rnd() < 0.7 }, rnd() < 0.9 ? ADM : self);
    else if (x < 0.69) add('updateTerm', { id: tid, ...pick([{ capacity: String(1 + Math.floor(rnd() * 6)) }, { capacity: '' }, { capacity: ' 4 ' }, { cancelled: rnd() < 0.5 }, { note: '  Pozor  ' }, { start: '2027-01-07T20:00' }]) });
    else if (x < 0.73) add('saveEvent', { id: pick([1, 2]), name: pick(['Hokej Úvoz', 'Hokej']), capacity: String(1 + Math.floor(rnd() * 6)), maxSubs: pick(['0', '1', '2', 'x']), advanceDays: pick(['6', '1', '3']), cancelHours: pick(['24', '0', '2.5']), price: pick(['275', '0', '100']), time: '19:30', teamIds: pick([[1], [1, 2, 3], []]) });
    else if (x < 0.79) {
      const lines = [];
      for (let j = 0; j < 1 + Math.floor(rnd() * 3); j++) lines.push(pick([
        `0${1 + Math.floor(rnd() * 9)}.12.2026;${pick(['275', '275,00', '550', '90,5', ' 1 000 ', '0', 'abc'])};${1001 + Math.floor(rnd() * 14)};${pick(['hokej', '', '"x"'])}`,
        `2026-12-0${1 + Math.floor(rnd() * 9)},300,${1001 + Math.floor(rnd() * 13)}`,
        `05.12.2026\t275\t1005\tTab`, 'nesmysl', '', `01.12.2026;275;1003;hokej`]));
      add('bankImport', { text: lines.join(pick(['\n', '\r\n'])) });
    }
    else if (x < 0.83) add('savePlayer', { id: pid, ...pick([{ credit: String(Math.floor(rnd() * 600)) }, { teamIds: [1, 3] }, { teamIds: [] }, { active: false }, { pin: '' }, { pin: '4321' }, { pin: '12' }, { name: 'X' }, { notify: false }, { email: ' a@b.cz ' }]) });
    else if (x < 0.86) add('readNotices', pick([{ playerId: pid }, { playerId: pid, ids: [1, 2, 3] }]), self);
    else if (x < 0.88) add('setMyNotify', { playerId: pid, notify: rnd() < 0.5, email: 'me@x.cz' }, self);
    else if (x < 0.9) add('register', { name: 'Nový ' + k, pin: '1111', teamIds: [2] }, {});
    else if (x < 0.91) add('deleteTerm', { id: tid });
    else if (x < 0.92) add('addTerms', { eventId: pick([1, 2, 3]), from: pick([day, '2026-13-40', 'x']), time: pick(['20:00', '']), count: pick(['2', '0', '100', '-3']), every: pick(['7', '1']) });
    else if (x < 0.93) add('deleteTeam', { id: pick([2, '3', 'x']) });
    else if (x < 0.94) add('saveSettings', pick([{ account: 'nesmysl' }, { newAdminPin: '12' }, { selfRegister: false }, { selfRegister: true }, { club: '   ' }]));
    else if (x < 0.95) add('login', { playerId: pid }, self);
    else if (x < 0.96) add('adminLogin', { pin: pick(['1234', '0000']) }, {});
    else if (x < 0.97) add('setMyPin', { playerId: pid, newPin: pick(['1111', '12']) }, self);
    else add(pick(['neexistuje', 'setStatus']), { termId: 999, playerId: pid, status: 'in' }, self);
  }
  return { steps, end: now + 30 * 864e5 };
}

function runJs(sc) {
  const s = C.empty(), results = [];
  for (const st of sc.steps) {
    try { results.push({ ok: C.act(s, st.name, st.payload, st.auth, new Date(st.now)) }); }
    catch (e) { results.push(e.user ? { err: e.message } : { crash: e.message }); }
  }
  const bal = {}; for (const p of s.players) bal[String(p.id)] = C.balance(s, p.id, new Date(sc.end));
  const iban = ['123456789/0800', '19-2000145399/0800', 'CZ6508000000192000145399', '0100-1/0100', 'x/0800'].map(C.toIban);
  return JSON.parse(JSON.stringify({ results, state: s, pub: C.publicState(s, false), bal, iban, msg: s.terms.map(t => C.paymentMsg(s, t)) }));
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
let steps = 0, errs = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  const sc = scenario(seed);
  const file = path.join(dir, `s${seed}.json`);
  fs.writeFileSync(file, JSON.stringify(sc));
  const js = runJs(sc);
  const out = spawnSync('php', [path.join(__dirname, 'parity-run.php'), file], { encoding: 'utf8', maxBuffer: 64e6 });
  if (out.status !== 0) { console.error(out.stderr || out.stdout); process.exit(1); }
  const php = JSON.parse(out.stdout);
  for (let i = 0; i < sc.steps.length; i++) {
    try { assert.deepStrictEqual(php.results[i], js.results[i]); }
    catch (e) { console.error(`Scénář ${seed}, krok ${i}:`, JSON.stringify(sc.steps[i]), '\nJS :', JSON.stringify(js.results[i]), '\nPHP:', JSON.stringify(php.results[i])); process.exit(1); }
  }
  for (const k of ['state', 'pub', 'bal', 'iban', 'msg']) {
    try { assert.deepStrictEqual(php[k], js[k]); }
    catch (e) { console.error(`Scénář ${seed}: rozdíl v ${k}`); console.error(e.message.slice(0, 3000)); process.exit(1); }
  }
  assert.ok(!js.results.some(r => r.crash), `JS spadl ve scénáři ${seed}`);
  steps += sc.steps.length; errs += js.results.filter(r => r.err).length;
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`✓ PHP a JS verze se shodují: ${SEEDS} scénářů, ${steps} akcí (z toho ${errs} očekávaných chyb)`);
