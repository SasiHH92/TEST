'use strict';
// Futtatás helyi szerver mellett: npm run preview:hall
const {chromium,webkit} = require('playwright-core');
const assert = require('node:assert/strict');
const base='http://127.0.0.1:'+Number(process.env.KB_HALL_TEST_PORT || 3482);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const browsers=[],pages=[],errors=[];
  try {
    browsers.push(await chromium.launch({executablePath:process.env.CHROMIUM_PATH}));
    browsers.push(await webkit.launch());
    console.log(browsers.map(b=>b.version()));
    let code;
    const shot=async(p,name)=>{
      if(!process.env.HALL_SHOTS)return;
      const path='QA_SCREENSHOTS/'+name+'.jpg';
      if(name==='03-lobby') return p.locator('#hallLobby').screenshot({path});
      await p.screenshot({path,quality:84,style:'#gameCode,#lobbyCode,#qrBox,.code-badge,#myCardsBar,#judgeWatchBar,#courtEvidence,#courtChallenge,#courtReveal,#chatLog,.toast {visibility:hidden!important}'});
    };
    for(const [i,[width,height]] of [[1366,800],[390,844],[844,390]].entries()) {
      const p=await browsers[i?1:0].newPage({viewport:{width,height},isMobile:!!i,hasTouch:!!i});
      pages.push(p);
      p.setDefaultTimeout(18000);
      p.on('pageerror',e=>errors.push(e.name));
      await p.addInitScript(()=>{localStorage.kb_introSeen='1';localStorage.kb_helpSeen='1';localStorage.kb_reducedMotion='1'});
      if(i===1) await p.route('**/hall.js',async route=>{await sleep(1300);await route.continue()});
      await p.goto(base,{waitUntil:'domcontentloaded'});
      await p.waitForSelector('#authGuest');if(!i)await shot(p,'01-vendeg');
      await p.click('#authGuest');
      await p.click('#btnNewSuspect');
      await p.fill('#guestName','Rajzolt'+i);
      if(i===1){await p.setViewportSize({width,height:480});await p.locator('#btnGuestGo').scrollIntoViewIfNeeded();await p.setViewportSize({width,height})}
      await p.locator('#avatarGrid .avatar-cell').nth(i).click();
      if(!i)await shot(p,'02-karakter');
      await p.click('#btnGuestGo');
      if(!i) await p.click('#btnCreate');
      else {await p.fill('#codeInput',code);await p.click('#btnJoin')}
      await p.waitForSelector('#hallLobby canvas');
      if(!i) code=await p.evaluate(()=>window.kbInRoom().code);
      console.log('Lobby',i);
    }
    const [host,mobile,landscape]=pages;
    const camera=p=>p.locator('.kbHall canvas').getAttribute('data-camera');
    const drag=async(p,dx)=>{
      const b=await p.locator('.kbHall canvas').boundingBox();
      const x=b.x+b.width*.5,y=b.y+b.height*.48;
      await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+8,{steps:5});await p.mouse.up();await sleep(150);
    };
    await host.waitForFunction(()=>document.querySelector('canvas[data-people="3"]'));
    await shot(host,'03-lobby');
    await host.selectOption('.hallTools select',{label:'Bíró'});
    await host.waitForFunction(()=>document.querySelector('.kbHall canvas').dataset.camera.includes('2.1'));
    await host.click('.hallTools button:first-of-type');
    await sleep(180);
    const start=await camera(host);
    await drag(host,74);assert.notEqual(await camera(host),start);
    assert.equal(await camera(mobile),start);
    await drag(mobile,-55);assert.notEqual(await camera(mobile),start);
    await landscape.click('.hallTools button:last-child');await landscape.waitForSelector('.kbHall canvas',{state:'hidden'});
    await landscape.click('.hallTools button:last-child');
    await host.click('.hallTools button:first-of-type');
    await host.click('#btnCustomGame');await host.locator('#modeGrid .case-tab[data-mode]').first().click();
    await host.fill('#setRounds','2');await host.fill('#setPrep','10');
    for(const id of ['setAutoGame','setAutoRound','setChallengesOn'])await host.uncheck('#'+id);
    await host.click('#btnSaveSettings');
    await host.waitForFunction(()=>S.settings.rounds===2&&!S.settings.autoNewGame);
    await host.click('#btnStartGame');
    const seen=new Set(),votes=new Set();
    let rejoined=false,objected=false;
    const end=Date.now()+210000;
    while(Date.now()<end){
      await sleep(420);
      const [phase,n]=await host.evaluate(()=>[S.phase,S.round]);
      const key=n+' '+phase;
      if(!seen.has(key)){seen.add(key);console.log(key);
        if(n===1 && process.env.HALL_SHOTS){
          const seq=['accusation','prep','prosecution','objection','defense','final_prosecution','final_defense','verdict_vote','verdict','round_results'];
          if(seq.includes(phase)){
            await sleep(phase==='verdict'?2700:phase==='prep'?800:2000);
            await shot(host,String(seq.indexOf(phase)+4).padStart(2,'0')+'-'+phase);
          }
        }
      }
      if(phase==='game_over') break;
      if(phase==='verdict_vote' && n===2 && await landscape.isVisible('.kbHall canvas')){
        await landscape.selectOption('.hallCompact',{index:6});
        await landscape.waitForSelector('.kbHall canvas',{state:'hidden'});
      }
      if(phase==='prep'&&!rejoined){
        const id=await mobile.evaluate(()=>MY.playerId);
        await mobile.reload();
        await mobile.waitForFunction(()=>S?.phase==='prep');
        assert.equal(await mobile.evaluate(()=>MY.playerId),id);
        rejoined=true;
        const before=await camera(host);await drag(host,60);assert.notEqual(await camera(host),before);
        const after=await camera(host);const other=await camera(mobile);await drag(mobile,-61);
        assert.notEqual(await camera(mobile),other);assert.equal(await camera(host),after);
        console.log('Rejoin + kamera OK');
      }
      if(phase==='prosecution'&&!objected) {
        for(const p of pages)if(await p.isVisible('#iaObject')){await p.click('#iaObject');objected=true;break}
        if(objected)continue;
      }
      const id={accusation:'iaAccRead',prosecution:'iaDone',defense:'iaDone',final_prosecution:'iaDone',final_defense:'iaDone',verdict_vote:'voteGuilty',verdict:'btnProceed',round_results:'btnNextRound',challenge_review:'rvDone'}[phase];
      for(const p of pages){
        const sel=phase==='objection'?'#objAccept:visible,#iaDone:visible':'#'+id;
        if(await p.isVisible(sel))try{
          await p.click(sel,{timeout:850});
          if(phase==='verdict_vote')votes.add(n);
        }catch{}
      }
    }
    assert.ok(seen.has('2 game_over') && seen.has('1 verdict') && seen.has('2 verdict') && seen.has('1 objection'));
    assert.equal(votes.size,2);
    await host.click('#btnLobbyAgain');
    await landscape.click('#hallLobby .hallTools button:last-child');
    for(const p of pages)await p.waitForSelector('#hallLobby canvas');
    await host.click('#btnStartGame');await host.waitForFunction(()=>S.round===1&&S.phase==='accusation');
    assert.deepEqual(errors,[]);
    console.log('PASS 2 kör, 3 kliens, lobbi és új játék');
  } finally {await Promise.all(browsers.map(b=>b.close()))}
})().catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1});
