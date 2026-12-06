<?php
/* E-mailová upozornění pro PHP verzi: přes SMTP (smtp_host v config.php), nebo přes PHP mail(). */
declare(strict_types=1);

final class Mailer
{
    private array $c;
    public function __construct(array $cfg) { $this->c = $cfg; }

    public function enabled(): bool
    {
        if (($this->c['mail'] ?? 'auto') === 'off') return false;
        return ($this->c['smtp_host'] ?? '') !== '' || (($this->c['mail_from'] ?? '') !== '' && function_exists('mail'));
    }

    /** E-mail „postoupil(a) jsi z náhradníků“; null = hráč nemá e-mail nebo upozornění vypnul. */
    public function buildPromoted(object $s, object $n): ?array
    {
        $p = Core::byId($s->players, $n->playerId); $t = Core::byId($s->terms, $n->termId);
        if (!$p || !$t || !Core::truthy($p->email ?? '') || ($p->notify ?? true) === false) return null;
        $info = Core::termInfo($s, $t, Core::nowMs());
        $ev = $info['ev']; $url = rtrim((string)($this->c['app_url'] ?? ''), '/');
        $sg = null; $pos = 0;
        foreach ($info['confirmed'] as $i => $x) if ($x->playerId === $p->id) { $sg = $x; $pos = $i + 1; }
        $needPay = $info['price'] > 0 && $sg && Core::get($sg, 'paid') !== 'confirmed';
        $iban = Core::toIban($s->settings->account ?? '');
        $msg = Core::paymentMsg($s, $t);
        $first = Core::truthy($p->nick ?? '') ? $p->nick : explode(' ', $p->name)[0];
        $when = fn(int $ms) => ['neděle', 'pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota'][(int)date('w', intdiv($ms, 1000))] . ' ' . date('j. n. H:i', intdiv($ms, 1000));
        $place = (string)(Core::get($ev, 'place') ?? '');
        $e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $price = Core::numStr($info['price']);

        $text = ["Ahoj $first,", '', 'někdo se odhlásil a ty jsi postoupil(a) z náhradníků do sestavy.', '',
            $ev->name . ' – ' . $when($info['start']) . ($place !== '' ? ', ' . $place : ''),
            $sg ? "Tvoje místo v sestavě: $pos. z " . Core::numStr($info['cap']) : '', ''];
        if (Core::truthy(Core::get($ev, 'cancelHours'))) $text = array_merge($text, ['Pokud nemůžeš, odhlas se co nejdřív. Po uzávěrce (' . $when($info['cancelBy']) . ') se bez náhrady účast platí.', '']);
        if ($needPay && $iban) $text = array_merge($text, ['Platba:', "  Částka: $price Kč", '  Účet: ' . $s->settings->account, '  VS: ' . $p->id, '  Zpráva: ' . $msg, '']);
        if ($url !== '') $text = array_merge($text, ["Odhlásit se nebo zobrazit QR kód pro platbu: $url/#terminy", '']);
        $text[] = $s->settings->club; $text[] = ''; $text[] = 'Upozornění si můžeš vypnout v aplikaci (Platby → Upozornění).';

        $html = '<div style="font:16px/1.5 Arial,sans-serif;color:#0e1b2c;max-width:560px">'
            . '<div style="background:#1d4ea0;color:#fff;padding:16px 20px;border-bottom:4px solid #d4252f;font:bold 22px Arial,sans-serif">Jsi v sestavě!</div><div style="padding:20px">'
            . '<p>Ahoj ' . $e($first) . ',<br>někdo se odhlásil a ty jsi <b>postoupil(a) z náhradníků do sestavy</b>.</p>'
            . '<p style="font-size:18px"><b>' . $e($ev->name) . '</b><br>' . $e($when($info['start'])) . ($place !== '' ? '<br>' . $e($place) : '') . '</p>'
            . (Core::truthy(Core::get($ev, 'cancelHours')) ? '<p>Pokud nemůžeš, odhlas se co nejdřív. Po uzávěrce (' . $e($when($info['cancelBy'])) . ') se bez náhrady účast platí.</p>' : '')
            . ($needPay && $iban ? '<p style="border:2px solid #1d4ea0;border-radius:12px;padding:12px 16px"><b style="font-size:22px">' . $e($price) . ' Kč</b><br>Účet: ' . $e($s->settings->account) . '<br>VS: <b>' . $e($p->id) . '</b><br>Zpráva: ' . $e($msg) . '<br><span style="color:#5a6b7e;font-size:13px">QR kód najdeš v aplikaci u termínu.</span></p>' : '')
            . ($url !== '' ? '<p><a href="' . $e($url) . '/#terminy" style="display:inline-block;background:#1d4ea0;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Otevřít aplikaci</a></p>' : '')
            . '<p style="color:#5a6b7e;font-size:13px">' . $e($s->settings->club) . ' · Upozornění si můžeš vypnout v aplikaci (Platby → Upozornění).</p></div></div>';
        return ['to' => $p->email, 'subject' => 'Jsi v sestavě: ' . $ev->name . ' ' . Core::short($info['start']), 'text' => implode("\n", $text), 'html' => $html];
    }

    public function send(array $m): void
    {
        $from = (string)($this->c['mail_from'] ?? $this->c['smtp_user'] ?? '');
        if ($from === '') throw new RuntimeException('Chybí mail_from v config.php.');
        $fromAddr = preg_match('/<([^>]+)>/', $from, $mm) ? $mm[1] : $from;
        if (!filter_var($m['to'], FILTER_VALIDATE_EMAIL)) throw new RuntimeException('Neplatný e-mail příjemce.');
        $b = 'b' . bin2hex(random_bytes(12));
        $enc = fn(string $s) => preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
        $fromHdr = preg_match('/^(.*)<([^>]+)>$/', $from, $fm) ? $enc(trim(trim($fm[1]), '"')) . ' <' . $fm[2] . '>' : $from;
        $headers = ["From: $fromHdr", 'MIME-Version: 1.0', "Content-Type: multipart/alternative; boundary=\"$b\"", 'Date: ' . date('r'),
            'Message-ID: <' . bin2hex(random_bytes(10)) . '@' . (explode('@', $fromAddr)[1] ?? 'prezencka') . '>'];
        $body = "--$b\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($m['text']))
            . (($m['html'] ?? '') !== '' ? "--$b\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($m['html'])) : '')
            . "--$b--\r\n";
        $subject = $enc($m['subject']);
        if (($this->c['smtp_host'] ?? '') !== '') { $this->smtp($fromAddr, $m['to'], array_merge(["To: {$m['to']}", "Subject: $subject"], $headers), $body); return; }
        if (!mail($m['to'], $subject, $body, implode("\r\n", $headers), '-f' . $fromAddr)) throw new RuntimeException('Funkce mail() e-mail nepřijala.');
    }

    /* Minimální SMTP klient: SSL (465), STARTTLS (587) nebo bez šifrování, AUTH LOGIN. */
    private function smtp(string $from, string $to, array $headers, string $body): void
    {
        $host = $this->c['smtp_host']; $port = (int)($this->c['smtp_port'] ?? 465);
        $secure = $this->c['smtp_secure'] ?? ($port === 465 ? 'ssl' : ($port === 587 ? 'tls' : ''));
        $fp = @stream_socket_client(($secure === 'ssl' ? 'ssl://' : 'tcp://') . "$host:$port", $errno, $errstr, 15);
        if (!$fp) throw new RuntimeException("SMTP spojení selhalo: $errstr");
        stream_set_timeout($fp, 20);
        $read = function () use ($fp): string { $r = ''; while (($l = fgets($fp, 515)) !== false) { $r .= $l; if (strlen($l) < 4 || $l[3] === ' ') break; } return $r; };
        $cmd = function (?string $c, array $ok) use ($fp, $read): string {
            if ($c !== null) fwrite($fp, $c . "\r\n");
            $r = $read();
            if (!in_array((int)substr($r, 0, 3), $ok, true)) throw new RuntimeException('SMTP: ' . trim($r));
            return $r;
        };
        $me = gethostname() ?: 'localhost';
        $cmd(null, [220]); $cmd("EHLO $me", [250]);
        if ($secure === 'tls') {
            $cmd('STARTTLS', [220]);
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) throw new RuntimeException('SMTP: STARTTLS selhalo');
            $cmd("EHLO $me", [250]);
        }
        if (($this->c['smtp_user'] ?? '') !== '') {
            $cmd('AUTH LOGIN', [334]); $cmd(base64_encode($this->c['smtp_user']), [334]); $cmd(base64_encode((string)($this->c['smtp_pass'] ?? '')), [235]);
        }
        $cmd("MAIL FROM:<$from>", [250]); $cmd("RCPT TO:<$to>", [250, 251]); $cmd('DATA', [354]);
        $data = implode("\r\n", $headers) . "\r\n\r\n" . str_replace("\n.", "\n..", str_replace("\r\n", "\n", $body));
        fwrite($fp, str_replace("\n", "\r\n", $data) . "\r\n.\r\n");
        $cmd(null, [250]); $cmd('QUIT', [221]);
        fclose($fp);
    }

    /** Odešle upozornění; vrací [id => 'sent'|'skipped'|'error']. */
    public function sendNotices(object $s, array $notices): array
    {
        $out = [];
        foreach ($notices as $n) {
            if (($n->type ?? '') !== 'promoted') continue;
            $m = $this->buildPromoted($s, $n);
            if (!$m || !$this->enabled()) { $out[$n->id] = 'skipped'; continue; }
            try { $this->send($m); $out[$n->id] = 'sent'; }
            catch (Throwable $e) { error_log('Prezenčka: e-mail se nepodařilo odeslat: ' . $e->getMessage()); $out[$n->id] = 'error'; }
        }
        return $out;
    }
}
