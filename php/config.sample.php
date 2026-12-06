<?php
// Nastavení Prezenčky. Přejmenuj na config.php a uprav. Soubor se přes web nedá stáhnout.
return [
    // PIN správce pro PRVNÍ spuštění (pak se mění v aplikaci: Správa → Nastavení)
    'admin_pin' => '1234',

    // Veřejná adresa aplikace (pro odkazy v e-mailech), např. https://www.mojedomena.cz/prezencka
    'app_url' => '',

    // Odesílatel e-mailů. Na webhostingu by měl být z tvé domény, např. 'Hokej Úvoz <hokej@mojedomena.cz>'.
    // Prázdné = e-maily vypnuté (upozornění se ukážou jen v aplikaci).
    'mail_from' => '',

    // Volitelně SMTP (jinak se použije PHP mail() hostingu).
    // Websupport: smtp.websupport.cz, 465, celá e-mailová adresa a heslo schránky.
    // Gmail: smtp.gmail.com, 465, adresa a heslo aplikace.
    'smtp_host' => '',
    'smtp_port' => 465,
    'smtp_user' => '',
    'smtp_pass' => '',

    // Kde leží data (výchozí: složka data vedle api.php). Bezpečnější je složka mimo web, pokud ji hosting nabízí.
    // Soubor .php je chráněný i bez .htaccess (při přímém otevření nic nezobrazí).
    'data_file' => __DIR__ . '/data/db.php',
];
