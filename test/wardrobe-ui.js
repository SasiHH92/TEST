'use strict';
// ============================================================
// KAMU BÍRÓSÁG – a bolt "Szekrényem" füle (böngésző): a legendás egyedi tárgyak a szekrényben vannak (nem a boltban),
// a vásárolt tárgy is ott jelenik meg, felvehető / levehető, az egyedi nem tűnik el. Futtatás: node test/wardrobe-ui.js
// ============================================================
const assert = require('assert/strict');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { legendCode } = require('../legend-claims');
let chromium;
try { ({ chromium } = require('playwright-core')); } catch (_) { /* */ }

const root = path.resolve(__dirname, '..');
const PORT = 3206, BASE = 'http://127.0.0.1:' + PORT, SECRET = 'csak-teszthez-valo-titok-0123456789';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kamu-wardrobe-'));
const f = (n) => path.join(tmp, n);
let passed = 0, failed = 0;
async function test(name, work) { try { await work(); passed++; console.log('PASS: ' + name); } catch (e) { failed++; console.error('FAIL: ' + name + '\n' + e.stack); } }

(async () => {
  if (!chromium) { console.log('SKIP: playwright-core hiányzik'); process.exit(0); }
  const tries = process.env.CHROMIUM_PATH ? [{ executablePath: process.env.CHROMIUM_PATH }] : [{ channel: 'msedge' }, { channel: 'chrome' }, {}];
  let browser = null;
  for (const o of tries) { try { browser = await chromium.launch(o); break; } catch (_) { /* */ } }
  if (!browser) { console.log('SKIP: nincs böngésző (Edge / Chrome)'); process.exit(0); }
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', AUTH_BASE_URL: BASE, LEGEND_SECRET: SECRET, DISCORD_BOT_TOKEN: '', TESTER_POGACSA: '5000',
      AUTH_STORE_PATH: f('a.json'), KB_AVATARS_FILE: f('av.json'), KB_STATS_FILE: f('st.json'), KB_COURTS_FILE: f('c.json'), KB_DMS_FILE: f('d.json'), KB_MODERATION_FILE: f('m.json'), KB_ERRORS_FILE: f('e.json') },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch (_) { await new Promise((r) => setTimeout(r, 100)); } }
  const password = 'Egy hosszú titok 123!';
  const legend = require('../data/players.json').players[0].nev;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => { localStorage.kb_helpSeen = '1'; localStorage.kb_introSeen = '1'; });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    const reg = await page.evaluate(async ([legend, code, pw]) => (await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'x', legend, claim: code, email: 'w@example.invalid', password: pw, confirmPassword: pw }) })).status, [legend, legendCode(SECRET, legend), password]);
    assert.equal(reg, 201);
    await page.reload({ waitUntil: 'networkidle' });
    await page.fill('#authLoginEmail', 'w@example.invalid');
    await page.fill('#authLoginPassword', password);
    await page.locator('#authLoginEmail').evaluate((el) => el.closest('form').requestSubmit());
    await page.waitForSelector('#btnShopOpen', { timeout: 10000 });
    await page.click('#btnShopOpen');
    await page.waitForSelector('#shopBody .it-card', { timeout: 10000 });

    await test('BOLT: a legenda egyedi tárgyai nincsenek a boltban', async () => {
      await page.click('#shopTabShop');
      const names = await page.locator('#shopBody .it-name').allInnerTexts();
      assert.ok(names.length > 20, 'a bolt tárgyai megvannak');
      assert.ok(!names.some((n) => /egyedi/.test(n)), 'az egyedi tárgyak nem a boltban vannak');
    });
    await test('Próba egérrel és billentyűvel, vásárlás és átöltözés nélkül', async () => {
      const state = () => page.evaluate(() => {
        const {wallet, equipped, owned} = window.kbShop.state();
        return {wallet, equipped, owned};
      });
      const before = await state();
      const frame = page.locator('[data-item="frame_emerald"]');
      await frame.hover();
      await page.waitForSelector('.shop-fitting .cos-frame-emerald');
      await frame.locator('.it-preview').focus();
      await page.keyboard.press('Enter');
      await page.waitForSelector('#shopPop .cos-frame-emerald');
      await page.keyboard.press('ArrowRight');
      await page.waitForSelector('#shopPop .cos-frame-ruby');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#shopPop').isVisible(), false);
      assert.deepEqual(await state(), before);
    });
    await test('Telefonon minden kategória kifér és a mintára kattintva megnyílik az előnézet', async () => {
      try {
        for (const [width, height] of [[320,568],[844,390]]) {
          await page.setViewportSize({width,height});
          for (const slot of ['frame','bg','nameFx','stamp','label','szezon']) {
            await page.click('[data-filter="' + slot + '"]');
            assert.ok(await page.locator('.it-card .shop-sample').count());
            assert.ok(await page.locator('#shopBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1), slot);
          }
          await page.click('[data-filter="frame"]');
          await page.locator('[data-item="frame_silver"]').click();
          await page.waitForSelector('#shopPop .cos-frame-silver');
          await page.click('[data-pop-close]');
        }
      } finally {
        await page.setViewportSize({width:1280,height:800});
        await page.click('#shopTabShop');
      }
    });
    await test('SZEKRÉNYEM: fül + számláló, az egyedi keret és kártyahát ott van felvéve, a "Jelenleg rajtad" sáv mutatja', async () => {
      await page.click('#shopTabWardrobe');
      assert.equal(await page.locator('#shopTabWardrobe').getAttribute('aria-selected'), 'true');
      const names = (await page.locator('#shopBody .it-name').allInnerTexts()).map((n) => n.replace(/\s+/g, ' '));
      assert.ok(names.some((n) => /egyedi keret/.test(n) && /felvéve/.test(n)), names.join(' | '));
      assert.ok(names.some((n) => /egyedi kártyahát/.test(n) && /felvéve/.test(n)));
      assert.equal(await page.locator('#shopWardrobeCount').innerText(), '2');
      assert.match(await page.locator('.wd-equipped').innerText(), /egyedi keret/i);
    });
    await test('Vásárolt tárgy megjelenik a szekrényben; felvéve az egyedi nem tűnik el (a szekrényben marad), és visszaváltható', async () => {
      await page.click('#shopTabShop');
      const buy = page.locator('#shopBody [data-buy="frame_silver"]');
      await buy.click();
      await page.waitForFunction(() => document.querySelector('#shopWardrobeCount') && document.querySelector('#shopWardrobeCount').textContent === '3', null, { timeout: 8000 });
      await page.click('#shopTabWardrobe');
      const cards = await page.locator('#shopBody .it-card').count();
      assert.equal(cards, 3, 'a szekrényben 3 tárgy: 2 egyedi + 1 vásárolt');
      // a vásárolt (nem legendás) tárgy FELVESZEM gombja
      await page.locator('#shopBody .it-card:not(.r-legends) [data-equip]').first().click();
      await page.waitForTimeout(700);
      const after = (await page.locator('#shopBody .it-name').allInnerTexts()).map((n) => n.replace(/\s+/g, ' '));
      assert.ok(after.some((n) => /egyedi keret/.test(n) && !/felvéve/.test(n)), 'az egyedi keret már nincs felvéve, de megvan: ' + after.join(' | '));
      assert.equal(after.length, 3);
      assert.equal(await page.locator('#profileCardSlot .mug-card.cos-frame-silver').count(),1,'a saját profil a kiválasztott keretet viseli');
      // vissza az egyedire
      await page.locator('#shopBody .it-card', { hasText: 'egyedi keret' }).locator('[data-equip]').click();
      await page.waitForTimeout(700);
      const back = (await page.locator('#shopBody .it-name').allInnerTexts()).map((n) => n.replace(/\s+/g, ' '));
      assert.ok(back.some((n) => /egyedi keret/.test(n) && /felvéve/.test(n)), back.join(' | '));
    });
    await test('A négy animált páros felpróbálása ingyenes, és a mozgás kikapcsolható', async () => {
      await page.click('#shopTabShop');
      const state = () => page.evaluate(() => {
        const {wallet, equipped, owned} = window.kbShop.state();
        return {wallet, equipped, owned};
      });
      const before = await state();
      for (const [bg, frame] of [['tram','film'],['bridge','deco'],['files','wire'],['opera','crown']]) {
        await page.click('[data-preview="bg_' + bg + '"]');
        const card = page.locator('#shopPop .cos-bg-' + bg);
        assert.equal(await card.locator('.card-trim').count(), 0);
        await page.check('[data-try-pair]');
        assert.equal(await page.locator('#shopPop .cos-frame-' + frame + ' .card-trim').count(), 1);
        const motion = () => card.evaluate(el => [
          getComputedStyle(el, '::after').animationName,
          ...['::before','::after'].map(p => getComputedStyle(el.querySelector('.card-scene'),p).animationName)
        ]);
        const [rim,...scene] = await motion();
        assert.notEqual(rim, 'none');
        assert.ok(scene.some(x => x !== 'none'));
        try {
          await page.emulateMedia({reducedMotion:'reduce'});
          assert.deepEqual(await motion(), ['none','none','none']);
        } finally { await page.emulateMedia({reducedMotion:'no-preference'}); }
        await page.uncheck('[data-try-pair]');
        assert.equal(await card.locator('.card-trim').count(), 0);
        await page.click('[data-pop-close]');
      }
      assert.deepEqual(await state(), before);
    });
    await test('A vásárolt páros a profilon, majd a lobbi plakátján is megjelenik', async () => {
      for (const id of ['frame_deco','bg_bridge']) {
        await page.click('#shopBody [data-buy="' + id + '"]');
        await page.click('#shopBody [data-equip="' + id + '"]');
        await page.waitForSelector('#shopBody [data-item="' + id + '"].equipped');
      }
      await page.click('#shopClose');
      const both = '.cos-frame-deco.cos-bg-bridge';
      await page.waitForSelector('#profileCardSlot .mug-card' + both);
      await page.evaluate(() => choosePersonal(personalCard()));
      await page.click('#btnCreate');
      await page.waitForSelector('#pinWall .poster' + both, {state:'attached',timeout:8000});
      assert.equal(await page.locator('#pinWall .poster' + both + ' :is(.card-trim,.card-scene)').count(), 2);
    });
    await test('Nincs JavaScript-hiba', async () => { assert.deepEqual(errs, []); });
    await ctx.close();
  } finally {
    await browser.close();
    child.kill('SIGKILL');
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log(`\nSzekrény (böngésző): ${passed} sikeres, ${failed} hibás.`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
