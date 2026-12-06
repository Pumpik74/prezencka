<?php
// Spustí scénář akcí přes PHP verzi logiky a vypíše výsledky (pro test/parity.test.js).
declare(strict_types=1);
date_default_timezone_set('Europe/Prague');
require __DIR__ . '/../php/core.php';
$sc = json_decode(file_get_contents($argv[1]));
$s = Core::emptyState();
$results = [];
foreach ($sc->steps as $st) {
    try { $results[] = ['ok' => Core::act($s, $st->name, $st->payload ?? null, $st->auth ?? null, (int)$st->now)]; }
    catch (UserErr $e) { $results[] = ['err' => $e->getMessage()]; }
    catch (Throwable $e) { $results[] = ['crash' => get_class($e) . ': ' . $e->getMessage() . ' @' . $e->getLine()]; }
}
$bal = [];
foreach ($s->players as $p) $bal[(string)$p->id] = Core::balance($s, $p->id, (int)$sc->end);
$ib = [];
foreach (['123456789/0800', '19-2000145399/0800', 'CZ6508000000192000145399', '0100-1/0100', 'x/0800'] as $a) $ib[] = Core::toIban($a);
echo json_encode(['results' => $results, 'state' => $s, 'pub' => Core::publicState($s, false), 'bal' => $bal, 'iban' => $ib,
    'msg' => array_map(fn($t) => Core::paymentMsg($s, $t), $s->terms)], JSON_UNESCAPED_UNICODE);
