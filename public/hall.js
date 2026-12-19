'use strict';
// Perspektivikus, CPU-n rajzolt terem. A szerepképek a kamerával szembenéző síkok.
// Statikus képnél nincs rajzolási ciklus. A kamera és a képtár helyi.
(() => {
  const el = tag => document.createElement(tag);
  const hall = el('div'), canvas = el('canvas'), tools = el('div');
  hall.className = 'kbHall';
  hall.append(canvas);
  canvas.setAttribute('aria-label','3D tárgyalóterem – húzás a forgatáshoz, görgő vagy két ujj a nagyításhoz');
  tools.className = 'hallTools';
  tools.innerHTML = '<select aria-label="Kameranézet"><option value="">Kamera</option><option>Bíró</option><option>Ügyész</option><option>Vádlott</option><option>Esküdtek</option></select><button title="Vissza az alapnézetbe" aria-label="Vissza az alapnézetbe">↺ Alap</button><button></button>';
  const [views,reset,mode] = tools.children;
  // Fekvő telefonon a fázispanel az egész középső területet kitöltheti.
  const compact = views.cloneNode(true);
  compact.className = 'hallCompact';
  compact.add(new Option('Vissza az alapnézetbe'));
  compact.add(new Option('Egyszerű nézet'));
  compact.onchange = () => {
    const index = compact.selectedIndex;
    compact.selectedIndex = 0;
    if(index === 6) mode.click();
    else {
      if(simple) mode.click();
      preset(index === 5 ? 0 : index);
    }
  };
  document.querySelector('#screen-game .info-bar').insertBefore(compact,document.getElementById('btnMute'));
  const ctx = canvas.getContext('2d');
  const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
  const images = new Map(), fingers = new Map();
  let simple = localStorage.getItem('kb_simpleHall') === '1', state, frame, strike = -Infinity;
  let yaw = 0, pitch = .29, zoom = 1, cx = 0, cz = 0;
  const seats = {judge:[0,1,-4],prosecutor:[-3,0,-.7],defendant:[2,0,-.7],defender:[4,0,-.7],witness:[-5,0,-.7]};
  const roles = {judge:'BÍRÓ',prosecutor:'ÜGYÉSZ',defendant:'VÁDLOTT',defender:'VÉDŐ',witness:'TANÚ',juror:'ESKÜDT'};
  const presets = [[0,0,1],[0,-4,2.1],[-3,-.7,1.9],[2,-.7,1.9],[0,2.8,1.2]];
  function preset(index) {
    [cx,cz,zoom] = presets[index];
    yaw = 0; pitch = .29; views.selectedIndex = index; refresh();
  }
  views.onchange = () => preset(views.selectedIndex);
  reset.onclick = () => preset(0);
  function toggle(value) {
    simple = hall.hidden = views.hidden = reset.hidden = value;
    compact.options[6].textContent = simple ? '3D terem' : 'Egyszerű nézet';
    mode.textContent = simple ? '3D terem' : 'Egyszerű';
    if (!simple) refresh();
  }
  mode.onclick = () => {
    toggle(!simple);
    localStorage.setItem('kb_simpleHall',simple ? '1' : '0');
  };
  toggle(simple);
  function refresh() {
    if (!frame) frame = requestAnimationFrame(now => {
      frame = 0;
      if (!state) return;
      try {
        if (state.phase !== 'lobby') {
          const top = Math.max(...['roleBanner','accusationTicker','judgeWatchBar'].map(id => document.getElementById(id).getBoundingClientRect().bottom));
          tools.style.setProperty('--hallTop',Math.ceil(top+4)+'px');
        }
        if (!simple && canvas.clientWidth && canvas.clientHeight) draw(now);
      } catch {
        toggle(true);
        mode.textContent = '3D újrapróbálása';
      }
    });
  }
  const resize = new ResizeObserver(refresh);
  for (const id of ['roleBanner','accusationTicker','judgeWatchBar']) resize.observe(document.getElementById(id));
  document.getElementById('accusationTicker').addEventListener('transitionend',refresh);
  resize.observe(canvas);
  canvas.onwheel = e => {
    e.preventDefault();
    zoom = clamp(zoom*Math.exp(-e.deltaY*.0015),.78,2.8); refresh();
  };
  canvas.onpointerdown = e => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId,e);
  };
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => fingers.delete(e.pointerId);
  const distance = (a,b) => Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  canvas.onpointermove = e => {
    const old = fingers.get(e.pointerId);
    if (!old) return;
    const other = [...fingers.values()].find(p => p.pointerId !== e.pointerId);
    if (other) zoom = clamp(zoom*distance(e,other)/Math.max(1,distance(old,other)),.78,2.8);
    else {
      yaw = clamp(yaw+(old.clientX-e.clientX)*.005,-.69,.69);
      pitch = clamp(pitch+(e.clientY-old.clientY)*.004,.12,.58);
    }
    fingers.set(e.pointerId,e); refresh();
  };
  function picture(player) {
    const src = window.kbAvatarRoles.getRoleAvatar(player.avatar,player.role).src;
    if (!src) return;
    if (!images.has(src)) {
      const img = new Image();
      img.onload = refresh;
      img.onerror = () => { img.onerror = null; img.src = avatarSrc(player.avatar); };
      img.src = src;
      images.set(src,img);
      if (images.size > 36) images.delete(images.keys().next().value);
    }
    return images.get(src);
  }
  const anchors = new Map();
  window.kbHallAnchor = id => {
    if(simple || !canvas.clientWidth) return null;
    const pos = anchors.get(id);
    if(!pos) return null;
    const rect = canvas.getBoundingClientRect();
    return {x:rect.left+pos.x,y:rect.top+pos.y};
  };
  function draw(now) {
    anchors.clear();
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(2,devicePixelRatio);
    if (canvas.width !== Math.floor(w*ratio)) canvas.width = w*ratio;
    if (canvas.height !== Math.floor(h*ratio)) canvas.height = h*ratio;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const lobby = state.phase === 'lobby', voting = state.phase === 'verdict_vote';
    // A kamera 13 egység sugarú íven mozog. A zoom csak a látószöget változtatja.
    const low = !lobby && h<=520 && w>h;
    const center = h * (lobby ? .52 : low ? .485 : .54);
    const focal = Math.min(w*.92,h * (lobby ? 1.84 : low ? 1.34 : 1.55))*zoom;
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    function project(x,y,z) {
      x -= cx; z -= cz; y -= 1.5;
      const forward = x*sy+z*cy;
      const depth = 13-forward*cp-y*sp;
      const scale = focal/Math.max(.15,depth);
      return [w/2+(x*cy-z*sy)*scale,center+(forward*sp-y*cp)*scale,scale,depth];
    }
    function face(points,color) {
      ctx.fillStyle = color; ctx.beginPath();
      for (const p of points) { const [x,y] = project(...p); ctx.lineTo(x,y); }
      ctx.closePath(); ctx.fill();
    }
    function panel(x,y,z,width,height,color) {
      face([[x,y,z],[x+width,y,z],[x+width,y+height,z],[x,y+height,z]],color);
    }
    function flat(x,y,z,width,length,color) {
      face([[x,y,z],[x+width,y,z],[x+width,y,z+length],[x,y,z+length]],color);
    }
    ctx.fillStyle = '#281816'; ctx.fillRect(0,0,w,h);
    for (let i=-16;i<16;i++) {
      panel(i,0,-7,.98,12,i%2?'#643a2b':'#593225');
      flat(i,0,-7,.99,24,i%2?'#74452e':'#825037');
    }
    for (const x of [-10,-6,6,10]) {
      panel(x-1.42,1,-6.8,2.84,6.4,'#321e19');
      for (let j=0;j<3;j++) for(let k=0;k<4;k++)
        panel(x-1.24+j*.84,1.2+k*1.52,-6.7,.76,1.42,['#ce9060','#efbc7c','#ffd991','#fff1c8'][k]);
    }
    for (const x of [-4,4]) {
      panel(x-.42,0,-6,.84,10,'#b67e48');
      panel(x-.29,0,-5.95,.58,10,'#e4b570');
      panel(x-.61,6.8,-5.9,1.22,.3,'#ffdb8d');
    }
    panel(-3.5,0,-6,7,6.8,'#243339');
    for (const [i,c] of ['#ad3536','#fff0d6','#347457'].entries()) panel(-1.6,6-i*.22,-5.8,3.2,.22,c);
    const [ex,ey,es] = project(0,4.6,-5.8);
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#ffdc87';ctx.font=es*1.5+'px serif';ctx.fillText('⚖',ex,ey);
    flat(-6,.01,-5,12,16,'#d4a45f'); flat(-5.9,.02,-5,11.8,16,'#792f32');
    flat(-5.7,.03,-5,11.4,16,'#bb8355'); flat(-5.65,.04,-5,11.3,16,'#68262c');
    const queue = [], labels = [];
    function desk(x,y,z,width,lit,sides='both') {
      const l=x-width/2,r=x+width/2;
      const edges = sides==='both' ? [l,r] : sides==='left' ? [l] : sides==='right' ? [r] : [];
      for(const side of edges) face([[side,0,z],[side,0,z-.85],[side,y,z-.85],[side,y,z]],'#392019');
      panel(l,0,z,width,y,'#43221a');
      panel(l+.08,.08,z,width-.16,y-.16,lit?'#e7ac39':'#996237');
      panel(l+.13,.13,z,width-.26,y-.26,'#643322');
      const count=Math.ceil(width/2);
      for(let j=0;j<count;j++){
        const start=l+.16+j*(width-.32)/count;
        panel(start,.16,z,(width-.32)/count-.04,y-.32,'#7e4129');
        panel(start+.05,.21,z,(width-.32)/count-.14,y-.42,'#5f301f');
      }
      flat(l-.08,y,z-.95,width+.16,1,lit?'#ffe075':'#bd8150');
      panel(l-.08,y-.1,z+.05,width+.16,.1,'#e1aa63');
    }
    const add = (x,z,paint) => queue.push({depth:project(x,1,z)[3],paint});
    add(0,-3,()=>desk(0,2,-3,5,false));
    const jury = state.players.filter(p => p.role==='juror').length;
    const rows = jury>6 ? 2 : 1;
    const columns = Math.ceil(jury/rows);
    const platform = jury>3 ? .32 : 0;
    const rise = rows===1 ? 0 : lobby ? 1.08 : .24;
    for (const x of [-5,-3,2,4]) add(x,.14,()=>desk(x,.92+platform,.14,1.94,false));
    let nextSeat=0;
    const people = state.players.map(p => {
      if (seats[p.role]) {
        const [x,y,z] = seats[p.role];
        return {p,pos:[x,y || platform,z]};
      }
      const index=nextSeat++, row=Math.floor(index/columns);
      const count=Math.min(columns,jury-row*columns);
      return {p,pos:[(index%columns-(count-1)/2)*1.58,row ? 0 : rise,2.1+row*2.1]};
    });
    // Forgatáskor a hosszú pad közelebbi és távolabbi részei külön takarják az alakokat.
    for(let row=0;row<rows;row++) {
      const z=3+row*2.1;
      for(let i=0;i<6;i++) {
        const x=(i-2.5)*1.58;
        add(x,z,()=>desk(x,.84+(row ? 0 : rise),z,1.58,voting,i===0?'left':i===5?'right':'none'));
      }
    }
    for(const {p,pos:[x,y,z]} of people) add(x,z,()=>{
      const [u,v,s] = project(x,y,z), active = p.id === state.speaker;
      const img = picture(p), height = s*(p.role==='juror'?(lobby?1.95:1.75):2.55);
      anchors.set(p.id,{x:u,y:v-height-5});
      if (active || (voting && p.role==='juror')) {
        const glow=ctx.createRadialGradient(u,v-height*.62,0,u,v-height*.62,height*.82);
        glow.addColorStop(0,'#ffef9a');glow.addColorStop(1,'#ffb94600');
        ctx.fillStyle=glow;ctx.fillRect(u-height,v-height*1.5,height*2,height*2);
      }
      if (img?.naturalWidth && img.src.includes('/avatars/')) {
        // A portré négyzetes, a szerepképpel ellentétben nem átlátszó.
        const radius = height*.28;
        ctx.save();
        ctx.beginPath(); ctx.arc(u,v-height*.67,radius,0,2*Math.PI); ctx.clip();
        ctx.drawImage(img,u-radius,v-height*.67-radius,2*radius,2*radius);
        ctx.restore();
      }
      else if (img?.naturalWidth) ctx.drawImage(img,u-height*.375,v-height,height*.75,height);
      else {ctx.font=s+'px serif';ctx.fillStyle='#ffda87';ctx.fillText('♟',u,v-s);}
      labels.push(()=>{
        const size=clamp(s*.22,10,16), width=clamp(s*1.49,47,158);
        const yy=v-s*.62;
        ctx.fillStyle=active?'#ffe185':'#191514f5';
        ctx.fillRect(u-width/2,yy-size,width,size*2.35);
        ctx.fillStyle=active?'#291912':'#edc786';
        ctx.font='bold '+size+'px system-ui';
        ctx.fillText(active?'● BESZÉL':lobby?'IDÉZVE':roles[p.role],u,yy-size*.44,width-4);
        ctx.fillStyle=active?'#291912':'white';ctx.fillText(p.name,u,yy+size*.7,width-4);
      });
    });
    queue.sort((a,b)=>b.depth-a.depth).forEach(item=>item.paint());
    labels.forEach(paint=>paint());
    if(state.phase==='verdict') {
      const [x,y,s]=project(1.2,2.15,-3);
      const t=clamp((now-strike)/480,0,1);
      ctx.save();ctx.translate(x,y);ctx.rotate(-1.2*(1-t*t));
      ctx.fillStyle='#f4bf61';ctx.fillRect(0,-s*.09,s,.18*s);
      ctx.fillStyle='#301816';ctx.fillRect(.7*s,-.4*s,.55*s,.8*s);
      ctx.fillStyle='#ffd165';ctx.fillRect(.7*s,-.16*s,.55*s,.32*s);ctx.restore();
      if(t<1) refresh();
    }
    const vignette=ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,Math.hypot(w,h)/2);
    vignette.addColorStop(.52,'#12080800');vignette.addColorStop(1,'#120808bb');
    ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
    canvas.dataset.camera=[yaw,pitch,zoom,cx,cz].join(',');
    canvas.dataset.people=people.length;
  }
  window.kbHall = next => {
    const lobby=next.phase==='lobby';
    if (next.phase==='verdict' && state?.phase!=='verdict')
      strike=document.body.classList.contains('reduced-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches ? -Infinity : performance.now();
    state=next;
    const parent=document.querySelector(lobby?'#hallLobby':'#stage');
    if(hall.parentNode!==parent) {
      parent.prepend(hall);
      document.querySelector(lobby?'#hallLobby':'#screen-game .game-main').append(tools);
      fingers.clear();
    }
    refresh();
  };
  if(typeof S!=='undefined' && S) S.phase==='lobby'?displayHall(null):renderStage();
})();
