# Prezenčka – evidence účasti na sportovních akcích

Webová aplikace, kde se hráči zařazení do týmů hlásí na konkrétní termíny akcí (např. *Hokej Úvoz*).
Inspirováno Tymuj.cz a dosavadní tabulkou *UHL_Prezencka*.

## Co umí

| Funkce | Jak to funguje |
|---|---|
| **Registr hráčů** | Aplikace si pamatuje všechny hráče, kteří se kdy zaregistrovali. Každý má **ID = variabilní symbol** (od 1001), tým(y), přezdívku, kontakt a PIN. |
| **Akce s parametry** | Název, místo, **kapacita hráčů**, **max. počet náhradníků**, **kolik dní předem se lze hlásit**, uzávěrka odhlášení (hodin před), cena za osobu, čas a délka, které týmy se smí hlásit. |
| **Termíny** | Správce vygeneruje řadu (např. každý čtvrtek, 10×). U termínu lze změnit kapacitu, přidat poznámku nebo ho zrušit. |
| **Pořadník** | Kdo se přihlásí dřív, je výš. Po naplnění kapacity jdou další na lavičku **náhradníků**. Když se někdo ze sestavy odhlásí, první náhradník **automaticky postoupí** (zapíše se do historie termínu). Kdo se odhlásí a znovu přihlásí, jde na konec. |
| **Okno přihlašování** | Přihlásit se lze nejdříve *N* dní před začátkem (stejná hodina), nejpozději do začátku. „Nepřijdu“ lze zadat kdykoli. |
| **Pravidlo „domluv si náhradu“** | Odhlášení před uzávěrkou je zdarma. Po uzávěrce je zdarma jen tehdy, když za hráče postoupí náhradník; jinak místo propadá a účast se platí (stejně jako v tabulce). Náhradníci, kteří nehráli, neplatí. |
| **QR platba** | U potvrzené účasti se zobrazí QR kód (formát SPD, ČBA) s **VS = ID hráče**, částkou a zprávou „Hokej Uvoz 10.12.“. V sekci Platby je i QR na celý dluh najednou. |
| **„Zaplatil(a) jsem“** | Hráč nahlásí odeslání platby (stav *odesláno*), správce ji potvrdí (stav *zaplaceno*). |
| **Párování s účtem** | Správa → Párování plateb: vloží se řádky z výpisu `datum;částka;VS;poznámka`. Platba se přičte hráči podle VS a uhradí jeho nejstarší nezaplacené termíny. Přeplatek zůstává jako **kredit** a sám pokryje další termíny. Duplicitní řádky se ignorují. |
| **Upozornění pro náhradníky** | Když se někdo ze sestavy odhlásí (nebo správce navýší kapacitu) a náhradník postoupí, uvidí to po otevření aplikace jako zelený pruh a dostane **e-mail** s termínem, uzávěrkou odhlášení a QR kódem k platbě. Hráč si e-mail a upozornění nastaví v sekci Platby, správce vidí přehled odeslaných upozornění. |
| **Prezenčka** | Matice hráči × termíny (hrál/zaplaceno/náhradník/nepřijde), počet odehraných, částka k úhradě. Správce kliknutím potvrzuje platby. |

## Varianty provozu

| | Kde poběží | Cena | Jak |
|---|---|---|---|
| **PHP webhosting** (doporučeno) | běžný hosting s PHP 8.0+ (např. Websupport), bez databáze | zdarma / v rámci hostingu | `npm run build:php` → nahrát obsah `dist/prezencka-php/` přes FTP, viz níže |
| **Node.js** | VPS, Render, Railway… | podle hostingu | `node server.js` |

Obě varianty používají stejné rozhraní i stejná data (`db.json` / `db.php` lze přenést). Logika existuje dvakrát (`public/core.js` a `php/core.php`) a **test shody** (`test/parity.test.js`) pouští tisíce náhodných akcí přes obě verze a hlídá, že dávají totožné výsledky. Při změně pravidel uprav obě a spusť `npm test`.

### PHP webhosting (Websupport apod.)

```bash
npm run build:php
```

Vznikne `dist/prezencka-php/` s návodem `NAVOD.txt`. Stručně:

1. V `config.php` nastav `admin_pin`, `app_url` a `mail_from` (e-mail z tvé domény). Pro SMTP vyplň i `smtp_host/port/user/pass`, jinak se použije PHP `mail()`.
2. Nahraj celý obsah složky (včetně `.htaccess`) přes FTP nebo správce souborů do kořene webu nebo podsložky.
3. V administraci hostingu zvol PHP 8.1 nebo novější.
4. Otevři web, jdi do **Správy**, přihlas se a nastav účet, týmy, akci a termíny.

Data se ukládají do `data/db.php`. Soubor začíná ochranným řádkem `<?php exit; ?>`, takže ho nejde stáhnout přes web, ani kdyby hosting ignoroval `.htaccess`. Souběžné přihlášky hlídá zámek souboru.

### Node.js

Stačí Node.js 18 nebo novější.

```bash
ADMIN_PIN=482913 node server.js
```

Pak otevři http://localhost:3000. PIN správce je `482913` (výchozí `1234` – změň ho v Nastavení). V **Správa → Nastavení** zadej číslo účtu a pak vytvoř týmy, akci a termíny.

Ukázka s vymyšlenými daty:

```bash
npm run demo
```

Testy logiky:

```bash
npm test
```

### Proměnné prostředí

| Proměnná | Význam |
|---|---|
| `PORT` | port serveru (výchozí 3000) |
| `DATA_FILE` | cesta k datům (výchozí `data/db.json`) |
| `ADMIN_PIN` | PIN správce při prvním spuštění (pak se mění v Nastavení) |
| `TZ` | časové pásmo (výchozí `Europe/Prague`) |
| `APP_URL` | veřejná adresa aplikace – odkaz v e-mailech |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | odesílání e-mailů; bez `SMTP_HOST` se upozornění ukazují jen v aplikaci |
| `DEMO=1` | při prvním spuštění vytvoří ukázková data |

**Gmail:** `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=tvuj@gmail.com`, `SMTP_PASS=` heslo aplikace (Google účet → Zabezpečení → Hesla aplikací, vyžaduje dvoufázové ověření), `MAIL_FROM="Hokej Úvoz <tvuj@gmail.com>"`. Funguje i Seznam (`smtp.seznam.cz`, 465) nebo Brevo (`smtp-relay.brevo.com`, 587). Po nastavení pošli ve Správě zkušební e-mail.

### Nasazení na Render (placené)
V repozitáři je `render.yaml` (Blueprint):

1. Na [dashboard.render.com](https://dashboard.render.com) zvol **New → Blueprint** a připoj GitHub repozitář `prezencka`.
2. Render načte `render.yaml` a zeptá se na hodnoty: `ADMIN_PIN` (4–6 číslic), `APP_URL` (zatím nech prázdné), SMTP údaje (můžeš doplnit později).
3. Potvrď **Apply**. Služba běží na plánu **Starter s 1 GB diskem** (data musí přežít restart; na Free plánu disk není a data by se při každém nasazení smazala).
4. Po nasazení zkopíruj adresu (např. `https://prezencka.onrender.com`), vlož ji do `APP_URL` v *Environment* a ulož.
5. Otevři aplikaci, přihlas se ve **Správě** PINem a nastav číslo účtu, týmy, akci a termíny.

Každý push do `main` se nasadí automaticky. Zálohu dat stáhneš ve Správě (Kopírovat zálohu), na Renderu jsou navíc denní snímky disku.

### Jiný hosting
Jde o jeden Node proces s datovým souborem – hodí se i VPS, Railway nebo Fly.io s **trvalým diskem**. Před aplikaci dej HTTPS (Caddy, nginx, nebo to zajistí hosting).

Když `index.html` otevřeš bez serveru (např. ze souboru), aplikace se spustí v **ukázkovém režimu**: data drží jen v prohlížeči.

## Struktura

```
server.js          HTTP server bez závislostí, API /api/state, /api/action, /api/backup
mailer.js          e-maily pro náhradníky (SMTP přes nodemailer)
php/               verze pro PHP webhosting: api.php, core.php (převod core.js), mail.php, config, .htaccess
scripts/build-php.js  sestaví dist/prezencka-php/ k nahrání na hosting
render.yaml        konfigurace pro Render
public/core.js     veškerá logika (pořadník, náhradníci, platby, QR, import) – sdílí server i prohlížeč
public/app.js      rozhraní (Termíny, Prezenčka, Hráči, Platby, Správa)
public/style.css   vzhled
public/vendor/     qrcode-generator (MIT)
test/              testy logiky, e-mailu a shody JS ↔ PHP
```

## Další kroky
- **Automatické párování s bankou**: napojit Fio API (`/v1/rest/periods/{token}/...`) nebo jinou banku přes cron a výsledky posílat do akce `bankImport`. Formát řádků už odpovídá.
- Přihlášení přes e-mailový odkaz místo PINu a hashované PINy v databázi.
- Při větším provozu přejít z JSON souboru na SQLite / MySQL. Logika v `core.js` / `core.php` zůstane stejná.
- QR kód přímo v e-mailu i v PHP verzi (Node verze ho už posílá jako obrázek; PHP verze posílá platební údaje textem a QR je v aplikaci).
