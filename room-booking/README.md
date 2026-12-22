# Rezervace místností

Webová appka na rezervaci 6–15 místností a prostor: jednoduchý půdorys,
3 úrovně přístupu (admin / rezervující / jen náhled) a přihlášení e-mailem
a heslem — funguje pro kohokoli, bez Microsoft nebo Google účtu. Náhled
(jen obsazenost, bez jmen a účelu) je veřejný i bez přihlášení — účet je
potřeba až na samotné vytvoření/zrušení rezervace.

Běží zdarma na **Vercelu** (hosting appky) + **Supabase** (databáze a přihlašování).

---

## Než začnete

Budete potřebovat tři účty, všechny zdarma, nic se neplatí kartou:

1. **GitHub** — https://github.com/signup
2. **Supabase** — https://supabase.com (přihlaste se přes GitHub, je to nejrychlejší)
3. **Vercel** — https://vercel.com (taky se dá přihlásit přes GitHub)

Založte si je v tomto pořadí — GitHub jako první, protože přes něj se pak
přihlásíte i do zbylých dvou.

---

## Krok 1 — Založit databázi v Supabase

1. Na https://supabase.com klikněte **New project**.
2. Dejte projektu libovolné jméno (např. `mistnosti`), zvolte heslo k databázi
   (zapamatujte si ho, ale během běžného provozu ho nebudete potřebovat) a region
   nejblíž vám (např. Frankfurt).
3. Počkejte cca minutu, než se projekt vytvoří.
4. Vlevo v menu klikněte na **SQL Editor** → **New query**.
5. Otevřete soubor [`supabase/schema.sql`](./supabase/schema.sql) z tohoto
   projektu, zkopírujte celý jeho obsah, vložte do editoru a klikněte **Run**.
   Tím vzniknou tabulky pro místnosti, rezervace a role.
6. Vlevo v menu **Authentication** → **Providers** → ujistěte se, že **Email**
   je zapnutý, a vypněte přepínač **Confirm email** (appka teď přihlašuje
   e-mailem a heslem bez nutnosti cokoli potvrzovat mailem — se zapnutým
   Confirm email by registrace nefungovala rovnou). Pak **Authentication** →
   **URL Configuration**: sem později (v kroku 4) doplníte adresu appky z
   Vercelu.
7. Vlevo v menu **Project Settings** → **API**. Odsud budete za chvíli
   potřebovat dvě hodnoty:
   - **Project URL**
   - klíč označený **anon** / **public** (případně nazvaný „publishable key")

Nechte tuto stránku otevřenou, hodnoty se budou hodit hned v dalším kroku.

---

## Krok 2 — Nahrát kód appky na GitHub

1. Stáhněte si tuto složku s appkou k sobě do počítače (rozbalte, pokud je jako .zip).
2. Na https://github.com klikněte **New repository**, dejte mu jméno
   (např. `mistnosti`), nechte ho **Private**, žádné další volby nezaškrtávejte,
   klikněte **Create repository**.
3. Na stránce nového (prázdného) repozitáře klikněte na odkaz
   **uploading an existing file**.
4. Přetáhněte myší **celý obsah** složky appky (všechny soubory a podsložky
   najednou) do okna prohlížeče. Počkejte, až se nahrají, a klikněte
   **Commit changes**.

Tím je kód appky na GitHubu a Vercel se k němu za chvíli připojí.

---

## Krok 3 — Nasadit na Vercel

1. Na https://vercel.com klikněte **Add New** → **Project**.
2. Najděte a vyberte repozitář `mistnosti`, který jste právě nahráli, klikněte **Import**.
3. V sekci **Environment Variables** přidejte dvě proměnné (hodnoty z konce Kroku 1):
   - `NEXT_PUBLIC_SUPABASE_URL` = vaše Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = váš anon/public klíč
4. Klikněte **Deploy** a počkejte cca minutu.
5. Až doběhne, dostanete adresu typu `https://mistnosti-xyz.vercel.app` —
   to je adresa vaší appky, tu budete sdílet s lidmi.

---

## Krok 4 — Propojit zpět se Supabase (důležité, jinak nedorazí přihlašovací e-maily se správným odkazem)

1. Zkopírujte adresu appky z Vercelu (`https://mistnosti-xyz.vercel.app`).
2. Vraťte se do Supabase → **Authentication** → **URL Configuration**.
3. **Site URL**: vložte adresu appky.
4. **Redirect URLs**: přidejte `https://mistnosti-xyz.vercel.app/auth/callback`.
5. Uložte.

---

## Krok 5 — Stát se prvním adminem

1. Otevřete appku na její adrese, klikněte na „Nemáte účet? Založit si ho",
   zadejte svůj e-mail a zvolte si heslo. Účet vznikne rovnou (nic se
   nepotvrzuje mailem) — zatím s právem jen „náhled".
2. V Supabase → **SQL Editor** → **New query** spusťte (s vaším skutečným e-mailem):

   ```sql
   update public.profiles set role = 'admin' where email = 'vas@email.cz';
   ```

3. Obnovte appku v prohlížeči — nahoře uvidíte odznak **Admin** a odkaz **Správa**.

---

## Krok 6 — Přidat místnosti

Nejrychlejší start: v Supabase → **SQL Editor** → **New query** vložte obsah
souboru [`supabase/seed_rooms.sql`](./supabase/seed_rooms.sql) a spusťte —
tím vznikne dočasné rozmístění (velký sál, 4 zasedačky, 5 cowork míst), než
si uděláte vlastní podle skutečného půdorysu. Je bezpečné spustit ho i
vícekrát, existující místnosti se nezdvojí.

Přejít na **Půdorys** — teď se objeví celé rozmístění. Cokoli si přejmenujte,
přesuňte nebo smažte ve **Správě**, přesně jak potřebujete.

Chcete přidat další místnost ručně? Ve **Správě** dole vyplňte formulář
**Přidat místnost** (název, typ, kapacita) a uložte, pak polohu (X/Y v
procentech, 0/0 vlevo nahoře, 100/100 vpravo dole) doladíte podle toho, jak to
vypadá na Půdorysu.

## Krok 6a — Veřejný náhled bez přihlášení

Appka teď funguje tak, že se **kdokoli s odkazem podívá na Půdorys a Denní
přehled i bez účtu**, ale jen obsazenost. Jméno a účel vidí až lidé s právem
rezervovat a admin, e-maily jen admin. Rezervovat nebo rušit rezervaci pořád jde
jen po přihlášení.

Na **novém** projektu tohle appka umí rovnou, není potřeba nic navíc — je
to součástí `schema.sql` z Kroku 1. Pokud appku provozujete déle a
`schema.sql` jste spouštěli dřív, spusťte navíc v Supabase → **SQL Editor**
obsah souboru
[`supabase/add_public_dashboard_view.sql`](./supabase/add_public_dashboard_view.sql).

## Krok 6b — Měsíční limit hodin (volitelné, podle smlouvy)

Pokud má někdo ve smlouvě smluvený počet hodin měsíčně — na **novém**
projektu je tohle už součástí `schema.sql`, nic navíc dělat nemusíte. Na
**existujícím** projektu:

1. V Supabase → **SQL Editor** → **New query** spusťte obsah souboru
   [`supabase/add_monthly_hours_limit.sql`](./supabase/add_monthly_hours_limit.sql)
   (jednou).
2. Ve **Správě** → sekce **Lidé a práva** teď u každého člověka uvidíte pole
   „Limit hodin/měsíc" — vyplňte a odklikněte mimo pole, uloží se to samo.
   Kdo limit nemá vyplněný, appka ho nijak nesleduje.
3. Sekce **Čerpání hodin** níž ukáže, kolik kdo se svým limitem za zvolený
   měsíc vyčerpal. Je to jen evidenční — **appka nikomu kvůli limitu rezervaci
   nezablokuje**, jen u přečerpaných hodin ukáže „k doúčtování", ať to jde
   podle toho vyfakturovat.

## Krok 6c — Zrušit celou sérii opakované rezervace jedním klikem (POVINNÉ, jakmile appku aktualizujete)

⚠️ Na **existujícím** projektu tohle prosím spusťte hned po nahrání téhle
verze appky — appka teď při každé (i jednorázové) rezervaci posílá do
databáze i nové pole `recurrence_group_id`. Dokud sloupec v databázi
nebude existovat, **nepůjde uložit vůbec žádná nová rezervace** (appka
ukáže „Rezervaci se nepodařilo uložit").

1. V Supabase → **SQL Editor** → **New query** spusťte obsah souboru
   [`supabase/add_recurrence_group.sql`](./supabase/add_recurrence_group.sql)
   (jednou).
2. Hotovo — rezervace (jednorázové i opakované) zase fungují a u opakovaných
   navíc přibude tlačítko „Zrušit sérii", které smaže všechny termíny dané
   série najednou.

Na **novém** projektu je tohle už součástí `schema.sql`, tenhle krok
netřeba dělat.

## Krok 6d — Skupiny místností (kdo vidí co) — nepovinné

Appka teď umí omezit, jaké místnosti/prostory daný člověk vůbec uvidí —
třeba skupina „Fixní místo" pro lidi se stálým stolem, kterým cowork
prostory nedávají smysl (jen zasedačky a Velký sál). Kdo skupinu nemá
přiřazenou, appka mu dál ukazuje úplně vše, přesně jako dosud — tenhle
krok je čistě volitelný.

Na **existujícím** projektu spusťte jednou v Supabase → **SQL Editor**
obsah souboru
[`supabase/add_room_groups.sql`](./supabase/add_room_groups.sql). Na
**novém** projektu je to už součástí `schema.sql`.

Nastavení pak celé probíhá ve **Správě**:

1. V sekci **Skupiny místností** založte skupinu (např. „Fixní místo") a
   zaškrtněte, které místnosti/prostory do ní patří (co v ní lidé uvidí).
2. V sekci **Lidé a práva** u daného člověka vyberte tu skupinu ve sloupci
   „Skupina místností".

Je to jen na úrovni zobrazení appky (Půdorys, seznam, Denní přehled) — ne
vynucené v databázi jako role/rezervace, takže někdo s přímým odkazem na
konkrétní místnost (třeba starý QR kód) se k ní pořád dostane. Kdyby bylo
potřeba tohle vynutit i natvrdo, dá se to doplnit.

## Krok 6e — Popisky a přetahování na půdorysu (volitelné)

Appka teď umí na půdorys přidat i volný text bez rezervace (např.
„Recepce", „Kuchyňka", „WC") a v admin sekci se místnosti i popisky dají
přesouvat přímo přetažením myší/prstem místo ručního přepisování čísel X/Y.

Na **existujícím** projektu spusťte jednou v Supabase → **SQL Editor**
obsah souboru
[`supabase/add_floorplan_labels.sql`](./supabase/add_floorplan_labels.sql).
Na **novém** projektu je to už součástí `schema.sql`.

Ve **Správě** přibyla sekce **Půdorys — rozmístění**:

1. Novou sekci najdete hned pod „Místnosti a prostory".
2. Nový popisek přidáte dole přes „+ Nový popisek" — objeví se uprostřed
   půdorysu.
3. Místnost i popisek přetáhnete myší (na telefonu/tabletu prstem) přímo
   na požadované místo — pozice se uloží hned po puštění, není potřeba nic
   dalšího ukládat.
4. Text popisku jde přejmenovat v tabulce pod půdorysem, smazat jde tam
   taky.

Popisky se zobrazují i veřejně na Půdorysu v appce (jen jako text, nejde
na ně kliknout ani rezervovat).

## Krok 6f — Moje rezervace, úprava času a týdenní přehled

Žádný nový krok v Supabase, jen novinky v appce samotné, žádná databázová
změna:

- **Tlačítko „Moje rezervace"** hned pod horní lištou (viditelné po
  přihlášení) ukáže všechny vaše nadcházející rezervace napříč
  místnostmi na jednom místě — nemusíte hledat, ve které místnosti jste
  si co zarezervovali.
- U každé rezervace (tady i v panelu konkrétní místnosti) je teď kromě
  „Zrušit" i tlačítko **„Upravit čas"** — otevře se krátký formulář
  přímo na místě, kde jde změnit datum i čas Od–Do, bez rušení a
  zakládání nové rezervace. Jde jen o vlastní rezervace (admin může
  upravit i cizí).
- **Denní přehled** dostal přepínač **Den / Týden** — Týden ukáže
  obsazenost všech místností na 7 dní najednou v tabulce (týden začíná
  pondělím). Šipky ◀ ▶ pak v tomto režimu listují po celých týdnech.
- Opravena chyba, kdy tlačítko „Další den" u Denního přehledu u některých
  časových pásem (včetně českého) nic neudělalo — počítalo datum přes
  UTC, což se v létě/zimě posunulo o den jinam, než čekáte. Teď appka
  počítá vždy s místním datem.

## Krok 6g — Kalendář jako v Google Calendari, přejmenování "Stůl" a vzhled podle brand manuálu

Zase žádná databázová změna, jen appka samotná:

- **Denní přehled je teď interaktivní** — klikněte na volné místo u dané
  místnosti a appka rovnou otevře rezervaci na ten čas (zaokrouhlený na
  čtvrthodiny). Vlastní rezervaci (admin i cizí) jde přímo v přehledu
  **přetáhnout** na jiný čas myší/prstem — uloží se to hned po puštění.
  Klik na existující termín (bez přetažení) ukáže kartičku s tím, kdo si
  ho zarezervoval a s jakým popisem/účelem, včetně možnosti ho rovnou
  zrušit. V Týdenním přehledu jde stejně tak kliknout na prázdný den u
  místnosti a založit rezervaci (na výchozí čas 9–10).
- Typ místnosti **"Prostor" je přejmenovaný na "Stůl"** všude v appce
  (výběr typu ve Správě, štítky u položek, seznam na Půdorysu) — lépe to
  sedí na jednotlivá cowork místa.
- **Vzhled appky teď vychází z brand manuálu Business Gate** — hlavní
  písmo Work Sans, časy/kódy místností Helvetica, a jako jediný barevný
  akcent brand červená (`#E31E24`) místo původní modré. Tlačítka, karty
  a vstupní pole mají zaoblenější rohy a jemné stíny/přechody při najetí
  myší — appka by měla působit měkčeji a sjednoceně se zbytkem značky.

## Krok 6h — Přetahování mezi místnostmi, logo a sjednocené nadpisy sekcí

Zase žádná databázová změna:

- V Denním přehledu teď jde termín přetáhnout **i do jiné místnosti**, ne
  jen na jiný čas — stačí ho přetáhnout myší/prstem svisle do jiného
  řádku a pustit. Řádek, nad kterým se zrovna termín drží, se jemně
  podbarví, ať je jasné, kam se po puštění přesune. Přesun se uloží
  stejně jako u změny času — pokud je cílová místnost v tu chvíli
  obsazená, appka to nahlásí a přesun vrátí zpátky.
- Appka teď na pár místech ukazuje skutečné **logo Business Gate**
  (hlavička appky, přihlašovací obrazovka, nastavení hesla) — vytažené
  přímo z dodaného brand manuálu.
- Hlavní nadpisy sekcí (ve Správě i Denním/Týdenním přehledu) mají nový
  jednotný styl — bílý text na červeném podkladu, podle vzoru nadpisů
  přímo z brand manuálu.

## Krok 6i — Doplnit chybějící právo na úpravu rezervace v databázi (POVINNÉ, jakmile appku aktualizujete)

⚠️ Tohle je skutečná příčina, proč se přetažení termínu (na jiný čas i do
jiné místnosti) a tlačítko „Upravit čas" navenek tvářily, že proběhly (v
prohlížeči to chvíli vypadalo správně), ale po přenačtení dat se to vrátilo
zpátky — appka měla v databázi právo rezervaci vytvořit a smazat, ale nikdy
ne **upravit**. Bez tohohle kroku se žádná úprava existující rezervace
natrvalo neuloží, ani na novém, ani na starém projektu.

1. V Supabase → **SQL Editor** → **New query** spusťte obsah souboru
   [`supabase/add_bookings_update_policy.sql`](./supabase/add_bookings_update_policy.sql)
   (jednou).
2. Hotovo — přetažení termínu (čas i místnost) a „Upravit čas" se od teď
   ukládají natrvalo.

Na **novém** projektu je tohle už součástí `schema.sql`, tenhle krok netřeba
dělat.

## Krok 6j — Oprava práv, pravidla rezervací a soukromí (POVINNÉ, na pořadí záleží)

1. **Hned** spusťte v Supabase → SQL Editor
   [`supabase/2026-12-22_1_prava_a_pravidla.sql`](./supabase/2026-12-22_1_prava_a_pravidla.sql).
   Funguje i se starou verzí appky.
2. Nasaďte novou verzi appky na Vercel. Bez skriptu 1 by ukazovala prázdný kalendář.
3. Potom spusťte
   [`supabase/2026-12-22_2_soukromi.sql`](./supabase/2026-12-22_2_soukromi.sql).
   Před nasazením ne, stará verze by po něm ukazovala prázdný kalendář.

Databáze pak sama odmítne rezervaci trvale obsazeného místa, místnosti mimo
skupinu, v minulosti (admin smí) a delší než 24 hodin. U nové instalace stačí
`schema.sql`, tyhle skripty jsou v něm už zahrnuté.

---

## Krok 7 — Přidat lidem práva

- Kdokoli s odkazem na appku si může sám založit účet e-mailem a heslem, ale
  nově příchozí mají automaticky jen právo **náhled**.
- Ve **Správě** → sekce **Lidé a práva** uvidíte každého, kdo se aspoň jednou
  přihlásil, a můžete mu nastavit **Rezervující** (může si sám rezervovat a
  rušit vlastní rezervace) nebo **Admin** (spravuje vše).

## Krok 8 — QR kódy pro last-minute rezervaci od dveří

Ve **Správě** dole je teď sekce **QR kódy pro rezervaci od dveří** — appka
vygeneruje QR kód pro každou místnost/prostor (funguje hned, nic se nikde
nemusí nastavovat). Naskenování mobilem otevře appku rovnou na rezervačním
panelu té konkrétní místnosti a čas „od" má předvyplněný na „teď" — kdo
místnost potřebuje hned, zvládne rezervaci na pár klepnutí, bez hledání
místnosti v seznamu.

- Kliknutím na „Otevřít QR" se obrázek otevře v nové záložce — tam ho jde
  uložit (nebo rovnou vytisknout) a nalepit u dveří.
- **Stáhnout PDF** — zaškrtněte, které místnosti chcete (nebo „Vybrat
  vše"), a appka vygeneruje jedno PDF ke stažení a tisku: kartička s
  názvem místnosti a QR kódem, 6 na stránku A4 (2×3), připravené k
  rozstříhání a nalepení u dveří.
- QR kódy se od teď generují přímo v appce (dřív přes veřejnou službu
  `api.qrserver.com`) — nikam se tak neposílá ani adresa appky, funguje to
  i bez připojení k té službě.
- Kdo QR naskenuje bez účtu, appka mu obsazenost i tak ukáže — teprve na
  samotné „Zarezervovat" ho appka pošle na přihlášení a po přihlášení ho
  vrátí přesně zpátky na stejnou místnost.

## Krok 9 — Skutečný půdorys budovy, po patrech (POVINNÉ, jakmile appku aktualizujete)

Sekce „Půdorys" teď místo prázdné mřížky ukazuje skutečný plánek budovy
(3 patra — Přízemí, 1. patro, 2. patro) na pozadí, s přepínáním pater
nahoře. Na mobilu je plánek v malém náhledu, tlačítkem „⤢ Zobrazit půdorys"
jde otevřít na celou obrazovku, kde jde plánek přiblížit sevřením prstů
(pinch-to-zoom) — přesně proto, aby šel číst i na malém displeji.

Plánek jsme oproti originálnímu exportu trochu upravili, ať sedí k appce:
zdi jsou v tmavě modré (stejná barva jako zbytek appky) místo černé, dveře
jsou tenčí a světlejší (ať nepůsobí tak nápadně), schodiště má český popisek
a odstranili jsme automaticky vygenerovaný anglický text a jedno umyvadlo
navíc v mezipatře. Plánek je uložený přímo v appce (`public/floorplans/`),
nikam se nenačítá zvenčí, takže funguje i bez připojení k žádné externí
službě.

1. V Supabase → **SQL Editor** → **New query** spusťte postupně obsah
   souborů [`supabase/add_floors.sql`](./supabase/add_floors.sql) a
   [`supabase/add_room_size.sql`](./supabase/add_room_size.sql) (obojí
   jednou) — přidají sloupec „patro" k místnostem a popiskům a sloupce pro
   skutečnou velikost místnosti na plánku.
2. ⚠️ **Všechny stávající místnosti a popisky mají po tomhle kroku patro
   nezařazené** (appka je dál normálně ukáže v seznamech a jde přes ně
   rezervovat, jen se nezobrazí na žádném konkrétním půdorysu, dokud jim
   patro nepřiřadíte). U každé místnosti/prostoru a popisku ve **Správě**
   (tabulka místností i tabulka popisků, a formuláře pro nové) teď je
   sloupec/pole „Patro" — nastavte ho na skutečné patro dané místnosti.
3. Po nastavení patra se místnost/popisek objeví v editoru „Půdorys —
   rozmístění" na příslušné záložce patra — tam ho pak přetáhněte na
   správné místo na skutečném plánku (stará pozice byla odhadnutá na
   prázdné mřížce, takže s reálným obrázkem pod ní typicky nesedí a je
   potřeba doladit).
4. U zasedaček (nebo jakékoli místnosti) navíc jde chytit malý čtvereček
   v pravém dolním rohu kartičky a roztáhnout ji tak, aby na plánku
   opravdu odpovídala velikostí skutečné místnosti — místo malé kartičky
   na jednom bodě se pak ukáže obdélník přes celou plochu dané místnosti.
   Jde nastavit i přesně čísly ve sloupcích „Šířka %" / „Výška %" v
   tabulce místností. Neroztažené místnosti (bez šířky/výšky) se dál
   ukazují jako dřív, jako malá kartička — nic se jim nerozbije.

*(Přemýšleli jsme i nad „crazy" variantou — interaktivní 3D model budovy,
kde se kliknutím na patro zobrazí jeho plánek. Pro tři patra a tenhle účel
by to ale bylo zbytečně složité na výrobu i údržbu bez reálného přínosu
navíc — záložky pater dělají přesně to samé jedním klepnutím a jsou
mnohem jednodušší na pochopení i úpravu do budoucna.)*

## Krok 10 — Trvale obsazené místo (POVINNÉ, jakmile appku aktualizujete)

Pro fixní místo přiřazené natrvalo konkrétnímu člověku/firmě, mimo běžný
kalendář rezervací (např. stůl, který má někdo dlouhodobě pronajatý).

1. V Supabase → **SQL Editor** → **New query** spusťte obsah souboru
   [`supabase/add_permanent_occupant.sql`](./supabase/add_permanent_occupant.sql)
   (jednou) — přidá sloupec k místnostem.
2. Ve **Správě** v tabulce „Místnosti a stoly" je nový sloupec „Trvale
   obsazeno (kým)" — stačí do něj napsat jméno/firmu a uložit (jde i přes
   „Uložit vše"). Appka od té chvíle tuhle místnost/stůl všude ukáže jako
   obsazenou (🔒 v seznamu i na půdorysu) a nedovolí přes ni založit novou
   rezervaci — kdo na ni klikne, uvidí jen hlášku, kdo/co ji má, bez
   rezervačního formuláře.
3. Uvolnění je stejně jednoduché — smažte text v tom poli a uložte,
   místnost je hned zase normálně volná k rezervaci jako dřív.

## Krok 11 — Doladění editoru půdorysu, kalendáře a trvale obsazených míst (POVINNÉ, jakmile appku aktualizujete)

Doladění na základě zpětné vazby po Kroku 9 a 10 — chování editoru
rozmístění, vzhled trvale obsazených míst a možnost si v kalendáři
schovat, co uživatele nezajímá.

1. V Supabase → **SQL Editor** → **New query** spusťte obsah souboru
   [`supabase/add_label_rotated.sql`](./supabase/add_label_rotated.sql)
   (jednou) — přidá sloupec pro otočení popisku.
2. **Roztahování na plánku teď drží pevný roh.** Dřív se místnost při
   tažení za rožek zvětšovala/zmenšovala rovnoměrně na obě strany od
   středu, což nepůsobilo přirozeně. Teď zůstává protější roh na místě a
   roste/zmenšuje se jen ta strana, za kterou taháte — jako běžné
   přeškálování okna.
3. **Otočení popisku o 90° („naležato").** U úzkých a vysokých místností
   se název často nevejde vodorovně. V editoru „Půdorys — rozmístění" má
   teď každá kartička v levém horním rohu malé kolečko s ⟳ — kliknutím se
   text uvnitř otočí na výšku. Netýká se pozice/tažení, jen se otáčí text.
4. **Sloupce „Poloha X/Y" a „Šířka/Výška" v tabulce místností jsou teď
   schované za přepínačem** „Zobrazit/Skrýt pozice a velikosti" nad
   tabulkou — běžně se totiž nepoužívají (nastavují se tažením na
   plánku), a bez nich je tabulka mnohem přehlednější. Tlačítko „Uložit
   vše" je teď umístěné pod tabulkou, vpravo.
5. **Trvale obsazené zasedačky/stoly mají sytější tmavě červenou** i ve
   „vybarveném" (roztaženém) zobrazení na plánku — dřív splývaly s
   normální (aktuálně obsazenou) barvou.
6. **Zasedačky vs. stoly na plánku vypadají jinak.** Zasedačky (uzavřené
   místnosti se zdmi) mají po roztažení na skutečnou velikost ostré rohy
   a sytější výplň, ať vizuálně zapadnou do zdí plánku. Otevřené stoly/
   cowork prostory zůstávají zaoblené a jemnější, protože nemají zdi, ke
   kterým by se „přichytily". Tohle rozlišení používá stávající pole
   „Typ" (zasedačka/prostor) — žádné nové zaškrtávátko jsme nepřidávali,
   ať appka zbytečně nepřibývá o další volbu navíc. Pokud by tohle
   nesedělo s tím, jak to bylo myšlené (např. že chcete rozlišit i
   „otevřenou" zasedačku bez dveří od běžné), dejte vědět, přidáme
   samostatné pole.
7. **Trvale obsazené místo teď svítí i v Denním a Týdenním přehledu** —
   celý řádek/buňka je tmavě červená s nápisem „🔒 Trvale obsazeno –
   [jméno]" a nejde do ní kliknout ani přetáhnout rezervaci, stejně jako
   na plánku a v seznamu místností.
8. **Uživatel si teď může sám vybrat, co chce v přehledu (kalendáři)
   vidět** — nad Denním/Týdenním přehledem jsou dvě zaškrtávátka
   „Zasedačky" a „Stoly / cowork". Platí to navíc k tomu, co uživateli
   povolíte vy ve skupinách místností (Krok 6d) — nejdřív appka ukáže jen
   místnosti, které má uživatel povolené, a z těch mu pak jde ještě
   odškrtnout typ, který ho aktuálně nezajímá. Je to jen jeho osobní
   nastavení uložené v prohlížeči (ne v databázi) — na jiném zařízení
   nebo v jiném prohlížeči uvidí zase všechno podle svých práv.

## Přihlašování — e-mail a heslo

- Appka používá klasické přihlášení e-mailem a heslem, ne odkaz do e-mailu —
  lidé se tak budou přihlašovat opakovaně, aniž by pokaždé čekali na e-mail
  (a naráželi na limit 2 e-maily/hodinu, viz níže).
- Nový člověk si účet založí sám tlačítkem „Nemáte účet? Založit si ho" na
  přihlašovací stránce — účet vznikne rovnou, žádné potvrzování e-mailem.
- Kdo si dřív účet vytvořil starým způsobem (přes odkaz v e-mailu) a heslo
  ještě nemá, nastaví si ho přes „Zapomenuté heslo?" — přijde mu e-mail
  s odkazem na nastavení hesla, pak už se přihlašuje normálně heslem.
- „Zapomenuté heslo" pořád posílá e-mail (Supabase), takže Gmail SMTP (viz
  Krok 1 a poznámka níže) je i tak dobré mít nastavené — jen se používá
  mnohem méně často než dřív, kdy šel e-mail při každém přihlášení.

---

## Jak appka funguje

- **Půdorys** — klikněte na místnost, otevře se panel s nadcházejícími
  rezervacemi a (pokud máte právo) formulářem na novou rezervaci.
- **Denní přehled** pod půdorysem ukazuje všechny místnosti najednou na jedné
  časové ose pro zvolený den (šipky ◀ ▶, tlačítko „Dnes" nebo datum přepnou
  den) — kdo je kde a kdy, na jeden pohled, bez proklikávání jednotlivých
  místností. Tlačítka ◀ „Dnes" ▶ mají na telefonu větší dotykovou plochu
  (min. 44×44 px), ať se do nich spolehlivě trefí prst.
- Databáze sama hlídá, aby se dvě rezervace stejné místnosti nepřekrývaly —
  při kolizi appka ukáže hlášku a rezervaci neuloží.
- Rezervaci může zrušit její autor, nebo admin za kohokoli.
- **Na telefonu** (úzká obrazovka) se vizuální půdorys schová a zůstává jen
  seznam — zasedačky rovnou vypsané, cowork a ostatní prostory schované za
  rozklikávacím „Cowork a další prostory". Na širší obrazovce (počítač,
  tablet naležato) je to naopak — vizuální půdorys, bez duplicitního seznamu
  pod ním. Denní přehled pod tím se na úzké obrazovce nemačká donekonečna —
  rozjede se vodorovně a dá se v něm posouvat prstem doleva/doprava.
- **Rezervační panel na telefonu** se otevře rovnou (i po naskenování QR
  kódu) bez blikání či poskakování stránky, formulář „Nová rezervace" je
  hned pod názvem místnosti (nemusí se rolovat přes seznam obsazenosti) a
  hlavička s křížkem na zavření zůstává nahoře i při rolování.
- **Hlavička appky na telefonu** je jeden úzký řádek s logem a přepínačem
  ☰ — teprve po klepnutí se pod ním rozbalí odznak role, e-mail, odkazy
  Správa/Půdorys a Odhlásit. Appka se tak vždy vejde na šířku obrazovky;
  vodorovně se dá posouvat jen Denní přehled (a širší tabulky ve Správě,
  v jejich vlastním rámečku) — nikdy celá stránka.
- **Opakovaná rezervace** — u formuláře „Nová rezervace" jde zvolit
  „Opakování": každý týden nebo jednou za měsíc, se stejným časem Od–Do,
  až do zadaného konce (pole „Opakovat do"). Appka založí rezervaci pro
  každý termín zvlášť (nejvýš 60 najednou, jako pojistka proti překlepu
  v datu) a napíše, kolik jich vzniklo — pokud je nějaký termín obsazený,
  ten jeden přeskočí a napíše který, ostatní založí normálně. U každého
  termínu jde v seznamu „Nadcházející rezervace" zrušit buď jen on sám
  („Zrušit"), nebo celá série najednou („Zrušit sérii") — stejně tak ve
  Správě u sekce „Poslední rezervace" tlačítkem „Smazat sérii". Vyžaduje
  Krok 6c níž.
- **Skupiny místností** — komu je přiřazená (viz Krok 6d), appka mu na
  Půdorysu, v seznamu i v Denním přehledu ukáže jen místnosti/prostory z
  jeho skupiny. Bez přiřazené skupiny appka pořád ukazuje úplně vše.
- **Limit hodin** se počítá jen z rezervací zasedaček — cowork a další
  prostory se do vyčerpaného limitu nezapočítávají.
- Vše (kdo co smí) je vynucené přímo v databázi (Row Level Security), ne jen
  v zobrazení appky — i kdyby si někdo zkoušel upravovat požadavky napřímo,
  databáze cizí práva neumožní.

### Přehled toho, co si kdo rezervoval

- Ve **Správě** → **Čerpání hodin** klikněte u kohokoli na „Zobrazit
  rezervace" — rozbalí se seznam všech jeho rezervací za zvolený měsíc
  (i těch, co se do limitu nepočítají — u nich appka napíše „nepočítá se
  do limitu").
- Ve **Správě** → **Poslední rezervace** je nahoře filtr „Kdo" — vybere se
  konkrétní člověk a tabulka (posledních 100 rezervací celkem) se
  zobrazí jen za něj.

### Pokud i po nahrání appka posílá anonymní návštěvníky rovnou na přihlášení

Appka má náhled (Půdorys, Denní přehled) veřejný i bez přihlášení — na to
slouží soubory `middleware.ts`, `app/page.tsx` a `app/dashboard/page.tsx`.
Pokud po nahrání zkoušíte appku v anonymním okně a pořád vás to hodí na
`/login`, nejčastější příčina je, že se do GitHubu nenahrál úplně každý
soubor z balíčku (typicky právě `middleware.ts`, protože leží přímo v
kořeni složky appky, ne v žádné podsložce — snadno se přehlédne). Zkontrolujte
na GitHubu, že soubor `middleware.ts` existuje a obsahuje `"/dashboard"` v
seznamu veřejných cest, a ve Vercelu na záložce **Deployments**, že poslední
nasazení odpovídá poslednímu commitu na GitHubu. Pak zkuste anonymní okno
znovu s natvrdo obnovenou stránkou (Ctrl/Cmd+Shift+R).

## Náklady a limity zdarma úrovní

- **Vercel Hobby**: zdarma navždy pro nekomerční/interní použití, 100 GB
  přenosu měsíčně — na tuto appku víc než dost.
- **Supabase Free**: zdarma, 500 MB databáze, 50 000 aktivních uživatelů
  měsíčně. Jedno upozornění: pokud appku 7 dní v kuse nikdo nepoužije,
  Supabase projekt automaticky „uspí" a je potřeba ho ručně probudit
  kliknutím v Supabase dashboardu (data zůstanou zachovaná).

## Případné rozšíření (ne v této verzi)

- E-mailové připomínky před rezervací
- Export rezervací do Outlooku/Google Kalendáře (.ics)
- Přetahování místností myší na půdorysu (teď se poloha zadává čísly ve Správě)
- Nahrávání vlastního obrázku půdorysu na pozadí
