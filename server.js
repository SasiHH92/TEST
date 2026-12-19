'use strict';

// ============================================================
// KAMU BÍRÓSÁG – szerver (Express + Socket.io)
// A kliens saját, localStorage-ban tárolt azonosítót (playerId)
// küld, így a szoba elvesztése / újratöltés után a játékos
// visszacsatlakozhat és megőrzi a pontjait.
// A tartalom a data/cards.json, a játékosok a data/players.json
// fájlból töltődnek; a bűnügyi nyilvántartás a data/stats.json.
// ============================================================

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const crypto = require('crypto');
const QRCode = require('qrcode');
const {createAuth,loadAuthEnvironment} = require('./auth');
const {createShop} = require('./shop');
const { createPacks, createPacksApi, CODE_RE: PACK_CODE_RE } = require('./packs');
const { createCardFeedback } = require('./cardfeedback');
const {createSocial} = require('./social');
const {verifyLegendCode} = require('./legend-claims');
const {createDms} = require('./dms');
const {createErrorLog} = require('./errorlog');
const {securityHeaders} = require('./security-headers');
const {createAdmin} = require('./admin');
const {createCourts, CourtError} = require('./courts');
const {createCourtsApi} = require('./courts-api');
const {createBugReports} = require('./bugreports');
const {createLegal} = require('./legal');
const {createModeration} = require('./moderation');
const {cleanText} = require('./textclean');
const {budapestDate, weekStart, msUntilWeekReset} = require('./quests');
const lb = require('./leaderboard');
if (process.env.KB_NO_DOTENV !== '1') loadAuthEnvironment(path.join(__dirname,'.env'));

// Tartós tárolás: ha van DATABASE_URL, a fiókok / statisztika / avatárok az adatbázisból töltődnek vissza,
// MIELŐTT bármit beolvasnánk. Ez a szerver saját indítási lépése, ezért független attól, hogy a tárhely
// `node server.js`-t vagy `npm start`-ot futtat. Ha az adatbázis nem érhető el, nem indulunk el üres adattal
// (az első mentés különben felülírná az adatbázis tartalmát).
if (process.env.DATABASE_URL) {
  const hydrated = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'hydrate.js')],
    { stdio: 'inherit', env: process.env, timeout: 150000 });
  if (hydrated.status !== 0) {
    console.error('Az adatbázis nem érhető el, a szerver nem indul el (adatvesztés elkerülése).');
    process.exit(1);
  }
}
const {storage} = require('./storage'); // tartós mentés külső adatbázisba (DATABASE_URL)

const { Game, PHASES, ALL_MODES } = require('./game');
const { MAX_PLAYERS } = require('./limits');

const app = express();
const server = http.createServer(app);

// ONLINE ÜZEM (Render.com): azonos eredeten nincs CORS; csak ha ALLOWED_ORIGIN
// környezeti változóval engedélyezünk egy külső eredetet, azt fogadjuk el.
// A polling fallback + hangolt ping-időzítések miatt a megszakadt kapcsolatot
// a szerver gyorsan észreveszi, de egy rövid hálózati kiesés nem dobja ki a játékost.
const ALLOWED_ORIGIN = (process.env.ALLOWED_ORIGIN || '').trim();
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGIN ? [ALLOWED_ORIGIN] : false, credentials: false },
  transports: ['polling', 'websocket'], // websocket + polling fallback
  pingInterval: 20000,
  pingTimeout: 25000,
  // egy üzenet legfeljebb 64 KB (az alapértelmezett 1 MB helyett): a legnagyobb valódi üzenet a hang SDP-je (≤ 20 000 karakter) – a nagy, haszontalan csomagok ne terheljék a szervert
  maxHttpBufferSize: 64 * 1024
});

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_ROOMS = 50; // egy szerverpéldányon legfeljebb ennyi szoba élhet egyszerre

// Reverse proxy (Render) mögött a kliens IP-je a proxy fejlécéből jön.
app.set('trust proxy', 1);
// a játékos valódi címe (Cloudflare → Render → szerver): a req.ip mindenhol ezt adja – client-ip.js
const clientIp = require('./client-ip');
app.use(clientIp.middleware);
// Biztonsági fejlécek (CSP, beágyazás-tiltás, HSTS stb.) minden válaszra – a statikus fájlok előtt kell lenniük.
app.disable('x-powered-by');
// Játékbeli hang (BÉTA): WebRTC, a játékosok között közvetlenül. Élesen (Render) alapból KI; a KB_VOICE=1 / 0 felülírja.
// Bekapcsolva a mikrofon a saját oldalon engedélyezett (Permissions-Policy: microphone=(self)), egyébként tiltott.
const VOICE_ENABLED = process.env.KB_VOICE === '1';
app.use(securityHeaders({ microphone: VOICE_ENABLED }));
// Legendás kártya igénylése: a kódot a LEGEND_SECRET-ből számoljuk (a titkot a tulajdonos állítja be a tárhelyen, a kódban nincs).
const LEGEND_SECRET = process.env.LEGEND_SECRET || '';
// Hibanapló: a váratlan hibák összevonva, fájlban és (DATABASE_URL esetén) az adatbázisban is megmaradnak; az /admin oldal mutatja.
const errors = createErrorLog({
  file: path.resolve(__dirname, process.env.KB_ERRORS_FILE || 'data/errors.json'),
  persist: () => storage.push('errors')
});
const reportError = (kind, err, ctx) => errors.record(kind, err, ctx);
storage.setErrorHook((err) => errors.record('storage', err));
const authApi = createAuth({
  persist:()=>storage.push('accounts'),
  onError:reportError,
  // Fiók-törlés után: a privát üzenetek, a névhez kötött statisztika és az élő kapcsolatok takarítása, a barátok listája frissül.
  // (A legendás kártyák nyilvántartási statisztikája megmarad: azt a kártyán játszott játékok adják, nem a fiók személyes adata.)
  onDelete:(gone)=>{
    dms.purgeUser(gone.id);
    try { packs.removeOwner(gone.id); } catch (e) { reportError('packs-purge', e); } // a fiók csomagjai és gyűjteménye is törlődik
    courts.purgeUser(gone.id); // Discord-kapcsolat és tárgyalás-jelentkezések
    if(!gone.legend) {
      const key=Object.keys(STATS).find((k)=>k.normalize('NFKC').toLocaleLowerCase('hu-HU')===gone.username.normalize('NFKC').toLocaleLowerCase('hu-HU'));
      if(key) { delete STATS[key]; saveStats(); }
    }
    io.in('u:'+gone.id).fetchSockets().then((list)=>{ for(const s of list) { socialApi.disconnect(s.id); s.leave('u:'+gone.id); } }).catch(()=>{});
    for(const friendId of gone.friends) io.to('u:'+friendId).emit('friends_refresh',{});
  },
  reservedNames:()=>REGISTRY.map((r)=>r.nev),
  // Discord-összekapcsolás: a bolt egyszer automatikusan felveszi a Discord-hátteret (ha a kártyahát még üres)
  onProviderLinked:(user,provider)=>shopApi.onProviderLinked(user,provider),
  onRename:(oldName,newName)=>{ renameStats(oldName,newName); try { packs.renameByName(oldName,newName); } catch (e) { reportError('packs-rename', e); } },
  // érvényes (név, kód) párra a legenda pontos nevét adja vissza, egyébként null
  claimLegend:(name,code)=>{
    const reg=REGISTRY.find((r)=>r.nev===name);
    return reg&&verifyLegendCode(LEGEND_SECRET,reg.nev,code)?reg.nev:null;
  },
  // az üzemeltető által létrehozott fióknál: a pontos legenda-név (vagy null), és a legendák listája a választóhoz
  legendByName:(name)=>{ const reg=REGISTRY.find((r)=>r.nev===name); return reg?reg.nev:null; },
  legendNames:()=>REGISTRY.map((r)=>r.nev),
  // az igényelt fiók kártyája a legenda adataival indul (a hosszkorlátok a fiók-szabályokhoz igazítva)
  legendProfile:(name)=>{
    const reg=REGISTRY.find((r)=>r.nev===name)||{};
    const avatar=PROFILE_AVATARS[name];
    return {titulus:String(reg.titulus||'').slice(0,60),priusz:String(reg.priusz||'').slice(0,140),
      jelveny:String(reg.jelveny||'').slice(0,8),avatar:okAvatar(avatar)?avatar:''};
  }
});
app.use('/api/auth',authApi.router);
// a meg nem erősített, soha be nem lépett régi fiókok takarítása (a név és a cím felszabadul)
setInterval(() => { try { authApi.purgeUnverified(); } catch (e) { reportError('auth-purge', e); } }, 6 * 60 * 60 * 1000).unref();
// Bolt + napi küldetések (pogácsa). A küldetések haladását a nyilvántartás napi számlálói adják.
const shopApi = createShop({
  auth:authApi,
  onError:reportError,
  dailyCounts:(name)=>dailyCountsFor(name),
  areFriends:(a,b)=>socialApi.areFriends(a,b),
  // Ajándék: a barát privát üzenetet kap (megmarad, olvasatlanként látszik), és élő értesítést, ha online
  onGift:(sender,recipient,item)=>{
    socialApi.sendDm(sender,recipient.id,'🎁 Ajándékot küldtem neked: '+item.nev+'!');
    io.to('u:'+recipient.id).emit('gift_received',{from:socialApi.card(sender),item:{id:item.id,nev:item.nev}});
  }
});
app.use('/api/shop',shopApi.router);
// Önkéntes támogatás ("Támogasd a Kamu Bíróságot!"): statikus oldal; a támogatás teljes egészében a Ko-fi oldalán történik (https://ko-fi.com/kamubirosag).
// A szerveren NINCS fizetési logika, webhook vagy visszaigazolás (lásd TAMOGATAS.md).
// Jogi oldalak: impresszum, adatkezelési tájékoztató, felhasználási feltételek és játékszabályok (az üzemeltetői adatok a LEGAL_* környezeti változókból jönnek; lásd legal.js)
const legal = createLegal({ env: process.env, origin: process.env.AUTH_BASE_URL });
app.use(legal.router);
app.get(['/tamogatas', '/tamogatas/', '/support', '/tamogatas.html'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'tamogatas.html')));
// A bolt a játékon belül továbbra is a menüből nyílik; a régi, esetleg elmentett /shop és /bolt címek biztonságosan a főoldalra visznek.
app.get(['/shop', '/shop/', '/bolt', '/bolt/'], (req, res) => res.redirect(302, '/'));
// Barátlista: kapcsolatok a fiókban, online állapot a socketekből (a `rooms`/`sockets` térképek lentebb jönnek létre,
// de csak futás közben használjuk őket).
// Privát üzenetek a barátok között: fájlban él, és a külső adatbázisba is feltöltődik (újraindítás után sem vész el).
const dms = createDms({ file: path.resolve(__dirname, process.env.KB_DMS_FILE || 'data/dms.json'), persist: () => storage.push('dms') });
// Moderáció: jelentések és időzített némítások (fájlban él, és a külső adatbázisba is feltöltődik, így az újraindítás nem oldja fel a némítást).
const moderation = createModeration({ file: path.resolve(__dirname, process.env.KB_MODERATION_FILE || 'data/moderation.json'), persist: () => storage.push('moderation') });
// Közösségi kártyacsomagok (Kártyaműhely): fájlban él, és a külső adatbázisba is feltöltődik (lásd packs.js).
const packs = createPacks({ file: path.resolve(__dirname, process.env.KB_PACKS_FILE || 'data/packs.json'), persist: () => storage.push('packs') });
app.use('/api/packs', createPacksApi({ packs, auth: authApi, onError: reportError }).router);
// Kártya-visszajelzés: a vádakra adott 😂/👎 szavazatok névtelen összesítése (fájlban él, és a külső adatbázisba is feltöltődik).
const cardFeedback = createCardFeedback({ file: path.resolve(__dirname, process.env.KB_CARDFB_FILE || 'data/cardfeedback.json'), persist: () => storage.push('cardfeedback') });
Game.setCardFeedback(cardFeedback);
// Aktivitás-napló az admin műszerfalhoz: napi játékok / egyedi játékosok / online csúcs, óránkénti minták (név nélkül; activity.js)
const { createActivity, dayOf, isBotAgent } = require('./activity');
const activity = createActivity({ file: path.resolve(__dirname, process.env.KB_ACTIVITY_FILE || 'data/activity.json'), persist: () => storage.push('activity') });
const socialApi = createSocial({
  auth: authApi,
  dms,
  onError: reportError,
  roomOf: (socketId) => {
    const sess = sockets.get(socketId);
    const game = sess && rooms.get(sess.code);
    return game ? { code: sess.code, phase: game.phase === PHASES.LOBBY ? 'lobby' : 'game', full: game.activePlayers().length >= MAX_PLAYERS } : null;
  },
  emit: (userId, event, payload) => io.to('u:' + userId).emit(event, payload)
});
app.use('/api/friends',socialApi.router);

// Üzemeltetői felület: csak ADMIN_TOKEN (legalább 24 karakter) beállításakor él, egyébként 404 (lásd admin.js).
const adminApi = createAdmin({ token: process.env.ADMIN_TOKEN || '', errors, storage, auth: authApi, moderation, packs, cardFeedback, legal: () => ({ missing: legal.missing(), version: legal.version, minAge: legal.minAge }), hideBoardMessage: (id) => hideBoardMessage(id), overview: () => adminOverview() });
app.use('/api/admin', adminApi.router);
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

// Adatkérés: a bejelentkezett felhasználó saját adatainak letöltése JSON-ban (fiók, barátok, bolt, statisztika, privát üzenetek).
// Jelszó-hash, munkamenet- és visszaállító token nem kerül bele. Percenként nem több, 10 percenként legfeljebb 5 kérés felhasználónként.
const allowExport = makeLimiter(5, 10 * 60 * 1000);
app.get('/api/account/export', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = authApi.session(req);
  if (!user) return res.status(401).json({ error: 'Előbb jelentkezz be.' });
  if (!allowExport(user.id)) return res.status(429).json({ error: 'Túl sok kérés. Próbáld újra pár perc múlva.' });
  const nameOf = (id) => (authApi.directory.byId(id) || {}).username || '(törölt fiók)';
  const names = (ids) => (Array.isArray(ids) ? ids : []).map(nameOf);
  const social = user.social || {};
  const messages = Object.entries(dms.exportFor(user.id)).map(([friendId, msgs]) => ({
    with: nameOf(friendId),
    messages: msgs.map((m) => ({ from: m.from === user.id ? user.username : nameOf(m.from), text: m.text, time: new Date(m.ts).toISOString() }))
  }));
  res.set('Content-Disposition', 'attachment; filename="kamu-birosag-adataim.json"');
  res.json({
    exportedAt: new Date().toISOString(),
    account: {
      username: user.username, email: user.email, createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : null,
      legend: user.legend || '', providers: Object.keys(user.providers || {}), hasPassword: !!user.password, profile: user.profile || {}
    },
    social: { friends: names(social.friends), incomingRequests: names(social.incoming), outgoingRequests: names(social.outgoing), blocked: names(social.blocked),
      presence: social.presence || 'all', notifyOnline: !!social.notifyOnline },
    shop: user.shop || {},
    cardPacks: packs.exportFor(user.id),
    stats: statsForName(user.username),
    messages
  });
});

// Böngészős hibák jelentése (public/report.js): szigorúan korlátozva, csak rövid, tisztított szöveg kerül a naplóba.
const clientErrorHits = new Map(); // ip -> időbélyegek
const { isClientNoise } = require('./client-noise'); // idegen (beszúrt) szkriptek / víruskereső / bővítmény "hibái" nem kerülnek a naplóba
app.post('/api/client-error', express.json({ limit: '4kb' }), (req, res) => {
  const now = Date.now();
  const hits = (clientErrorHits.get(req.ip) || []).filter((t) => now - t < 60 * 1000);
  if (hits.length >= 8) return res.status(429).end();
  hits.push(now); clientErrorHits.set(req.ip, hits);
  if (clientErrorHits.size > 5000) clientErrorHits.delete(clientErrorHits.keys().next().value);
  const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (typeof b.message !== 'string' || !b.message.trim()) return res.status(400).end();
  if (isClientNoise(b.message, b.src)) return res.status(204).end();
  const device = /iPhone|iPad|iPod/i.test(req.get('user-agent') || '') ? 'iOS' : /Android/i.test(req.get('user-agent') || '') ? 'Android' : 'gép';
  errors.record('client', { message: b.message }, {
    src: typeof b.src === 'string' ? b.src.replace(/[?#].*$/, '').split('/').slice(-2).join('/') : '',
    line: Number.isFinite(+b.line) ? String(+b.line) : '', device
  });
  res.status(204).end();
});

// Főoldal: a megosztási előnézet (Open Graph: Discord, Messenger, Telegram…) abszolút címeket kér, ezért a szerver tölti ki a public/index.html {{...}} helyőrzőit.
// Szobalinkre (/?room=KÓD) szobára szóló előnézet készül. A kód szigorúan 4 betű / szám, a cím ellenőrzött, minden érték HTML-escape-elt.
const INDEX_FILE = path.join(__dirname, 'public', 'index.html');
let indexCache = { mtime: 0, html: '' };
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function renderIndex(req) {
  const st = fs.statSync(INDEX_FILE);
  if (indexCache.mtime !== st.mtimeMs) indexCache = { mtime: st.mtimeMs, html: fs.readFileSync(INDEX_FILE, 'utf8') };
  const configured = String(process.env.AUTH_BASE_URL || '').trim().replace(/\/+$/, '');
  const host = String(req.get('host') || '');
  const origin = /^https?:\/\/[A-Za-z0-9.:\-\[\]]+$/.test(configured) ? configured : (/^[A-Za-z0-9.\-:\[\]]+$/.test(host) ? req.protocol + '://' + host : '');
  const room = typeof req.query.room === 'string' && /^[A-Za-z0-9]{4}$/.test(req.query.room) ? req.query.room.toUpperCase() : '';
  const values = {
    ORIGIN: origin,
    OG_TITLE: room ? 'Gyere a tárgyalásra! (' + room + ') – Kamu Bíróság' : 'Kamu Bíróság – online party játék Discordra',
    OG_DESC: room
      ? 'Meghívót kaptál a ' + room + ' szobába. Kattints, válassz karaktert, és vádolj, védekezz, nevess a barátaiddal: böngészőből, telepítés nélkül.'
      : 'Vádolj, védekezz, nevess: online party játék 3–' + MAX_PLAYERS + ' játékosnak, Discord-hanggal, böngészőből vagy telefonról, telepítés nélkül.',
    OG_URL: origin + '/' + (room ? '?room=' + room : '')
  };
  let html = indexCache.html;
  for (const [key, value] of Object.entries(values)) html = html.split('{{' + key + '}}').join(escAttr(value));
  return html;
}
app.get(['/', '/index.html'], (req, res, next) => {
  // látogatottság az admin műszerfalhoz (activity.js visit): csak valódi böngésző, nem előtöltés (prefetch / prerender), nem HEAD
  try {
    const ua = req.get('user-agent') || '', purpose = (req.get('sec-purpose') || req.get('purpose') || '').toLowerCase();
    if (req.method === 'GET' && !isBotAgent(ua) && !/prefetch|prerender/.test(purpose)) activity.visit({ ip: req.ip, ua, invite: typeof req.query.room === 'string' && /^[A-Za-z0-9]{4}$/.test(req.query.room) });
  } catch (_) { /* a napló nem kritikus */ }
  let html;
  try { html = renderIndex(req); } catch (_) { return next(); } // hiba esetén a statikus fájl megy (a helyőrzők csak az előnézetet érintik)
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(html);
});

// Android-alkalmazás (TWA) azonosítása: az Android ebből ellenőrzi, hogy a com.kamubirosag.app csomag a mi oldalunkhoz tartozik, így
// az alkalmazás teljes képernyőn nyílik, böngészősáv nélkül. Az express.static a ponttal kezdődő mappákat nem szolgálja ki, ezért külön útvonal.
// A fájl a well-known/assetlinks.json: ide kerül az aláíró kulcs SHA-256 ujjlenyomata (a tesztelhető APK-é, később a Play-kiadásé is).
app.get('/.well-known/assetlinks.json', (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  res.type('application/json');
  res.sendFile(path.join(__dirname, 'well-known', 'assetlinks.json'), (err) => {
    if (err && !res.headersSent) res.status(404).json([]);
  });
});

// Statikus fájlok: a html/js/css ETag/Last-Modified fejléccel (nem cache-el hosszan),
// a rajzok (assets/) hosszan cache-elhetők, mert ritkán változnak.
app.use(express.static(path.join(__dirname, 'public'), { etag: true, lastModified: true, maxAge: 0 }));

// Tárgyalóterem- és szereprajzok (assets/ mappa, statikusan, hosszú gyorsítótárral).
app.use('/assets', express.static(path.join(__dirname, 'assets'), { maxAge: '7d', immutable: true }));

// A játékleírás külön fájlban él, hogy kód módosítása nélkül szerkeszthető legyen.
// Ha a fájl hiányzik/sérült, a játékleírás helyett üres súgó megy – a szerver nem dől el.
app.get('/help.json', (req, res) => {
  res.sendFile(path.join(__dirname, 'data', 'help.json'), (err) => {
    if (err && !res.headersSent) res.json({ title: 'Játékleírás', sections: [] });
  });
});

// Render health check: a platform ezzel ellenőrzi, hogy fut-e a szerver.
app.get('/health', (req, res) => res.status(200).type('text').send('ok'));
app.get('/healthz', (req, res) => res.json({ ok: true }));

// Szerep-specifikus avatár-képek (assets/roles/avatar_NN_<szerep>.webp): megmondja, melyik van ténylegesen feltöltve, így a kliens
// csak a meglévőt kéri, a többihez tartalékot használ (public/avatar-roles.js). A mappa tartalmát 60 mp-ig gyorsítótárazza.
const ROLE_SPRITE_DIR = path.resolve(__dirname, process.env.KB_ROLE_SPRITES_DIR || 'assets/roles');
const ROLE_SPRITE_RE = /^avatar_(0[1-9]|[1-4]\d|50)_(judge|prosecutor|defendant|defender|witness|juror)\.webp$/;
let roleSpriteCache = { at: 0, data: null };
// A ROLE_ASSET_MANIFEST.json "real" listája: csak ezek az igazi szerep-képek (a többi avatar_NN_<szerep>.webp még átmeneti placeholder, az eredeti avatár képe:
// az nem szerep-kép, a kliens a portré + szerep-jelvény tartalékot használja). Manifest / "real" lista nélkül (pl. teszt-mappa) minden érvényes nevű fájl számít.
function readRoleManifest() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ROLE_SPRITE_DIR, 'ROLE_ASSET_MANIFEST.json'), 'utf8'));
    return m && typeof m === 'object' ? m : null;
  } catch (e) { return null; }
}
function scanRoleSprites() {
  const available = {};
  const manifest = readRoleManifest();
  const real = manifest && manifest.real && typeof manifest.real === 'object' ? manifest.real : null;
  try {
    for (const name of fs.readdirSync(ROLE_SPRITE_DIR)) {
      const m = ROLE_SPRITE_RE.exec(name);
      if (!m) continue;
      const id = 'av' + m[1];
      if (real && !(Array.isArray(real[id]) && real[id].includes(m[2]))) continue;
      (available[id] = available[id] || []).push(m[2]);
    }
  } catch (e) { /* nincs mappa: nincs szerep-kép, a tartalék működik */ }
  // v: a képek verziója (a kliens ?v= paraméterként fűzi az URL-hez, így a 7 napos, immutable gyorsítótár a kicserélt képeknél sem ragad be)
  return { version: 1, v: manifest && typeof manifest.version === 'string' ? manifest.version.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24) : '', available };
}
// Opcionális média: a bejelentkező-oldal videója (assets/video/) és a hangfájlok (assets/audio/). A kliens ezt egyszer lekéri, és CSAK azt tölti be, ami ténylegesen megvan
// (nincs 404-zaj, nincs törött elem); ha egy fájl nincs, a beépített tartalék él (statikus háttér / szintetizált hang). A fájlnevek: assets/video/README.md, assets/audio/README.md.
const MEDIA_DIRS = { video: path.resolve(__dirname, process.env.KB_VIDEO_DIR || 'assets/video'), audio: path.resolve(__dirname, process.env.KB_AUDIO_DIR || 'assets/audio') };
const MEDIA_RE = /^[a-z0-9][a-z0-9._-]{0,60}\.(mp4|webm|m4v|webp|jpg|png|mp3|ogg|m4a|wav)$/;
let mediaCache = { at: 0, data: null };
function scanMedia() {
  const out = { version: 1, v: '', video: {}, audio: {} };
  let stamp = 0;
  for (const kind of ['video', 'audio']) {
    try {
      for (const name of fs.readdirSync(MEDIA_DIRS[kind])) {
        if (!MEDIA_RE.test(name)) continue;
        const st = fs.statSync(path.join(MEDIA_DIRS[kind], name));
        if (!st.isFile() || st.size < 1) continue;
        out[kind][name] = st.size; stamp = (stamp * 31 + Math.floor(st.mtimeMs) + st.size) % 2147483647;
      }
    } catch (e) { /* nincs mappa: nincs opcionális média */ }
  }
  out.v = stamp ? stamp.toString(36) : '';
  return out;
}
app.get('/api/media', (req, res) => {
  const now = Date.now();
  if (!mediaCache.data || now - mediaCache.at > 60 * 1000) mediaCache = { at: now, data: scanMedia() };
  res.set('Cache-Control', 'no-cache');
  res.json(mediaCache.data);
});
// Lobbi-botok (a házigazda "Bot hozzáadása" gombja): csak teszteléshez / helyi fejlesztéshez. Élesen (Render: RENDER=true) alapból KI van kapcsolva;
// a KB_LOBBY_BOTS=1 / 0 felülírja. A kliens a /api/config-ból tudja, hogy mutassa-e a gombokat.
const LOBBY_BOTS = process.env.KB_LOBBY_BOTS ? process.env.KB_LOBBY_BOTS === '1' : !process.env.RENDER;
// Játékbeli hang (BÉTA, a VOICE_ENABLED fent): a szerver csak a kapcsolatfelvételt közvetíti, hangot nem lát, nem tárol.
// Bekapcsolt szerveren is a házigazda kapcsolja be szobánként; legfeljebb VOICE_MAX fő.
const VOICE_MAX = Math.max(2, Math.min(12, parseInt(process.env.KB_VOICE_MAX, 10) || 8));
app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json({ lobbyBots: LOBBY_BOTS, voice: VOICE_ENABLED, maxPlayers: MAX_PLAYERS });
});
// ÉLŐ számok a főmenühöz: csak összesítés (folyó tárgyalások, gyülekező szobák, kapcsolódó játékosok – botok nélkül), név / kód nélkül; 5 mp-es gyorsítótár
let liveCache = { at: 0, data: null };
app.get('/api/live', (req, res) => {
  const now = Date.now();
  if (!liveCache.data || now - liveCache.at > 5000) {
    let playing = 0, lobbies = 0, players = 0;
    for (const g of rooms.values()) {
      let humans = 0;
      for (const p of g.players.values()) if (!p.isBot && p.connected) humans++;
      if (!humans) continue;
      players += humans;
      if (g.phase === 'lobby') lobbies++; else playing++;
    }
    liveCache = { at: now, data: { playing, lobbies, players } };
  }
  res.set('Cache-Control', 'no-cache');
  res.json(liveCache.data);
});
app.get('/api/role-sprites', (req, res) => {
  const now = Date.now();
  if (!roleSpriteCache.data || now - roleSpriteCache.at > 60 * 1000) roleSpriteCache = { at: now, data: scanRoleSprites() };
  res.set('Cache-Control', 'no-cache');
  res.json(roleSpriteCache.data);
});

// QR-kód a szoba csatlakozási linkjéhez (?room=KÓD) – a lobby mutatja,
// így a telefontokkal egy koppintással be lehet lépni.
// A Render proxy mögött az eredeti Host fejléc áll elő (trust proxy), ez a megbízható cím.
app.get('/qr', (req, res) => {
  if (!allowQr(req.ip)) return res.status(429).send('Túl sok kérés');
  const room = String(req.query.room || '').trim().toUpperCase().slice(0, 8);
  const proto = req.protocol; // trust proxy miatt a külső https-t adja vissza
  const host = req.get('host');
  const url = proto + '://' + host + '/' + (room ? '?room=' + encodeURIComponent(room) : '');
  QRCode.toBuffer(url, { width: 320, margin: 2, color: { dark: '#26221c', light: '#fdf6e3' } }, (err, buf) => {
    if (err) return res.status(500).send('QR hiba');
    res.type('image/png').set('Cache-Control', 'public, max-age=3600').send(buf);
  });
});

// ---------- ranglista (nyilvános, csak olvasható) ----------
// GET /api/leaderboard?period=heti|osszes&metric=pont|gyozelem|artatlan|kihivas|jatek&me=<név>
// A számok név szerint a statisztikából jönnek (vendégek és fiókosok egyaránt); a heti lista hétfő 00:00-kor (Budapest) indul újra.
const boardHits = new Map(); // ip -> időbélyegek (egyszerű sebességkorlát)
app.get('/api/leaderboard', (req, res) => {
  const now = Date.now();
  const hits = (boardHits.get(req.ip) || []).filter((t) => now - t < 60 * 1000);
  if (hits.length >= 60) return res.status(429).json({ error: 'Túl sok kérés. Próbáld újra egy perc múlva.' });
  hits.push(now); boardHits.set(req.ip, hits);
  if (boardHits.size > 5000) boardHits.delete(boardHits.keys().next().value);
  const period = lb.PERIODS.includes(req.query.period) ? req.query.period : 'osszes';
  const metric = lb.isMetric(req.query.metric) ? req.query.metric : 'pont';
  const me = typeof req.query.me === 'string' ? req.query.me.slice(0, 40) : '';
  const week = weekStart(budapestDate());
  const result = lb.build(STATS, { period, metric, weekStart: week, me });
  const legends = new Set(REGISTRY.filter((r) => r.keret).map((r) => r.nev));
  res.set('Cache-Control', 'no-store');
  res.json({
    ...result,
    rows: result.rows.map((r) => ({ ...r, legend: legends.has(r.name) })),
    metrics: lb.METRICS, weekStart: week, resetsInMs: msUntilWeekReset()
  });
});

// ---------- előre megadott játékosok + bűnügyi nyilvántartás ----------

const PLAYERS_FILE = path.join(__dirname, 'data', 'players.json');
const STATS_FILE = process.env.KB_STATS_FILE || path.join(__dirname, 'data', 'stats.json'); // (a KB_STATS_FILE csak fejlesztéshez / teszthez kell)

let PLAYER_DB = { players: [], vendeg_priuszok: [] };
try {
  PLAYER_DB = JSON.parse(fs.readFileSync(PLAYERS_FILE, 'utf8'));
} catch (e) {
  console.error('Nem sikerült olvasni: ' + PLAYERS_FILE, e.message);
}

function loadStats() {
  try {
    return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
  } catch (e) {
    // Hiányzó fájl (friss telepítés / ideiglenes tárhely újraindítás után) rendben:
    // üres nyilvántartással indulunk. Sérült fájlnál érthető naplóüzenet.
    if (e.code !== 'ENOENT') {
      console.error('A bűnügyi nyilvántartás (data/stats.json) sérült vagy nem olvasható – üresen indul:', e.message);
    }
    return {};
  }
}

let STATS = loadStats();
let statsSaveTimer = null;

let lastStatsSaveError = null;

// Kis késleltetéssel írunk, hogy sok szavazatnál ne splutterjön a lemez.
// HIBATŰRŐ: ha a lemez nem írható (pl. az ingyenes tárhely ideiglenes lemeze),
// a játék fut tovább, csak a nyilvántartás elveszhet – ugyanaz a hiba csak egyszer naplózódik.
let statsPending = false;
function saveStats() {
  clearTimeout(statsSaveTimer);
  statsPending = true;
  statsSaveTimer = setTimeout(() => {
    statsPending = false;
    try {
      fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 2));
      storage.push('stats');
      lastStatsSaveError = null;
    } catch (e) {
      if (lastStatsSaveError !== e.code) {
        lastStatsSaveError = e.code;
        console.error('Nem sikerült menteni a nyilvántartást (' + (e.code || e.name) + ') – a játék fut tovább, a statisztika elveszhet:', e.message);
      }
    }
  }, 300);
}

// A bűnügyi nyilvántartás számai (játékosonként, név szerint). A régi stats.json-ben hiányzó kulcsok 0-nak számítanak.
//   vadlott/bunos/artatlan: vádlottként hányszor, ebből elítélve / felmentve   dijak: díjak
//   jatek/gyozelem/pont: lejátszott játékok, megnyert játékok, összpontszám      korok: lejátszott körök
//   ugyesz/ugyeszSiker, vedo/vedoSiker: ügyészként / védőként hányszor, ebből hány elítélés / felmentés
//   biro/tanu: bíróként / tanúként hányszor                                       kihivas: teljesített kihívások
const STAT_KEYS = ['vadlott', 'bunos', 'artatlan', 'dijak', 'jatek', 'gyozelem', 'pont', 'korok',
  'ugyesz', 'ugyeszSiker', 'vedo', 'vedoSiker', 'biro', 'tanu', 'kihivas'];

function recordFor(name) {
  if (!STATS[name] || typeof STATS[name] !== 'object') STATS[name] = {};
  for (const k of STAT_KEYS) if (typeof STATS[name][k] !== 'number') STATS[name][k] = 0;
  return STATS[name];
}

function bumpStat(name, key, by = 1) {
  if (!STAT_KEYS.includes(key)) return;
  const r = recordFor(name);
  r[key] += by;
  // Napi számláló (Budapest szerinti nap): a napi küldetések haladása ebből jön.
  const day = budapestDate();
  if (!r.daily || r.daily.date !== day) r.daily = { date: day, counts: {} };
  r.daily.counts[key] = (r.daily.counts[key] || 0) + by;
  // Heti számláló (a hét hétfőtől vasárnapig tart, Budapest szerint): a heti ranglista ebből jön.
  const week = weekStart(day);
  if (!r.weekly || r.weekly.week !== week) r.weekly = { week, counts: {} };
  r.weekly.counts[key] = (r.weekly.counts[key] || 0) + by;
  saveStats();
}

// A mai nap számlálói (a régi napé már nem számít).
function dailyCountsFor(name) {
  const r = STATS[name];
  return r && r.daily && r.daily.date === budapestDate() ? r.daily.counts : {};
}

function statsForName(name) {
  const r = STATS[name];
  if (!r) return null;
  const out = {};
  for (const k of STAT_KEYS) out[k] = typeof r[k] === 'number' ? r[k] : 0;
  return out;
}

// Átnevezéskor a számok követik a játékost (a régi név számai az újhoz kerülnek).
function renameStats(oldName, newName) {
  if (!oldName || !newName || oldName === newName || !STATS[oldName]) return;
  const from = recordFor(oldName), to = recordFor(newName);
  for (const k of STAT_KEYS) to[k] += from[k];
  // a mai napi számlálók is átkerülnek
  const day = budapestDate();
  if (from.daily && from.daily.date === day) {
    if (!to.daily || to.daily.date !== day) to.daily = { date: day, counts: {} };
    for (const [k, v] of Object.entries(from.daily.counts || {})) to.daily.counts[k] = (to.daily.counts[k] || 0) + v;
  }
  // a heti számlálók is (ha ugyanarra a hétre szólnak)
  const week = weekStart(day);
  if (from.weekly && from.weekly.week === week) {
    if (!to.weekly || to.weekly.week !== week) to.weekly = { week, counts: {} };
    for (const [k, v] of Object.entries(from.weekly.counts || {})) to.weekly.counts[k] = (to.weekly.counts[k] || 0) + v;
  }
  delete STATS[oldName];
  saveStats();
}

// Az összes előre megadott játékos profilja (nyilvántartási kártyához).
const REGISTRY = PLAYER_DB.players.map((p) => ({
  nev: p.nev,
  jelveny: p.jelveny || '',
  titulus: p.titulus || '',
  priusz: p.priusz || '',
  // A legendás tesztelők egyedi, a boltban nem kapható kerete (frame_<név>); a stíluslapban él a hozzá tartozó animáció.
  keret: /^frame_[a-z]+$/.test(p.keret || '') ? p.keret : '',
  hatter: /^bg_[a-z]+$/.test(p.hatter || '') ? p.hatter : '', // egyedi, szintén nem kapható kártyaháttér
  stats: statsForName(p.nev)
}));
const LEGEND_LABEL = 'LEGENDA';

// A nyilvántartott játékosok utoljára választott avatárja (név -> "av01"…"av50"),
// hogy a névválasztó kártyákon mindenkinél látsszon. Hibatűrő mentés, mint a statisztikánál.
const AVATARS_FILE = process.env.KB_AVATARS_FILE || path.join(__dirname, 'data', 'avatars.json'); // (a KB_AVATARS_FILE csak a teszteknek kell)
const AVATAR_ID_RE = /^av(0[1-9]|[1-4]\d|50)$/;
const { isSelectable: avatarSelectable } = require('./public/avatar-roles'); // csak a mind az 5 szerep-modellel rendelkező avatár választható
const okAvatar = (a) => typeof a === 'string' && AVATAR_ID_RE.test(a) && avatarSelectable(a);
let PROFILE_AVATARS = {};
try {
  PROFILE_AVATARS = JSON.parse(fs.readFileSync(AVATARS_FILE, 'utf8')) || {};
} catch (e) {
  if (e.code !== 'ENOENT') console.error('data/avatars.json nem olvasható – üresen indul:', e.message);
}
let avatarSaveTimer = null;
let avatarsPending = false;
function saveProfileAvatars() {
  clearTimeout(avatarSaveTimer);
  avatarsPending = true;
  avatarSaveTimer = setTimeout(() => {
    avatarsPending = false;
    try { fs.writeFileSync(AVATARS_FILE, JSON.stringify(PROFILE_AVATARS, null, 2)); storage.push('avatars'); } catch (e) {
      console.error('Nem sikerült menteni az avatárokat:', e.message);
    }
  }, 300);
}

const GUEST_PRIORS = PLAYER_DB.vendeg_priuszok || ['Előélete tiszta. Túl tiszta.'];

// ---------- szobakezelés ----------

const rooms = new Map(); // code -> Game
const sockets = new Map(); // socketId -> { code, playerId }
// NÉZŐ MÓD (/?watch=KÓD; stream, OBS): a néző NEM játékos – nincs a players között (nem foglal helyet), nincs munkamenete (játékbeli eseményt nem küldhet),
// a 'watch_state' eseményben a nyilvános állapotot kapja (publicState(null)). Szobánként legfeljebb MAX_WATCHERS néző.
const MAX_WATCHERS = Math.max(1, parseInt(process.env.KB_MAX_WATCHERS, 10) || 40);
const watchers = new Map(); // socketId -> szobakód
const watcherCount = (code) => { let n = 0; for (const c of watchers.values()) if (c === code) n++; return n; };
function syncWatchers(code) { const g = rooms.get(code); if (!g) return; g.watchers = watcherCount(code); g.broadcast(); }

// ---------- Discord-összekötés: tárgyalás-munkamenetek (courts.js) ----------
// A munkamenetek tárolása a többi adathoz hasonló (fájl + külső adatbázis). A szoba a motor igazsága a játék indulásáról/végéről,
// a munkamenet a jelentkezőké és a sorsolt szerepeké; a kettőt ez a híd köti össze.
const courts = createCourts({
  file: path.resolve(__dirname, process.env.KB_COURTS_FILE || 'data/courts.json'),
  persist: () => storage.push('courts'),
  resolveDiscordId: (userId) => { const u = authApi.directory.byId(userId); return (u && u.providers && u.providers.discord) || null; }
});
const courtRooms = {
  info(code) {
    const g = rooms.get(String(code || '').toUpperCase());
    if (!g) return null;
    const host = g.getPlayer(g.hostId());
    return {
      exists: true, phase: g.phase, hostUserId: (host && host.userId) || null, witnessEnabled: g.settings.witnessEnabled !== false,
      players: [...g.players.values()].filter((p) => !p.isBot).map((p) => ({ playerId: p.id, userId: p.userId || null, name: p.name, connected: p.connected }))
    };
  },
  // Indítás a tárgyalás-API-ból (Discord/web): a szoba a szokásos módon indul, az 1. kör szerepei az előre sorsoltak.
  start(code, preset) {
    const g = rooms.get(String(code || '').toUpperCase());
    if (!g) return { error: 'A szoba már nem létezik.' };
    if (g.phase !== PHASES.LOBBY) return { error: 'A szobában már folyik a játék.' };
    if (g.eligiblePlayers().length < 3) return { error: 'Legalább 3 játékos kell a szobában.' };
    g.presetRoles = preset || null;
    const patch = g.settings.modes && g.settings.modes.length ? null : { modes: ALL_MODES.slice() }; // nincs kiválasztott mód: GYORS JÁTÉK (minden ügytípus)
    const ok = g.startGame(patch, g.hostId());
    g.presetRoles = null;
    if (ok === false || g.phase === PHASES.LOBBY) return { error: 'A játék nem indulhatott el (válassz ügyiratmappát a lobbiban).' };
    return { ok: true };
  },
  // Szerver által létrehozott (üres) szoba a Discordról nyitott tárgyaláshoz: az első belépő a vezető (join_room átadja a házigazdaságot).
  createEmpty(hostUserId) {
    if (rooms.size >= MAX_ROOMS) return null;
    const code = newCode();
    if (!code) return null;
    const g = new Game(code, io);
    g.creatorIp = 'court';
    g.courtHostUserId = hostUserId;
    rooms.set(code, g);
    return code;
  },
  drop(code) {
    const g = rooms.get(code);
    if (g && g.activePlayers().length === 0) { g.dispose(); rooms.delete(code); }
  },
  // A tárgyalás szobája létezzen: ha megszűnt (takarítás / telepítés), újat nyitunk; folyó játék szobáját nem pótoljuk.
  ensureRoom(session) {
    const existing = rooms.get(session.roomCode);
    if (existing) { existing.courtHostUserId = existing.courtHostUserId || session.hostUserId; return session.roomCode; }
    if (session.status === 'IN_PROGRESS') throw new CourtError('no_room', 'A szoba megszűnt, a folyó tárgyalás nem folytatható.');
    const code = this.createEmpty(session.hostUserId);
    if (!code) throw new CourtError('rooms_full', 'A szerver jelenleg betelt, próbáld később.');
    return code;
  },
  // A weboldalról indított játék előtt: ha van sorsolt tárgyalás a szobához, az előre sorsolt szerepeket használjuk.
  presetFor(g) {
    const s = courts.forRoom(g.code);
    if (!s || s.status !== 'READY') return null;
    return courtsApi.startPrereq(s);
  }
};
// Szándékos kilépés / kirúgás a szobából: a játékos kikerül a tárgyalás jelentkezői közül is (Discord-panel, role-ok követik).
function courtLeft(game, playerId) {
  try {
    const p = game.getPlayer(playerId);
    if (p && p.userId) courts.leaveFromRoom(game.code, p.userId);
  } catch (e) { reportError('court-leave', e); }
}
// Hibajelentések a weboldalról: tárolás itt, a Discordra a bot posztolja ki (a /api/bot/bugreports végponton át).
const bugs = createBugReports({ file: path.resolve(__dirname, process.env.KB_BUGREPORTS_FILE || 'data/bugreports.json'), imageDir: path.resolve(__dirname, process.env.KB_BUGIMAGES_DIR || 'data/bugimages'), persist: () => storage.push('bugreports') });
const allowBugReport = makeLimiter(parseInt(process.env.KB_BUGREPORT_LIMIT, 10) || 4, 10 * 60 * 1000); // jelentés / 10 perc / játékos (a KB_BUGREPORT_LIMIT csak a teszteknek kell)
// A csatolt kép: a kliens kicsinyítve JPEG-ként küldi (data URL); itt a típust, a méretet és a fájl első bájtjait is ellenőrizzük.
const BUG_IMAGE_MAX = 1.6 * 1024 * 1024;
function parseBugImage(v) {
  if (v == null || v === '') return null;
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(v));
  const bad = (msg) => { const e = new Error(msg); e.status = 400; return e; };
  if (!m) throw bad('A kép formátuma nem megfelelő (JPEG, PNG vagy WebP lehet).');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 64) throw bad('A kép sérült.');
  if (buf.length > BUG_IMAGE_MAX) throw bad('A kép túl nagy (legfeljebb 1,5 MB).');
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP';
  const ext = isJpg ? 'jpg' : isPng ? 'png' : isWebp ? 'webp' : null;
  if (!ext) throw bad('A fájl nem valódi kép.');
  return { buf, ext };
}
app.post('/api/bugreport', (req, res, next) => {
  // a korlát a (nagy) törzs beolvasása ELŐTT dönt
  const user = authApi.session(req);
  if (!allowBugReport(user ? 'u:' + user.id : 'ip:' + req.ip)) return res.status(429).json({ error: 'Sok jelentést küldtél egymás után. Próbáld újra pár perc múlva.' });
  req.bugUser = user;
  next();
}, express.json({ limit: '2.4mb' }), (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = req.bugUser;
  const b = req.body || {};
  try {
    const image = parseBugImage(b.image);
    const item = bugs.add({ name: user ? user.username : b.name, account: !!user, kind: b.kind, text: b.text, where: b.where, room: b.room, userAgent: req.get('user-agent') });
    if (image) bugs.saveImage(item.id, image.buf, image.ext);
    res.json({ ok: true, id: item.id, image: !!image });
    try { courtsApi.notifyBot({ type: 'bug' }); } catch (_) { /* a bot 15 mp-en belül időzítővel is megkapja */ }
  } catch (e) {
    if (e.status === 400) return res.status(400).json({ error: e.message });
    reportError('bugreport', e);
    res.status(500).json({ error: 'A jelentést most nem sikerült elmenteni.' });
  }
});
// Játékmeghívó e-mailben: csak bejelentkezett fiók, a saját (lobbi-fázisú) szobájához; a szobakódot és a tagságot a szerver ellenőrzi.
// Visszaélés ellen: óránként 3, naponta 10 meghívó fiókonként, ugyanarra a címre ugyanabból a szobából óránként 1.
const allowInviteHour = makeLimiter(3, 60 * 60 * 1000), allowInviteDay = makeLimiter(10, 24 * 60 * 60 * 1000), allowInviteTo = makeLimiter(1, 60 * 60 * 1000);
app.post('/api/invite-email', express.json({ limit: '2kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = authApi.session(req);
  if (!user) return res.status(401).json({ error: 'Meghívót csak bejelentkezett fiókkal küldhetsz.' });
  const o = req.get('origin');
  if (o && o !== authApi.expectedOrigin(req)) return res.status(403).json({ error: 'A kérés másik oldalról érkezett.' });
  if (!authApi.mailer.enabled) return res.status(503).json({ error: 'A levélküldés jelenleg nem elérhető.' });
  const b = req.body || {};
  const code = String(b.code || '').toUpperCase();
  const address = String(b.email || '').trim().toLowerCase();
  if (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return res.status(400).json({ error: 'Adj meg egy érvényes e-mail címet.' });
  if (address === String(user.email || '').toLowerCase()) return res.status(400).json({ error: 'A saját címedre nem kell meghívót küldeni.' });
  const room = /^[A-Z0-9]{4}$/.test(code) ? courtRooms.info(code) : null;
  if (!room || room.phase !== 'lobby') return res.status(404).json({ error: 'A szoba nem létezik, vagy már folyik benne a játék.' });
  if (!room.players.some((p) => p.userId === user.id && p.connected)) return res.status(403).json({ error: 'Csak a szobában lévő játékos hívhat meg.' });
  if (!allowInviteHour('h:' + user.id) || !allowInviteDay('d:' + user.id)) return res.status(429).json({ error: 'Sok meghívót küldtél. Próbáld újra később.' });
  if (!allowInviteTo('t:' + code + ':' + address)) return res.status(429).json({ error: 'Erre a címre már küldtél meghívót ebbe a szobába.' });
  try {
    await authApi.mailer.sendTemplate('gameInvite', address, { inviter: user.username, code, url: authApi.mailer.origin + '/?room=' + code });
    res.json({ ok: true });
  } catch (e) {
    reportError('mail', e);
    res.status(502).json({ error: 'A meghívót most nem sikerült elküldeni.' });
  }
});
const courtsApi = createCourtsApi({ courts, auth: authApi, io, bugs, rooms: courtRooms, botToken: process.env.BOT_SERVICE_TOKEN || '', onError: reportError });
app.use('/api/bot', courtsApi.bot);
app.use('/api', courtsApi.web);
Game.setLifecycleHook((game, event) => {
  try {
    if (event === 'started') activity.gameStarted([...game.players.values()].filter((p) => !p.isBot).map((p) => p.name));
    else if (event === 'finished') activity.gameFinished();
    else if (event === 'aborted') activity.gameAborted();
  } catch (e) { reportError('activity', e); }
  try {
    if (event === 'started') courts.roomStarted(game.code);
    else if (event === 'finished') courts.roomFinished(game.code);
    else if (event === 'aborted' || event === 'disposed') courts.roomGone(game.code);
  } catch (e) { reportError('court-lifecycle', e); }
  // megszűnt szoba: a nézők kikerülnek (a Game.dispose 'watch_closed' üzenetet küld nekik), hogy egy később azonos kóddal nyíló szoba ne jusson el hozzájuk
  if (event === 'disposed') {
    try {
      for (const [sid, c] of watchers) if (c === game.code) watchers.delete(sid);
      io.in('w:' + game.code).socketsLeave('w:' + game.code);
    } catch (e) { reportError('watch-cleanup', e); }
  }
});
setInterval(() => { try { courts.expireStale(); } catch (e) { reportError('court-expire', e); } }, 30 * 60 * 1000).unref();
// percenként: hányan vannak online (nem bot, kapcsolódva), hány szobában – az admin "online" grafikonjához
function liveCounts() {
  let players = 0, roomsWithPeople = 0;
  for (const g of rooms.values()) { let n = 0; for (const p of g.players.values()) if (!p.isBot && p.connected) n++; players += n; if (n) roomsWithPeople++; }
  return { players, rooms: roomsWithPeople, sockets: io.engine.clientsCount };
}
setInterval(() => { try { activity.sample(liveCounts()); } catch (e) { reportError('activity', e); } }, 60 * 1000).unref();

// ---------- üzemeltetői műszerfal (GET /api/admin/overview, csak admin tokennel): élő szobák, szerver, fiókok, játékosok, aktivitás, hibajelentések ----------
const SERVER_STARTED = Date.now();
function adminOverview() {
  const t = Date.now(), DAY = 86400000;
  const live = []; let humans = 0, bots = 0, playing = 0, lobbies = 0, watching = 0;
  for (const g of rooms.values()) {
    const ps = [...g.players.values()], host = g.hostId();
    humans += ps.filter((p) => p.connected && !p.isBot).length; bots += ps.filter((p) => p.isBot).length; watching += g.watchers || 0;
    if (g.phase === PHASES.LOBBY) lobbies++; else playing++;
    live.push({ code: g.code, phase: g.phase, round: g.round || 0, rounds: (g.settings && g.settings.rounds) || 0, createdAt: g.createdAt || 0,
      watchers: g.watchers || 0, voice: !!(g.voiceAllowed && g.voiceOn),
      players: ps.map((p) => ({ name: p.name, bot: !!p.isBot, on: !!p.connected, host: p.id === host, score: p.score || 0 })) });
  }
  const people = (r) => r.players.filter((p) => p.on && !p.bot).length;
  live.sort((a, b) => people(b) - people(a) || b.createdAt - a.createdAt);
  let accounts = [];
  try { accounts = authApi.admin.listAccounts(); } catch (_) { /* a fiókkezelés most nem elérhető */ }
  try { activity.sample(liveCounts()); } catch (_) { /* a napló nem kritikus */ }
  const act = activity.summary(30), signups = new Map();
  for (const a of accounts) if (a.createdAt > t - 31 * DAY) { const k = dayOf(a.createdAt); signups.set(k, (signups.get(k) || 0) + 1); }
  for (const d of act.days) d.signups = signups.get(d.day) || 0;
  const week = weekStart(budapestDate()), recs = Object.values(STATS || {});
  let playerGames = 0, rounds = 0, weeklyActive = 0;
  for (const r of recs) { playerGames += r.jatek || 0; rounds += r.korok || 0; if (r.weekly && r.weekly.week === week) weeklyActive++; }
  const bugList = bugs.all(), byStatus = {}, byKind = {};
  for (const b of bugList) { const s = b.status || 'new'; byStatus[s] = (byStatus[s] || 0) + 1; byKind[b.kind] = (byKind[b.kind] || 0) + 1; }
  const mem = process.memoryUsage();
  return {
    time: t,
    live: { rooms: live, totals: { rooms: rooms.size, playing, lobbies, humans, bots, watching, sockets: io.engine.clientsCount } },
    server: { uptimeSeconds: Math.round(process.uptime()), startedAt: SERVER_STARTED, node: process.version, commit: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal }, render: !!process.env.RENDER, voice: VOICE_ENABLED, lobbyBots: LOBBY_BOTS, maxPlayers: MAX_PLAYERS, maxRooms: MAX_ROOMS },
    accounts: { total: accounts.length, new24h: accounts.filter((a) => a.createdAt > t - DAY).length, new7d: accounts.filter((a) => a.createdAt > t - 7 * DAY).length,
      active24h: accounts.filter((a) => a.lastLoginAt > t - DAY).length, active7d: accounts.filter((a) => a.lastLoginAt > t - 7 * DAY).length,
      providers: { password: accounts.filter((a) => a.password).length, discord: accounts.filter((a) => a.providers.includes('discord')).length, google: accounts.filter((a) => a.providers.includes('google')).length },
      legends: accounts.filter((a) => a.legend).length, waiting: accounts.filter((a) => a.mustChangePassword).length },
    players: { known: recs.length, weeklyActive, playerGames, rounds,
      top: lb.build(STATS, { period: 'osszes', metric: 'pont', weekStart: week, limit: 8 }).rows, topWeek: lb.build(STATS, { period: 'heti', metric: 'pont', weekStart: week, limit: 8 }).rows },
    activity: act,
    bugs: { total: bugList.length, byStatus, byKind, latest: bugList.slice(-25).reverse().map((b) => ({ id: b.id, ts: b.ts, name: b.name, account: !!b.account, kind: b.kind, text: String(b.text || '').slice(0, 400), where: b.where || '', room: b.room || '', status: b.status || 'new' })) },
    cards: cardFeedback.summary(), packs: { total: packs.count() }
  };
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // félreérthető karakterek nélkül

function newCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(code)) return code; // ütközésmentes: a meglévő szobák közt keresünk
  }
  return null;
}

// ---- Bejövő adatok alapszintű fertőtlenítése (méret-/típus-korlátok) ----
function cleanProfile(profile) {
  if (!profile || typeof profile !== 'object') return null;
  const s = (v) => String(v == null ? '' : v).slice(0, 150);
  return { titulus: s(profile.titulus), priusz: s(profile.priusz), jelveny: s(profile.jelveny) };
}
// A profil + a fiók felvett kozmetikumai. A cosm és az acct mezőt csak a szerver tölti ki, a socket
// azonosított fiókja alapján (identify), és csak akkor, ha a játékos a fiókja nevével lép be
// (a kliens nem hamisíthatja). Az acct jelzi a többieknek, hogy a játékos bejelentkezett fiók (barátnak jelölhető).
function profileFor(socket, name, rawProfile) {
  let profile = cleanProfile(rawProfile);
  try {
    const userId = socialApi.userOf(socket.id);
    const user = userId ? authApi.directory.byId(userId) : null;
    if (user && String(user.username).toLowerCase() === String(name || '').toLowerCase()) {
      profile = profile || { titulus: '', priusz: '', jelveny: '' };
      profile.acct = true;
      const cosm = shopApi.cosmeticsFor(user);
      if (cosm) profile.cosm = cosm;
    }
    // A legendás tesztelők nyilvántartási nevén mindenkinek ott az egyedi keret és a LEGENDA felirat
    // (a név foglalt: fiókkal nem regisztrálható, a kliens nem adhat hozzá saját kozmetikumot).
    const legend = REGISTRY.find((r) => r.nev === name);
    if (legend && legend.keret) {
      profile = profile || { titulus: '', priusz: '', jelveny: '' };
      // a legenda keret/háttér/felirata; a gazdája bolt-tárgyai (névhatás, pecsét) megmaradnak
      // (alapértelmezés: ha a tulajdonos nem vett fel mást a boltból; a "szekrényből" bármikor visszaveheti az egyedi kereteit)
      const mine = profile.cosm || {};
      profile.cosm = { ...mine, frame: mine.frame || legend.keret, ...(legend.hatter ? { bg: mine.bg || legend.hatter } : {}), labelText: mine.labelText || LEGEND_LABEL };
    }
  } catch (e) { /* a profil a kozmetikum nélkül is érvényes */ }
  return profile;
}
function cleanAvatar(avatar) {
  if (typeof avatar !== 'string') return '';
  if (AVATAR_ID_RE.test(avatar) && !avatarSelectable(avatar)) return ''; // a kivett avatár (régi tárolt érték) nem kerül a szobába
  return avatar.slice(0, 40);
}
// ---- Szobai csevegő: mindenki ír mindenkinek a szobában (lobbi + játék) ----
// Az üzenetek a szoba memóriájában élnek (utolsó CHAT_KEEP db); belépéskor/visszacsatlakozáskor megkapja a belépő.
// Szűrés: hossz, vezérlőkarakterek, sebességkorlát; a bejelentkezett játékos letiltottjának üzenete nem látszik neki.
const CHAT_MAX_LEN = 280, CHAT_KEEP = 80, CHAT_WINDOW_MS = 6000, CHAT_BURST = 4, CHAT_DUP_MS = 4000;
const chatTimes = new Map(); // socketId -> utolsó küldések időbélyegei
const cleanChatText = (v) => cleanText(v, CHAT_MAX_LEN); // (a tiltott karakterek listája a textclean.js-ben él)
function chatVisible(viewerSocketId, entry) {
  const viewer = socialApi.userOf(viewerSocketId);
  return !(viewer && entry.uid && socialApi.hides(viewer, entry.uid));
}
const chatPublic = ({ id, pid, name, text, ts }) => ({ id, pid, name, text, ts }); // (a küldő kulcsai és fiók-azonosítója nem megy ki a kliensekhez)

// ---- Moderáció ----
// Házigazdai némítás: a szoba lapja (game.chatMutes) játékos-azonosítót ÉS nevet tárol, így a név újracsatlakozással nem kerülhető meg.
// Az üzemeltetői némítás (moderation) a közös térre és a szobai csevegőre is vonatkozik. A jelentett közös-téri üzenet
// BOARD_HIDE_REPORTS különböző jelentő után automatikusan lekerül.
const BOARD_HIDE_REPORTS = 3;
const allowReport = makeLimiter(Math.max(1, parseInt(process.env.REPORTS_PER_10_MIN, 10) || 6), 10 * 60 * 1000); // jelentőnként 10 percenként legfeljebb 6 jelentés (REPORTS_PER_10_MIN)
const adminMutedMs = (socket) => moderation.mutedFor(socialApi.userOf(socket.id), clientIpOf(socket));
const mutedText = (ms) => 'Ideiglenesen el vagy némítva (még kb. ' + Math.max(1, Math.ceil(ms / 60000)) + ' perc).';
const senderKeysOf = (socket) => moderation.keysFor(socialApi.userOf(socket.id), clientIpOf(socket));
function hostMuted(game, player) {
  return !!(game.chatMutes && (game.chatMutes.has('p:' + player.id) || game.chatMutes.has('n:' + normName(player.name))));
}
// Közös-téri üzenet (és a hozzá tartozó hirdetés) eltávolítása mindenkinek; az üzemeltető és az automatikus elrejtés is ezt használja.
function hideBoardMessage(id) {
  const i = board.msgs.findIndex((m) => m.id === id);
  if (i < 0) return false;
  const [entry] = board.msgs.splice(i, 1);
  if (entry.kind === 'ad' && entry.code && board.ads.delete(entry.code)) { lastAdsJson = ''; refreshAds(); }
  io.to('board').emit('board_remove', { id });
  return true;
}
function chatFor(socketId, game) {
  return (game.chatLog || []).filter((m) => chatVisible(socketId, m)).slice(-50).map(chatPublic);
}

// ---- Közös tér: globális csevegő + hirdetőtábla ("keresek embereket") ----
// Az egész oldalon elérhető (névválasztó, menü, lobbi, játék). A hirdetés egy nyitott lobbi szobakódját teszi közzé
// (a kódot a szerver adja, a kliens nem hamisíthatja), amíg a szoba a lobbiban van, nincs tele, és legfeljebb 20 percig.
const BOARD_KEEP = 100, BOARD_MAX_LEN = 240, AD_MAX_LEN = 120, AD_TTL_MS = 20 * 60 * 1000, AD_GAP_MS = 3 * 60 * 1000;
const BOARD_WINDOW_MS = 30 * 1000, BOARD_BURST = 6, BOARD_GAP_MS = 1500, BOARD_DUP_MS = 10 * 1000;
const board = { msgs: [], seq: 0, ads: new Map(), adSeq: 0 }; // ads: szobakód -> hirdetés
const boardTimes = new Map(); // socketId -> küldések időbélyegei
const adGaps = new Map();     // fiók-azonosító / socketId -> utolsó hirdetés ideje
let lastAdsJson = '[]', adsTimer = null;

const boardPublic = ({ id, name, text, ts, kind }) => ({ id, name, text, ts, kind });
function boardFor(socketId) {
  return board.msgs.filter((m) => chatVisible(socketId, m)).slice(-60).map(boardPublic);
}

// A közös térben használt név: szobában a játékos neve, bejelentkezve a fiók neve; vendégnél a (szabad) megadott név.
function boardNameFor(socket, clientName) {
  const sess = sockets.get(socket.id);
  const game = sess && rooms.get(sess.code);
  const player = game && game.getPlayer(sess.playerId);
  if (player && !player.isBot) return { name: player.name };
  const userId = socialApi.userOf(socket.id);
  const user = userId ? authApi.directory.byId(userId) : null;
  if (user) return { name: user.username };
  const raw = typeof clientName === 'string' ? clientName.trim().slice(0, 20) : '';
  if (!raw) return { error: 'Előbb válaszd ki a karaktered (vagy a vendégnevedet), utána tudsz írni.' };
  // legenda nevén csak az írhat, aki az ő kártyájával játszik (szobában: fent), vendég nem
  if (REGISTRY.some((r) => normName(r.nev) === normName(raw))) return { error: 'Ez egy nyilvántartott játékos neve, vendégként nem használható.' };
  const problem = nameProblem(socket, raw);
  return problem ? { error: problem } : { name: raw };
}

function adsSnapshot() {
  const now = Date.now(), out = [];
  for (const [code, ad] of board.ads) {
    const game = rooms.get(code);
    const players = game ? game.activePlayers().length : 0;
    if (!game || players === 0 || game.phase !== PHASES.LOBBY || players >= MAX_PLAYERS || now - ad.ts > AD_TTL_MS) { board.ads.delete(code); continue; }
    out.push({ id: ad.id, code, name: ad.name, text: ad.text, ts: ad.ts, players, max: MAX_PLAYERS });
  }
  return out.sort((a, b) => b.ts - a.ts);
}
// A hirdetések listája csak változáskor megy ki (szoba megtelt / elindult / kiürült / lejárt / új hirdetés).
function refreshAds() {
  clearTimeout(adsTimer);
  adsTimer = setTimeout(() => {
    const ads = adsSnapshot(), json = JSON.stringify(ads);
    if (json !== lastAdsJson) { lastAdsJson = json; io.to('board').emit('board_ads', ads); }
  }, 250);
  if (adsTimer.unref) adsTimer.unref();
}
setInterval(refreshAds, 15 * 1000).unref();

// ---- Névszabály: foglalt név nem használható ----
// A nyilvántartott (legendás) nevek csak a saját kártyájukkal, a regisztrált játékosok nevei csak a bejelentkezett
// gazdájuknak járnak; ezek kis/nagybetűs, ékezetes változata sem (megszemélyesítés ellen). Szobán belül a nevek
// úgyis egyediek (kis/nagybetű nélkül). A hibaüzenet üres, ha a név használható.
const normName = (v) => String(v == null ? '' : v).normalize('NFKC').trim().toLocaleLowerCase('hu-HU');
function nameProblem(socket, rawName) {
  const name = String(rawName == null ? '' : rawName).trim();
  if (!name) return 'Adj meg egy nevet.';
  const n = normName(name);
  // a nyilvántartott nevek pontosan (pl. "marci" és "Marci" két külön legenda) használhatók a kártyájukkal
  if (!REGISTRY.some((r) => r.nev === name)) {
    const twin = REGISTRY.find((r) => normName(r.nev) === n);
    if (twin) return 'Ez a név a nyilvántartott „' + twin.nev + '” játékosé. Válassz másik nevet, vagy játssz az ő kártyájával.';
  }
  const owner = authApi.directory.byName(name);
  if (owner) {
    const userId = socialApi.userOf(socket.id);
    if (userId !== owner.id) return 'Ez a név egy regisztrált játékosé. Válassz másik nevet, vagy jelentkezz be vele.';
  }
  return '';
}

function cleanPlayerId(playerId, socketId) {
  const p = String(playerId || socketId).slice(0, 64).trim();
  // A botok azonosítója ("bot_…") látszik az állapotban: kliens nem használhatja, különben átvehetné a bot ülését.
  if (!p || /^bot_/i.test(p)) return socketId;
  return p;
}

// ---- Visszaélés-védelem: kliens-IP, sebességkorlát, kapcsolat- és szobakorlátok ----
// A Render proxy a valódi címet a X-Forwarded-For lista VÉGÉRE fűzi (az elejét a kliens hamisíthatja), ezért az utolsó elemet vesszük.
function clientIpOf(socket) {
  return clientIp.fromHeaders(socket.handshake.headers, socket.handshake.address); // (Cloudflare mögött a játékos címe, nem a Cloudflare-é – client-ip.js)
}
// Egyszerű csúszóablakos korlát: allow(kulcs) hamis, ha az ablakon belül már elfogyott a keret.
function makeLimiter(max, windowMs, cap = 5000) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) { hits.set(key, list); return false; }
    list.push(now);
    hits.set(key, list);
    if (hits.size > cap) hits.delete(hits.keys().next().value);
    return true;
  };
}
const MAX_ROOMS_PER_IP = Math.max(1, parseInt(process.env.MAX_ROOMS_PER_IP, 10) || 6);   // egy cím egyszerre ennyi szobát tarthat fenn
const MAX_SOCKETS_PER_IP = Math.max(5, parseInt(process.env.MAX_SOCKETS_PER_IP, 10) || 60); // és ennyi nyitott kapcsolatot
const AVATAR_SAVE_GAP_MS = 3000;
const avatarSavedAt = new Map(); // socketId -> utolsó avatár-mentés ideje
const allowQr = makeLimiter(30, 60 * 1000);

const socketsPerIp = new Map();
io.use((socket, next) => {
  const ip = clientIpOf(socket);
  const n = socketsPerIp.get(ip) || 0;
  if (n >= MAX_SOCKETS_PER_IP) return next(new Error('Túl sok nyitott kapcsolat erről a címről.'));
  socketsPerIp.set(ip, n + 1);
  socket.once('disconnect', () => {
    const left = (socketsPerIp.get(ip) || 1) - 1;
    if (left > 0) socketsPerIp.set(ip, left); else socketsPerIp.delete(ip);
  });
  next();
});
// Beállítások fertőtlenítése: szám-típusok határai, csak érvényes mód-kulcsok,
// saját vádak max. 30 db × 200 karakter. (A partial merge logika is itt él:
// csak a beküldött kulcsok íródnak felül a `prev`-ben.)
function sanitizeSettings(s, prev, extraModes = []) {
  const extra = new Set(extraModes); // a szobába felvett közösségi csomagok kulcsai (pack:KÓD)
  const clamp = (v, min, max, def) => {
    const n = parseInt(v, 10);
    if (isNaN(n)) return def;
    return Math.max(min, Math.min(max, n));
  };
  const num = (key, min, max) => (s[key] !== undefined ? clamp(s[key], min, max, prev[key]) : prev[key]);
  const bool = (key) => (s[key] !== undefined ? !!s[key] : prev[key]);
  return {
    speechSeconds: num('speechSeconds', 15, 180),
    defenderSeconds: num('defenderSeconds', 15, 120),
    prepSeconds: num('prepSeconds', 10, 120),
    witnessSeconds: num('witnessSeconds', 10, 120),
    closingSeconds: num('closingSeconds', 10, 60),
    rounds: num('rounds', 1, 12),
    witnessEnabled: bool('witnessEnabled'),
    challengesEnabled: bool('challengesEnabled'),
    autoNextRound: bool('autoNextRound'),
    autoNewGame: bool('autoNewGame'),
    juryQuestions: bool('juryQuestions'), // esküdt-kérdés (keresztkérdés a zárószavak után)
    questionSeconds: num('questionSeconds', 10, 40), // egy kérdésre adható válasz ideje
    challengeMode: s.challengeMode !== undefined ? (s.challengeMode === 'jury' ? 'jury' : 'judge') : prev.challengeMode, // 'judge' = bíró dönt, 'jury' = esküdtek szavaznak
    // Csak olyan módok maradhatnak, amelyekhez létezik pakli a cards.json-ben.
    modes: Array.isArray(s.modes)
      ? s.modes.filter((m) => ALL_MODES.includes(m) || extra.has(m)).slice(0, 24)
      : prev.modes,
    // Saját vádak: max. 30 db, darabonként max. 200 karakter, min. 4 karakter.
    customAccusations: Array.isArray(s.customAccusations)
      ? s.customAccusations.map((a) => String(a).slice(0, 200)).filter((a) => a.trim().length > 3).slice(0, 30)
      : prev.customAccusations
  };
}

// ---- Alapszintű védelem: eseményenkénti rate limit socketenként ----
// Egy hibás/kártékony kliens így sem tudja leterhelni a szervert.
const RATE_LIMIT_EVENTS_PER_SEC = 20;
const rateWindows = new Map(); // socketId -> { start, count, warned }

function isRateLimited(socket, evt) {
  const now = Date.now();
  let w = rateWindows.get(socket.id);
  if (!w || now - w.start >= 1000) {
    w = { start: now, count: 0, warned: false };
    rateWindows.set(socket.id, w);
  }
  w.count += 1;
  if (w.count > RATE_LIMIT_EVENTS_PER_SEC) {
    if (!w.warned) {
      w.warned = true;
      try { socket.emit('host_warning', { message: '⚠️ Túl sok kérés egy pillanat alatt – próbáld újra!' }); } catch (e) { /* */ }
      console.warn('Socket.IO sebességkorlát elérve');
    }
    return true;
  }
  return false;
}

const pidRoom = (playerId, code) => 'p:' + code + ':' + playerId;

// Avatar-dekorációk (nem kártyatartalom).
const APPEARANCES = ['bírói kalap', 'paróka', 'rabruha', 'napszemüveg', 'feltűnő csokornyakkendő', 'birkajelmez', 'pókaszapityó', 'ünnepi kalap'];

// Az aktív játékosok profiljához rácsatoljuk a nyilvántartási számait,
// hogy a lobby plakátjain megjelenhessen az "Elítélve/Felmentve" és a KÖZELLENSÉG.
// A Game.broadcast-ja minden state-küldés előtt meghívja.
function attachStats(game) {
  for (const p of game.players.values()) {
    if (p.profile) p.profile._stats = statsForName(p.name);
  }
  // Ha a szoba lobbiból játékba (vagy vissza) váltott, a benne lévő fiókok barátai új állapotot látnak.
  if (game._presencePhase !== game.phase) {
    game._presencePhase = game.phase;
    refreshAds(); // a játékba lépett szoba hirdetése lekerül a közös térről
    for (const [socketId, sess] of sockets) {
      if (sess.code !== game.code) continue;
      const uid = socialApi.userOf(socketId);
      if (uid) socialApi.touch(uid);
    }
  }
}

io.on('connection', (socket) => {

  // Minden eseménykezelő védve: egy hiba soha ne döntse le a szervert,
  // csak naplózzuk és szólunk a kliensnek. A rate limit is itt van bekötve.
  const safeOn = (evt, fn) => socket.on(evt, (...args) => {
    // A lecsatlakozás sosem eshet a korlát alá: különben aki egy másodpercen belül túl sok kérést küldött, majd kilépett,
    // "szellemként" bent maradna a szobában (csatlakozottnak látszik, foglalja a helyet, a játék rá vár).
    if (evt !== 'disconnect' && isRateLimited(socket, evt)) return;
    try {
      fn(...args);
    } catch (err) {
      console.error('HIBA a(z) "' + evt + '" eseménykezelőben:', err?.name);
      errors.record('socket', err, { event: evt });
      try { socket.emit('host_warning', { message: '⚠️ Belső hiba történt (“' + evt + '”). Próbáld újra!' }); } catch (e2) { /* */ }
    }
  });

  // ---- Fiók-azonosítás: a kliens a /api/friends/ticket jegyével jelzi, melyik fiók (vagy vendég) a socket ----
  // (A süti a socket létrejöttekor rögzül, ezért bejelentkezés/kijelentkezés után nem lehetne arra támaszkodni.)
  const presenceChanged = () => { const uid = socialApi.userOf(socket.id); if (uid) socialApi.touch(uid); refreshAds(); };
  safeOn('identify', (payload, ack) => {
    const ticket = payload && typeof payload.ticket === 'string' ? payload.ticket.slice(0, 80) : '';
    const userId = ticket ? socialApi.consumeTicket(ticket) : null;
    const prev = socialApi.userOf(socket.id);
    if (prev !== userId) {
      if (prev) { socket.leave('u:' + prev); socialApi.disconnect(socket.id); }
      if (userId) { socket.join('u:' + userId); socialApi.connect(userId, socket.id); }
    }
    if (typeof ack === 'function') ack({ ok: true, account: !!userId });
  });

  // ---- Meghívás a saját szobámba (csak barátnak, csak lobbiból) ----
  safeOn('friend_invite', ({ friendId } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const userId = socialApi.userOf(socket.id);
    const user = userId ? authApi.directory.byId(userId) : null;
    if (!user) return reply({ error: 'A meghíváshoz be kell jelentkezned.' });
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return reply({ error: 'Előbb hozz létre vagy lépj be egy szobába.' });
    if (game.phase !== PHASES.LOBBY) return reply({ error: 'Meghívni csak a lobbiból lehet.' });
    if (typeof friendId !== 'string' || friendId.length > 64) return reply({ error: 'Érvénytelen kérés.' });
    reply(socialApi.invite(user, friendId, sess.code));
  });

  // ---- Nyilvántartási kártyák a névválasztóhoz ----
  safeOn('get_registry', (...args) => {
    const ack = typeof args[0] === 'function' ? args[0] : args[1];
    const taken = new Set();
    for (const game of rooms.values()) {
      for (const p of game.players.values()) {
        if (p.connected) taken.add(p.name);
      }
    }
    if (typeof ack === 'function') ack({
      // claimed: a legenda kártyáját már igényelte egy fiók (attól kezdve csak a gazdája használhatja bejelentkezve)
      registry: REGISTRY.map((r) => ({ ...r, stats: statsForName(r.nev), avatar: okAvatar(PROFILE_AVATARS[r.nev]) ? PROFILE_AVATARS[r.nev] : '', claimed: !!authApi.directory.byName(r.nev) })),
      vendegPriuszok: GUEST_PRIORS,
      takenNames: Array.from(taken)
    });
  });

  // ---- Egy név bűnügyi számai (a bejelentkezett játékos saját kártyájához) ----
  // ---- Csevegő: üzenet küldése a szobának ----
  safeOn('chat_send', ({ text } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const player = game && game.getPlayer(sess.playerId);
    if (!player) return reply({ error: 'Csak szobában lehet csevegni.' });
    if (hostMuted(game, player)) return reply({ error: 'A házigazda elnémított ebben a szobában.' });
    const mutedMs = adminMutedMs(socket);
    if (mutedMs) return reply({ error: mutedText(mutedMs) });
    const clean = cleanChatText(text);
    if (!clean) return reply({ error: 'Üres üzenet.' });
    const now = Date.now();
    const recent = (chatTimes.get(socket.id) || []).filter((t) => now - t < CHAT_WINDOW_MS);
    if (recent.length >= CHAT_BURST) return reply({ error: 'Lassabban! Várj egy kicsit a következő üzenettel.' });
    game.chatLog = game.chatLog || [];
    const last = game.chatLog[game.chatLog.length - 1];
    if (last && last.pid === player.id && last.text === clean && now - last.ts < CHAT_DUP_MS) return reply({ error: 'Ezt az üzenetet épp most küldted.' });
    recent.push(now);
    chatTimes.set(socket.id, recent);
    game.chatSeq = (game.chatSeq || 0) + 1;
    const entry = { id: game.chatSeq, pid: player.id, name: player.name, text: clean, ts: now, uid: socialApi.userOf(socket.id) || null, keys: senderKeysOf(socket) };
    game.chatLog.push(entry);
    if (game.chatLog.length > CHAT_KEEP) game.chatLog.splice(0, game.chatLog.length - CHAT_KEEP);
    for (const [sid, s] of sockets) {
      if (s.code === sess.code && chatVisible(sid, entry)) io.to(sid).emit('chat_msg', chatPublic(entry));
    }
    reply({ ok: true, id: entry.id });
  });

  // ---- Moderáció: a házigazda némíthat / feloldhat valakit a szoba csevegőjében ----
  safeOn('chat_mute', ({ playerId, muted } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return reply({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return reply({ error: 'Csak a házigazda némíthat.' });
    const target = typeof playerId === 'string' ? game.getPlayer(playerId) : null;
    if (!target || target.id === sess.playerId) return reply({ error: 'Érvénytelen játékos.' });
    if (target.isBot) return reply({ error: 'A botok nem csevegnek.' });
    game.chatMutes = game.chatMutes || new Set();
    for (const k of ['p:' + target.id, 'n:' + normName(target.name)]) { if (muted) game.chatMutes.add(k); else game.chatMutes.delete(k); }
    game.broadcast(); // a némítás látszik a játékos-listában (chatMuted)
    reply({ ok: true, muted: !!muted });
  });

  // ---- Moderáció: üzenet jelentése (szobai csevegő) ----
  safeOn('chat_report', ({ id } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const player = game && game.getPlayer(sess.playerId);
    if (!player) return reply({ error: 'Csak szobában lehet jelenteni.' });
    const entry = Number.isInteger(id) ? (game.chatLog || []).find((m) => m.id === id) : null;
    if (!entry || !chatVisible(socket.id, entry)) return reply({ error: 'Ez az üzenet már nem érhető el.' });
    if (entry.pid === player.id) return reply({ error: 'A saját üzenetedet nem jelentheted.' });
    const rkey = moderation.reporterKey(socialApi.userOf(socket.id), clientIpOf(socket));
    if (!allowReport(rkey)) return reply({ error: 'Túl sok jelentés. Próbáld újra később.' });
    const r = moderation.report({ channel: 'room', code: sess.code, msgId: entry.id, name: entry.name, text: entry.text, reporter: player.name, reporterKey: rkey, senderKeys: entry.keys });
    if (r.added) for (const [sid, s] of sockets) if (s.code === sess.code) io.to(sid).emit('chat_flag', { id: entry.id, count: r.count });
    reply({ ok: true, already: !r.added });
  });

  // ---- Moderáció: üzenet jelentése (közös tér); BOARD_HIDE_REPORTS különböző jelentés után az üzenet lekerül ----
  safeOn('board_report', ({ id } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const entry = Number.isInteger(id) ? board.msgs.find((m) => m.id === id) : null;
    if (!entry || !chatVisible(socket.id, entry)) return reply({ error: 'Ez az üzenet már nem érhető el.' });
    const uid = socialApi.userOf(socket.id), ip = clientIpOf(socket);
    const rkey = moderation.reporterKey(uid, ip);
    // saját üzenet: fióknál a fiók-azonosító, vendégnél a cím egyezik
    const own = entry.uid ? entry.uid === uid : (!uid && (entry.keys || []).includes(rkey));
    if (own) return reply({ error: 'A saját üzenetedet nem jelentheted.' });
    if (!allowReport(rkey)) return reply({ error: 'Túl sok jelentés. Próbáld újra később.' });
    const sess = sockets.get(socket.id), game = sess && rooms.get(sess.code), player = game && game.getPlayer(sess.playerId);
    const r = moderation.report({ channel: 'board', code: '', msgId: entry.id, name: entry.name, text: entry.text, reporter: (player && player.name) || (uid && (authApi.directory.byId(uid) || {}).username) || 'vendég', reporterKey: rkey, senderKeys: entry.keys });
    let hidden = false;
    if (r.count >= BOARD_HIDE_REPORTS) hidden = hideBoardMessage(entry.id);
    reply({ ok: true, already: !r.added, hidden });
  });

  // ---- Közös tér: feliratkozás (előzmény + aktuális hirdetések) ----
  safeOn('board_sub', (_payload, ack) => {
    socket.join('board');
    if (typeof ack === 'function') ack({ msgs: boardFor(socket.id), ads: adsSnapshot() });
  });

  // ---- Közös tér: üzenet ----
  safeOn('board_send', ({ text, name } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const who = boardNameFor(socket, name);
    if (who.error) return reply({ error: who.error });
    const mutedMs = adminMutedMs(socket);
    if (mutedMs) return reply({ error: mutedText(mutedMs) });
    const clean = cleanChatText(text).slice(0, BOARD_MAX_LEN);
    if (!clean) return reply({ error: 'Üres üzenet.' });
    const now = Date.now();
    const recent = (boardTimes.get(socket.id) || []).filter((t) => now - t < BOARD_WINDOW_MS);
    if (recent.length && now - recent[recent.length - 1] < BOARD_GAP_MS) return reply({ error: 'Lassabban! Várj egy kicsit a következő üzenettel.' });
    if (recent.length >= BOARD_BURST) return reply({ error: 'Túl sok üzenet. Várj fél percet.' });
    const last = [...board.msgs].reverse().find((m) => m.kind === 'msg' && m.name === who.name);
    if (last && last.text === clean && now - last.ts < BOARD_DUP_MS) return reply({ error: 'Ezt az üzenetet épp most küldted.' });
    recent.push(now);
    boardTimes.set(socket.id, recent);
    board.seq += 1;
    const entry = { id: board.seq, kind: 'msg', name: who.name, text: clean, ts: now, uid: socialApi.userOf(socket.id) || null, keys: senderKeysOf(socket) };
    board.msgs.push(entry);
    if (board.msgs.length > BOARD_KEEP) board.msgs.splice(0, board.msgs.length - BOARD_KEEP);
    const members = io.sockets.adapter.rooms.get('board') || new Set();
    for (const sid of members) if (chatVisible(sid, entry)) io.to(sid).emit('board_msg', boardPublic(entry));
    reply({ ok: true, id: entry.id });
  });

  // ---- Közös tér: hirdetés a saját (nyitott lobbi) szobámról ----
  safeOn('board_ad', ({ text } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const player = game && game.getPlayer(sess.playerId);
    if (!player) return reply({ error: 'Hirdetni csak a saját szobádból lehet: előbb hozz létre vagy lépj be egy szobába.' });
    const mutedMs = adminMutedMs(socket);
    if (mutedMs) return reply({ error: mutedText(mutedMs) });
    if (game.phase !== PHASES.LOBBY) return reply({ error: 'Hirdetni csak a lobbiból lehet, a játék elindulása előtt.' });
    if (game.activePlayers().length >= MAX_PLAYERS) return reply({ error: 'A szoba tele van, nincs mit hirdetni.' });
    const existing = adsSnapshot().find((a) => a.code === sess.code);
    if (existing) return reply({ error: 'A szobának már van hirdetése. Addig érvényes, amíg a szoba a lobbiban van (legfeljebb 20 percig).' });
    const key = socialApi.userOf(socket.id) || socket.id;
    const now = Date.now();
    if (now - (adGaps.get(key) || 0) < AD_GAP_MS) return reply({ error: 'Hirdetni 3 percenként lehet. Várj egy kicsit.' });
    if (board.ads.size >= 30) return reply({ error: 'Most túl sok a hirdetés. Próbáld később.' });
    const clean = cleanChatText(text).slice(0, AD_MAX_LEN) || 'Keresek embereket a szobámba!';
    adGaps.set(key, now);
    if (adGaps.size > 2000) adGaps.delete(adGaps.keys().next().value);
    board.adSeq += 1;
    board.ads.set(sess.code, { id: board.adSeq, name: player.name, text: clean, ts: now, owner: socket.id, uid: socialApi.userOf(socket.id) || null });
    // a közös csevegőben is megjelenik egy sor
    board.seq += 1;
    const entry = { id: board.seq, kind: 'ad', name: player.name, text: '📣 ' + clean, ts: now, uid: socialApi.userOf(socket.id) || null, keys: senderKeysOf(socket), code: sess.code };
    board.msgs.push(entry);
    if (board.msgs.length > BOARD_KEEP) board.msgs.splice(0, board.msgs.length - BOARD_KEEP);
    const members = io.sockets.adapter.rooms.get('board') || new Set();
    for (const sid of members) if (chatVisible(sid, entry)) io.to(sid).emit('board_msg', boardPublic(entry));
    lastAdsJson = '';
    refreshAds();
    reply({ ok: true, code: sess.code });
  });

  // ---- NÉZŐ MÓD: egy szoba nézése játékos nélkül (stream, OBS) – a nyilvános állapot a 'watch_state' eseményben jön ----
  function stopWatching() {
    const code = watchers.get(socket.id);
    if (!code) return;
    watchers.delete(socket.id);
    socket.leave('w:' + code);
    syncWatchers(code);
  }
  safeOn('watch_room', ({ code } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const norm = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(norm)) return reply({ error: 'Érvénytelen szobakód.' });
    if (sockets.has(socket.id)) return reply({ error: 'Játékosként nem lehetsz egyszerre néző is.' });
    const game = rooms.get(norm);
    if (!game) return reply({ error: 'Ez a szoba nem létezik, vagy már bezárult.' });
    if (watchers.get(socket.id) !== norm) {
      if (watcherCount(norm) >= MAX_WATCHERS) return reply({ error: 'Ennek a tárgyalásnak most túl sok nézője van – próbáld később.' });
      stopWatching();
      watchers.set(socket.id, norm);
      socket.join('w:' + norm);
    }
    game.watchers = watcherCount(norm);
    reply({ ok: true, state: game.publicState(null) });
    game.broadcast(); // a játékosok látják a nézőszámot
  });

  // ---- JÁTÉKBELI HANG (BÉTA, WebRTC): a szerver csak a kapcsolatfelvételt (SDP) közvetíti két játékos között; a hang közvetlenül megy ----
  const voiceCtx = () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const me = game && game.getPlayer(sess.playerId);
    return me ? { sess, game, me } : null;
  };
  safeOn('voice_room', ({ on } = {}, ack) => { // a házigazda be- / kikapcsolja a hangot a szobában
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const c = voiceCtx();
    if (!c) return reply({ error: 'Nincs szoba.' });
    if (!c.game.voiceAllowed) return reply({ error: 'A játékbeli hang ezen a szerveren nincs bekapcsolva.' });
    if (c.game.hostId() !== c.sess.playerId) return reply({ error: 'A hangot a házigazda kapcsolhatja be.' });
    c.game.voiceOn = !!on;
    if (!c.game.voiceOn) c.game.voicePeers = new Set();
    c.game.broadcast();
    reply({ ok: true, on: c.game.voiceOn });
  });
  safeOn('voice_join', (_p, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const c = voiceCtx();
    if (!c) return reply({ error: 'Nincs szoba.' });
    if (!c.game.voiceAllowed || !c.game.voiceOn) return reply({ error: 'A hang ebben a szobában nincs bekapcsolva.' });
    if (c.me.isBot) return reply({ error: 'A botok nem beszélnek.' });
    c.game.voicePeers = c.game.voicePeers || new Set();
    if (!c.game.voicePeers.has(c.me.id) && c.game.voicePeers.size >= (c.game.voiceMax || VOICE_MAX)) return reply({ error: 'A hang (béta) legfeljebb ' + (c.game.voiceMax || VOICE_MAX) + ' fős.' });
    c.game.voicePeers.add(c.me.id);
    c.game.broadcast();
    reply({ ok: true, peers: [...c.game.voicePeers] });
  });
  safeOn('voice_leave', (_p, ack) => {
    const c = voiceCtx();
    if (c && c.game.voicePeers && c.game.voicePeers.delete(c.me.id)) c.game.broadcast();
    if (typeof ack === 'function') ack({ ok: true });
  });
  safeOn('voice_signal', ({ to, data } = {}) => { // ajánlat / válasz továbbítása egy másik, a hangban lévő játékosnak (ugyanabban a szobában)
    const c = voiceCtx();
    if (!c || !c.game.voiceOn || !c.game.voicePeers || !c.game.voicePeers.has(c.me.id)) return;
    if (typeof to !== 'string' || to === c.me.id || !c.game.voicePeers.has(to)) return;
    if (!data || typeof data !== 'object' || !['offer', 'answer', 'bye'].includes(data.type)) return;
    const sdp = typeof data.sdp === 'string' ? data.sdp : '';
    if (sdp.length > 20000) return;
    io.to(pidRoom(to, c.sess.code)).emit('voice_signal', { from: c.me.id, data: { type: data.type, sdp } });
  });

  // ---- Közös tér: a saját hirdetés visszavonása (a szoba bármelyik tagja) ----
  safeOn('board_ad_remove', (_payload, ack) => {
    const sess = sockets.get(socket.id);
    if (sess && board.ads.delete(sess.code)) { lastAdsJson = ''; refreshAds(); }
    if (typeof ack === 'function') ack({ ok: true });
  });

  // ---- Szabad-e a név? (a vendég-névmező előzetes ellenőrzése; a szerver a belépéskor úgyis kikényszeríti) ----
  safeOn('check_name', ({ name, guest } = {}, ack) => {
    if (typeof ack !== 'function') return;
    const clean = typeof name === 'string' ? name.slice(0, 40) : '';
    let problem = nameProblem(socket, clean);
    // A vendég-névmezőbe sem írható be egy legenda pontos neve: arra a kártyája való (a kerete is azzal jár).
    if (!problem && guest && REGISTRY.some((r) => r.nev === clean.trim())) {
      problem = 'Ez egy nyilvántartott játékos neve. Válaszd ki a kártyáját a „A legendás tesztelők” között, vagy használj másik nevet.';
    }
    ack(problem ? { error: problem } : { ok: true });
  });

  safeOn('get_stats', ({ name } = {}, ack) => {
    if (typeof ack !== 'function') return;
    ack({ stats: typeof name === 'string' ? statsForName(name.slice(0, 40)) : null });
  });

  // ---- Egy nyilvántartott játékos avatárjának mentése (kártyára kattintás után) ----
  safeOn('set_avatar', ({ name, avatar } = {}) => {
    if (typeof name !== 'string' || !REGISTRY.some((r) => r.nev === name)) return;
    if (!okAvatar(avatar)) return;
    // Az igényelt (fiókhoz kötött) legenda kártyájának avatárját csak a gazdája írhatja át, bejelentkezve.
    const owner = authApi.directory.byName(name);
    if (owner && owner.legend && socialApi.userOf(socket.id) !== owner.id) return;
    // Aki épp játékban van (ŐRIZETBEN), annak az avatárját más nem írhatja át.
    for (const game of rooms.values()) {
      for (const p of game.players.values()) if (p.connected && p.name === name) return;
    }
    if (PROFILE_AVATARS[name] === avatar) return; // nincs változás: nem írunk lemezre / adatbázisba
    const at = Date.now();
    if (at - (avatarSavedAt.get(socket.id) || 0) < AVATAR_SAVE_GAP_MS) return; // a mentés (lemez + adatbázis) ne legyen ismételgethető
    avatarSavedAt.set(socket.id, at);
    PROFILE_AVATARS[name] = avatar;
    saveProfileAvatars();
  });

  function detachPreviousRoom() {
    const prev=sockets.get(socket.id);
    if (!prev) return;
    sockets.delete(socket.id);
    socket.leave(prev.code);
    socket.leave(pidRoom(prev.playerId, prev.code));
    const game=rooms.get(prev.code);
    if (game && ![...sockets.values()].some((x)=>x.code===prev.code&&x.playerId===prev.playerId)) game.handleLeave(prev.playerId);
    dropIfAbandoned(prev.code);
    presenceChanged();
  }

  // Szándékos kilépés után az üres lobbi-szoba azonnal megszűnik (különben a 10 perces takarításig lefoglalná a helyet).
  // Kapcsolatvesztésnél NEM hívjuk: ott a szoba szándékosan marad, hogy a frissítés / újracsatlakozás után visszalehessen térni.
  function dropIfAbandoned(code) {
    const game = rooms.get(code);
    if (!game || game.phase !== PHASES.LOBBY) return;
    if (courts.forRoom(code)) return; // élő Discord-tárgyalás szobáját megtartjuk
    if ([...game.players.values()].some((p) => !p.isBot && p.connected)) return; // a botok nem tartanak életben szobát
    if ([...sockets.values()].some((x) => x.code === code)) return;
    game.dispose();
    rooms.delete(code);
    refreshAds();
    console.log('room removed (abandoned)');
  }

  // ---- Szoba létrehozása ----
  safeOn('create_room', ({ name, avatar, playerId, profile }, ack) => {
    stopWatching(); // aki eddig nézett, az játékosként már nem néző
    if (rooms.size >= MAX_ROOMS) return ack && ack({ error: 'A szerver jelenleg betelt – próbálj meg később csatlakozni!' });
    // Egy címről egyszerre csak néhány szoba: egyetlen kapcsolat se tölthesse meg az összes helyet.
    // (A szándékosan elhagyott üres lobbi-szoba azonnal megszűnik, ezért a normál játék ezt nem éri el.)
    const ip = clientIpOf(socket);
    if ([...rooms.values()].filter((g) => g.creatorIp === ip).length >= MAX_ROOMS_PER_IP) {
      return ack && ack({ error: 'Túl sok szobád van nyitva egyszerre. Lépj ki a feleslegesekből, vagy várd meg, míg megszűnnek.' });
    }
    const code = newCode();
    if (!code) return ack && ack({ error: 'Nem sikerült szobát létrehozni.' });
    const pid = cleanPlayerId(playerId, socket.id);
    const nameIssue = nameProblem(socket, name);
    if (nameIssue) return ack && ack({ error: nameIssue });
    detachPreviousRoom();
    const game = new Game(code, io);
    game.creatorIp = ip;
    game.voiceAllowed = VOICE_ENABLED; game.voiceMax = VOICE_MAX; // játékbeli hang (béta): a házigazda kapcsolja be (voice_room)
    rooms.set(code, game);
    game.addPlayer(pid, name, cleanAvatar(avatar), true);
    game.getPlayer(pid).profile = profileFor(socket, name, profile);
    game.getPlayer(pid).userId = socialApi.userOf(socket.id) || null; // csak a szerver tölti (a tárgyalás-összekötéshez)
    // A bejelentkezett házigazda saját és mentett csomagjai készen állnak a lobbiban (a pillanatfelvétel a szoba létrehozásakor készül).
    if (game.getPlayer(pid).userId) {
      try {
        const hostRef = { id: game.getPlayer(pid).userId }, mine = packs.mine(hostRef);
        for (const m of [...mine.owned, ...mine.saved].slice(0, 12)) { const snap = packs.modeFor(m.code, hostRef); if (snap) game.addExtraMode(m.code, snap); }
      } catch (e) { reportError('packs-room', e); }
    }
    game.getPlayer(pid).sessionToken = crypto.randomBytes(24).toString('hex');
    socket.join(code);
    socket.join(pidRoom(pid, code));
    sockets.set(socket.id, { code, playerId: pid });
    ack && ack({ code, playerId: pid, sessionToken: game.getPlayer(pid).sessionToken, state: game.publicState(pid), appearances: APPEARANCES, chat: [] });
    game.broadcast();
    presenceChanged();
  });

  // ---- Csatlakozás kóddal (visszacsatlakozás is ez) ----
  safeOn('join_room', ({ code, name, avatar, playerId, profile, sessionToken, resume }, ack) => {
    stopWatching(); // aki eddig nézett, az játékosként már nem néző
    const norm = String(code || '').trim().toUpperCase();
    const game = rooms.get(norm);
    if (!game) {
      // A szerver újraindulhatott (a szobák memóriában élnek) – érthető hiba,
      // a kliens ezzel visszakerül a menübe, nem ragad be.
      return ack && ack({ error: 'A szoba megszűnt, hozz létre egy újat! (' + norm + ')' });
    }
    const pid = cleanPlayerId(playerId, socket.id);
    // KIRÚGOTT játékos: az adott játék alatt a kóddal sem tud visszalépni.
    // A lobbyba visszatérve (vagy új játékkal) a házigazda újra meghívhatja.
    if ((game.kickedIds.has(pid) || game.kickedNames.has(String(name).slice(0,20).toLowerCase())) && game.phase !== 'lobby') {
      return ack && ack({ error: 'A házigazda kirúgott a szobából – a lobbyba visszatérve, vagy új játékkal csatlakozhatsz újra.' });
    }
    const returning = game.players.has(pid);
    const existing = game.getPlayer(pid);
    // VISSZATÉRÉS (F5 / újracsatlakozás): csak a saját, korábbi ülésre. Ha nincs ilyen ülés, a szoba "megszűnt" a kliens számára – nem léptetjük be új játékosként
    // (pl. időközben megszűnt, majd azonos kóddal újranyílt szobába).
    if (resume === true && !returning) {
      return ack && ack({ error: 'A szoba megszűnt, hozz létre egy újat! (' + norm + ')' });
    }
    // Visszatérő ülést csak az vehet át, akinél a szobától kapott munkamenet-token van. A botoknak és a tokenje nincs ülésnek
    // sosincs "gazdája" kliens-oldalon, ezért ezeket senki nem veheti át.
    if (returning && (existing.isBot || !existing.sessionToken || existing.sessionToken !== sessionToken)) {
      return ack && ack({error:'Ez a játékosazonosító másik munkamenethez tartozik.'});
    }
    if (!returning) {
      if (game.activePlayers().length >= MAX_PLAYERS) {
        return ack && ack({ error: 'A szoba tele van (max ' + MAX_PLAYERS + ' játékos).' });
      }
      const nameIssue = nameProblem(socket, name);
      if (nameIssue) return ack && ack({ error: nameIssue });
      // Ugyanaz a név egyszer lehet a szobában.
      const nameTaken = Array.from(game.players.values())
        .some((p) => p.connected && p.name.toLowerCase() === String(name).toLowerCase());
      if (nameTaken) {
        return ack && ack({ error: '"' + name + '" már ŐRIZETBEN van ebben a szobában!' });
      }
    }
    const prev=sockets.get(socket.id);
    if (prev && (prev.code!==norm || prev.playerId!==pid)) detachPreviousRoom();
    game.addPlayer(pid, name, cleanAvatar(avatar), false);
    const meP = game.getPlayer(pid);
    if (meP.kickedOut) {
      meP.kickedOut = false; // lobbyban a házigazda visszahívhatta
      game.kickedIds.delete(pid);
    }
    meP.profile = profileFor(socket, name, profile);
    meP.userId = socialApi.userOf(socket.id) || null;
    // Discordról nyitott tárgyalás szobája: a tárgyalás vezetője a házigazda, akkor is, ha más lépett be előbb.
    if (game.courtHostUserId && meP.userId === game.courtHostUserId && game.phase === 'lobby' && !meP.isHost) {
      for (const p of game.players.values()) p.isHost = false;
      meP.isHost = true;
    }
    if (!meP.sessionToken) meP.sessionToken = crypto.randomBytes(24).toString('hex');
    socket.join(norm);
    socket.join(pidRoom(pid, norm));
    sockets.set(socket.id, { code: norm, playerId: pid });
    if (returning) game.handleReconnect(pid);
    ack && ack({ code: norm, playerId: pid, sessionToken: meP.sessionToken, state: game.publicState(pid), appearances: APPEARANCES, chat: chatFor(socket.id, game) });
    game.broadcast();
    presenceChanged();
  });

  // ---- Botok (teszteléshez) ----
  // Ack-robusztus: működik payload nélküli (ack az első arg) ÉS payload+ack
  // (ack az utolsó arg) hívási formával is.
  const findAck = (args) => args.find((a) => typeof a === 'function');
  safeOn('add_bot', (...args) => {
    const ack = findAck(args);
    if (!LOBBY_BOTS) return ack && ack({ error: 'A botok ezen a szerveren ki vannak kapcsolva.' });
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return ack && ack({ error: 'Csak a házigazda adhat hozzá botot.' });
    if (game.players.size >= MAX_PLAYERS) return ack && ack({ error: 'A szoba tele van (max ' + MAX_PLAYERS + ').' });
    game.addBot();
    ack && ack({ ok: true });
  });

  safeOn('remove_bot', (...args) => {
    const ack = findAck(args);
    if (!LOBBY_BOTS) return ack && ack({ error: 'A botok ezen a szerveren ki vannak kapcsolva.' });
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return ack && ack({ error: 'Csak a házigazda vehet el botot.' });
    game.removeBot();
    ack && ack({ ok: true });
  });

  // ---- Közösségi csomag felvétele a szobába kód alapján (csak a házigazda, csak a lobbiban); a felvett csomag ki is van jelölve ----
  safeOn('pack_add', ({ code } = {}, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return reply({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return reply({ error: 'Csak a házigazda vehet fel csomagot.' });
    if (game.phase !== PHASES.LOBBY) return reply({ error: 'Csomagot csak a lobbiban vehetsz fel.' });
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!PACK_CODE_RE.test(clean)) return reply({ error: 'A csomag kódja 6 betű vagy szám.' });
    if (game.extraModeKeys().length >= 12 && !game.extraModes['pack:' + clean]) return reply({ error: 'Egy szobában legfeljebb 12 csomag lehet.' });
    const uid = socialApi.userOf(socket.id), lookupKey = clientIpOf(socket);
    if (!packs.lookupAllowed(lookupKey)) return reply({ error: 'Túl sok sikertelen kód. Próbáld újra pár perc múlva.' });
    const snap = packs.modeFor(clean, uid ? { id: uid } : null);
    if (!snap) { packs.lookupMiss(lookupKey); return reply({ error: 'Nincs ilyen csomag (vagy elrejtették).' }); }
    const key = game.addExtraMode(clean, snap);
    if (!key) return reply({ error: 'A csomag hibás, nem használható.' });
    game.settings = sanitizeSettings({ modes: Array.from(new Set([...(game.settings.modes || []), key])) }, game.settings, game.extraModeKeys());
    reply({ ok: true, key, name: snap.nev, state: game.publicState(sess.playerId) });
    game.broadcast();
  });

  // ---- Beállítások a lobbyban ----
  safeOn('update_settings', ({ settings }, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return ack && ack({ error: 'Csak a házigazda módosíthat.' });
    // Részleges, fertőtlenített beállítás-egyesítés: csak a beküldött kulcsok íródnak
    // felül, a számok a határaikra szorulnak. Így a mappa-klikk (ami azonnal, csak
    // a módokat érintve is megérkezhet) nem törli el a többi beállítást.
    game.settings = sanitizeSettings(settings || {}, game.settings, game.extraModeKeys());
    ack && ack({ ok: true, state: game.publicState(sess.playerId) });
    game.broadcast();
  });

  // ---- Lobbi: "kész vagyok" jelzés (a játékos csak a SAJÁTJÁT állíthatja; a szerver a munkamenetből tudja, ki ő) ----
  safeOn('set_ready', ({ ready } = {}, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return typeof ack === 'function' && ack({ error: 'Nincs szoba.' });
    const ok = game.setReady(sess.playerId, ready === true);
    if (typeof ack === 'function') ack(ok ? { ok: true, ready: ready === true } : { error: 'Csak a lobbiban jelezhetsz.' });
  });

  // TÁRGYALÁS MEGKEZDÉSE: a gombbal együtt érkező beállítások (módok!) a
  // hiteles forrás – a korábban mentett állapotot felülírják.
  safeOn('start_game', (...args) => {
    const ack = args.find((a) => typeof a === 'function');
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return;
    if (game.hostId() !== sess.playerId) return ack && ack({error:'Csak a házigazda indíthat tárgyalást.'});
    if (game.activePlayers().length < 3) return ack && ack({error:'Legalább 3 játékos kell.'});
    const payload = args.find((a) => a && typeof a === 'object' && !Array.isArray(a));
    const raw = (payload && payload.settings) || null;
    // A start-gombbal érkező beállítások is fertőtlenítve mennek a motorhoz
    // (számok határai, csak érvényes mód-kulcsok, max. 30 db × 200 karakteres saját vád).
    const patch = raw ? sanitizeSettings(raw, game.settings, game.extraModeKeys()) : null;
    // Discordról/webről sorsolt tárgyalás: az 1. kör szerepei az előre sorsoltak; ha valaki még nincs a szobában, nem indulunk.
    const cp = courtRooms.presetFor(game);
    if (cp && cp.missing.length) return ack && ack({ error: 'A sorsolt játékosok közül még nem léptek be: ' + cp.missing.join(', ') + '.' });
    game.presetRoles = cp ? cp.preset : null;
    const ok = game.startGame(patch, sess.playerId);
    game.presetRoles = null;
    if (ok === false) {
      // Nincs érvényes ügyiratmappa (játékmód) kiválasztva.
      return ack && ack({ error: 'Válassz legalább egy ügyiratmappát (játékmódot) a TÁRGYALÁS MEGKEZDÉSE előtt!' });
    }
    for (const m of game.settings.modes || []) if (String(m).startsWith('pack:')) { try { packs.noteUse(String(m).slice(5)); } catch (_) { /* a számláló hibája nem állíthatja meg a játékot */ } }
    ack && ack({ ok: true, state: game.publicState(sess.playerId) });
  });

  // ---- Tárgyalás események ----
  safeOn('accusation_read', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.accusationReadBy(sess.playerId); // csak a kör bírója (ha nincs a teremben: a házigazda) – game.js canReadAccusation
  });

  safeOn('done_speaking', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.doneSpeaking(sess.playerId);
  });

  safeOn('vote_verdict', ({ verdict }, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return;
    game.castVerdictVote(sess.playerId, verdict);
    ack && ack({ ok: true });
  });

  safeOn('vote_challenge', ({ who, done }) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.castChallengeVote(sess.playerId, who, done);
  });

  // ---- Kihívás-ellenőrzés: a BÍRÓ döntése ----
  // A szerver itt ellenőrzi, hogy tényleg az adott ügy bírója küldte-e
  // (a kliens nem tudja megkerülni).
  safeOn('challenge_decision', ({ who, done }, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    const ok = game.resolveChallenge(sess.playerId, who, !!done);
    if (!ok) return ack && ack({ error: 'Csak az ügy bírója dönthet (vagy már eldöntötték).' });
    ack && ack({ ok: true });
  });

  // A bíró "Észrevettem ✓" emlékeztetője (nem döntés).
  safeOn('judge_note', ({ who }) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.judgeNote(sess.playerId, who);
  });

  // A többiek 😂/👎 "szavazata" szórakoztatásból (nem ad pontot).
  safeOn('challenge_fun_vote', ({ who, done }) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.funChallengeVote(sess.playerId, who, !!done);
  });

  // A vád 😂/👎 értékelése az ítélet után / a kör végén (kártya-visszajelzés; pontot nem ad). up: true | false | null (visszavonás).
  safeOn('acc_fun_vote', (payload) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const up = payload && typeof payload === 'object' ? payload.up : undefined;
    if (game && (up === true || up === false || up === null)) game.accusationFunVote(sess.playerId, up);
  });

  // Esküdt-kérdés beküldése a beszédek alatt: { to: 'prosecutor' | 'defendant', text }. A szöveg a csevegő szűrőjén megy át; a némított játékos nem kérdezhet.
  safeOn('jury_ask', (payload, ack) => {
    const reply = (r) => { if (typeof ack === 'function') ack(r); };
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    const player = game && game.getPlayer(sess.playerId);
    if (!player) return reply({ error: 'Nincs szoba.' });
    if (!payload || typeof payload !== 'object') return reply({ error: 'Érvénytelen kérés.' });
    if (hostMuted(game, player)) return reply({ error: 'A házigazda elnémított ebben a szobában.' });
    const mutedMs = adminMutedMs(socket);
    if (mutedMs) return reply({ error: mutedText(mutedMs) });
    const text = typeof payload.text === 'string' ? cleanChatText(payload.text) : '';
    reply(game.askJuryQuestion(sess.playerId, payload.to, text));
  });

  // A KERESZTKÉRDÉS megszólítottja jelzi, hogy válaszolt.
  safeOn('jury_answer_done', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.juryAnswerDone(sess.playerId);
  });

  safeOn('proceed_after_verdict', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game && game.hostId() === sess.playerId) game.proceedAfterVerdict();
  });

  safeOn('next_round', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.nextAfterResults(sess.playerId);
  });

  safeOn('return_lobby', (...args) => {
    const sess = sockets.get(socket.id);
    const ok = sess && rooms.get(sess.code)?.returnToLobby(sess.playerId);
    findAck(args)?.(ok ? { ok: true } : { error: 'Csak a házigazda térhet vissza a ranglistáról.' });
  });

  safeOn('new_game', (...args) => {
    const ack=findAck(args);
    const sess=sockets.get(socket.id);
    const game=sess&&rooms.get(sess.code);
    const ok=game&&game.restartGame(sess.playerId);
    ack && ack(ok ? {ok:true} : {error:'Az új játékot csak a házigazda indíthatja a ranglistáról.'});
  });
  safeOn('stop_auto_game', (...args) => {
    const ack=findAck(args);
    const sess=sockets.get(socket.id);
    const game=sess&&rooms.get(sess.code);
    const ok=game&&game.stopAutomaticRestart(sess.playerId);
    ack && ack(ok ? {ok:true} : {error:'Csak a házigazda állíthatja meg az új játékot.'});
  });

  // ---- TILTAKOZOM! (új rendszer) ----
  safeOn('objection', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.tryObjection(sess.playerId);
  });

  // Védekezés vége: a megtámadott beszélő "Végeztem"-ot nyom.
  safeOn('objection_defense_done', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.objectionDefenseDone(sess.playerId);
  });

  // Bíró döntése a tiltakozásról (csak a bíró küldheti).
  safeOn('objection_judge_decision', ({ accepted }, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    const ok = game.objectionJudgeDecision(sess.playerId, !!accepted);
    if (!ok) return ack && ack({ error: 'Nem tegyél ilyet!' });
    ack && ack({ ok: true });
  });

  // ---- Reakciók ----
  safeOn('react', ({ emoji }) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (game) game.handleReaction(sess.playerId, emoji);
  });

  // ---- Rendet a teremben! (csak az aktuális KÖR BÍRÓJA) ----
  // SZERVERI ELLENŐRZÉS: a házigazda-iesség nem elég, csak a kör bírója
  // kalapácsolhat. Körbíró nélkül ez a művelet nem elérhető.
  safeOn('order_in_court', () => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return;
    const d = game.roundData;
    const roundJudge = (game.phase !== 'lobby' && d && d.currentJudgeId) ? d.currentJudgeId : null;
    const allowed = !!roundJudge && roundJudge === sess.playerId;
    if (!allowed) return;
    game.broadcastAll('order_in_court', { by: sess.playerId });
  });

  // ---- HÁZIGAZDAI KIRÚGÁS ----
  // SZERVERI ELLENŐRZÉS: csak a házigazda kérheti, magát nem rúghatja ki.
  safeOn('kick_player', ({ playerId: targetId }, ack) => {
    const sess = sockets.get(socket.id);
    const game = sess && rooms.get(sess.code);
    if (!game) return ack && ack({ error: 'Nincs szoba.' });
    if (game.hostId() !== sess.playerId) return ack && ack({ error: 'Csak a házigazda rúghat ki játékost.' });
    if (!targetId || targetId === sess.playerId) return ack && ack({ error: 'Érvénytelen kirúgás.' });
    const target = game.getPlayer(targetId);
    if (!target) return ack && ack({ error: 'Nincs ilyen játékos a szobában.' });
    const ok = game.kickPlayer(targetId);
    if (!ok) return ack && ack({ error: 'Nem sikerült a kirúgás.' });
    try { if (target.userId) courts.leaveFromRoom(game.code, target.userId); } catch (e) { reportError('court-leave', e); }
    // A kirúgott socket-munkamenetei megszűnnek (nem kaphat több szoba-eseményt,
    // és nem tud eseményeket küldeni – pl. szavazatot).
    for (const [sid, s] of sockets) {
      if (s.playerId === targetId && s.code === game.code) sockets.delete(sid);
    }
    // Rövid késleltetéssel bontjuk a kapcsolatát, hogy a kliens előbb megkapja
    // a you_are_kicked üzenetet és visszaérjen a menübe.
    setTimeout(() => {
      try { io.in(game.playerRoom(targetId)).disconnectSockets(true); } catch (e) { /* */ }
    }, 600);
    ack && ack({ ok: true });
  });

  // ---- Kilépés ----
  safeOn('leave_room', (...args) => {
    const ack = findAck(args);
    const sess = sockets.get(socket.id);
    if (!sess) return ack && ack({ ok: true });
    const game = rooms.get(sess.code);
    sockets.delete(socket.id);
    socket.leave(sess.code);
    socket.leave(pidRoom(sess.playerId, sess.code));
    if (game) { courtLeft(game, sess.playerId); game.handleLeave(sess.playerId); }
    dropIfAbandoned(sess.code);
    presenceChanged();
    ack && ack({ ok: true });
  });
  safeOn('disconnect', () => {
    stopWatching(); // néző: a nézőszám csökken
    rateWindows.delete(socket.id); // rate-limit ablak felszabadítása
    avatarSavedAt.delete(socket.id);
    chatTimes.delete(socket.id);
    boardTimes.delete(socket.id);
    refreshAds(); // a lecsatlakozó szoba hirdetése frissül / eltűnik
    socialApi.disconnect(socket.id); // offline lett (a barátai frissítik a listájukat)
    const sess = sockets.get(socket.id);
    if (!sess) return;
    const game = rooms.get(sess.code);

    sockets.delete(socket.id);
    if (game) {
      if (![...sockets.values()].some((x)=>x.code===sess.code&&x.playerId===sess.playerId)) game.handleDisconnect(sess.playerId);
      // Ha a szoba teljesen kiürült, 10 perc múlva törlődik – addig még
      // visszacsatlakozhat bárki (pl. szerver újraindítás utáni frissítés).
      if (game.activePlayers().length === 0) {
        setTimeout(() => {
          const g = rooms.get(sess.code);
          if (g && g.activePlayers().length === 0 && !courts.forRoom(sess.code)) {
            g.dispose();
            rooms.delete(sess.code);
            console.log('room removed');
          }
        }, 10 * 60 * 1000);
      }
    }
  });
});

// ---------- üzemeltetés: elhagyott szobák időzített takarítása ----------
// Biztonsági háló a disconnect-timeout mellett: ha egy szobában 10 perce nincs
// csatlakozott játékos (pl. mind lobbiban lépett ki, vagy nem jött disconnect
// esemény), törlődik – memória-szivárgás ellen.
const ROOM_EMPTY_LIFETIME_MS = 10 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [code, game] of rooms) {
    if (game.activePlayers().length === 0 && now - (game.lastActivityAt || 0) > ROOM_EMPTY_LIFETIME_MS && !courts.forRoom(code)) {
      game.dispose();
      rooms.delete(code);
      console.log('room removed (idle)');
    }
  }
}, 60 * 1000).unref();

// ---------- a szerver váratlan hibái ne állítsák le a folyamatot ----------
process.on('uncaughtException', (err) => {
  console.error('uncaughtException (a szerver fut tovább):', err?.name);
  errors.record('process', err, { type: 'uncaughtException' });
});
process.on('unhandledRejection', (err) => {
  console.error('unhandledRejection (a szerver fut tovább):', err?.name);
  errors.record('process', err, { type: 'unhandledRejection' });
});

// Minden más útvonal váratlan hibája: naplózzuk, a kliens általános üzenetet kap (a részletek nem szivárognak ki).
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) return res.status(400).json({ error: 'Érvénytelen kérés.' });
  console.error('HTTP hiba:', req.method, err?.name);
  errors.record('http', err, { path: req.route?.path || '-', method: req.method });
  res.status(500).json({ error: 'Belső hiba történt. Próbáld újra később.' });
});

Game.setStatRecorder((name, key, by) => bumpStat(name, key, by));

// A state-küldés előtt frissítjük a profilok nyilvántartási számait.
Game.setStateHook(attachStats);

// Leállításkor (Render újraindítás / új telepítés) a függő mentések azonnal kiíródnak,
// és feltöltődnek a külső adatbázisba.
let shuttingDown = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      if (statsPending) { fs.writeFileSync(STATS_FILE, JSON.stringify(STATS, null, 2)); storage.push('stats'); }
      if (avatarsPending) { fs.writeFileSync(AVATARS_FILE, JSON.stringify(PROFILE_AVATARS, null, 2)); storage.push('avatars'); }
      dms.flush(); // a függő privát üzenetek is kiíródnak (és feltöltődnek)
      errors.flush();
      moderation.flush();
      packs.flush(); // a Kártyaműhely függő módosításai is kiíródnak
      cardFeedback.flush();
      await storage.flush();
    } catch (e) {
      console.error('Leállítás közbeni mentés sikertelen:', e.message);
    }
    process.exit(0);
  });
}

server.listen(PORT, HOST, () => {
  console.log('KAMU BÍRÓSÁG fut: http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT + ' (PORT=' + PORT + ')');
  if (storage.enabled()) {
    storage.scheduleBackups((err) => errors.record('storage', err, { task: 'backup' })); // naponta egy pillanatkép a Neonban
    console.log('Adatbázis-mentés: naponta automatikusan (a legutóbbi 14 marad meg).');
  }
  if (adminApi.enabled) console.log('Admin felület: /admin (ADMIN_TOKEN beállítva).');
  startEmbeddedBot();
});

// Beágyazott Discord bot: ugyanebben a folyamatban fut, így nem kell hozzá külön gép (README: DISCORD_OSSZEKOTES.md).
// Bekapcsolás: DISCORD_BOT_TOKEN + BOT_SERVICE_TOKEN a környezetben (DISCORD_BOT_EMBEDDED=0 kikapcsolja). A bot hibája a játékot nem állítja le.
function startEmbeddedBot() {
  if (!process.env.DISCORD_BOT_TOKEN || !process.env.BOT_SERVICE_TOKEN || process.env.DISCORD_BOT_EMBEDDED === '0') return;
  try {
    require('./discord-bot/src/index').startBot({
      token: process.env.DISCORD_BOT_TOKEN,
      backendUrl: 'http://127.0.0.1:' + PORT, // a saját szerverünk: nincs külső kör
      serviceToken: process.env.BOT_SERVICE_TOKEN,
      gameUrl: process.env.KAMU_GAME_URL || process.env.AUTH_BASE_URL || '',
      guildId: process.env.DISCORD_GUILD_ID || '',
      embedded: true,
      log: { log: (...a) => console.log(...a), error: (...a) => console.error(...a) }
    });
    console.log('Discord bot: beágyazva indul (nem kell külön gép).');
  } catch (e) {
    errors.record('discord-bot', e);
    console.error('A Discord bot nem indult el:', e.message);
  }
  // Az ingyenes Render-szolgáltatás 15 perc külső forgalom nélkül elalszik, és a bot vele. A saját nyilvános címünk
  // időnkénti lekérése a Render proxyján át érkezik, így ébren tartja (KEEP_AWAKE=0 kikapcsolja).
  const pub = String(process.env.AUTH_BASE_URL || '').replace(/\/+$/, '');
  if (process.env.KEEP_AWAKE !== '0' && /^https:\/\//.test(pub)) {
    const t = setInterval(() => { fetch(pub + '/health', { signal: AbortSignal.timeout(15000) }).catch(() => {}); }, 8 * 60 * 1000);
    t.unref();
  }
}
