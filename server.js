// Prezenčka – jednoduchý server bez závislostí (Node.js 18+).
// Data drží v data/db.json, statické soubory servíruje z public/.
process.env.TZ = process.env.TZ || 'Europe/Prague';
const http = require('http');
const fs = require('fs');
const path = require('path');
const Core = require('./public/core.js');
const mailer = require('./mailer.js');

const PORT = Number(process.env.PORT) || 3000;
const DATA = path.resolve(process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json'));
const PUB = path.join(__dirname, 'public');

function load() {
  try { return JSON.parse(fs.readFileSync(DATA, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') { console.error('Nelze přečíst', DATA, e.message); process.exit(1); }
    const s = process.env.DEMO === '1' ? Core.demo() : Core.empty();
    if (process.env.ADMIN_PIN) s.settings.adminPin = String(process.env.ADMIN_PIN);
    save(s); console.log(process.env.DEMO === '1' ? 'Vytvořena ukázková data.' : 'Vytvořena prázdná databáze.');
    return s;
  }
}
function save(s) {
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  const tmp = DATA + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, DATA);
}
let state = load();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const isAdmin = req => !!req.headers['x-admin-pin'] && req.headers['x-admin-pin'] === String(state.settings.adminPin);

// jednoduchá ochrana proti hádání PINů: max 30 chybných pokusů za 10 minut z jedné IP
const fails = new Map();
const tooMany = ip => { const f = fails.get(ip); return f && f.n >= 30 && Date.now() - f.t < 6e5; };
const fail = ip => { const f = fails.get(ip); if (!f || Date.now() - f.t > 6e5) fails.set(ip, { n: 1, t: Date.now() }); else f.n++; };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = req.socket.remoteAddress;

  if (url.pathname === '/healthz') return send(res, 200, 'ok', 'text/plain');

  if (url.pathname === '/api/state' && req.method === 'GET')
    return send(res, 200, { state: Core.publicState(state, isAdmin(req)), now: new Date().toISOString(), admin: isAdmin(req), mail: mailer.enabled });

  // Zkušební e-mail (jen správce): POST /api/test-mail {to}
  if (url.pathname === '/api/test-mail' && req.method === 'POST') {
    if (!isAdmin(req)) return send(res, 403, { error: 'Jen pro správce.' });
    let body = ''; req.on('data', c => { body += c; if (body.length > 1e4) req.destroy(); });
    req.on('end', async () => {
      try { const { to } = JSON.parse(body || '{}'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to || '')) throw new Error('Zadej platný e-mail.'); await mailer.sendTest(to, state.settings.club); send(res, 200, { ok: true }); }
      catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }

  if (url.pathname === '/api/action' && req.method === 'POST') {
    if (tooMany(ip)) return send(res, 429, { error: 'Příliš mnoho chybných pokusů, zkus to za 10 minut.' });
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      let msg; try { msg = JSON.parse(body); } catch { return send(res, 400, { error: 'Neplatný požadavek.' }); }
      const draft = JSON.parse(JSON.stringify(state));
      const lastNotice = (state.seq && state.seq.notice) || 0;
      try {
        const result = Core.act(draft, String(msg.name), msg.payload || {}, msg.auth || {}, new Date());
        state = draft; save(state);
        const fresh = (state.notices || []).filter(n => n.id > lastNotice);
        if (fresh.length) mailNotices(fresh);
        const admin = !!msg.auth?.adminPin && String(msg.auth.adminPin) === String(state.settings.adminPin);
        send(res, 200, { result, state: Core.publicState(state, admin), now: new Date().toISOString() });
      } catch (e) {
        if (!e.user) console.error(e);
        if (/PIN/.test(e.message)) fail(ip);
        send(res, e.user ? 400 : 500, { error: e.user ? e.message : 'Chyba serveru.' });
      }
    });
    return;
  }

  // Záloha celé databáze (jen správce): GET /api/backup s hlavičkou X-Admin-Pin
  if (url.pathname === '/api/backup' && req.method === 'GET') {
    if (!isAdmin(req)) return send(res, 403, { error: 'Jen pro správce.' });
    return send(res, 200, JSON.stringify(state, null, 1));
  }

  let file = path.normalize(path.join(PUB, decodeURIComponent(url.pathname)));
  if (!file.startsWith(PUB)) return send(res, 403, 'Forbidden', 'text/plain');
  if (url.pathname === '/' ) file = path.join(PUB, 'index.html');
  fs.readFile(file, (e, data) => e ? send(res, 404, 'Nenalezeno', 'text/plain; charset=utf-8') : send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream'));
});

// E-maily se posílají na pozadí, odpověď hráči na ně nečeká.
async function mailNotices(list) {
  const results = await mailer.sendNotices(state, list);
  for (const r of results) { const n = (state.notices || []).find(x => x.id === r.id); if (n) n.mail = r.sent ? 'sent' : r.error ? 'error' : 'skipped'; }
  save(state);
}

server.listen(PORT, () => console.log(`Prezenčka běží na http://localhost:${PORT}  (data: ${DATA}, e-maily: ${mailer.enabled ? 'zapnuté' : 'vypnuté'})`));
