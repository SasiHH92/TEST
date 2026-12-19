# Kamu Bíróság • 1.0 kiadási jelölt, továbbra is béta

A kiindulás a SasiHH92/TEST main ága, 1282de0. A fejlesztési ág release/kamu-birosag-1.0. Az élő szolgáltatás változatlan.

## Játék és változások

1. Nyissatok közös hanghívást, például Discordon. A vendégkártya már belépés előtt jelzi ezt. A meglévő kísérleti hang csak külön KB_VOICE=1 kapcsolóval indul.
2. Válasszatok vendégnevet és figurát. Egyikőtök nyisson szobát, a többiek a meghívón vagy a kóddal érkezzenek. A lobbiban az esküdtszék az ideiglenes várakozóhely. A házigazda gyors játékot választhat vagy egyéni módban legalább egy ügyiratmappát jelölhet ki.
3. A színpad térbeli koordinátákból, perspektivikus vetítéssel, Canvas 2D rajzolással készül. A karakterek az eredeti kétdimenziós szerepképek. Az egérhúzás vagy egy ujj forgat, a görgő vagy két ujj közelít. A Kamera menüben négy célpont van, az Alap gomb visszaállítja a nézetet. A kamera korlátozott íven jár, nem lépi át a hátsó falat és a padlót. A nagyítás a látószöget módosítja. A kamera nem kerül a szerverre.
4. A beszélő fényt és feliratot kap. Szavazáskor a pad kiemelést kap, ítéletkor a bírói kalapács jelez. A hang és a mozgás kapcsolója külön működik. A kártyák és a szavazás a rögzített felületen maradnak. A 3D rajzoló kizárólag a fázist, a beszélő azonosítóját és a nyilvános játékosadatokat kapja. Az eredeti szabályok szerint a lezárt ítélet részletei és a kör végén felfedett lapok nyilvánosak, a nézőknek is.
5. Az Egyszerű gomb ugyanabban a szobában az eredeti színpadra vált. A böngésző megjegyzi a választást. Ha a szkript hiányzik, az eredeti felület működik. Rajzolási hibánál újrapróbálható a 3D. A nézői felületen nincs játékgomb.
6. A végeredménynél a házigazda a LOBBI gombbal visszaviheti a társaságot a beállításokhoz. A szerver ellenőrzi a fázist és a házigazdát, törli az időzítőket és a lezárt kör állapotát. Az új játék a meglévő pontnullázást használja. Az Új tárgyalás közvetlen újrakezdése is megmaradt.

## Helyi ellenőrzés

Node 24 alatt a gyökérben npm ci, a külön botcsomaghoz npm ci --prefix discord-bot szükséges. A böngészőkhöz használható a node node_modules/playwright-core/cli.js install webkit chrome-for-testing parancs. A CHROMIUM_PATH a Chrome futtatható fájljára mutathat. A tesztkörnyezet ne tartalmazzon éles környezeti változókat vagy adatfájlokat.

### Privát előnézet saját gépen

Telepített függőségekkel az alábbi parancs indítja az előnézetet.

```powershell
npm run preview:hall
```

Nyisd meg a [helyi játékot](http://127.0.0.1:3482/). Vendégként nyiss szobát, adj hozzá két botot, majd indíts gyors játékot. A botok a szabad karakterek közül választanak. Külön böngészőprofilokból valódi játékosokat is csatlakoztathatsz. A cím csak ezen a számítógépen működik. Másik eszközről a helyi meghívó és a QR-kód sem érhető el.

Az előnézet saját ideiglenes könyvtárat használ. Nem olvassa a projekt .env fájlját, és az indító nem adja át a szervernek az éles kulcsokat. Leállításhoz nyomj Ctrl+C-t az indító terminálban. Új indításkor a helyi fiókok és szobák üres állapotból indulnak. A valódi üzemeltetői adatok és külső szolgáltatások hiányoznak ebből a példányból.

### Ismételhető próbák

Az `npm run test:hall` automatikusan külön helyi tesztszervert indít a 3483-as porton, és két ellenőrzést futtat. A test/hall.js Chrome és két WebKit munkamenettel belép, választ, csatlakozik, kamerát forgat, frissít, két kört játszik, visszatér a lobbiba és új játékot kezd. A test/hall-input.js érintési eseményekkel, görgővel és letiltott hall.js betöltéssel ellenőriz egy meghívós, botokkal 12 főre töltött szobát. A HALL_SHOTS=1 csak elkülönített, kitalált adatokkal használható. A képsor a QA_SCREENSHOTS könyvtárba kerül. A teljes eredeti csomaghoz a package.json test és test:* parancsait egymás után futtasd, a tesztek több portot újrahasználnak. A test:rules további 31 csoportot indít.

## Üzemeltetés és visszaállítás

- A Renderen a Kamu-bírosag szolgáltatás élő commitja 1282de0, main, automatikus deploy commitonként, egy példány. A build npm install, az indítás node server.js. A render.yaml npm start parancsa ugyanazt indítja. A szolgáltatás állapotellenőrzési útvonala üres, a Blueprint /health értéket tartalmaz. A /health válasza ok, ez nem adatbázisteszt. A DATABASE_URL jelen van. Nem történt élő adatbázis-lekérdezés vagy konfigurációváltás.
- A Socket.IO-szobák, helyfoglalások, órák és folyamatban lévő körök memóriában élnek. Szerverújraindításkor elvesznek. A böngészőfrissítés utáni visszatérés működő szervert és érvényes ülésazonosítót igényel. A storage.js a kb_store táblából állítja vissza többek között a fiókokat, statisztikát, avatárokat, privát üzeneteket, csomagokat, moderációt és Discord-tárgyalásokat. Hirtelen leállásnál a még függőben levő írás elveszhet. A kb_backup az utolsó 14 pillanatképet tartja meg, a hibanaplót kihagyja.
- Csak külön élesítési engedély után, üres szobáknál készíts admin-pillanatképet és titkosított helyre külön másolatot a node scripts/db-backup.js paranccsal. Ellenőrizd a mentés olvashatóságát és a visszaállítást elkülönített adatbázison. A másolat érzékeny, ne kerüljön a repóba. Rögzítsd az aktuális sikeres deploy azonosítóját. A main merge automatikusan deployt indíthat. Utána /health, Socket.IO csatlakozás, vendég, visszatérés és fiókellenőrzés következik. DNS- és csomagváltás nem szükséges.
- Hibánál az előző sikeres Render deployra állj vissza, majd a jóváhagyott visszavonó committal igazítsd a main ágat a működő verzióhoz. Kódhibánál hagyd érintetlenül az adatbázist. Adatsérülés esetén külön jóváhagyással, írások leállítása és új mentés után a node scripts/db-restore.js listáz, a node scripts/db-restore.js AZONOSÍTÓ --apply a kiválasztott snapshotot állítja vissza. A kettő között született adatok elveszhetnek. Újraindítás után ellenőrizd a hidratálást, a fiókokat és az üzeneteket. A fájlexport külön másolat, az --apply adatbázisban tárolt azonosítót vár.

## Kiadás előtt jóváhagyandó

Az Impresszum üzemeltetői változói léteznek, az adatok pontosságát és a tevékenységhez szükséges nyilvántartási adatokat az üzemeltetőnek kell megerősítenie. Ellenőrizendő a szolgáltatói régió, a naplók, a külső mentések, a Discord-hibajelentések és a vendégstatisztikák megőrzése, valamint a jogi szöveg hatálybalépési napja és verziója. A jogi verzió nem lett átírva. A szövegváltozás nem jogi megfelelőségi igazolás.

A külső Discord OAuth végponttól végpontig tartó belépése, az éles levélkézbesítés és a tényleges Render újraindítás utáni visszatöltés nincs igazolva. Az élő státusz szerint a Google ki van kapcsolva, a Discord és a levélküldés engedélyezett. A letiltott szolgáltatókhoz a kliens magyarázatot jelenít meg. A tesztelői bolti jutalom egy meglévő fiókhoz tartozik, nem bejelentkezési mód. Éles adatot, éles levelet, külső hanghívást és valódi iPhone-t nem használtunk a próbajátékban.
