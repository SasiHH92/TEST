'use strict';

// ============================================================
// KAMU BÍRÓSÁG – kliens
// ============================================================

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const socket = io();
const LS = window.localStorage;
let INTENTIONAL_LEAVE = sessionStorage.getItem('kb_left') === '1';
if (INTENTIONAL_LEAVE) {
  LS.removeItem('kb_code');
  LS.removeItem('kb_playerId');
  LS.removeItem('kb_sessionToken');
}

let MY = {
  playerId: LS.getItem('kb_playerId') || null,
  sessionToken: LS.getItem('kb_sessionToken') || null,
  name: LS.getItem('kb_name') || '',
  avatar: LS.getItem('kb_avatar') || null,
  code: LS.getItem('kb_code') || null,
  appearances: ['bírói kalap', 'paróka', 'rabruha', 'napszemüveg']
};
// A belépőoldal engedi tovább a fiókot vagy a vendéget a karakterválasztóhoz.
let IDENTITY_READY = false;

let S = null; // utolsó state (nekem szóló)
let serverOffset = 0; // szerveróra korrekció
let timerInterval = null;
let drumrollInterval = null;
let muted = LS.getItem('kb_muted') === '1';
let volume = parseInt(LS.getItem('kb_volume') || '70', 10);

// ============================================================
// HANGEFFEKTEK (WebAudio – nincs külső fájl)
// ============================================================

let actx = null;
function ensureAudio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) { /* nincs hang */ }
  }
  if (actx && actx.state === 'suspended') actx.resume();
}

function vol() { return muted ? 0 : volume / 100; }

function tone(freq, dur, type = 'sine', when = 0, gain = 0.5, slideTo = null) {
  if (!actx || vol() === 0) return;
  const t0 = actx.currentTime + when;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(gain * vol(), t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(actx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, when = 0, gain = 0.4, filterFreq = 1000) {
  if (!actx || vol() === 0) return;
  const t0 = actx.currentTime + when;
  const len = Math.max(1, Math.floor(actx.sampleRate * dur));
  const buf = actx.createBuffer(1, len, actx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = actx.createBufferSource();
  src.buffer = buf;
  const f = actx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = filterFreq;
  const g = actx.createGain();
  g.gain.setValueAtTime(gain * vol(), t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(f).connect(g).connect(actx.destination);
  src.start(t0);
}

const SFX = {
  gavel() {
    noiseBurst(0.12, 0, 0.9, 400);
    tone(90, 0.15, 'sine', 0, 0.9, 50);
    noiseBurst(0.12, 0.28, 0.9, 400);
    tone(80, 0.18, 'sine', 0.28, 0.9, 45);
  },
  objection() {
    tone(220, 0.28, 'sawtooth', 0, 0.5, 110);
    tone(165, 0.5, 'sawtooth', 0.3, 0.55, 82);
  },
  accepted() {
    tone(660, 0.15, 'triangle', 0, 0.5);
    tone(880, 0.3, 'triangle', 0.15, 0.5);
  },
  rejected() {
    tone(180, 0.35, 'sawtooth', 0, 0.5, 90);
  },
  reaction(i) {
    tone(500 + i * 120, 0.12, 'sine', 0, 0.35, 700 + i * 120);
  },
  drumTick() {
    noiseBurst(0.03, 0, 0.25, 3000);
  },
  applause() {
    for (let i = 0; i < 24; i++) {
      noiseBurst(0.03, Math.random() * 1.6, 0.15 + Math.random() * 0.2, 1800 + Math.random() * 2000);
    }
  },
  whisper() {
    noiseBurst(0.7, 0, 0.12, 5000);
    noiseBurst(0.5, 0.75, 0.1, 4000);
  },
  ding() {
    tone(1200, 0.4, 'sine', 0, 0.4);
    tone(1800, 0.5, 'sine', 0.05, 0.25);
  },
  fanfare() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((n, i) => tone(n, 0.35, 'triangle', i * 0.16, 0.4));
  }
};

// Csevegő-hangok: halk jelzés új szobai / közös üzenetre (chat) és privát üzenetre (ping). Külön kapcsolható (🔔 a csevegő fejlécében),
// és a játék általános némítását / hangerejét is követi. A böngésző csak az első érintés után enged hangot.
SFX.chat = () => { tone(880, 0.09, 'sine', 0, 0.26); tone(1175, 0.12, 'sine', 0.08, 0.2); };
SFX.dm = () => { tone(660, 0.1, 'triangle', 0, 0.34); tone(990, 0.18, 'triangle', 0.1, 0.3); };
// Ítélet-hangok: a kalapácsütés után a BŰNÖS lehangoló, lefelé lépő akkordot, a FELMENTÉS felfelé futó, csillogó dúr futamot kap.
SFX.guilty = () => { tone(196, 0.55, 'sawtooth', 0, 0.28, 130); tone(185, 0.65, 'sawtooth', 0.12, 0.24, 110); tone(65, 0.8, 'sine', 0.05, 0.7, 40); };
SFX.acquit = () => {
  [523, 659, 784, 1047, 1319].forEach((n, i) => tone(n, 0.34, 'triangle', i * 0.09, 0.34));
  tone(2093, 0.5, 'sine', 0.45, 0.16); tone(2637, 0.5, 'sine', 0.58, 0.11);
};
SFX.vote = () => { tone(520, 0.07, 'square', 0, 0.16); tone(780, 0.11, 'square', 0.07, 0.14); };
// Tárgyalótermi "TV-show" hangok: mind WebAudio-szintetizált (nincs letöltött hangfájl). Ha nincs AudioContext, vagy némított / hangerő 0, a
// tone() / noiseBurst() csendben kilép – a játék hang nélkül is teljes.
SFX.intro = () => { [196, 262, 330].forEach((n, i) => tone(n, 0.42, 'triangle', i * 0.14, 0.26)); noiseBurst(0.5, 0, 0.07, 3200); };
SFX.openCourt = () => { [392, 523, 659, 784].forEach((n, i) => tone(n, 0.3, 'triangle', 0.12 + i * 0.1, 0.3)); };
SFX.paper = () => { noiseBurst(0.16, 0, 0.18, 2600); noiseBurst(0.1, 0.12, 0.12, 3400); };
SFX.stampHit = () => { noiseBurst(0.1, 0, 0.5, 600); tone(110, 0.14, 'sine', 0, 0.6, 60); };
SFX.points = () => { tone(880, 0.1, 'triangle', 0, 0.28); tone(1320, 0.16, 'triangle', 0.08, 0.26); };
SFX.tick = () => tone(1000, 0.05, 'square', 0, 0.14);
SFX.cardSlide = () => { noiseBurst(0.12, 0, 0.14, 2200); tone(520, 0.07, 'triangle', 0.05, 0.14); };
SFX.join = () => { tone(600, 0.08, 'sine', 0, 0.22); tone(900, 0.1, 'sine', 0.07, 0.2); };
SFX.ready = () => tone(1046, 0.1, 'triangle', 0, 0.26);
// Bemutató-réteg hangjai (stinger, szerep-felfedés, kártya-kéz, kihívás-eredmény, győzelem): szintetizáltak, a fájl-alapú hang (assets/audio/) felülírhatja őket.
SFX.uiClick = () => tone(760, 0.04, 'square', 0, 0.1);
SFX.cardHover = () => noiseBurst(0.05, 0, 0.05, 3800);
SFX.cardPlay = () => { noiseBurst(0.18, 0, 0.2, 2400); tone(210, 0.12, 'sine', 0.1, 0.3, 130); };
SFX.reactionPop = () => tone(620, 0.09, 'sine', 0, 0.22, 980);
SFX.stinger = () => { noiseBurst(0.35, 0, 0.1, 2600); tone(330, 0.16, 'triangle', 0, 0.3); tone(495, 0.26, 'triangle', 0.1, 0.3); };
SFX.reveal = () => { noiseBurst(0.7, 0, 0.12, 1800); tone(110, 0.55, 'sine', 0, 0.5, 70); [392, 523, 659].forEach((n, i) => tone(n, 0.38, 'triangle', 0.35 + i * 0.1, 0.28)); };
SFX.challengeOk = () => { [659, 784, 988, 1319].forEach((n, i) => tone(n, 0.26, 'triangle', i * 0.07, 0.3)); tone(2093, 0.4, 'sine', 0.3, 0.12); };
SFX.challengeNo = () => { tone(150, 0.3, 'sawtooth', 0, 0.4, 70); noiseBurst(0.12, 0, 0.5, 500); tone(140, 0.28, 'square', 0.12, 0.18, 90); };
SFX.victory = () => { SFX.fanfare(); [784, 988, 1175, 1568].forEach((n, i) => tone(n, 0.4, 'triangle', 0.7 + i * 0.12, 0.3)); setTimeout(() => SFX.applause(), 700); };
let chatSound = LS.getItem('kb_chat_sound') !== '0';
// Hang-hívások néven (a court.js és a többi modul ezen át szólaltat meg): ismeretlen név vagy hiba esetén csend.
// Kategóriák (public/media.js CATEGORIES, assets/audio/README.md): ui · card · paper · challenge · reaction · stinger · gavel · verdict · score · victory.
const SOUND_HOOKS = {
  gavel: 'gavel', intro: 'intro', 'intro-open': 'openCourt', evidence: 'paper', challenge: 'stampHit', points: 'points', countdown: 'tick',
  'verdict-guilty': 'guilty', 'verdict-acquitted': 'acquit', join: 'join', ready: 'ready', vote: 'vote', objection: 'objection', ding: 'ding',
  'card-open': 'paper', 'card-new': 'cardSlide', 'card-select': 'tick',
  paper: 'paper', score: 'points', 'ui-click': 'uiClick', 'card-hover': 'cardHover', 'card-play': 'cardPlay', reaction: 'reactionPop', stinger: 'stinger', reveal: 'reveal',
  'challenge-success': 'challengeOk', 'challenge-fail': 'challengeNo', victory: 'victory'
};
// Csevegő-hangjelzés: előbb a hangfájl (assets/audio/chat.* / dm.*), különben a szintetizált tartalék.
const fileFirst = (name) => { try { if (vol() === 0 || !window.kbMedia || !window.kbMedia.hasSound(name)) return false; ensureAudio(); return !!window.kbMedia.playSound(name, vol()); } catch (_) { return false; } };
window.kbSound = {
  ping() { if (chatSound && !fileFirst('dm')) { ensureAudio(); SFX.dm(); } },
  chat() { if (chatSound && !fileFirst('chat')) { ensureAudio(); SFX.chat(); } },
  // Egy hang lejátszása néven: előbb a feltöltött hangfájl (assets/audio/<név>.mp3|ogg|m4a|wav), különben a szintetizált tartalék. A mester-hangerő / némítás mindkettőre érvényes.
  play(name) {
    try {
      if (vol() === 0) return;
      if (window.kbMedia && window.kbMedia.hasSound(name)) { ensureAudio(); if (window.kbMedia.playSound(name, vol())) return; }
      const fn = SFX[SOUND_HOOKS[name]];
      if (typeof fn === 'function') { ensureAudio(); fn(); }
    } catch (_) { /* nincs hang */ }
  },
  hooks: () => Object.keys(SOUND_HOOKS),
  volume: () => vol(),
  enabled: () => chatSound,
  setEnabled(on) { chatSound = !!on; LS.setItem('kb_chat_sound', chatSound ? '1' : '0'); }
};
document.addEventListener('pointerdown', ensureAudio, { once: true, passive: true }); // az első érintés élesíti a hangot
// UI-kattintás: halk "tick" a gombokra (egyszer kötve; a reakció-gombok és a letiltott gombok kimaradnak). Fájl-alapú hangnál: assets/audio/ui-click.*
document.addEventListener('pointerdown', (e) => {
  const b = e.target && e.target.closest ? e.target.closest('button.btn, .lobby-mode-btn') : null;
  if (b && !b.disabled && !b.classList.contains('react-btn')) window.kbSound.play('ui-click');
}, { passive: true });

function startDrumroll() {
  stopDrumroll();
  drumrollInterval = setInterval(() => SFX.drumTick(), 90);
}
function stopDrumroll() {
  if (drumrollInterval) { clearInterval(drumrollInterval); drumrollInterval = null; }
}

// ============================================================
// SEGÉDEK
// ============================================================

function show(screen) {
  const changed = document.body.dataset.screen !== screen;
  $$('.screen').forEach((el) => el.classList.remove('active'));
  $('#screen-' + screen).classList.add('active');
  document.body.classList.toggle('in-game', screen === 'game');
  document.body.dataset.screen = screen;
  // Új képernyő mindig a tetején nyílik: telefonon különben a névválasztó / menü görgetése megmaradna, és a lobbi felső gombsora a sarok-kapcsolók alá csúszna.
  if (changed) { try { window.scrollTo(0, 0); } catch (_) { /* */ } }
  if (screen === 'menu') renderMenuWho();
  document.dispatchEvent(new CustomEvent('kb:screen', {detail:screen}));
}

// "Belépsz mint" sáv a menüben: a választott karakter avatárja, neve és címe.
function renderMenuWho() {
  const box = $('#menuWho');
  if (!box) return;
  if (!MY.name) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  const reg = REGISTRY.find((r) => r.nev === MY.name);
  const title = (CHOSEN && CHOSEN.titulus) || (reg && reg.titulus) || 'Ismeretlen tettes';
  const name = MY.name.replace(/\s*\[[^\]]+\]\s*/, '').trim();
  const mono = AVATARS.includes(MY.avatar)
    ? '<span class="mug-mono mug-avatar mw-av"><img src="' + avatarSrc(MY.avatar) + '" alt=""></span>'
    : '<span class="mug-mono mw-av" style="background:hsl(' + nameHue(name) + ',62%,44%)">' + escapeHtml((name[0] || '?').toUpperCase()) + '</span>';
  box.innerHTML = mono + '<span class="mw-text"><small>BELÉPSZ MINT</small><b>' + escapeHtml(name) + '</b><i>' + escapeHtml(title) + '</i></span>';
  box.classList.remove('hidden');
}

// ============================================================
// KILÉPÉS / VISSZA + megerősítés
// ============================================================

// Saját, stílusos megerősítő ablak (natív confirm helyett).
function confirmDialog(message, okLabel, noLabel) {
  return new Promise((resolve) => {
    let m = document.getElementById('confirmModal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'confirmModal';
      m.className = 'confirm-modal';
      m.innerHTML = '<div class="confirm-panel">' +
        '<div class="confirm-stamp">⚖️</div>' +
        '<div class="confirm-text"></div>' +
        '<div class="confirm-actions"><button class="btn big" id="cfOk">KILÉPÉS</button>' +
        '<button class="btn big ghost" id="cfNo">MÉGSE</button></div></div>';
      document.body.appendChild(m);
    }
    m.querySelector('.confirm-text').textContent = message;
    const okB = m.querySelector('#cfOk');
    const noB = m.querySelector('#cfNo');
    okB.textContent = okLabel || 'KILÉPÉS';
    noB.textContent = noLabel || 'MÉGSE';
    m.classList.add('visible');
    const done = (val) => {
      m.classList.remove('visible');
      okB.onclick = null;
      noB.onclick = null;
      resolve(val);
    };
    okB.onclick = () => done(true);
    noB.onclick = () => done(false);
  });
}

function leaveToMenu() {
  INTENTIONAL_LEAVE = true;
  sessionStorage.setItem('kb_left', '1');
  socket.emit('leave_room');
  MY.code = null;
  MY.playerId = null;
  MY.sessionToken = null;
  LS.removeItem('kb_sessionToken');
  LS.removeItem('kb_code');
  LS.removeItem('kb_playerId');
  clearTimeout(rejoinTimer);
  clearInterval(timerInterval);
  timerInterval = null;
  clearInterval(goneTimerInterval);
  goneTimerInterval = null;
  stopDrumroll();
  S = null;
  charAnim.prune(new Set());
  charAnim.stopLoop();
  cancelChargeIntro();
  lastSceneRoles=null;lastCharge=null;chargeCaseKey='';
  $('#objectionOverlay').classList.add('hidden');
  hideConnBar();
  renderLobby._lastNotice = null;
  stopTicker();
  show('menu');
}

// Böngésző VISSZA gomb: játék/lobby közben ne dobjon ki hirtelen –
// megerősítést kér; visszadobjuk a történetet, így a játék bent marad.
window.addEventListener('popstate', () => {
  const inRoom = !!MY.code;
  if (!inRoom) return;
  history.pushState({ kbGuard: true }, '', location.href);
});

function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');
}

function me() {
  return S && S.players.find((p) => p.id === MY.playerId);
}

// A szerepet a szerver állapotából olvassuk (a kliens nem dönt róla): bíró / vádlott / ügyész / védő / tanú, különben esküdt.
function roleOfPid(pid) {
  if (!S || !pid) return 'juror';
  if (S.phase !== 'lobby' && S.currentJudgeId === pid) return 'judge';
  if (S.defendantId === pid) return 'defendant';
  if (S.prosecutorId === pid) return 'prosecutor';
  if (S.defenderId === pid) return 'defender';
  if (S.witnessId === pid) return 'witness';
  return 'juror';
}
function myRole() { return roleOfPid(MY.playerId); }

function playerById(id) {
  return S ? (S.players.find((p) => p.id === id) || (S.departedPlayers || []).find((p) => p.id === id)) : null;
}

function nameOf(id) {
  const p = playerById(id);
  return p ? p.name : '?';
}

function avatarOf(id) {
  const p = playerById(id);
  return p ? p.avatar : '';
}

const AVATAR_EMOJI = {
  'bírói kalap': '🧑‍⚖️', 'paróka': '👱', 'rabruha': '🧑‍🦱', 'napszemüveg': '🕶️',
  'feltűnő csokornyakkendő': '🎀', 'birkajelmez': '🐑', 'pókaszapityó': '🎩', 'ünnepi kalap': '🎉'
};
// Képes avatárok: "av01" -> /assets/avatars/avatar_01.webp. Csak azok választhatók, amelyeknek mind az 5 szerep-modellje megvan (avatar-roles.js: SELECTABLE).
const AVATARS = window.kbAvatarRoles.selectable();
const AVATAR_ID_RE = /^av\d\d$/;
// egy korábban elmentett, mára kivett avatár: ne maradjon meg a tárolóban (a kártya a monogramot / véletlen választást kapja)
if (MY.avatar && AVATAR_ID_RE.test(MY.avatar) && !AVATARS.includes(MY.avatar)) { MY.avatar = null; try { LS.removeItem('kb_avatar'); } catch (_) { /* nincs tár */ } }

function avatarSrc(a) {
  return '/assets/avatars/avatar_' + a.slice(2) + '.webp';
}

// Kerek / négyzetes portré-tartalom (kép, vagy az emoji-tartalék) a kör-összegzőhöz és a győztes-pódiumhoz.
function portraitHtml(a) {
  return AVATAR_ID_RE.test(a || '') ? '<img src="' + avatarSrc(a) + '" alt="" loading="lazy" decoding="async">' : '<span class="pt-emoji">' + avatarEmoji(a) + '</span>';
}

function avatarEmoji(a) {
  if (AVATAR_ID_RE.test(a || '')) return '<img class="av-img" src="' + avatarSrc(a) + '" alt="" loading="lazy">';
  return AVATAR_EMOJI[a] || '🎭';
}

// ---- szerepek: színek, rajzok, rövid nevek ----
const ROLE_COLOR = {
  prosecutor: '#e5484d', // ügyész – piros
  defendant: '#f5a524',  // vádlott – borostyán
  defender: '#3b82f6',   // védőügyvéd – kék
  witness: '#22c55e',    // tanú – zöld
  juror: '#a78bfa',      // esküdtek – lila
  judge: '#f2c14e'
};
const ROLE_IMG = {
  prosecutor: '/assets/ugyesz.png',
  defendant: '/assets/vadlott.png',
  defender: '/assets/vedougyved.png',
  witness: '/assets/tanu.png',
  juror: '/assets/eskudt1.png',
  judge: '/assets/biro.png'
};
const CHAR_IMAGES = new Map();
function preloadCharacterImages() {
  const paths = [...Object.values(ROLE_IMG),
    '/assets/eskudt2.png','/assets/eskudt3.png',SCENE.src];
  for (const path of paths) {
    if (CHAR_IMAGES.has(path)) continue;
    const image = new Image();
    image.src = path;
    CHAR_IMAGES.set(path, image);
  }
}

// Az avatár azonosítója nem változik; a szerep szerinti kép (avatar_NN_<szerep>.webp) csak a megjelenítést érinti (avatar-roles.js).
// Három változat: 'sprite' (feltöltött szerep-kép), 'portrait' (az avatár portréja + szerep-jelmez tartalékként), 'generic' (avatár nélkül a fix szerepfigura).
function figureKind(pid, role) {
  const p = playerById(pid);
  if (!p || !AVATAR_ID_RE.test(p.avatar || '')) return 'generic';
  return window.kbAvatarRoles && window.kbAvatarRoles.spriteFor(p.avatar, role) ? 'sprite' : 'portrait';
}
function characterFigure(role, pid, jurorIndex=0) {
  const p = playerById(pid);
  // Aki választott avatárt, annak az avatárja áll a színpadon; a fix figura csak tartalék.
  const kind = figureKind(pid, role);
  const hasAv = kind !== 'generic';
  const base = kind === 'sprite' ? window.kbAvatarRoles.spriteFor(p.avatar, role)
    : hasAv ? avatarSrc(p.avatar) : (role === 'juror' ? '/assets/eskudt' + (jurorIndex % 3 + 1) + '.png' : ROLE_IMG[role]);
  const costume = kind === 'portrait' && window.kbAvatarRoles ? window.kbAvatarRoles.costumeHtml(role) : '';
  return '<div class="st-fig"><div class="st-art' + (kind === 'portrait' ? ' av-figure' : kind === 'sprite' ? ' role-sprite' : '') + '"><img class="st-base" src="' + base + '" alt="' + roleLabel(role) + '" decoding="async"' + (kind === 'sprite' ? ' data-sprite="' + p.avatar + ':' + role + '"' : '') + '>' + costume +
    '<div class="st-fallback"><span>' + (p ? avatarEmoji(p.avatar) : '⚖️') + '</span><small>' + escapeHtml(p?.name || roleLabel(role)) + '</small></div></div></div>';
}

// A szerep-kép (sprite) addig rejtve van, amíg be nem töltődött (nincs villanás, nincs törött kép); utána lép be a belépő-animációval (court.css).
// Ha a kép nem tölthető be, a szerep-kép kikerül a készletből (kbAvatarRoles.markMissing), és a következő rajzoláskor az eredeti avatár portréja + szerep-jelvény áll a helyén.
function figureLoaded(slot,base) {
  const loaded=!!base.naturalWidth;
  slot.classList.toggle('asset-missing',!loaded);
  const art=base.closest('.st-art');
  if(art&&loaded) art.classList.add('sprite-ready');
}
function figureFailed(slot,base) {
  figureLoaded(slot,base);
  const key=base.dataset.sprite;
  if(!key||!window.kbAvatarRoles) return;
  const [avatar,role]=key.split(':');
  if(window.kbAvatarRoles.markMissing(avatar,role)) { delete $('#stage').dataset.key; renderStage(); }
}
function bindCharacterFallback(slot) {
  const base=slot.querySelector('.st-base');
  if (!base || base.dataset.bound) return;
  base.dataset.bound='1';
  base.addEventListener('load',()=>figureLoaded(slot,base),{once:true});
  base.addEventListener('error',()=>figureFailed(slot,base),{once:true});
  if(base.complete) { if(base.naturalWidth) figureLoaded(slot,base); else if(base.getAttribute('src')) figureFailed(slot,base); }
}
// A (már megkötött) bírói kép cseréje: a régi kép rejtve, az új betöltés után lép be.
function setFigureSrc(slot,base,art,src,spriteKey) {
  if(base.getAttribute('src')===src) return;
  if(art) art.classList.remove('sprite-ready');
  base.dataset.sprite=spriteKey||'';
  base.onload=()=>figureLoaded(slot,base);
  base.onerror=()=>figureFailed(slot,base);
  base.setAttribute('src',src);
  if(base.complete&&base.naturalWidth) figureLoaded(slot,base);
}

// Karakteranimációs rendszer
// Egyetlen requestAnimationFrame-ciklus hajtja; egyszerre legfeljebb
// MAX_ANIMATED karakter mozog (a beszélő, a bíró, egy reagáló esküdt).
// A többiek csak lassan lélegeznek. Beszélőképek nélkül a belső figurát
// mozgatjuk; a szerep kiemelését külön CSS-réteg adja.
const MAX_ANIMATED = 3;
const JUDGE_KEY = '__judge__'; // a teremben ülő bíró (nem a színpadi slotok között van)

const charAnim = {
  active: new Map(), // pid -> animációs állapot
  reducedMotion: LS.getItem('kb_reducedMotion') === '1',
  ticking: false,

  // Példány (színpadi slot vagy a bíró) regisztrálása az animációhoz.
  register(key, slotEl, role) {
    if (!slotEl) return null;
    let anim = this.active.get(key);
    if (!anim) {
      anim = {
        key: key,
        slot: null,
        fig: null,          // a BELSŐ réteg mozog; a slot CSS-nagyítása megmarad
        role: role,
        speaking: false,
        judgeUntil: 0,      // bírói szöveg/buborék: meddig bólogat
        reactUntil: 0,      // reakció: 0,8 mp
        popUntil: 0,        // tiltakozási "pattanás": 1,2 mp
        popDuration: 450,
        shakeUntil: 0,      // kalapácsütés
        shakeStart: 0,
        nodPhase: Math.random() * Math.PI * 2,
        nodMs: 600 + Math.random() * 300,   // 600-900 ms-os hullám
        nodAmp: 2 + Math.random(),          // 2-3 px
        breathPhase: Math.random() * Math.PI * 2,
        breathMs: 3000 + Math.random() * 1000, // 3-4 mp, véletlenszerű fázissal
        breathAmp: 0.015,
        lastTransform: ''
      };
      this.active.set(key, anim);
    }
    anim.role = role || anim.role;
    // A slot újrarajzolódhat (fázisváltás) → a DOM-elemeket mindig frissítsük.
    if (anim.slot !== slotEl) {
      anim.slot = slotEl;
      anim.fig = slotEl.querySelector('.st-fig');
      anim.lastTransform = '';
    }
    return anim;
  },

  // Színpadi slot regisztrálása (renderStage hívja).
  init(slotEl, pid, role) {
    if (!slotEl || !pid) return null;
    return this.register(pid, slotEl, role);
  },

  // Szereplő beszél: felpattanás, bólogatás és beszéd-pulzálás.
  setSpeaking(key, isSpeaking) {
    const anim = this.active.get(key);
    if (!anim || anim.speaking === isSpeaking) return;
    anim.speaking = isSpeaking;
    if (isSpeaking) {
      anim.popUntil = performance.now() + 450;
      anim.popDuration = 450;
    }
  },

  // Reakció (esküdt emoji): 0,8 mp-es buborék a feje fölött.
  react(key, emoji, opt) {
    const anim = this.active.get(key === S?.currentJudgeId ? JUDGE_KEY : key);
    if (!anim) return;
    anim.reactUntil = performance.now() + 800;
    if (!(opt && opt.bubble === false)) this._popBubble(anim, emoji); // ha a reakció-pop (popReaction) már megjelent a feje fölött, nincs második buborék
  },

  // Bírói üzenet: bólogatás a buborék megjelenésekor.
  judgeSpeak(duration = 2500) {
    const anim = this.active.get(JUDGE_KEY);
    if (!anim) return;
    anim.judgeUntil = performance.now() + duration;
  },

  // Kalapácsütés: 4 gyors rázkódás, legfeljebb 4 px-rel.
  judgeShake() {
    const anim = this.active.get(JUDGE_KEY);
    if (!anim) return;
    const now = performance.now();
    anim.shakeUntil = now + 600;
    anim.shakeStart = now;
    anim.judgeUntil = Math.max(anim.judgeUntil, now + 900);
  },

  // Tiltakozás: a tiltakozó röviden felpattan.
  objectionPopup(key) {
    const anim = this.active.get(key);
    if (!anim) return;
    anim.popUntil = performance.now() + 1200;
    anim.popDuration = 1200;
  },

  // Animáció leállítása (kijelentkezés / színpadról lekerülés)
  stop(key) {
    const anim = this.active.get(key);
    if (anim && anim.fig) {
      this._setTransform(anim, '');
      const bub = anim.slot && anim.slot.querySelector('.char-bubble');
      if (bub) { bub.textContent = ''; bub.classList.remove('show'); }
    }
    this.active.delete(key);
  },

  // A színpad újrarajzolása után az eltűnt karakterek leállítása (memória/performancia)
  prune(liveKeys) {
    for (const key of Array.from(this.active.keys())) {
      if (!liveKeys.has(key)) this.stop(key);
    }
  },

  // A kapcsoló és az operációs rendszer beállítása minden mozgást kikapcsol.
  setReducedMotion(reduced) {
    this.reducedMotion = reduced;
    LS.setItem('kb_reducedMotion', reduced ? '1' : '0');
    for (const anim of this.active.values()) this._setTransform(anim, '');
    updateReduceMotionBtn();
  },

  // ---- belső segédek ----

  _popBubble(anim, emoji) {
    const slot = anim.slot;
    if (!slot || !emoji) return;
    let b = slot.querySelector('.char-bubble');
    if (!b) {
      b = document.createElement('div');
      b.className = 'char-bubble';
      slot.appendChild(b);
    }
    b.textContent = emoji;
    // újraindítás (a 0,8 mp-es ablakban marad, a class az eltávolításig él)
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  },
  _setTransform(anim, value) {
    if (anim.lastTransform === value) return;   // csak változáskor írunk DOM-ot
    anim.lastTransform = value;
    if (anim.fig) anim.fig.style.transform = value;
  },

  // ---- a ciklus ----

  start() {
    if (this.ticking) return;
    this.ticking = true;
    this._raf = requestAnimationFrame((t) => this._loop(t));
  },
  stopLoop() { this.ticking = false;cancelAnimationFrame(this._raf); },

  _loop(t) {
    if (!this.ticking) return;
    this._raf = requestAnimationFrame((tt) => this._loop(tt));

    // 1) Ki kell választani, ki mozog: a beszélő, a bíró és legfeljebb
    //    egy reagáló esküdt (teljesítmény-büdzsé).
    const movers = [];
    let reacting = null;
    for (const anim of this.active.values()) {
      if (anim.speaking || anim.judgeUntil > t || anim.popUntil > t) movers.push(anim);
      if (anim.reactUntil > t && !reacting) reacting = anim;
    }
    if (reacting && !movers.includes(reacting)) movers.push(reacting);
    movers.sort((a, b) => (a === reacting ? 1 : 0) - (b === reacting ? 1 : 0));
    const live = new Set(movers.slice(0, MAX_ANIMATED));

    for (const anim of this.active.values()) {
      const isLive = live.has(anim);
      const speaking = anim.speaking || anim.judgeUntil > t;

      const reduced = this.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;

      // --- reakció buborék lezárása ---
      if (anim.reactUntil && t > anim.reactUntil) {
        anim.reactUntil = 0;
        const bub = anim.slot && anim.slot.querySelector('.char-bubble');
        if (bub) bub.classList.remove('show');
      }

      // --- mozgás összeállítása (a BELSŐ figurára, hogy a slot
      //     translateX(-50%) és a beszélő 1,2x nagyítása megőrződjön) ---
      const shaking = anim.shakeUntil > t;
      const popping = anim.popUntil > t;
      if (reduced) {this._setTransform(anim,'');continue;}

      if (shaking) {
        // 3-4 gyors elmozdulás 4 px-rel, csillapodva
        const el = t - anim.shakeStart;
        const amp = 4 * (1 - el / 600);
        const x = Math.sin((el / 600) * Math.PI * 2 * 4) * amp;
        this._setTransform(anim, 'translateX(' + x.toFixed(2) + 'px)');
        continue;
      }
      if (!isLive) {
        this._breath(anim, t);
        continue;
      }
      if (popping) {
        // gyors nagyítás és vissza (1,2 mp)
        const p = Math.max(0,Math.min(1, (t - (anim.popUntil - anim.popDuration)) / anim.popDuration));
        const k = Math.sin(p * Math.PI);
        this._setTransform(anim, 'translateY(' + (-k*4).toFixed(2) + 'px)');
        continue;
      }
      if (speaking) {
        // lassú bólogatás: 2-3 px függőleges hullám
        const y = -Math.abs(Math.sin((anim.nodPhase + (t / anim.nodMs) * Math.PI * 2))) * anim.nodAmp;
        const tilt = Math.sin(anim.nodPhase + t / 650) * 1.5;
        const pulse = 1 + Math.sin(t / 450 * Math.PI * 2) * .012;
        this._setTransform(anim, 'translateY(' + y.toFixed(2) + 'px) rotate(' + tilt.toFixed(2) + 'deg) scale(' + pulse.toFixed(4) + ')');
        continue;
      }
      this._breath(anim, t);
    }
  },

  // Nem beszélő szereplők nagyon lassú, 1-2%-os lélegzése (véletlenszerű fázissal)
  _breath(anim, t) {
    const s = Math.sin((anim.breathPhase + (t / anim.breathMs) * Math.PI * 2));
    const k = 1 + s * anim.breathAmp;
    this._setTransform(anim, 'scale(' + k.toFixed(4) + ')');
  }
};

function updateReduceMotionBtn() {
  const b = document.getElementById('btnReduceMotion');
  if (!b) return;
  const on = charAnim.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.body.classList.toggle('reduced-motion',on);
  const charge=document.getElementById('accusationTicker');
  if(on && charge?.classList.contains('charge-intro') && lastCharge) {
    cancelChargeIntro();
    charge.classList.remove('charge-intro');
    charge.querySelector('.charge-text').innerHTML=chargeMarkup(lastCharge.text,lastCharge.name);
    scheduleSceneLayout();
  }
  b.textContent = on ? '🐢 Mozgás: CSÖKKENT' : '🏃 Mozgás: TELJES';
  b.classList.toggle('active', on);
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  const d = document.getElementById('btnMotionDock');
  if (d) {
    d.textContent = on ? '🐢' : '🏃';
    d.classList.toggle('active', on);
    d.setAttribute('aria-pressed', on ? 'true' : 'false');
    d.title = on ? 'Kevesebb mozgás: BE (kattints a teljes mozgáshoz)' : 'Kevesebb mozgás: KI (kattints a csökkentéshez)';
    d.setAttribute('aria-label', d.title);
  }
}
// TELJES szerepnevek: ponttábla, színpad, fázis-sáv, jegyzőkönyv – kiérthető címkék.
const ROLE_LABEL = {
  prosecutor: 'ÜGYÉSZ',
  defendant: 'VÁDLOTT',
  defender: 'VÉDŐ',
  witness: 'TANÚ',
  juror: 'ESKÜDT',
  judge: 'BÍRÓ'
};
const WHO_LABEL = { prosecutor: 'Az ügyész', defendant: 'A vádlott', defender: 'A védőügyvéd' };

function roleLabel(role) { return ROLE_LABEL[role] || 'ESKÜDT'; }
function roleColorOf(role) { return ROLE_COLOR[role] || '#f2c14e'; }
// Rövid szerepnevek a mobil felső sávjához (a színpad alján).
const SP_LABEL = { prosecutor: 'Ügyész', defendant: 'Vádlott', defender: 'Védő', witness: 'Tanú' };
// ============================================================
// JELENET-PROFILOK: a tárgyalóterem raszter-háttere, és a karakterek / bútorok helye ezen a képen.
// A játék a MAGYAR terem-képet használja (assets/terem-hatter.webp: magyar zászlók, vörös bírói szék, mérleg, akták): a kép teteje
// (a belesütött cím és tábla) levágva marad, ezért a cropTop. A 'legacy' profil a régi targyalotterem.jpg-t írja le (amerikai zászlóval),
// csak tartaléknak van itt: window.kbCourtConfig = { scene: 'legacy' } visszakapcsolja.
// Koordináták: a kép saját pixelei (a cropTop levonása után: "terem-koordináta"). pos.x / pos.y a terem szélességének / magasságának
// %-a (y = a figura talpa), h a színpad magasságának %-a, plate a névtábla y-ja; furniture: a háttérből kivágott, a karakterek alját
// takaró bútorlapok (z: a takarás rétege a karakterek --z·10 értékéhez képest).
// ============================================================
const SCENES = {
  hu: {
    src: '/assets/terem-hatter.webp', width: 1672, height: 941, cropTop: 300,
    topReservePx: 235, topReserveMax: .32, // a színpad tetején ekkora sávot (legfeljebb a magasság 32%-át) a HUD foglal: a kép ez alá kerül, a teteje sötétbe halványul
    pos: {
      judge:      { x:50, y:25, h:20, z:3, plate:21 },
      prosecutor: { x:23, y:38, h:26, z:6, plate:44 },
      defendant:  { x:50, y:70, h:25, z:7, plate:76 },
      defender:   { x:66, y:70, h:21, z:6, plate:75 },
      witness:    { x:80, y:40, h:23, z:8, plate:47 },
      juror:      { x:80, y:30, h:15, z:4, plate:34 }
    },
    jurorX: [82,86,90,94],
    furniture: [
      { x:465, y:105, w:745, h:195, z:34 },  // bírói pulpitus előlapja
      { x:0, y:190, w:570, h:110, z:64 },    // bal oldali asztal (ügyész)
      { x:1100, y:190, w:572, h:110, z:90 }  // jobb oldali asztal (tanú, védő)
    ],
    mobile: { judge:[.49,.40,14,.37], prosecutor:[.115,.50,15,.52], defendant:[.40,.53,19,.54],
      defender:[.66,.52,14,.53], witness:[.865,.46,13,.47], jurorBase:[.905,.34,8,.36] }
  },
  legacy: {
    src: '/assets/targyalotterem.jpg', width: 1672, height: 602, cropTop: 0, topReservePx: 0, topReserveMax: 0,
    pos: {
      judge:      { x:49, y:45.5, h:22, z:3, plate:39 },
      prosecutor: { x:14, y:73, h:30, z:6, plate:60 },
      defendant:  { x:50, y:73, h:38, z:7, plate:72 },
      defender:   { x:64, y:77, h:30, z:6, plate:70 },
      witness:    { x:70, y:73, h:27, z:8, plate:75 },
      juror:      { x:82, y:65, h:16, z:4, plate:66 }
    },
    jurorX: [82,86,90,94],
    furniture: [
      { x:542, y:222, w:494, h:130, z:34 },  // bírói pulpitus előlapja
      { x:0, y:354, w:445, h:174, z:64 },    // bal oldali asztal
      { x:555, y:423, w:610, h:179, z:74 },  // elülső asztal
      { x:1290, y:354, w:382, h:160, z:44 }  // esküdtpad előlapja
    ],
    mobile: { judge:[.49,.46,16,.425], prosecutor:[.115,.54,16,.545], defendant:[.395,.60,21,.575],
      defender:[.655,.545,15.5,.54], witness:[.865,.52,14,.50], jurorBase:[.905,.365,9,.375] }
  }
};
const SCENE = SCENES[(window.kbCourtConfig && SCENES[window.kbCourtConfig.scene] && window.kbCourtConfig.scene) || 'hu'];
const STAGE_POS = SCENE.pos;
const JUROR_X = SCENE.jurorX;
const ROOM_SIZE = {width:SCENE.width,height:SCENE.height-SCENE.cropTop}; // a látható (levágott) terem
const ROOM_FURNITURE = SCENE.furniture;
// A szerep-képek (3:4, derékig látszó mellszobrok) nagyobbak a régi, teljes alakos figuráknál: a hátsó sor (esküdtek) elhelyezéséhez a tanú / az esküdtek tényleges
// nagyítását ismerni kell (1 = régi figura / portré). A renderStage tölti fel, mielőtt a scenePosition-t hívná.
const SCENE_SCALES = { witness: 1, jurors: [] };
const layoutMode = (g) => (g.mobile ? 'mobile' : g.width < 1180 ? 'narrow' : 'desktop'); // a szerep-képek elrendezés-táblája (avatar-roles.js)
let lastSceneRoles = null;
let sceneLayoutRaf = 0;
function sceneGeometry() {
  const stage = $('#stage');
  const width = stage.clientWidth || innerWidth;
  const height = stage.clientHeight || innerHeight;
  const mobile = width <= 700;
  const rail = width > 900 ? 280 : 0;
  // topReserve > 0: a kép az aljához igazított, és a teteje fölött üres (sötét) sáv marad a HUD-nak; egyébként a kép kitölti a színpadot.
  const reserve = Math.min(SCENE.topReserveMax * height, SCENE.topReservePx);
  const scale = Math.max(width / ROOM_SIZE.width,(height - reserve) / ROOM_SIZE.height);
  const imageWidth = ROOM_SIZE.width * scale;
  const imageHeight = ROOM_SIZE.height * scale;
  return {width,height,mobile,usable:width-rail,scale,imageWidth,imageHeight,
    offsetX:(width-imageWidth)*.5,offsetY:reserve ? height-imageHeight : (height-imageHeight)*(mobile?.60:.55)};
}
function projectScenePoint(x,y,g) {
  return {x:g.offsetX+g.imageWidth*x/100,y:g.offsetY+g.imageHeight*y/100};
}
function scenePosition(role,index,g) {
  const p = STAGE_POS[role];
  const q = projectScenePoint(role==='juror'?JUROR_X[index]:p.x,p.y,g);
  const margin = Math.max(42,g.height*p.h/100*.4)+12;
  let x=Math.max(margin,Math.min(g.usable-margin,q.x));
  let y=q.y, h=p.h;
  let plate=projectScenePoint(p.x,p.plate,g).y;
  if(role==='defender' && !g.mobile) {
    // A védő és a tanú ne csússzon egymásra, ha a háttér vágása miatt kevés a hely: a védő balra tolódik.
    const w=STAGE_POS.witness, wq=projectScenePoint(w.x,w.y,g);
    const wm=Math.max(42,g.height*w.h/100*.4)+12, wx=Math.max(wm,Math.min(g.usable-wm,wq.x));
    const gap=(g.height*(p.h+w.h)*.56/100*2/3)/2+10;
    x=Math.max(margin,Math.min(x,wx-gap));
  }
  if(role==='juror' && !g.mobile) {
    // Hátsó sor: az esküdtek a tanú feje fölött állnak (balra sorakozva), így sosem esnek a védő/tanú mögé.
    // (Széles képernyőn a háttér vágása miatt a régi, a szélességhez viszonyított hely ütközött velük.)
    const w=scenePosition('witness',0,g);
    const ws=SCENE_SCALES.witness, js=SCENE_SCALES.jurors[index]||1;
    if(ws>1||js>1) {
      // Mellszobor-méretű képek: a tanú bal oldalán, a tanú magasságának felénél állnak (a bútor / a tanú mögött, kissé egymásba érve), nem a fején.
      const wh=g.height*w.h*ws/100, ww=wh*(ws>1?3/4:2/3);
      const jh=g.height*p.h*js/100, jw=jh*(js>1?3/4:2/3);
      x=Math.max(margin,Math.min(g.usable-margin,w.x/100*g.width-ww/2-jw*.42-index*jw*.72));
      y=g.height*(1-w.b/100)-wh*.5;
    } else {
      const jh=g.height*p.h/100, jw=jh*2/3;
      x=Math.max(margin,Math.min(g.usable-margin,w.x/100*g.width-index*(jw+10)));
      y=g.height*(1-(w.b+w.h)/100)-6;
    }
    plate=y+5;
  } else if(role==='juror') {
    plate=y+5;
  }
  if(g.mobile) {
    // Telefonon az avatár-keretek szélesek: a négy fő szereplő egymás mellett, kisebben,
    // az esküdtek hátul, a tanú feje fölött (így nem takarják a védőt és a tanút).
    const mm=SCENE.mobile, jb=mm.jurorBase;
    const m={judge:mm.judge,prosecutor:mm.prosecutor,defendant:mm.defendant,defender:mm.defender,
      witness:mm.witness,juror:[jb[0]-index*.125,jb[1]-index*.03,jb[2],jb[3]-index*.03]};
    const v=m[role]; x=g.usable*v[0];y=g.height*v[1];h=v[2];plate=g.height*v[3];
    const edge=h/100*g.height*.4+8;
    x=Math.max(edge,Math.min(g.usable-edge,x));
  }
  return {x:100*x/g.width,b:100*(g.height-y)/g.height,h,z:p.z,plate:100*plate/g.height};
}
// A háttérkép a teljes (levágatlan) képből a cropTop alatti részt mutatja; a bútorlapok ugyanabból a képből vannak kivágva, ugyanazzal az eltolással.
function sceneImageStyle(g,left,top) {
  return 'left:'+left+'px;top:'+(top-SCENE.cropTop*g.scale)+'px;width:'+g.imageWidth+'px;height:'+SCENE.height*g.scale+'px;max-width:none';
}
function renderFurniture(g) {
  const wrap=$('#stageBgWrap');
  if(wrap) {
    wrap.style.left=g.offsetX+'px';wrap.style.top=g.offsetY+'px';wrap.style.width=g.imageWidth+'px';wrap.style.height=g.imageHeight+'px';
    const bg=wrap.firstElementChild;
    if(bg) {bg.style.cssText=sceneImageStyle(g,0,0);if(bg.getAttribute('src')!==SCENE.src) bg.setAttribute('src',SCENE.src);}
  }
  const layer=$('#sceneFurniture');
  if(layer.children.length!==ROOM_FURNITURE.length) layer.innerHTML=ROOM_FURNITURE.map(()=>'<div class="room-occluder"><img src="'+SCENE.src+'" alt=""></div>').join('');
  [...layer.children].forEach((el,i)=>{
    const f=ROOM_FURNITURE[i];
    const x=g.offsetX+f.x*g.scale,y=g.offsetY+f.y*g.scale;
    el.style.left=x+'px';el.style.top=y+'px';el.style.width=f.w*g.scale+'px';el.style.height=f.h*g.scale+'px';el.style.zIndex=f.z;
    el.firstElementChild.style.cssText=sceneImageStyle(g,g.offsetX-x,g.offsetY-y);
  });
}
function scheduleSceneLayout() {
  cancelAnimationFrame(sceneLayoutRaf);
  sceneLayoutRaf=requestAnimationFrame(layoutStagePlates);
}
// A szerep-füzet (BÍRÓI FIGYELŐ) a vád-sáv alá csúszik, ha a kettő egymásra lógna: álló telefonon és tableten a kétsoros vád a füzet CSS-beli helyéig ér,
// és a fölötte lévő vád-sáv eltakarná a füzet gombját. Kinyitott vagy épp beúszó vádnál a legutóbbi hely marad.
function placeRoleBrief() {
  const bar=$('#judgeWatchBar'), t=$('#accusationTicker');
  if(!bar || bar.classList.contains('hidden') || !bar.offsetParent) return;
  if(t && (t.classList.contains('expanded') || t.classList.contains('charge-intro'))) return;
  bar.style.top='';
  if(!t || t.classList.contains('hidden') || !t.getClientRects().length) return;
  const b=bar.getBoundingClientRect(), r=t.getBoundingClientRect();
  if(b.left>=r.right || r.left>=b.right || b.top>=r.bottom) return;
  bar.style.top=Math.ceil(r.bottom-bar.offsetParent.getBoundingClientRect().top+6)+'px';
}
function layoutStagePlates() {
  const stage=$('#stage');
  if(!stage || !$('#screen-game').classList.contains('active')) return;
  placeRoleBrief();
  const g=sceneGeometry(), base=stage.getBoundingClientRect();
  const panel=$('#scenePanel');
  const cards=$('#myCardsBar');
  const barriers=[panel,$('#accusationTicker'),$('.info-bar'),$('#roleBanner'),$('#judgeWatchBar'),$('#judgeBubble'),$('#stageSlots .stage-jury-more'),cards]
    .filter(el=>el && !el.classList.contains('hidden') && el.getClientRects().length)
    .map(el=>el.getBoundingClientRect());
  const placed=[];
  $$('#stagePlates .stage-plate').forEach(el=>{
    const r=el.getBoundingClientRect();
    const clampX=x=>Math.max(r.width/2+8,Math.min(g.usable-r.width/2-8,x));
    const clampY=y=>Math.max(4,Math.min(g.height-r.height-8,y));
    const x=clampX(+el.dataset.x/100*g.width), y=clampY(+el.dataset.y/100*g.height+3);
    const obstacles=[...barriers,...placed];
    const xs=[x],ys=[y];
    obstacles.forEach(b=>{
      xs.push(clampX(b.left-base.left-r.width/2-8),clampX(b.right-base.left+r.width/2+8));
      ys.push(clampY(b.top-base.top-r.height-8),clampY(b.bottom-base.top+8));
    });
    let best=null;
    // A legközelebbi szabad helyet választjuk: a panel kinyitása nem tolhat
    // egy telefonos névtáblát a felső vezérlősáv alá.
    for(const cx of new Set(xs)) for(const cy of new Set(ys)) {
      const box={left:base.left+cx-r.width/2,right:base.left+cx+r.width/2,top:base.top+cy,bottom:base.top+cy+r.height};
      const overlap=obstacles.reduce((sum,b)=>sum+Math.max(0,Math.min(box.right,b.right+5)-Math.max(box.left,b.left-5))*Math.max(0,Math.min(box.bottom,b.bottom+5)-Math.max(box.top,b.top-5)),0);
      const cost=overlap*100000+(cx-x)**2*1.4+(cy-y)**2;
      if(!best || cost<best.cost) best={x:cx,y:cy,box,cost};
    }
    el.style.left=100*best.x/g.width+'%';el.style.top=100*best.y/g.height+'%';
    placed.push(best.box);
  });
  // A bíró buborékja csak díszítés (a HUD ugyanazt írja): ha egy kis telefonon a fázispanel takarná, elrejtjük, hogy ne lógjon ki alóla.
  const bubble=$('#judgeBubble');
  if(bubble) {
    const b=bubble.getBoundingClientRect(), p=panel.getBoundingClientRect();
    const area=Math.max(1,b.width*b.height);
    const covered=bubble.textContent && !panel.classList.contains('hidden') && p.height>0 &&
      Math.max(0,Math.min(b.right,p.right)-Math.max(b.left,p.left))*Math.max(0,Math.min(b.bottom,p.bottom)-Math.max(b.top,p.top))>area*.25;
    bubble.classList.toggle('bubble-covered',!!covered);
  }
}
// Melyik fázisban ki a beszélő (szerepkulcs).
const SPEAKER_OF = {
  prosecution: 'prosecutor',
  defense: 'defendant',
  defender: 'defender',
  witness: 'witness',
  final_prosecution: 'prosecutor',
  final_defense: 'defendant'
};
const SPEAKER_PID = { prosecutor: 'prosecutorId', defendant: 'defendantId', defender: 'defenderId', witness: 'witnessId' };

// Kis figyelmeztető doboz a képernyő tetején (pl. nincs ügyiratmappa kiválasztva).
function showToast(msg) {
  let t = document.getElementById('toastBox');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toastBox';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('visible');
  clearTimeout(showToast._tm);
  showToast._tm = setTimeout(() => t.classList.remove('visible'), 6000);
}

// ============================================================
// JÁTÉKLEÍRÁS – "i" gomb + első belépéskor magától nyílik
// (a szöveg a data/help.json-ből jön, kiszolgálva a szerverről)
// ============================================================

let HELP_CACHE = null;

async function loadHelp() {
  if (HELP_CACHE) return HELP_CACHE;
  try {
    const res = await fetch('/help.json');
    HELP_CACHE = await res.json();
  } catch (e) {
    HELP_CACHE = { title: 'Játékleírás', sections: [] };
  }
  return HELP_CACHE;
}

function renderHelp(data) {
  $('#helpTitle').textContent = data.title || 'Játékleírás';
  $('#helpBody').innerHTML = (data.sections || []).map((s) =>
    '<section class="help-sec"><h3>' + escapeHtml(s.heading) + '</h3>' +
    (s.body || []).map((b) => '<p>' + escapeHtml(b) + '</p>').join('') +
    (s.list ? '<ul>' + s.list.map((li) => '<li>' + escapeHtml(li) + '</li>').join('') + '</ul>' : '') +
    (s.after ? '<p>' + escapeHtml(s.after) + '</p>' : '') +
    '</section>'
  ).join('');
}

async function openHelp(firstTime) {
  const data = await loadHelp();
  renderHelp(data);
  $('#helpModal').classList.remove('hidden');
  $('#helpOk').textContent = firstTime ? 'Értem, kezdjük!' : 'BEZÁR';
}

function closeHelp() {
  $('#helpModal').classList.add('hidden');
}

// A "Hogyan kell játszani?" gomb (menü) az első látogatásnál kiemelt; ha a játékleírást egyszer megnyitották, már nem.
const markHelpSeen = () => { LS.setItem('kb_helpSeen', '1'); $$('.howto-btn').forEach((b) => b.classList.remove('first-visit')); };
if (!LS.getItem('kb_helpSeen')) $$('.howto-btn').forEach((b) => b.classList.add('first-visit'));
$$('[data-help]').forEach((b) => b.addEventListener('click', () => { openHelp(false); markHelpSeen(); }));
$('#helpClose').addEventListener('click', closeHelp);
$('#helpOk').addEventListener('click', () => { closeHelp(); markHelpSeen(); });
$('#helpModal').addEventListener('click', (e) => { if (e.target === $('#helpModal')) closeHelp(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#helpModal').classList.contains('hidden')) closeHelp(); });
// Az első látogatáskor, a belépés (vendég / fiók) után egyszer magától megnyílik a rövid útmutató (az auth.js enter() hívja).
// Egyszeri: megnyitáskor látottnak számít, így bezárás / újratöltés után nem tér vissza. Játék közben (újracsatlakozás) és más ablak fölött nem nyílik meg.
function maybeShowFirstHelp() {
  if (LS.getItem('kb_helpSeen')) return;
  setTimeout(() => {
    if (LS.getItem('kb_helpSeen') || !IDENTITY_READY) return;
    if (document.body.dataset.screen === 'game' || document.body.classList.contains('in-game') || document.querySelector('dialog[open]')) return;
    markHelpSeen();
    openHelp(true);
  }, 700);
}

// ============================================================
// KÉPERNYŐ 1: KI VAGY TE, GYANÚSÍTOTT? (nyilvántartási kártyák)
// ============================================================

let REGISTRY = []; // { nev, jelveny, titulus, priusz, stats }
let GUEST_PRIORS = [];
let TAKEN_NAMES = [];
let CHOSEN = null; // { nev, titulus, priusz, profile:true } | { nev, vendég }

const VENGEANCE = [
  { min: 0, text: 'Vérdíj: 1 pogácsa' },
  { min: 1, text: (n) => 'Vérdíj: ' + n + ' lángos' },
  { min: 5, text: (n) => 'Vérdíj: ' + n + ' lángos és egy sör' },
  { min: 10, text: (n) => 'Vérdíj: ' + n + ' lángos, egy láda sör és egy kacsa' },
  { min: 20, text: (n) => 'Vérdíj: ' + n + ' lángos, egy láda sör, egy kacsa ÉS EGY KERTITÖRPE' }
];

function bountyText(score) {
  let t = VENGEANCE[0].text;
  for (const v of VENGEANCE) if (score >= v.min) t = typeof v.text === 'function' ? v.text(score) : v.text;
  return t;
}

// --- megjelenítő segédek (noir/rendőrőrs UI) ---

const prevScores = {};        // pirula-villanáshoz
let lastRenderedPhase = null; // fázis-beúszás animációhoz
let lastVerdictFlash = '';    // ítélet-villanás egyszer fusson

function nameHue(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

function tiltFor(id) {
  let s = 0;
  for (const c of String(id)) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  return (s % 9) - 4; // -4..4 fok
}

const JUDGE_LINES = {
  accusation: 'Figyelem! Felolvassuk a vádat.',
  prep: 'A felek készülnek… csend a tárgyalóteremben!',
  prosecution: 'Az ügyész szólal meg.',
  defense: 'A vádlott védekezik.',
  defender: 'A védőügyvéd szólal meg.',
  witness: 'Meglepetés tanú a podon!',
  final_prosecution: 'Zárószó: az ügyészé.',
  final_defense: 'Zárószó: a vádlotté.',
  jury_question: 'Keresztkérdés! Az esküdtek kérdeznek.',
  verdict_vote: 'Esküdttanács, ti döntötök!',
  challenge_vote: 'Ellenőrzésem a kihívásokról…',
  challenge_review: 'Most ellenőrzöm a titkos kihívásokat…',
  verdict: 'Elhangzott az ítélet!',
  round_results: 'Megvannak a kör pontjai.',
  game_over: 'A tárgyalások véget értek!',
  objection: 'TILTAKOZÁS – a bíró dönt…'
};

function updateJudgeBubble(text) {
  const b = $('#judgeBubble');
  if (!b) return;
  if (!text) {
    b.textContent = '';
    b.classList.remove('flash');
    return;
  }
  if (b.textContent !== text) {
    b.textContent = text;
    b.classList.remove('flash');
    void b.offsetWidth;
    b.classList.add('flash');
    // A bíró szöveget mond, ezért röviden bólogat.
    charAnim.judgeSpeak(2500);
  }
}

// Igaz, ha a bíró szövegbuborékja épp látszik.
function judgeBubbleVisible() {
  const b = $('#judgeBubble');
  return !!(b && b.textContent);
}

// Piros fonál: csak a táblán belül, a plakátok mögött fut.
function drawPinThreads() {
  const wall = $('#pinWall');
  if (!wall) return;
  const old = wall.querySelector('svg.pin-threads');
  if (old) old.remove();
  const posters = Array.from(wall.querySelectorAll('[data-poster]'));
  if (posters.length < 2) return;
  const w = wall.clientWidth, h = wall.clientHeight;
  if (!w || !h) return;
  const wr = wall.getBoundingClientRect();
  const pts = posters.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(Math.max(r.left - wr.left + r.width / 2, 8), w - 8),
      y: Math.min(Math.max(r.top - wr.top + 14, 8), h - 8)
    };
  });
  let paths = '';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const mx = (a.x + b.x) / 2 + ((i % 2) ? 16 : -16);
    const my = Math.min(Math.max((a.y + b.y) / 2, 8), h - 8);
    paths += '<path d="M' + a.x + ' ' + a.y + ' Q' + mx + ' ' + my + ' ' + b.x + ' ' + b.y + '"/>';
  }
  pts.forEach((p) => { paths += '<circle cx="' + p.x + '" cy="' + p.y + '" r="3.5"/>'; });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'pin-threads');
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  svg.innerHTML = paths;
  wall.insertBefore(svg, wall.firstChild);
}

function initNameScreen() {
  PERSONAL_STATS = { name: '', stats: null };
  // avatar-választó a vendégűrlaphoz
  if (!AVATARS.includes(MY.avatar)) MY.avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];
  buildAvatarGrid($('#avatarGrid'), (a) => { MY.avatar = a; LS.setItem('kb_avatar', a); });

  requestRegistry(true);
  renderMugGrid();
}

// Avatár-rács: a kiválasztott a MY.avatar; onPick(a) a kattintáskor hívódik.
function buildAvatarGrid(grid, onPick) {
  grid.innerHTML = '';
  AVATARS.forEach((a) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'avatar-cell' + (MY.avatar === a ? ' selected' : '');
    cell.dataset.avatar = a;
    cell.setAttribute('aria-label', 'Avatár ' + a.slice(2));
    cell.innerHTML = '<img src="' + avatarSrc(a) + '" alt="" loading="lazy" decoding="async" width="72" height="72">';
    cell.addEventListener('click', () => {
      grid.querySelectorAll('.avatar-cell').forEach((c) => c.classList.remove('selected'));
      cell.classList.add('selected');
      onPick(a);
    });
    grid.appendChild(cell);
  });
}

// Kártyára kattintás után felugró avatárválasztó; a "Belépés" után megy tovább a név.
function openAvatarPicker(suspectName, onConfirm, onCancel) {
  const modal = $('#avatarModal');
  if (!AVATARS.includes(MY.avatar)) MY.avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];
  $('#avatarModalName').textContent = suspectName.replace(/\s*\[[^\]]+\]\s*/, '').trim();
  const preview = $('#avatarModalPreview'), stamp = $('#avatarModalStamp');
  const sync = () => { preview.src = avatarSrc(MY.avatar); };
  const chosen = () => { stamp.textContent = 'KARAKTER KIVÁLASZTVA'; stamp.classList.remove('stamp-in'); void stamp.offsetWidth; stamp.classList.add('stamp-in'); };
  const grid = $('#avatarModalGrid');
  buildAvatarGrid(grid, (a) => { MY.avatar = a; sync(); chosen(); });
  stamp.textContent = ''; stamp.classList.remove('stamp-in');
  sync();
  // VÉLETLEN: egy másik, véletlen karakter (a kiválasztott ugyanúgy változtatható marad)
  $('#avatarModalRandom').onclick = () => {
    const others = AVATARS.filter((x) => x !== MY.avatar);
    MY.avatar = others[Math.floor(Math.random() * others.length)];
    grid.querySelectorAll('.avatar-cell').forEach((c) => c.classList.toggle('selected', c.dataset.avatar === MY.avatar));
    const cell = grid.querySelector('.avatar-cell.selected'); if (cell) cell.scrollIntoView({ block: 'center' });
    sync(); chosen();
  };
  modal.classList.remove('hidden');
  const sel = $('#avatarModalGrid .selected');
  if (sel) sel.scrollIntoView({ block: 'center' });
  const close = () => {
    modal.classList.add('hidden');
    $('#avatarModalOk').onclick = null;
    $('#avatarModalRandom').onclick = null;
    $('#avatarModalCancel').onclick = null;
    modal.onclick = null;
  };
  $('#avatarModalOk').onclick = () => { LS.setItem('kb_avatar', MY.avatar); close(); onConfirm(); };
  $('#avatarModalCancel').onclick = () => { close(); onCancel && onCancel(); };
  modal.onclick = (e) => { if (e.target === modal) $('#avatarModalCancel').onclick(); };
}

let registryRequest = 0;
function requestRegistry(restoreSelection = false) {
  const request = ++registryRequest;
  const status = $('#registryStatus');
  status.textContent = 'A nyilvántartás betöltése…';
  $('#btnRegistryRetry').classList.add('hidden');
  socket.timeout(8000).emit('get_registry', (err, res) => {
    if (request !== registryRequest) return;
    if (err || !res || !Array.isArray(res.registry) || !res.registry.length) {
      status.textContent = 'Nem érkezett meg a nyilvántartás. Próbáld újra!';
      $('#btnRegistryRetry').classList.remove('hidden');
      return;
    }
    REGISTRY = res.registry;
    GUEST_PRIORS = res.vendegPriuszok || [];
    TAKEN_NAMES = res.takenNames || [];
    status.textContent = '';
    renderMugGrid();
    if (IDENTITY_READY && restoreSelection && MY.name && REGISTRY.some((r) => r.nev === MY.name) && !TAKEN_NAMES.includes(MY.name)) {
      CHOSEN = { nev: MY.name, profile: true };
      const saved = REGISTRY.find((r) => r.nev === MY.name);
      if (saved && AVATARS.includes(saved.avatar)) MY.avatar = saved.avatar;
      show('menu');
      autoConnectAfterName();
    }
  });
}
$('#btnRegistryRetry').addEventListener('click', () => requestRegistry());
$('#btnNameBack').addEventListener('click', () => show(MY.name ? 'menu' : 'auth'));
$('#btnLeaveGame').addEventListener('click', async () => {
  if (await confirmDialog('Biztosan kilépsz a szobából?')) leaveToMenu();
});

// ---- Névkártyák: közös építő a fix kártyákhoz, a saját kártyához és a profil-előnézethez ----
let PERSONAL_STATS = { name: '', stats: null };

// ---- Bolt-tárgyak megjelenítése (keret, háttér, névhatás: CSS osztály; pecsét, felirat: szöveg) ----
const COS_ID_RE = /^[a-z]+_[a-z]+$/;
function cosId(id) { return typeof id === 'string' && COS_ID_RE.test(id) ? id.replace(/^[a-z]+_/, '') : ''; }
function cosmeticClasses(c) {
  if (!c) return '';
  let out = '';
  if (cosId(c.frame)) out += ' cos-frame-' + cosId(c.frame);
  if (cosId(c.bg)) out += ' cos-bg-' + cosId(c.bg);
  if (cosId(c.nameFx)) out += ' cos-name-' + cosId(c.nameFx);
  return out;
}
function cosmeticStampHtml(c) {
  return c && c.stampText ? '<span class="cos-stamp">' + escapeHtml(c.stampText) + '</span>' : '';
}
// A minta, a profil és a lobbi ugyanazokat a rétegeket kapják. A két dísz
// egymástól független, így korábbi kerettel vagy háttérrel is használhatók.
function cardArtHtml(c) {
  const scene = ['bg_tram', 'bg_bridge', 'bg_files', 'bg_opera'].includes(c?.bg);
  const trim = ['frame_film', 'frame_deco', 'frame_wire', 'frame_crown'].includes(c?.frame);
  return (scene ? '<span class="card-scene" aria-hidden="true"></span>' : '') +
    (trim ? '<span class="card-trim" aria-hidden="true"></span>' : '');
}
// A saját, felvett tárgyaim (a bolt-ablak tölti be); nélküle null.
function ownCosm() {
  return (window.kbShop && window.kbShop.cosmetics && window.kbShop.cosmetics()) || null;
}
// A képernyőn kívüli, animált (keretes/hátteres) kártyák animációja szünetel: a névválasztón egyszerre
// 12 legenda-kártya mozog, ez telefonon sokat terhelne. A .off-screen osztály a stíluslapban állítja le őket.
const motionSeen = new WeakSet();
let motionObserver = null;
function observeMotion(root) {
  if (typeof IntersectionObserver === 'undefined') return;
  if (!motionObserver) {
    motionObserver = new IntersectionObserver((entries) => {
      for (const e of entries) e.target.classList.toggle('off-screen', !e.isIntersecting);
    }, { rootMargin: '80px' });
  }
  for (const el of (root || document).querySelectorAll('.mug-card[class*="cos-"], .poster[class*="cos-"]')) {
    if (motionSeen.has(el)) continue;
    motionSeen.add(el);
    motionObserver.observe(el);
  }
}

// Egy kártya belső HTML-je. o: { label, name, badge, title, stats, avatar, taken, pick, edit }
function mugCardHtml(o) {
  const name = o.name || '';
  const initial = (name.replace(/[^\p{L}\p{N}]/gu, '')[0] || '?').toUpperCase();
  const mono = AVATARS.includes(o.avatar)
    ? '<span class="mug-mono mug-avatar"><img src="' + avatarSrc(o.avatar) + '" alt=""></span>'
    : '<span class="mug-mono" style="background:hsl(' + nameHue(name) + ',62%,44%)">' + escapeHtml(initial) + '</span>';
  const st = o.stats;
  const cosm = o.cosm || null;
  return cardArtHtml(cosm) + cosmeticStampHtml(cosm) + '<span class="mug-label">' + escapeHtml((cosm && cosm.labelText) || o.label || 'NYILVÁNTARTÁS') + '</span>' +
    mono +
    '<span class="mug-name">' + escapeHtml(name) + '</span>' +
    (o.badge ? '<span class="mug-badge">' + escapeHtml(o.badge) + '</span>' : '') +
    '<span class="mug-title">' + escapeHtml(o.title || '') + '</span>' +
    (window.kbBadges ? window.kbBadges.html(st, 3, 'mug-badges') : '') +
    '<span class="mug-stats">' +
      '<span class="ms ms-bad" title="Elítélve"><i aria-hidden="true">🔨</i>Elítélve <b>' + (st ? st.bunos : 0) + '×</b></span>' +
      '<span class="ms ms-good" title="Felmentve"><i aria-hidden="true">🕊️</i>Felmentve <b>' + (st ? st.artatlan : 0) + '×</b></span>' +
    '</span>' +
    (o.pick && !o.taken ? '<span class="mug-pick">VÁLASZTOM <i aria-hidden="true">▸</i></span>' : '') +
    (o.edit && !o.taken ? '<button type="button" class="mug-edit" aria-label="Saját kártya szerkesztése">✎ SZERKESZTÉS</button>' : '') +
    (o.taken ? '<div class="mug-taken"><span>' + (o.locked ? 'A GAZDÁJÁÉ' : 'ŐRIZETBEN') + '</span></div>' : '');
}

// A legendás kártya gazdájának (bejelentkezve) a kártyáján a legenda díszei vannak; a bolt-tárgyak mellette megmaradnak.
function legendCosFor(name, base) {
  const acc = window.kbAccount;
  if (!acc || !acc.legend || acc.legend !== name) return base;
  const r = REGISTRY.find((x) => x.nev === name);
  if (!r || !r.keret) return base;
  // A szerverhez hasonlóan a szekrényben kiválasztott tárgy az elsődleges.
  return { frame: r.keret, ...(r.hatter ? { bg: r.hatter } : {}), labelText: 'LEGENDA', ...base };
}

// A bejelentkezett fiók saját kártyájának adatai (a profilból).
function personalCard() {
  const acc = window.kbAccount;
  if (!acc) return null;
  const pr = acc.profile || {};
  return {
    nev: acc.username,
    titulus: pr.titulus || 'Új gyanúsított',
    priusz: pr.priusz || '',
    jelveny: pr.jelveny || '',
    avatar: AVATARS.includes(pr.avatar) ? pr.avatar : ''
  };
}

// Közös kártya-váz: szerep, felirat, billentyűzet (Enter / szóköz).
function mugCardShell(name, taken, chosen, extraClass) {
  const card = document.createElement('div');
  card.className = 'mug-card' + (extraClass ? ' ' + extraClass : '') + (taken ? ' taken' : '') + (chosen ? ' chosen' : '');
  card.setAttribute('role', 'button');
  card.tabIndex = taken ? -1 : 0;
  if (taken) card.setAttribute('aria-disabled', 'true');
  card.setAttribute('aria-label', name + (taken ? ' – őrizetben' : ' kiválasztása'));
  if (!taken) {
    card.addEventListener('keydown', (e) => {
      if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); card.click(); }
    });
  }
  return card;
}

// Csak a nyilvános tablót szűrjük. A névfoglalás, a profil és a szekrény
// továbbra is a teljes nyilvántartást használja.
const HIDDEN_ON_TESTER_BOARD = new Set(['2CORE', 'H3roMarci']);
const TESTER_LAUREL = '<span class="tester-laurel" aria-hidden="true">' + '<i></i>'.repeat(6) + '</span>';

function testerCardHtml(r, name, badge, taken) {
  const picture = AVATARS.includes(r.avatar)
    ? '<img src="' + avatarSrc(r.avatar) + '" alt="" decoding="async">'
    : escapeHtml(name.charAt(0).toUpperCase());
  const awards = window.kbBadges ? window.kbBadges.html(r.stats, 3, 'mug-badges') : '';
  return '<span class="tester-crest">' +
      '<span class="tester-rank">LEGENDA</span>' +
      '<span class="tester-medal">' + TESTER_LAUREL +
        '<span class="tester-seal" aria-hidden="true">' + picture + '</span>' + TESTER_LAUREL + '</span>' +
      (badge ? '<span class="tester-tag">' + escapeHtml(badge) + '</span>' : '') +
    '</span>' +
    '<span class="tester-name">' + escapeHtml(name) + '</span>' +
    '<span class="tester-title">' + escapeHtml(r.titulus || '') + '</span>' +
    awards +
    '<span class="mug-stats">' +
      '<span>Elítélve <b>' + (Number(r.stats?.bunos) || 0) + '×</b></span>' +
      '<span>Felmentve <b>' + (Number(r.stats?.artatlan) || 0) + '×</b></span>' +
    '</span>' +
    (taken ? '<span class="mug-taken"><span>' + (r.claimed ? 'A gazdájáé' : 'Játékban') + '</span></span>'
      : '<span class="mug-pick">Választom</span>');
}

function renderMugGrid() {
  const grid = $('#mugGrid');
  grid.innerHTML = '';

  // SAJÁT PROFIL: csak bejelentkezett fióknál – a saját kártya + statisztika, a legendás tesztelők fölött.
  const me = personalCard();
  const section = $('#profileSection');
  if (!me) {
    if (section) section.classList.add('hidden');
  } else {
    if (PERSONAL_STATS.name !== me.nev) {
      PERSONAL_STATS = { name: me.nev, stats: null };
      socket.emit('get_stats', { name: me.nev }, (res) => {
        if (PERSONAL_STATS.name !== me.nev) return;
        PERSONAL_STATS.stats = res && res.stats ? res.stats : null;
        renderMugGrid();
      });
    }
    const taken = TAKEN_NAMES.includes(me.nev);
    const cos = legendCosFor(me.nev, ownCosm()); // a legenda gazdájának a kártyáján ott a legenda-keret, -háttér és a LEGENDA felirat
    const card = mugCardShell(me.nev, taken, CHOSEN && CHOSEN.nev === me.nev, 'mug-me' + cosmeticClasses(cos));
    card.innerHTML = mugCardHtml({
      label: 'A TE KÁRTYÁD', cosm: cos, name: me.nev, badge: me.jelveny, title: me.titulus,
      stats: PERSONAL_STATS.name === me.nev ? PERSONAL_STATS.stats : null,
      avatar: me.avatar, taken, pick: true, edit: true
    });
    const edit = card.querySelector('.mug-edit');
    if (edit) {
      edit.addEventListener('click', (e) => { e.stopPropagation(); if (window.kbEditProfile) window.kbEditProfile(); });
      edit.addEventListener('keydown', (e) => e.stopPropagation());
    }
    if (!taken) {
      card.addEventListener('click', () => {
        if (card.classList.contains('chosen')) return;
        card.classList.add('chosen');
        if (me.avatar) MY.avatar = me.avatar;
        openAvatarPicker(me.nev, () => {
          if (window.kbSaveAvatar) window.kbSaveAvatar(MY.avatar);
          choosePersonal(me);
        }, () => card.classList.remove('chosen'));
      });
    }
    const slot = $('#profileCardSlot');
    slot.innerHTML = '';
    slot.appendChild(card);
    // Mivel van összekapcsolva a fiók (az auth.js tölti ki, a fiók adataiból)
    const links = document.createElement('div');
    links.className = 'card-links hidden';
    links.innerHTML = '<span class="cl-title">ÖSSZEKAPCSOLVA</span><div id="cardLinks" class="account-connections"></div>';
    slot.appendChild(links);
    if (window.kbRenderLinks) window.kbRenderLinks(links.querySelector('#cardLinks'));
    renderProfileStats(me);
    section.classList.remove('hidden');
  }

  REGISTRY.forEach((r) => {
    // A legenda gazdájának a saját profil-szakaszban van a kártyája; másnak az igényelt kártya zárolt (csak a gazdája használhatja).
    if (HIDDEN_ON_TESTER_BOARD.has(r.nev) || window.kbAccount?.legend === r.nev) return;
    const locked = !!r.claimed;
    const taken = TAKEN_NAMES.includes(r.nev) || locked;
    // A [TAG] a jelvény: a névtábláról a jelvény-címkére kerül.
    const tagMatch = r.nev.match(/\[([^\]]+)\]/);
    const badge = r.jelveny || (tagMatch ? tagMatch[1] : '');
    const cleanName = r.nev.replace(/\s*\[[^\]]+\]\s*/, '').trim();
    // A legendás tesztelők egyedi kerettel és LEGENDA felirattal jelennek meg (nem a sima NYILVÁNTARTÁS).
    const card = mugCardShell(cleanName, taken, CHOSEN && CHOSEN.nev === r.nev, cosmeticClasses({ frame: r.keret }).trim());
    card.innerHTML = testerCardHtml(r, cleanName, badge, taken);
    if (taken) {
      card.setAttribute('role', 'group');
      card.removeAttribute('aria-disabled');
      card.setAttribute('aria-label', cleanName);
    }
    if (!taken) {
      card.addEventListener('click', () => {
        if (card.classList.contains('chosen')) return;
        card.classList.add('chosen'); // arany keret, amíg az avatárválasztó nyitva van
        if (AVATARS.includes(r.avatar)) MY.avatar = r.avatar; // a kártya korábbi avatárja előre kijelölve
        openAvatarPicker(r.nev, () => {
          r.avatar = MY.avatar;
          socket.emit('set_avatar', { name: r.nev, avatar: MY.avatar });
          chooseSuspect(r.nev, true);
        }, () => card.classList.remove('chosen'));
      });
    }
    grid.appendChild(card);
  });
  observeMotion(grid);
}

// SAJÁT PROFIL – "bűnügyi akta": pecsét, nagy számok, szerep-képek (a saját avatár szerep-képei, ennek hiányában a szerepek alapfigurái),
// ítélet-mérleg, jelvények, műveletek. A belépő animáció képernyőnként egyszer fut; a gyakori újrarajzolás (statisztika, pénztárca, barátkérés)
// nem indítja újra, hanem ugyanazon az órán folytatja (--pd-el: az eltelt idő, a számlálók is ebből számolnak).
const PROFILE_FX = { name: '', start: 0, raf: 0 };
const PD_FX_MS = 1700;
document.addEventListener('kb:screen', (e) => { if (e.detail !== 'name') PROFILE_FX.name = ''; });
const PD_ROLES = [
  { key: 'vadlott', role: 'defendant', img: 'vadlott.png', name: 'Vádlott', sub: (v) => v('artatlan') + ' felmentve · ' + v('bunos') + ' elítélve' },
  { key: 'ugyesz', role: 'prosecutor', img: 'ugyesz.png', name: 'Ügyész', sub: (v) => v('ugyeszSiker') + ' elítélést ért el' },
  { key: 'vedo', role: 'defender', img: 'vedougyved.png', name: 'Védő', sub: (v) => v('vedoSiker') + ' felmentést ért el' },
  { key: 'biro', role: 'judge', img: 'biro.png', name: 'Bíró', sub: () => 'a kalapács ura' },
  { key: 'tanu', role: 'witness', img: 'tanu.png', name: 'Tanú', sub: () => 'eskü alatt vallott' }
];
// a szerep képe: a saját avatár szerep-képe, ha van (asset-first), különben a szerep alapfigurája
function pdRoleImg(avatar, r) {
  const sp = window.kbAvatarRoles && AVATARS.includes(avatar) ? window.kbAvatarRoles.spriteFor(avatar, r.role) : null;
  return sp ? '<img class="sp" src="' + sp + '" alt="" loading="lazy" decoding="async">' : '<img src="/assets/' + r.img + '" alt="" loading="lazy" decoding="async">';
}
// a számláló: a végérték a szövegben (animáció nélkül is helyes), data-count = cél, data-d = késleltetés (ms)
const pdNum = (n, d) => '<b data-count="' + n + '" data-d="' + (d || 0) + '">' + n + '</b>';

function renderProfileStats(me) {
  const box = $('#profileStats');
  if (!box) return;
  const s = PERSONAL_STATS.name === me.nev ? PERSONAL_STATS.stats : null;
  const v = (k) => (s && typeof s[k] === 'number' ? s[k] : 0);
  const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
  const played = v('jatek') > 0 || v('korok') > 0;
  const shopState = window.kbShop ? window.kbShop.state() : null;
  const ready = window.kbShop ? window.kbShop.readyCount() : 0;
  const friendReq = window.kbFriends ? window.kbFriends.requestCount() : 0;
  if (window.kbShop) window.kbShop.refresh(); // (a névválasztó megnyitásakor frissíti a pénztárcát és a küldetéseket)
  let h = 0; for (const ch of me.nev) h = (h * 31 + ch.codePointAt(0)) % 9000;
  const stamp = !played ? { cls: 'new', t: 'ÚJ GYANÚSÍTOTT' }
    : v('bunos') ? { cls: 'bad', t: 'BÜNTETETT ELŐÉLETŰ', sub: v('bunos') + '× elítélve' } : { cls: 'good', t: 'BÜNTETLEN ELŐÉLETŰ', sub: 'egyelőre…' };
  const winP = pct(v('gyozelem'), v('jatek'));
  const wallet = shopState ? shopState.wallet : null;
  const verdicts = v('bunos') + v('artatlan');
  box.innerHTML =
    '<div class="pd-head" style="--i:0"><div class="pd-title"><h3>BŰNÜGYI AKTA</h3><span class="pd-case">Ügyszám: KB-' + (1000 + h) + '/' + new Date().getFullYear() + '</span></div>' +
      '<span class="pd-stamp ' + stamp.cls + '">' + stamp.t + (stamp.sub ? '<small>' + stamp.sub + '</small>' : '') + '</span>' +
      '<span class="ps-sub">' + (played ? 'A nyilvántartás szerint ennyit tettél eddig.' : 'Még nem játszottál végig egy játékot – az első után itt megjelennek a számaid.') + '</span></div>' +
    '<div class="pd-hero">' +
      '<div class="pd-big" style="--i:1"><i aria-hidden="true">🎮</i>' + pdNum(v('jatek'), 0) + '<span>Lejátszott játék</span><small>' + v('korok') + ' kör a teremben</small></div>' +
      '<div class="pd-big win" style="--i:2"><span class="pd-ring" style="--pdp:' + winP + '" aria-hidden="true"><i>🏆</i></span>' + pdNum(v('gyozelem'), 80) +
        '<span>Győzelem</span><small>' + (v('jatek') ? winP + '% győzelmi arány' : 'még nincs győzelem') + '</small></div>' +
      '<div class="pd-big gold" style="--i:3"><i aria-hidden="true">🍪</i>' + (wallet == null ? '<b>–</b>' : pdNum(wallet, 160)) + '<span>Pogácsa</span><small>' + (shopState ? 'összesen ' + shopState.earned + ' szerzett' : 'a pénztárcád') + '</small></div>' +
    '</div>' +
    '<div class="pd-chips" style="--i:4">' +
      '<span class="pd-chip"><i aria-hidden="true">⭐</i>' + pdNum(v('pont'), 200) + ' pont</span>' +
      '<span class="pd-chip"><i aria-hidden="true">🗡️</i>' + pdNum(v('ugyeszSiker') + v('vedoSiker'), 240) + ' megnyert ügy</span>' +
      '<span class="pd-chip"><i aria-hidden="true">🏅</i>' + pdNum(v('dijak'), 280) + ' díj</span>' +
      '<span class="pd-chip"><i aria-hidden="true">🎭</i>' + pdNum(v('kihivas'), 320) + ' teljesített kihívás</span>' +
    '</div>' +
    '<div class="pd-sec" style="--i:5"><h4>SZEREPEIM <small>hányszor álltál a teremben</small></h4><div class="pd-roles">' +
      PD_ROLES.map((r, i) => '<div class="pd-role r-' + r.role + (v(r.key) ? '' : ' zero') + '" style="--j:' + i + '">' +
        pdRoleImg(me.avatar, r) +
        '<span class="pd-role-n">' + pdNum(v(r.key), 360 + i * 70) + '×</span>' +
        '<span class="pd-role-cap"><span class="pd-role-name">' + r.name + '</span><small>' + (v(r.key) ? r.sub(v) : 'még nem volt') + '</small></span></div>').join('') +
    '</div>' +
    (verdicts ? '<div class="pd-verdict" aria-label="Ítéletek vádlottként: ' + v('bunos') + ' bűnös, ' + v('artatlan') + ' felmentve">' +
        '<span class="pdv-tag bad">BŰNÖS <b>' + v('bunos') + '</b></span>' +
        '<span class="pdv-bar"><span class="bad" style="flex-grow:' + v('bunos') + '"></span><span class="good" style="flex-grow:' + v('artatlan') + '"></span></span>' +
        '<span class="pdv-tag good"><b>' + v('artatlan') + '</b> FELMENTVE</span></div>'
      : '<div class="pd-verdict empty">⚖️ A vádlottak padján még nem ültél – az ítéleteid itt jelennek meg.</div>') +
    '</div>' +
    '<div class="pd-sec" style="--i:6">' + (window.kbBadges ? window.kbBadges.profileHtml(s) : '') + '</div>' +
    '<div class="pd-actions" style="--i:7">' +
      '<button type="button" id="btnShopOpen" class="pd-act"><i aria-hidden="true">🛒</i><b>BOLT</b><small>' + (wallet == null ? 'keretek, kártyahátak' : '🍪 ' + wallet + ' pogácsád van') + '</small></button>' +
      '<button type="button" id="btnQuestsOpen" class="pd-act"><i aria-hidden="true">📜</i><b>NAPI KÜLDETÉSEK' + (ready ? ' <i class="shop-badge">' + ready + '</i>' : '') + '</b><small>' + (ready ? ready + ' jutalom átvehető!' : 'a mai feladataid') + '</small></button>' +
      '<button type="button" id="btnFriendsOpen" class="pd-act"><i aria-hidden="true">👥</i><b>BARÁTOK' + (friendReq ? ' <i class="shop-badge">' + friendReq + '</i>' : '') + '</b><small>' + (friendReq ? friendReq + ' új jelölés' : 'meghívás, üzenetek') + '</small></button>' +
      '<button type="button" id="btnRankOpen" class="pd-act"><i aria-hidden="true">🏆</i><b>RANGLISTA</b><small>a hét legjobbjai</small></button>' +
    '</div>' +
    '<div class="pd-links" style="--i:8">' +
      '<button type="button" id="btnProfileEdit" class="btn small ghost">✎ Profil módosítása</button>' +
      '<a id="btnSupportOpen" class="btn small ghost" href="/tamogatas">❤️ Támogatás</a>' +
      '<a id="discordInviteProfile" class="btn small ghost" href="https://discord.gg/yyG7hH4aEB" target="_blank" rel="noopener noreferrer">💬 Discord</a>' +
      '<button type="button" id="btnLogout" class="btn small ghost ps-logout">⎋ Kijelentkezés</button>' +
    '</div>';
  pdFx(box, me.nev);
  const rankBtn = $('#btnRankOpen');
  if (rankBtn) rankBtn.addEventListener('click', () => window.kbRanking && window.kbRanking.open('heti'));
  const friendsBtn = $('#btnFriendsOpen');
  if (friendsBtn) friendsBtn.addEventListener('click', () => window.kbFriends && window.kbFriends.open());
  const logoutBtn = $('#btnLogout');
  if (logoutBtn) logoutBtn.addEventListener('click', () => { if (window.kbLogout) window.kbLogout(); });
  const edit = $('#btnProfileEdit');
  if (edit) edit.addEventListener('click', () => { if (window.kbEditProfile) window.kbEditProfile(); });
  const shopBtn = $('#btnShopOpen'), questBtn = $('#btnQuestsOpen');
  if (shopBtn) shopBtn.addEventListener('click', () => window.kbShop && window.kbShop.open('shop'));
  if (questBtn) questBtn.addEventListener('click', () => window.kbShop && window.kbShop.open('quests'));
}

// a belépő animáció: képernyőnként egyszer (csak ha a névválasztó látszik); újrarajzoláskor ugyanott folytatódik
function pdFx(box, name) {
  let reduce = false;
  try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { /* */ }
  if (!reduce && document.body.dataset.screen === 'name' && PROFILE_FX.name !== name) { PROFILE_FX.name = name; PROFILE_FX.start = performance.now(); }
  const el = performance.now() - PROFILE_FX.start;
  cancelAnimationFrame(PROFILE_FX.raf);
  if (reduce || PROFILE_FX.name !== name || el >= PD_FX_MS) { box.classList.remove('pd-anim'); return; }
  box.style.setProperty('--pd-el', Math.round(el) + 'ms');
  box.classList.add('pd-anim');
  const tick = () => {
    const t = performance.now() - PROFILE_FX.start, done = t >= PD_FX_MS;
    for (const n of box.querySelectorAll('[data-count]')) {
      const k = done ? 1 : Math.max(0, Math.min(1, (t - 250 - (+n.dataset.d || 0)) / 900));
      n.textContent = String(Math.round(+n.dataset.count * (1 - Math.pow(1 - k, 3))));
    }
    if (done) box.classList.remove('pd-anim');
    else PROFILE_FX.raf = requestAnimationFrame(tick);
  };
  tick();
}

// A saját (fiókhoz tartozó) kártyával lépünk be: a szobában a profil szövegei látszanak.
function choosePersonal(me) {
  CHOSEN = {
    nev: me.nev, profile: false, personal: true,
    titulus: me.titulus,
    priusz: me.priusz || (GUEST_PRIORS.length ? GUEST_PRIORS[Math.floor(Math.random() * GUEST_PRIORS.length)] : 'Előélete tiszta. Túl tiszta.'),
    jelveny: me.jelveny
  };
  MY.name = me.nev;
  LS.setItem('kb_name', me.nev);
  show('menu');
  autoConnectAfterName();
}

function chooseSuspect(name, isProfile) {
  CHOSEN = { nev: name, profile: !!isProfile };
  MY.name = name;
  LS.setItem('kb_name', name);
  show('menu');
  autoConnectAfterName();
}

let PENDING_ROOM = ''; // barát szobakódja, amihez a karakterválasztás után csatlakozunk
function autoConnectAfterName() {
  if (!IDENTITY_READY) return;
  if (PENDING_ROOM) { // egy barát szobájába szólt a hívás, amikor még nem volt karakterünk
    const code = PENDING_ROOM;
    PENDING_ROOM = '';
    $('#codeInput').value = code;
    joinRoom(code);
    return;
  }
  if (INTENTIONAL_LEAVE || KICKED_FROM_ROOM) return;
  const roomParam = new URLSearchParams(location.search).get('room');
  if (roomParam) {
    $('#codeInput').value = roomParam.toUpperCase();
    joinRoom(roomParam.toUpperCase());
  } else if (MY.code) {
    joinRoom(MY.code, true); // F5 / visszatérés: csak a saját ülés
  }
}

$('#btnNewSuspect').addEventListener('click', () => {
  $('#guestForm').classList.toggle('hidden');
  $('#guestName').focus();
});

$('#guestName').addEventListener('input', () => {
  // Vendég-priusz előnézet: random, ha épp gépel.
  if (GUEST_PRIORS.length) {
    const p = GUEST_PRIORS[Math.floor(Math.random() * GUEST_PRIORS.length)];
    $('#guestPrior').textContent = 'Priusz: ' + p;
  }
});

$('#btnGuestGo').addEventListener('click', () => {
  ensureAudio();
  const name = $('#guestName').value.trim();
  if (!name) { $('#guestName').focus(); return; }
  if (TAKEN_NAMES.some((n) => n.toLowerCase() === name.toLowerCase())) {
    $('#guestPrior').textContent = '❌ Ez a név már ŐRIZETBEN van egy szobában!';
    return;
  }
  const prior = GUEST_PRIORS.length ? GUEST_PRIORS[Math.floor(Math.random() * GUEST_PRIORS.length)] : 'Előélete tiszta. Túl tiszta.';
  // Foglalt név (regisztrált vagy nyilvántartott játékosé) nem használható: a szerver dönt (és a belépéskor is ellenőrzi).
  // Az azonosítás (identify) után kérdezünk: bejelentkezés után a saját fióknév különben "regisztrált játékosé" hibát kapna, amíg a socket még vendég.
  afterIdentified(() => socket.emit('check_name', { name, guest: true }, (res) => {
    if (res && res.error) { $('#guestPrior').textContent = '❌ ' + res.error; return; }
    CHOSEN = { nev: name, profile: false, titulus: 'Ismeretlen tettes', priusz: prior };
    MY.name = name;
    LS.setItem('kb_name', name);
    show('menu');
    autoConnectAfterName();
  }));
});

$('#btnChangeSuspect').addEventListener('click', () => {
  MY.code = null;
  LS.removeItem('kb_code');
  CHOSEN = null;
  show('name');
  requestRegistry();
});

// ============================================================
// KÉPERNYŐ 2: menü
// ============================================================

function myProfilePayload() {
  if (!CHOSEN) return null;
  if (CHOSEN.profile) {
    const r = REGISTRY.find((x) => x.nev === CHOSEN.nev);
    return r ? { titulus: r.titulus, priusz: r.priusz, jelveny: r.jelveny } : null;
  }
  return { titulus: CHOSEN.titulus, priusz: CHOSEN.priusz, jelveny: CHOSEN.jelveny || '' };
}

$('#btnCreate').addEventListener('click', () => {
  ensureAudio();
  INTENTIONAL_LEAVE = false;
  sessionStorage.removeItem('kb_left');
  // (a kapcsolat az io() hívásakor magától épül; kapcsolódás KÖZBEN újra connect()-et hívni másodszor is CONNECT csomagot küld, amitől a szerver lezárja az átvitelt)
  if (!socket.connected && !socket.active) socket.connect();
  if (!MY.playerId) MY.playerId = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  LS.setItem('kb_playerId', MY.playerId);
  afterIdentified(() => socket.emit('create_room', { name: MY.name, avatar: MY.avatar, playerId: MY.playerId, sessionToken: MY.sessionToken, profile: myProfilePayload() }, (res) => {
    if (res && res.error) { $('#menuError').textContent = res.error; return; }
    enterLobby(res);
  }));
});

$('#btnJoin').addEventListener('click', () => {
  ensureAudio();
  const code = $('#codeInput').value.trim().toUpperCase();
  if (code.length !== 4) { $('#menuError').textContent = 'Adj meg egy 4 betűs kódot!'; return; }
  joinRoom(code);
});

// resume: a tárolt (F5 / újracsatlakozás) ülésre térünk vissza – a szerver ilyenkor csak a saját, tokennel igazolt ülést engedi, új játékosként nem léptet be
// (így egy időközben megszűnt, majd azonos kóddal újranyílt szobába sem lépünk be véletlenül).
function joinRoom(code, resume) {
  INTENTIONAL_LEAVE = false;
  sessionStorage.removeItem('kb_left');
  // (a kapcsolat az io() hívásakor magától épül; kapcsolódás KÖZBEN újra connect()-et hívni másodszor is CONNECT csomagot küld, amitől a szerver lezárja az átvitelt)
  if (!socket.connected && !socket.active) socket.connect();
  if (!MY.playerId) MY.playerId = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  LS.setItem('kb_playerId', MY.playerId);
  afterIdentified(() => socket.emit('join_room', { code, name: MY.name, avatar: MY.avatar, playerId: MY.playerId, sessionToken: MY.sessionToken, profile: myProfilePayload(), resume: !!resume }, (res) => {
    if (res && res.error) {
      $('#menuError').textContent = res.error;
      show('menu');
      LS.removeItem('kb_code');
      MY.code = null; S = null; // nincs ülés ebben a szobában: nincs elavult állapot, nincs ismételt próbálkozás
      return;
    }
    enterLobby(res);
  }));
}

// Csatlakozás egy barát szobájába (barátlista / meghívó). Ha még nincs kiválasztott karakter,
// megjegyezzük a kódot (PENDING_ROOM), és a karakterválasztás után lépünk be.
window.kbJoinFriendRoom = (rawCode) => {
  const code = String(rawCode || '').trim().toUpperCase();
  if (code.length !== 4) return false;
  if (MY.code && S && S.phase) {
    if (MY.code === code) return true;
    showToast('Előbb lépj ki a mostani szobából, utána csatlakozhatsz a barátodhoz.');
    return false;
  }
  if (!CHOSEN || !MY.name) {
    PENDING_ROOM = code;
    showToast('Válaszd ki a karaktered: utána egyből a barátod szobájába lépsz.');
    return true;
  }
  $('#codeInput').value = code;
  joinRoom(code);
  return true;
};
window.kbInRoom = () => ({ code: MY.code || '', lobby: !!(MY.code && S && S.phase === 'lobby') });

function enterLobby(res) {
  if (!res || res.error || INTENTIONAL_LEAVE) return;
  MY.playerId = res.playerId;
  MY.sessionToken = res.sessionToken || MY.sessionToken;
  LS.setItem('kb_sessionToken', MY.sessionToken || '');
  LS.setItem('kb_playerId', MY.playerId);
  if (res.state) S = res.state;
  KICKED_FROM_ROOM = false; // új csatlakozás – a korábbi kirúgás már nem érvény
  MY.code = res.code;
  if (window.kbChat) window.kbChat.load(res.chat || []); // a szoba csevegő-előzménye
  MY.appearances = res.appearances || MY.appearances;
  LS.setItem('kb_code', res.code);
  $('#lobbyCode').textContent = res.code;
  $('#gameCode').textContent = res.code;
  makeCodeCopyable($('#lobbyCode')); makeCodeCopyable($('#gameCode'));
  if (S && S.phase !== 'lobby') { show('game'); renderGame(); }
  else { show('lobby'); renderLobby(); updateQrBox(); }
  // A böngésző-vissza gomb őrzése megakadályozza a véletlen kilépést.
  if (!history.state || !history.state.kbGuard) history.pushState({ kbGuard: true }, '', location.href);
}

// QR-kód a szobához: a szerver rajzolja (/qr?room=KÓD) – telefonnal beolvasható.
function updateQrBox() {
  const box = $('#qrBox');
  const img = $('#qrImg');
  if (!box || !img) return;
  if (MY.code) {
    img.src = '/qr?room=' + encodeURIComponent(MY.code);
    box.classList.remove('hidden');
  } else {
    box.classList.add('hidden');
  }
}

// QR-kód: kattintásra nagyít (telefonnal könnyebb beolvasni a nagyobb kódot).
$('#qrBox').addEventListener('click', () => {
  $('#qrBox').classList.toggle('big');
});

// A szobakód kattintásra / Enterre kimásolódik (a meghívó-link mellett a puszta kód is könnyen megosztható). Egyszer köti az eseményeket (nincs duplikált listener).
function makeCodeCopyable(el) {
  if (!el || el.dataset.copyBound) return;
  el.dataset.copyBound = '1';
  el.classList.add('copyable');
  el.setAttribute('role', 'button'); el.tabIndex = 0;
  el.setAttribute('aria-label', 'Szobakód másolása');
  el.title = 'Kattints a szobakód másolásához';
  const copy = () => {
    const code = MY.code || el.textContent;
    const done = () => { document.querySelectorAll('.code-badge.copyable').forEach((b) => b.classList.add('copied')); showToast('✓ Szobakód kimásolva: ' + code); window.kbSound.play('ui-click'); setTimeout(() => document.querySelectorAll('.code-badge.copied').forEach((b) => b.classList.remove('copied')), 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, () => showToast('A másolás nem sikerült: ' + code));
    else showToast('Szobakód: ' + code);
  };
  el.addEventListener('click', copy);
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); copy(); } });
}

$('#btnCopyLink').addEventListener('click', () => {
  const url = location.origin + '/?room=' + MY.code;
  navigator.clipboard.writeText(url).then(() => {
    $('#btnCopyLink').textContent = '✅ Kimásolva!';
    setTimeout(() => { $('#btnCopyLink').textContent = '📋 Link másolása a Discordra'; }, 2000);
  });
});

// MEGOSZTÁS (telefon / Play-alkalmazás): a rendszer megosztás-ablaka (Discord, Messenger, Viber…) a szobalinkkel. Csak ott látszik, ahol van
// Web Share API; ha a megosztás nem sikerül (de nem a játékos szakította meg), a link a vágólapra kerül.
const shareBtn = $('#btnShareLink'); // (régebbi, gyorsítótárból visszahozott oldalon nincs ilyen gomb: a kód ne álljon meg)
if (shareBtn && navigator.share) shareBtn.classList.remove('hidden');
if (shareBtn) shareBtn.addEventListener('click', async () => {
  const url = location.origin + '/?room=' + MY.code;
  try {
    await navigator.share({ title: 'Kamu Bíróság', text: 'Gyere a tárgyalásra! ⚖️ Szobakód: ' + MY.code, url });
  } catch (e) {
    if (e && e.name === 'AbortError') return; // a játékos bezárta a megosztás-ablakot
    try { await navigator.clipboard.writeText(url); showToast('📋 A szobalink kimásolva.'); } catch (_) { showToast('Szobalink: ' + url); }
  }
});

// NÉZŐI LINK: a tárgyalás játékos nélkül nézhető (stream nézői, OBS böngészőforrás) – /?watch=KÓD
const watchBtn = $('#btnCopyWatch');
if (watchBtn) watchBtn.addEventListener('click', () => {
  const url = location.origin + '/?watch=' + MY.code;
  const done = () => { showToast('📺 Nézői link kimásolva – a stream nézői (vagy az OBS) ezzel nézhetik a tárgyalást.'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => showToast('📺 Nézői link: ' + url));
  else showToast('📺 Nézői link: ' + url);
});
// a nézők száma (a szerver számolja): a lobbiban és a játék felső sávjában
function updateSpectatorChips() {
  const n = (S && S.spectators) || 0;
  for (const id of ['spectatorChip', 'spectatorChipGame']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.classList.toggle('hidden', !n);
    el.textContent = n ? '📺 ' + n + ' néző' : '';
    el.title = n ? n + ' néző követi a tárgyalást (nézői link)' : '';
  }
}

$('#btnLeaveLobby').addEventListener('click', async () => {
  const ok = await confirmDialog('Biztosan kilépsz a szobából?');
  if (ok) leaveToMenu();
});

// ============================================================
// KÉPERNYŐ 3: lobby
// ============================================================

function refreshVegyesCell(mg) {
  const v = $('#vegyesCell');
  if (!v) return;
  const cells = Array.from(mg.querySelectorAll('.case-tab[data-mode]'));
  v.classList.toggle('active-case', cells.length > 0 && cells.every((c) => c.classList.contains('active-case')));
}

// A lobby beállításainak pillanatnyi értéke a DOM-ból (a módokkal együtt).
function collectLobbySettings() {
  return {
    speechSeconds: +$('#setSpeech').value,
    defenderSeconds: +$('#setDefender').value,
    prepSeconds: +$('#setPrep').value,
    witnessSeconds: +$('#setWitness').value,
    closingSeconds: +$('#setClosing').value,
    rounds: +$('#setRounds').value,
    witnessEnabled: $('#setWitnessOn').checked,
    challengesEnabled: $('#setChallengesOn').checked,
    autoNextRound: $('#setAutoRound').checked,
    autoNewGame: $('#setAutoGame').checked,
    juryQuestions: $('#setJuryQuestions').checked,
    questionSeconds: +$('#setQuestionSeconds').value || 20,
    challengeMode: (document.querySelector('input[name="challengeMode"]:checked') || {}).value === 'jury' ? 'jury' : 'judge',
    modes: $$('#modeGrid .case-tab[data-mode]')
      .filter((c) => c.classList.contains('active-case'))
      .map((c) => c.dataset.mode),
    customAccusations: $('#customAccusations').value.split('\n').map((x) => x.trim()).filter((x) => x.length > 3)
  };
}

// A mappára kattintáskor AZONNAL a szerverhez megy a kiválasztás
// (nem kell a "Beállítások mentése" gomb).
let pendingModes = null;
let modesRevision = 0;
function emitLobbyModes() {
  const revision = ++modesRevision;
  pendingModes = collectLobbySettings().modes;
  socket.emit('update_settings', {settings: {modes: pendingModes}}, (res) => {
    if (revision !== modesRevision) return;
    if (res?.error) showToast(res.error);
    pendingModes = null;
  });
}
function emitLobbySettings() {
  socket.emit('update_settings', { settings: collectLobbySettings() });
}

// "Aktív ügyek: …" címke + a start gomb csak úgy indul, ha van kijelölt mód.
function updateActiveModesLabel() {
  const sel = S.hostId === MY.playerId ? $$('#modeGrid .case-tab[data-mode]')
    .filter((c) => c.classList.contains('active-case'))
    .map((c) => c.dataset.mode) : (S.settings.modes || []);
  const names = (S.modes || []).filter((m) => sel.includes(m.key)).map((m) => m.name);
  const label = $('#activeModes');
  if (label) label.textContent = names.length
    ? 'Aktív ügyek: ' + names.join(' • ')
    : 'Válassz legalább egy ügyiratmappát!';
  const btn = $('#btnStartGame');
  if (btn) {
    btn.disabled = (lobbyQuick ? false : sel.length === 0) || S.players.filter((p) => p.connected).length < 3;
    btn.title = sel.length === 0 ? 'Válassz legalább egy ügyiratmappát!' : '';
  }
  const note = $('#nonHostNote');
  if (note && S.hostId !== MY.playerId) {
    note.textContent = names.length
      ? 'Várakozás, míg a házigazda beállítja az ügyeket…\nAktív ügyek: ' + names.join(' • ')
      : 'Várakozás, míg a házigazda beállítja az ügyeket…';
  }
}

// --- plakátfal + hírszalag állapot ---
let posterIds = []; // jelenleg kirakott plakátok (playerId sorrend)
let tickerTimer = null;

const TICKER_TEMPLATES = [
  'RENDKÍVÜLI: [N] ismét \'pill\'-t írt, a nyomozás folyik',
  '[N] látták egy lángosos közelében',
  '[N] tagad mindent',
  'SZEMTANÚ: [N] hajnali 4-kor CAPS LOCK-kal üvöltött',
  'FELOLÓ JELENTÉS: [N] szerint \"ő nem is volt ott\" – a nyomozók kételkednek',
  'BETÖRÉS A KAMIONBA: [N] a fő gyanúsított, a váza sértetlen',
  '[N] a kihallgatáson: \"Jelzem nem vagyok jó benne\"',
  'RIESZKÓ: [N] újabb házát gyújtotta fel \"csak tesztelésnek\"',
  '[N] ellen eljárás indult tiltott smoke-dobásért',
  'ELTŰNT EGY KACSA. [N] minden kérdésre nevetett',
  'SZERVA BEJELENTÉS: [N] éjszaka kertitörpéket számol a kertben',
  '[N] büntetlen előéletét ma újabb ügy rontotta'
];

function startTicker() {
  stopTicker();
  const push = () => {
    const names = S ? S.players.filter((p) => p.connected).map((p) => p.name) : [];
    if (names.length === 0) return;
    const tpl = TICKER_TEMPLATES[Math.floor(Math.random() * TICKER_TEMPLATES.length)];
    const name = names[Math.floor(Math.random() * names.length)];
    const track = $('#tickerTrack');
    if (!track) return;
    track.style.animation = 'none';
    track.textContent = tpl.replace(/^RENDKÍVÜLI:\s*/, '').replaceAll('[N]', name); // újrastart
    void track.offsetWidth;
    track.style.animation = '';
  };
  push();
  tickerTimer = setInterval(push, 18000);
}
function stopTicker() {
  if (tickerTimer) { clearInterval(tickerTimer); tickerTimer = null; }
}

function posterHtml(p, idx) {
  const prof = p.profile || {};
  const isBot = !!p.isBot;
  const title = isBot ? 'A rendőrség fizetett tanúja' : (prof.titulus || 'Ismeretlen tettes');
  const priusz = isBot ? 'Mindenestre mindent látott, amit kellett.' : (prof.priusz || 'Előélete tiszta. Túl tiszta.');
  const record = (isBot || !prof._stats)
    ? 'Elítélve: 0x | Felmentve: 0x'
    : 'Elítélve: ' + prof._stats.bunos + 'x | Felmentve: ' + prof._stats.artatlan + 'x';
  const stamp = isBot
    ? '<div class="p-stamp bot">TESZT-BOT</div>'
    : (p.isHost ? '<div class="p-stamp host">A TÁRGYALÁS VEZETŐJE</div>' : '');
  // Állapot-jelvények (a szerver állapotából): HOST, VENDÉG (nincs fiók), KÉSZ (a játékos jelezte; a botok mindig készek, náluk nem mutatjuk).
  const stateBadges = isBot ? '' :
    (p.isHost ? '<span class="court-badge fill" style="--badge:var(--court-gold)">HOST</span>' : '') +
    (!prof.acct ? '<span class="court-badge" style="--badge:var(--court-text-dim)">VENDÉG</span>' : '') +
    (p.ready ? '<span class="court-badge fill p-ready" style="--badge:var(--court-green)">✓ KÉSZ</span>' : '<span class="court-badge p-notready">VÁR…</span>');
  // Házigazdai kirúgás a lobbyban: minden MÁSIK játékos plakátján KIRÚG gomb.
  const canKick = (S && S.hostId === MY.playerId && p.id !== MY.playerId);
  const kickBtn = canKick
    ? '<button class="poster-kick" data-kickpid="' + p.id + '" data-kickname="' + escapeHtml(p.name) + '">KIRÚG</button>'
    : '';
  // Barátnak jelölés: csak bejelentkezett fiókos (a szerver által igazolt) játékostársnál, ha még nem barát.
  const friendBtn = (!isBot && prof.acct && p.id !== MY.playerId && window.kbFriends && window.kbFriends.canAdd(p.name))
    ? '<button type="button" class="poster-friend" data-add-friend="' + escapeHtml(p.name) + '" title="Barátnak jelölöm">＋ BARÁT</button>'
    : '';
  const tilt = tiltFor(p.id || p.name);
  const pname = String(p.name || '').replace(/\s*\[[^\]]+\]\s*/, '').trim();
  const portrait = !isBot && AVATAR_ID_RE.test(p.avatar || '')
    ? '<img class="p-avatar" src="' + avatarSrc(p.avatar) + '" alt="">'
    : '<span class="p-avatar p-mono" style="background:hsl(' + nameHue(pname) + ',62%,44%)">' + (isBot ? '🤖' : escapeHtml((pname.replace(/[^\p{L}\p{N}]/gu, '')[0] || '?').toUpperCase())) + '</span>';
  const cosm = !isBot && prof.cosm ? prof.cosm : null;
  return '<div class="poster' + cosmeticClasses(cosm) + '" style="--tilt:' + tilt + 'deg">' +
    cardArtHtml(cosm) + cosmeticStampHtml(cosm) +
    portrait +
    '<span class="p-wanted">' + (isBot ? 'HIVATALOS SZEMÉLYZET' : ((cosm && cosm.labelText) || 'KÖRÖZÉS')) + '</span>' +
    '<span class="p-name">' + escapeHtml(p.name) + '</span>' +
    '<div class="p-badge-row">' + (prof.jelveny && !isBot ? '<span class="p-badge">' + escapeHtml(prof.jelveny) + '</span>' : '') + (!isBot && window.kbBadges ? window.kbBadges.html(prof._stats, 4, 'p-badges') : '') + '</div>' +
    '<div class="p-state-row">' + stateBadges + '</div>' +
    '<span class="p-title">' + escapeHtml(title) + '</span>' +
    '<span class="p-priors">' + escapeHtml(priusz) + '</span>' +
    '<span class="p-reward">' + bountyText(p.score) + '</span>' +
    '<span class="p-record">' + record + '</span>' +
    stamp + friendBtn + kickBtn +
    (p.connected ? '' : '<div class="p-offline"><span>KIESETT</span></div>') +
    '</div>';
}

// Lobbi-botok: csak ha a szerver engedi (élesen alapból nem; /api/config). Betöltésig rejtve, így nem villan fel.
let LOBBY_BOTS = false;
fetch('/api/config', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((c) => {
  LOBBY_BOTS = !!(c && c.lobbyBots);
  try { if (S && S.phase === 'lobby' && typeof renderLobby === 'function') renderLobby(); } catch (_) { /* a lobbi még nem épült fel */ }
}).catch(() => { /* marad: nincs bot */ });

function renderLobby() {
  displayHall(null);
  updateQrBox(); // a QR minden lobby-megjelenítésnél élesben álljon
  const host = S.hostId === MY.playerId;
  $('#hostSettings').classList.toggle('hidden', !host);
  $('#nonHostNote').classList.toggle('hidden', host);
  $('#btnStartGame').classList.toggle('hidden', !host);
  $('#btnAddBot').classList.toggle('hidden', !host || !LOBBY_BOTS);
  $('#btnRemoveBot').classList.toggle('hidden', !host || !LOBBY_BOTS || !S.players.some((p) => p.isBot));
  const humans = S.players.filter((p) => p.connected && !p.isBot);
  const readyN = humans.filter((p) => p.ready).length;
  $('#lobbyHint').textContent = S.players.filter((p) => p.connected).length < 3
    ? 'Legalább 3 gyanúsított kell egy tárgyaláshoz!' : 'Készen áll: ' + readyN + ' / ' + humans.length + ' játékos (a házigazda bármikor indíthat).';
  const meP = me(), rdy = $('#btnReady');
  rdy.classList.toggle('hidden', !meP);
  rdy.textContent = meP && meP.ready ? '✓ KÉSZ VAGYOK – mégsem' : 'KÉSZEN ÁLLOK';
  rdy.classList.toggle('green', !!(meP && meP.ready));
  rdy.setAttribute('aria-pressed', meP && meP.ready ? 'true' : 'false');
  applyLobbyMode();
  if (!host) $('#btnLeaveLobby').classList.remove('hidden');

  // KÖZELLENSÉG №1: a legtöbb 'bunos' bejegyzésű profil (a szerver odacsatolja a stats-ot)
  const connected = S.players.filter((p) => p.connected);
  let publicEnemy = null;
  connected.forEach((p) => {
    if (p.profile && p.profile._stats && p.profile._stats.bunos > 0) {
      if (!publicEnemy || p.profile._stats.bunos > publicEnemy.profile._stats.bunos) publicEnemy = p;
    }
  });

  // plakátok diffelése: új -> pin-in animáció; lekerülő -> poster-fall
  const wall = $('#pinWall');
  const newIds = connected.map((p) => p.id);
  posterIds.forEach((id) => {
    if (!newIds.includes(id)) {
      const el = wall.querySelector('[data-poster="' + id + '"]');
      if (el) {
        // elhalványulás kilépéskor
        const card = el.querySelector('.poster');
        if (card && card.animate) {
          card.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(10px)' }], { duration: 300, easing: 'ease-in', fill: 'forwards' });
        }
        setTimeout(() => el.remove(), 350);
      }
    }
  });
  // hiányzó plakátok kirakása / meglévők frissítése
  connected.forEach((p, idx) => {
    let el = wall.querySelector('[data-poster="' + p.id + '"]');
    const html = posterHtml(p, idx);
    if (!el) {
      el = document.createElement('div');
      el.dataset.poster = p.id;
      el.innerHTML = html;
      wall.appendChild(el);
      // belépő animáció (court / cinema.css): a plakát lepattan a falra, az avatár felvillan; a fonal-rajzot a végén újra illesztjük.
      // (A plakát újrarajzolásakor – pl. készenlét-váltás – az új elem már nem kapja meg: nincs ismétlés; csökkentett mozgásnál a CSS kikapcsolja.)
      const card = el.querySelector('.poster');
      if (card) {
        card.style.setProperty('--pi', String(Math.min(idx, 8)));
        card.classList.add('p-enter');
        card.addEventListener('animationend', (ev) => { if (ev.target === card) { card.classList.remove('p-enter'); card.style.removeProperty('--pi'); } });
        setTimeout(() => requestAnimationFrame(drawPinThreads), 700 + Math.min(idx, 8) * 70);
      }
    } else if (el.innerHTML !== html) {
      el.innerHTML = html;
    }
  });
  // KÖZELLENSÉG №1 chip
  wall.querySelectorAll('.p-stamp.enemy').forEach((s) => s.remove());
  if (publicEnemy) {
    const el = wall.querySelector('[data-poster="' + publicEnemy.id + '"] .poster');
    if (el) el.insertAdjacentHTML('beforeend', '<div class="p-stamp enemy">KÖZELLENSÉG №1</div>');
  }
  if (posterIds.length && newIds.some((id) => !posterIds.includes(id))) window.kbSound.play('join'); // valaki belépett a terembe
  posterIds = newIds;

  // Házigazdai kirúgás a lobbyban (plakátokon lévő gombok – esemény-kezelés a falon).
  if (!$('#pinWall').dataset.kickBound) {
    $('#pinWall').dataset.kickBound = '1';
    $('#pinWall').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-kickpid]');
      if (!btn) return;
      const ok = await confirmDialog('Biztosan kirúgod ' + btn.dataset.kickname + '-t?', 'KIRÚGÁS');
      if (ok) socket.emit('kick_player', { playerId: btn.dataset.kickpid });
    });
  }

  startTicker();
  requestAnimationFrame(drawPinThreads);

  if (!host) updateActiveModesLabel();
  if (host) {
    // ügyiratmappa: játékmódok (+ VEGYES)
    // A rácsot csak akkor építjük újra, ha a mód-lista változott – különben
    // minden state-üzenet lenyelné a friss kattintást.
    const mg = $('#modeGrid');
    const keys = (S.modes || []).map((m) => m.key).join(',');
    if (mg.dataset.modesKey !== keys) {
      mg.dataset.modesKey = keys;
      mg.innerHTML = '';
      (S.modes || []).forEach((m) => {
        const cell = document.createElement('div');
        cell.className = 'case-tab';
        cell.dataset.mode = m.key;
        if (m.pack) cell.classList.add('pack-tile'); // közösségi csomag: jelölés + a készítő neve
        cell.innerHTML = (m.pack ? '🃏 ' : '') + escapeHtml(m.name.toUpperCase()) + (m.pack ? '<span class="pack-by">készítette: ' + escapeHtml(m.owner || '') + '</span>' : '') +
          '<div class="case-stamp"><span>AKTÍV ÜGY</span></div>';
        cell.addEventListener('click', () => {
          cell.classList.toggle('active-case');
          refreshVegyesCell(mg);
          updateActiveModesLabel();
          emitLobbyModes(); // azonnal a szerverhez!
        });
        mg.appendChild(cell);
      });
      const vcell = document.createElement('div');
      vcell.className = 'case-tab';
      vcell.id = 'vegyesCell';
      vcell.innerHTML = 'VEGYES' +
        '<div class="case-stamp"><span>AKTÍV ÜGY</span></div>';
      vcell.title = 'Mindet bejelöli – körönként keverve';
      vcell.addEventListener('click', () => {
        const turnOn = !vcell.classList.contains('active-case');
        $$('#modeGrid .case-tab[data-mode]').forEach((c) => c.classList.toggle('active-case', turnOn));
        refreshVegyesCell(mg);
        updateActiveModesLabel();
        emitLobbyModes();
      });
      mg.appendChild(vcell);
    }
    // A kijelöltség mindig a szerver állapotát tükrözi (szinkronban mindenkinél).
    const selected = pendingModes || S.settings.modes || [];
    $$('#modeGrid .case-tab[data-mode]').forEach((c) => c.classList.toggle('active-case', selected.includes(c.dataset.mode)));
    refreshVegyesCell(mg);
    updateActiveModesLabel();

    $('#setSpeech').value = S.settings.speechSeconds;
    $('#setDefender').value = S.settings.defenderSeconds;
    $('#setPrep').value = S.settings.prepSeconds;
    $('#setWitness').value = S.settings.witnessSeconds;
    $('#setClosing').value = S.settings.closingSeconds;
    $('#setRounds').value = S.settings.rounds;
    $('#setWitnessOn').checked = S.settings.witnessEnabled;
    $('#setChallengesOn').checked = S.settings.challengesEnabled;
    $('#setAutoRound').checked = S.settings.autoNextRound !== false;
    $('#setAutoGame').checked = S.settings.autoNewGame !== false;
    $('#setJuryQuestions').checked = !!S.settings.juryQuestions;
    $('#setQuestionSeconds').value = S.settings.questionSeconds || 20;
    const cm = S.settings.challengeMode === 'jury' ? 'jury' : 'judge';
    $('#setChallengeJudge').checked = cm === 'judge';
    $('#setChallengeJury').checked = cm === 'jury';
  }
}

// GYORS JÁTÉK: alap szabályok, minden ügytípus keverve (a szerver ezt is ellenőrzi / korlátozza, mint a kézi beállítást).
const QUICK_DEFAULTS = { speechSeconds: 60, defenderSeconds: 45, prepSeconds: 30, witnessSeconds: 30, closingSeconds: 20, rounds: 3,
  witnessEnabled: true, challengesEnabled: true, autoNextRound: true, autoNewGame: true, juryQuestions: false, challengeMode: 'judge', customAccusations: [] };
let lobbyQuick = LS.getItem('kb_lobby_mode') !== 'custom';
function quickSettings() { return { ...QUICK_DEFAULTS, modes: (S.modes || []).filter((m) => !m.pack).map((m) => m.key) }; } // a gyors játék a beépített témákat használja, a közösségi csomagokat a házigazda külön jelöli ki
function applyLobbyMode() {
  $('#customSettings').classList.toggle('hidden', lobbyQuick);
  $('#btnQuickGame').setAttribute('aria-selected', lobbyQuick ? 'true' : 'false');
  $('#btnCustomGame').setAttribute('aria-selected', lobbyQuick ? 'false' : 'true');
  $('#quickSummary').classList.toggle('hidden', !lobbyQuick);
  $('#quickSummary').textContent = lobbyQuick
    ? QUICK_DEFAULTS.rounds + ' tárgyalás · minden ügytípus keverve · ' + QUICK_DEFAULTS.speechSeconds + ' mp beszédidő · meglepetés tanú és kihíváskártyák. Egyedi szabályokhoz válaszd az EGYÉNI JÁTÉKOT.'
    : '';
  if (S && S.hostId === MY.playerId) {
    const btn = $('#btnStartGame');
    if (lobbyQuick) { btn.disabled = S.players.filter((p) => p.connected).length < 3; btn.title = ''; }
    else updateActiveModesLabel();
  }
}
function setLobbyMode(quick) { lobbyQuick = quick; LS.setItem('kb_lobby_mode', quick ? 'quick' : 'custom'); applyLobbyMode(); }
$('#btnQuickGame').addEventListener('click', () => setLobbyMode(true));
$('#btnCustomGame').addEventListener('click', () => setLobbyMode(false));
$('#btnReady').addEventListener('click', () => {
  const meP = me();
  if (!meP) return;
  ensureAudio();
  socket.emit('set_ready', { ready: !meP.ready }, (res) => { if (res && res.error) showToast('⚠️ ' + res.error); else window.kbSound.play('ready'); });
});

$('#btnSaveSettings').addEventListener('click', () => {
  // Minden beállítás (módokkal együtt) megy a szerverhez.
  emitLobbySettings();
  showToast('✅ Beállítások mentve.');
});

$('#btnStartGame').addEventListener('click', () => {
  ensureAudio();
  judgeSmash(); // kalapácsütés a TÁRGYALÁS MEGKEZDÉSE gombra
  const selCount = lobbyQuick ? 1 : $$('#modeGrid .case-tab[data-mode]')
    .filter((c) => c.classList.contains('active-case')).length;
  if (selCount === 0) {
    showToast('⚠️ Válassz legalább egy ügyiratmappát a TÁRGYALÁS MEGKEZDÉSE előtt!');
    return;
  }
  // A start a pillanatnyi beállításokat (MÓDOKAT!) is elküldi – a szerver
  // ezt tekinti hitelesnek, nem a korábban mentett állapotot.
  socket.emit('start_game', { settings: lobbyQuick ? quickSettings() : collectLobbySettings() }, (res) => {
    if (res && res.error) showToast('⚠️ ' + res.error);
  });
});

$('#btnAddBot').addEventListener('click', () => {
  socket.emit('add_bot');
});
$('#btnRemoveBot').addEventListener('click', () => {
  socket.emit('remove_bot');
});

// ============================================================
// JÁTÉKKÉPERNYŐ renderelés
// ============================================================

// ============================================================
// KÁRTYÁIM – fizikai kártyapakli (cards.js)
// A leírókat a SZERVER által NEKEM küldött privát adatból építjük (S.evidence / S.alibi / S.tricks / S.witnessCard / S.myChallenge): más játékos titkos kártyája
// a kliensre sem érkezik meg, így a DOM-ban sincs. A kliens nem dönt a láthatóságról, csak megjeleníti, amit kapott.
// Az ügyész a bizonyítékait, a vádlott az alibijét, a védőügyvéd az ügyész bizonyítékait és a trükkjeit, a tanú a tanúkártyáját, a szereplők a kihívásukat látják.
// ============================================================
const CARD_VISIBLE_PHASES = ['prep', 'prosecution', 'defense', 'defender', 'witness', 'final_prosecution', 'final_defense', 'jury_question', 'verdict_vote', 'verdict', 'objection', 'challenge_review'];
function hashStr(str) { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
function myCardList() {
  if (!S || !CARD_VISIBLE_PHASES.includes(S.phase)) return [];
  const role = myRole(), cs = S.caseNo || '';
  const list = [];
  const add = (type, text, i, extra, numbered) => list.push({ id: type + ':' + cs + ':' + i + ':' + hashStr(String(text)), type, content: String(text), visibility: 'private', caseNumber: cs, number: numbered ? i + 1 : 0, ...extra });
  if (Array.isArray(S.evidence) && (role === 'prosecutor' || role === 'defender')) S.evidence.forEach((e, i) => add('evidence', e, i, { subtitle: role === 'prosecutor' ? 'A titkos bizonyítékaid' : 'Az ügyész bizonyítékai' }, true));
  if (Array.isArray(S.tricks) && role === 'defender') S.tricks.forEach((t, i) => add('trick', t, i, { subtitle: 'A titkos trükkjeid' }, true));
  if (S.alibi && role === 'defendant') add('alibi', S.alibi, 0, { subtitle: 'A titkos alibid' });
  if (S.witnessCard && role === 'witness') add('witness', S.witnessCard, 0, {});
  if (S.myChallenge && (role === 'prosecutor' || role === 'defender' || role === 'defendant')) add('challenge', S.myChallenge, 0, { subtitle: 'Teljesítsd a beszéded közben!' });
  return list;
}
function renderMyCardsBar() {
  if (!window.kbCards) return;
  const show = S && S.phase !== 'lobby' && S.phase !== 'game_over';
  window.kbCards.update(show ? myCardList() : [], { phase: S ? S.phase : '' });
}

// A jelenet-rendezőnek (court.js) átadott KIVONAT a szerver állapotából: csak megjelenítéshez, a kliens semmit nem dönt el belőle.
// A privát adat (bizonyíték, kihívás) csak annyi, amennyit a szerver nekem küldött; a többiekét nem ismerem.
function courtSnapshot() {
  const who = (id) => (id ? nameOf(id) : '');
  const od = S.objectionData;
  return {
    phase: S.phase, round: S.round || 1, totalRounds: S.totalRounds || 1, caseNo: S.caseNo || '',
    // néző módban (window.KB_WATCH) nincs saját szerep: a felfedés ("TE VAGY A …") nem jelenik meg
    accusationText: S.accusationText || '', meId: MY.playerId, myRole: window.KB_WATCH ? '' : myRole(), myAvatar: (me() || {}).avatar || MY.avatar || '',
    names: { prosecutor: who(S.prosecutorId), defendant: who(S.defendantId), defender: who(S.defenderId), witness: who(S.witnessId), judge: who(S.currentJudgeId) },
    ids: { judge: S.currentJudgeId || '' },
    evidence: Array.isArray(S.evidence) ? S.evidence : null, myChallenge: S.myChallenge || null,
    revealedCards: S.revealedCards || null, challengeReview: S.challengeReview || null, challengeVote: S.challengeVote || null,
    verdict: S.verdict || null, gameOver: S.gameOver ? { ranking: (S.gameOver.ranking || []).map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score })) } : null, scoreEvents: Array.isArray(S.scoreEvents) ? S.scoreEvents : [],
    objection: od && od.phase ? { phase: od.phase, speakerRole: roleOfPid(od.speakerId) } : null
  };
}

function renderGame() {
  renderHeader();
  renderAccusationTicker();
  renderRoleBanner();
  renderStage();
  renderJudgeWatchBar();
  renderPhaseContent();
  renderMyCardsBar();
  renderSidebar();
  $('#screen-game').dataset.phase=S.phase;
  $('#scenePanel').dataset.layout=SPEAKER_OF[S.phase]?'speech':['verdict','round_results','game_over'].includes(S.phase)?'result':S.phase;
  if (window.kbCourt) {
    window.kbCourt.update(courtSnapshot());
    window.kbCourt.preloadRoles(S.players, roleOfPid); // a szerep-képek lustán, tétlen időben
  }
  scheduleSceneLayout();
  // "Rendet a teremben!" – CSAK az aktuális KÖR BÍRÓJA látja és használhatja
  // (a szerver is ezt ellenőrzi).
  const isRoundJudge = !!S.currentJudgeId && S.currentJudgeId === MY.playerId;
  const canOrder = isRoundJudge;
  $('#btnOrder').classList.toggle('hidden', !canOrder);
  $('#btnOrder').innerHTML = '🔨 Rendet a teremben!';
}

// Egyetlen vád-tábla: a bevezető animáció nem ismétlődik minden state-nél.
let chargeCaseKey='';
let chargeIntroRaf=0;
let chargeFlightTimer=0;
let lastCharge=null;
function cancelChargeIntro() {
  cancelAnimationFrame(chargeIntroRaf);clearTimeout(chargeFlightTimer);
}
function chargeMarkup(text,name) {
  const safe=escapeHtml(text), who=escapeHtml(name);
  return who ? safe.split(who).join('<span class="accused-name">'+who+'</span>') : safe;
}
let chargeTransitionBound=false;
function renderAccusationTicker() {
  const t=$('#accusationTicker');
  // A vád-sáv a nyitó-animáció végén átúszik a helyére; a színpad (bíró-buborék) elrendezése csak az átmenet VÉGÉN mérje a sáv helyét,
  // különben a gyors továbblépés (pl. azonnali FELOLVASTAM) utáni mérés félúton talál rá, és a buborék rossz helyen marad.
  if(!chargeTransitionBound) {chargeTransitionBound=true;t.addEventListener('transitionend',ev=>{if(ev.target===t) scheduleSceneLayout();});}
  if(S.accusationText) lastCharge={text:S.accusationText,name:nameOf(S.defendantId),mode:S.modeName,caseNo:S.caseNo,custom:S.isCustom,pack:S.modePack||null};
  const c=S.accusationText?lastCharge:(S.phase==='game_over'?lastCharge:null);
  if(!c) {cancelChargeIntro();t.classList.add('hidden');return;}
  t.classList.remove('hidden');
  const key=(c.caseNo||'')+':'+c.text;
  if(t.dataset.charge!==key) {
    cancelChargeIntro();t.dataset.charge=key;t.classList.remove('expanded','charge-intro');t.setAttribute('aria-expanded','false');
    t.innerHTML='<div class="charge-file-head"><span>⚖️ ÜGYIRAT · '+escapeHtml(c.caseNo||'')+'</span><span class="charge-mode">'+escapeHtml(c.mode||'')+(c.pack?' · 🃏 '+escapeHtml(c.pack.owner||'')+' csomagja':'')+(c.custom?' · SAJÁT':'')+'</span></div><div class="charge-text">'+chargeMarkup(c.text,c.name)+'</div><span class="charge-expand-hint">Teljes vád ↗</span>';
    t.title=c.text;
  }
  if(S.phase==='accusation' && chargeCaseKey!==key) {
    chargeCaseKey=key;
    const reduced=charAnim.reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!reduced) {
      const target=t.querySelector('.charge-text'), started=performance.now();
      const letters=Array.from(c.text);
      t.classList.add('charge-intro');
      const type=now=>{
        target.innerHTML=chargeMarkup(letters.slice(0,Math.ceil(Math.min(1,(now-started)/1700)*letters.length)).join(''),c.name);
        if(now-started<1700) chargeIntroRaf=requestAnimationFrame(type);
      };
      chargeIntroRaf=requestAnimationFrame(type);
      chargeFlightTimer=setTimeout(()=>{target.innerHTML=chargeMarkup(c.text,c.name);t.classList.remove('charge-intro');scheduleSceneLayout();},2000);
    }
  } else if(S.phase!=='accusation' && t.classList.contains('charge-intro')) {
    cancelChargeIntro();t.classList.remove('charge-intro');t.querySelector('.charge-text').innerHTML=chargeMarkup(c.text,c.name);
  }
  scheduleSceneLayout();
}

// ============================================================
// SZÍNPAD: a karakterek rajzai, a beszélő világít (glow)
// ============================================================

// Idle-mozgás: karakterenként más fázis (seed, mp) és időtartam (5,2–8,2 mp) – determinisztikus a játékos-azonosítóból, így újrarajzoláskor nem ugrik, és nem szinkronban mozognak.
function idleVars(pid) {
  const h = parseInt(hashStr(String(pid || '')).slice(-4), 36) % 1000;
  return { seed: (h / 1000 * 8).toFixed(2), dur: (5.2 + (h % 37) / 37 * 3).toFixed(2) };
}
function displayHall(speaker) {
  if (!S || !window.kbHall) return;
  window.kbHall({
    phase: S.phase,
    speaker,
    players: S.players.map(({id,name,avatar}) => ({id,name,avatar,role:roleOfPid(id)}))
  });
}

function renderStage() {
  const stage = $('#stage');
  const slots = $('#stageSlots');
  if (!stage || !slots) return;
  stage.classList.toggle('hidden', !S.players || S.players.length === 0);

  if(S.defendantId) lastSceneRoles={prosecutorId:S.prosecutorId,defendantId:S.defendantId,defenderId:S.defenderId,witnessId:S.witnessId,currentJudgeId:S.currentJudgeId};
  const scene=S.phase==='game_over'&&lastSceneRoles?{...S,...lastSceneRoles}:S;
  const g=sceneGeometry();
  stage.style.setProperty('--rail',Math.max(0,g.width-g.usable)+'px'); // a jobb oldali pontsáv szélessége: a nagy rétegek (cinema.css) a szabad színpadra igazodnak
  renderFurniture(g);
  const speakerRole = SPEAKER_OF[S.phase] || null;
  const entries = [];
  const push = (role, pid) => { if (pid) entries.push({ role, pid }); };
  push('prosecutor', scene.prosecutorId);
  push('defendant', scene.defendantId);
  push('defender', scene.defenderId);
  if (scene.witnessId) push('witness', scene.witnessId);
  const mobile=g.mobile;
  // Az avatár-keretek kisebbek a régi alakoknál; a vádlott alapmérete a legnagyobb, ezért ő kapja a legkisebb arányt.
  const AV_SCALE=mobile?{defendant:.6,prosecutor:.7,defender:.7,witness:.7,juror:.8}:{defendant:.46,prosecutor:.56,defender:.56,witness:.56,juror:.66};
  const avH=(h,isAv,role)=>h*(isAv?(AV_SCALE[role]||.75):1);
  const juryPositions=mobile ? [89,95] : JUROR_X;
  // A bíró a saját pulpitusánál áll; nem jelenik meg másodszor esküdtként.
  const jurors = S.players.filter((p) => p.connected &&
    p.id !== scene.prosecutorId && p.id !== scene.defendantId &&
    p.id !== scene.defenderId && p.id !== scene.witnessId && p.id !== scene.currentJudgeId);
  jurors.slice(0, juryPositions.length).forEach((p, i) => {
    entries.push({ role: 'juror', pid: p.id, ji: i });
  });
  const juryMore = Math.max(0, jurors.length - juryPositions.length);
  SCENE_SCALES.witness = scene.witnessId && figureKind(scene.witnessId, 'witness') === 'sprite' ? window.kbAvatarRoles.layoutFor(playerById(scene.witnessId).avatar, 'witness', layoutMode(g)).scale : 1;
  SCENE_SCALES.jurors = jurors.slice(0, juryPositions.length).map((p) => (figureKind(p.id, 'juror') === 'sprite' ? window.kbAvatarRoles.layoutFor(p.avatar, 'juror', layoutMode(g)).scale : 1));

  const key = entries.map((e) => e.role + ':' + e.pid + ':' + playerById(e.pid)?.name + ':' + playerById(e.pid)?.avatar + ':' + (playerById(e.pid)?.profile?.cosm?.frame || '') + (playerById(e.pid)?.profile?.cosm?.nameFx || '')).join('|') +
    '#' + mobile + '+' + juryMore + '~' + (window.kbAvatarRoles ? window.kbAvatarRoles.count() : 0);
  if (stage.dataset.key !== key) {
    stage.dataset.key = key;
    let html = entries.map((e) => {
      const pos=scenePosition(e.role,e.ji||0,g);
      const kind=figureKind(e.pid,e.role), avSlot=kind==='portrait', sprite=kind==='sprite';
      // szerep-kép (átlátszó, derékig látszó karakter): a slot magassága a jelenet-profil × a szerep elrendezése (public/avatar-roles.js ROLE_LAYOUT / AVATAR_ROLE_ADJUSTMENTS)
      const avId=playerById(e.pid)?.avatar||'', lay=sprite?window.kbAvatarRoles.layoutFor(avId,e.role,layoutMode(g)):null;
      const h=sprite?pos.h*lay.scale:avH(pos.h,avSlot,e.role);
      const idle=idleVars(e.pid);
      return '<div class="stage-slot'+(avSlot?' av-slot':'')+(sprite?' sprite-slot':'')+'" data-role="'+e.role+'" data-pid="'+escapeHtml(e.pid)+'" data-av="'+escapeHtml(avId)+'"'+(sprite&&e.role==='juror'?' title="ESKÜDT – '+escapeHtml(playerById(e.pid)?.name||'')+'"':'')+' style="--x:'+pos.x+'%;--b:'+pos.b+'%;--h:'+h+'%;--z:'+(pos.z+(lay?lay.z:0))+';--glow:'+ROLE_COLOR[e.role]+';--idle-seed:'+idle.seed+';--idle-dur:'+idle.dur+'s'+(lay?';--rx:'+lay.x+';--ry:'+lay.y+';--depth:'+lay.depth:'')+'">'+characterFigure(e.role,e.pid,e.ji||0)+'</div>';
    }).join('');
    if (juryMore > 0) {
      html += '<div class="stage-jury-more" style="--x:95%;--b:38%">+' + juryMore + '</div>';
    }
    slots.innerHTML = html;
  }

  // Új méretkor is vetítjük a horgonyokat; a képeket nem kell újratölteni.
  $$('#stageSlots .stage-slot').forEach((el,i)=>{
    const entry=entries[i]; if(!entry) return;
    const p=scenePosition(entry.role,entry.ji||0,g);
    el.style.setProperty('--x',p.x+'%');el.style.setProperty('--b',p.b+'%');el.style.setProperty('--h',(el.classList.contains('sprite-slot')?p.h*window.kbAvatarRoles.layoutFor(el.dataset.av,entry.role,layoutMode(g)).scale:avH(p.h,el.classList.contains('av-slot'),entry.role))+'%');
  });
  const jp=scenePosition('judge',0,g),judgeSlot=$('#judge');
  // Avatáros bírónál a kép nagyobb (a teteje marad, lefelé nő), a pulpitus elé kerül, a névtábla az aljára.
  const jKind0=figureKind(scene.currentJudgeId,'judge'), jAv=jKind0==='portrait', jSprite=jKind0==='sprite';
  const jf=jAv?.95:1; // az avatáros bíró képe kicsit kisebb, a teteje marad
  const jLay=jSprite?window.kbAvatarRoles.layoutFor(playerById(scene.currentJudgeId).avatar,'judge',layoutMode(g)):null;
  const jh=jSprite?jp.h*jLay.scale:jp.h*jf, jb=jp.b-jp.h*(jf-1), jPlate=jAv?100-jb-5:jp.plate;
  judgeSlot.classList.toggle('av-judge',jAv);
  judgeSlot.classList.toggle('sprite-slot',jSprite);
  judgeSlot.dataset.av=jSprite?playerById(scene.currentJudgeId).avatar:'';
  {const idle=idleVars(scene.currentJudgeId||'judge');judgeSlot.style.setProperty('--idle-seed',idle.seed);judgeSlot.style.setProperty('--idle-dur',idle.dur+'s');}
  judgeSlot.style.setProperty('--x',jp.x+'%');judgeSlot.style.setProperty('--b',jb+'%');judgeSlot.style.setProperty('--h',jh+'%');
  if(jLay) {judgeSlot.style.setProperty('--rx',jLay.x);judgeSlot.style.setProperty('--ry',jLay.y);judgeSlot.style.setProperty('--depth',jLay.depth);judgeSlot.style.setProperty('--z',2+jLay.z);}
  else {judgeSlot.style.removeProperty('--rx');judgeSlot.style.removeProperty('--ry');judgeSlot.style.removeProperty('--depth');judgeSlot.style.removeProperty('--z');}
  $('#accusationTicker').style.left=g.mobile?'50%':jp.x+'%';
  const bubble=$('#judgeBubble');
  // Telefonon a buborék a (néha több soros) vád-sáv ALATT marad, hogy ne takarják egymást.
  const chargeBar=$('#accusationTicker'), chargeBottom=chargeBar&&!chargeBar.classList.contains('hidden')?chargeBar.getBoundingClientRect().bottom+6:0;
  bubble.style.left=jp.x+'%';bubble.style.top=g.mobile?(chargeBottom>0.27*innerHeight?Math.round(chargeBottom)+'px':'27%'):(jPlate+100*40/g.height)+'%';
  const plateHtml=(role,pid)=>{
    const p=playerById(pid);
    return '<span class="plate-role" style="--role:'+roleColorOf(role)+'">'+roleLabel(role)+'</span><span class="plate-person"><span>'+avatarEmoji(p?.avatar)+'</span><b>'+escapeHtml(p?.name||(role==='judge'?'Bíró':''))+'</b></span>';
  };
  const plates=$('#stagePlates');
  const plateKey=key+':judge:'+scene.currentJudgeId+':'+playerById(scene.currentJudgeId)?.name+':'+playerById(scene.currentJudgeId)?.avatar+':'+(playerById(scene.currentJudgeId)?.profile?.cosm?.frame||'')+(playerById(scene.currentJudgeId)?.profile?.cosm?.nameFx||'');
  if(plates.dataset.key!==plateKey) {
    plates.dataset.key=plateKey;
    // A színpadi névtábla a keretet és a névhatást is megkapja (a kártya/plakát mellett itt is látszik, mit vettek).
    const plateFrame=pid=>{const c=playerById(pid)?.profile?.cosm,f=cosId(c?.frame),n=cosId(c?.nameFx);return (f?' cos-frame-'+f:'')+(n?' cos-name-'+n:'');};
    plates.innerHTML='<div id="judgePlate" class="stage-plate judge-plate'+plateFrame(scene.currentJudgeId)+'" data-role="judge">'+plateHtml('judge',scene.currentJudgeId)+'</div>'+entries.map(e=>'<div class="stage-plate'+plateFrame(e.pid)+'" data-role="'+e.role+(figureKind(e.pid,e.role)==='sprite'?'" data-spr="1':'')+'" data-pid="'+escapeHtml(e.pid)+'">'+plateHtml(e.role,e.pid)+'</div>').join('');
  }
  [...plates.children].forEach((el,i)=>{
    const e=i===0?{role:'judge',ji:0}:entries[i-1],p=scenePosition(e.role,e.ji||0,g);
    el.dataset.x=p.x;el.dataset.y=(i===0&&jAv)?jPlate:p.plate;
  });
  const speakerPid = speakerRole ? (scene[SPEAKER_PID[speakerRole]] || null) : null;
  // Tiltakozáskor a megtámadott beszélő folytatja a védelmét (20 mp).
  const objData = S.objectionData || null;
  const objectionSpeaker = (S.phase === 'objection' && objData && objData.phase === 'defense')
    ? objData.speakerId : null;
  const liveSpeakerPid = objectionSpeaker || speakerPid;
  displayHall(liveSpeakerPid || S.juryQuestion?.picks.find(p => !p.done)?.targetId ||
    (['accusation','challenge_review','objection','verdict'].includes(S.phase) ? S.currentJudgeId : null));
  // A bíró teljes fényerejű, és saját névcímkéje van.
  const judgeEl = $('#judge');
  if (judgeEl) {
    const p=playerById(scene.currentJudgeId);
    judgeEl.classList.remove('dim','speaking');
    judgeEl.classList.toggle('round-judge',!!p);
    const tag=judgeEl.querySelector('.st-tag');
    if(tag) tag.innerHTML='<span class="st-av">' + avatarEmoji(p?.avatar) + '</span><span class="st-name">' + escapeHtml(p?.name || 'Bíró') + '</span>';
    const fallback=judgeEl.querySelector('.st-fallback');
    if(fallback) fallback.innerHTML='<span>' + avatarEmoji(p?.avatar) + '</span><small>' + escapeHtml(p?.name || 'Bíró') + '</small>';
    const jKind = figureKind(scene.currentJudgeId, 'judge');
    const jBase = judgeEl.querySelector('.st-base'), jArt = judgeEl.querySelector('.st-art');
    const jWant = jKind === 'sprite' ? window.kbAvatarRoles.spriteFor(p.avatar, 'judge') : jKind === 'portrait' ? avatarSrc(p.avatar) : '/assets/biro.png';
    if (jBase) setFigureSrc(judgeEl, jBase, jArt, jWant, jKind === 'sprite' ? p.avatar + ':judge' : '');
    if (jArt) {
      jArt.classList.toggle('av-figure', jKind === 'portrait');
      jArt.classList.toggle('role-sprite', jKind === 'sprite');
      // a portré-bírón talár / jabot jelmez-sáv (a külön szerep-kép nélküli tartalék)
      const hasCostume = !!jArt.querySelector('.role-costume');
      if (jKind === 'portrait' && !hasCostume && window.kbAvatarRoles) jBase.insertAdjacentHTML('afterend', window.kbAvatarRoles.costumeHtml('judge'));
      else if (jKind !== 'portrait' && hasCostume) jArt.querySelector('.role-costume').remove();
    }
    bindCharacterFallback(judgeEl);
    // A bíró lélegzése, bólogatása és kalapács-rázkódása ugyanitt fut.
    judgeEl.dataset.pid = scene.currentJudgeId || '';
    charAnim.register(JUDGE_KEY, judgeEl, 'judge');
  }
  const liveKeys = new Set([JUDGE_KEY]);
  $$('#stageSlots .stage-slot').forEach((el) => {
    if (scene.currentJudgeId && el.dataset.pid === scene.currentJudgeId) el.classList.add('is-round-judge');
    const role = el.dataset.role;
    const pid = el.dataset.pid;
    const active = !!liveSpeakerPid && pid === liveSpeakerPid;
    el.style.setProperty('--glow', ROLE_COLOR[role] || '#f2c14e');
    el.classList.toggle('speaking', active);
    el.classList.toggle('dim', !!liveSpeakerPid && !active);
    el.classList.toggle('mine', active && pid === MY.playerId);
    bindCharacterFallback(el);
    // Karakteranimáció: regisztrálás és a beszélő kijelölése.
    if (pid) {
      liveKeys.add(pid);
      charAnim.init(el, pid, role);
      charAnim.setSpeaking(pid, pid === liveSpeakerPid);
    }
  });
  
  $$('#stagePlates .stage-plate').forEach(el=>el.classList.toggle('speaking',el.dataset.pid===liveSpeakerPid));
  scheduleSceneLayout();
  // A színpadról lekerült / rejtett karakterek animációja megáll.
  charAnim.prune(liveKeys);

  // Bírói üzenet közben a bíró bólogat.
  if (judgeBubbleVisible()) charAnim.judgeSpeak(2500);

  // Mobil: a beszélő neve a színpad alján egy sávban.
  const strip = $('#stageSpeaker');
  if (strip) {
    const p = speakerPid ? playerById(speakerPid) : null;
    strip.textContent = (speakerRole && p)
      ? ((SP_LABEL[speakerRole] ? SP_LABEL[speakerRole] + ' — ' : '') + p.name)
      : '';
    strip.style.setProperty('--glow', speakerRole ? (ROLE_COLOR[speakerRole] || '#f2c14e') : '#f2c14e');
  }

  // Beszélőváltás: rövid ding + a szerep színű villanás a színpadon.
  const spKey = speakerRole ? (speakerRole + ':' + (speakerPid || '')) : '';
  if (stage.dataset.speaker !== undefined && stage.dataset.speaker !== spKey) {
    if (speakerRole) {
      SFX.ding();
      const f = $('#stageFlash');
      if (f) {
        f.style.background = 'radial-gradient(circle at 50% 62%, ' + (ROLE_COLOR[speakerRole] || '#f2c14e') + '33, transparent 65%)';
        f.classList.remove('on');
        void f.offsetWidth;
        f.classList.add('on');
      }
    }
  }
  stage.dataset.speaker = spKey;
}

// ============================================================
// BÍRÓI FIGYELŐ SÁV (csak a bíró látja – a szerver csak neki küldi)
// ============================================================

let jwCollapsed = true;
let jwLastNowText = '';
let jwKey = '';

// A fázis-panelből kikerült szerep-útmutatók egyetlen helye. A bíró füzete (BÍRÓI FIGYELŐ) végig megvan; a többi szerep rövid útmutatója a felkészülés elején
// magától kinyílik, utána összecsukható. Ugyanaz az információ nem jelenik meg a jelenet közepén is.
const ROLE_BRIEF = {
  judge:      { title: '⚖ BÍRÓI FIGYELŐ', sub: 'Ebben a körben te vagy a bíró', bullets: ['Figyeld a feleket.', 'Jegyezd meg a kihívásokat.', 'A kör végén te értékelsz.'], always: true },
  juror:      { title: 'ESKÜDT', sub: 'Kávészünet az esküdteknek', bullets: ['A felek most készülnek.', 'Figyeljetek a reakciókra.'], phases: ['prep'] },
  prosecutor: { title: 'ÜGYÉSZ', sub: 'Készülj a vádbeszédre', bullets: ['Ezekre építsd a vádbeszédet!', 'A kártyáidat a többiek nem látják.'], phases: ['prep'] },
  defendant:  { title: 'VÁDLOTT', sub: 'Készülj a védekezésre', bullets: ['Erre építsd a védekezésed!', 'A kártyáidat a többiek nem látják.'], phases: ['prep'] },
  defender:   { title: 'VÉDŐÜGYVÉD', sub: 'Készülj a védőbeszédre', bullets: ['Ezekkel erősítsd a védőbeszédedet!', 'A kártyáidat a többiek nem látják.'], phases: ['prep'] },
  witness:    { title: 'TANÚ', sub: 'Te vagy a meglepetés tanú', bullets: ['Ez alapján tegyél vallomást!', 'Te döntöd el, kinek segítesz…'], phases: ['prep', 'witness'] }
};
const BRIEF_HIDDEN_PHASES = ['lobby', 'game_over', 'round_results', 'verdict'];

function renderJudgeWatchBar() {
  const bar = $('#judgeWatchBar');
  if (!bar) return;
  const role = myRole();
  const brief = ROLE_BRIEF[role];
  const watch = Array.isArray(S.judgeWatch) ? S.judgeWatch : [];
  const show = !!brief && !BRIEF_HIDDEN_PHASES.includes(S.phase) && (brief.always || (brief.phases || []).includes(S.phase));
  if (!show && !watch.length) {
    bar.classList.add('hidden');
    jwLastNowText = '';
    return;
  }
  // új útmutató-kulcs (szerep + fázis): a nem-bírónak a felkészülésnél nyitva, egyébként összecsukva indul
  const key = role + ':' + S.phase + ':' + (S.caseNo || '');
  if (key !== jwKey) { jwKey = key; jwCollapsed = !(brief && !brief.always && S.phase === 'prep' && matchMedia('(min-width:1200px)').matches); } /* keskenyebb képernyőn a füzet nyitva eltakarná az ügyész arcát */
  // Új "most figyeld" kihívásnál a jelzés látszik (a füzet összecsukva marad).
  if (S.watchNow && S.watchNow.text !== jwLastNowText) { jwLastNowText = S.watchNow.text; jwCollapsed = true; }
  const notes = S.judgeNotes || {};
  const iAmJudge = !!S.currentJudgeId && S.currentJudgeId === MY.playerId;
  const caret = jwCollapsed ? '▸' : '▾';
  const title = brief ? brief.title : '⚖ BÍRÓI FIGYELŐ';
  let html = '<button class="jw-head" id="jwHead" type="button" aria-expanded="' + String(!jwCollapsed) + '" aria-controls="jwBody">' +
    '<span class="jw-label">' + escapeHtml(title) + (watch.length ? ' (' + watch.length + ')' : '') + '</span><span class="jw-caret">' + caret + '</span></button>';
  if (S.watchNow) {
    const col = SPEAKER_OF[S.phase] ? ROLE_COLOR[SPEAKER_OF[S.phase]] : '#f2c14e';
    html += '<span class="jw-now" style="--role:' + col + '">Most figyeld: <b>„' + escapeHtml(S.watchNow.text) + '”</b>' +
      (S.watchNow.difficulty ? ' <i class="jw-hard">NEHEZÍTÉS</i>' : '') +
      '<button class="jw-note' + (notes[S.watchNow.who] ? ' on' : '') + '" data-jnote="' + S.watchNow.who + '">Észrevettem ✓</button></span>';
  }
  html += '<div class="jw-body' + (jwCollapsed ? ' collapsed' : '') + '" id="jwBody">';
  if (brief) {
    html += '<div class="jw-sub">' + escapeHtml(iAmJudge && brief.always ? 'EBBEN A KÖRBEN TE VAGY A BÍRÓ' : brief.sub.toUpperCase()) + '</div>' +
      '<ul class="jw-brief">' + brief.bullets.map((b) => '<li>' + escapeHtml(b) + '</li>').join('') + '</ul>';
  }
  if (watch.length) {
    html += '<div class="jw-list">' + watch.map((c) =>
      '<span class="jw-item' + (notes[c.who] ? ' noted' : '') + '"><b>' + escapeHtml(c.name) + '</b> (' + WHO_LABEL[c.who] + '): ' +
      escapeHtml(c.text) + (c.difficulty ? ' <i class="jw-hard">NEHEZÍTÉS</i>' : '') + '</span>').join('') + '</div>';
  }
  html += '</div>';
  bar.innerHTML = html;
  bar.classList.remove('hidden');
  bar.classList.toggle('collapsed', jwCollapsed);
  const head = $('#jwHead');
  if (head) head.addEventListener('click', () => { jwCollapsed = !jwCollapsed; renderJudgeWatchBar(); });
  bar.querySelectorAll('[data-jnote]').forEach((b) => {
    b.addEventListener('click', () => socket.emit('judge_note', { who: b.dataset.jnote }));
  });
}

// ============================================================
// PONTTÁBLA-OLDALSÁV (desktop: jobb oldalt, mobil: felcsúszó)
// ============================================================

function renderSidebar() {
  const rowsEl = $('#sbRows');
  if (!rowsEl || !S.players) return;
  const roleOf = (p) => {
    if (p.id === S.prosecutorId) return 'prosecutor';
    if (p.id === S.defendantId) return 'defendant';
    if (p.id === S.defenderId) return 'defender';
    if (S.witnessId && p.id === S.witnessId) return 'witness';
    if (S.currentJudgeId && p.id === S.currentJudgeId) return 'judge';
    return 'juror';
  };
  const isHostView = S.hostId === MY.playerId;
  // A kirúgott játékos eltűnik a ponttábláról (a lobbyban a plakátja leesik).
  const sorted = S.players.slice().filter((p) => !p.kickedOut)
    .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));

  // FLIP: a sorok átrendeződése animáltan történjen.
  const oldRects = {};
  rowsEl.querySelectorAll('.sb-row').forEach((el) => {
    oldRects[el.dataset.pid] = el.getBoundingClientRect().top;
  });

  const html = sorted.map((p, i) => {
    const role = roleOf(p);
    const prev = prevScores[p.id];
    const delta = (prev !== undefined && p.score !== prev) ? p.score - prev : 0;
    prevScores[p.id] = p.score;
    const isJudge = role === 'judge';
    const hostIcon = p.isHost ? '<span class="sb-host" title="A tárgyalás vezetője (beállítások)">👑</span>' : '';
    const offBadge = p.connected ? '' :
      '<span class="sb-off-time" data-gone="' + (p.goneSince || Date.now()) + '">LECSATLAKOZOTT</span>';
    const kickBtn = (isHostView && p.id !== MY.playerId)
      ? '<button class="sb-kick' + (p.connected ? '' : ' urgent') + '" data-kickpid="' + p.id + '" data-kickname="' + escapeHtml(p.name) + '" title="Kirúgás a szobából">KIRÚG</button>'
      : '';
    // A bolt-tárgyak / legenda-keret a ponttáblán is látszanak: keret a soron, névhatás a néven.
    const cos = !p.isBot && p.profile ? p.profile.cosm : null;
    return '<div class="sb-row' + (p.id === MY.playerId ? ' me' : '') + (delta > 0 ? ' flash' : '') + (isJudge ? ' is-judge' : '') +
      (p.connected ? '' : ' is-off') + cosmeticClasses(cos && { frame: cos.frame, nameFx: cos.nameFx }) + '" data-pid="' + p.id + '">' +
      '<span class="sb-rank">' + (i + 1) + '</span>' +
      '<span class="sb-av">' + avatarEmoji(p.avatar) + '</span>' +
      '<span class="sb-mid">' +
        '<span class="sb-name">' + escapeHtml(p.name) + hostIcon + offBadge + '</span>' +
        '<span class="sb-sub"><span class="sb-role" style="--role:' + roleColorOf(role) + '">' + roleLabel(role) + '</span>' +
        (isJudge ? '<span class="sb-judge-hammer" title="Ebben a körben ő a bíró">🔨</span>' : '') + '</span>' +
      '</span>' +
      '<span class="sb-score">' + p.score + '</span>' +
      kickBtn +
      (delta > 0 ? '<span class="sb-delta">+' + delta + '</span>' : '') +
      '</div>';
  }).join('');
  if (rowsEl.innerHTML !== html) rowsEl.innerHTML = html;
  updateGoneTimers();

  if (Object.keys(oldRects).length) {
    rowsEl.querySelectorAll('.sb-row').forEach((el) => {
      const oldTop = oldRects[el.dataset.pid];
      if (oldTop === undefined) return;
      const dy = oldTop - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 2 && el.animate && !charAnim.reducedMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.animate(
          [{ transform: 'translateY(' + dy + 'px)' }, { transform: 'translateY(0)' }],
          { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' }
        );
      }
    });
  }
}

$('#sbToggle').addEventListener('click', () => {
  $('#scoreSidebar').classList.toggle('open');
});

// ---- LECSATLAKOZOTT visszaszámláló (hány mp-je nincs bent) ----
function fmtGone(goneSince) {
  const s = Math.max(0, Math.floor(((Date.now() + serverOffset) - goneSince) / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function updateGoneTimers() {
  $$('.sb-off-time[data-gone]').forEach((el) => {
    el.textContent = 'LECSATLAKOZOTT · ' + fmtGone(+el.dataset.gone);
  });
}
let goneTimerInterval=null;
function startGoneTimers() {
  if(goneTimerInterval) return;
  goneTimerInterval=setInterval(()=>{
    if(S?.players.some(p=>!p.connected&&!p.kickedOut)) updateGoneTimers();
  },1000);
}

// ---- HÁZIGAZDAI KIRÚGÁS (ponttábla) ----
$('#sbRows').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-kickpid]');
  if (!btn) return;
  const ok = await confirmDialog('Biztosan kirúgod ' + btn.dataset.kickname + '-t?', 'KIRÚGÁS');
  if (ok) socket.emit('kick_player', { playerId: btn.dataset.kickpid });
});

// Beszédfázisok gombjai a tartalomba építve (nincs külön alsó sáv).
function inlineActions() {
  const role = myRole();
  if (S.phase === 'accusation') {
    // a "Felolvastam!" csak a kör bírójáé; ha a bíró nincs a teremben, a házigazdáé (a szerver ugyanígy dönt: game.js canReadAccusation)
    const judge = S.players.find((p) => p.id === S.currentJudgeId);
    const mine = S.currentJudgeId === MY.playerId || ((!judge || !judge.connected) && S.hostId === MY.playerId);
    if (mine) return '<div class="inline-actions"><button class="btn big green" id="iaAccRead">Felolvastam!</button></div>';
    return '<div class="inline-actions"><span class="acc-wait">⚖️ ' + (judge ? escapeHtml(judge.name) + ', a bíró' : 'A bíró') + ' felolvassa a vádat…</span></div>';
  }
  const speechPhases = {
    prosecution: { speaker: 'prosecutor', opps: ['defendant', 'defender'] },
    defense: { speaker: 'defendant', opps: ['prosecutor'] },
    defender: { speaker: 'defender', opps: ['prosecutor'] },
    witness: { speaker: 'witness', opps: [] },
    final_prosecution: { speaker: 'prosecutor', opps: ['defendant', 'defender'] },
    final_defense: { speaker: 'defendant', opps: ['prosecutor'] }
  };
  const sp = speechPhases[S.phase];
  if (sp) {
    if (role === sp.speaker) {
      return '<div class="inline-actions"><button class="btn big" id="iaDone">Végeztem</button></div>';
    }
    if (sp.opps.includes(role)) {
      return '<div class="inline-actions"><button class="btn big red" id="iaObject">TILTAKOZOM!</button></div>';
    }
    return askButtonHtml(); // esküdt-kérdés (ha a házigazda bekapcsolta)
  }
  return '';
}

// Esküdt-kérdés: a kérdezhető esküdt gombja a beszédfázisokban; a beküldés után csak egy jelzés.
function askButtonHtml() {
  const qi = S.questionInfo;
  if (!qi) return '';
  if (qi.canAsk) return '<div class="inline-actions"><button class="btn big ghost" id="iaAsk">❓ KÉRDÉST TESZEK FEL</button></div>';
  if (qi.asked) return '<div class="inline-actions"><span class="jq-sent">❓ A kérdésed beküldve – a zárószavak után hangzik el, ha kiválasztják.</span></div>';
  return '';
}

// Kérdés beküldése: kinek (ügyész / vádlott) + legfeljebb 100 karakter.
function openJuryAsk() {
  const qi = S.questionInfo;
  if (!qi || !qi.canAsk) return;
  let m = document.getElementById('juryAskModal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'juryAskModal';
    m.className = 'confirm-modal';
    m.innerHTML = '<div class="confirm-panel jq-panel" role="dialog" aria-modal="true" aria-labelledby="jqTitle">' +
      '<div class="confirm-stamp">❓</div><div class="confirm-text" id="jqTitle">KÉRDÉS A VÁDLOTTNAK VAGY AZ ÜGYÉSZNEK</div>' +
      '<div class="jq-to" role="radiogroup" aria-label="Kinek szól a kérdés?">' +
      '<label><input type="radio" name="jqTo" value="prosecutor" checked> <span id="jqToPros"></span></label>' +
      '<label><input type="radio" name="jqTo" value="defendant"> <span id="jqToDef"></span></label></div>' +
      '<input type="text" id="jqText" maxlength="100" autocomplete="off" placeholder="Rövid kérdés (legfeljebb 100 karakter)" aria-label="A kérdés szövege">' +
      '<div class="jq-count" id="jqCount" aria-live="polite">0 / 100</div><div class="jq-err" id="jqErr" role="alert"></div>' +
      '<div class="confirm-actions"><button class="btn big" id="jqSend">ELKÜLDÖM</button><button class="btn big ghost" id="jqCancel">MÉGSE</button></div></div>';
    document.body.appendChild(m);
  }
  const txt = m.querySelector('#jqText'), err = m.querySelector('#jqErr'), send = m.querySelector('#jqSend');
  m.querySelector('#jqToPros').textContent = 'AZ ÜGYÉSZNEK (' + nameOf(S.prosecutorId) + ')';
  m.querySelector('#jqToDef').textContent = 'A VÁDLOTTNAK (' + nameOf(S.defendantId) + ')';
  txt.value = ''; err.textContent = ''; m.querySelector('#jqCount').textContent = '0 / 100'; send.disabled = false;
  const close = () => { m.classList.remove('visible'); send.onclick = null; m.querySelector('#jqCancel').onclick = null; txt.oninput = null; txt.onkeydown = null; };
  txt.oninput = () => { m.querySelector('#jqCount').textContent = txt.value.length + ' / 100'; err.textContent = ''; };
  const submit = () => {
    const to = (m.querySelector('input[name="jqTo"]:checked') || {}).value;
    send.disabled = true;
    socket.timeout(5000).emit('jury_ask', { to, text: txt.value }, (e, res) => {
      send.disabled = false;
      if (e || !res) { err.textContent = 'Nem sikerült elküldeni, próbáld újra.'; return; }
      if (res.error) { err.textContent = res.error; return; }
      close();
      showToast('Kérdésed beküldve ✓');
    });
  };
  send.onclick = submit;
  txt.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); submit(); } else if (ev.key === 'Escape') close(); };
  m.querySelector('#jqCancel').onclick = close;
  m.classList.add('visible');
  txt.focus();
}
document.addEventListener('click', (ev) => {
  const t = ev.target && ev.target.closest ? ev.target.closest('#iaAsk, #jqDone') : null;
  if (!t) return;
  if (t.id === 'iaAsk') openJuryAsk();
  else socket.emit('jury_answer_done'); // a megszólított jelzi: válaszolt
});

function renderHeader() {
  $('#gameRound').textContent = S.phase === 'game_over'
    ? 'Végeredmény'
    : (S.round || 1) + '. tárgyalás / ' + S.totalRounds;
  const m = $('#btnMute');
  m.textContent = muted ? '🔇' : '🔊';
  $('#volume').value = volume;
  
  // Mozgás csökkentése kapcsoló felirata (a kapcsoló önmagát frissíti).
  updateReduceMotionBtn();
}

function renderRoleBanner() {
  const el = $('#roleBanner');
  const role = myRole();
  el.className = 'role-banner';
  const labels = {
    defendant: ['A TE FENÉKEDTŐL SZÓL A VÁD!', 'defendant'],
    prosecutor: ['TE VAGY AZ ÜGYÉSZ!', 'prosecutor'],
    defender: ['TE VAGY A VÉDŐÜGYVÉD!', 'defender'],
    witness: ['TE VAGY A MEGLEPETÉS TANÚ!', 'witness'],
    juror: ['TE ESKÜDT VAGY!', 'juror']
  };
  const phaseTitles = {
    lobby: ['Várakozás a tárgyalóteremben', 'neutral'],
    accusation: ['VÁDEMELÉS', 'neutral'],
    prep: ['FELKÉSZÜLÉS', 'neutral'],
    prosecution: ['AZ ÜGYÉSZ BESZÉL', 'prosecutor'],
    defense: ['A VÁDLOTT BESZÉL', 'defendant'],
    defender: ['A VÉDŐÜGYVÉD BESZÉL', 'defender'],
    witness: ['A MEGLEPETÉS TANÚ BESZÉL', 'witness'],
    final_prosecution: ['ZÁRÓSZÓ – AZ ÜGYÉSZ', 'prosecutor'],
    final_defense: ['ZÁRÓSZÓ – A VÁDLOTT', 'defendant'],
    jury_question: ['KERESZTKÉRDÉS', 'neutral'],
    objection: [(S.objectionData && S.objectionData.phase === 'defense') ? 'TILTAKOZÁS – VÉDEKEZÉS' : 'TILTAKOZÁS – DÖNTÉS', 'neutral'],
    verdict_vote: ['SZAVAZÁS!', 'neutral'],
    challenge_vote: ['KIHÍVÁS-ELLENŐRZÉS', 'neutral'],
    challenge_review: ['KIHÍVÁS-ELLENŐRZÉS', 'neutral'],
    verdict: ['ÍTÉLET', 'neutral'],
    round_results: ['KÖR VÉGE', 'neutral'],
    game_over: ['A TÁRGYALÁSOK VÉGE', 'neutral']
  };
  const [title, cls] = phaseTitles[S.phase] || ['…', 'neutral'];
  el.className = 'role-banner ' + cls;
  const speakerOfPhase = {
    prosecution: S.prosecutorId,
    defense: S.defendantId,
    defender: S.defenderId,
    witness: S.witnessId,
    final_prosecution: S.prosecutorId,
    final_defense: S.defendantId
  };
  const speakerId = S.phase === 'objection' ? (S.objectionData?.phase === 'defense' ? S.objectionData.speakerId : S.currentJudgeId) : speakerOfPhase[S.phase];
  // A kör elején (vádolvasás + felkészülés) mindenki látja, ki a kör bírója.
  const showJudgeLine = S.judgeName && (S.phase === 'accusation' || S.phase === 'prep');
  const judgeLine = showJudgeLine
    ? '<div class="rb-judge"><span class="rb-judge-chip" style="--role:var(--gold)">BÍRÓ</span>' +
      '<span class="rb-judge-hammer">🔨</span>Ebben a körben <b>' + escapeHtml(S.judgeName) + '</b> a bíró</div>'
    : '';
  // A HUD alcíme és a hátralévő idő: a szöveg a court.js egyetlen fázis-leképezéséből, az idő a szerver által adott lejáratból (phaseEndsAt).
  const ui = window.kbCourt ? window.kbCourt.phaseUi(S.phase, { objection: S.objectionData ? { phase: S.objectionData.phase } : null }) : null;
  const endsAt = hudEndsAt();
  el.innerHTML = '<div class="rb-title">' + title + '</div>' +
    (speakerId ? '<div class="rb-speaker"><span class="rb-avatar">' + avatarEmoji(avatarOf(speakerId)) + '</span>' +
      escapeHtml(nameOf(speakerId)) + '</div>' : '') +
    (ui && ui.sub ? '<div class="rb-sub">' + escapeHtml(ui.sub) + '</div>' : '') +
    (endsAt ? '<div class="rb-time" id="rbTime" role="timer" aria-label="Hátralévő idő">' + fmtTime(Math.max(0, endsAt - (Date.now() + serverOffset))) + '</div>' : '') + judgeLine;
}
const HUD_TIMED = ['prosecution', 'defense', 'defender', 'witness', 'final_prosecution', 'final_defense', 'jury_question', 'prep', 'verdict_vote', 'challenge_vote'];

// A HUD-ban mutatott lejárat (a SZERVER ideje): időzített fázisokban a phaseEndsAt, a tiltakozásnál a megfelelő szakasz lejárata. Más fázisban 0 (nincs idő).
function hudEndsAt() {
  if (!S) return 0;
  if (S.phase === 'objection') { const od = S.objectionData || {}; return od.phase === 'defense' ? (od.defenderEndsAt || 0) : od.phase === 'judge' ? (od.judgeEndsAt || 0) : 0; }
  return HUD_TIMED.includes(S.phase) ? (S.phaseEndsAt || 0) : 0;
}

function startTimerLoop() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const countdown = $('#autoCountdown');
    if (countdown && S?.autoAdvance) countdown.textContent = countdown.dataset.label + ': ' + Math.max(0, Math.ceil((S.autoAdvance.endsAt - Date.now() - serverOffset) / 1000));
    const endsAt = hudEndsAt();
    if (!endsAt) return;
    const rem = Math.max(0, endsAt - (Date.now() + serverOffset));
    // HUD-idő: figyelmeztetés 10 mp-től (sárga), 5 mp-től (piros, lüktet); az utolsó 3 mp-ben a nagy 3-2-1 (court.js). Csak a szerver idejét mutatja.
    const hud = $('#rbTime');
    if (hud) {
      hud.textContent = fmtTime(rem);
      const left = Math.ceil(rem / 1000);
      hud.className = 'rb-time' + (left <= 5 ? ' danger' : left <= 10 ? ' warn' : '');
    }
    if (window.kbCourt) window.kbCourt.tick(rem, S.phase);
  }, 250);
}

function autoCountdownHtml() {
  if (!S.autoAdvance) return S.phase === 'game_over' && S.autoStopped ? '<p class="next-step">Az automatikus új játék megállítva.</p>' : '';
  const kind=S.autoAdvance.kind;
  const label=kind==='new_game' ? 'Új játék' : kind==='verdict' ? 'Következő lépés' : S.roundResults?.hasNextRound===false ? 'Végeredmény' : 'Következő tárgyalás';
  const seconds=Math.max(0,Math.ceil((S.autoAdvance.endsAt-Date.now()-serverOffset)/1000));
  return '<div class="auto-countdown" id="autoCountdown" data-label="'+label+'">'+label+': '+seconds+'</div>';
}

function revealedCardsHtml() {
  const c = S.revealedCards;
  if (!c) return '';
  const items = ['ALIBI: ' + c.alibi, ...c.evidence.map(x=>'BIZONYÍTÉK: '+x), ...c.tricks.map(x=>'TRÜKK: '+x)];
  if (c.witnessCard) items.push('TANÚ: ' + c.witnessCard);
  items.push(...c.challenges.map(x=>'KIHÍVÁS: ' + nameOf(x.id) + ' – ' + x.text));
  return '<details class="revealed-cards"><summary>🎴 AZ ÖSSZES KÁRTYA FELFEDÉSE</summary><div class="revealed-panel">' + items.map(x=>'<p>' + escapeHtml(x) + '</p>').join('') + '</div></details>';
}

// A kör vádjának értékelése (😂 / 👎): névtelen kártya-visszajelzés az üzemeltetőnek, pontot nem ad. Csak a beépített témák vádjainál van (S.accFun).
function accFunHtml() {
  const f = S.accFun;
  if (!f) return '';
  const btn = (up, emoji, n, label) => '<button type="button" class="btn small acc-fun' + (f.mine === up ? (up ? ' green' : ' red') : '') + '" data-acc="' + (up ? '1' : '0') + '" aria-pressed="' + (f.mine === up) + '" aria-label="' + label + '" title="' + label + '"' + (f.canVote ? '' : ' disabled') + '>' + emoji + ' <b>' + n + '</b></button>';
  return '<div class="acc-fun-row" role="group" aria-label="Vicces volt a kör vádja? (pontot nem ad)"><span class="acc-fun-q">Vicces volt a vád?</span>' +
    btn(true, '😂', f.yes, 'Vicces volt a vád') + btn(false, '👎', f.no, 'Nem volt vicces a vád') + '</div>';
}
document.addEventListener('click', (ev) => {
  const b = ev.target && ev.target.closest ? ev.target.closest('.acc-fun') : null;
  if (!b || b.disabled || !S || !S.accFun) return;
  const up = b.dataset.acc === '1';
  socket.emit('acc_fun_vote', { up: S.accFun.mine === up ? null : up }); // ugyanarra újra kattintva visszavonja
});

let vdOpen = false; // az ítélet-részletek lenyitva maradnak a state-frissítések közt
let cvIdx = 0, cvCase = '', cvAdvance = false; // eskütt-mód: melyik kihívás látszik; az új ügynél az elsőre áll

// Hosszú szöveg a kompakt sávokban (ítélet-mondat, kihívás): 3 sorra vágva; ha vágódott, koppintásra / kattintásra / Enterre teljesen kinyílik (nem csak hoverre:
// mobilon nincs hover), újabb koppintásra összecsukódik. A kinyitott állapot megmarad a state-frissítések közt.
const clampOpen = {};
function bindClamp(root) {
  root.querySelectorAll('[data-clamp]').forEach((e) => {
    const key = e.dataset.clamp, wasOpen = !!clampOpen[key];
    e.classList.remove('open');
    const clipped = e.scrollHeight > e.clientHeight + 1;
    e.classList.toggle('is-clamped', clipped);
    if (!clipped) { clampOpen[key] = false; e.removeAttribute('role'); e.removeAttribute('tabindex'); e.removeAttribute('aria-expanded'); return; }
    e.setAttribute('role', 'button'); e.tabIndex = 0;
    const set = (open) => { clampOpen[key] = open; e.classList.toggle('open', open); e.setAttribute('aria-expanded', open ? 'true' : 'false'); e.setAttribute('aria-label', (open ? 'Összecsukás: ' : 'Teljes szöveg megnyitása: ') + e.textContent); };
    set(wasOpen);
    e.addEventListener('click', () => set(!e.classList.contains('open')));
    e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); set(!e.classList.contains('open')); } });
  });
}
function renderPhaseContent() {
  const el = $('#phaseContent');
  const role = myRole();
  stopDrumroll();
  let html = '';

  switch (S.phase) {
    case 'accusation': {
      // A kör módja egy kis címkével (melyik pakliból jön minden kártya).
      html = '<p class="next-step">'+(role==='defendant'?'Olvasd fel hangosan a vádat a Discordon!':'Valaki olvassa fel a vádat a Discordon!')+'</p>'+inlineActions();
      break;
    }
    case 'prep': {
      // Felkészülés: az idő a felső fázis-sávban, a kártyák a KÁRTYÁIM-ban, a szerep-útmutató a bal felső füzetben – a jelenet közepe szabad (nincs panel).
      html = '';
      break;
    }
    case 'prosecution':
    case 'defense':
    case 'defender':
    case 'witness':
    case 'final_prosecution':
    case 'final_defense': {
      // Beszédfázis: a cím, a beszélő és az idő a felső sávban; itt csak a saját gombom (VÉGEZTEM / TILTAKOZOM) látszik, ha van.
      html = inlineActions();
      break;
    }
    case 'jury_question': {
      // KERESZTKÉRDÉS: a kiválasztott esküdt-kérdések (legfeljebb 2); a megszólított élőszóban válaszol, és "VÁLASZOLTAM"-mal jelzi.
      const jq = S.juryQuestion || { picks: [] };
      html = '<div class="jq-box"><div class="jq-title">KERESZTKÉRDÉS</div>' + jq.picks.map((p) =>
        '<div class="jq-item' + (p.done ? ' done' : '') + '"><div class="jq-ask"><b>' + escapeHtml(p.askerName) + '</b> kérdezi ' + (p.to === 'prosecutor' ? 'az ügyészt' : 'a vádlottat') + ' (<b>' + escapeHtml(p.targetName) + '</b>):</div>' +
        '<div class="jq-text">„' + escapeHtml(p.text) + '”</div>' + (p.done ? '<span class="jq-done">✓ válaszolt</span>' : '') + '</div>').join('') +
        (jq.canAnswer ? '<button class="btn big green" id="jqDone">VÁLASZOLTAM ✓</button>' : '<p class="next-step">Válaszoljatok a Discordon!</p>') + '</div>';
      break;
    }
    case 'verdict_vote': {
      const v = S.verdictVote || {};
      if (v.canVote) {
        // Leadott szavazat kiemelve (pipa + glow), a másik halványítva.
        const voted = v.myVote === 'guilty' || v.myVote === 'not_guilty';
        html = '<div class="vote-buttons">' +
          '<button class="vote-btn guilty ' + (v.myVote === 'guilty' ? 'chosen' : '') + (voted && v.myVote !== 'guilty' ? ' faded' : '') + '" id="voteGuilty" ' + (voted ? 'disabled' : '') + '>BŰNÖS</button>' +
          '<button class="vote-btn not-guilty ' + (v.myVote === 'not_guilty' ? 'chosen' : '') + (voted && v.myVote !== 'not_guilty' ? ' faded' : '') + '" id="voteNotGuilty" ' + (voted ? 'disabled' : '') + '>ÁRTATLAN</button>' +
          '</div>';
      } else {
        html = '<div class="drumroll">DOBPERGÉS…</div>' + (role === 'defendant' ? '<p class="next-step">Most derül ki, meggyőzött-e a védekezésed…</p>' : '');
      }
      if (typeof v.votedCount === 'number') {
        html += '<div class="vote-status">Szavazatok: ' + v.votedCount + ' / ' + v.voterCount + '</div>';
      }
      break;
    }
    case 'objection': {
      // TILTAKOZOM! - a bíró döntési fázisa
      const od = S.objectionData || {};
      // Ha nincs merkez, elavul (a szerver újból küldi a state-et)
      if (!od.objectorName) { html = '<p>…</p>'; break; }

      const speakerIsPros = (S.phase === 'objection' && od.kind && (od.kind === 'prosecution' || od.kind === 'final_prosecution'));
      const speakerName = escapeHtml(od.speakerName || nameOf(od.speakerId));
      const objectorName = escapeHtml(od.objectorName || '?');
      const judgeName = escapeHtml(od.judgeName || S.judgeName || '?');

      // Fázis: védekezés / döntés / eredmény
      if (od.phase === 'defense') {
        // B) Védekezés: a beszélő 20 mp-öt kap
        const remaining = Math.max(0, od.defenderEndsAt - (Date.now() + serverOffset));
        html = '<div class="objection-phase">' +
          '<div class="objection-phase-sub">' + objectorName + ' (' + (speakerIsPros ? 'VÁDLOTT' : 'VÉDŐ') + ') tiltakozik ' + speakerName + '-on (' + (speakerIsPros ? 'ÜGYÉSZ' : 'VÁDLOTT') + ')</div>' +
          '<div class="objection-instruction">' + speakerName + ', 20 másodperced van, hogy megvédjed magad a Discordon!</div>' +
          (od.speakerId === MY.playerId ? '<button class="btn big green" id="iaDone">VÉGEZTEM ✓</button>' : '') +
          '</div>';
      } else if (od.phase === 'judge') {
        hideObjectionOverlay(); // a döntési szakaszban semmi nem takarhatja a gombokat
        // C) Döntés: a bíró dönt
        const remaining = Math.max(0, od.judgeEndsAt - (Date.now() + serverOffset));
        const iAmJudge = S.currentJudgeId === MY.playerId;
        html = '<div class="objection-phase">' +
          '<div class="objection-phase-sub">A bíró döntsön: jogos volt-e ' + objectorName + '-nak tiltakozni?</div>';
        if (iAmJudge) {
          html += '<div class="objection-rule">JOGOS: +30 mp a tiltakozónak a következő beszédéhez · NEM JOGOS: −30% a tiltakozó következő beszédéből</div>' +
            '<div class="objection-buttons">' +
            '<button class="btn big green" id="objAccept">JOGOS ✓</button>' +
            '<button class="btn big red" id="objReject">NEM JOGOS ✗</button>' +
            '</div>';
        } else {
          html += '<div class="objection-waiting">⏳ <b>' + judgeName + '</b> a bíró alkalmazza a kalapácsot…</div>';
        }
        html += '</div>';
      } else if (od.phase === 'result') {
        // D) Eredmény
        const accepted = od.accepted;
        html = '<div class="objection-phase">' +
          '<div class="objection-result' + (accepted ? ' accepted' : ' rejected') + '">' + (accepted ? 'JOGOS!' : 'NEM JOGOS!') + '</div>' +
          '<div class="objection-phase-sub">' + (accepted
            ? objectorName + ' +30 mp-et kap a következő beszédéhez'
            : objectorName + ' elveszíti a következő beszédének 30%-át') + '</div>' +
          '</div>';
      }
      break;
    }
    case 'challenge_review': {
      // KIHÍVÁS-ELLENŐRZÉS: a bíró dönt kártyánként; a többiek csak szórakoznak. EGY kompakt sáv a jelenet alján (nem fed karaktert): a nagy kihívás-kártyát a
      // court.js csak 2 mp-ig mutatta, aztán eltűnt – itt nincs második, teljes méretű kihívás-felület.
      const rev = S.challengeReview || { challenges: [] };
      const ch = rev.challenges[rev.current] || rev.challenges[0];
      if (!ch) { html = '<div class="drumroll">Nincs kihívás…</div>'; break; }
      const col = { prosecutor: ROLE_COLOR.prosecutor, defendant: ROLE_COLOR.defendant, defender: ROLE_COLOR.defender }[ch.who] || '#f2c14e';
      const myFun = (myFunVotes[ch.who] !== undefined);
      html = '<div class="rv-strip" style="--role:' + col + '">' +
        '<div class="rv-main"><span class="rv-count">KIHÍVÁS ' + (rev.current + 1) + ' / ' + rev.total + (ch.difficulty ? ' · NEHEZÍTÉS (dupla pont)' : '') + '</span>' +
        '<span class="rv-who"><b>' + escapeHtml(ch.name) + '</b> · ' + (WHO_LABEL[ch.who] || '') + '</span>' +
        '<span class="rv-text" data-clamp="rv" title="' + escapeHtml(ch.text) + '">„' + escapeHtml(ch.text) + '”</span>' +
        (ch.noted ? '<span class="rv-noted">✔ A bíró beszéd közben jelölte</span>' : '') + '</div>' +
        '<div class="rv-actions">' +
        (ch.iAmJudge && !ch.judged
          ? '<span class="rv-decide"><button class="btn green" id="rvDone">✓ SIKERÜLT</button><button class="btn red" id="rvFail">✕ NEM SIKERÜLT</button></span>'
          : ch.judged
            ? '<span class="rv-result ' + (ch.done ? 'ok' : 'no') + '">' + (ch.done ? 'SIKERÜLT ✓ (+' + (ch.difficulty ? 4 : 2) + ' pont)' : 'NEM SIKERÜLT ✕') + '</span>'
            : '<span class="rv-wait" title="20 mp után automatikusan „nem sikerült”">⏳ ' + escapeHtml(ch.judgeName) + ' bíró dönt…</span>') +
        '<span class="rv-fun" role="group" aria-label="Szórakozás – pontot nem ad"><span class="rv-fun-label">SZÓRAKOZÁS</span>' +
        '<button class="btn small' + (myFun && myFunVotes[ch.who] === true ? ' green' : '') + '" data-fun="1" ' + (myFun ? 'disabled' : '') + ' aria-label="Vicces volt (pontot nem ad)">😂</button>' +
        '<button class="btn small' + (myFun && myFunVotes[ch.who] === false ? ' red' : '') + '" data-fun="0" ' + (myFun ? 'disabled' : '') + ' aria-label="Nem volt vicces (pontot nem ad)">👎</button>' +
        '<span class="fun-counts">😂 ' + ch.funYes + ' · 👎 ' + ch.funNo + '</span></span></div></div>';
      break;
    }
    case 'challenge_vote': {
      // ESKÜDT-MÓD: a kihívásokról (legfeljebb 3: ügyész, vádlott, védő) az esküdtek szavaznak. Egyszerre EGY kihívás látszik (kompakt sáv), sorszám-gombokkal
      // lehet lapozni; a szavazott kihívás ✓ jelet kap, a szavazás után a következő még nem szavazottra ugrunk. Egy kihívásról a szerver szerint egyszer lehet szavazni.
      const cv = S.challengeVote || {};
      const list = cv.challenges || [];
      if (cvCase !== (S.caseNo || '')) { cvCase = S.caseNo || ''; cvIdx = 0; cvAdvance = false; }
      const mineOf = (c) => (cv.myVotes ? cv.myVotes[c.who] : undefined);
      if (cvAdvance) { cvAdvance = false; const nxt = list.findIndex((c) => mineOf(c) === undefined); if (nxt >= 0) cvIdx = nxt; }
      cvIdx = Math.max(0, Math.min(cvIdx, list.length - 1));
      const cur = list[cvIdx];
      if (!cur) { html = '<div class="drumroll">Nincs kihívás…</div>'; break; }
      const whoLabel = { prosecutor: 'Az ügyész', defendant: 'A vádlott', defender: 'A védőügyvéd' };
      const roleCol = { prosecutor: ROLE_COLOR.prosecutor, defendant: ROLE_COLOR.defendant, defender: ROLE_COLOR.defender }[cur.who] || '#f2c14e';
      const minCount = list.length ? Math.min(...list.map((c) => (cv.counts || {})[c.who] || 0)) : 0;
      const chips = list.length > 1 ? '<span class="cv-chips" role="group" aria-label="Kihívások">' + list.map((c, i) => {
        const voted = cv.canVote && mineOf(c) !== undefined;
        return '<button type="button" class="cv-chip' + (i === cvIdx ? ' on' : '') + (voted ? ' done' : '') + '" data-cvi="' + i + '" aria-current="' + (i === cvIdx ? 'true' : 'false') + '" aria-label="' +
          (i + 1) + '. kihívás' + (voted ? ', már szavaztál' : '') + '">' + (i + 1) + (voted ? ' ✓' : '') + '</button>';
      }).join('') + '</span>' : '';
      const mine = mineOf(cur);
      const cvCls = (yes) => ' cv-btn' + (mine === yes ? ' chosen' : '') + (mine !== undefined && mine !== yes ? ' faded' : '');
      const buttons = cv.canVote
        ? '<span class="cv-btns"><button class="btn green' + cvCls(true) + '" id="cv' + cvIdx + 'Yes" data-who="' + cur.who + '" data-done="1" aria-pressed="' + (mine === true) + '"' + (mine !== undefined ? ' disabled' : '') + '>IGEN</button>' +
          '<button class="btn red' + cvCls(false) + '" id="cv' + cvIdx + 'No" data-who="' + cur.who + '" data-done="0" aria-pressed="' + (mine === false) + '"' + (mine !== undefined ? ' disabled' : '') + '>NEM</button></span>'
        : '<span class="rv-wait">Az esküdtek döntenek…</span>';
      html = '<div class="cv-strip" style="--role:' + roleCol + '">' +
        '<div class="cv-top">' + chips + '<span class="cv-who"><b>' + whoLabel[cur.who] + ' kihívása</b>' + (cur.difficulty ? ' · NEHEZÍTÉS (dupla pont)' : '') + '</span>' +
        (cv.voterCount ? '<span class="vote-status">Szavazatok: ' + minCount + ' / ' + cv.voterCount + '</span>' : '') + '</div>' +
        '<div class="cv-main"><span class="cv-text" data-clamp="cv" title="' + escapeHtml(cur.text) + '">„' + escapeHtml(cur.text) + '”</span>' + buttons + '</div></div>';
      break;
    }
    case 'verdict': {
      const v = S.verdict || {};
      if (!v || v.guilty === undefined) { html = '<div class="drumroll">A BÍRÓSÁG GONDOLKOZIK…</div>'; break; }
      // Az ítéletet a court.js pecsét-kártyája hirdette ki; itt a tartós rész: ítélet-szó, a mondat, a gombok, a részletek (szavazatok, kihívások) lenyithatók.
      const votes = '<div class="vote-list">' + (v.votes || []).map((vv) =>
        '<span class="vote-chip ' + (vv.verdict || '') + (vv.jurorPoint ? ' point-gain' : '') + '">' + avatarEmoji(avatarOf(vv.voterId)) + ' ' +
        escapeHtml(vv.voterName) + ': ' + (vv.verdict === 'guilty' ? 'BŰNÖS' : vv.verdict === 'not_guilty' ? 'ÁRTATLAN' : '—') +
        (vv.jurorPoint ? '<b class="juror-plus">+1</b>' : '') + '</span>'
      ).join('') + '</div>';
      const results = Array.isArray(v.challengeResults) && v.challengeResults.length > 0
        ? '<div class="challenge-results">' + v.challengeResults.map((c) =>
          '<div class="cr"><b>' + (WHO_LABEL[c.who] || c.who) + '</b> kihívása: „' + escapeHtml(c.text) + '” – ' +
          '<span class="' + (c.done ? 'ok' : 'no') + '">' + (c.done ? 'TELJESÍTETTE ✔ (+' + c.points + ' pont)' : 'NEM sikerült ✘') + '</span>' +
          (c.mode === 'judge' && c.judgeName ? ' <i>– bíró: ' + escapeHtml(c.judgeName) + '</i>' : ' (' + (c.yes || 0) + '/' + c.voterCount + ')') + '</div>'
        ).join('') + '</div>' : '';
      const details = '<details class="vd-details"' + (vdOpen ? ' open' : '') + '><summary>RÉSZLETEK ▾</summary><div class="vd-body">' + accFunHtml() + votes + results + '</div></details>';
      html = '<div class="vd-strip">' +
        '<span class="vd-word ' + (v.guilty ? 'guilty' : 'not-guilty') + '">' + (v.guilty ? 'BŰNÖS' : 'ÁRTATLAN') + '</span>' +
        '<div class="vd-mid"><div class="sentence-card" title="' + escapeHtml(v.sentence) + '">' + '<span class="sc-text" data-clamp="vd">' + escapeHtml(v.sentence) + '</span><span class="sentence-stamp">ÍTÉLET</span></div>' +
        (v.unanimous ? '<span class="favorite-note">EGYHANGÚ ÍTÉLET – bónusz pont!</span>' : '') + '</div>' +
        '<div class="vd-actions"><button class="btn" id="btnProceed" ' + (S.hostId === MY.playerId ? '' : 'disabled') + '>Tovább</button>' +
        '<span class="vd-small"><button class="btn small ghost" id="btnRecord">Jegyzőkönyv</button>' + details + '</span></div></div>';
      const flashKey = 'v:' + (S.caseNo || '') + ':' + (S.round || '') + ':' + (v.guilty ? 'g' : 'a');
      if (lastVerdictFlash !== flashKey) {
        lastVerdictFlash = flashKey;
        html += '<div class="verdict-flash ' + (v.guilty ? 'flash-red' : 'flash-green') + '"></div>';
      }
      break;
    }
    case 'round_results': {
      // KÖR VÉGE: ki nyert pontot, mennyit és miért (a szerver pont-eseményeiből: S.scoreEvents), az aktuális állás, a vezető kiemelve; az összpont felpörög.
      // A "+N" és az okok CSAK a szerver eseményeiből jönnek (nincs kitalált szabály). A belépő / felpörgetés körönként egyszer játszódik le (nem minden state-nél).
      const r = S.roundResults || {};
      const gains = {}, why = {};
      for (const e of (S.scoreEvents || [])) {
        gains[e.pid] = (gains[e.pid] || 0) + e.points;
        (why[e.pid] = why[e.pid] || []).push(e.kind);
      }
      const scores = r.scores || [];
      const topScore = scores.reduce((m, p) => Math.max(m, p.score), 0);
      const rrKey = (S.caseNo || '') + '|' + (S.round || '');
      const animate = rrAnimatedKey !== rrKey;
      const reasonOf = (kind) => ((window.kbCourt && window.kbCourt.SCORE_REASON) || {})[kind] || '';
      html = '<div class="results-scroll rr' + (animate ? ' rr-anim' : '') + '">';
      html += '<div class="rr-head"><span class="rr-kicker">KÖR VÉGE</span><span class="rr-sub">' + (S.round || 1) + '. tárgyalás eredménye</span></div>';
      if (r.favorite) {
        html += '<div class="favorite-note">Közönségkedvenc: ' + escapeHtml(r.favorite.name) + ' (' + r.favorite.laughs + ' nevetés) – bónusz pont!</div>';
      }
      html += accFunHtml();
      html += revealedCardsHtml();
      html += '<div class="rr-board score-table compact">' + scores.map((p, i) => {
        const gain = gains[p.id] || 0, leader = topScore > 0 && p.score === topScore;
        const reasons = [...new Set((why[p.id] || []).map(reasonOf).filter(Boolean))].slice(0, 2).join(' · ');
        return '<div class="rr-row score-row' + (p.id === MY.playerId ? ' me' : '') + (leader ? ' leader' : '') + (gain ? ' gained' : '') + '" style="--i:' + i + '" data-pid="' + escapeHtml(p.id) + '">' +
          '<span class="rr-rank">' + (i + 1) + '.</span><span class="rr-av">' + portraitHtml(p.avatar) + '</span>' +
          '<span class="rr-who"><b>' + escapeHtml(p.name) + '</b>' + (reasons ? '<small>' + escapeHtml(reasons) + '</small>' : '') + '</span>' +
          (gain ? '<span class="rr-gain">+' + gain + '</span>' : '') +
          '<span class="rr-sum"><span class="rr-total" data-from="' + (p.score - gain) + '" data-to="' + p.score + '">' + (animate ? p.score - gain : p.score) + '</span> <small>pont</small></span>' +
          (leader ? '<span class="rr-crown" title="Az élen" aria-label="Az élen">👑</span>' : '') + '</div>';
      }).join('') + '</div></div>';
      if (r.hasNextRound) {
        html += S.hostId === MY.playerId
          ? '<div class="fixed-actions"><button class="btn big" id="btnNextRound">KÖVETKEZŐ TÁRGYALÁS</button></div>'
          : '<p class="next-step">Várakozás, míg a házigazda elindítja a következő tárgyalást…</p>';
      } else {
        html += '<p class="next-step">Ez volt az utolsó tárgyalás – jön a végeredmény!</p>';
        if (S.hostId === MY.playerId) html += '<div class="fixed-actions"><button class="btn big" id="btnNextRound">VÉGEREDMÉNY</button></div>';
      }
      roundSummaryAnimate = animate ? rrKey : '';
      break;
    }
    case 'game_over': {
      const go = S.gameOver || { ranking: [], awards: {} };
      const rank = go.ranking || [];
      // GYŐZTES-PÓDIUM: az első három (2. – 1. – 3. elrendezésben) nagy avatárral, éremmel, ponttal és helyezéssel; a többiek kompakt sorokban. A díjak lent.
      // A 3 legjobb: arany (pulzáló) / ezüst / bronz glow a kártya körül (a .score-row.podium-* osztályok a teszteknek és a stílusnak is megvannak).
      const podium = ['gold', 'silver', 'bronze'];
      const place = (i) => (i + 1) + '. HELY';
      const card = (p, i) => '<div class="score-row gp gp' + (i + 1) + ' podium-' + podium[i] + (p.id === MY.playerId ? ' me' : '') + '" style="--i:' + i + '">' +
        '<span class="gp-medal" aria-hidden="true">' + ['🥇', '🥈', '🥉'][i] + '</span>' + (i === 0 ? '<span class="gp-crown" aria-hidden="true">👑</span>' : '') +
        '<span class="gp-av">' + portraitHtml(p.avatar) + '</span><b class="gp-name">' + escapeHtml(p.name) + '</b>' +
        '<span class="gp-score"><span class="pts">' + p.score + ' pont</span></span><span class="gp-place">' + place(i) + '</span></div>';
      html = '<div class="results-scroll go"><div class="go-podium">' + rank.slice(0, 3).map(card).join('') + '</div>';
      if (rank.length > 3) {
        html += '<div class="score-table compact go-rest">' + rank.slice(3).map((p, i) =>
          '<div class="score-row' + (p.id === MY.playerId ? ' me' : '') + '"><span>' + (i + 4) + '. ' + avatarEmoji(p.avatar) + ' ' + escapeHtml(p.name) + '</span><span class="pts">' + p.score + ' pont</span></div>'
        ).join('') + '</div>';
      }
      const a = go.awards || {};
      // Díjak CSAK a szerver által ténylegesen mért statisztikából (a szerver csak pozitív értéket ad; nincs kitalált díj). A mért érték is látszik.
      const AWARD_UNIT = { bestLawyer: 'pont', biggestCriminal: 'elítélés', audienceFavorite: 'nevetés', challengeChampion: 'kihívás',
        bestProsecutor: 'elítélt ügy', bestDefender: 'felmentés', sharpestJuror: 'jó ítélet' };
      const cards = Object.keys(AWARD_UNIT).filter((k) => a[k]).map((k) => ({ ...a[k], unit: AWARD_UNIT[k] }));
      if (cards.length) {
        html += '<div class="awards">' + cards.map((c) =>
          '<div class="award-card podium-gold"><span class="emoji">' + c.emoji + '</span>' +
          '<span class="award-name">' + escapeHtml(c.award) + '</span><span class="who">' + escapeHtml(c.name) + '</span>' +
          (Number.isFinite(c.value) ? '<span class="award-stat">' + c.value + ' ' + c.unit + '</span>' : '') + '</div>'
        ).join('') + '</div>';
      }
      // diszkrét, önkéntes támogatási sor (új lapon nyílik: a szoba és az automatikus új játék nem szakad meg; nincs felugró ablak)
      html += '<p class="go-support">❤️ Tetszett az est? <a href="/tamogatas" target="_blank" rel="noopener">Támogasd a Kamu Bíróságot</a> <small>– önkéntesen, játékbeli előny nélkül.</small></p>';
      html += '</div>'; // results-scroll vége
      html += '<div class="fixed-actions">';
      if (S.hostId === MY.playerId) {
        html += '<button class="btn big" id="btnNewGame">ÚJ TÁRGYALÁS</button><button class="btn small" id="btnLobbyAgain">LOBBI</button>';
        if (S.autoAdvance) html += '<button class="btn small ghost" id="btnStopAuto">MEGÁLLÍT</button>';
      }
      html += '<button class="btn small ghost" id="btnLeaveAfter">KILÉPÉS</button></div>';

      break;
    }
    default:
      html = '<p>…</p>';
  }
  html += autoCountdownHtml();
  // Üres panelt nem rajzolunk: a jelenet közepe és alja szabad marad (a kártyák a KÁRTYÁIM-ban, az idő a felső sávban, a szerep-útmutató a bal felső füzetben).
  $('#scenePanel').classList.toggle('is-empty', !html.trim());
  el.dataset.phase = S.phase;
  el.innerHTML = html;
  el.classList.toggle('enter', S.phase !== lastRenderedPhase);
  if (roundSummaryAnimate) { rrAnimatedKey = roundSummaryAnimate; roundSummaryAnimate = ''; runCountUp(el); }
  lastRenderedPhase = S.phase;
  updateJudgeBubble(JUDGE_LINES[S.phase] || '');

  // gomb-kötések
  const voteG = $('#voteGuilty');
  if (voteG) voteG.addEventListener('click', () => { SFX.vote(); socket.emit('vote_verdict', { verdict: 'guilty' }); });
  const voteNG = $('#voteNotGuilty');
  if (voteNG) voteNG.addEventListener('click', () => { SFX.vote(); socket.emit('vote_verdict', { verdict: 'not_guilty' }); });
  const accRead = $('#iaAccRead');
  if (accRead) accRead.addEventListener('click', () => socket.emit('accusation_read'));
  const iaDone = $('#iaDone');
  if (iaDone) iaDone.addEventListener('click', () => socket.emit(S.phase === 'objection' ? 'objection_defense_done' : 'done_speaking'));
  const iaObj = $('#iaObject');
  if (iaObj) iaObj.addEventListener('click', () => socket.emit('objection'));
  // TILTAKOZÁS: védekezés vége / bíró döntés
  const objAccept = $('#objAccept');
  if (objAccept) objAccept.addEventListener('click', () => socket.emit('objection_judge_decision', { accepted: true }));
  const objReject = $('#objReject');
  if (objReject) objReject.addEventListener('click', () => socket.emit('objection_judge_decision', { accepted: false }));
  // kihívás-ellenőrzés: a bíró döntése (a szerver ellenőrzi a személyazonosságát)
  const rvDone = $('#rvDone');
  if (rvDone) rvDone.addEventListener('click', () => {
    const rev = S.challengeReview || {};
    const ch = (rev.challenges || [])[rev.current];
    if (ch) socket.emit('challenge_decision', { who: ch.who, done: true });
  });
  const rvFail = $('#rvFail');
  if (rvFail) rvFail.addEventListener('click', () => {
    const rev = S.challengeReview || {};
    const ch = (rev.challenges || [])[rev.current];
    if (ch) socket.emit('challenge_decision', { who: ch.who, done: false });
  });
  el.querySelectorAll('[data-fun]').forEach((b) => {
    b.addEventListener('click', () => {
      const rev = S.challengeReview || {};
      const ch = (rev.challenges || [])[rev.current];
      if (ch) { myFunVotes[ch.who] = b.dataset.fun === '1'; socket.emit('challenge_fun_vote', { who: ch.who, done: myFunVotes[ch.who] }); renderPhaseContent(); }
    });
  });
  // (a kihívás-szavazásgombok a challenge_vote ágban kötődnek meg)
  el.querySelectorAll('[data-cvi]').forEach((b) => b.addEventListener('click', () => { cvIdx = +b.dataset.cvi; renderPhaseContent(); }));
  el.querySelectorAll('.cv-btn[data-who]').forEach((b) => b.addEventListener('click', () => { cvAdvance = true; socket.emit('vote_challenge', { who: b.dataset.who, done: b.dataset.done === '1' }); }));
  bindClamp(el);
  const vdEl = el.querySelector('.vd-details');
  if (vdEl) vdEl.addEventListener('toggle', () => { vdOpen = vdEl.open; });
  if (S.phase !== 'verdict') vdOpen = false;
  const proceed = $('#btnProceed');
  if (proceed) proceed.addEventListener('click', () => socket.emit('proceed_after_verdict'));
  const recordBtn = $('#btnRecord');
  if (recordBtn) recordBtn.addEventListener('click', downloadRecord);
  const nextR = $('#btnNextRound');
  if (nextR) nextR.addEventListener('click', () => socket.emit('next_round'));
  $('#btnLobbyAgain')?.addEventListener('click', () => socket.emit('return_lobby'));
  const newG = $('#btnNewGame');
  if (newG) newG.addEventListener('click', () => {
    LS.setItem('kb_code', MY.code);
    socket.emit('new_game');
  });
  const stopAuto = $('#btnStopAuto');
  if (stopAuto) stopAuto.addEventListener('click', () => socket.emit('stop_auto_game'));
  const leaveAfter = $('#btnLeaveAfter');
  if (leaveAfter) leaveAfter.addEventListener('click', async () => {
    const ok = await confirmDialog('Biztosan kilépsz a szobából?');
    if (ok) leaveToMenu();
  });

  // dobpergés a szavazás alatt (ha én esküdt vagyok és már szavaztam, vagy nem én szavazok)
  if (S.phase === 'verdict_vote') startDrumroll();

  startTimerLoop();
}

// (A régi alsó akció-sáv és játékos-sáv megszűnt: az akciók a tartalomba
// épülnek (inlineActions), a játékosok/pontok a jobb oldali ponttáblán élnek.)

// Kör-összegző: az összpontok felpörögnek a kör előtti értékről a mostanira (900 ms, ease-out). Csökkentett mozgásnál azonnal a végérték; ha a panel közben újrarajzolódik, a ciklus leáll.
let rrAnimatedKey = '', roundSummaryAnimate = '';
function runCountUp(root) {
  const els = [...root.querySelectorAll('.rr-total[data-to]')];
  if (!els.length) return;
  if (motionReduced()) { els.forEach((e) => { e.textContent = e.dataset.to; }); return; }
  const t0 = performance.now(), delay = 500, dur = 900;
  const tick = (t) => {
    const k = Math.max(0, Math.min(1, (t - t0 - delay) / dur)), ease = 1 - Math.pow(1 - k, 3);
    let live = false;
    for (const e of els) { if (!e.isConnected) continue; live = true; const from = +e.dataset.from, to = +e.dataset.to; e.textContent = String(Math.round(from + (to - from) * ease)); }
    if (live && k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Saját 😂/👎 szórakoztató szavazataim a kihívás-ellenőrzéshez.
const myFunVotes = {};

// ============================================================
// Reakciók, tiltakozás, rend
// ============================================================

$$('.react-btn').forEach((b) => {
  b.addEventListener('click', () => {
    ensureAudio();
    $$('.react-btn').forEach(el => el.classList.toggle('chosen', el === b));
    socket.emit('react', { emoji: b.dataset.emoji });
  });
});

$('#btnOrder').addEventListener('click', () => {
  socket.emit('order_in_court');
});

const MAX_FLYING_EMOJI = 14; // egyszerre ennyi reakció repülhet: sok játékos mellett sem tölti meg a képernyőt, és nem terheli a böngészőt
// A reakció a KÜLDŐ karaktere fölött jelenik meg: felpattan (kis túllövéssel), felszáll és elhalványul, néhány apró szikrával. A színpadon látható küldőnek ez jár;
// ha a küldő nem látszik (pl. 4-nél több esküdt: "+N"), a régi, véletlen helyről repülő emoji a tartalék. Csak transform / opacity animálódik; egy játékostól egyszerre
// legfeljebb 2 pop él (sok reakció se tegye olvashatatlanná a színpadot), globálisan a MAX_FLYING_EMOJI korlát érvényes. A szerver sebességkorlátja változatlan.
const REACT_POPS_PER_PLAYER = 2;
function reactionAnchor(pid) {
  const pos = window.kbHallAnchor?.(pid);
  if(pos) return pos;
  if (!pid || !S) return null;
  const sel = (q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { e, r } : null; };
  const id = (window.CSS && CSS.escape) ? CSS.escape(String(pid)) : String(pid).replace(/["\\]/g, '');
  const slot = pid === S.currentJudgeId ? sel('#judge') : sel('#stageSlots .stage-slot[data-pid="' + id + '"]');
  if (slot) {
    const img = slot.e.querySelector('.st-base'), ir = img ? img.getBoundingClientRect() : null, r = ir && ir.width ? ir : slot.r;
    return { x: r.left + r.width / 2, y: slot.e.classList.contains('sprite-slot') ? r.top + r.height * 0.07 : r.top - 8 }; // a fej fölött (nem az arcon)
  }
  const plate = sel('#stagePlates .stage-plate[data-pid="' + id + '"]');
  return plate ? { x: plate.r.left + plate.r.width / 2, y: plate.r.top } : null;
}
function popReaction(emoji, pid) {
  const layer = $('#reactionLayer'), at = reactionAnchor(pid);
  if (!layer || !at) return false;
  const mine = layer.querySelectorAll('.react-pop[data-pid="' + String(pid).replace(/["\\]/g, '') + '"]');
  if (mine.length >= REACT_POPS_PER_PLAYER) mine[0].remove();
  const el = document.createElement('div');
  el.className = 'react-pop';
  el.dataset.pid = String(pid);
  el.setAttribute('aria-hidden', 'true');
  const wob = (Math.random() * 16 - 8).toFixed(1);
  el.style.left = Math.max(24, Math.min(window.innerWidth - 24, at.x + (Math.random() * 26 - 13))) + 'px';
  el.style.top = Math.max(60, at.y) + 'px';
  el.style.setProperty('--wob', wob + 'deg');
  el.style.setProperty('--rise', (70 + Math.random() * 30).toFixed(0) + 'px');
  let sparks = '';
  if (!motionReduced()) for (let i = 0; i < 5; i++) sparks += '<i style="--a:' + (i * 72 + Math.round(Math.random() * 30)) + 'deg;--r:' + (22 + Math.round(Math.random() * 14)) + 'px"></i>';
  el.innerHTML = '<span class="rp-emoji">' + escapeHtml(emoji) + '</span>' + (sparks ? '<span class="rp-sparks">' + sparks + '</span>' : '');
  layer.appendChild(el);
  window.kbSound.play('reaction');
  const gone = () => el.remove();
  el.addEventListener('animationend', (ev) => { if (ev.target === el) gone(); });
  setTimeout(gone, motionReduced() ? 1000 : 1600); // tartalék: nem maradhat árva elem (animationend nélkül sem)
  return true;
}
function flyEmoji(emoji, byPid) {
  const layer = $('#reactionLayer');
  if (layer.children.length >= MAX_FLYING_EMOJI) return false;
  if (byPid && popReaction(emoji, byPid)) return true;
  SFX.reaction(['😂', '💀', '🤡', '🔥', '👏'].indexOf(emoji));
  const el = document.createElement('div');
  el.className = 'flying-emoji';
  el.textContent = emoji;
  const startX = Math.random() * 70 + 15;
  const fromLeft = Math.random() < 0.5;
  if (motionReduced()) { // mozgás-csökkentés: nem repül, egy rövid ideig látszó jelzés a jelenet alján
    el.style.left = (20 + Math.random() * 60) + 'vw';
    el.style.top = (66 + Math.random() * 12) + 'vh';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 900);
    return;
  }
  el.style.left = (fromLeft ? -10 : 90) + 'vw';
  el.style.top = (60 + Math.random() * 30) + 'vh';
  el.style.setProperty('--dx', (fromLeft ? 1 : -1) * (40 + Math.random() * 50) + 'vw');
  el.style.setProperty('--dy', -(50 + Math.random() * 40) + 'vh');
  el.style.setProperty('--rot', (Math.random() * 80 - 40) + 'deg');
  layer.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

function judgeSmash() {
  if(INTENTIONAL_LEAVE || KICKED_FROM_ROOM || !S) return;
  const j = $('#judge');
  j.classList.remove('smash');
  void j.offsetWidth; // reflow az animáció újraindításához
  j.classList.add('smash');
  SFX.gavel();
  // A bíró figurája megrázkódik a saját PNG-jével.
  charAnim.judgeShake();
}

let objectionOverlayTimer = null;
function hideObjectionOverlay() {
  clearTimeout(objectionOverlayTimer);
  $('#objectionOverlay').classList.add('hidden');
}

function showObjection(name, byPid) {
  $('#objectionName').textContent = '— ' + name + ' —';
  $('#objectionOverlay').classList.remove('hidden');
  // A felirat 5 mp után eltűnik, hogy a bíró lássa és használhassa a döntési gombokat.
  clearTimeout(objectionOverlayTimer);
  objectionOverlayTimer = setTimeout(hideObjectionOverlay, 5000);
  SFX.objection();
  SFX.whisper();
  // Karakteranimáció: a tiltakozó röviden felpattan.
  if (byPid) {
    charAnim.objectionPopup(byPid);
  }
}

// A tiltakozás következménye emberi nyelven (a szerver jegyzőkönyvi bejegyzéséből).
function objectionConsequence(x) {
  if (!x) return '';
  const o = escapeHtml(x.objectorName || '');
  if (x.accepted) return x.bonusMs ? '+' + (x.bonusMs / 1000) + ' mp ' + o + ' következő beszédéhez' : o + '-nak nincs több beszéde, nincs jutalom';
  return x.deductionMs ? '−30% (' + (x.deductionMs / 1000) + ' mp) ' + o + ' következő beszédéből' : o + '-nak nincs több beszéde, nincs levonás';
}

function showRuling(accepted, ruling, objectorName, speakerName, judgeName, data) {
  const bubble = $('#judgeBubble');
  if (bubble) {
    const detail = objectorName && speakerName
      ? '<div style="font-size:12px;margin-top:4px">' + escapeHtml(objectorName) + ' tiltakozott ' + escapeHtml(speakerName) + '-on – ' + (judgeName ? 'bíró: ' + escapeHtml(judgeName) : '') + '</div>' +
        '<div style="font-size:12px;margin-top:2px">' + objectionConsequence(data) + '</div>'
      : '';
    bubble.innerHTML = (accepted
      ? '⚖️ <b class="rb-ok">JOGOS!</b>„'
      : '⚖️ <b class="rb-no">NEM JOGOS!</b>„') + escapeHtml(ruling) + '”' + detail;
    bubble.classList.remove('flash');
    void bubble.offsetWidth;
    bubble.classList.add('flash');
  }
  setTimeout(() => {
    $('#objectionOverlay').classList.add('hidden');
    judgeSmash();
    if (accepted) SFX.accepted(); else SFX.rejected();
  }, 1500);
}

const CONFETTI_COLORS = {
  default: ['#e5484d', '#ec5f64', '#f5a524', '#e8e8ea', '#8b90a0'],
  guilty: ['#e5484d', '#b3353a', '#6e1616', '#8b90a0', '#2a2d38'],
  acquit: ['#22c55e', '#6bfa8f', '#f2c14e', '#fff3d0', '#e8e8ea']
};

function motionReduced() {
  return charAnim.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function confettiBurst(n, theme) {
  if (motionReduced()) return;
  const layer = $('#confettiLayer');
  const colors = CONFETTI_COLORS[theme] || CONFETTI_COLORS.default;
  for (let i = 0; i < (n || 120); i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = (2 + Math.random() * 2.5) + 's';
    c.style.animationDelay = Math.random() * 0.8 + 's';
    c.style.transform = 'rotate(' + Math.random() * 360 + 'deg)';
    layer.appendChild(c);
    setTimeout(() => c.remove(), 5500);
  }
}

// Egyhangú ítélet: konfetti + fanfár; a feliratot az ítélet-pecsét kártya szalagja adja (court.js), nem külön takaró réteg.
function showUnanimous(theme) {
  confettiBurst(80, theme);
  setTimeout(() => SFX.fanfare(), 950); // az ítélet-hang után szól
}

// Békegalambok: a felmentést jelző, felfelé szálló madarak (csökkentett mozgásnál elmaradnak).
function releaseDoves(n) {
  if (motionReduced()) return;
  const layer = $('#reactionLayer');
  if (!layer) return;
  for (let i = 0; i < n; i++) {
    const el = document.createElement('div');
    el.className = 'flying-emoji dove';
    el.textContent = '🕊️';
    el.style.left = (8 + Math.random() * 78) + 'vw';
    el.style.top = (78 + Math.random() * 14) + 'vh';
    el.style.fontSize = (34 + Math.random() * 22) + 'px';
    el.style.setProperty('--dx', ((Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 18)) + 'vw');
    el.style.setProperty('--dy', -(55 + Math.random() * 30) + 'vh');
    el.style.setProperty('--rot', (Math.random() * 30 - 15) + 'deg');
    el.style.animationDelay = (i * 0.12) + 's';
    layer.appendChild(el);
    setTimeout(() => el.remove(), 2200 + i * 120);
  }
}

// Az ítélethirdetés hang- és képi visszajelzése: a kalapács (judgeSmash) után a döntés jellege szerint.
function verdictCue(v) {
  const theme = v.guilty ? 'guilty' : 'acquit';
  setTimeout(() => { if (S && S.phase === 'verdict') (v.guilty ? SFX.guilty : SFX.acquit)(); }, 450);
  if (v.unanimous) showUnanimous(theme);
  else confettiBurst(v.guilty ? 30 : 60, theme);
  if (motionReduced()) return;
  // BŰNÖS: a jelenet rázkódását a court.js adja az ítélet-pecséttel együtt; FELMENTÉS: békegalambok.
  if (!v.guilty) releaseDoves(v.unanimous ? 8 : 5);
  // FELMENTÉS (turbó): két egymás utáni konfetti-sorozat és több galamb – a felmentés ünnep, nem csak egy szám
  if (!v.guilty) {
    setTimeout(() => { if (S && S.phase === 'verdict') confettiBurst(v.unanimous ? 120 : 80, 'acquit'); }, 450);
    setTimeout(() => { if (S && S.phase === 'verdict') { confettiBurst(60, 'acquit'); releaseDoves(v.unanimous ? 6 : 3); } }, 1100);
  }
}

// ============================================================
// Jegyzőkönyv (canvas → PNG letöltés)
// ============================================================

function wrapText(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '';
  let yy = y;
  for (const w of words) {
    const test = line + w + ' ';
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line.trim(), x, yy);
      line = w + ' ';
      yy += lh;
    } else {
      line = test;
    }
  }
  if (line.trim()) ctx.fillText(line.trim(), x, yy);
  return yy + lh;
}

function downloadRecord() {
  const v = S.verdict || S.roundResults?.verdict || {};
  const r = S.roundResults || {};
  const extra = ['Bíró: ' + (S.judgeName || '?')];
  (v.challengeResults || []).forEach(x=>extra.push('Kihívás: ' + x.name + ' – ' + x.text + ' – ' + (x.done ? 'sikerült' : 'nem sikerült') + ', bíró: ' + (x.judgeName || S.judgeName)));
  (S.objectionLog || []).forEach(x=>extra.push('Tiltakozás: ' + x.objectorName + ' → ' + x.speakerName + ', ' + (x.accepted ? 'JOGOS' : 'NEM JOGOS') + ', bíró: ' + x.judgeName + ', ' + (x.bonusMs ? 'jutalom: +' + x.bonusMs / 1000 + ' mp' : 'levonás: ' + x.deductionMs / 1000 + ' mp (30%)') + (x.timedOut ? ' (időtúllépés)' : '')));
  if (S.revealedCards) {
    const c=S.revealedCards;
    extra.push('ALIBI: ' + c.alibi, ...c.evidence.map(x=>'BIZONYÍTÉK: '+x), ...c.tricks.map(x=>'TRÜKK: '+x));
    if(c.witnessCard) extra.push('TANÚ: ' + c.witnessCard);
  }

  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 1000 + extra.reduce((n, text) => n + Math.ceil(text.length / 44) * 34, 0);
  const ctx = canvas.getContext('2d');

  // háttér
  ctx.fillStyle = '#fdf6e3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#6d4c41';
  ctx.lineWidth = 10;
  ctx.strokeRect(15, 15, canvas.width - 30, canvas.height - 30);
  ctx.fillStyle = '#6d4c41';
  ctx.fillRect(40, 40, canvas.width - 80, 110);
  ctx.fillStyle = '#ffc107';
  ctx.font = 'bold 44px Trebuchet MS';
  ctx.textAlign = 'center';
  ctx.fillText('⚖️ KAMU BÍRÓSÁG – JEGYZŐKÖNYV ⚖️', canvas.width / 2, 110);

  ctx.fillStyle = '#26221c';
  ctx.textAlign = 'left';
  let y = 200;
  ctx.font = 'bold 26px Trebuchet MS';
  y = wrapText(ctx, 'Ügyszám: ' + (S.caseNo || '-') + '   •   ' + S.round + '. tárgyalás', 60, y, canvas.width - 120, 34);
  ctx.font = '24px Trebuchet MS';
  y = wrapText(ctx, 'Mód: ' + (S.modeName || '—') + (S.isCustom ? ' (SAJÁT VÁD)' : ''), 60, y, canvas.width - 120, 32);
  ctx.fillStyle = '#6d4c41';
  y = wrapText(ctx, 'Vád: ' + (S.accusationText || ''), 60, y, canvas.width - 120, 32);
  ctx.fillStyle = '#26221c';
  y = wrapText(ctx, 'Ügyész: ' + nameOf(S.prosecutorId), 60, y, canvas.width - 120, 32);
  y = wrapText(ctx, 'Vádlott: ' + nameOf(S.defendantId), 60, y, canvas.width - 120, 32);
  y = wrapText(ctx, 'Ítélet: ' + (v.guilty ? 'BŰNÖS (' + (v.guiltyVotes || 0) + ' bűnös / ' + (v.notGuiltyVotes || 0) + ' ártatlan)' + (v.unanimous ? ' – EGYHANGÚ' : '') : 'FELMENTVE (' + (v.notGuiltyVotes || 0) + ' ártatlan / ' + (v.guiltyVotes || 0) + ' bűnös)' + (v.unanimous ? ' – EGYHANGÚ' : '')), 60, y, canvas.width - 120, 32);

  if (v.guilty) {
    ctx.fillStyle = '#b71c1c';
    y = wrapText(ctx, 'Büntetés: ' + (v.sentence || ''), 60, y, canvas.width - 120, 32);
  } else {
    ctx.fillStyle = '#2e7d32';
    y = wrapText(ctx, 'Felmentő ítélet: ' + (v.sentence || ''), 60, y, canvas.width - 120, 32);
  }

  ctx.fillStyle = '#26221c';
  for (const line of extra) y = wrapText(ctx, line, 60, y, canvas.width - 120, 32);

  if (r.favorite) {
    ctx.fillStyle = '#8d5b00';
    y = wrapText(ctx, '😂 Közönségkedvenc: ' + r.favorite.name + ' (' + r.favorite.laughs + ' reakció)', 60, y, canvas.width - 120, 32);
  }

  ctx.fillStyle = '#26221c';
  y = wrapText(ctx, 'Szavazatok: ' + (v.votes || []).map((vv) => vv.voterName + ': ' + (vv.verdict === 'guilty' ? 'bűnös' : 'ártatlan')).join(', '), 60, y, canvas.width - 120, 30);

  ctx.font = '18px Trebuchet MS';
  ctx.fillStyle = '#8d6e63';
  ctx.textAlign = 'center';
  ctx.fillText('Készült a Kamu Bíróság online tárgyalótermében • ' + new Date().toLocaleString('hu-HU'), canvas.width / 2, canvas.height - 45);

  const link = document.createElement('a');
  link.download = 'kamu-birosag-jegyzokonyv-' + (S.caseNo || '') + '.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ============================================================
// Szerver események
// ============================================================

let lastPhase = null;

// Szerveri figyelmeztetés (pl. nincs kiválasztott ügyiratmappa, belső hiba).
socket.on('host_warning', (data) => {
  showToast((data && data.message) || '⚠️ Hiba történt.');
});

// Házigazda-átadás jelzése: "X lett a házigazda" (kilépés/kiesés miatt).
socket.on('host_changed', (data) => {
  if (data && data.reason === 'lept') {
    showToast(data.newHostId && data.newHostId === MY.playerId
      ? '👑 Te lettél a házigazda – az előző házigazda kilépett vagy kiesett.'
      : '👑 ' + (data.newHostName || '?') + ' lett a házigazda (az előző kilépett vagy kiesett).');
  }
});

// Körbíró-csere jelzése: "Új bíró: X" (a bíró kiesett, átadták a szerepét).
socket.on('judge_changed', (data) => {
  if (data) showToast('🔨 Új bíró: ' + data.judgeName);
});

// Szerepátadás: "X szerepe Y-ra átment" (kiesett/kirúgták a szereplőt).
socket.on('role_handed_over', (data) => {
  if (!data) return;
  const who = { prosecutor: 'az ügyész', defendant: 'a vádlott', defender: 'a védőügyvéd', witness: 'a tanú' }[data.role] || data.role;
  showToast('🔁 ' + who + ' szerepe átkerült: ' + data.toName);
});

// Kirúgás jelzése mindenkinek.
socket.on('player_kicked', (data) => {
  if (data) showToast('⚖️ ' + data.name + '-t kirúgták a tárgyalásról.');
});

// Engem kirúgtak: üzenet + vissza a menübe, a kód törlése (nincs auto-visszaújrás).
let KICKED_FROM_ROOM = false;
socket.on('you_are_kicked', (data) => {
  KICKED_FROM_ROOM = true;
  INTENTIONAL_LEAVE = true;
  sessionStorage.setItem('kb_left','1');
  clearTimeout(rejoinTimer);
  clearInterval(timerInterval);
  timerInterval = null;
  clearInterval(goneTimerInterval);
  goneTimerInterval = null;
  stopDrumroll();
  charAnim.prune(new Set());
  charAnim.stopLoop();
  cancelChargeIntro();
  lastSceneRoles=null;lastCharge=null;chargeCaseKey='';
  S = null;
  MY.code = null;
  LS.removeItem('kb_code');
  hideConnBar();
  stopTicker();
  showToast('⛔ ' + ((data && data.message) || 'A házigazda kirúgott a szobából.'));
  show('menu');
});

// ============================================================
// KAPCSOLAT-FIGYELŐ (online üzem)
// - megszakadásnál sáv: "Kapcsolat megszakadt, újracsatlakozás…"
// - a socket.io automatikusan újrapróbálkozik (reconnection)
// - sikeres újracsatlakozásnál a kliens az ÁLLANDÓ playerAzonosítóval
//   visszajelentkezik a szobába → a szoba és a játék állapota (vád, fázis,
//   visszaszámlálás) a state-ben visszatér
// - ha a szerver újraindult (a szobák elvesztek), érthető hiba + vissza a menübe
// ============================================================

let everConnected = false;
let rejoinTimer = null;

function showConnBar(text, ok) {
  let bar = document.getElementById('connBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'connBar';
    bar.setAttribute('role', 'status');
    bar.setAttribute('aria-live', 'polite');
    document.body.appendChild(bar);
  }
  if (bar.textContent !== text) bar.textContent = text;
  bar.classList.toggle('ok', !!ok);
  bar.classList.add('visible');
}
function hideConnBar() {
  const bar = document.getElementById('connBar');
  if (bar) bar.classList.remove('visible');
}

// ---- Fiók-azonosítás a socketen ----
// A süti a socket létrejöttekor rögzül, ezért bejelentkezés/kijelentkezés után (és minden újracsatlakozáskor)
// egy rövid életű jeggyel (POST /api/friends/ticket) mondjuk meg a szervernek, melyik fiók (vagy vendég) a socket.
// Ettől függ a barátlista, az online állapot és a bolt-tárgyak megjelenése a többieknél.
let identSeq = 0;
let identPromise = Promise.resolve();
function identifySocket() {
  const seq = ++identSeq;
  const wantId = window.kbAccount ? window.kbAccount.id : null;
  identPromise = (async () => {
    let ticket = '';
    if (wantId) {
      try {
        const r = await fetch('/api/friends/ticket', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: '{}', signal: AbortSignal.timeout(8000)
        });
        if (r.ok) ticket = (await r.json()).ticket || '';
      } catch (_) { /* a socket vendégként marad, a következő csatlakozáskor újrapróbáljuk */ }
    }
    if (seq !== identSeq || !socket.connected) return; // közben újabb azonosítás indult, vagy megszakadt a kapcsolat
    await new Promise((resolve) => socket.timeout(5000).emit('identify', { ticket }, () => resolve()));
    if (seq === identSeq && window.kbFriends) window.kbFriends.refresh(true);
    if (seq === identSeq && window.kbChat) window.kbChat.resubscribe(); // a közös tér előzménye az új azonosítóval (letiltottak szűrése)
  })();
  return identPromise;
}
// Szoba-műveletek az azonosítás után (különben a szerver még vendégnek látná a játékost).
const afterIdentified = (fn) => identPromise.then(fn, fn);

let connWasDown = false, connHideTimer = 0;
socket.on('connect', () => {
  clearTimeout(connHideTimer);
  if (connWasDown && MY.code && !INTENTIONAL_LEAVE && !KICKED_FROM_ROOM) {
    // a kapcsolat visszajött: rövid, megnyugtató jelzés (a szoba állapota a következő state-tel frissül)
    showConnBar('✓ Kapcsolat helyreállt – visszatérés a terembe…', true);
    connHideTimer = setTimeout(hideConnBar, 2600);
  } else hideConnBar();
  connWasDown = false;
  identifySocket();
  if (INTENTIONAL_LEAVE || KICKED_FROM_ROOM) return;
  if (!everConnected) { everConnected = true; return; }
  if (!IDENTITY_READY) return;
  // Újracsatlakozás: ha volt szobánk, kérjük vissza az állapotot.
  clearTimeout(rejoinTimer);
  rejoinTimer = setTimeout(() => {
    if (!IDENTITY_READY || !MY.code || INTENTIONAL_LEAVE || KICKED_FROM_ROOM) return; // nem voltunk szobában – nincs teendő
    afterIdentified(() => socket.emit('join_room', {
      code: MY.code, name: MY.name, avatar: MY.avatar,
      playerId: MY.playerId, sessionToken: MY.sessionToken, profile: myProfilePayload(), resume: true
    }, (res) => {
      if (res && res.error) {
        // A szerver újraindult (a szobák memóriában élnek és elvesztek):
        // érthető hiba, tiszta állapot, vissza a menübe.
        MY.code = null;
        LS.removeItem('kb_code');
        show('menu');
        const errEl = document.querySelector('#menuError');
        if (errEl) errEl.textContent = '⚠️ ' + res.error;
        showToast('⚠️ ' + res.error);
      } else if (res && window.kbChat) window.kbChat.load(res.chat || []); // újracsatlakozás: a kimaradt üzenetek pótlása
      // Sikeres válasz esetén a socket.on('state') handler rajzolja újra a játékot.
    }));
  }, 400);
});

socket.on('disconnect', () => {
  connWasDown = true;
  if (!INTENTIONAL_LEAVE && !KICKED_FROM_ROOM && MY.code) showConnBar('Kapcsolat megszakadt, újracsatlakozás…');
});

socket.on('connect_error', () => {
  // A szerver épp nem elérhető (pl. az ingyenes tárhely "alszik", vagy hálózati hiba).
  connWasDown = true;
  showConnBar('Nem sikerül a kapcsolat… újrapróbálkozás…');
});
// Az újrapróbálkozások számával: néhány sikertelen kísérlet után elmondjuk, hogy az ingyenes szerver ébredezhet.
socket.io.on('reconnect_attempt', (n) => {
  if (INTENTIONAL_LEAVE || KICKED_FROM_ROOM) return;
  connWasDown = true;
  showConnBar(n < 4 ? 'Újracsatlakozás… (' + n + '. próba)' : 'A szerver ébredezik, kérlek várj… (' + n + '. próba, akár egy percig is tarthat)');
});

socket.on('state', (state) => {
  if (!IDENTITY_READY || INTENTIONAL_LEAVE || KICKED_FROM_ROOM) return; // belépésre várunk, kiléptünk vagy kirúgtak
  serverOffset = state.serverNow - Date.now();
  if (state.caseNo && state.caseNo !== renderPhaseContent._case) {
    renderPhaseContent._case = state.caseNo;
    for (const k of Object.keys(myFunVotes)) delete myFunVotes[k]; // új kör – fun-szavazatok törlése
  }
  S = state;
  if (!state.players.find((p) => p.id === MY.playerId)) {
    // nem vagyunk benne a szobában
    return;
  }
  updateSpectatorChips();
  startGoneTimers();
  setTimeout(() => document.dispatchEvent(new CustomEvent('kb:state')), 0); // a többi modul (pl. "Te jössz!" jelzés) a kirajzolás után
  if (state.phase === 'lobby') {
    show('lobby');
    renderLobby();
    if (state.lobbyNotice && renderLobby._lastNotice !== state.lobbyNotice) {
      renderLobby._lastNotice = state.lobbyNotice;
      showToast('ℹ️ ' + state.lobbyNotice);
    }
  } else {
    show('game');
    renderGame();
    // PNG-k előtöltése a tárgyalás elején, majd a közös animációs ciklus.
    preloadCharacterImages();
    charAnim.start();
  }

  // fázisváltás hangok / animációk
  if (state.phase !== lastPhase) {
    // Az ítélet-sorrendet (várakozás → kalapács → rázkódás → hang / konfetti → felfedés) a court.js rendezi (kbCourt.ownsVerdict); nélküle a régi, azonnali jelzés marad.
    if (state.phase === 'verdict' && S.verdict && !(window.kbCourt && window.kbCourt.ownsVerdict)) {
      judgeSmash();
      verdictCue(S.verdict);
    }
    if (state.phase === 'game_over') {
      confettiBurst(200);
      window.kbSound.play('victory');
    }
    if (state.phase === 'prep' && myRole() !== 'juror') SFX.whisper();
    if (state.phase === 'round_results') SFX.applause();
    if (state.phase === 'challenge_review') SFX.ding();
    lastPhase = state.phase;
  }
});

socket.on('objection_started', (data) => {
  showObjection(nameOf(data.by), data.by);
});

socket.on('objection_ruling', (data) => {
  showRuling(data.accepted, data.ruling, data.objectorName, data.speakerName, data.judgeName, data);
  // A bíró kihirdeti a döntést: szövegbuborék és bólogatás (2-3 mp),
  // majd a kalapácsütés megrázkódik.
  charAnim.judgeSpeak(2500);
});

socket.on('reaction', (data) => {
  const popped = flyEmoji(data.emoji, data.by);
  // Karakter animáció: csak az adott esküdt reagál (0,8 mp beszélő kép; buborék csak ha nincs reakció-pop a feje fölött).
  if (data.by) charAnim.react(data.by, data.emoji, popped ? { bubble: false } : undefined);
});

socket.on('order_in_court', () => {
  judgeSmash();
  SFX.gavel();
  // vörös villanás
  const o = $('#overlay');
  o.style.position = 'fixed';
  o.style.inset = '0';
  o.style.background = 'rgba(229, 72, 77, 0.25)';
  o.style.zIndex = '50';
  o.style.pointerEvents = 'none';
  setTimeout(() => { o.style.background = 'transparent'; }, 350);
});

// ============================================================
// Hangerő
// ============================================================

// A némítás és a mozgás-csökkentés a játékban (info-sáv) és a lobbiban / menüben (sarok-kapcsolók) ugyanazt az állapotot állítja.
function updateMuteBtns() {
  $('#btnMute').textContent = muted ? '🔇' : '🔊';
  const d = document.getElementById('btnMuteDock');
  if (d) {
    d.textContent = muted ? '🔇' : '🔊';
    d.setAttribute('aria-pressed', muted ? 'true' : 'false');
    d.title = muted ? 'Hang bekapcsolása' : 'Hang némítása';
    d.setAttribute('aria-label', d.title);
  }
}
function toggleMute() {
  ensureAudio();
  muted = !muted;
  LS.setItem('kb_muted', muted ? '1' : '0');
  updateMuteBtns();
  if (!muted) SFX.ding(); // hallható visszajelzés a bekapcsoláskor
}
$('#btnMute').addEventListener('click', toggleMute);
const muteDock = document.getElementById('btnMuteDock');
if (muteDock) muteDock.addEventListener('click', toggleMute);
const motionDock = document.getElementById('btnMotionDock');
if (motionDock) motionDock.addEventListener('click', () => charAnim.setReducedMotion(!charAnim.reducedMotion));
updateMuteBtns();
$('#volume').addEventListener('input', (e) => {
  volume = +e.target.value;
  LS.setItem('kb_volume', String(volume));
});

document.body.addEventListener('pointerdown', ensureAudio, { once: true });

// Mozgás csökkentése kapcsoló (alapból kikapcsolva; a böngésző
// prefers-reduced-motion beállítását is figyelembe vesszük).
$('#btnReduceMotion').addEventListener('click', () => {
  charAnim.setReducedMotion(!charAnim.reducedMotion);
});
updateReduceMotionBtn();
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',updateReduceMotionBtn);

const roomBackground=document.querySelector('.stage-bg');
roomBackground.addEventListener('error',()=>{roomBackground.style.display='none';$('#stage').classList.add('room-missing');});

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// A plakát-fonál újrarajzolása átméretezésnél (csak lobby közben).
let resizeTm = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTm);
  resizeTm = setTimeout(() => {
    if (S && S.phase === 'lobby' && $('#screen-lobby').classList.contains('active')) drawPinThreads();
    if (S && S.phase !== 'lobby' && $('#screen-game').classList.contains('active')) {renderStage();renderMyCardsBar();scheduleSceneLayout();}
  }, 150);
});

// ============================================================
// Indítás
// ============================================================

// A nyolc kész karakter-PNG és a háttér előtöltése induláskor.
preloadCharacterImages();

initNameScreen();
show('auth');

$('#accusationTicker').setAttribute('role', 'button');
$('#accusationTicker').setAttribute('tabindex', '0');
function toggleAccusation() {
  const el = $('#accusationTicker');
  const open = el.classList.toggle('expanded');
  el.setAttribute('aria-expanded', String(open));
  if(open) {cancelChargeIntro();el.classList.remove('charge-intro');if(lastCharge) el.querySelector('.charge-text').innerHTML=chargeMarkup(lastCharge.text,lastCharge.name);}
  scheduleSceneLayout();
}
$('#accusationTicker').addEventListener('click', toggleAccusation);
$('#accusationTicker').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleAccusation(); } });

// A panelek és a névtáblák méretváltozását csak egy közös RAF méri.
if(window.ResizeObserver) {
  const hudObserver=new ResizeObserver(scheduleSceneLayout);
  ['scenePanel','accusationTicker','myCardsBar','judgeWatchBar'].forEach(id=>{ const el=document.getElementById(id); if(el) hudObserver.observe(el); });
}
// A client.js végigfutott (a fájl LEGVÉGÉN kell maradnia). A boot-check.js figyeli: ha hiányzik, a szkript félúton megállt – pl. a böngésző "vissza" gombja
// a gyorsítótárból egy régebbi oldalt hozott vissza az új szkriptekkel –, és egyszeri újratöltéssel helyreáll (különben pl. a belépés "identSeq" hibára futna).
window.KB_CLIENT_READY = true;
