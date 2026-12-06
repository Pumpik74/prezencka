// Test sestavení a odeslání e-mailu pro náhradníka: node test/mailer.test.js
process.env.TZ = 'Europe/Prague'; process.env.APP_URL = 'https://prezencka.example.cz/'; process.env.MAIL_FROM = 'Hokej <hokej@example.cz>';
const assert = require('assert');
const nodemailer = require('nodemailer');
const C = require('../public/core.js');
const mailer = require('../mailer.js');
(async () => {
  const s = C.demo(new Date('2026-12-06T12:00'));
  const n = s.notices.find(x => x.playerId === 1001);
  assert.ok(n, 'v ukázce Jan Novák postoupil');
  const pl = s.players.find(p => p.id === 1001);
  assert.strictEqual(mailer.buildPromoted(s, n), null, 'bez e-mailu se nic neposílá');
  pl.email = 'jan@example.cz';
  const m = mailer.buildPromoted(s, n);
  assert.strictEqual(m.to, 'jan@example.cz');
  assert.match(m.subject, /Jsi v sestavě: Hokej Úvoz 10\.12\./);
  assert.match(m.text, /VS: 1001/);
  assert.match(m.text, /https:\/\/prezencka\.example\.cz\/#terminy/);
  assert.strictEqual(m.attachments[0].cid, 'qr@prezencka');
  pl.notify = false; assert.strictEqual(mailer.buildPromoted(s, n), null, 'vypnutá upozornění'); pl.notify = true;
  mailer.setTransport(nodemailer.createTransport({ streamTransport: true, buffer: true }));
  const r = await mailer.sendNotices(s, [n]);
  assert.deepStrictEqual(r, [{ id: n.id, sent: true }]);
  console.log('✓ e-mail pro náhradníka se sestaví i odešle (testovací transport)');
})().catch(e => { console.error(e); process.exit(1); });
