# ⚖️ KAMU BÍRÓSÁG

Új belépés és regisztráció: [AUTH_BEALLITAS.md](AUTH_BEALLITAS.md). Az e-mailes fiókok önállóan működnek; a Google-, Discord- és jelszó-visszaállítási beállításokat ez az útmutató tartalmazza. Vendégként továbbra is lehet játszani.

Online multiplayer party játék 3–12 játékosnak, **Discord hanggal**.

A játék a tárgyalást vezeti le: kiosztja a szerepeket, megmutatja a vádat és a titkos kártyákat, méri, ki mennyi ideig beszélhet, és lebonyolítja a szavazást. A vádbeszéd és a védekezés **élőszóban, Discordon** zajlik – a szöveges csevegő külön működik. A hangulat teljesen komolytalan, de "hivatalos" bírósági körítéssel – ráadásul **rendőrségi nyilvántartásos lobbyval**: körözési plakátokkal, bögrefotó-kártyákkal és futószalagos rendőrségi hírekkel.

A kiadási ág 3D nézetét, helyi indítását és ellenőrzését a [kiadási jegyzet](docs/KIADAS-1.0.md) ismerteti.

## A lobby: rendőrségi faliújság

- **KI VAGY TE, GYANÚSÍTOTT?** – nem kell gépelni: a baráti társaság tagjai **bögrefotó-kártyákon** jelennek meg (magasságmérő csíkos háttér, névtábla, jelvény, titulus, eddigi számai). Rákattintasz, és ezzel a névvel lépsz be. Aki már bent van egy szobában, annak a kártyája szürke, **„MÁR ŐRIZETBEN"** pecséttel.
- **Új gyanúsított** – vendégek saját nevet írhatnak; ők „Ismeretlen tettes" titulust és random vicces priuszt kapnak.
- A bent lévők **KÖRÖZÉS – WANTED plakátokon** látszanak a faliújságon: név, jelvény, titulus, priusz, **vérdíj** (a pontszámból: pl. „3 lángos és egy sör"), és „Elítélve: Xx | Felmentve: Yx". Új plakát rajzszög-animációval tűződik fel, kilépő leesik. A legtöbbet elítéltnek **„KÖZELLENSÉG №1"** szalag jár, a házigazdának **„A TÁRGYALÁS VEZETŐJE"** pecsét. Pár plakátot **piros nyomozós fonál** köt össze.
- A játékmód-választó **ügyiratmappa**: „ÜGYSZÁM: MINECRAFT" stb., a kiválasztottakon piros **AKTÍV ÜGY** pecsét.
- A szobakód **„ÜGYIRAT SZÁMA"** dobozban van, mellette Discord-link másoló és **QR-kód**: a telefonnal beolvasva azonnal a szobába kerülsz (kattintásra nagyít).
- **AFK-védelem** is épül a menetbe: a vádemelés, a szavazás és a kihívás-szavazás **automatikusan lezárul** (2–3 perc), ha valaki nem reagál – az ítéletet a leadott szavazatok döntik el, a hiányzó kihívás-szavazatok nem teljesítettnek számítanak, így egy kiesett játékos nem állítja le az estét.
- Lent **futószalag** fut a véletlenszerű rendőrségi hírekkel a bent lévőkről („RENDKÍVÜLI: [név] ismét 'pill'-t írt…").

## Bűnügyi nyilvántartás (data/stats.json)

A szerver név szerint megjegyzi az előre megadott játékosokra: **hányiszor volt vádlott, hányszor bűnös, hányszor ártatlan, hány díjat nyert**. Ez a `data/stats.json`-be íródik, és a bögrefotókon + plakátokon jelenik meg. (Ha az ingyenes tárhely újraindul és a fájl elveszik, lenullázódik – ez nem baj.) Törlésed/zerozni a fájlt üres `{}`-re állítva tudod.

## A játék menete (minden kör)

1. **VÁDEMELÉS** – mindenki képernyőjén megjelenik az abszurd vád. Bárki megnyomhatja a „Felolvastam!" gombot.
2. **FELKÉSZÜLÉS (30 mp)** – az ügyész titokban **3 bizonyítékkártyát** kap, a vádlott **1 alibikártyát**, a védőügyvéd **2 trükkkártyát**. Ezeket csak ők látják!
3. **VÁDBESZÉD (60 mp)** – nagy felirat: „AZ ÜGYÉSZ BESZÉL" + visszaszámláló. „Végeztem" gombbal időt lehet spórolni.
4. **VÉDEKEZÉS (60 mp)** – ugyanígy, a vádlottal.
5. **VÉDŐÜGYVÉD (45 mp)** – 5+ játékosnál: a védőügyvéd trükkjeivel erősíti a védelmet.
6. **MEGLEPETÉS TANÚ (30 mp)** – egy esküdt titokban tanúkártyát kap, és ő dönti el, kinek segít. (A házigazda ki-be kapcsolhatja.)
7. **ZÁRÓSZÓ (20–20 mp)** – először az ügyész, aztán a vádlott.
8. **ÍTÉLET** – az esküdtek titkosan szavaznak: BŰNÖS vagy ÁRTATLAN. Dobpergés, kalapácsütés, majd a bíró kihirdeti az eredményt *és azt is, ki hogyan szavazott*.

> **AFK-védelem:** a fenti 1. (vádemelés) és a 8. (szavazás) lépés, valamint a kihívás-szavazás időzítővel is rendelkezik – lejáratkor automatikusan továbblép, az ítéletet a leadott szavazatok döntik el, a hiányzó kihívás-szavazat nem teljesítettnek számít.

## Extrák

- **TILTAKOZOM!** – az ellenfél a beszéd alatt tiltakozhat a másik beszéde közben: nagy animáció + hang, a beszédóra megáll, a beszélő 20 mp-ig védekezik, majd a kör bírója fixen 15 mp-en belül dönt. Jogos: a tiltakozó mindig +30 mp-et kap a következő saját beszédéhez. Nem jogos (vagy a bíró nem dönt időben): a tiltakozó a következő saját beszédének 30%-át elveszíti. Ha a tiltakozónak nincs több beszéde, nincs hatása; a megszakított beszélő ideje nem változik. Játékosonként beszédfázisonként 1, körönként legfeljebb 2 tiltakozás.
- **Reakciógombok** az esküdteknek (😂 💀 🤡 🔥 👏) – az emoji átrepül mindenki képernyőjén. A legtöbb 😂-t kapó beszélő **Közönségkedvenc** bónuszt kap.
- **Kihíváskártyák** – ügyész és vádlott titkos beszéd-kihívást kap („Suttogva beszélj", „Használd a 'pogácsa' szót háromszor"…). Alapból a kör bírója dönt, kihívásonként 20 mp alatt; időtúllépés = nem sikerült. Teljesítés +2, nehezítés +4 pont. Az esküdtek szavazása a lobbyban választható.
- **Esküdt-kérdés (keresztkérdés)** – opcionális, a házigazda kapcsolja be a lobbi beállításai között (alapból ki; `juryQuestions`, `questionSeconds` 10–40 mp). A beszédek alatt (vádbeszédtől a vádlott zárószaváig) minden esküdt a ❓ gombbal **egy** rövid (3–100 karakteres) kérdést küldhet be az ügyésznek vagy a vádlottnak; a szöveg a csevegő szűrőjén megy át, a némított játékos nem kérdezhet, a kérdés a fázisig titkos (csak a darabszám látszik). A zárószavak után, ha van kérdés, **KERESZTKÉRDÉS** fázis jön: legfeljebb 2 kérdés (lehetőleg egy-egy az ügyésznek és a vádlottnak), az idő kérdésenként `questionSeconds`; a megszólított élőszóban válaszol, és a **VÁLASZOLTAM ✓** gombbal jelzi (ha mindenki kész, megy a szavazás, különben az időzítő viszi tovább, így AFK-biztos). Pontot nem ad, a pontozás változatlan. A botok is kérdeznek (kb. 30% eséllyel) és válaszolnak. Tesztek: `npm run test:jury`, `npm run test:jury-ui`.
- **„Rendet a teremben!"** – csak a kör bírója használhatja, kalapácsütéssel.
- **Hang- és képi visszajelzés az ítéletnél** – a kalapácsütés után a BŰNÖS lehangoló akkordot, vörös villanást és rázkódást, a FELMENTÉS csillogó dúr futamot, zöld villanást és szálló békegalambokat kap (egyhangú ítéletnél fanfár is); a szavazógomb kattintásra visszajelez. A **hang-némítás** és a **„kevesebb mozgás"** kapcsoló a játékban az info-sávban, a névválasztón/menün/lobbin a bal felső sarokban érhető el, közös állapotot (`kb_muted`, `kb_reducedMotion`) használnak; kevesebb mozgásnál a rázkódás, galambok és konfetti elmaradnak, a hang marad.
- **Vicces ítéletek** – bűnösség esetén 60-féle büntetés („3 hónap közösségi munka egy kacsaúsztatóban"), felmentés esetén gyanakvó felmentő szövegek.
- **Bírósági jegyzőkönyv** – minden tárgyalás után letölthető PNG-kép, amit be lehet dobni a Discordra.
- **Játék vége** – ranglista, konfetti és díjak: A legjobb ügyvéd, A legnagyobb bűnöző, Közönségkedvenc, Kihívás bajnok. + „Új tárgyalás" gomb.

## Tartalom – data/cards.json

A teljes tartalom (vádak, kártyák, kihívások, büntetések) a **[data/cards.json](data/cards.json)** fájlban van, játékmódok szerint rendezve. A kódban nincs beégetett tartalom – új kártyát ott tudsz hozzáadni.

### Játékmódok

- **R.E.P.O.**, **CS:GO/CS2**, **PUBG**, **Minecraft**, **Roblox és ingyenes játékok**, **Buli**, **Goose Goose Duck**, **Among Us**, **Valorant**, **Fortnite**, **EA FC / FIFA**, **League of Legends**, **Halloween** (a témák a `data/cards.json` kulcsaiból jönnek, új téma felvétele ott történik); a játékosok saját csomagokat is készíthetnek (Kártyaműhely, lásd `KARTYAMUHELY.md`)
- A házigazda a lobbyban több módot is bejelölhet, és van **VEGYES** gomb (mindet bejelöli) – több mód esetén körönként sorsolódik, melyik vezeti a tárgyalást.
- A kiválasztott módon belül minden szerep csak az ahhoz a módhoz tartozó kártyákat kapja.
- A **„Minden módban használható kihívások"** (`altalanos` blokk) bármelyik módhoz hozzákeverednek; a **nehezítések** ritkábban jönnek (kb. 20% eséllyel) és **dupla pontot** érnek.
- A `[játékos]` jelölés helyére véletlen másik játékos (sosem a vádlott) neve kerül, a `[vádlott]` helyére a vádlotté.
- Ha egy mód kártyái elfogynak, a pakli automatikusan újrakeveredik.

### Új játékos (barát) hozzáadása a nyilvántartáshoz

Nyisd meg a `data/players.json`-t, és vegyél fel egy új bejegyzést a `players` tömbbe:

```json
{
  "nev": "ÚjBarát [KLUB]",
  "jelveny": "KLUB",
  "titulus": "A titokzatos újonc",
  "priusz": "Amit tett, azt nem mondjuk el itt."
}
```

- `jelveny` lehet üres string (`""`), ha nincs.
- A `priusz` a plakáton kézzel írt jegyzetként jelenik meg.
- A statisztikáját (elítélve/felmentve) a játék magától kezdi számolni a `stats.json`-ben, a név alapján.
- Újraindítás (`npm start`) után már választható a bögrefotóképernyőn.
- Priusz-sablonok a vendégeknek: a `vendeg_priuszok` lista ugyanebben a fájlban.

### Új kártya hozzáadása

Nyisd meg a `data/cards.json` fájlt, és írd az új szöveget a megfelelő mód listájába. Példa:

```json
"minecraft": {
  "vadak": [
    "Felgyújtotta [játékos] házát, mert \"csak meg akarta nézni, ég-e a fa\".",
    "IDE ÍRD AZ ÚJ VÁDAT"
  ]
}
```

- A módok kulcsai: `repo`, `cs`, `pubg`, `minecraft`, `roblox`, `buli`, és az `altalanos` (közös kihívások + nehezítések).
- Minden módhoz tartozhat: `vadak`, `bizonyitekok`, `alibik`, `trukkok` (védőügyvéd), `tanuk`, `kihivasok`, `buntetesek`.
- Indítsd újra a szervert (`npm start`) a módosítás után.
- A szövegekben a `[játékos]` és `[vádlott]` helyőrzőket használhatod.

### Kártya-visszajelzés

Az ítélet után és a kör végén minden játékos 😂 / 👎 szavazatot adhat a kör vádjára (pontot nem ad). A szavazatok névtelenül, összesítve gyűlnek a `data/cardfeedback.json`-ban (`cardfeedback.js`; külső adatbázisba is feltöltődik), és csak a beépített témák kártyáira vonatkoznak (egyéni vád és közösségi csomag nem). Az `/admin` **Kártyák** lapján a leggyengébb vádak elöl látszanak (rendezés, minimum szavazatszám); a lecserélt kártya szavazatai maguktól kihullnak, egy kártyáé kézzel is törölhető. Tesztek: `npm run test:cardfb`, `npm run test:cardfb-ui`.

### Napi küldetések és bolt

- **Pénznem:** pogácsa 🍪, a fiók pénztárcájában (`user.shop` a fiókfájlban / az adatbázisban). Csak bejelentkezett fiók kaphat jutalmat.
- **Küldetések:** `data/quests.json` (három szint: könnyű 40, közepes 70, nehéz 120 pogácsa, szintenként 12 sablon; a napi bónusz +50, a `bonusJutalom`). A `quests.js` a naptári nap (Europe/Budapest) alapján, determinisztikusan, a `2026-01-01` kezdőnaptól számolva választ: naponta 3 küldetés, bármelyik napra (365 napra és tovább) előre kiszámolható; a legrégebben használt sablon kerül sorra, így egyenletesen forognak, egymást követő napokon nincs ismétlés, és egy napon belül nincs két azonos mérőszám. A haladást a szerver a játékból számolja (`daily` számlálók a `stats.json`-ben).
- **Bolt:** `data/shop.json` (tárgyak: kártyakeret, kártyaháttér, névhatás, pecsét, felirat; ár, ritkaság). Új tárgyhoz: vegyél fel egy bejegyzést a `targyak` tömbbe (a keretek, hátterek és névhatások CSS osztálya `cos-frame-<név>`, `cos-bg-<név>`, `cos-name-<név>` a `public/style.css`-ben; a pecsét és a felirat `text` mezője a megjelenő szöveg).
- **Szezonális tárgyak:** a `targyak` bejegyzésén `"szezon": "<azonosító>"`, a szezonokat a `szezonok` tömb írja le (`tol` / `ig`: `"HH-NN"`, minden évben ismétlődik, az évhatáron átnyúló is jó, pl. `12-15` … `01-06`). Szezonon kívül a tárgy nem vehető és nem ajándékozható (a szerver dönt, `seasonInfo` a `shop.js`-ben); a már megvett tárgy megmarad. Jelenleg: Halloween (okt. 20 – nov. 2: `frame_pumpkin`, `bg_haunted`), Karácsony (dec. 15 – jan. 6: `frame_holly`, `bg_snowfall`).
- **Ajándékozás:** `POST /api/shop/gift { friendId, itemId }` – csak kölcsönös barátnak, a küldő fizeti az árat, a tárgy a barát tulajdonába kerül (egy mentésben), ha neki még nincs meg; naponta legfeljebb 5 ajándék. A barát privát üzenetet (`🎁 Ajándékot küldtem neked: …`) és `gift_received` értesítést kap.
- **Szerep-karakterek (courtroom):** a karakterek az OpenArt 3D grafikákból készült, átlátszó, 3:4-es WebP szerep-képek (`assets/roles/`, jelenleg 72 kép / 15 avatár; a többi avatár az eredeti portréját + szerep-jelvényt kapja). Feldolgozás: `scripts/build-role-assets.js` (zöld-kulcs, fejméret-normalizálás), megjelenítés: `public/avatar-roles.js` (`getRoleAvatar`, `ROLE_LAYOUT` / `AVATAR_ROLE_ADJUSTMENTS`) + `court.css`. Részletek: **docs/ROLE-ASSETS.md**. Tesztek: `npm run test:roles-sprites`, `npm run test:roles-ui`.
- **Filmes játékélmény (bemutató-réteg):** szerep-felfedés a tárgyalás elején („TE VAGY A BÍRÓ…”), fázis-stingerek, kihívás-eredmény (✓ SIKERÜLT / ✕ NEM SIKERÜLT), kalapácsos ítélethirdetés (BŰNÖS! / ÁRTATLAN!), idle-mozgású karakterek, a küldő fölött felpattanó reakciók, kártya-animációk, animált kör-összegző és győztes-spotlight. Csak megjelenít: a szabályokat és az állapotot a szerver adja; csökkentett mozgásnál minden információ megmarad. Hangok: szintetizált tartalék + opcionális hangfájlok (`assets/audio/README.md`), opcionális belépő-videó (`assets/video/README.md`) – fájl nélkül is teljes. Részletek: **docs/CINEMA.md**. Teszt: `npm run test:cinema`.
- **Feloldható tárgyak (Discord-háttér):** a `targyak` bejegyzésén `"feloldas": "<szolgáltató>"` (jelenleg: `bg_discord`, `"feloldas": "discord"`): nem vásárolható és nem ajándékozható (`/buy`, `/gift` 403), a fiók ELLENŐRZÖTT állapota adja: ha a fiókhoz Discord van kötve (`user.providers.discord`, a Discord-oldali ellenőrzött e-mail után), a `shopOf` az `owned` listához adja – a tárolt `owned`-ba nem kerül (`storable`), így az összekapcsolással együtt jár, és megszűnik vele. Összekapcsoláskor / Discord-belépéskor / Discord-regisztrációkor az `auth.js` meghívja a `shop.onProviderLinked`-et, ami EGYSZER (`shop.offered`) automatikusan felveszi, ha a kártyahát még üres; utána a játékos szabadon levehet / cserélhet, nem vesszük vissza. A kinézet a `cos-bg-discord` CSS-osztály (sötét Discord-kék, pontrács, mozgó fénysáv; a szöveg olvasható marad), logó nélkül. A boltban összekapcsolás nélkül az "ÖSSZEKAPCSOLOM" gomb a FIÓKOM ablakot nyitja. Új feloldható tárgyhoz: katalógus-bejegyzés + `UNLOCKS` szabály a `shop.js`-ben + CSS-osztály. Teszt: `npm run test:discord` (szerver, 8; a `test/rules.js` is futtatja), `npm run test:discord-ui` (böngésző, 7).
- **Biztonság:** a vásárlás, felvétel és jutalom-átvétel a szerveren dől el (`shop.js`); a többi játékoshoz csak a ténylegesen megvásárolt, felvett tárgy jut el, a szerver a bejelentkezett fiók alapján teszi a profilra.
- **Tesztek:** `npm run test:shop` (a `test/rules.js` is futtatja).

### Barátlista

- **Kapcsolatok:** a fiókban (`user.social`: barátok, beérkező/elküldött kérések, letiltottak, láthatóság). A fiókfájllal együtt mentődnek (és kerülnek a külső adatbázisba), a kérések offline állapotban is megmaradnak.
- **Online állapot:** memóriában (`social.js`), a socketekből. A socket a bejelentkezett fiókjával egy rövid életű, egyszer használható jeggyel azonosítja magát (`POST /api/friends/ticket`, majd `identify` socket-esemény), mert a süti a socket létrejöttekor rögzül. Ugyanez adja a bolt-tárgyak és a `profile.acct` jelző hitelességét. A barát állapota a láthatósági beállítása szerint szűkített: `all` (online + szoba), `online` (csak online), `hidden` (offline-nak látszik).
- **Valós idejű frissítés:** `friends_refresh` socket-esemény a barátoknak, ha valaki online lesz/kilép/szobát vált; `friend_invite` a szobai meghívó (csak lobbiból, csak barátnak, 15 mp-es korlát).
- **Végpontok:** `/api/friends/` `state`, `ticket`, `request`, `accept`, `decline`, `cancel`, `remove`, `block`, `unblock`, `settings` (mind bejelentkezést kér, JSON + eredet-ellenőrzés, sebességkorlát). Limitek: 100 barát, 30 függő kérés, 100 letiltott.
- **Privát üzenetek:** csak kölcsönös barátok között (`GET /api/friends/dm/:userId`, `POST /dm/send`, `POST /dm/read`; `dm_msg` / `dm_sent` socket-esemény). A tároló a `dms.js` (`data/dms.json`, beszélgetésenként az utolsó 60 üzenet, olvasási jelölők); mentés után a külső adatbázisba is feltöltődik (`dms` dokumentum), így újraindítás után is megvan. 500 karakter, vezérlő- és bidi-karakterek kiszedve (`textclean.js`), 0,7 mp köz. A barátság megszűnésekor (eltávolítás / letiltás) a beszélgetés törlődik.
- **Online értesítés:** ha egy barát offline → online lép (és nem láthatatlan), a barátai `friend_online` eseményt kapnak, ha be van kapcsolva (`notifyOnline`, alapból igen). Újracsatlakozásokra 5 percig nem szólunk újra.
- **Tesztek:** `npm run test:social` és `npm run test:dm` (valódi szerver, HTTP + socket); a `test/rules.js` is futtatja.

### Ranglista (heti és összesített)

- **Végpont:** `GET /api/leaderboard?period=heti|osszes&metric=pont|gyozelem|artatlan|kihivas|jatek&me=<név>` (nyilvános, csak olvasható, percenként 60 kérés / cím). Válasz: a top 20 (helyezés, név, érték, `legend` jelző), a `me` név helyezése akkor is, ha nincs az élmezőnyben, a hét kezdete és a heti nullázásig hátralévő idő.
- **Számok:** a statisztika (`data/stats.json`, név szerint) mellé minden esemény a heti számlálót is növeli (`weekly: { week, counts }`, a hét hétfőtől vasárnapig tart, Budapest szerint); új héten a régi számok már nem számítanak. A logika a `leaderboard.js` tiszta modulban van (azonos érték: a kevesebb játékkal elért előz, egyenlők azonos helyezést kapnak). Csak a saját mutató-kulcsok érvényesek (`__proto__` stb. nem).
- **Kliens:** `public/ranking.js` (🏆 RANGLISTA gomb a profilnál). **Tesztek:** `npm run test:leaderboard`.

### Fiók a legendás tesztelőknek (igénylő-link)

Minden legendás tesztelő a saját kártyájához kapcsolt fiókot kaphat: egy egyszer használható **igénylő-linket** küldesz neki, megnyitja, a saját e-mail címével és jelszavával regisztrál, és a fiókja a legenda pontos nevén jön létre (a név, a keret, a háttér és a statisztika az övé). A jelszavakat te sem látod.

1. **Titok beállítása a tárhelyen:** a Renderen egy új környezeti változó: `LEGEND_SECRET` = egy hosszú, véletlen szöveg (legalább 16 karakter). Ezt csak te ismered, ne commitold, ne oszd meg.
2. **Linkek előállítása a gépeden** (ugyanazzal a titokkal):
   ```powershell
   $env:LEGEND_SECRET = '<a titok>'; node scripts/legend-links.js https://test-1-ndkt.onrender.com
   ```
   A szkript mind a 6 legendának kiír egy linket (`/?legend=<név>&claim=<kód>`). A kód a titokból és a névből számolt HMAC, a szerver újraszámolja, nincs tárolt kód.
3. **A tesztelő** megnyitja a linkjét → a regisztrációs űrlapon a neve zárolva van, megadja az e-mailjét és jelszavát → kész. Egy legendát egyszer lehet igényelni. Az igényelt kártyát attól kezdve csak a gazdája használhatja (bejelentkezve); a névválasztón mások számára „A GAZDÁJÁÉ” felirattal zárolt. A neve nem módosítható, a vicces szövegei igen. Később Google/Discord is összekapcsolható a fiókhoz.
4. **Tesztek:** `npm run test:claims`.

### Csevegő és névszabály

- **Csevegő:** `chat_send` socket-esemény (csak szobában), a szoba tagjai `chat_msg`-ként kapják. A szerver az utolsó 80 üzenetet tartja a szoba memóriájában (`game.chatLog`), belépéskor/újracsatlakozáskor a join válasz `chat` mezője hozza. Szűrés: 280 karakter, vezérlő- és irány-átíró karakterek kiszedve, 4 üzenet / 6 mp, azonos üzenet 4 mp-en belül nem ismételhető. A kliens mindent szövegként (escape-elve) jelenít meg. A bejelentkezett játékos letiltottjának üzenete nem megy neki (élőben és az előzményben sem), az ilyen szűrés szerveren történik, a belső fiók-azonosító nem kerül ki.
- **Közös tér (globális csevegő + hirdetőtábla):** `board_sub` (feliratkozás: előzmény + aktuális hirdetések), `board_send`, `board_ad`, `board_ad_remove`; `board_msg` / `board_ads` jönnek vissza. A közös téren használt nevet a szerver adja (szobában a játékos neve, bejelentkezve a fiók neve, vendégnél a szabad megadott név; legenda nevén vendég nem írhat). A hirdetés a hirdető szobájának kódját teszi közzé (a kódot a szerver adja): csak lobbiból, szobánként egy, 3 percenként egy hirdetés / fiók, legfeljebb 20 percig él, és lekerül, ha a szoba elindult, megtelt vagy kiürült. Üzenetkorlát: 240 karakter, 1,5 mp köz, 6 üzenet / 30 mp. Az utolsó 100 üzenet a memóriában él.
- **Elhelyezés (kliens, `public/chat.js`):** lebegő panel (névválasztó, menü, keskeny lobbi), dokkolt (lobbi, ≥1560 px: a tartalom odébb tolódik, nem takar), beágyazott (játék: a ponttábla-oldalsáv CSEVEGŐ füle).
- **Névszabály (szerver, `nameProblem` a `server.js`-ben):** regisztrált játékos nevét csak a bejelentkezett tulajdonosa használhatja; a nyilvántartott (legendás) nevek csak pontosan, a kártyájukkal; a kis/nagybetűs, ékezet-egyesített változat tilos (`kyrashi`, `KYRASHI`); a vendég-névmezőbe a legenda pontos neve sem írható (`check_name` + `guest`). A szobában a nevek eleve egyediek. A szabály `create_room` / `join_room` (új belépő) esetén is érvényes, nem csak a kliensben.
- **Tesztek:** `npm run test:chat` (a `test/rules.js` is futtatja).

### Védőügyvéd

5 vagy több játékosnál a körben megjelenik a **védőügyvéd**: 2 titkos trükkkártyát kap, a vádlott után **45 mp-et** beszél, és **ártatlan ítéletnél ő is pontot kap** a vádlottal együtt.

### Üzemeltetés: hibanapló, mentések, admin oldal

- **Hibanapló** (`errorlog.js`): a váratlan hibák (socket-kezelők, HTTP-útvonalak, nem elkapott kivételek, sikertelen adatbázis-mentés / levélküldés) és a böngészőben elkapott hibák (`public/report.js` → `POST /api/client-error`, percenként 8 jelentés IP-nként) egy bejegyzésbe vonva, darabszámmal. Ami nem a játékból jön, nem kerül be (`client-noise.js`): a fájl nélküli „Script error.” (idegen, beszúrt szkript – pl. alkalmazásbeli böngésző), a víruskereső / böngésző-bővítmény / localhost okozta CSP-sértés és a bővítmény-fájlok hibái (teszt: `npm run test:client-noise`). Fajtánként 50 bejegyzés; az e-mail címek, hosszú tokenek és adatbázis-címek kimaradnak. Fájl: `data/errors.json` (`KB_ERRORS_FILE`), és az adatbázisban is megmarad.
- **Admin oldal** (`/admin`, `admin.js`): az `ADMIN_TOKEN` környezeti változó (legalább 24 karakter) bekapcsolja; nélküle 404. Áttekintés, **fiókok** (lista, létrehozás, ideiglenes jelszó), hibák, mentések, próbalevél, kézi jelszó-visszaállító link. Rossz tokennel 10 próba / 10 perc.
- **Fiókok az admin oldalon és kötelező jelszócsere** (`admin.js` + `auth.js`, `public/admin.js`, `public/auth.js`): a **Fiókok** kártyán látod az összes regisztrált fiókot (név, e-mail, belépési mód, legenda, regisztráció és utolsó belépés ideje, jelszó-kivonat soha), kereshetően. Itt hozhatsz létre fiókot bárkinek (egyenként, vagy soronként `név; e-mail` listával, legfeljebb 40-et egyszerre), opcionálisan **legendás kártyához kötve** (a fiók a legenda nevét, címét, avatárját kapja; a legenda pontos nevét a név mezőbe írva is). A rendszer **ideiglenes jelszót** készít (12 véletlen karakter, `Kp7x-Qm3a-Zt9R`, 14 napig érvényes), amit **egyszer** látsz az eredmény-panelen (másolható üzenettel); a szerver csak a scrypt-kivonatát tárolja, nem naplózza, és e-mailben nem küldi. A játékos ezzel lép be, és a belépéskor **kötelező, nem bezárható ablakban saját jelszót kell választania** (`POST /api/auth/change-password`: a mostani jelszó + új 12–128 karakter, más mint a mostani). Addig a fiók **korlátozott**: a státusz látja (`mustChangePassword`), de a profil, barátok, bolt, privát üzenet, törlés és a socket-azonosítás elutasítja (a többi modul vendégként látja; `auth.session()` null), így a játékba nem lehet bejutni. A csere után a többi munkamenet kilép, az ideiglenes jelszó megszűnik, a fiók megnyílik. Lejárt ideiglenes jelszóval nem lehet belépni (az admin új ideiglenes jelszót ad a listában). A jelszó-visszaállító link használata is megszünteti a kényszert. Útvonalak: `GET/POST /api/admin/accounts`, `POST /accounts/bulk`, `POST /accounts/temp-password`, `POST /accounts/delete`. **Törlés:** a fiók végleg megszűnik (munkamenetek, visszaállító tokenek, a barátlisták / kérések / tiltások, privát üzenetek, a névhez kötött statisztika és az élő kapcsolatok is – ugyanaz az út, mint a játékos saját törlése: `removeAccount` + `onDelete`); a szerver csak a felhasználónév pontos megadásával (kis/nagybetűre nem érzékenyen) fogadja el, a felületen egy fióknál a név, több fióknál a `TÖRLÖM` szó begépelése kell. A legendás kártya statisztikája megmarad, a legenda újra odaadható. **Felület:** fülek (a választás F5 után megmarad; lásd lent: Admin műszerfal), összesítő kártyák (kattintásra a fülre ugranak), szűrő-gombok számlálóval (új jelszót kell választania / lejárt / legenda / Google-Discord / még nem lépett be), keresés, rendezés, kijelölés és tömeges új ideiglenes jelszó / törlés. A játékosnak a jelszót Discordon add át; csak ideiglenes jelszót adj, a végleges jelszavát sosem látod.
- **Adatbázis-mentés**: naponta egy pillanatkép a Neonban (`kb_backup`, a legutóbbi 14 marad), `npm run db-backup` helyi másolathoz, `npm run db-restore` visszaállításhoz – részletek a **[TAROLAS.md](TAROLAS.md)**-ben.
- **Jogi oldalak**: impresszum, adatkezelési tájékoztató, felhasználási feltételek és játékszabályok (`/impresszum`, `/adatkezeles`, `/felhasznalasi-feltetelek`); a regisztrációhoz az elfogadás kötelező. Az üzemeltetői adatok környezeti változókból jönnek: **[LEGAL_BEALLITAS.md](LEGAL_BEALLITAS.md)**.
- **E-mailek (Resend)**: regisztráció-megerősítés, üdvözlő, jelszó-visszaállítás, jelszóváltozás, játékmeghívó, biztonsági értesítő; egységes, e-mail-kompatibilis arculat. Beállítás: **[EMAIL_BEALLITAS.md](EMAIL_BEALLITAS.md)**. Levélküldés nélkül az admin oldalon kézi jelszó-link készíthető.
- Teszt: `npm run test:ops` (17 ellenőrzés), a mentésekre a `npm run test:storage` (14), az admin fiókokra és a kötelező jelszócserére `npm run test:accounts` (szerver, 19; a `test/rules.js` is futtatja) és `npm run test:accounts-ui` (böngésző, 22: admin oldal asztali és mobil méreten, törlés, kijelölés, jelszócsere-ablak).

### Visszaélés-védelem (mit ellenőriz a szerver, és mit nem hisz el a kliensnek)

- **Kiléted a szerver tudja:** minden játékeseményt a socket szerver-oldali munkamenetéhez kötött `playerId` alapján dönt el, a kliens csak a kérést küldi. Szavazni csak a kör szavazó-esküdtjei tudnak, **egyszer** (a szavazat végleges); a kihívást és a tiltakozást csak az adott ügy bírója dönti el; indítás, beállítás, kirúgás, bot, továbblépés csak a házigazdáé; „Rendet a teremben" csak a körbíróé.
- **Ülés-átvétel:** egy játékos ülésére csak a szobától kapott munkamenet-token birtokosa térhet vissza. A botok ülését senki nem veheti át, és a kliens nem adhat magának `bot_` azonosítót.
- **Mass assignment:** a kliens profiljából csak a vicces cím, a priusz és a jelvény fogadható el; a fiók-jelzést, a kozmetikumokat és a legenda-kereteket kizárólag a szerver állítja (azonosított fiók alapján). A beállítások és a saját vádak fertőtlenítve, határok közé szorítva érkeznek.
- **Sebességkorlátok:** 20 socket-esemény/mp kapcsolatonként; csevegő, közös tér, privát üzenet, ajándék, barátkérés, hibajelentés, ranglista, QR és admin-próbálkozás külön korláttal; reakciók ~4/mp játékosonként; az avatár-mentés 3 mp-enként.
- **Szoba- és kapcsolat-spam:** egy címről egyszerre legfeljebb 6 szoba (`MAX_ROOMS_PER_IP`) és 60 nyitott kapcsolat (`MAX_SOCKETS_PER_IP`) lehet; a szándékosan elhagyott, üres lobbi-szoba azonnal megszűnik, így a szoba-spam nem tölti meg a 50 helyet.
- **Moderáció (jelentés és némítás)** (`moderation.js`): a csevegő üzenetei mellett ⚑ gomb (szoba és közös tér); ugyanaz a jelentő egy üzenetet egyszer jelenthet, a sajátját nem, jelentőnként 10 percenként legfeljebb 6 (`REPORTS_PER_10_MIN`). A közös tér üzenete 3 különböző jelentő után automatikusan lekerül mindenkiről (`board_remove`). A szoba házigazdája a 🔇 gombbal némíthat valakit a szobai csevegőben (`chat_mute`; csak a házigazda, magát és botot nem; a némítás játékos-azonosítóhoz ÉS névhez kötött, ezért újracsatlakozással nem kerülhető meg, és a játékos-listában `chatMuted`-ként látszik). Az `/admin` oldal **Jelentések és némítások** része: a jelentett üzenet szövege, a küldő neve és a jelentők; **Némítás** 1 órára / 1 napra (legfeljebb 7 nap), **Üzenet elrejtése** (közös tér), **Elvet**, aktív némítások **Feloldása**. Az üzemeltetői némítás a közös térre és a szobai csevegőre is vonatkozik: a fiókos küldőt a fiók-azonosítója, a vendéget az IP-lenyomata (hash) szerint állítja meg, így a közös IP mögötti másik fiók nem sérül, de a némított fiók vendégként sem kerüli meg. A kulcsok sosem hagyják el a szervert (az admin lista csak rövid címkét kap). A jelentések és a némítások fájlban (`data/moderation.json`, `KB_MODERATION_FILE`) és a külső adatbázisban is megmaradnak, így az újraindítás nem oldja fel a némítást.
- **Közönségkedvenc:** a beszélő (és a csapattársa) nevetése nem számít, más játékostól körönként egy beszélőnek legfeljebb 5 😂.
- **HTTP-fejlécek** (`security-headers.js`, minden válaszra): `Content-Security-Policy` (`script-src 'self'`: csak a saját szkriptek futnak, nincs inline szkript és eval; stílus inline is lehet, a betűtípus a Google Fontsról jön; kapcsolat csak a saját oldalra), `frame-ancestors 'none'` + `X-Frame-Options: DENY` (az oldal nem ágyazható be), `nosniff`, `Referrer-Policy`, `Permissions-Policy` (nincs kamera / mikrofon / hely / fizetés), HSTS csak HTTPS-en (fél év, aldomain nélkül). **Új külső szkriptet vagy inline `<script>`-et / `on…=` eseménykezelőt ne adj az oldalhoz**: a CSP letiltja (a `test/security.js` ezt ellenőrzi). Ha mégis blokkol valamit, a böngésző `securitypolicyviolation` jelzése az `/admin` hibalistájába kerül („CSP: …").
- **Titkok:** az API-kulcsok, az adatbázis-cím, az `ADMIN_TOKEN` és a `LEGEND_SECRET` csak a szerver környezeti változóiban élnek; a böngészőbe, a repóba és a naplóba nem kerülnek. A játék nem hív fizetős külső (AI) szolgáltatást, és nincs fizetés sem.
- **Adatbázis:** csak a szerver éri el (a kliens soha nem kapcsolódik közvetlenül a Neonhoz), ezért sorszintű hozzáférés-szabály (RLS) nem szükséges.
- **Adatvédelem – adatkérés és fiók-törlés** (a profil ablak FIÓK részében, a súgóban az ADATVÉDELEM szakasz írja le a felhasználónak):
  - `GET /api/account/export`: a bejelentkezett felhasználó saját adatai JSON-ban (fiók, barátok, bolt, statisztika, privát üzenetek); jelszó-hash, munkamenet és token nincs benne; 10 percenként legfeljebb 5 kérés.
  - `POST /api/auth/delete`: végleges törlés újra-azonosítással (jelszavas fióknál `password`, jelszó nélkülinél – Google/Discord – a felhasználónév begépelése: `confirmName`). Egy mentésben megszűnik a fiók, a munkamenetei és a tokenjei, és kikerül a többi fiók barátlistájából / kéréseiből / tiltásaiból; utána a `server.js` `onDelete` kezelője törli a privát üzeneteket (`dms.purgeUser`) és a névhez kötött statisztikát, bontja az élő kapcsolatokat, és frissíti a barátok listáját. A legendás kártya statisztikája megmarad (azt a kártyán játszott játékok adják), a legenda újra igényelhető. A Neon-pillanatképekben a törölt adat legfeljebb 14 napig még szerepelhet.
- Teszt: `npm run test:moderation` (10 ellenőrzés: házigazdai némítás, jelentés, automatikus elrejtés, admin némítás, újraindítás), `npm run test:privacy` (9 ellenőrzés: adatkérés, törlés, barátok, üzenetek, statisztika, legenda, CSRF); `npm run test:security` (15 ellenőrzés: ülés-átvétel, szoba- és kapcsolat-spam, avatár, szavazat, nevetés, QR, fejlécek).

## Botokkal tesztelés

Egyedül is ki tudod próbálni a teljes játékot: a házigazda a lobbyban botokat adhat a szobához, és ők önállóan levezetik a tárgyalást.

- **🤖 Bot hozzáadása** – a lobbyban, csak a házigazda láthatja (max. 12 fő összesen, beleértve téged is). A botok rendőrségi plakátot kapnak **„🤖 TESZT-BOT"** pecséttel: *Robi, a Robot*, *Géza, a Gép*, *Szintetikus Sári* és *Kábeles Károly*.
- **🤖 Bot eltávolítása** – egyet kivesz a szobából (lobbi fázisban).
- A botok **mindent megcsinálnak helyetted**: felolvasják a vádat, tartják a beszédet, tiltakoznak, reagálnak, tanúnak állnak, szavaznak és leveszik a kihívás-szavazást is. Te csak nézed – vagy szólász be Discordon.
- A botok **nem íródnak be a `data/stats.json`-be**, és nem rontják el a barátaid számaiét.
- A botok szerveroldali játékosok: nem kell hozzájuk böngésző-ablak sem.

> Tipp: a leggyorsabb egyedüli teszt – hozz létre egy szobát, nyomj 3× **Bot hozzáadása**, majd **Tárgyalás indítása**. Az egész tárgyalás így is végigfut, amíg a botok időzítői engedik.

## Helyi futtatás

```bash
npm install
npm start
```

Ezután nyisd meg: **http://localhost:3000**

A port átírható: `PORT=8080 npm start`

### Egyszeri bevezető (intro)

Első indításkor (új látogatónak / a letöltött alkalmazás első megnyitásakor) egyszer **5 diás bevezető** jön: cím, ügyész, vádlott, esküdtek, hangban játszatok (a meglévő szerep-képekkel és a játék magyar terem-hátterével, új grafika nélkül). Lapozás: TOVÁBB, pontok, nyilak, húzás; bármikor KIHAGYOM / Esc. Fájlok: `public/intro-boot.js` (a `<head>-ben dönt), `intro.js`, `intro.css`, az `index.html` elején a `#introOverlay`. Szabályok: nem jön, ha van `kb_introSeen` vagy `kb_helpSeen` a böngészőtárban, szobalinkkel / tárgyalás-linkkel (`?room=`, `?court=`) érkezőnek, és automatizált böngészőben (`navigator.webdriver`, így a tesztek nem akadnak el); `?intro=1` kényszeríti. Végigvitelkor (KEZDJÜK!) a `kb_introSeen` és a `kb_helpSeen` is beáll (az útmutató az első belépéskor nem nyílik meg magától), kihagyáskor csak a `kb_introSeen`. A súgó ablak **▶ BEVEZETŐ** gombja újra megnyitja. Teszt: `npm run test:intro`.

### Telefon fekvő módban

A játék Android / iPhone **fekvő** tájolásban is használható (800×360 – 932×430). A `public/style.css` végén a `@media (orientation: landscape) and (max-height: 520px)` blokkok gondoskodnak róla: a lebegő gombok (Hibajelentés, Csevegő) csak ikonok, a súgó kitölti a képernyőt (a lábléc-gomb rejtve), a KÖR VÉGE lista és a ponttábla sorai tömörek, a névválasztó és a lobbi kártyái kisebbek; 900 px alatt a ponttábla **jobbról becsúszó oldalfiók** (a lenti PONTOK-sáv helyett). A **`public/phone.css`** (utolsóként töltődik) a telefon / alkalmazás nézet külön rétege: (1) biztonsági terület (`--safe-t/r/b/l`, `viewport-fit=cover`; a tesztek a `--force-safe-l/r` értékkel szimulálják a kameralyukat; a `html` háttere sötét, így nincs fehér sáv), (2) fekvő telefonon a fedvények (szerep-felfedés, bevezető, bizonyíték, kihívás, ítélet, győztes), a KÁRTYÁIM pakli / tálca és az értesítés a kis képernyőhöz méretezve; a fedvény alatt a pakli elbújik. A `manifest.webmanifest` teljes képernyőt (`display_override`) és fekvő tájolást kér (telepített alkalmazásként). **Valódi játék több telefonnal:** `npm run test:phone-game` öt fekvő mobil-nézettel (640×360, 740×360, 800×360, 851×393, 932×430; érintés, Android-UA) és egy bottal két teljes játékot játszik végig (3 kör bíró-móddal + esküdt-kérdéssel, majd 1 kör esküdt-móddal); minden fázisban méri, hogy nincs kilógó vagy takart gomb és vízszintes görgetés, a gombokat érintéssel nyomja, szavazás közben egy telefon frissít (utána is szavaznia kell); képernyőképek: `PHONE_SHOTS=<mappa>`, méretek: `PHONE_SIZES=800x360,932x430` (kb. 10 perc). A nyitott KÁRTYÁIM tálca fekvő telefonon fázisváltáskor becsukódik (alatta vannak a fő gombok), 900 px fölött a ponttábla-sáv előtt ér véget. Teszt: `npm run test:landscape` (három méreten: asztali böngésző mobil-emulációval, kovácsolt játékállapotokkal; `LAND_SIZES=800x360,915x412`, képernyőképek: `LAND_SHOTS=<mappa>`). Valódi telefonon is érdemes végignézni.

### Játékbeli hang (béta)

Discord nélkül is lehet beszélni: **WebRTC**, a játékosok között közvetlenül (mesh); a szerver csak a kapcsolatfelvételt (SDP) közvetíti (`voice_signal`, csak a hangban lévő, ugyanabban a szobában lévő játékosnak), a hangot nem kapja meg és nem tárolja. Kapcsolat: nyilvános Google STUN, közvetítő (TURN) nélkül – egyes mobilnetek / routerek mögött a kapcsolat nem jön létre. **Alapból kikapcsolva:** a szerveren a `KB_VOICE=1` kapcsolja be (helyben alapból be, a Renderen ki), utána a házigazda szobánként (lobbi: **🎙️ Hang bekapcsolása (béta)**); legfeljebb `KB_VOICE_MAX` (alapból 8) fő. Bekapcsolt szerveren a `Permissions-Policy` a saját oldalnak engedi a mikrofont (`microphone=(self)`), egyébként tiltja. **Játékhoz igazítva:** a beszédek alatt csak a beszélő és a bíró mikrofonja él (a többieké automatikusan némul, 🤫); tiltakozásnál a tiltakozó, a beszélő és a bíró; keresztkérdésnél a kérdezők, a megszólítottak és a bíró; máskor mindenki; a kézi némítás (🔇) erősebb. A játék felső sávjában a 🎙️ gomb: belépés / némítás. Kliens: `public/voice.js`. Teszt: `npm run test:voice` (két böngészőlap valódi WebRTC-kapcsolata a Chromium kamu mikrofonjával: kapcsolat, beérkező RTP-csomagok, automatikus és kézi némítás, létszám-korlát, a jelzés csak a célhoz). Élesítés előtti teendők (adatkezelési szöveg, Play-űrlap): `PLAY_ADATLAP.md` 9. pont.

### Néző mód (stream, OBS)

A lobbi **📺 Nézői link** gombja a `https://kamubirosag.com/?watch=KÓD` címet másolja: ezzel a tárgyalás **játékos nélkül** nézhető (a stream nézői, vagy OBS böngészőforrásként, pl. 1920×1080). A néző nem játékos: nem foglal helyet a szobában, nem tud szavazni / beszélni / reagálni, és a szervertől csak a **nyilvános** állapotot kapja (`watch_state`, a `publicState(null)`: titkos kártya, saját kihívás, bírói figyelő nélkül); a reakciók, a tiltakozás, a kalapács és a bírócsere neki is látszik, a "TE VAGY A …" felfedés nem. Nincs belépés / névválasztó; a kezelőgombok, a KÁRTYÁIM pakli, a csevegő és a lebegő gombok rejtve (`public/watch.css`). A játékosok látják a nézőszámot (📺 N néző). Szobánként legfeljebb `KB_MAX_WATCHERS` (alapból 40) néző; a szoba megszűnésekor a néző értesítést kap. Fájlok: `public/watch-boot.js` (fejléc), `public/watch.js`, `public/watch.css`; szerver: `watch_room`. Teszt: `npm run test:watch`.

### Kiérdemelhető jelvények

14 jelvény a meglévő, név szerinti statisztikából (új adatot nem tárol, a korábbi játékok is beszámítanak): pl. 🎖️ Első tárgyalás (1 játék), ⚖️ Veterán (10), 🏛️ Törzsvendég (50), 🥇 Győztes / 👑 Bajnok (1 / 5 győzelem), 🔥 Rettegett vádló, 🛡️ Sztárügyvéd, 🦹 Visszaeső, 😇 Tiszta kéz, 🔨 Bírói talár, 👁️ Koronatanú, 🎭 Kihívás-mester, 🏆 Díjazott, 💯 Pontgyűjtő. A küszöbök adatként (`key` / `min`) a `public/badges.js`-ben; a sorrend a rang. Megjelenik a lobbi plakátján és a névválasztó kártyáján (a legrangosabbak, a többi „+N”), a profilban mind (megszerzett / még elérhető). Új jelvénynél értesítés (a már látottak név szerint a böngészőben: `kb_badges_seen:<név>`; az első alkalommal csak megjegyzi). Teszt: `npm run test:badges`.

### Belépőoldal (a tárgyalóterem ajtaja)

A belépő a menü látványvilágában: a login-videó / állókép a beégetett felirat nélkül (a kép felső ~32%-a a képernyőn kívül, a háttér a képernyőhöz rögzítve), fénysugár, por; előtér-figura szándékosan nincs (csak a háttér, `test/cinema.js` B7). Bal oldalon animált arany cím, piros „KI A BŰNÖS?” pecsét, nagy kártyák: **FOLYTATÁS** (ha van belépett fiók), **JÁTÉK VENDÉGKÉNT** („idézés”, telefonon is az első képernyőn), ÉLŐ sáv (`/api/live`). Jobb oldalon egy akta-kártya **fülekkel** (Bejelentkezés / Regisztráció) – minden képernyőméreten egyszerre egy kártya látszik. Belépő animáció, egérrel 3D-dőlés. Fájlok: `public/auth-wow.css`, `public/auth-fx.js` (az űrlapok logikája változatlanul az `auth.js`-ben).

### Lobbi (a tárgyalóterem, ahol a beállításokra vártok)

A lobbi a menü hátterével (elmosott terem, fény, por); a felső sáv rendezett sorokban (ügyirat-pecsét + QR + meghívás, alatta a saját teendők: kész vagyok, hang, botok); a teremben **ülés-számláló** („5 / 12 gyanúsított”, 3 alatt „még N kell”; a maximum az `/api/config` `maxPlayers` mezőjéből); széles képernyőn (≥ 1200 px) a **házigazda asztala jobb oldalon rögzítve**, a TÁRGYALÁS MEGKEZDÉSE görgetés nélkül és görgetéskor is látszik (elég játékosnál lüktet); a nem házigazda várakozó kártyát lát. Fekvő telefonon az elrendezés a régi (csak a látvány új). Fájlok: `public/lobby-wow.css`, `public/lobby-fx.js`. Teszt (belépő + lobbi): `npm run test:auth-lobby`.

### Főmenü (a tárgyalóterem előcsarnoka)

A karakterválasztás utáni menü filmes „játék-főmenü”: a terem képe (a beégetett felirat nélkül, mint a játékban) lassú ráközelítéssel, fénysugarakkal, szálló porral; a cím aranyfénnyel; **színpad** reflektorral: a saját avatár szerep-képei (bíró → ügyész → vádlott → tanú → esküdt) váltakoznak névtáblával; **ÉLŐ** sáv a `/api/live` végpontból (folyó tárgyalások, gyülekező szobák, játékosok – csak összesítés, név és kód nélkül, 5 mp-es gyorsítótár); **RENDKÍVÜLI** hírszalag a játékos nevével; nagy kártyák: ÚJ TÁRGYALÁS (a szereplők kilógnak a kártyából), CSATLAKOZÁS (kód + belépés, 4 betűnél kiemelt gomb, Enter), KÁRTYAMŰHELY, HOGYAN KELL JÁTSZANI. Belépő: ráközelítés, a cím „becsapódik” kalapácsütéssel, a figura beúszik, a kártyák berepülnek (képernyőnként egyszer; csökkentett mozgásnál nincs); egérrel a kártyák 3D-ben dőlnek és csillannak. A gombok azonosítói a régiek (`btnCreate`, `codeInput`, `btnJoin`, `btnPacks`, `btnHowTo`). Fájlok: `public/menu.js`, `public/menu.css`. Teszt: `npm run test:menu` (élő számok, színpad, kártyák, 7 képernyőméret: kilógás, átfedés, takarás).

### Saját profil (bűnügyi akta)

Bejelentkezve a névválasztó tetején: a saját kártya mellett az **akta** – ügyszám és priusz-pecsét (ÚJ GYANÚSÍTOTT / BÜNTETLEN / BÜNTETETT ELŐÉLETŰ), nagy számok (játék, győzelem a győzelmi arány gyűrűjével, pogácsa), apró számok (pont, megnyert ügy, díj, kihívás), **szerep-kártyák** (vádlott, ügyész, védő, bíró, tanú: a saját avatár szerep-képe, ennek hiányában a szerep alapfigurája; a még nem játszott szerep halvány), ítélet-mérleg (bűnös / felmentve), jelvény-érmék a haladással és a „Következő jelvény” sávval, végül a Bolt / Napi küldetések / Barátok / Ranglista gombok. Belépő animáció (számlálás, pecsét, gyűrűk) képernyőnként egyszer; az újrarajzolás (statisztika, pénztárca, barátkérés) ugyanott folytatja; csökkentett mozgásnál nincs. Fájlok: `public/profile.css`, `client.js` `renderProfileStats`. Teszt: `npm run test:profile` (gép, álló és fekvő telefon: kilógás, egymásra futó szöveg, gombok).

### Admin műszerfal (az /admin Áttekintés lapja)

- **Felület** (`public/admin.html` + `admin.css` + `admin.js`): bal oldali sáv a fülekkel (Áttekintés · Élő szobák · Fiókok · Jelentések · Hibajelentések · Csomagok · Kártyák · Hibák · Rendszer, számlálóval; ↑ ↓ / ← → nyíllal is), telefonon felső görgethető sáv. Belépés után az **Áttekintés** jön: hányan vannak online most, 10 mutató (folyó tárgyalás, kapcsolat, ma játszott, mai csúcs, fiókok, aktív fiókok, ismert játékosnév, új hibajelentés, nyitott jelentés, rögzített hiba), 4 grafikon (online az elmúlt 48 órában, játékok naponta befejezett / megszakadt bontásban, egyedi játékosok naponta, regisztrációk naponta – egérrel / nyíllal értékcímke, „Adatok táblázatban” nézet), élő szobák, heti / összesített ranglista, legutóbbi hibajelentések, szerver (memória a 512 MB-hoz mérve, verzió, hang, lobbi-botok). Az **Élő szobák** fülön minden szoba: kód, fázis, kör, játékosok (👑 házigazda, 🤖 bot, kiesett kapcsolat halványan), nézők, hang. A **Hibajelentések** fülön a legutóbbi 25 állapot szerint szűrve. Az áttekintő adatok 15 másodpercenként frissülnek („élő frissítés” kapcsoló; a többi fül a Frissítés gombbal, hogy a félig kitöltött űrlapot ne bántsa). Minden játékosnév és szöveg szövegként jelenik meg.
- **Adat** (`GET /api/admin/overview`, csak admin tokennel, `no-store`): élő szobák a memóriából; fiókok, ranglista, hibajelentések a meglévő tárakból; a napi / óránkénti számok az **aktivitás-naplóból** (`activity.js`, `data/activity.json` – `KB_ACTIVITY_FILE` –, az adatbázisba is mentve): naponta (90 nap, Budapest szerinti nap) indult / befejezett / megszakadt játék, egyedi játékosok, egyszerre online csúcs; óránként (48 óra) a legtöbb online játékos / szoba / kapcsolat (percenként mérve). Az egyedi játékosokhoz csak a mai nap név-ujjlenyomatai élnek (sha256 első 10 karaktere), napváltáskor törlődnek – név nem kerül a naplóba, bot nem számít. Az új napló az élesítés napjától gyűlik (a korábbi napok 0-k). **Látogatottság** (ugyanitt, naponta): a főoldal megnyitásai, az egyedi látogatók és ebből a szobalinkről (`/?room=KÓD`) érkezők – a keresőrobot, a link-előnézet (Discord, Messenger …), a letöltő programok, a fej nélküli böngésző, az előtöltés (`Sec-Purpose: prefetch`) és a HEAD-kérés nem számít (`activity.js` `isBotAgent`). Az egyedi látogatóhoz az IP-cím + böngésző-típus lenyomata kell egy naponta új, véletlen kulccsal; a kulcs és a lenyomatok napváltáskor törlődnek, az IP-cím nem kerül tárolásra, süti nincs (az adatkezelési tájékoztatóban: „Látogatottsági statisztika”, verzió 2026-10-20). Az admin Áttekintésén: „Mai látogató” mutató és „Látogatók naponta” grafikon (értékcímkén a megnyitás és a szobalinkről érkezők is).
- Teszt: `npm run test:admin-dash` (napló, API, böngésző asztali és mobil méreten, HTML-beszúrás).

### Biztonság: a játékos valódi címe, üzenetméret, HTML-beszúrás

- **Valódi IP-cím** (`client-ip.js`): élesben a kérés útja játékos → Cloudflare → Render → szerver, ezért az X-Forwarded-For utolsó eleme a Cloudflare gépe, nem a játékos. A címenkénti korlátok (belépés-próbálkozás 20 / 10 perc, szoba, kapcsolat, QR, hibajelentés, admin-próbálkozás) és az IP-alapú moderáció ezért a `CF-Connecting-IP`-t használják – de csak ha a kérés valóban a Cloudflare nyilvános címtartományából érkezik (különben a fejléc hamisítható volna, és az utolsó X-Forwarded-For elem számít). A `req.ip` mindenhol ezt adja (Express-köztes réteg), a socketeknél a `clientIpOf`. A tartományok: https://www.cloudflare.com/ips/ (ritkán változnak – ha igen, a `client-ip.js`-ben frissítendő). Teszt: `npm run test:client-ip`.
- **"Felolvastam!" csak a bíróé**: a vádemelés után csak a kör bírója léptethet tovább (ha a bíró nincs a teremben, a házigazda) – a szerver is ellenőrzi (`game.js` `canReadAccusation` / `accusationReadBy`), a bot csak akkor olvas fel, ha ő a bíró; a többiek a „⚖️ X, a bíró felolvassa a vádat…” feliratot látják; senki nem nyomja: 2 perc után magától megy tovább. Teszt: `npm run test:accusation-judge`.
- **Socket-üzenet legfeljebb 64 KB** (`maxHttpBufferSize`; az alapértelmezett 1 MB helyett) – a legnagyobb valódi üzenet a hang SDP-je (≤ 20 000 karakter).
- **HTML-beszúrás**: a felhasználói szöveg (név, csevegő, közös tér, saját vád, titulus, priusz, kártyák, jegyzet, kérdés) mindenhol szövegként jelenik meg; a CSP (`script-src 'self'`) miatt beszúrt szkript amúgy sem futna. Teszt: `npm run test:xss` (valódi folyamat + minden játékfázis hamisított állapottal).

### Android-alkalmazás (Play Áruház)

**„Te jössz!” jelzés:** a `public/turn-alert.js` minden állapot után (a `client.js` `kb:state` eseménye) megnézi, van-e a játékosnak teendője (saját beszéd, tiltakozás-döntés bíróként / válasz a tiltakozásra, szavazás, kihívás-szavazás, kihívás-ellenőrzés bíróként, válasz egy esküdt-kérdésre); új teendőnél egyszer rezeg (telefonon), „ding” hang és értesítés. Háttérben a böngésző nem enged rezegni, ezért a visszatéréskor jelez. Rezgés kikapcsolása: `localStorage.kb_vibrate = '0'`; néző módban nincs. **Megosztás gomb:** a lobbi **📤 Megosztás** gombja (csak ahol van Web Share API: telefon, Play-alkalmazás) a rendszer megosztás-ablakával küldi a szobalinket. Teszt (mindkettő): `npm run test:turn`.
**Ébren tartás:** a `public/wakelock.js` a Screen Wake Lock API-val ébren tartja a képernyőt, amíg a játékos szobában van (lobbi / játék); háttérbe kerüléskor a böngésző elengedi, visszatéréskor újra kéri; a szobán kívül elengedi. Teszt: `npm run test:wakelock`.
**Alkalmazás-mód:** a `public/app-mode.js` felismeri a Play-alkalmazást (a Chrome `android-app://com.kamubirosag.app` hivatkozója, vagy az alkalmazás indítócíme: `/?app=android`), és a munkamenetre `html.in-app` osztályt ad: ilyenkor az önkéntes támogatás (Ko-fi) linkjei nem látszanak, a `/tamogatas` oldal csak semleges üzenetet mutat (a Play fizetési szabályai miatt); a weben minden marad. Teszt: `npm run test:app-mode`. Áruházi képek: `node scripts/make-play-assets.js` → `play-assets/` (kiemelt grafika 1024×500, ikon, 6 fekvő telefonos képernyőkép 1708×960).

Az alkalmazás egy **TWA** (Trusted Web Activity, Bubblewrap): ugyanezt az oldalt nyitja meg teljes képernyőn, fekvő tájolásban (csomagnév: `com.kamubirosag.app`). A projekt nem része a repónak (`F:\Android\kamu-twa`). A teljes képernyőhöz az Androidnak igazolnia kell, hogy az alkalmazás az oldalhoz tartozik: ezt a **`/.well-known/assetlinks.json`** végpont adja (forrás: `well-known/assetlinks.json`; az express.static a ponttal kezdődő mappát nem szolgálja ki, ezért külön útvonal van a `server.js`-ben). A fájl az aláíró kulcs **SHA-256 ujjlenyomatát** tartalmazza: a tesztelhető (debug-aláírású) APK-hoz a debug kulcsét; a Play-kiadáshoz a **Play App Signing** által használt kulcs ujjlenyomatát is ide kell venni (a Play Console „App-integritás” oldalán olvasható), a debugot pedig éles kiadás előtt el kell távolítani. Teszt: `npm run test:assetlinks`.

### Tesztelés

```bash
npm test                  # nyilvántartás, vendég és játék/pontírás (18 ellenőrzés)
npm run test:rules        # 12 szabály- és időzítési tesztcsoport
npm run test:rooms        # valódi Socket.io: jogosultságok, kirúgás, kilépés
npm run test:leave        # kilépés / kiesés játék közben: szerepátadás, szavazat megtartása, visszatérő esküdt
npm run test:disconnect   # a lecsatlakozás a kéréskorlát (20 esemény/mp) túllépése után is lefut (nincs "szellem" játékos)
npm run test:text-fit     # a szövegek elférnek a dobozukban (jelvények, gombok, táblák): 9 méret (fekvő / álló telefon, tablet, gép), belépés, menü, lobbi, 20 játékállapot
node test/e2e-bots.js     # 1 ember + 4 bot, 2 kör botokkal (22 ellenőrzés)
node test/stress-bots.js  # 6 teljes, háromkörös botjáték virtuális órával (3–12 fő)
npm run test:layout       # valódi böngésző (Playwright), 7 méret: átfedés, kilógás, hang/mozgás kapcsolók (kb. 2 perc)
```

A hálózati bot-teszt valós szerveren, valós időzítőkkel játszik két kört. A stresszteszt a valódi BotManager időzített műveleteit futtatja virtuális órával; minden játékmódot és a 3–12 fős szobákat ellenőrzi.

A kész v3 karakter-PNG-k és a tárgyalóterem JPG/PNG háttere az `assets/` mappában van. A színpad ezekkel működik, külön beszélőképek és Python utómunka nélkül. A `GRAPHICS_V4.md` írja le a beépítést; a `CHANGES_V4.md` az elkészült javításokat, teszteket és a helyben ellenőrizendő böngészős elrendezést.

## Online üzem ingyen: Render.com

A projekt fel van készítve a [Render.com](https://render.com) **ingyenes Web Service**-ére (a gyökérben van egy `render.yaml` Blueprint is).

### 1. Töltsd fel a projektet GitHubra

```bash
git init
git add .
git commit -m "Kamu Bíróság – online üzem"
git remote add origin https://github.com/FELHASZNALONEV/kamu-birosag.git
git push -u origin main
```

A `.gitignore` kihagyja a `node_modules/`-t, a `.env`-et, a `data/stats.json`-t és a naplófájlokat – csak a forrás megy fel.

### 2. Hozd létre a Web Service-et a Renderen

1. Jelentkezz be a [dashboard.render.com](https://dashboard.render.com) oldalra, és kösd be a GitHub fiókod.
2. **New → Web Service** → válaszd ki a `kamu-birosag` repót.
3. Beállítások (a `render.yaml` is ezt tartalmazza):
   - **Runtime:** Node
   - **Build command:** `npm install`
   - **Start command:** `npm start`
   - **Instance type:** Free
   - **Health check path:** `/health`
4. **Create Web Service** – a Render lefuttatja az `npm install`-t, elindítja a szervert, és kb. 1–2 perc után megkapod az `https://kamu-birosag-xxxx.onrender.com` linket.
5. Környezeti változó **nem kötelező**. Ha mégis be akarnád állítani (Environment fül):
   - `PORT` – a Render automatikusan beállítja, ne írd felül.
   - `ALLOWED_ORIGIN` – csak akkor kell, ha egy KÜLÖN domainről is engedélyeznéd a csatlakozást (alapban csak a saját oldal – azonos eredet – engedélyezett).

### 3. Oszd meg a linket

A kapott `https://…onrender.com` linket dobd be a Discord szobába. A szobakód link (`?room=XXXX`) is ezen a domainen működik.

### 4. Amit az ingyenes csomagról érdemes tudni ⚠️

- **Alvás:** kb. **15 perc inaktivitás** után a Render leállítja a szervert. Az első látogató **kb. 30–60 mp-et vár**, míg újraindul. Játék előtt nyissa meg a linket a házigazda, várja meg, míg betölt, és utána hívja be a többieket.
- **Újraindulás = szobák elvesznek:** a szobák a memóriában élnek, így a szerver alvás/újraterelés után üresen indít. A játék közben megszakadó kapcsolatnál a kliens **automatikusan újracsatlakozik** („Kapcsolat megszakadt, újracsatlakozás…” sáv); ha a szoba már nem létezik, a kliens értelmes hibát kap („A szoba megszűnt, hozz létre egy újat!”) és vissza tud lépni a menübe.
- **A lemez ideiglenes:** a fiókok, a statisztika (`data/stats.json`) és az avatárok újraindításkor elveszhetnek. Tartós tárolásra a `DATABASE_URL` megadásával egy ingyenes külső Postgres használható, lásd **[TAROLAS.md](TAROLAS.md)**.
- **Frissítés (deploy):** a beállított éles ág frissítése után a Render újraindítja a szervert – **a futó játékok megszakadnak**. Frissítést érdemes játék szünetében tenni.
- **Alacsony processzor-limit:** az ingyenes példány lassabban ébred, és nagy terhelésnél lassíthat – 12 fős társasjátékhoz bőven elég.

## Feltöltés ingyen: Railway

1. [railway.app](https://railway.app) → **New Project → Deploy from GitHub repo**.
2. A Railway automatikusan felismeri a Node.js projektet (`npm start`).
3. **Settings → Networking → Generate Domain** – ezzel a linkkel lehet csatlakozni.

> A `PORT` környezeti változót a platform adja – a kód ezt automatikusan kezeli. Az adatbázis nélküli, fájlalapú tárolás miatt a Railway-n is érvényes a fenti „ideiglenes lemez” megjegyzés a `data/stats.json`-re.

## Hogyan játszd Discordon?

1. Nyiss egy Discord hangcsatornát, és mindenki csatlakozzon hanggal.
2. A házigazda indít egy szobát, a 4 betűs kódot vagy a linket beírja a Discord szobába.
3. Mindenki a telefonján/gépén nyitja meg a linket, becenév + avatar, csatlakozás.
4. A házigazda beállít (beszédidők, körök, tanú, kihívások) és elindítja a tárgyalást.
5. A képernyő mutatja, **ki beszél és mennyi ideje van** – a beszéd élőszóban megy a Discordon.

## Technikai felépítés

- **Backend:** Node.js + Express + Socket.io
- **Frontend:** sima HTML/CSS/JavaScript (nincs build lépés)
- **Minden játéklogika szerveren fut:** időzítők, szerepkiosztás, titkos kártyák, szavazás, pontozás. A titkos kártyák csak az adott játékos böngészőjébe kerülnek – a többiek state-jében soha nem utaznak.
- **Visszacsatlakozás:** a kliens saját azonosítót és privát munkamenetkulcsot használ. 20 mp-en belül megtartja a szerepét, utána átadás történik, legalább 15 mp hátralévő idővel. A pontok a kilépő nevén megmaradnak. Hostátadás: 30 mp.

```
kamu-birosag/
├── server.js          # Express + Socket.io szerver, szobák, bot-események
├── game.js            # játékmotor: fázisgép, időzítők, pontozás
├── bots.js            # BotManager: a botok viselkedése (beszéd, szavazás, tiltakozás)
├── data/
│   ├── cards.json     # vádak, kártyák, kihívások, büntetések játékmódok szerint (hu)
│   ├── players.json   # a baráti társaság: név, jelvény, titulus, priusz
│   └── stats.json     # bűnügyi nyilvántartás (automatikusan íródik)
├── public/
│   ├── index.html     # UI képernyők
│   ├── style.css      # rendőrségi nyilvántartás stílus
│   └── client.js      # kliens logika, hangok, animációk
└── test/
    ├── e2e.js         # teljes játék 4 virtuális játékossal
    ├── e2e-bots.js    # teljes játék botokkal (1 ember + 4 bot)
    └── stress-bots.js # bot-megbízhatósági szimuláció (6 futás)
```
