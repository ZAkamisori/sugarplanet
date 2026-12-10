const $ = selector => document.querySelector(selector);
const canvas = $('canvas'), ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const bossFloor = 275;
const bossSpriteScale = eliosGeometry.scale / 3;
const startFloor = 548, goalFloor = 327;
const courseLength = 36, runSpeed = 2.4;
const hitStopDuration = 0.14, breakthroughDuration = 0.85;
const seedDamage = 0.75, reflectedDamage = 6;
const hitDuration = 0.26, hitLineDuration = 0.6;
const resumedWindup = 0.28;
const lowStanceDuration = 0.34;
const endingFiles = {
  'scene-clear': '05-hallway-clear-chibi',
  'scene-reunion': '06-valzen-gerhard-reunion-chibi'
};
const art = {};
for (const name of ['hall-native','squirrel-idle','squirrel-run','scene-clear','scene-reunion']) {
  const img = new Image();
  img.src = 'assets/' + (endingFiles[name] ?? name) + '.png';
  art[name] = img;
}
const bossSprites = {};
for (const pose of ['idle','windup','hit','low','fallen']) {
  const img = new Image();
  const sprite = { img, pixels: null };
  img.addEventListener('load', () => {
    if(pose==='fallen') return;
    const mask = document.createElement('canvas');
    mask.width = img.naturalWidth;
    mask.height = img.naturalHeight;
    const maskContext = mask.getContext('2d');
    maskContext.drawImage(img,0,0);
    sprite.pixels = maskContext.getImageData(0,0,mask.width,mask.height).data;
  });
  img.src = 'pose-preview/elios-' + pose + '.png';
  bossSprites[pose] = sprite;
}
const completionArt = new Image();
completionArt.src = 'assets/07-gerhard-eating-seeds-chibi.png';
function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const density = Math.min(3, window.devicePixelRatio || 1);
  const width = Math.max(1, Math.round(bounds.width * density));
  const height = Math.max(1, Math.round(bounds.height * density));
  if(canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(width / W, 0, 0, height / H, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
}
resizeCanvas();
new ResizeObserver(resizeCanvas).observe(canvas);
window.addEventListener('resize', resizeCanvas);
let mode = 'intro', x = 180, target = x, hp, hearts, clock, shotTime, nextCast, cast, until, shield, cooldown, flash, lowShown;
let firstReflectionAt = null;
let spreadCast = false, audioContext;
let distance = courseLength, floor = startFloor, bossX = 180;
let hitUntil = 0, hitLineUntil = 0, lowLineUntil = 0, sceneTime = 0;
let lowStartedAt = Infinity;
let shots = [], keys = new Set(), drag, last = performance.now();
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const rect = (x,y,w,h,color) => { ctx.fillStyle=color; ctx.fillRect(Math.round(x),Math.round(y),w,h); };
function draw(name,x,y,w,h,cover=false) {
  const img=art[name];
  if (!img.naturalWidth) return false;
  const ratio=(cover?Math.max:Math.min)(w/img.width,h/img.height);
  const width=Math.round(img.width*ratio), height=Math.round(img.height*ratio);
  ctx.drawImage(img,Math.round(x+(w-width)/2),Math.round(y+(h-height)/2),width,height);
  return true;
}
const maxHP = Number($('#boss').max);
const lines = {
  opening:'どこに行くんだ？ヴァルゼンと遊ぶのは俺だぞ',
  clear:'おい、ふざけるなよ！この齧歯！！',
  reunion:'ん？腹が減ったのか？'
};
function showDialogue(scene) {
  mode=scene;
  $('#dialogue').dataset.scene=scene;
  keys.clear(); drag=null;
  $('header').hidden=scene!=='opening';
  $('footer').hidden=true;
  $('#battle-line').hidden=true;
  $('#hit-line').hidden=true;
  $('#breakthrough').hidden=true;
  $('#speaker').textContent=scene==='reunion'?'ヴァルゼン':'エリオス';
  $('#line').textContent='「'+lines[scene]+'」';
  $('#dialogue').hidden=false;
  $('#advance').focus();
}
function advanceDialogue() {
  if($('#dialogue').hidden) return;
  $('#dialogue').hidden=true;
  if(mode==='clear') {showDialogue('reunion');return;}
  if(mode==='reunion') {finish(true);return;}
  mode='play';
  $('header').hidden=false; $('footer').hidden=false;
}
function reset() {
  x=target=bossX=180;
  hp=maxHP; hearts=4; clock=0; shotTime=0; nextCast=0.85; cast=0; until=0;
  shield=0; cooldown=0; flash=0; shots=[]; lowShown=false;
  distance=courseLength; floor=startFloor; hitUntil=0; hitLineUntil=0; lowLineUntil=0; sceneTime=0;
  firstReflectionAt=null; spreadCast=false; lowStartedAt=Infinity;
  enableAudio();
  updateHUD();
  $('#panel').hidden=true;
  $('#panel').classList.remove('complete');
  showDialogue('opening');
}
function updateHUD() {
  $('#boss').value=hp;
  $('#life').textContent='♥'.repeat(Math.max(0,hearts));
  $('#distance').textContent='ゴールまで '+Math.ceil(distance)+' m';
  $('#shield').classList.toggle('ready',cooldown<=0);
}
function barrier() {
  if(mode==='play' && cooldown<=0) {shield=0.48; cooldown=0.79;}
}
function finish(win,blocked=false) {
  mode=win?'win':'lose'; drag=null;
  $('footer').hidden=true; $('header').hidden=win;
  $('#battle-line').hidden=true;
  $('#hit-line').hidden=true;
  $('#heading').textContent=win?'護衛任務完了':'再挑戦';
  $('#hint').hidden=win;
  $('#hint').textContent=blocked?'エリオスに道を塞がれた。ゴール手前までにHPを削り切ろう。'
    :'エリオスが手を構えたら、光弾に備えよう。';
  $('#start').textContent='もう一度';
  $('#panel').classList.toggle('complete',win);
  $('#panel').hidden=false;
}
function enableAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if(!Audio) return;
  audioContext ??= new Audio();
  if(audioContext.state==='suspended') audioContext.resume().catch(()=>{});
}
function playLandingSound() {
  if(audioContext?.state!=='running') return;
  const start=audioContext.currentTime;
  const tone=audioContext.createOscillator(), gain=audioContext.createGain();
  tone.type='triangle';
  tone.frequency.setValueAtTime(155,start);
  tone.frequency.exponentialRampToValueAtTime(55,start+0.13);
  gain.gain.setValueAtTime(0.001,start);
  gain.gain.exponentialRampToValueAtTime(0.23,start+0.01);
  gain.gain.exponentialRampToValueAtTime(0.001,start+0.16);
  tone.connect(gain).connect(audioContext.destination);
  tone.start(start);
  tone.stop(start+0.17);
}
function damageBoss(amount) {
  hp=Math.max(0,hp-amount);
  hitUntil=clock+hitDuration;
  hitLineUntil=clock+hitLineDuration;
  if(cast===1) until=Math.max(until,hitUntil+resumedWindup);
  if(!lowShown && hp>0 && hp*10<=maxHP*3) {
    lowShown=true;
    lowStartedAt=clock;
    lowLineUntil=clock+1.25;
    if(cast===1) cast=0;
    nextCast=Math.max(nextCast,hitUntil+lowStanceDuration);
  }
}
function bossPose() {
  if(mode==='fallen') return 'fallen';
  if(clock<hitUntil) return 'hit';
  if(cast>0) return 'windup';
  return lowShown?'low':'idle';
}
function seedTouchesBoss(ball, previousX, previousY, previousBossX, sprite) {
  if(!sprite.pixels || ball.y>bossFloor+8 || previousY<bossFloor-176) return false;
  const steps=Math.max(1,Math.ceil(Math.hypot(ball.x-previousX-(bossX-previousBossX),ball.y-previousY)/2));
  const tip=ball.kind==='seed'?4:6;
  const side=ball.kind==='seed'?2:5;
  const { naturalWidth: width, naturalHeight: height }=sprite.img;
  for(let i=0;i<=steps;i++) {
    const t=i/steps;
    const dx=previousX-previousBossX+(ball.x-previousX-bossX+previousBossX)*t;
    const y=previousY+(ball.y-previousY)*t;
    const row=Math.floor(eliosGeometry.anchorY+(y-tip-bossFloor)/bossSpriteScale);
    if(row<0 || row>=height) continue;
    const left=Math.max(0,Math.floor(eliosGeometry.anchorX+(dx-side)/bossSpriteScale));
    const right=Math.min(width-1,Math.floor(eliosGeometry.anchorX+(dx+side)/bossSpriteScale));
    for(let column=left;column<=right;column++) {
      if(sprite.pixels[(row*width+column)*4+3]>=128) return true;
    }
  }
  return false;
}
function bossPositionAt(time) {
  const phaseTime=time+1.15*Math.max(0,time-lowStartedAt);
  return 180+64*Math.sin(phaseTime*1.85);
}
function bossPoint(sourceX,sourceY) {
  return {
    x:bossX+(sourceX-eliosGeometry.anchorX)*bossSpriteScale,
    y:bossFloor+(sourceY-eliosGeometry.anchorY)*bossSpriteScale
  };
}
function updateBossCast() {
  if(cast===2 && clock>=until) cast=0;
  if(clock<hitUntil) return;
  if(cast===0 && clock>=nextCast) {
    cast=1;
    spreadCast=lowShown;
    until=clock+(spreadCast?0.62:0.48);
    return;
  }
  if(cast!==1 || clock<until) return;
  const origin=bossPoint(eliosGeometry.palmX,eliosGeometry.palmY);
  const vy=spreadCast?365:330;
  const flight=(floor-origin.y)/(vy+runSpeed*(startFloor-goalFloor)/courseLength);
  const aim=(x-origin.x)/flight;
  const direction=Math.atan2(aim,vy);
  const speed=Math.hypot(aim,vy);
  const offsets=spreadCast?[-0.26,0,0.26]:[0];
  for(const offset of offsets) {
    const angle=direction+offset;
    shots.push({kind:'orb',x:origin.x,y:origin.y,vx:Math.sin(angle)*speed,vy:Math.cos(angle)*speed});
  }
  cast=2;
  until=clock+0.19;
  nextCast=clock+(spreadCast?1.10:1.24);
}
function update(dt) {
  clock+=dt; shield-=dt; cooldown-=dt; flash-=dt;
  distance=Math.max(0,distance-runSpeed*dt);
  floor=goalFloor+(startFloor-goalFloor)*distance/courseLength;
  const previousBossX=bossX;
  bossX=bossPositionAt(clock);
  const step=(keys.has('ArrowRight')?1:0)-(keys.has('ArrowLeft')?1:0);
  target=clamp(target+step*260*dt,26,W-26);
  x+=clamp(target-x,-520*dt,520*dt);
  if(clock>=shotTime) {
    shots.push({kind:'seed',x,y:floor-25,vx:0,vy:-510});
    shotTime=clock+0.28;
  }
  const sprite=bossSprites[bossPose()];
  shots=shots.filter(ball=>{
    if(hp<=0) return false;
    const previousX=ball.x, previousY=ball.y;
    ball.x+=ball.vx*dt; ball.y+=ball.vy*dt;
    if(ball.kind==='orb' && shield>0 && ball.y>=floor-52 && ball.y<=floor-17 && Math.abs(ball.x-x)<36) {
      firstReflectionAt ??= clock;
      const chest=bossPoint(eliosGeometry.chestX,eliosGeometry.chestY);
      const flight=Math.max(0.025,(ball.y-chest.y)/615);
      const intercept=chest.x-bossX+bossPositionAt(clock+flight);
      ball.kind='return'; ball.vy=-615; ball.vx=(intercept-ball.x)/flight;
      return true;
    }
    if(ball.kind==='orb' && ball.y>=floor-14 && previousY<=floor+4 && Math.abs(ball.x-x)<20) {
      if(flash<=0) {hearts--; flash=0.75;}
      return false;
    }
    if(ball.kind!=='orb' && seedTouchesBoss(ball,previousX,previousY,previousBossX,sprite)) {
      damageBoss(ball.kind==='return'?reflectedDamage:seedDamage);
      return false;
    }
    return ball.y>-20 && ball.y<H+20 && ball.x>-100 && ball.x<W+100;
  });
  if(hp>0 && hearts>0 && distance>0) updateBossCast();
  updateHUD();
  $('#battle-line').hidden=clock>=lowLineUntil;
  $('#hit-line').hidden=clock>=hitLineUntil;
  if(hp<=0) {
    mode='hit-stop'; sceneTime=0; shots=[]; shield=0;
    keys.clear(); drag=null;
    $('#battle-line').hidden=true;
    $('#hit-line').hidden=true;
    $('footer').hidden=true;
  } else if(distance<=0 || hearts<=0) finish(false,distance<=0);
}
function corridor() {
  if(draw('hall-native',0,0,W,H,true)) return;
  rect(0,0,W,H,'#242738');
  rect(115,20,130,220,'#171b2c');
  ctx.fillStyle='#373b50'; ctx.beginPath(); ctx.moveTo(115,210); ctx.lineTo(245,210); ctx.lineTo(360,640); ctx.lineTo(0,640); ctx.fill();
}
function squirrel(name,sx,sy,w,h) {
  if(draw(name,sx,sy,w,h)) return;
  rect(sx+w*.14,sy+h*.15,w*.52,h*.55,'#98502f');
  rect(sx+w*.4,sy+h*.48,w*.46,h*.38,'#bd7643');
  rect(sx+w*.63,sy+h*.42,w*.24,h*.3,'#d58c53');
  rect(sx+w*.78,sy+h*.48,3,3,'#1d1520');
}
function drawBoss() {
  const pose=bossPose();
  const sprite=bossSprites[pose].img;
  if(sprite.naturalWidth) {
    const origin=bossPoint(0,0);
    ctx.drawImage(sprite,origin.x,origin.y,sprite.naturalWidth*bossSpriteScale,sprite.naturalHeight*bossSpriteScale);
  }
  if(mode==='play' && cast===1 && pose==='windup') {
    const palm=bossPoint(eliosGeometry.palmX,eliosGeometry.palmY);
    rect(palm.x-4,palm.y-4,8,8,'#e14d9c');
    rect(palm.x-2,palm.y-2,4,4,'#fff5ff');
    if(spreadCast) {
      rect(palm.x-13,palm.y+3,5,5,'#ff8aba');
      rect(palm.x+9,palm.y+3,5,5,'#ff8aba');
    }
  }
  const startled=firstReflectionAt!==null && clock-firstReflectionAt<0.8;
  if(mode==='play' && startled && pose!=='hit' && clock>=lowLineUntil) {
    rect(bossX+42,bossFloor-154,54,29,'#181629');
    ctx.save();
    ctx.font='bold 17px system-ui';
    ctx.textAlign='center';
    ctx.fillStyle='#f9e7bb';
    ctx.fillText('あ？',bossX+69,bossFloor-134);
    ctx.restore();
  }
}
function paint() {
  if(mode==='clear' || mode==='reunion') {
    rect(0,0,W,H,'#10101d');
    draw(mode==='clear'?'scene-clear':'scene-reunion',0,0,W,H);
    return;
  }
  if(mode==='win') {
    rect(0,0,W,H,'#10101d');
    if(completionArt.naturalWidth) {
      const scale=Math.min(W/completionArt.naturalWidth,H/completionArt.naturalHeight);
      const width=completionArt.naturalWidth*scale, height=completionArt.naturalHeight*scale;
      ctx.drawImage(completionArt,(W-width)/2,(H-height)/2,width,height);
    } else draw('scene-reunion',0,0,W,H);
    return;
  }
  corridor();
  if(mode==='play' || mode==='opening') {
    rect(91,goalFloor+2,178,2,'#dbc28a88');
  }
  drawBoss();
  rect(x-21,floor-4,42,5,'#14111b9c');
  if(flash<=0 || Math.floor(flash*20)%2===0) {
    const size=54+20*distance/courseLength;
    squirrel(mode==='play'||mode==='hit-stop'?'squirrel-run':'squirrel-idle',x-size/2,floor-size+5,size,size);
  }
  if(shield>0) {
    rect(x-34,floor-60,68,39,'#abdefc21');
    ctx.strokeStyle='#c9f1ffc9'; ctx.lineWidth=2;
    ctx.strokeRect(Math.round(x)-34,floor-60,68,39);
    rect(x-32+62*(1-shield/.48),floor-61,8,3,'#fffaff');
  }
  for(const b of shots) {
    if(b.kind==='seed') {rect(b.x-3,b.y-5,6,10,'#342130'); rect(b.x-1,b.y-4,3,8,'#ffd174'); continue;}
    const color=b.kind==='return'?'#63e7ff':'#ff55a8';
    rect(b.x-9,b.y-8,18,17,'#1f122c'); rect(b.x-6,b.y-6,12,13,color); rect(b.x-3,b.y-3,6,7,'#fff8fd');
    if(b.kind==='return') rect(b.x-2,b.y+9,4,11,color);
  }
}
x=target=180; shield=0; flash=0; hp=maxHP; clock=0; cast=0;
function frame(now) {
  const dt=Math.min((now-last)/1000,0.035); last=now;
  if(mode==='play') update(dt);
  else if(mode==='hit-stop') {
    sceneTime+=dt;
    if(sceneTime>=hitStopDuration) {
      mode='fallen'; sceneTime=0;
      $('#breakthrough').hidden=false;
      playLandingSound();
    }
  } else if(mode==='fallen') {
    sceneTime+=dt;
    if(sceneTime>=breakthroughDuration) showDialogue('clear');
  }
  paint(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
$('#start').onclick=reset;
$('#advance').onclick=advanceDialogue;
canvas.addEventListener('click',advanceDialogue);
$('#hand').onclick=()=>$('footer').classList.toggle('left');
$('#shield').onpointerdown=e=>{e.stopPropagation(); barrier();};
$('#shield').onclick=barrier;
function pointerStart(e) {
  if(mode!=='play' || drag || e.target.closest('button')) return;
  e.currentTarget.setPointerCapture(e.pointerId);
  drag={id:e.pointerId,lastX:e.clientX,baseY:e.clientY,swiped:false};
}
function pointerMove(e) {
  if(drag?.id!==e.pointerId) return;
  target=clamp(target+(e.clientX-drag.lastX)*W/canvas.getBoundingClientRect().width,26,W-26);
  drag.lastX=e.clientX;
  if(e.clientY<drag.baseY-22 && !drag.swiped) {barrier(); drag.swiped=true;}
  if(e.clientY>drag.baseY-8) {drag.swiped=false; drag.baseY=e.clientY;}
}
for(const el of [canvas,$('footer')]) {
  el.addEventListener('pointerdown',pointerStart);
  el.addEventListener('pointermove',pointerMove);
  for(const event of ['pointerup','pointercancel','lostpointercapture']) el.addEventListener(event,e=>{if(drag?.id===e.pointerId) drag=null;});
}
window.addEventListener('keydown',e=>{
  if(mode!=='play'||!['ArrowLeft','ArrowRight','Space'].includes(e.code)) return;
  e.preventDefault(); keys.add(e.code); if(e.code==='Space'&&!e.repeat) barrier();
});
window.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('blur',()=>{keys.clear();drag=null;});
