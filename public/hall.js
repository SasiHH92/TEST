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
  const seats = {judge:[0,1,-4],prosecutor:[-2.36,0,-.7],defendant:[2.36,0,-.7],defender:[4.36,0,-.7],witness:[-4.36,0,-.7]};
  const roles = {judge:'BÍRÓ',prosecutor:'ÜGYÉSZ',defendant:'VÁDLOTT',defender:'VÉDŐ',witness:'TANÚ',juror:'ESKÜDT'};
  const presets = [[0,0,1],[0,-4,2.1],[-2.36,-.7,1.9],[2.36,-.7,1.9],[0,2.8,1.2]];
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
  const background = el('canvas');
  let backgroundKey, grainPattern;
  // Az erezet a lap síkjára kerül. Ugyanaz a minta marad a fán kameramozgáskor.
  function timber() {
    if(grainPattern)return grainPattern;
    const tile=el('canvas'), pen=tile.getContext('2d');
    tile.width=512;tile.height=256;
    let seed=603;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    for(let i=0;i<700;i++){
      const y=random()*256,dx=random()*512,len=random()*340+12;
      pen.lineWidth=random()*1.8+.28;
      pen.strokeStyle=i%3?'#30061219':'#ffb96816';
      for(const x of [dx,dx-512]){
        pen.beginPath();
        for(let j=0;j<=16;j++){
          const a=x+len*j/16;
          pen.lineTo(a,y+2*Math.sin(a*Math.PI/128+y*.035)+.6*Math.cos(a*Math.PI/32+y*.25));
        }
        pen.stroke();
      }
    }
    grainPattern=ctx.createPattern(tile,'repeat');
    return grainPattern;
  }
  function draw(now) {
    anchors.clear();
    const w = canvas.clientWidth, h = canvas.clientHeight, ratio = Math.min(2,devicePixelRatio);
    if (canvas.width !== Math.floor(w*ratio)) canvas.width = w*ratio;
    if (canvas.height !== Math.floor(h*ratio)) canvas.height = h*ratio;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const lobby = state.phase === 'lobby', voting = state.phase === 'verdict_vote';
    // A kamera 13 egység sugarú íven mozog. A zoom csak a látószöget változtatja.
    const low = !lobby && h<=520 && w>h;
    const narrow = !lobby && w<h*.8;
    const jury = state.players.filter(p => p.role==='juror').length;
    const packed = !lobby && jury>6;
    const center = h * (lobby ? .52 : cz===-4 ? .61 : low ? .485 : .54);
    const fit = narrow && cz===0 ? (state.players.length<=4 ? 1.34 : 1.07) : .92;
    const fitHeight = low ? (packed ? 1.21 : 1.34) : 1.55;
    const focal = Math.min(w*fit,h * (lobby ? 1.84 : fitHeight))*zoom;
    const tilt = pitch+(narrow && cz===0 ? .14 : 0);
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(tilt), cp = Math.cos(tilt);
    function project(x,y,z) {
      x -= cx; z -= cz; y -= 1.5;
      const forward = x*sy+z*cy;
      const depth = 13-forward*cp-y*sp;
      const scale = focal/Math.max(.15,depth);
      return [w/2+(x*cy-z*sy)*scale,center+(forward*sp-y*cp)*scale,scale,depth];
    }
    const tau = 2*Math.PI;
    function gradient(a,b,...colors) {
      const g=ctx.createLinearGradient(a[0],a[1],b[0],b[1]);
      colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
      return g;
    }
    // A fénycsík a párkánnyal marad párhuzamos oldalnézetben is.
    function band(x,y,z,dy,dz,...colors) {
      const a=project(x,y,z), b=project(x,y+dy,z+dz), edge=project(x+1,y,z);
      const nx=a[1]-edge[1], ny=edge[0]-a[0];
      const t=((b[0]-a[0])*nx+(b[1]-a[1])*ny)/(nx*nx+ny*ny || 1);
      return gradient(a,[a[0]+t*nx,a[1]+t*ny],...colors);
    }
    const vertical = (x,y,z,height,...colors) => band(x,y+height,z,-height,0,...colors);
    const across = (x,y,z,width,...colors) => gradient(project(x,y,z),project(x+width,y,z),...colors);
    function glow(u,v,r,color,aspect=1) {
      ctx.save();
      ctx.translate(u,v); ctx.scale(1,aspect);
      const g=ctx.createRadialGradient(0,0,0,0,0,r);
      g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+'00');
      ctx.fillStyle=g;ctx.fillRect(-r,-r,2*r,2*r);
      ctx.restore();
    }
    function path(points) {
      ctx.beginPath();
      for (const p of points) { const [x,y]=project(...p); ctx.lineTo(x,y); }
      ctx.closePath();
    }
    function face(points,color) {
      path(points);ctx.fillStyle=color;ctx.fill();
    }
    function panel(x,y,z,width,height,color) {
      face([[x,y,z],[x+width,y,z],[x+width,y+height,z],[x,y+height,z]],color);
    }
    function flat(x,y,z,width,length,color) {
      face([[x,y,z],[x+width,y,z],[x+width,y,z+length],[x,y,z+length]],color);
    }
    function grain(x,y,z,width,dy,dz) {
      const a=project(x,y,z), b=project(x+width,y,z), c=project(x,y+dy,z+dz);
      const pattern=timber(),sx=width*150,sy=Math.hypot(dy,dz)*150;
      pattern.setTransform(new DOMMatrix([(b[0]-a[0])/sx,(b[1]-a[1])/sx,(c[0]-a[0])/sy,(c[1]-a[1])/sy,a[0],a[1]]));
      face([[x,y,z],[x+width,y,z],[x+width,y+dy,z+dz],[x,y+dy,z+dz]],pattern);
    }
    function oval(x,y,rx,ry,color) {
      ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,tau);ctx.fillStyle=color;ctx.fill();
    }
    // A hátfal és a bútorok díszei a saját síkjukkal együtt fordulnak.
    function ornament(x,y,z,r,paint) {
      const [u,v]=project(x,y,z), a=project(x+r,y,z), b=project(x,y-r,z);
      ctx.save();ctx.transform(a[0]-u,a[1]-v,b[0]-u,b[1]-v,u,v);
      paint();ctx.restore();
    }
    const brass=['#784220','#ffdc89','#d38d40','#7d421d','#ffd787'];
    function seal(x,y,z,r) {
      ornament(x,y,z,r,()=>{
        const gold=gradient([-.6,-1],[.5,1],'#bd682b','#ffea95','#d99641','#fff0ad','#b86325');
        oval(0,.08,1.08,1.08,'#0c090984');
        oval(0,0,1.03,1.03,gold);
        oval(0,0,.96,.96,'#562816');
        oval(0,0,.91,.91,gold);
        oval(0,0,.87,.87,gradient([0,-1],[0,1],'#0a1c24','#244a4b','#112127'));
        for(let i=0;i<36;i++) oval(.8*Math.cos(i*tau/36),.8*Math.sin(i*tau/36),.018,.018,gold);
        ctx.strokeStyle=ctx.fillStyle=gold;ctx.lineWidth=.055;ctx.lineCap='round';
        ctx.beginPath();ctx.moveTo(0,-.52);ctx.lineTo(0,.43);
        ctx.moveTo(-.25,.48);ctx.lineTo(.25,.48);
        ctx.moveTo(-.51,-.34);ctx.bezierCurveTo(-.3,-.24,-.18,-.46,0,-.36);
        ctx.bezierCurveTo(.18,-.46,.3,-.24,.51,-.34);ctx.stroke();
        oval(0,-.53,.08,.08,gold);oval(0,.42,.16,.06,gold);
        for(const dx of [-.42,.42]) {
          ctx.lineWidth=.023;ctx.beginPath();ctx.moveTo(dx-.22,.13);ctx.lineTo(dx,-.32);ctx.lineTo(dx+.22,.13);ctx.stroke();
          ctx.beginPath();ctx.ellipse(dx,.13,.24,.17,0,0,Math.PI);ctx.fill();
        }
      });
    }
    function windowBay(x) {
      const z=-7, base=1.38, top=5.28, r=1.31;
      const [u,v,s]=project(x,3,z);
      if(u+4*s<0 || u-4*s>w)return;
      const arch=pad=>{
        const arc=[[x-r-pad,base-pad,z],[x+r+pad,base-pad,z]];
        for(let i=0;i<=26;i++) {
          const a=Math.PI*i/26;
          arc.push([x+(r+pad)*Math.cos(a),top+(r+pad)*Math.sin(a),z]);
        }
        return arc;
      };
      face(arch(.26),'#200e10');
      face(arch(.21),vertical(x,1,z,6,'#edb974','#64301c','#bb7441'));
      face(arch(.15),'#351a18');
      ctx.save();path(arch(0));ctx.clip();
      panel(x-r,base,z,2*r,5.4,vertical(x,base,z,5.4,'#6994ae','#cbe3e7','#fff6cf','#ffd18a','#c57742'));
      // Távoli tetők a párában.
      for(let j=0;j<13;j++){
        const left=x-r+j*.21, high=base+.35+.42*(1+Math.sin(j*73+x));
        panel(left,base,z,.21,high-base,'#96535155');
        face([[left,high,z],[left+.11,high+.24,z],[left+.21,high,z]],'#96535155');
      }
      for(const dx of [-.44,.44]) panel(x+dx-.034,base,z,.068,top-base,'#583024');
      for(const y of [2.4,3.8,top]) panel(x-r,y,z,2*r,.075,'#46211b');
      for(let j=1;j<=5;j++){
        const a=j*Math.PI/6;
        face([[x-.035,top,z],[x+r*Math.cos(a)-.028,top+r*Math.sin(a),z],
          [x+r*Math.cos(a)+.028,top+r*Math.sin(a),z],[x+.035,top,z]],'#48271c');
      }
      ornament(x,top,z,.49,()=>{oval(0,0,1,1,'#48271c');oval(0,0,.85,.85,'#fff6ca')});
      panel(x-r,base,z,2*r,5.4,across(x-r,base,z,2*r,'#35152470','#edaa5100','#fff3ad2a','#35152480'));
      ctx.restore();
      panel(x-1.6,1.12,z+.08,3.2,.22,vertical(x,1.12,z,.22,'#ffcb7a','#9a522a','#341818'));
      glow(u,v,2.4*s,'#ffba5470',1.45);
    }
    function pilaster(x) {
      const z=-6.54;
      panel(x-.65,0,-6.95,1.1,10,'#17081088');
      panel(x-.4,0,z,.8,10,across(x-.4,1,z,.8,'#251113','#8f4425','#49201a','#2e1214','#9d512d'));
      for(let i=-2;i<=2;i++) {
        const a=x+i*.124-.05;
        panel(a,1,z,.1,5.88,across(a,1,z,.1,'#1c0c10','#54231a','#a75b2f'));
      }
      for(const y of [.15,.89,6.85,7.23]){
        panel(x-.49,y,z,.98,.18,vertical(x,y,z,.18,...brass));
        panel(x-.54,y+.18,z,1.08,.1,'#3b1715');
      }
      const [u,v,s]=project(x,3.55,z+.12);
      ornament(x,3.55,z+.12,.24,()=>{
        oval(0,.88,.72,1.3,'#2d1414');oval(0,.88,.56,1.12,gradient([-1,0],[1,0],...brass));
        oval(0,.88,.43,.98,'#511e14');
        ctx.fillStyle='#ffcf64';ctx.fillRect(-.12,.4,.24,1.5);
        oval(0,.75,.66,.29,gradient([-1,0],[1,0],...brass));
        oval(0,0,.83,.97,'#fff6d5');
      });
      glow(u,v,s*1.35,'#ff943aa3');glow(u,v,s*.46,'#fffcd6');
    }
    function backWall() {
      ctx.fillStyle='#1f1016';ctx.fillRect(0,0,w,h);
      panel(-34,0,-7,68,24,vertical(0,0,-7,11,'#21131a','#462220','#9a4f30','#371315'));
      for(let x=-20;x<20;x+=2) {
        panel(x,.1,-7,2,1.03,'#240f12');
        panel(x+.06,.18,-7,1.88,.84,'#884226');
        panel(x+.1,.22,-7,1.8,.76,vertical(x,.22,-7,.76,'#311414','#683222'));
      }
      for(const sign of [-1,1]) {
        for(let x=6;x<19;x+=4)windowBay(sign*x);
        for(let x=4;x<=20;x+=4)pilaster(sign*x);
      }
      panel(-3.55,0,-6.94,7.1,7.2,across(-3.55,2,-6.94,7.1,'#100e16','#164047','#102631','#164047','#100e16'));
      for(const sign of [-1,1]){
        for(const dx of [1.73,1.8,3.33]) panel(sign*dx,0,-6.9,.024,7.2,'#daa8669e');
        // Redőzött zászlók aranyrojttal.
        const x=sign*2.56-.55;
        for(const [i,c] of ['#ad2136','#ffedcd','#15604c'].entries()) {
          panel(x,5.33-i*1.15,-6.85,1.1,1.15,c);
        }
        for(let j=0;j<4;j++) panel(x+.275*j,3.03,-6.85,.275,3.45,
          across(x+.275*j,3,-6.85,.275,'#32132188','#ffbb5526','#31081488'));
        panel(x,2.96,-6.85,1.1,.07,'#e1a546');
        panel(x-.12,6.48,-6.85,1.34,.08,'#edba69');
      }
      for(const y of [7.05,7.45,8.85]) {
        panel(-28,y,-6.4,56,.36,vertical(0,y,-6.4,.36,'#df9951','#602817','#341818','#141018'));
        panel(-28,y+.29,-6.4,56,.035,'#ffc980');
      }
      const [u,v,s]=project(0,4.92,-6.78);
      glow(u,v,s*2.7,'#ffbe5a56');seal(0,4.92,-6.78,1.06);
      panel(-30,0,-6.4,60,.18,vertical(0,0,-6.4,.18,'#8d4a2d','#220f12'));
    }
    function floor() {
      flat(-38,0,-7,76,45,'#30151a');
      const boards=['#814329','#8d4a2d','#743621','#9d5431','#743a25'];
      for(let j=0;j<28;j++){
        const z=-7+j*.71;
        for(let i=0;i<10;i++){
          flat((i-5)*3.9+j%2*1.95,0,z,3.88,.695,boards[(j*19+i*7)%5]);
        }
      }
      flat(-18,0,-7,36,21,gradient(project(0,0,-7),project(0,0,6),'#160d16bd','#d5692314','#1e0f1a9c'));
      const carpet=(d,c)=>flat(-5.96+d,0,-5.7+d,11.92-2*d,15-2*d,c);
      carpet(0,'#2d1115');carpet(.045,'#cb8742');carpet(.085,'#682328');carpet(.34,'#c68648');
      carpet(.37,'#4e1422');carpet(.46,across(-5.5,0,1,11,'#55152a','#9b2933','#72162b','#8c2431','#501425'));
      const diamond=(x,z,a,b,c)=>face([[x-a,0,z],[x,0,z-b],[x+a,0,z],[x,0,z+b]],c);
      for(const side of [-1,1]) {
        for(let j=0;j<38;j++)diamond(5.75*side,j*.38-5.3,.085,.14,'#dc9e52');
      }
      for(let i=-6;i<=6;i++)for(let j=-5;j<10;j++) {
        const x=i*.82+j%2*.41,z=j*.85;
        diamond(x,z,.12,.17,'#e0a35935');diamond(x,z,.056,.09,'#510b1d87');
      }
      for(const z of [-1.25,6.18]){
        for(const [d,c] of [[1.82,'#e5a05677'],[1.76,'#621329'],[1.58,'#af5a3f'],[1.51,'#641626']]) {
          diamond(0,z,d*1.65,d,c);
        }
        for(let i=0;i<16;i++){
          const a=i*tau/16;
          diamond(.86*Math.cos(a),z+.68*Math.sin(a),.18,.24,'#eba04d8a');
        }
        diamond(0,z,.55,.44,'#eeb75eac');diamond(0,z,.33,.28,'#6e1226');
      }
      // A rácsok között beeső fény a padlóra vetül.
      for(const side of [-1,1])for(let i=0;i<3;i++){
        const x=side*(5.05+i*.88), to=side*(-1.8+i*.88);
        const point=(t,dx)=>[x+(to-x)*t+side*dx,0,-6.8+13*t];
        const sun=gradient(project(...point(0,0)),project(...point(1,0)),'#ffb3520b','#ffb25462','#ffe49a00');
        for(let j=0;j<4;j++) {
          const t=j*.25;
          face([point(t,0),point(t,.77),point(t+.23,.77),point(t+.23,0)],sun);
        }
      }
      for(const side of [-1,1]) {
        const a=project(side*6,5,-6.9),b=project(side*1,0,1);
        const haze=gradient(a,b,'#ffe7a400','#ffcf740a','#ffd57e00');
        for(let i=0;i<9;i++){
          const d=i*.12;
          face([[side*(5.2-d),6,-6.9],[side*(6.8+d),6,-6.9],[side*(4+d),0,2],[side*(1-2*d),0,2]],haze);
        }
        for(let i=1;i<=68;i++){
          const t=(i*41%71)/71;
          const [u,v,s]=project(side*(6-t*3+Math.sin(i*84+side)*1.3),5-4*t,-6+6*t);
          const r=s*(.006+.011*(i%3)/2);
          oval(u,v,r,r,'#fff3b861');
        }
      }
    }
    // Az oldalfal könyvszekrényei nagyobb elfordulásnál kerülnek képbe.
    function library(sign) {
      const x=sign*11.85;
      if((project(x,1,-7)[0]-w/2)*sign>w/2)return;
      const side=(z,y,d,h,c)=>face([[x,y,z],[x,y,z+d],[x,y+h,z+d],[x,y+h,z]],c);
      side(-7,0,25,24,'#1b0e13');
      const colors=['#80402a','#553632','#273539','#49212a','#66301a'];
      for(let j=0;j<7;j++){
        const z=-7+3*j;
        if((project(x,1,z)[0]-w/2)*sign>w/2)break;
        side(z,0,3,7,vertical(x,0,z,7,'#3b1715','#120a12','#49211b'));
        for(let k=0;k<5;k++) {
          const y=1.2+k*.95;
          for(let i=0;i<13;i++){
            const dx=z+.25+i*.193;
            side(dx,y,.18,.55+Math.abs(Math.sin(j+i*78+k))*.23,colors[(i+2*k+j)%5]);
            side(dx,y+.14,.18,.028,'#c38d4b');
          }
          side(z,y-.09,3,.1,vertical(x,y-.09,z,.1,'#c07436','#321012'));
          side(z,y,3,.85,vertical(x,y,z,.85,'#170810b5','#ff923811','#30111a52'));
        }
        side(z,0,.24,7,'#4e2118');
        side(z,.15,3,.1,'#925531');
        side(z,6.1,3,.2,vertical(x,6.1,z,.2,...brass));
      }
    }
    function shadow(x,z,width,height) {
      // A bútor lábánál sötét, távolabb lágyabb a két ablak árnyéka.
      const l=x-width/2,r=x+width/2;
      for(const side of [-1,1]) {
        const dx=(x*.13+side*.79)*height, dz=height*1.16;
        const shade=band(x,0,z,0,dz,'#18091ab8','#1f091a00');
        face([[l,0,z-.95],[r,0,z-.95],[r+Math.max(0,dx),0,z+dz-.95],
          [r+dx,0,z+dz],[l+dx,0,z+dz],[l+Math.min(0,dx),0,z+dz-.95]],shade);
      }
      for(const t of [.4,.3,.22,.15,.1,.06,.03])flat(l-t,0,z-.92-t,width+2*t,.95+2*t,'#10061326');
    }
    function desk(x,y,z,width,lit,sides='both') {
      const l=x-width/2,r=x+width/2,judge=z===-3;
      const edges = sides==='both' ? [l,r] : sides==='left' ? [l] : sides==='right' ? [r] : [];
      for(const side of edges) face([[side,0,z],[side,0,z-.95],[side,y,z-.95],[side,y,z]],
        vertical(side,0,z,y,'#2b1112','#552417','#190c12'));
      const rail=(base,h,...colors)=>panel(l,base,z,width,h,vertical(x,base,z,h,...colors));
      rail(0,y,'#210f0e','#854023','#401814','#241015');
      const count=Math.ceil(width/2), step=width/count;
      for(let j=0;j<count;j++){
        const a=l+.12+j*step, wide=step-.24, high=y-.43;
        panel(a,.2,z,wide,high,vertical(a,.2,z,high,'#220d11','#552113','#c27739'));
        panel(a+.035,.235,z,wide-.07,high-.07,vertical(a,.235,z,high,'#bb7036','#582115','#2e1010'));
        panel(a+.075,.275,z,wide-.15,high-.15,vertical(a,.275,z,high,'#321514','#78351d','#5f2219','#361418'));
        grain(a+.075,.275,z,wide-.15,high-.15,0);
        const b=a-.168;
        panel(b,.16,z,.096,y-.33,across(b,.16,z,.096,...brass));
      }
      rail(0,.15,'#a5562e','#512018','#190c0e');
      rail(.15,.024,'#d6914b','#8d4e29');
      rail(y-.21,.19,'#11080b','#431510','#984423');
      panel(l,y-.165,z,width,.023,'#df9f54');
      flat(l-.035,y,z-.95,width+.07,1.04,
        band(x,y,z-.95,0,1.04,'#f9b966','#a4582e','#b86a3c','#783221'));
      grain(l,y,z-.95,width,0,1.04);
      flat(l,y,z-.93,width,.99,across(-5,y,z,10,'#ffe5a038','#40151c65','#ffd08830'));
      panel(l-.035,y-.11,z+.09,width+.07,.11,vertical(x,y-.11,z+.09,.11,
        ...(lit?['#ffffff','#fff195','#ffaf23']:['#ffcc7c','#b96b33','#482017','#8a4122'])));
      if(judge) {
        for(const a of [-2.4,-.92,.92,2.4]) {
          panel(a-.115,.15,z,.23,1.65,across(a-.115,.15,z,.23,'#2d1110','#aa592a','#783218','#2b0f10'));
          for(const b of [.18,1.61])panel(a-.14,b,z,.28,.14,vertical(a,b,z,.14,...brass));
        }
        seal(0,.86,z,.47);
      }
    }
    function blotter(x,y,z,width) {
      flat(x-width/2,y,z-.75,width,.65,'#311113');
      flat(x-width/2+.03,y,z-.72,width-.06,.58,'#cb9053');
      flat(x-width/2+.045,y,z-.70,width-.09,.54,band(x,y,z-.70,0,.54,'#0b181e','#184041','#11262e'));
      const [u,v,s]=project(x,y,z-.78);
      glow(u,v,width*.5*s,'#14080dd6',.18);
    }
    function chair(x,y,z,judge) {
      const [u,v,s]=project(x,y+.22,z);
      glow(u,v,s*.95,'#1e060f9e',1.14);
      ornament(x,y,z,judge ? .91 : .64,()=>{
        const leather=gradient([-1,0],[1,0],'#310f18','#ac3432','#4a101b','#86202b','#2d101a');
        const gold=gradient([0,-1.2],[0,.6],...brass);
        for(const [d,c] of [[0,'#2b1010'],[.04,gold],[.085,'#552314'],[.17,leather]]) {
          ctx.fillStyle=c;ctx.beginPath();
          ctx.roundRect(-1+d,-1.1+d,2-2*d,2.4,[.38,.38,.04,.04]);ctx.fill();
        }
        for(const sign of [-1,1]){
          for(let i=0;i<10;i++)oval(sign*.75,i*.155-.68,.025,.025,'#e1a455');
          if(judge){
            ctx.fillStyle=gold;ctx.fillRect(sign*.91-.042,-.96,.084,2.12);
            oval(sign*.91,-.97,.086,.12,gold);
          }
        }
      });
    }
    function books(x,y,z) {
      const [u,v,s]=project(x,y,z);
      glow(u,v,s*.73,'#1a0910cc',.23);
      for(const [i,c] of ['#63181e','#173934','#4e1915'].entries()){
        const a=x-.4+.05*Math.sin(i*5), b=y+i*.135;
        panel(a,b,z,.8,.14,c);
        panel(a,b+.105,z,.8,.018,'#d08746');
        for(const dx of [.08,.12,.68,.72])panel(a+dx,b+.02,z,.012,.08,'#ffcc7b');
        panel(a+.29,b+.05,z,.22,.02,'#ffc075');
        flat(a,b+.14,z-.49,.8,.49,c);
      }
    }
    function papers(x,y,z) {
      flat(x-.32,y,z-.34,.72,.54,'#27151499');
      for(const [dx,dz,c] of [[.06,.04,'#ba814b'],[0,0,'#e7c495'],[-.03,-.05,'#fff0c8']])
        flat(x-.31+dx,y,z-.36+dz,.6,.44,c);
      for(let i=0;i<4;i++)flat(x-.25,y,z-.32+.065*i,i===3?.23:.41,.02,'#875741a3');
      flat(x+.16,y,z-.29,.039,.41,'#25151a');
    }
    function lamp(x,y,z) {
      const [u,v,s]=project(x,y,z);
      glow(u,v,s*.94,'#ffdc6bb0',.29);
      oval(u,v,s*.26,s*.077,'#200f10b8');
      ornament(x,y,z,1,()=>{
        const metal=gradient([-.22,0],[.22,0],...brass);
        oval(0,0,.2,.06,metal);oval(0,-.045,.14,.041,'#57332a');
        ctx.fillStyle=metal;ctx.fillRect(-.032,-.51,.064,.49);
        oval(0,-.13,.061,.092,metal);
        ctx.strokeStyle='#e49d48';ctx.lineWidth=.024;
        ctx.beginPath();ctx.ellipse(0,-.43,.37,.14,0,0,Math.PI);ctx.stroke();
        ctx.fillStyle=gradient([0,-.62],[0,-.35],'#083534','#4dfab9','#098066','#023434','#9bed83');
        ctx.beginPath();ctx.roundRect(-.34,-.62,.68,.26,[.14,.14,.035,.035]);ctx.fill();
        oval(0,-.36,.32,.034,'#fff6b8');
      });
      glow(u,v-.3*s,s*.63,'#fff3964a');
    }
    function gavel() {
      const [u,v,s]=project(1.02,2,-3.3);
      oval(u+.35*s,v,s*.33,s*.097,'#211011');
      oval(u+.35*s,v-.045*s,s*.3,s*.077,'#824529');
      const t=state.phase==='verdict'?clamp((now-strike)/480,0,1):1;
      ctx.save();ctx.translate(u-.24*s,v-.14*s);ctx.scale(s,s);ctx.rotate(-1.26*(1-t*t)-.12);
      ctx.fillStyle=gradient([0,-.05],[0,.05],'#ffcd72','#904527','#211015');ctx.fillRect(-.07,-.05,.72,.1);
      ctx.fillStyle=gradient([.42,0],[.81,0],'#230e10','#bd7335','#622415','#260e0e');
      ctx.fillRect(.43,-.21,.36,.42);
      for(const dy of [-.21,-.07,.17]) {
        ctx.fillStyle=gradient([.41,0],[.81,0],...brass);ctx.fillRect(.41,dy,.4,dy===-.07?.14:.04);
      }
      ctx.restore();
      if(t<1)refresh();
    }
    const queue = [], labels = [];
    const add = (x,z,paint) => queue.push({depth:project(x,1,z)[3],paint});
    const rows = jury>6 ? 2 : 1;
    const columns = Math.ceil(jury/rows);
    const platform = packed ? .68 : jury>3 ? .32 : 0;
    const rise = rows===1 ? 0 : lobby ? 1.08 : .24;
    // Statikus kameránál a háttér és az árnyékok egyetlen képréteget alkotnak.
    const key=[w,h,ratio,center,focal,yaw,tilt,cx,cz,platform,rows,rise].join('/');
    if(backgroundKey!==key) {
      backWall();floor();library(-1);library(1);
      shadow(0,-3,5,2);
      for(const x of [-3.36,3.36])shadow(x,.14,4,.92+platform);
      for(let row=0;row<rows;row++)shadow(0,3+row*2.1,9.48,.84+(row?0:rise));
      if(background.width!==canvas.width)background.width=canvas.width;
      if(background.height!==canvas.height)background.height=canvas.height;
      background.getContext('2d').drawImage(canvas,0,0);
      backgroundKey=key;
    } else ctx.drawImage(background,0,0,w,h);
    add(0,-4.55,()=>chair(0,2.47,-4.55,true));
    add(0,-3,()=>{
      desk(0,2,-3,5,false);blotter(0,2,-3,1.65);papers(-.17,2,-3.36);
      lamp(-1.83,2,-3.42);gavel();
    });
    for (const x of [-4.36,-2.36,2.36,4.36]) add(x,.14,()=>{
      const y=.92+platform;
      const left = x===-4.36 || x===2.36;
      desk(x,y,.14,2,false,left?'left':'right');
      blotter(x,y,.14,1.38);
      if(Math.abs(x)>3) {
        lamp(x+Math.sign(x)*.73,y,-.4);
        if(!state.players.some(p=>seats[p.role]?.[0]===x))books(x-Math.sign(x)*.23,y,-.04);
      }
      else papers(x+Math.sign(x)*.46,y,-.22);
    });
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
        add(x,z,()=>{
          const y=.84+(row ? 0 : rise);
          desk(x,y,z,1.58,voting,i===0?'left':i===5?'right':'none');
          blotter(x,y,z,1.22);
          if(!jury && (i===0 || i===5))papers(x,y,z-.34);
        });
      }
    }
    function namePlate(p,u,v,s,active,spacing) {
      const size=clamp(s*.212,9,16), width=Math.min(clamp(s*1.43,43,146),Math.max(37,spacing-4));
      const lift=packed && p.role==='juror' ? .68 : .51;
      const yy=v-s*lift, left=u-width/2, top=yy-size*1.06, height=size*2.37;
      const accent={judge:'#ffd478',defendant:'#ffac61',prosecutor:'#ff8981',defender:'#7ec9ff',witness:'#76e8b3',juror:'#c4b1ff'};
      ctx.save();
      ctx.beginPath();ctx.roundRect(left,top,width,height,size*.35);
      ctx.shadowColor='#100711cc';ctx.shadowBlur=ratio*size*.4;ctx.shadowOffsetY=ratio*2;
      const colors=active?['#fff6b8','#ffba40']:['#30272a','#13121bef'];
      ctx.fillStyle=gradient([u,top],[u,top+height],...colors);ctx.fill();
      ctx.shadowColor='transparent';
      ctx.lineWidth=active?1.5:1;ctx.strokeStyle=active?'#fffad1':'#d7a564bf';ctx.stroke();
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=active?'#502409':lobby?'#eccc88':accent[p.role];
      ctx.font='800 '+size*.8+'px system-ui';
      ctx.fillText(active?'● BESZÉL':lobby?'IDÉZVE':roles[p.role],u,yy-size*.44,width-5);
      ctx.fillStyle=active?'#241414':'#fff8e9';ctx.font='700 '+size+'px system-ui';
      ctx.fillText(p.name,u,yy+size*.6,width-6);
      ctx.restore();
    }
    for(const {p,pos:[x,y,z]} of people) {
      if(p.role!=='judge' && p.role!=='juror')add(x,z-.45,()=>chair(x,y+1.05,z-.45,false));
      add(x,z,()=>paintPerson(p,x,y,z));
    }
    function paintPerson(p,x,y,z) {
      const [u,v,s] = project(x,y,z), active = p.id === state.speaker;
      const img = picture(p), height = s*(p.role==='juror'?(lobby?1.95:1.75):2.55);
      anchors.set(p.id,{x:u,y:v-height-5});
      const lit=active || (voting && p.role==='juror');
      if(lit) glow(u,v-height*.62,height*.61,'#ffde72db',1.18);
      ctx.save();
      ctx.shadowColor=lit?'#ffcd55':'#180810d9';ctx.shadowBlur=ratio*height*.073;
      ctx.shadowOffsetY=lit?0:ratio*height*.04;
      if (img?.naturalWidth && img.src.includes('/avatars/')) {
        const radius = height*.247, mid=v-height*.64;
        const metal=gradient([u-radius,mid-radius],[u+radius,mid+radius],...brass);
        oval(u,mid,radius*1.1,radius*1.1,metal);
        ctx.shadowColor='transparent';
        oval(u,mid,radius*1.055,radius*1.055,'#192e48');
        ctx.beginPath(); ctx.arc(u,mid,radius,0,tau); ctx.clip();
        ctx.drawImage(img,u-radius,mid-radius,2*radius,2*radius);
      }
      else if (img?.naturalWidth) ctx.drawImage(img,u-height*.375,v-height,height*.75,height);
      else {ctx.font=s+'px serif';ctx.textAlign='center';ctx.fillStyle='#ffda87';ctx.fillText('♟',u,v-s);}
      ctx.restore();
      let spacing=Infinity;
      for(const {pos:[px,py,pz]} of people) {
        if(pz===z && px!==x)spacing=Math.min(spacing,Math.abs(u-project(px,py,pz)[0]));
      }
      labels.push(()=>namePlate(p,u,v,s,active,spacing));
    }
    queue.sort((a,b)=>b.depth-a.depth).forEach(item=>item.paint());
    const vignette=ctx.createRadialGradient(w/2,h*.51,0,w/2,h*.51,Math.hypot(w,h)/2);
    vignette.addColorStop(.46,'#10061800');vignette.addColorStop(.8,'#10061844');vignette.addColorStop(1,'#0c0415cd');
    ctx.fillStyle=vignette;ctx.fillRect(0,0,w,h);
    labels.forEach(paint=>paint());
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
