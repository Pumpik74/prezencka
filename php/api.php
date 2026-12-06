<?php
/* Prezenčka – API pro běžný PHP webhosting (PHP 8.0+). Data drží v data/db.json.
   Adresy: api.php?r=state | action | backup | test-mail | healthz  (nebo /api/… přes .htaccess) */
declare(strict_types=1);
date_default_timezone_set('Europe/Prague');
mb_internal_encoding('UTF-8');
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/mail.php';

$cfg = is_file(__DIR__ . '/config.php') ? (require __DIR__ . '/config.php') : [];
$cfg = is_array($cfg) ? $cfg : [];
$DATA = $cfg['data_file'] ?? __DIR__ . '/data/db.php';
$mailer = new Mailer($cfg);

function out(int $code, $body): void
{
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
}
function fail(int $code, string $msg): void { out($code, ['error' => $msg]); exit; }

/* Zámek nad celým čtením a zápisem, aby se dvě současné přihlášky nepřepsaly. */
function withLock(string $file, bool $write, callable $fn)
{
    $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true)) fail(500, 'Nelze vytvořit složku pro data: ' . $dir);
    $lock = @fopen($file . '.lock', 'c');
    if (!$lock) fail(500, 'Složka s daty není zapisovatelná (' . $dir . '). Nastav jí práva pro zápis.');
    flock($lock, $write ? LOCK_EX : LOCK_SH);
    try { return $fn(); } finally { flock($lock, LOCK_UN); fclose($lock); }
}
function loadState(string $file, array $cfg): object
{
    if (!is_file($file)) {
        $s = Core::emptyState();
        if (!empty($cfg['admin_pin'])) $s->settings->adminPin = (string)$cfg['admin_pin'];
        saveState($file, $s);
        return $s;
    }
    $raw = (string)file_get_contents($file);
    if (strncmp($raw, '<?php', 5) === 0) $raw = substr($raw, (int)strpos($raw, "\n") + 1);
    $s = json_decode($raw);
    if (!is_object($s)) fail(500, 'Soubor s daty je poškozený: ' . basename($file));
    return $s;
}
/* Data v .php souboru začínají řádkem „<?php exit; ?>“: při přímém otevření v prohlížeči se nezobrazí nic,
   i kdyby hosting ignoroval .htaccess. */
const GUARD = "<?php http_response_code(403); exit; ?>\n";
function saveState(string $file, object $s): void
{
    $php = str_ends_with($file, '.php');
    $tmp = $php ? substr($file, 0, -4) . '.tmp.php' : $file . '.tmp';
    if (@file_put_contents($tmp, ($php ? GUARD : '') . json_encode($s, JSON_UNESCAPED_UNICODE)) === false || !@rename($tmp, $file)) fail(500, 'Data nelze uložit – zkontroluj práva zápisu do složky data.');
}
function header_pin(): string { return (string)($_SERVER['HTTP_X_ADMIN_PIN'] ?? ''); }
function body_json(): object { $b = json_decode((string)file_get_contents('php://input')); return is_object($b) ? $b : new stdClass(); }

/* ochrana proti hádání PINů: max 30 chybných pokusů za 10 minut z jedné IP */
function readFails(string $file): array
{
    $raw = (string)@file_get_contents($file);
    if (strncmp($raw, '<?php', 5) === 0) $raw = substr($raw, (int)strpos($raw, "\n") + 1);
    return @json_decode($raw, true) ?: [];
}
function tooMany(string $file): bool
{
    $f = readFails($file);
    $e = $f[$_SERVER['REMOTE_ADDR'] ?? '?'] ?? null;
    return $e && $e['n'] >= 30 && time() - $e['t'] < 600;
}
function addFail(string $file): void
{
    $f = readFails($file);
    foreach ($f as $ip => $e) if (time() - $e['t'] > 600) unset($f[$ip]);
    $ip = $_SERVER['REMOTE_ADDR'] ?? '?';
    $f[$ip] = isset($f[$ip]) ? ['n' => $f[$ip]['n'] + 1, 't' => $f[$ip]['t']] : ['n' => 1, 't' => time()];
    @file_put_contents($file, GUARD . json_encode($f));
}

$r = (string)($_GET['r'] ?? '');
$FAILS = dirname($DATA) . '/fails.php';

switch ($r) {
    case 'healthz': header('Content-Type: text/plain'); echo 'ok'; exit;

    case 'state':
        $s = withLock($DATA, false, fn() => loadState($DATA, $cfg));
        $admin = header_pin() !== '' && header_pin() === (string)$s->settings->adminPin;
        out(200, ['state' => Core::publicState($s, $admin), 'now' => Core::iso(Core::nowMs()), 'admin' => $admin, 'mail' => $mailer->enabled()]);
        exit;

    case 'action':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail(405, 'Použij POST.');
        $msg = body_json();
        $res = withLock($DATA, true, function () use ($DATA, $cfg, $msg, $FAILS) {
            if (tooMany($FAILS)) fail(429, 'Příliš mnoho chybných pokusů, zkus to za 10 minut.');
            $s = loadState($DATA, $cfg);
            $draft = json_decode(json_encode($s));
            $last = (int)($s->seq->notice ?? 0);
            try { $result = Core::act($draft, (string)($msg->name ?? ''), $msg->payload ?? null, $msg->auth ?? null); }
            catch (UserErr $e) { if (str_contains($e->getMessage(), 'PIN')) addFail($FAILS); fail(400, $e->getMessage()); }
            catch (Throwable $e) { error_log('Prezenčka: ' . $e); fail(500, 'Chyba serveru.'); }
            saveState($DATA, $draft);
            $fresh = array_values(array_filter($draft->notices ?? [], fn($n) => $n->id > $last));
            $auth = $msg->auth ?? null;
            $admin = is_object($auth) && !empty($auth->adminPin) && (string)$auth->adminPin === (string)$draft->settings->adminPin;
            return [$result, $draft, $admin, $fresh];
        });
        [$result, $state, $admin, $fresh] = $res;
        out(200, ['result' => $result, 'state' => Core::publicState($state, $admin), 'now' => Core::iso(Core::nowMs())]);
        // e-maily až po odeslání odpovědi, aby hráč nečekal
        if ($fresh) {
            if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); else flush();
            $sent = $mailer->sendNotices($state, $fresh);
            if ($sent) withLock($DATA, true, function () use ($DATA, $cfg, $sent) {
                $s = loadState($DATA, $cfg);
                foreach ($s->notices as $n) if (isset($sent[$n->id])) $n->mail = $sent[$n->id];
                saveState($DATA, $s);
            });
        }
        exit;

    case 'backup':
        $s = withLock($DATA, false, fn() => loadState($DATA, $cfg));
        if (header_pin() === '' || header_pin() !== (string)$s->settings->adminPin) fail(403, 'Jen pro správce.');
        header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store');
        echo json_encode($s, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        exit;

    case 'test-mail':
        $s = withLock($DATA, false, fn() => loadState($DATA, $cfg));
        if (header_pin() === '' || header_pin() !== (string)$s->settings->adminPin) fail(403, 'Jen pro správce.');
        $to = (string)(body_json()->to ?? '');
        if (!filter_var($to, FILTER_VALIDATE_EMAIL)) fail(400, 'Zadej platný e-mail.');
        if (!$mailer->enabled()) fail(400, 'E-mail není nastavený (config.php: mail_from, případně smtp_host).');
        try { $mailer->send(['to' => $to, 'subject' => 'Test upozornění – ' . $s->settings->club, 'text' => 'Funguje to! E-mailová upozornění z aplikace ' . $s->settings->club . ' jsou nastavená správně.']); }
        catch (Throwable $e) { fail(400, $e->getMessage()); }
        out(200, ['ok' => true]);
        exit;

    default: fail(404, 'Neznámá adresa.');
}
