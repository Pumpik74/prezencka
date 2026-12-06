// Sestaví verzi pro běžný PHP webhosting do dist/prezencka-php/ (obsah složky se nahraje na hosting).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'prezencka-php');
fs.rmSync(out, { recursive: true, force: true });
const cp = (from, to) => { fs.mkdirSync(path.dirname(path.join(out, to)), { recursive: true }); fs.copyFileSync(path.join(root, from), path.join(out, to)); };
for (const f of ['index.html', 'style.css', 'app.js', 'core.js', 'vendor/qrcode.js']) cp('public/' + f, f);
cp('php/api.php', 'api.php');
cp('php/core.php', 'lib/core.php');
cp('php/mail.php', 'lib/mail.php');
cp('php/config.sample.php', 'config.sample.php');
cp('php/config.sample.php', 'config.php');
cp('php/htaccess/root.htaccess', '.htaccess');
cp('php/htaccess/deny.htaccess', 'lib/.htaccess');
cp('php/htaccess/deny.htaccess', 'data/.htaccess');
cp('php/NAVOD.txt', 'NAVOD.txt');
console.log('Hotovo:', path.relative(root, out));
