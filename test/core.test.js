// Testy doménové logiky: node test/core.test.js
process.env.TZ = 'Europe/Prague';
const assert = require('assert');
const C = require('../public/core.js');
const ADM = { adminPin: '1234' };
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('✓', name); };

function setup(cap = 3, maxSubs = 2) {
  const s = C.empty();
  C.act(s, 'saveTeam', { name: 'A' }, ADM);
  for (const nm of ['Hráč Jedna', 'Hráč Dva', 'Hráč Tři', 'Hráč Čtyři', 'Hráč Pět', 'Hráč Šest', 'Hráč Sedm'])
    C.act(s, 'register', { name: nm, pin: '1111', teamIds: [1] });
  C.act(s, 'saveEvent', { name: 'Hokej Úvoz', capacity: cap, maxSubs, advanceDays: 6, cancelHours: 24, price: 275, time: '19:30', teamIds: [1] }, ADM);
  C.act(s, 'addTerms', { eventId: 1, from: '2026-12-10', count: 1 }, ADM);
  return s;
}
const at = str => new Date(str);
const sign = (s, pid, st, when) => C.act(s, 'setStatus', { termId: 1, playerId: pid, status: st }, { playerId: pid, pin: '1111' }, when);

ok('přihlašování se otevře až N dní předem', () => {
  const s = setup();
  assert.throws(() => sign(s, 1001, 'in', at('2026-12-04T19:00')), /otevře/);
  assert.strictEqual(sign(s, 1001, 'in', at('2026-12-04T19:31')).role, 'in');
  assert.throws(() => sign(s, 1002, 'in', at('2026-12-10T19:31')), /začal/);
});
ok('kdo dřív přijde, je výš; náhradník postoupí po odhlášení', () => {
  const s = setup();
  [1001, 1002, 1003, 1004, 1005].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  let i = C.termInfo(s, s.terms[0], at('2026-12-06'));
  assert.deepStrictEqual(i.confirmed.map(x => x.playerId), [1001, 1002, 1003]);
  assert.deepStrictEqual(i.subs.map(x => x.playerId), [1004, 1005]);
  sign(s, 1002, 'out', at('2026-12-06T10:00'));
  i = C.termInfo(s, s.terms[0], at('2026-12-06'));
  assert.deepStrictEqual(i.confirmed.map(x => x.playerId), [1001, 1003, 1004]);
  assert.ok(s.terms[0].log.some(l => /postoupil/.test(l.text)));
});
ok('limit náhradníků', () => {
  const s = setup();
  [1001, 1002, 1003, 1004, 1005].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  assert.throws(() => sign(s, 1006, 'in', at('2026-12-05T11:00')), /plné/);
});
ok('opětovné přihlášení jde na konec pořadníku', () => {
  const s = setup();
  [1001, 1002, 1003, 1004].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  sign(s, 1001, 'out', at('2026-12-05T11:00')); sign(s, 1001, 'in', at('2026-12-05T11:01'));
  assert.strictEqual(C.role(s, s.terms[0], 1001).role, 'sub');
});
ok('pozdní odhlášení bez náhrady = platí, s náhradou = zdarma', () => {
  const s = setup();
  [1001, 1002, 1003, 1004].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  assert.strictEqual(sign(s, 1001, 'out', at('2026-12-10T10:00')).forfeit, false); // 1004 postoupil
  assert.strictEqual(sign(s, 1002, 'out', at('2026-12-10T10:05')).forfeit, true);  // nikdo na lavičce
  assert.strictEqual(C.balance(s, 1002, at('2026-12-11')), 275);
  assert.strictEqual(C.balance(s, 1001, at('2026-12-11')), 0);
});
ok('nesprávný PIN a cizí hráč', () => {
  const s = setup();
  assert.throws(() => C.act(s, 'setStatus', { termId: 1, playerId: 1001, status: 'in' }, { playerId: 1001, pin: '9' }, at('2026-12-05')), /PIN/);
  assert.throws(() => C.act(s, 'setStatus', { termId: 1, playerId: 1002, status: 'in' }, { playerId: 1001, pin: '1111' }, at('2026-12-05')), /vlastní/);
});
ok('IBAN a QR (SPD)', () => {
  assert.strictEqual(C.toIban('123456789/0800'), 'CZ7508000000000123456789');
  assert.strictEqual(C.toIban('19-2000145399/0800'), 'CZ6508000000192000145399');
  assert.strictEqual(C.toIban('nesmysl'), null);
  assert.strictEqual(C.spd({ iban: 'CZ7508000000000123456789', amount: 275, vs: 1001, msg: 'Hokej Úvoz 10.12.' }),
    'SPD*1.0*ACC:CZ7508000000000123456789*AM:275.00*CC:CZK*X-VS:1001*MSG:Hokej Uvoz 10.12.');
});
ok('párování plateb z banky podle VS + kredit', () => {
  const s = setup();
  C.act(s, 'addTerms', { eventId: 1, from: '2026-12-17', count: 1 }, ADM);
  sign(s, 1001, 'in', at('2026-12-05T10:00'));
  const r = C.act(s, 'bankImport', { text: '08.12.2026;600,00;1001;hokej\n08.12.2026;600,00;1001;hokej\n08.12.2026;100;9999' }, ADM, at('2026-12-08'));
  assert.deepStrictEqual([r.added, r.duplicate, r.paidTerms, r.unknown], [2, 1, 1, ['9999']]);
  assert.strictEqual(s.players[0].credit, 325);
  // kredit automaticky pokryje další termín
  C.act(s, 'setStatus', { termId: 2, playerId: 1001, status: 'in' }, { playerId: 1001, pin: '1111' }, at('2026-12-12T10:00'));
  assert.strictEqual(s.players[0].credit, 50);
  assert.strictEqual(C.balance(s, 1001, at('2026-12-12')), 0);
  // odhlášení včas vrátí platbu do kreditu
  C.act(s, 'setStatus', { termId: 2, playerId: 1001, status: 'out' }, { playerId: 1001, pin: '1111' }, at('2026-12-13T10:00'));
  assert.strictEqual(s.players[0].credit, 325);
});
ok('veřejný stav neobsahuje PINy ani kontakty', () => {
  const s = setup(); s.players[0].email = 'x@y.cz';
  const p = C.publicState(s);
  assert.ok(!('adminPin' in p.settings) && !('pin' in p.players[0]) && !('email' in p.players[0]));
});
ok('náhradník dostane upozornění, když postoupí', () => {
  const s = setup();
  [1001, 1002, 1003, 1004, 1005].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  assert.strictEqual(s.notices.length, 0);
  sign(s, 1002, 'out', at('2026-12-06T10:00'));
  assert.deepStrictEqual(s.notices.map(n => [n.playerId, n.type, n.read]), [[1004, 'promoted', false]]);
  // navýšení kapacity správcem posune dalšího náhradníka
  C.act(s, 'updateTerm', { id: 1, capacity: 4 }, ADM, at('2026-12-06T11:00'));
  assert.deepStrictEqual(s.notices.map(n => n.playerId), [1004, 1005]);
  // hráč si upozornění přečte (jen svá)
  assert.throws(() => C.act(s, 'readNotices', { playerId: 1005 }, { playerId: 1004, pin: '1111' }), /vlastní/);
  C.act(s, 'readNotices', { playerId: 1005 }, { playerId: 1005, pin: '1111' });
  assert.deepStrictEqual(s.notices.map(n => n.read), [false, true]);
});
ok('kdo se přihlásí rovnou do sestavy, upozornění nedostane', () => {
  const s = setup();
  sign(s, 1001, 'in', at('2026-12-05T10:00'));
  C.act(s, 'updateTerm', { id: 1, capacity: 10 }, ADM, at('2026-12-06T11:00'));
  assert.strictEqual(s.notices.length, 0);
});
ok('starší data bez upozornění se doplní', () => {
  const s = setup(); delete s.notices; delete s.seq.notice;
  [1001, 1002, 1003, 1004].forEach((p, i) => sign(s, p, 'in', at(`2026-12-05T10:0${i}`)));
  sign(s, 1001, 'out', at('2026-12-06T10:00'));
  assert.strictEqual(s.notices[0].playerId, 1004);
});
ok('ukázková data se vytvoří bez chyb', () => { const s = C.demo(new Date('2026-12-06T12:00')); assert.ok(s.signups.length > 50); });
console.log(`\n${n} testů prošlo`);
