<?php
/* Prezenčka – doménová logika v PHP. Věrný převod public/core.js (stejná data, stejné výsledky);
   shodu obou verzí hlídá test/parity.test.js. Při změně pravidel upravuj obě verze. */
declare(strict_types=1);

final class UserErr extends Exception {}

final class Core
{
    /* ---------- pomocné funkce s chováním jako v JavaScriptu ---------- */
    public static function nint($f)
    {
        if (is_float($f) && is_finite($f) && floor($f) == $f && abs($f) < 9.0e15) return (int)$f;
        return $f;
    }
    /** Number(v) z JS: '' -> 0, nečíslo -> NAN */
    public static function jsNumber($v)
    {
        if (is_int($v) || is_float($v)) return $v;
        if ($v === null) return 0;
        if (is_bool($v) || is_array($v) || is_object($v)) return NAN;
        $s = self::trim((string)$v);
        if ($s === '') return 0;
        if (!preg_match('/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/', $s)) return NAN;
        return self::nint((float)$s);
    }
    public static function num($v, $d = 0)
    {
        if (is_int($v) || is_float($v)) $n = $v;
        else $n = self::jsNumber(is_string($v) ? preg_replace('/,/', '.', $v, 1) : ($v === null ? '' : $v));
        return (is_float($n) && !is_finite($n)) ? $d : self::nint($n);
    }
    public static function round($x) { return self::nint(floor($x + 0.5)); }
    public static function trim(string $s): string { return preg_replace('/^[\s\x{00a0}\x{feff}\x{2028}\x{2029}]+|[\s\x{00a0}\x{feff}\x{2028}\x{2029}]+$/u', '', $s) ?? trim($s); }
    public static function numStr($n): string
    {
        $n = self::nint($n);
        if (is_int($n)) return (string)$n;
        if (is_nan($n)) return 'NaN';
        return json_encode($n);
    }
    /** String(v) z JS (null/chybějící -> zvláštní značka, aby se nerovnalo ničemu reálnému) */
    public static function sv($v): string
    {
        if ($v === null) return "\0undefined";
        if (is_bool($v)) return $v ? 'true' : 'false';
        if (is_int($v) || is_float($v)) return self::numStr($v);
        if (is_array($v)) return implode(',', array_map([self::class, 'sv'], $v));
        return (string)$v;
    }
    public static function str($v, int $max = 120): string
    {
        $s = $v === null ? '' : self::sv($v);
        return mb_substr(self::trim($s), 0, $max);
    }
    public static function truthy($v): bool
    {
        if ($v === null || $v === false || $v === '' || $v === 0) return false;
        if (is_float($v)) return !($v == 0.0 || is_nan($v));
        return true;
    }
    public static function has($o, string $k): bool { return is_object($o) && property_exists($o, $k); }
    public static function get($o, string $k) { return is_object($o) && property_exists($o, $k) ? $o->$k : null; }
    public static function byId(array $arr, $id)
    {
        $want = self::sv($id);
        foreach ($arr as $x) if (self::sv($x->id) === $want) return $x;
        return null;
    }
    public static function includes(array $arr, $v): bool
    {
        foreach ($arr as $x) {
            if ((is_int($x) || is_float($x)) && (is_int($v) || is_float($v))) { if ($x == $v) return true; }
            elseif ($x === $v) return true;
        }
        return false;
    }
    private static function err(string $m): UserErr { return new UserErr($m); }

    /* ---------- datum a čas (milisekundy, místní čas Europe/Prague) ---------- */
    public static function parse(string $s): int
    {
        $parts = explode('T', $s, 2);
        $d = explode('-', $parts[0]); $t = explode(':', $parts[1] ?? '00:00');
        return mktime((int)($t[0] ?? 0), (int)($t[1] ?? 0), 0, (int)($d[1] ?? 1), (int)($d[2] ?? 1), (int)$d[0]) * 1000;
    }
    public static function fmt(int $ms): string { return date('Y-m-d\TH:i', intdiv($ms, 1000)); }
    public static function addDays(int $ms, int $n): int
    {
        $t = intdiv($ms, 1000);
        return mktime((int)date('G', $t), (int)date('i', $t), (int)date('s', $t), (int)date('n', $t), (int)date('j', $t) + $n, (int)date('Y', $t)) * 1000 + $ms % 1000;
    }
    public static function iso(int $ms): string { return gmdate('Y-m-d\TH:i:s', intdiv($ms, 1000)) . sprintf('.%03dZ', $ms % 1000); }
    public static function short(int $ms): string { return date('j.n.', intdiv($ms, 1000)); }
    public static function ascii(string $s): string
    {
        if (class_exists('Normalizer')) $s = preg_replace('/[\x{0300}-\x{036f}]/u', '', Normalizer::normalize($s, Normalizer::FORM_D));
        else $s = strtr($s, ['á'=>'a','č'=>'c','ď'=>'d','é'=>'e','ě'=>'e','í'=>'i','ľ'=>'l','ĺ'=>'l','ň'=>'n','ó'=>'o','ô'=>'o','ř'=>'r','ŕ'=>'r','š'=>'s','ť'=>'t','ú'=>'u','ů'=>'u','ý'=>'y','ž'=>'z','ä'=>'a','ö'=>'o','ü'=>'u',
            'Á'=>'A','Č'=>'C','Ď'=>'D','É'=>'E','Ě'=>'E','Í'=>'I','Ľ'=>'L','Ĺ'=>'L','Ň'=>'N','Ó'=>'O','Ô'=>'O','Ř'=>'R','Ŕ'=>'R','Š'=>'S','Ť'=>'T','Ú'=>'U','Ů'=>'U','Ý'=>'Y','Ž'=>'Z','Ä'=>'A','Ö'=>'O','Ü'=>'U']);
        return str_replace('*', '', $s);
    }
    private static function jsSlice(string $s, int $n): string { return mb_substr($s, 0, $n); }

    public static function emptyState(): object
    {
        return json_decode('{"app":"prezencka","v":1,"seq":{"player":1000,"team":0,"event":0,"term":0,"signup":0,"payment":0,"notice":0},'
            . '"settings":{"club":"Hokejová parta","account":"","msg":"{akce} {datum}","adminPin":"1234","currency":"CZK","selfRegister":true},'
            . '"teams":[],"players":[],"events":[],"terms":[],"signups":[],"payments":[],"notices":[]}');
    }

    /* ---------- odvozené údaje ---------- */
    public static function termInfo(object $s, object $t, int $now): array
    {
        $ev = self::byId($s->events, $t->eventId) ?? new stdClass();
        $start = self::parse($t->start);
        $opens = self::addDays($start, -(int)(self::get($ev, 'advanceDays') ?? 6));
        $cancelBy = $start - (int)round((float)(self::truthy(self::get($ev, 'cancelHours')) ? $ev->cancelHours : 0) * 3600000);
        $cap = self::get($t, 'capacity') ?? self::get($ev, 'capacity') ?? 0;
        $list = array_values(array_filter($s->signups, fn($x) => $x->termId === $t->id));
        $ins = array_values(array_filter($list, fn($x) => ($x->status ?? null) === 'in'));
        usort($ins, fn($a, $b) => $a->at < $b->at ? -1 : ($a->at > $b->at ? 1 : $a->id - $b->id));
        $phase = self::truthy(self::get($t, 'cancelled')) ? 'cancelled' : ($now < $opens ? 'soon' : ($now < $start ? 'open' : 'past'));
        $maxSubs = self::truthy(self::get($ev, 'maxSubs')) ? $ev->maxSubs : INF;
        return ['ev' => $ev, 'start' => $start, 'opens' => $opens, 'cancelBy' => $cancelBy, 'cap' => $cap, 'maxSubs' => $maxSubs, 'phase' => $phase,
            'price' => self::truthy(self::get($ev, 'price')) ? $ev->price : 0,
            'confirmed' => array_slice($ins, 0, max(0, (int)$cap)), 'subs' => array_slice($ins, max(0, (int)$cap)),
            'declined' => array_values(array_filter($list, fn($x) => ($x->status ?? null) === 'no')),
            'late' => array_values(array_filter($list, fn($x) => ($x->status ?? null) !== 'in' && self::truthy(self::get($x, 'late'))))];
    }

    public static function role(object $s, object $t, $pid, ?array $info = null): array
    {
        $info = $info ?? self::termInfo($s, $t, self::nowMs());
        foreach ($info['confirmed'] as $i => $x) if ($x->playerId === $pid) return ['role' => 'in', 'pos' => $i + 1, 'signup' => $x];
        foreach ($info['subs'] as $j => $x) if ($x->playerId === $pid) return ['role' => 'sub', 'pos' => $info['cap'] + $j + 1, 'signup' => $x];
        foreach ($s->signups as $x) if ($x->termId === $t->id && $x->playerId === $pid) return ['role' => $x->status, 'signup' => $x];
        return ['role' => null, 'signup' => null];
    }

    public static function dues(object $s, $pid, int $now): array
    {
        $out = [];
        foreach ($s->terms as $t) {
            if (self::truthy(self::get($t, 'cancelled'))) continue;
            $info = self::termInfo($s, $t, $now);
            $sg = null;
            foreach ($info['confirmed'] as $x) if ($x->playerId === $pid) { $sg = $x; break; }
            if (!$sg) foreach ($info['late'] as $x) if ($x->playerId === $pid) { $sg = $x; break; }
            if ($sg && $info['price'] > 0) $out[] = ['term' => $t, 'info' => $info, 'signup' => $sg, 'amount' => $info['price'], 'paid' => (self::get($sg, 'paid') === 'confirmed'), 'late' => self::truthy(self::get($sg, 'late'))];
        }
        usort($out, fn($a, $b) => $a['info']['start'] <=> $b['info']['start']);
        return $out;
    }
    public static function balance(object $s, $pid, int $now)
    {
        $sum = 0;
        foreach (self::dues($s, $pid, $now) as $d) if (!$d['paid']) $sum += $d['amount'];
        return self::nint($sum);
    }

    public static function paymentMsg(object $s, object $t): string
    {
        $ev = self::byId($s->events, $t->eventId) ?? new stdClass();
        $tpl = self::truthy($s->settings->msg ?? '') ? $s->settings->msg : '{akce} {datum}';
        $tpl = self::replaceFirst('{akce}', (string)(self::get($ev, 'name') ?? ''), $tpl);
        $tpl = self::replaceFirst('{datum}', self::short(self::parse($t->start)), $tpl);
        return self::jsSlice(self::ascii($tpl), 60);
    }
    private static function replaceFirst(string $needle, string $rep, string $hay): string
    {
        $i = strpos($hay, $needle);
        return $i === false ? $hay : substr_replace($hay, $rep, $i, strlen($needle));
    }

    /* ---------- QR platba (SPD 1.0) ---------- */
    public static function toIban($acc): ?string
    {
        $a = strtoupper(preg_replace('/\s/u', '', (string)($acc ?? '')));
        if (preg_match('/^CZ\d{22}$/', $a)) return $a;
        if (!preg_match('/^(?:(\d{1,6})-)?(\d{2,10})\/(\d{4})$/', $a, $m)) return null;
        $bban = $m[3] . str_pad($m[1], 6, '0', STR_PAD_LEFT) . str_pad($m[2], 10, '0', STR_PAD_LEFT);
        $rem = 0;
        foreach (str_split($bban . '123500') as $c) $rem = ($rem * 10 + (int)$c) % 97;
        return 'CZ' . str_pad((string)(98 - $rem), 2, '0', STR_PAD_LEFT) . $bban;
    }
    public static function spd(string $iban, $amount, $vs, string $msg = '', string $currency = 'CZK'): string
    {
        $p = ['SPD*1.0', 'ACC:' . $iban, 'AM:' . number_format((float)$amount, 2, '.', ''), 'CC:' . $currency, 'X-VS:' . $vs];
        if ($msg !== '') $p[] = 'MSG:' . self::jsSlice(self::ascii($msg), 60);
        return implode('*', $p);
    }

    public static function settle(object $s, $pid, int $now): void
    {
        $p = self::byId($s->players, $pid);
        if (!$p) return;
        foreach (self::dues($s, $pid, $now) as $d) {
            if ($d['paid'] || ($p->credit ?? 0) < $d['amount']) continue;
            $p->credit = self::nint(($p->credit ?? 0) - $d['amount']);
            $d['signup']->paid = 'confirmed'; $d['signup']->paidVia = 'credit'; $d['signup']->paidAmount = $d['amount']; $d['signup']->paidAt = self::iso($now);
        }
    }
    private static function settleAll(object $s, int $now): void
    {
        foreach ($s->players as $p) if (($p->credit ?? 0) > 0) self::settle($s, $p->id, $now);
    }

    public static function publicState(object $s, bool $admin = false): object
    {
        $o = json_decode(json_encode($s));
        $o->settings->hasAdminPin = self::truthy($o->settings->adminPin ?? null);
        $o->settings->defaultAdminPin = self::sv($o->settings->adminPin ?? null) === '1234';
        unset($o->settings->adminPin);
        $o->notices = $o->notices ?? [];
        foreach ($o->players as $p) {
            $p->hasPin = self::truthy($p->pin ?? null); $p->hasEmail = self::truthy($p->email ?? null); unset($p->pin);
            if (!$admin) { unset($p->email, $p->phone); }
        }
        if (!$admin) $o->payments = [];
        return $o;
    }

    private static function notify(object $s, $playerId, object $t, string $type, int $now): void
    {
        $s->notices[] = (object)['id' => ++$s->seq->notice, 'playerId' => $playerId, 'termId' => $t->id, 'type' => $type, 'at' => self::iso($now), 'read' => false];
        if (count($s->notices) > 1000) array_splice($s->notices, 0, count($s->notices) - 1000);
    }
    private static function promoting(object $s, int $now, callable $change)
    {
        $live = array_values(array_filter($s->terms, fn($t) => !self::truthy(self::get($t, 'cancelled')) && self::parse($t->start) > $now));
        $subs = [];
        foreach ($live as $t) $subs[$t->id] = array_map(fn($x) => $x->playerId, self::termInfo($s, $t, $now)['subs']);
        $out = $change();
        foreach ($live as $t) {
            if (self::truthy(self::get($t, 'cancelled')) || !in_array($t, $s->terms, true)) continue;
            foreach (self::termInfo($s, $t, $now)['confirmed'] as $x) if (in_array($x->playerId, $subs[$t->id], true)) {
                self::log($t, $now, self::pname($s, $x->playerId) . ' postoupil(a) z náhradníků do sestavy');
                self::notify($s, $x->playerId, $t, 'promoted', $now);
            }
        }
        return $out;
    }
    private static function log(object $t, int $now, string $text): void
    {
        if (!isset($t->log) || !is_array($t->log)) $t->log = [];
        $t->log[] = (object)['at' => self::iso($now), 'text' => $text];
        if (count($t->log) > 200) array_shift($t->log);
    }
    private static function pname(object $s, $id): string { $p = self::byId($s->players, $id); return ($p && self::truthy($p->name ?? '')) ? $p->name : '#' . self::sv($id); }
    private static function pinOk(string $p): bool { return (bool)preg_match('/^\d{4,6}$/', $p); }
    private static function ids($v, object $s, string $coll): array
    {
        if (!self::truthy($v) || !is_array($v)) return [];
        $out = [];
        foreach ($v as $x) { $n = self::jsNumber($x); if (self::byId($s->$coll, $n)) $out[] = self::nint($n); }
        return $out;
    }
    public static function nowMs(): int { return (int)floor(microtime(true) * 1000); }
    private static function opensText(int $ms): string
    {
        $t = intdiv($ms, 1000);
        return ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'][(int)date('w', $t)] . ' ' . date('j. n. H:i', $t);
    }

    /* ---------- akce ---------- */
    public static function act(object $s, string $name, $p = null, $auth = null, ?int $now = null)
    {
        $p = is_object($p) ? $p : new stdClass();
        $auth = is_object($auth) ? $auth : new stdClass();
        $now = $now ?? self::nowMs();
        if (!isset($s->notices) || !is_array($s->notices)) { $s->notices = []; $s->seq->notice = 0; }
        $admin = self::truthy(self::get($auth, 'adminPin')) && self::sv($auth->adminPin) === self::sv($s->settings->adminPin ?? null);
        $needAdmin = function () use ($admin) { if (!$admin) throw self::err('Tuto akci smí provést jen správce.'); };
        $asPlayer = function ($pid) use ($s, $admin, $auth) {
            $pl = self::byId($s->players, $pid);
            if (!$pl) throw self::err('Hráč neexistuje.');
            if ($admin) return $pl;
            if (self::sv(self::get($auth, 'playerId')) !== self::sv($pid)) throw self::err('Můžeš měnit jen svou vlastní účast.');
            if (self::truthy($pl->pin ?? '') && self::sv($pl->pin) !== self::sv(self::get($auth, 'pin'))) throw self::err('Nesprávný PIN.');
            return $pl;
        };
        $term = function ($id) use ($s) { $t = self::byId($s->terms, $id); if (!$t) throw self::err('Termín neexistuje.'); return $t; };
        $g = fn($k) => self::get($p, $k);

        switch ($name) {
            case 'login': $asPlayer($g('playerId')); return ['ok' => true];
            case 'adminLogin':
                if (self::sv($g('pin')) !== self::sv($s->settings->adminPin ?? null)) throw self::err('Nesprávný PIN správce.');
                return ['ok' => true];

            case 'register': {
                if (!self::truthy($s->settings->selfRegister ?? false)) $needAdmin();
                $nm = self::str($g('name'), 60);
                if (mb_strlen($nm) < 3) throw self::err('Vyplň jméno a příjmení.');
                foreach ($s->players as $x) if (mb_strtolower($x->name) === mb_strtolower($nm)) throw self::err('Hráč s tímto jménem už je registrovaný – vyber se ze seznamu.');
                if (self::truthy($g('pin')) && !self::pinOk(self::sv($g('pin')))) throw self::err('PIN musí mít 4–6 číslic.');
                $pl = (object)['id' => ++$s->seq->player, 'name' => $nm, 'nick' => self::str($g('nick'), 30), 'email' => self::str($g('email'), 80), 'phone' => self::str($g('phone'), 30),
                    'teamIds' => self::ids($g('teamIds'), $s, 'teams'), 'pin' => self::truthy($g('pin')) ? self::sv($g('pin')) : '', 'active' => true, 'credit' => 0,
                    'notify' => $g('notify') !== false, 'created' => self::iso($now)];
                $s->players[] = $pl;
                return ['id' => $pl->id];
            }

            case 'setStatus': {
                $t = $term($g('termId')); $pl = $asPlayer($g('playerId')); $st = $g('status');
                if (!in_array($st, ['in', 'out', 'no'], true)) throw self::err('Neplatný stav.');
                $info = self::termInfo($s, $t, $now);
                if (self::truthy(self::get($t, 'cancelled'))) throw self::err('Termín je zrušený.');
                if (!$admin) {
                    if ($info['phase'] === 'past') throw self::err('Termín už začal, změny jsou uzavřené.');
                    $teams = self::get($info['ev'], 'teamIds') ?? [];
                    if ($st === 'in' && count($teams)) {
                        $okTeam = false; foreach ($pl->teamIds as $id) if (self::includes($teams, $id)) $okTeam = true;
                        if (!$okTeam) throw self::err('Na tuto akci se hlásí jen hráči vybraných týmů.');
                    }
                    if ($st === 'in' && $info['phase'] === 'soon') throw self::err('Přihlašování se otevře ' . self::opensText($info['opens']) . '.');
                }
                $sg = null; foreach ($s->signups as $x) if ($x->termId === $t->id && $x->playerId === $pl->id) { $sg = $x; break; }
                $was = $sg ? $sg->status : null;
                if ($was === $st) return ['unchanged' => true];
                if ($st === 'in' && count($info['confirmed']) >= $info['cap'] && count($info['subs']) >= $info['maxSubs'])
                    throw self::err('Sestava i lavička náhradníků (' . self::numStr($info['maxSubs']) . ') jsou plné.');
                $before = array_map(fn($x) => $x->playerId, $info['confirmed']);
                $wasIn = in_array($pl->id, $before, true);
                if (!$sg) { $sg = (object)['id' => ++$s->seq->signup, 'termId' => $t->id, 'playerId' => $pl->id]; $s->signups[] = $sg; }
                $sg->status = $st;
                if ($st === 'in') { $sg->at = self::iso($now); unset($sg->outAt, $sg->late); }
                else $sg->outAt = self::iso($now);
                $after = self::termInfo($s, $t, $now);
                $promoted = array_values(array_filter($after['confirmed'], fn($x) => !in_array($x->playerId, $before, true) && $x->playerId !== $pl->id));
                $forfeit = $st !== 'in' && $wasIn && !$admin && !count($promoted) && $now > $info['cancelBy'] && $info['price'] > 0;
                if ($st !== 'in') {
                    if ($forfeit) $sg->late = true;
                    else {
                        unset($sg->late);
                        if (self::get($sg, 'paid') === 'confirmed') {
                            $pl->credit = self::nint(($pl->credit ?? 0) + (self::truthy(self::get($sg, 'paidAmount')) ? $sg->paidAmount : $info['price']));
                            self::log($t, $now, $pl->name . ': zaplacená částka převedena do kreditu');
                        }
                        unset($sg->paid, $sg->paidVia, $sg->paidAmount);
                    }
                }
                $role = self::role($s, $t, $pl->id, $after);
                if ($st === 'in') $txt = $pl->name . ' se přihlásil(a)' . ($role['role'] === 'sub' ? ' jako náhradník č. ' . self::numStr($role['pos'] - $after['cap']) : '');
                else $txt = ($st === 'no' ? $pl->name . ': nepřijde' : $pl->name . ' se odhlásil(a)') . ($forfeit ? ' po uzávěrce bez náhrady – platba propadá' : '');
                self::log($t, $now, $txt);
                foreach ($promoted as $x) { self::log($t, $now, self::pname($s, $x->playerId) . ' postoupil(a) z náhradníků do sestavy'); self::notify($s, $x->playerId, $t, 'promoted', $now); }
                self::settleAll($s, $now);
                $r = ['role' => $role['role']];
                if (array_key_exists('pos', $role)) $r['pos'] = $role['pos'];
                $r['forfeit'] = $forfeit;
                return $r;
            }

            case 'readNotices': {
                $pl = $asPlayer($g('playerId')); $ids = $g('ids');
                foreach ($s->notices as $n) if ($n->playerId === $pl->id && (!self::truthy($ids) || (is_array($ids) && self::includes($ids, $n->id)))) $n->read = true;
                return ['ok' => true];
            }

            case 'claimPaid': {
                $t = $term($g('termId')); $pl = $asPlayer($g('playerId'));
                $r = self::role($s, $t, $pl->id, self::termInfo($s, $t, $now));
                if ($r['role'] !== 'in' && !($r['signup'] && self::truthy(self::get($r['signup'], 'late')))) throw self::err('Platí se jen za potvrzenou účast.');
                if (self::get($r['signup'], 'paid') !== 'confirmed') { $r['signup']->paid = 'claimed'; $r['signup']->paidAt = self::iso($now); }
                return ['ok' => true];
            }
            case 'setPaid': {
                $needAdmin();
                $sg = self::byId($s->signups, $g('signupId'));
                if (!$sg) throw self::err('Záznam nenalezen.');
                $pl = self::byId($s->players, $sg->playerId); $t = $term($sg->termId); $price = self::termInfo($s, $t, $now)['price'];
                if (self::truthy($g('paid'))) { $sg->paid = 'confirmed'; $sg->paidVia = 'manual'; $sg->paidAmount = $price; $sg->paidAt = self::iso($now); }
                else {
                    if (self::get($sg, 'paid') === 'confirmed' && self::get($sg, 'paidVia') !== 'manual' && $pl)
                        $pl->credit = self::nint(($pl->credit ?? 0) + (self::truthy(self::get($sg, 'paidAmount')) ? $sg->paidAmount : $price));
                    unset($sg->paid, $sg->paidVia, $sg->paidAmount);
                }
                return ['ok' => true];
            }

            case 'saveTeam': {
                $needAdmin();
                $nm = self::str($g('name'), 40);
                if ($nm === '') throw self::err('Zadej název týmu.');
                if (self::truthy($g('id'))) { $tm = self::byId($s->teams, $g('id')); if (!$tm) throw self::err('Tým neexistuje.'); $tm->name = $nm; return ['id' => $tm->id]; }
                $tm = (object)['id' => ++$s->seq->team, 'name' => $nm]; $s->teams[] = $tm;
                return ['id' => $tm->id];
            }
            case 'deleteTeam': {
                $needAdmin(); $id = self::jsNumber($g('id'));
                $s->teams = array_values(array_filter($s->teams, fn($x) => !($x->id == $id && !is_nan((float)$id))));
                foreach ($s->players as $x) $x->teamIds = array_values(array_filter($x->teamIds, fn($t) => !($t == $id && !is_nan((float)$id))));
                foreach ($s->events as $x) $x->teamIds = array_values(array_filter($x->teamIds, fn($t) => !($t == $id && !is_nan((float)$id))));
                return ['ok' => true];
            }

            case 'savePlayer': {
                $needAdmin();
                $pl = self::byId($s->players, $g('id'));
                if (!$pl) throw self::err('Hráč neexistuje.');
                if (self::has($p, 'name')) { $nm = self::str($p->name, 60); if (mb_strlen($nm) < 3) throw self::err('Jméno je příliš krátké.'); $pl->name = $nm; }
                foreach (['nick', 'email', 'phone'] as $k) if (self::has($p, $k)) $pl->$k = self::str($p->$k, 80);
                if (self::truthy($g('teamIds'))) $pl->teamIds = self::ids($g('teamIds'), $s, 'teams');
                if (self::has($p, 'active')) $pl->active = self::truthy($p->active);
                if (self::has($p, 'notify')) $pl->notify = self::truthy($p->notify);
                if (self::has($p, 'pin')) {
                    if (self::truthy($p->pin) && !self::pinOk(self::sv($p->pin))) throw self::err('PIN musí mít 4–6 číslic.');
                    $pl->pin = self::truthy($p->pin) ? self::sv($p->pin) : '';
                }
                if (self::has($p, 'credit')) { $pl->credit = max(0, self::num($p->credit)); self::settle($s, $pl->id, $now); }
                return ['ok' => true];
            }
            case 'setMyNotify': {
                $pl = $asPlayer($g('playerId')); $pl->notify = self::truthy($g('notify'));
                if (self::has($p, 'email')) $pl->email = self::str($p->email, 80);
                return ['ok' => true];
            }
            case 'setMyPin': {
                $pl = $asPlayer($g('playerId'));
                if (!self::pinOk(self::sv($g('newPin')))) throw self::err('PIN musí mít 4–6 číslic.');
                $pl->pin = self::sv($g('newPin'));
                return ['ok' => true];
            }

            case 'saveEvent': {
                $needAdmin();
                $nm = self::str($g('name'), 60);
                if ($nm === '') throw self::err('Zadej název akce.');
                $time = $g('time');
                $data = ['name' => $nm, 'place' => self::str($g('place'), 80), 'capacity' => max(1, self::round(self::num($g('capacity'), 20))),
                    'maxSubs' => max(0, self::round(self::num($g('maxSubs'), 5))), 'duration' => max(15, self::round(self::num($g('duration'), 60))),
                    'advanceDays' => max(0, self::round(self::num($g('advanceDays'), 6))), 'cancelHours' => max(0, self::num($g('cancelHours'), 0)),
                    'price' => max(0, self::num($g('price'), 0)), 'time' => (is_string($time) && preg_match('/^\d\d:\d\d$/', $time)) ? $time : '20:00',
                    'teamIds' => self::ids($g('teamIds'), $s, 'teams'), 'archived' => self::truthy($g('archived'))];
                if (self::truthy($g('id'))) {
                    $ev = self::byId($s->events, $g('id'));
                    if (!$ev) throw self::err('Akce neexistuje.');
                    return self::promoting($s, $now, function () use ($s, $ev, $data, $now) { foreach ($data as $k => $v) $ev->$k = $v; self::settleAll($s, $now); return ['id' => $ev->id]; });
                }
                $ev = (object)array_merge(['id' => ++$s->seq->event], $data); $s->events[] = $ev;
                return ['id' => $ev->id];
            }

            case 'addTerms': {
                $needAdmin();
                $ev = self::byId($s->events, $g('eventId'));
                if (!$ev) throw self::err('Vyber akci.');
                $from = $g('from');
                if (!is_string($from) || !preg_match('/^\d{4}-\d\d-\d\d$/', $from)) throw self::err('Zadej datum prvního termínu.');
                $time = (is_string($g('time')) && preg_match('/^\d\d:\d\d$/', $g('time'))) ? $g('time') : $ev->time;
                $count = min(60, max(1, self::round(self::num($g('count'), 1)))); $every = max(1, self::round(self::num($g('every'), 7)));
                $made = 0;
                for ($i = 0; $i < $count; $i++) {
                    $start = self::fmt(self::addDays(self::parse($from . 'T' . $time), (int)($i * $every)));
                    $dup = false; foreach ($s->terms as $t) if ($t->eventId === $ev->id && $t->start === $start) $dup = true;
                    if ($dup) continue;
                    $s->terms[] = (object)['id' => ++$s->seq->term, 'eventId' => $ev->id, 'start' => $start, 'capacity' => null, 'note' => self::str($g('note'), 140), 'cancelled' => false, 'log' => []];
                    $made++;
                }
                usort($s->terms, fn($a, $b) => $a->start < $b->start ? -1 : ($a->start > $b->start ? 1 : $a->id - $b->id));
                return ['created' => $made];
            }
            case 'updateTerm': {
                $needAdmin(); $t = $term($g('id'));
                return self::promoting($s, $now, function () use ($s, $t, $p, $now) {
                    if (self::has($p, 'capacity')) $t->capacity = ($p->capacity === '' || $p->capacity === null) ? null : max(1, self::round(self::num($p->capacity)));
                    if (self::has($p, 'note')) $t->note = self::str($p->note, 140);
                    if (self::has($p, 'cancelled')) { $t->cancelled = self::truthy($p->cancelled); self::log($t, $now, $t->cancelled ? 'Termín zrušen správcem' : 'Termín obnoven'); }
                    $start = self::get($p, 'start');
                    if (self::truthy($start) && is_string($start) && preg_match('/^\d{4}-\d\d-\d\dT\d\d:\d\d$/', $start)) $t->start = $start;
                    self::settleAll($s, $now);
                    return ['ok' => true];
                });
            }
            case 'deleteTerm': {
                $needAdmin(); $t = $term($g('id'));
                foreach ($s->signups as $sg) if ($sg->termId === $t->id && self::get($sg, 'paid') === 'confirmed') {
                    $pl = self::byId($s->players, $sg->playerId);
                    if ($pl) $pl->credit = self::nint(($pl->credit ?? 0) + (self::get($sg, 'paidAmount') ?: 0));
                }
                $s->signups = array_values(array_filter($s->signups, fn($x) => $x->termId !== $t->id));
                $s->terms = array_values(array_filter($s->terms, fn($x) => $x !== $t));
                return ['ok' => true];
            }

            case 'saveSettings': {
                $needAdmin(); $st = $s->settings;
                if (self::has($p, 'club')) { $c = self::str($p->club, 60); if ($c !== '') $st->club = $c; }
                if (self::has($p, 'account')) { $a = self::str($p->account, 40); if ($a !== '' && !self::toIban($a)) throw self::err('Číslo účtu zadej jako 123456789/0800 nebo IBAN CZ…'); $st->account = $a; }
                if (self::has($p, 'msg')) $st->msg = self::str($p->msg, 60);
                if (self::has($p, 'selfRegister')) $st->selfRegister = self::truthy($p->selfRegister);
                if (self::truthy($g('newAdminPin'))) { if (!self::pinOk(self::sv($p->newAdminPin))) throw self::err('PIN správce musí mít 4–6 číslic.'); $st->adminPin = self::sv($p->newAdminPin); }
                return ['ok' => true];
            }

            case 'bankImport': {
                $needAdmin();
                $rows = array_values(array_filter(array_map(fn($l) => self::trim($l), preg_split('/\r?\n/', self::truthy($g('text')) ? self::sv($g('text')) : '')), fn($l) => $l !== ''));
                $res = ['added' => 0, 'duplicate' => 0, 'unknown' => [], 'bad' => 0, 'paidTerms' => 0];
                foreach ($rows as $line) {
                    $parts = (str_contains($line, ';') || str_contains($line, "\t")) ? preg_split('/;|\t/', $line) : explode(',', $line);
                    $f = array_map(fn($x) => preg_replace('/^"|"$/', '', self::trim($x)), $parts);
                    $amount = self::num(preg_replace('/\s/u', '', $f[1] ?? ''), NAN);
                    $vs = preg_replace('/\D/', '', $f[2] ?? '');
                    if (!(is_int($amount) || (is_float($amount) && !is_nan($amount))) || !($amount > 0) || $vs === '') { $res['bad']++; continue; }
                    $key = implode('|', [$f[0], self::numStr($amount), $vs, self::truthy($f[3] ?? '') ? $f[3] : '']);
                    $dup = false; foreach ($s->payments as $x) if ($x->key === $key) $dup = true;
                    if ($dup) { $res['duplicate']++; continue; }
                    $pay = (object)['id' => ++$s->seq->payment, 'key' => $key, 'date' => $f[0], 'amount' => $amount, 'vs' => $vs, 'note' => self::str($f[3] ?? null, 80), 'at' => self::iso($now)];
                    $s->payments[] = $pay; $res['added']++;
                    $pl = self::byId($s->players, $vs);
                    if (!$pl) { $res['unknown'][] = $vs; $pay->unmatched = true; continue; }
                    $cnt = fn() => count(array_filter($s->signups, fn($x) => $x->playerId === $pl->id && self::get($x, 'paid') === 'confirmed'));
                    $before = $cnt();
                    $pl->credit = self::nint(($pl->credit ?? 0) + $amount); self::settle($s, $pl->id, $now);
                    $res['paidTerms'] += $cnt() - $before;
                }
                return $res;
            }
            default: throw self::err('Neznámá akce: ' . $name);
        }
    }
}
