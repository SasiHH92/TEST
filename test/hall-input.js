'use strict';
// A test/hall.js helyi szerverével. Kizárólag helyi, fiktív vendégek.
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {
    async function guest(i,code) {
      const p=await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
      await p.addInitScript(()=>{localStorage.kb_introSeen='1';localStorage.kb_helpSeen='1'});
      if(i===1)await p.route('**/hall.js',r=>r.abort());
      await p.goto('http://127.0.0.1:'+Number(process.env.KB_HALL_TEST_PORT || 3482)+'/'+(code?'?room='+code:''));
      await p.tap('#authGuest');await p.tap('#btnNewSuspect');
      await p.fill('#guestName','Rajzteszt'+i);await p.tap('#btnGuestGo');
      if(!code)await p.tap('#btnCreate');
      await p.waitForSelector('#screen-lobby.active');
      return p;
    }
    const p=await guest(0),code=await p.evaluate(()=>S.code||window.kbInRoom().code);
    const fallback=await guest(1,code);
    assert.equal(await fallback.locator('.kbHall').count(),0);
    const canvas=p.locator('.kbHall canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box=await canvas.boundingBox(),x=box.x+box.width*.5,y=box.y+box.height*.55;
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,...xs)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xs.map((x,id)=>({x,y,id}))});
    const camera=async()=>{await p.waitForTimeout(300);return (await canvas.getAttribute('data-camera')).split(',').map(Number)};
    await touch('touchStart',x);await touch('touchMove',x+55);await touch('touchEnd');
    assert.notEqual((await camera())[0],0);
    await touch('touchStart',x-40,x+40);await touch('touchMove',x-70,x+70);await touch('touchEnd');
    assert.ok((await camera())[2]>1.2);
    await p.tap('.hallTools button:first-of-type');
    await p.mouse.move(x,y);await p.mouse.wheel(0,-220);
    assert.ok((await camera())[2]>1);
    console.log('PASS meghívó, egyujjas forgatás, kétujjas nagyítás, görgő');
    for(let n=3;n<=12;n++){
      await p.tap('#btnAddBot');
      await p.waitForFunction(n=>S.players.length===n,n,{timeout:5000});
    }
    await p.waitForSelector('canvas[data-people="12"]');
    assert.ok(await p.evaluate(()=>{
      const bots=S.players.filter(p=>p.isBot);
      return bots.length===10 && bots.every(b=>kbAvatarRoles.isSelectable(b.avatar)) &&
        new Set(bots.map(b=>b.avatar)).size===bots.length;
    }), 'A botok különböző játszható figurákat kapnak');
    await p.tap('#btnStartGame');
    await fallback.waitForSelector('#screen-game.active #courtCamera');
    await p.waitForSelector('#stage canvas[data-people="12"]');
    console.log('PASS 12 figura és a 3D szkript nélküli vendég ugyanabban a játékban');
    // A rajzolási hiba egyszerű nézetre kapcsolhat konzolhiba nélkül is.
    // Méretváltáskor és minden gyorsnézetben ellenőrizzük a tényleges vásznat.
    for (const [width,height] of [[390,844],[1366,800]]) {
      await p.setViewportSize({width,height});
      for (const index of [1,2,3,4,0]) {
        const before=await canvas.getAttribute('data-camera');
        await p.selectOption('.hallTools select',{index});
        await p.waitForFunction(old=>{
          const c=document.querySelector('#stage canvas[data-people="12"]');
          return c && c.clientWidth && c.dataset.camera!==old;
        },before,{timeout:3500});
        const painted=await canvas.evaluate(c=>{
          const sample=document.createElement('canvas');
          sample.width=40;sample.height=28;
          const context=sample.getContext('2d');
          context.drawImage(c,0,0,40,28);
          const pixels=context.getImageData(0,0,40,28).data;
          let light=0,dark=0;
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i+3]!==255)return false;
            if(pixels[i]>165)light++;
            if(pixels[i]<85)dark++;
          }
          return light>10 && dark>10;
        });
        assert.ok(painted,'Üres vagy hiányos terem, szélesség '+width+', kamera '+index);
      }
    }
    console.log('PASS 12 fős terem álló mobilon és asztali méretben, mind az öt nézetben');
  } finally {await browser.close()}
})().catch(e=>{console.error(e.message.replace(/room=[^\s]+/g,'room=…').slice(0,350));process.exitCode=1});
