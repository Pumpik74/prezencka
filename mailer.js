// E-mailová upozornění přes SMTP (Gmail, Seznam, Brevo, Office 365 …).
// Zapne se nastavením SMTP_HOST (+ SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, APP_URL).
const Core = require('./public/core.js');
const qrcode = require('./public/vendor/qrcode.js');

let transport = null;
if (process.env.SMTP_HOST) {
  const nodemailer = require('nodemailer');
  const port = Number(process.env.SMTP_PORT) || 587;
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
  });
}
// Pro testy: vlastní transport (např. nodemailer streamTransport)
const setTransport = t => { transport = t; };

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = d => d.toLocaleString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: process.env.TZ || 'Europe/Prague' });
const from = () => process.env.MAIL_FROM || process.env.SMTP_USER;

/* Sestaví e-mail „postoupil(a) jsi z náhradníků“. Vrací null, když hráč nemá e-mail nebo upozornění vypnul. */
function buildPromoted(state, notice) {
  const p = state.players.find(x => x.id === notice.playerId);
  const t = state.terms.find(x => x.id === notice.termId);
  if (!p || !t || !p.email || p.notify === false) return null;
  const info = Core.termInfo(state, t);
  const ev = info.ev, url = (process.env.APP_URL || '').replace(/\/$/, '');
  const sg = info.confirmed.find(x => x.playerId === p.id);
  const needPay = info.price > 0 && sg && sg.paid !== 'confirmed';
  const iban = Core.toIban(state.settings.account);
  const msg = Core.paymentMsg(state, t);
  const subject = `Jsi v sestavě: ${ev.name} ${Core.short(info.start)}`;
  const lines = [
    `Ahoj ${p.nick || p.name.split(' ')[0]},`, '',
    `někdo se odhlásil a ty jsi postoupil(a) z náhradníků do sestavy.`, '',
    `${ev.name} – ${when(info.start)}${ev.place ? ', ' + ev.place : ''}`,
    sg ? `Tvoje místo v sestavě: ${info.confirmed.indexOf(sg) + 1}. z ${info.cap}` : '', ''
  ];
  if (ev.cancelHours) lines.push(`Pokud nemůžeš, odhlas se co nejdřív. Po uzávěrce (${when(info.cancelBy)}) se bez náhrady účast platí.`, '');
  if (needPay && iban) lines.push('Platba:', `  Částka: ${info.price} Kč`, `  Účet: ${state.settings.account}`, `  VS: ${p.id}`, `  Zpráva: ${msg}`, '');
  if (url) lines.push(`Odhlásit se nebo zobrazit QR kód: ${url}/#terminy`, '');
  lines.push(`${state.settings.club}`, '', 'Upozornění si můžeš vypnout v aplikaci (Platby → Upozornění).');

  const attachments = [];
  let qrHtml = '';
  if (needPay && iban) {
    const q = qrcode(0, 'M'); q.addData(Core.spd({ iban, amount: info.price, vs: p.id, msg })); q.make();
    attachments.push({ filename: 'qr-platba.gif', content: q.createDataURL(5, 2).split(',')[1], encoding: 'base64', cid: 'qr@prezencka' });
    qrHtml = `<table role="presentation" style="margin:16px 0;border:2px solid #1d4ea0;border-radius:12px"><tr><td style="padding:12px"><img src="cid:qr@prezencka" width="180" height="180" alt="QR platba"></td>
      <td style="padding:12px;font:15px/1.6 Arial,sans-serif"><b style="font-size:24px">${info.price} Kč</b><br>Účet: ${esc(state.settings.account)}<br>VS: <b>${p.id}</b><br>Zpráva: ${esc(msg)}</td></tr></table>`;
  }
  const html = `<div style="font:16px/1.5 Arial,sans-serif;color:#0e1b2c;max-width:560px">
    <div style="background:#1d4ea0;color:#fff;padding:16px 20px;border-bottom:4px solid #d4252f;font:bold 22px Arial,sans-serif">Jsi v sestavě!</div>
    <div style="padding:20px">
      <p>Ahoj ${esc(p.nick || p.name.split(' ')[0])},<br>někdo se odhlásil a ty jsi <b>postoupil(a) z náhradníků do sestavy</b>.</p>
      <p style="font-size:18px"><b>${esc(ev.name)}</b><br>${esc(when(info.start))}${ev.place ? '<br>' + esc(ev.place) : ''}</p>
      ${ev.cancelHours ? `<p>Pokud nemůžeš, odhlas se co nejdřív. Po uzávěrce (${esc(when(info.cancelBy))}) se bez náhrady účast platí.</p>` : ''}
      ${qrHtml}
      ${url ? `<p><a href="${esc(url)}/#terminy" style="display:inline-block;background:#1d4ea0;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Otevřít aplikaci</a></p>` : ''}
      <p style="color:#5a6b7e;font-size:13px">${esc(state.settings.club)} · Upozornění si můžeš vypnout v aplikaci (Platby → Upozornění).</p>
    </div></div>`;
  return { from: from(), to: p.email, subject, text: lines.join('\n'), html, attachments };
}

async function sendNotices(state, notices) {
  const results = [];
  for (const n of notices) {
    if (n.type !== 'promoted') continue;
    const mail = buildPromoted(state, n);
    if (!mail) { results.push({ id: n.id, skipped: true }); continue; }
    if (!transport) { results.push({ id: n.id, skipped: true }); continue; }
    try { await transport.sendMail(mail); results.push({ id: n.id, sent: true }); }
    catch (e) { console.error('E-mail se nepodařilo odeslat:', e.message); results.push({ id: n.id, error: e.message }); }
  }
  return results;
}

async function sendTest(to, club) {
  if (!transport) throw new Error('E-mail není nastavený (chybí SMTP_HOST).');
  await transport.sendMail({ from: from(), to, subject: `Test upozornění – ${club}`, text: `Funguje to! E-mailová upozornění z aplikace ${club} jsou nastavená správně.` });
}

module.exports = { get enabled() { return !!transport; }, buildPromoted, sendNotices, sendTest, setTransport };
