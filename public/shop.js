'use strict';
// ============================================================
// KAMU BÍRÓSÁG – bolt és napi küldetések (kliens)
// Az adatok a /api/shop végpontokról jönnek (bejelentkezés kell). A pénznem a pogácsa:
// napi küldetésekből jár, a boltban kártyakeretre, háttérre, névhatásra, pecsétre, feliratra költhető.
// ============================================================
(() => {
  let state = null;       // a legutóbbi /api/shop/state
  let fetchedAt = 0;
  let tab = 'quests';
  let slotFilter = 'all';
  let previewId = null;   // az éppen előnézetben nézett tárgy (csak előnézet, nincs megvéve)
  let giftTo = null;      // ajándék-mód: { id, username } – ilyenkor a vásárlás helyett a barátnak küldünk
  let busy = false;
  let timer = null;
  let lastRefresh = 0;

  const $s = (sel) => document.querySelector(sel);
  const fmt = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  async function call(method, route, body) {
    let response;
    try {
      response = await fetch('/api/shop' + route, {
        method, credentials: 'same-origin', cache: 'no-store',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000)
      });
    } catch (_) { throw new Error('Nem érhető el a szerver. Próbáld újra kicsit később.'); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Nem sikerült. Próbáld újra.');
    return data;
  }

  const items = () => (state ? state.catalog.targyak : []);
  const itemById = (id) => items().find((i) => i.id === id);

  // A felvett tárgyak a megjelenítéshez (azonosítók + a pecsét/felirat szövege); előnézetnél a kipróbált tárgyakkal.
  function cosmeticsOf(equipped) {
    const out = {};
    for (const [slot, id] of Object.entries(equipped || {})) {
      const it = itemById(id);
      if (it && it.slot === slot) out[slot] = id;
    }
    if (out.stamp) out.stampText = itemById(out.stamp).text;
    if (out.label) out.labelText = itemById(out.label).text;
    return Object.keys(out).length ? out : null;
  }
  const ownCosmetics = () => (state ? cosmeticsOf(state.equipped) : null);
  // Az előnézet: a most felvett tárgyaid + a megnézett tárgy a saját helyén.
  const previewCosmetics = (item, pair) => cosmeticsOf({
    ...state.equipped, [item.slot]: item.id, ...(pair ? { [pair.slot]: pair.id } : {})
  });

  function readyCount() {
    if (!state) return 0;
    return state.quests.filter((q) => q.done && !q.claimed).length + (state.bonus.available ? 1 : 0);
  }

  function updateBadge() {
    const badge = $s('#shopQuestBadge');
    if (!badge) return;
    const n = readyCount();
    badge.textContent = n;
    badge.classList.toggle('hidden', n === 0);
  }

  // Új adat érkezett: a névválasztó profil-paneljét is frissítjük, ha változott valami.
  function changed(prevJson) {
    updateBadge();
    if (!$s('#shopModal').classList.contains('hidden')) render();
    if (JSON.stringify(state) !== prevJson && typeof renderMugGrid === 'function' && document.body.dataset.screen === 'name') renderMugGrid();
  }

  async function refresh(force) {
    if (!window.kbAccount) { state = null; return null; }
    if (!force && Date.now() - lastRefresh < 4000) return state;
    lastRefresh = Date.now();
    const prev = JSON.stringify(state);
    try {
      state = await call('GET', '/state');
      if (state && state.testerBonus && typeof showToast === 'function') showToast('🎁 Tesztelői jutalom: +' + fmt(state.testerBonus) + ' 🍪 pogácsa a pénztárcádban – köszönjük a tesztelést!');
      fetchedAt = Date.now();
    } catch (_) { return state; }
    changed(prev);
    return state;
  }

  function setMessage(text, ok) {
    for (const el of [$s('#shopMessage'), $s('#shopPopMsg')]) { // az előnézeti ablakban is látszik az üzenet
      if (!el) continue;
      el.textContent = text || '';
      el.classList.toggle('success', !!ok);
    }
  }

  async function act(method, route, body, okText) {
    if (busy) return;
    busy = true; setMessage('');
    const prev = JSON.stringify(state);
    try {
      state = await call(method, route, body);
      fetchedAt = Date.now();
      if (okText) setMessage(typeof okText === 'function' ? okText(state) : okText, true);
    } catch (error) { setMessage(error.message); }
    finally { busy = false; changed(prev); }
  }

  // ---------------- megjelenítés ----------------

  function resetText() {
    if (!state) return '';
    const ms = Math.max(0, state.resetsInMs - (Date.now() - fetchedAt));
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
    return h ? h + ' óra ' + m + ' perc' : m + ' perc';
  }

  function questsHtml() {
    const cards = state.quests.map((q) => {
      const pct = Math.min(100, Math.round((100 * q.progress) / q.target));
      const action = q.claimed ? '<span class="q-done">✔ ÁTVETTED</span>'
        : q.done ? '<button type="button" class="btn small q-claim" data-claim="' + q.id + '">ÁTVESZEM</button>'
        : '<span class="q-wait">Folyamatban…</span>';
      return '<div class="q-card q-' + q.tier + (q.claimed ? ' claimed' : '') + (q.done && !q.claimed ? ' ready' : '') + '">' +
        '<span class="q-tier">' + escapeHtml(q.tierName) + '</span>' +
        '<p class="q-text">' + escapeHtml(q.text) + '</p>' +
        '<div class="q-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + q.target + '" aria-valuenow="' + q.progress + '"><i style="width:' + pct + '%"></i></div>' +
        '<div class="q-foot"><span class="q-count">' + q.progress + ' / ' + q.target + '</span>' +
        '<span class="q-reward">+' + q.reward + ' ' + pastry + '</span>' + action + '</div></div>';
    }).join('');
    const b = state.bonus;
    const bonus = '<div class="q-bonus' + (b.available ? ' ready' : '') + (b.claimed ? ' claimed' : '') + '">' +
      '<span><b>Mindháromért jár még ' + b.reward + ' pogácsa.</b></span>' +
      (b.claimed ? '<span class="q-done">✔ ÁTVETTED</span>'
        : b.available ? '<button type="button" class="btn small q-claim" data-claim-bonus="1">BÓNUSZ ÁTVÉTELE</button>'
        : '<span class="q-wait">Előbb vedd át a három jutalmat</span>') + '</div>';
    return '<p class="shop-info">Játssz a saját kártyáddal. A következő három küldetés éjfélkor érkezik, <b id="shopReset">' + resetText() + '</b> múlva.</p>' +
      '<div class="q-list">' + cards + '</div>' + bonus;
  }

  // Szezonális tárgy felirata: mikortól / meddig kapható.
  // "okt. 20" (a "-tól" / "-ig" rag közvetlenül jön utána: "okt. 20-tól", "nov. 2-ig")
  const dateHu = (iso) => { const [, m, d] = iso.split('-').map(Number); return ['', 'jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'][m] + ' ' + d; };
  function seasonText(sz) {
    if (!sz) return '';
    return sz.emoji + ' ' + sz.nev + ' · ' + (sz.aktiv ? 'kapható ' + dateHu(sz.zar) + '-ig' : (sz.kezdodik ? dateHu(sz.kezdodik) + '-tól kapható' : 'most nem kapható'));
  }

  const pastry = '<i class="pogacsa" aria-hidden="true"></i>';

  // A listában és a nagy előnézetben ugyanazok a vásárlási és felvételi feltételek.
  function actionHtml(i, s) {
    const owned = s.owned.includes(i.id);
    if (!giftTo && owned) {
      return s.equipped[i.slot] === i.id
        ? '<button type="button" class="btn small ghost" data-unequip="' + i.slot + '">Leveszem</button>'
        : '<button type="button" class="btn small" data-equip="' + i.id + '">Felveszem</button>';
    }
    if (i.feloldas) {
      if (giftTo) return '<button type="button" class="btn small" disabled>NEM AJÁNDÉKOZHATÓ</button>';
      return '<button type="button" class="btn small" data-unlock="' + escapeHtml(i.feloldas) + '">Összekapcsolom</button>' +
        '<small class="it-need it-perk">Discorddal ingyenes.</small>';
    }
    if (i.szezon && !i.szezon.aktiv) return '<button type="button" class="btn small" disabled>Szezonon kívül</button>';
    const need = i.ar - s.wallet;
    const label = giftTo ? 'Küldöm' : 'Megveszem';
    return '<button type="button" class="btn small" ' + (giftTo ? 'data-gift' : 'data-buy') + '="' + i.id +
      '" aria-label="' + label + ' ' + fmt(i.ar) + ' pogácsáért" ' + (need > 0 ? 'disabled' : '') + '>' +
      label + ' <span class="shop-price">' + pastry + fmt(i.ar) + '</span></button>' +
      (need > 0 ? '<small class="it-need">Még ' + fmt(need) + ' pogácsa kell.</small>' : '');
  }

  // A kis mintalapok ugyanazokat a kozmetikai osztályokat használják, mint a játékos kártyája.
  function sample(i) {
    const cosmetic = { [i.slot]: i.id };
    const css = cosmeticClasses(cosmetic);
    let content;
    if (i.slot === 'frame' || i.slot === 'bg') {
      content = '<span class="mug-card sample-card' + css + '">' + cardArtHtml(cosmetic) +
        (i.slot === 'bg' && i.par ? '' : '<span class="sample-line"></span><span class="shop-seal"></span><span class="sample-line"></span>') + '</span>';
    } else if (i.slot === 'nameFx') {
      content = '<span class="sample-name' + css + '"><span class="mug-name">' + escapeHtml(window.kbAccount.username) + '</span></span>';
    } else {
      content = '<span class="' + (i.slot === 'stamp' ? 'cos-stamp' : 'mug-label') + '">' + escapeHtml(i.text) + '</span>';
    }
    return '<span class="shop-sample sample-' + i.slot + '" aria-hidden="true">' + content + '</span>';
  }

  function myCard(item, pair) {
    const acc = window.kbAccount || {};
    const prof = acc.profile || {};
    const cosm = legendCosFor(acc.username, item ? previewCosmetics(item, pair) : ownCosmetics());
    return '<div class="mug-card mug-me shop-preview' + cosmeticClasses(cosm) + '">' + mugCardHtml({
      label: 'A TE KÁRTYÁD', cosm, name: acc.username || 'Neved', badge: prof.jelveny || '',
      title: prof.titulus || 'Új gyanúsított', avatar: AVATARS.includes(prof.avatar) ? prof.avatar : '', pick: false,
      stats: PERSONAL_STATS.name === acc.username ? PERSONAL_STATS.stats : null
    }) + '</div>';
  }

  // A fül szerinti tárgyak: BOLT = a vásárolható / kapható tárgyak (a legendák egyedi tárgyai nem itt vannak); SZEKRÉNY = minden, ami a tiéd.
  const tabItems = () => (tab === 'wardrobe' ? items().filter((x) => state.owned.includes(x.id)) : items().filter((x) => x.feloldas !== 'legend'));
  // A szűrő szerint látható tárgyak (a lista, az előnézeti lapozás és a szűrő egyaránt ezt használja).
  const visibleItems = () => tabItems().filter((x) => slotFilter === 'all' || (slotFilter === 'szezon' ? !!x.szezon : x.slot === slotFilter));

  // Nagy előnézeti ablak: a saját kártyád a megnézett tárggyal, a tárgy adataival és a vásárlás gombbal.
  function previewHtml(i) {
    const s = state;
    const list = visibleItems();
    const slotName = s.catalog.slotok.find((x) => x.id === i.slot).nev;
    const card = myCard(i);
    const pair = i.par && itemById(i.par);
    const tryPair = pair && s.equipped[pair.slot] !== pair.id
      ? '<label class="try-pair"><input type="checkbox" data-try-pair><span>Párban is megnézem<small>' +
        escapeHtml(pair.nev) + ' · ' + (s.owned.includes(pair.id) ? 'a tiéd' : 'külön kapható') + '</small></span></label>' : '';
    const nav = list.length > 1
      ? '<div class="pop-nav"><button type="button" class="btn small ghost" data-pop-prev="1" aria-label="Előző tárgy">◀</button>' +
        '<span>' + (list.findIndex((x) => x.id === i.id) + 1) + ' / ' + list.length + '</span>' +
        '<button type="button" class="btn small ghost" data-pop-next="1" aria-label="Következő tárgy">▶</button></div>'
      : '';
    return '<div class="pop-box r-' + i.ritkasag.replace(/[^a-z]/g, '') + '" role="dialog" aria-label="' + escapeHtml(i.nev) + ' előnézete">' +
      '<div class="pop-card">' + card + '</div>' +
      '<div class="pop-info"><span class="it-top"><span class="it-slot">' + escapeHtml(slotName) + '</span><span class="it-rar">' + escapeHtml(i.ritkasag) + '</span></span>' +
      '<h3>' + escapeHtml(i.nev) + '</h3><p>' + escapeHtml(i.leiras) + '</p>' + tryPair +
      (i.szezon ? '<p class="it-season">' + escapeHtml(seasonText(i.szezon)) + '</p>' : '') +
      (giftTo ? '<p class="gift-note">Címzett <b>' + escapeHtml(giftTo.username) + '</b></p>' : '') +
      (i.feloldas === 'legend' ? '<p class="pop-price"><b>A legendás kártyádhoz jár.</b> Bármikor visszaveheted.</p>'
        : i.feloldas ? '<p class="pop-price"><b>Ingyen jár</b> a Discord-fiók összekapcsolásáért.</p>'
        : '<p class="pop-price">Egyenleged <b>' + fmt(s.wallet) + ' pogácsa</b></p>') +
      '<div class="it-act">' + actionHtml(i, s) + '</div>' + nav +
      '<p id="shopPopMsg" class="auth-form-message pop-msg" role="status" aria-live="polite"></p>' +
      '<button type="button" class="btn small ghost pop-close" data-pop-close="1">' + (tab === 'wardrobe' ? 'VISSZA A SZEKRÉNYHEZ' : 'VISSZA A BOLTHOZ') + '</button></div></div>';
  }

  function renderPop() {
    const pop = $s('#shopPop');
    const item = previewId && state ? itemById(previewId) : null;
    for (const section of pop.parentElement.children) if (section !== pop) section.inert = !!item;
    if (!item) { pop.classList.add('hidden'); pop.innerHTML = ''; previewId = null; return; }
    pop.innerHTML = previewHtml(item);
    pop.classList.remove('hidden');
    const main = $s('#shopMessage'), mirror = $s('#shopPopMsg');
    if (main && mirror) { mirror.textContent = main.textContent; mirror.classList.toggle('success', main.classList.contains('success')); }
  }

  function openPreview(id) {
    if (!itemById(id)) return;
    previewId = id;
    setMessage(''); // másik tárgyra lapozva a korábbi üzenet már nem idevaló
    renderPop();
    $s('#shopPop').scrollTop = 0;
    $s('#shopPop [data-pop-close]').focus({ preventScroll: true });
  }

  function closePreview() {
    const origin = $s('#shopBody [data-preview="' + previewId + '"]');
    previewId = null;
    renderPop();
    origin?.focus({ preventScroll: true });
  }

  function stepPreview(dir) {
    const list = visibleItems();
    if (!list.length) return;
    const at = list.findIndex((x) => x.id === previewId);
    openPreview(list[(at + dir + list.length) % list.length].id);
  }

  function shopHtml() {
    const s = state;
    const slots = s.catalog.slotok;
    const wardrobe = tab === 'wardrobe';
    const pool = tabItems();
    const hasSeason = pool.some((x) => x.szezon);
    const usedSlots = slots.filter((x) => !wardrobe || pool.some((i) => i.slot === x.id)); // a szekrényben csak azok a helyek, ahol van tárgyad
    if (slotFilter === 'szezon' ? !hasSeason : !usedSlots.some((x) => x.id === slotFilter)) slotFilter = 'all';
    const filters = [{ id: 'all', nev: 'Összes' }, ...usedSlots, ...(hasSeason ? [{ id: 'szezon', nev: 'Szezonális' }] : [])].map((f) =>
      '<button type="button" class="sf' + (slotFilter === f.id ? ' active' : '') + '" data-filter="' + f.id + '" aria-pressed="' + (slotFilter === f.id) + '">' + escapeHtml(f.nev) + '</button>').join('');
    const list = visibleItems();
    const equippedNow = wardrobe ? slots.map((sl) => { const it = items().find((x) => x.id === s.equipped[sl.id]); return it ? '<span class="wd-on"><small>' + escapeHtml(sl.nev) + '</small> <b>' + escapeHtml(it.nev) + '</b></span>' : ''; }).join('') : '';
    const empty = wardrobe
      ? '<p class="shop-info">' + (pool.length ? 'Ebben a kategóriában még nincs tárgyad.' : 'A szekrényed még üres. A boltban szerzett tárgyaidat itt találod majd.') + '</p>'
      : '';
    const grid = list.map((i) => {
      const owned = s.owned.includes(i.id);
      const equipped = s.equipped[i.slot] === i.id;
      const slotName = slots.find((x) => x.id === i.slot).nev;
      const previewBtn = '<button type="button" class="it-preview" data-preview="' + i.id + '" title="Előnézet" aria-label="' + escapeHtml(i.nev) + ' előnézete">' +
        '<span class="shop-lens" aria-hidden="true"></span></button>';
      return '<article class="it-card r-' + i.ritkasag.replace(/[^a-z]/g, '') + (owned ? ' owned' : '') + (equipped ? ' equipped' : '') + (i.par ? ' it-pair' : '') + '" data-item="' + i.id + '">' +
        '<div class="it-top"><span class="it-slot">' + escapeHtml(slotName) + '</span><span class="it-rar">' + escapeHtml(i.ritkasag) + '</span></div>' +
        sample(i) + '<b class="it-name">' + escapeHtml(i.nev) + (equipped ? ' <em>felvéve</em>' : owned ? ' <em>a tiéd</em>' : '') + '</b>' +
        (i.szezon ? '<span class="it-season">' + escapeHtml(seasonText(i.szezon)) + '</span>' : '') +
        '<div class="it-act">' + previewBtn + actionHtml(i, s) + '</div></article>';
    }).join('');
    const giftBanner = giftTo
      ? '<div class="gift-banner"><span>Az ajándékot <b>' + escapeHtml(giftTo.username) + '</b> kapja, az árát te fizeted.</span>' +
        '<button type="button" class="btn small ghost" data-gift-cancel="1">MÉGSE</button></div>'
      : '';
    const hint = wardrobe ? 'A levett tárgyak a szekrényedben maradnak.' : 'Mutass egy tárgyra, és nézd meg a kártyádon. Kattints a képre a részletekért.';
    return giftBanner + '<div class="shop-layout"><aside class="shop-preview-col"><h3 class="shop-try-label">Saját kártya</h3>' +
      '<div class="shop-fitting" data-trying="">' + myCard() + '</div><p class="shop-try-desc" data-hint="' + hint + '">' + hint + '</p></aside>' +
      '<div class="shop-items">' + (equippedNow ? '<div class="wd-equipped" aria-label="Jelenleg rajtad">' + equippedNow + '</div>' : '') + '<div class="shop-filters">' + filters + '</div>' + (list.length ? '<div class="item-grid">' + grid + '</div>' : empty) + '</div></div>';
  }

  function render() {
    $s('#shopTitle').textContent = giftTo ? 'Ajándékozás' : tab === 'quests' ? 'Napi küldetések' : tab === 'wardrobe' ? 'Szekrényem' : 'Bírósági bolt';
    if (!state) { $s('#shopBody').innerHTML = '<p class="shop-info">Betöltés…</p>'; return; }
    $s('#shopWallet').textContent = fmt(state.wallet);
    $s('#shopTabQuests').setAttribute('aria-selected', String(tab === 'quests'));
    $s('#shopTabShop').setAttribute('aria-selected', String(tab === 'shop'));
    $s('#shopTabWardrobe').setAttribute('aria-selected', String(tab === 'wardrobe'));
    const wc = $s('#shopWardrobeCount');
    if (wc) { const n = items().filter((x) => state.owned.includes(x.id)).length; wc.textContent = String(n); wc.classList.toggle('hidden', !n); }
    const body = $s('#shopBody');
    const view = tab + '/' + slotFilter;
    const scroll = body.dataset.view === view ? body.scrollTop : 0;
    body.dataset.view = view;
    body.innerHTML = tab === 'quests' ? questsHtml() : shopHtml(); // (bolt és szekrény ugyanazt a rácsot használja)
    body.scrollTop = scroll;
    if (tab !== 'quests') observeMotion(body);
    if (tab !== 'shop' && tab !== 'wardrobe') previewId = null;
    renderPop(); // vásárlás/felvétel után az előnézeti ablak is az új állapotot mutatja
    updateBadge();
  }

  async function open(which) {
    if (!window.kbAccount) return;
    tab = which === 'shop' ? 'shop' : which === 'wardrobe' ? 'wardrobe' : 'quests';
    previewId = null;
    slotFilter = 'all';
    $s('#shopBody').scrollTop = 0;
    setMessage('');
    $s('#shopModal').classList.remove('hidden');
    render();
    await refresh(true);
    clearInterval(timer);
    timer = setInterval(() => {
      const el = $s('#shopReset');
      if (el) el.textContent = resetText();
    }, 20000);
  }

  function close() {
    $s('#shopModal').classList.add('hidden');
    clearInterval(timer);
    previewId = null;
    giftTo = null; // az ajándék-mód a bolt bezárásával véget ér
    renderPop();
  }

  // Ajándék-mód: a barátlistáról nyílik, a kiválasztott barátnak küldhetsz tárgyat.
  function openGift(friend) {
    if (!friend || !friend.id) return;
    giftTo = { id: friend.id, username: friend.username || '' };
    slotFilter = 'all';
    open('shop');
  }

  // Vásárlás / felvétel / levétel: a lista és az előnézeti ablak közös kezelője.
  function itemAction(t) {
    if (t.dataset.buy) {
      const i = itemById(t.dataset.buy);
      if (i && state && state.wallet < i.ar) { setMessage('Nincs elég pogácsád ehhez (' + fmt(i.ar) + ' kell, ' + fmt(state.wallet) + ' van).'); return true; }
      act('POST', '/buy', { itemId: t.dataset.buy }, '🛍️ Megvetted: ' + (i ? i.nev : '') + '!');
      return true;
    }
    if (t.dataset.gift && giftTo) {
      const i = itemById(t.dataset.gift);
      if (i && state && state.wallet < i.ar) { setMessage('Nincs elég pogácsád ehhez (' + fmt(i.ar) + ' kell, ' + fmt(state.wallet) + ' van).'); return true; }
      const to = giftTo.username;
      act('POST', '/gift', { friendId: giftTo.id, itemId: t.dataset.gift }, (d) => '🎁 Elküldted neki (' + (d.gift ? d.gift.to : to) + '): ' + (d.gift ? d.gift.item : (i ? i.nev : '')) + '!');
      return true;
    }
    if (t.dataset.unlock) { close(); if (window.kbEditProfile) window.kbEditProfile(); return true; } // a FIÓKOM ablakban kapcsolható össze a Discord
    if (t.dataset.equip) { const i = itemById(t.dataset.equip); act('POST', '/equip', { slot: i.slot, itemId: i.id }, '✨ Felvéve: ' + i.nev); return true; }
    if (t.dataset.unequip) { act('POST', '/equip', { slot: t.dataset.unequip, itemId: null }, 'Levéve.'); return true; }
    return false;
  }

  // ---------------- események ----------------
  $s('#shopClose').addEventListener('click', close);
  $s('#shopModal').addEventListener('click', (e) => { if (e.target === $s('#shopModal')) close(); });
  document.addEventListener('keydown', (e) => {
    if ($s('#shopModal').classList.contains('hidden')) return;
    if (e.key === 'Escape') { if (previewId) closePreview(); else close(); return; }
    if (previewId && e.key === 'ArrowLeft') stepPreview(-1);
    if (previewId && e.key === 'ArrowRight') stepPreview(1);
  });
  $s('#shopTabQuests').addEventListener('click', () => { tab = 'quests'; giftTo = null; render(); });
  $s('#shopTabShop').addEventListener('click', () => { tab = 'shop'; slotFilter = 'all'; render(); });
  $s('#shopTabWardrobe').addEventListener('click', () => { tab = 'wardrobe'; slotFilter = 'all'; giftTo = null; render(); });

  $s('#shopBody').addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-preview]');
    if (!t) return;
    if (t.dataset.claim) return act('POST', '/claim', { questId: t.dataset.claim }, '🍪 Jutalom átvéve!');
    if (t.dataset.claimBonus) return act('POST', '/claim-bonus', {}, '🎁 Napi bónusz átvéve!');
    if (itemAction(t)) return;
    if (t.dataset.giftCancel) { giftTo = null; return render(); }
    if (t.dataset.filter) { slotFilter = t.dataset.filter; return render(); }
    if (t.dataset.preview) openPreview(t.dataset.preview);
  });
  // Egérrel és billentyűzettel az oldalsó kártyán is azonnal látszik a próba.
  // A szekrény tartalmát és a valódi felszerelést kizárólag a szerver módosítja.
  function tryOn(target) {
    const slot = $s('#shopBody .shop-fitting');
    if (!slot || !slot.offsetWidth || previewId) return;
    const id = target?.closest?.('[data-item]')?.dataset.item || '';
    if (id === slot.dataset.trying) return;
    const item = itemById(id);
    slot.dataset.trying = id;
    slot.innerHTML = myCard(item);
    const note = $s('#shopBody .shop-try-label');
    note.textContent = item ? item.nev : 'Saját kártya';
    const desc = $s('#shopBody .shop-try-desc');
    desc.textContent = item ? item.leiras : desc.dataset.hint;
  }
  $s('#shopBody').addEventListener('pointerover', e => { if (e.pointerType === 'mouse') tryOn(e.target); });
  $s('#shopBody').addEventListener('pointerleave', () => tryOn(null));
  $s('#shopBody').addEventListener('focusin', e => tryOn(e.target));
  $s('#shopBody').addEventListener('focusout', e => tryOn(e.relatedTarget));

  $s('#shopPop').addEventListener('change', (e) => {
    if (!e.target.matches('[data-try-pair]')) return;
    const item = itemById(previewId);
    $s('#shopPop .pop-card').innerHTML = myCard(item, e.target.checked && itemById(item.par));
  });
  $s('#shopPop').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) { if (e.target === $s('#shopPop')) closePreview(); return; }
    if (t.dataset.popClose) return closePreview();
    if (t.dataset.popPrev) return stepPreview(-1);
    if (t.dataset.popNext) return stepPreview(1);
    itemAction(t);
  });

  // A játék többi része ezen keresztül éri el.
  // Egy barát ajándékot küldött: értesítés, a pénztárca és a tárgyak frissülnek.
  socket.on('gift_received', ({ from, item } = {}) => {
    if (!from || !item) return;
    if (typeof showToast === 'function') showToast('🎁 ' + from.username + ' ajándékot küldött: ' + item.nev + '!');
    if (window.kbSound) window.kbSound.ping();
    refresh(true);
  });

  window.kbShop = {
    open, refresh, close, openGift,
    state: () => state,
    cosmetics: ownCosmetics,
    readyCount,
    forget: () => { state = null; previewId = null; giftTo = null; }
  };
})();
