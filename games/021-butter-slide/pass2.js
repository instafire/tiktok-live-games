/* Pass-2 presentation layer — hero UI, juice, tension, attract, recap.
   Reads state via window.__tiklive.state(); never writes scoring,
   event mapping, persistence or test sequences. */

(function(){'use strict';var stage=document.getElementById('stage');if(!stage||!window.TikLive)return;
function $(id){return document.getElementById(id);}
function state(){try{return window.__tiklive.state()||{};}catch(e){return{};}}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
var hero=document.createElement('div');hero.className='p2-hero';
hero.innerHTML='<div class="p2-face">🧈</div><div class="p2-hero-main"><div class="p2-hero-label"></div><div class="p2-hero-value"><span class="p2-hero-num">0</span><span class="p2-hero-suffix"></span></div><div class="p2-hero-sub"></div><div class="p2-hero-track"><div class="p2-hero-fill"></div></div></div>';
var anchor=$('bs-top');if(anchor&&anchor.parentNode)anchor.parentNode.insertBefore(hero,anchor.nextSibling);else stage.appendChild(hero);
var prompt=document.createElement('div');prompt.className='p2-prompt';var bottom=$('bs-bottom');
if(bottom&&bottom.parentNode)bottom.parentNode.insertBefore(prompt,bottom);else stage.appendChild(prompt);
var vignette=document.createElement('div');vignette.className='p2-vignette';stage.appendChild(vignette);
var fxCanvas=document.createElement('canvas');fxCanvas.className='p2-fx';fxCanvas.width=540;fxCanvas.height=960;stage.appendChild(fxCanvas);
var fx=fxCanvas.getContext('2d');fx.scale(.5,.5);
var tension=document.createElement('div');tension.className='p2-tension hidden';stage.appendChild(tension);
var comboEl=document.createElement('div');comboEl.className='p2-combo hidden';
comboEl.innerHTML='<div class="p2-combo-title"></div><div class="p2-combo-track"><div class="p2-combo-fill"></div></div>';stage.appendChild(comboEl);
var mute=document.createElement('button');mute.className='p2-mute';mute.type='button';
function paintMute(){var m=TikLive.audio.isMuted();mute.textContent=m?'🔇':'🔊';mute.title=m?'Unmute sound':'Mute sound';mute.setAttribute('aria-label',mute.title);}
mute.addEventListener('click',function(){TikLive.audio.setMuted(!TikLive.audio.isMuted());paintMute();});paintMute();stage.appendChild(mute);
var faceEl=hero.querySelector('.p2-face'),labelEl=hero.querySelector('.p2-hero-label'),numEl=hero.querySelector('.p2-hero-num'),
suffixEl=hero.querySelector('.p2-hero-suffix'),subEl=hero.querySelector('.p2-hero-sub'),fillEl=hero.querySelector('.p2-hero-fill'),
comboTitle=comboEl.querySelector('.p2-combo-title'),comboFill=comboEl.querySelector('.p2-combo-fill');
var FACES={"idle": "🧈", "joy": "😋", "wow": "🤩", "danger": "🥵", "attract": "😴"},ATTRACT=["👀 NEW? Comment a direction — likes tilt the pan that way!", "🧈 Coat all 4 corners before the butter melts away!", "🎁 Small = butter pat • Medium = spatula • Large = ice freeze"];
var lastEventAt=0,combo=0,bestCombo=0,comboUntil=0,faceUntil=0,faceMood='idle';
var shownNum=null,targetNum=0,heroKey='',prevRank=null,prevTension='',attractStep=-1,parts=[],ambient=[];
for(var ai=0;ai<8;ai++)ambient.push({x:Math.random()*1080,y:Math.random()*1920,r:26+Math.random()*70,sp:.12+Math.random()*.4,ph:Math.random()*6.28});
var actx=null;
function sfx(power,kind){if(TikLive.audio.isMuted())return;try{var AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
if(!actx)actx=new AC();if(actx.state==='suspended'){var p=actx.resume();if(p&&p.catch)p.catch(function(){});}
var base=320*(1+(power-1)*.28+Math.min(combo,8)*.035)*(kind==='bad'?.62:1);
[0,power>=3?.11:-1].forEach(function(delay,i){if(delay<0)return;var t0=actx.currentTime+delay,o=actx.createOscillator(),g=actx.createGain();
o.type='triangle';o.frequency.setValueAtTime(base*(i?1.5:1),t0);
o.frequency.exponentialRampToValueAtTime(Math.max(40,base*1.7*(i?1.5:1)),t0+.22);
g.gain.setValueAtTime(.028+power*.014,t0);g.gain.exponentialRampToValueAtTime(.001,t0+.24+power*.05);
o.connect(g);g.connect(actx.destination);o.start(t0);o.stop(t0+.4);});}catch(e){}}
var COLS=["#ffd60a", "#ffb703", "#ff8fab", "#fff3b0", "#e4572e"];
function burst(x,y,power){var n=8+power*10;for(var i=0;i<n;i++){var a=Math.random()*6.283,sp=2.2+Math.random()*(3.4+power*1.7);
parts.push({x:x,y:y,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-3.6-power,life:1,decay:.011+Math.random()*.013,
r:5+Math.random()*(6+power*2.5),col:COLS[i%COLS.length],rot:Math.random()*6.28,vr:(Math.random()-.5)*.32});}
if(parts.length>340)parts.splice(0,parts.length-340);}
function drawShape(p){fx.save();fx.translate(p.x,p.y);fx.rotate(p.rot);fx.globalAlpha=Math.max(0,Math.min(1,p.life));
fx.fillStyle=p.col;fx.strokeStyle=p.col;fx.beginPath();fx.moveTo(0,-p.r*1.25);fx.quadraticCurveTo(p.r*.85,-p.r*.1,p.r*.62,p.r*.55);fx.quadraticCurveTo(0,p.r*1.15,-p.r*.62,p.r*.55);fx.quadraticCurveTo(-p.r*.85,-p.r*.1,0,-p.r*1.25);fx.fill();fx.beginPath();fx.arc(-p.r*.25,-p.r*.15,p.r*.22,0,6.283);fx.fillStyle='rgba(255,255,255,.75)';fx.fill(); fx.restore();fx.globalAlpha=1;}
function floatText(text,power,kind){var d=document.createElement('div');d.className='p2-float'+(kind==='bad'?' bad':'');
d.textContent=text;var olds=stage.querySelectorAll('.p2-float');if(olds.length>2)olds[0].remove();d.style.left=(330+Math.random()*420)+'px';d.style.top=(560+Math.random()*300)+'px';
d.style.fontSize=(34+power*11)+'px';stage.appendChild(d);
if(d.animate)d.animate([{transform:'translate(-50%,26px) scale(.55) rotate(-3deg)',opacity:0},
{transform:'translate(-50%,0) scale(1.16) rotate(1.5deg)',opacity:1,offset:.28},
{transform:'translate(-50%,-34px) scale(1)',opacity:1,offset:.55},
{transform:'translate(-50%,-190px) scale(.96)',opacity:0}],{duration:1650,easing:'cubic-bezier(.2,.9,.25,1)'});
setTimeout(function(){if(d.parentNode)d.parentNode.removeChild(d);},1750);}
function shake(power,kind){var el=document.querySelector('#bs-stove');
if(el&&el.animate){var m=(kind==='bad'?1.35:1)*(3+power*4);el.animate([{transform:'scale(1,1)'},{transform:'scale(1.025,.965) translateY('+(m*.7)+'px)',offset:.3},{transform:'scale(.99,1.02) translateY(-'+(m*.4)+'px)',offset:.6},{transform:'scale(1,1)'}],{duration:380+power*90,easing:'ease-out'});}
if(hero.animate)hero.animate([{transform:'scale(1,1)'},{transform:'scale('+(1+power*.018)+','+(1-power*.03)+')',offset:.35},
{transform:'scale('+(1-power*.008)+','+(1+power*.02)+')',offset:.65},{transform:'scale(1,1)'}],{duration:420,easing:'ease-out'});}
function react(text,power,kind){power=power||1;burst(340+Math.random()*400,560+130,power);
if(text)floatText(text,power,kind);shake(power,kind);sfx(power,kind);
faceMood=kind==='bad'?'danger':(power>=3?'wow':'joy');faceUntil=Date.now()+1250;}

function heroOf(s){return{key:'corners',label:'🧈 CORNERS COATED',num:s.cornersCoated||0,suffix:' / '+(s.cornerCount||4),sub:'Butter '+Math.round(s.butter||0)+'  •  Pan '+Math.round(s.temp||0)+'°  •  '+Math.ceil(s.timeLeft||0)+'s left',pct:(s.cornersCoated||0)/(s.cornerCount||4)*100};}
function tensionOf(s){if(s.frozen)return'❄️ FROZEN — the butter cannot slide!';if(s.cornersCoated===3)return'🔥 ONE CORNER LEFT — coat it!';if((s.temp||0)>=85)return'🌡️ PAN NEAR BURNING — finish fast!';if((s.butter||100)<=25&&s.status==='playing')return'🧈 BUTTER ALMOST GONE — send a pat!';if((s.timeLeft||99)<=15&&s.status==='playing')return'⏱️ '+Math.ceil(s.timeLeft)+' SECONDS LEFT!';return null;}
function promptOf(s){if(s.frozen)return'❄️ Frozen! 🎁 Medium = spatula nudge when it thaws';if(s.cornersCoated===3)return'💬 Comment the LAST direction! ❤️ Likes tilt there';return'💬 Comment left / right / up / down • ❤️ Likes tilt the pan';}
function eventFx(ev){if(ev.type==='gift')return ev.tier==='large'?{text:'❄️ ICE FREEZE!',power:3,kind:'bad'}:ev.tier==='medium'?{text:'🥄 SPATULA NUDGE!',power:2}:{text:'🧈 +BUTTER PAT',power:1};if(ev.type==='like')return{text:'❤️ TILT!',power:(ev.count||1)>=25?2:1};if(ev.type==='comment')return{text:'💬 DIRECTION VOTE!',power:1};if(ev.type==='follow')return{text:'🧈 +BUTTER TOP-UP',power:1};if(ev.type==='share')return{text:'🥄 NUDGE!',power:1};return null;}
function rankOf(s){return['No corners yet','First corner coated!','Half the pan coated!','One corner to go!','PAN COATED!'][Math.min(4,s.cornersCoated||0)];}
function moodOf(s){return s.frozen?'frozen':((s.temp||0)>85||(s.butter||100)<20)?'danger':(s.cornersCoated>=3?'joy':'idle');}
function lookOf(s){return((s.temp||50)-50)/55;}
function recap(s){return['🏆 Pans coated: '+(s.wins||0)+'  •  💧 Pans lost: '+(s.losses||0),'🧈 Butter left: '+Math.round(s.butter||0)+'  •  🌡️ Pan: '+Math.round(s.temp||0)+'°','❤️ '+(s.totalLikes||0)+' likes  •  🎁 '+(s.totalGifts||0)+' gifts'];}

var COMBO_TYPES=["gift", "like", "comment", "follow", "share"];
TikLive.on('*',function(ev){var now=Date.now();lastEventAt=now;
if(COMBO_TYPES.indexOf(ev.type)>=0){combo=(now<comboUntil)?combo+1:1;comboUntil=now+6000;bestCombo=Math.max(bestCombo,combo);
if(combo>=3){comboEl.classList.remove('hidden');comboTitle.textContent='🔥 SIZZLE CHAIN x'+combo+(combo>=6?' 🔥':'');
if(comboEl.animate)comboEl.animate([{transform:'scale(.8) rotate(-2deg)'},{transform:'scale(1.12) rotate(1deg)',offset:.4},{transform:'scale(1)'}],{duration:320,easing:'ease-out'});
if(combo===3||combo===6||combo===10)floatText('🔥 SIZZLE CHAIN x'+combo+'!',Math.min(3,1+Math.floor(combo/3)));}}
var r=null;try{r=eventFx(ev,state());}catch(e){}
if(r&&r.text)react((ev.viewer&&ev.viewer.name?ev.viewer.name+' ':'')+r.text,r.power||1,r.kind);tick();});
var OVERLAYS=[["bs-overlay", "#bs-overlay-card"]],recapFor='';
function checkOverlays(s){var shown=null;
OVERLAYS.forEach(function(pair){var ov=$(pair[0]);
if(ov&&!ov.classList.contains('hidden')&&ov.offsetParent!==null)shown={ov:ov,card:pair[1]?ov.querySelector(pair[1]):ov};});
if(!shown){if(recapFor){var old=stage.querySelector('.p2-recap');if(old)old.remove();recapFor='';}return;}
var title=shown.ov.textContent.replace(/\s+/g,' ').trim().slice(0,80);if(recapFor===title)return;recapFor=title;
var old2=stage.querySelector('.p2-recap');if(old2)old2.remove();
var lines=[];try{lines=recap(s)||[];}catch(e){}lines.push('🔥 SIZZLE CHAIN best x'+Math.max(1,bestCombo));
var card=document.createElement('div');card.className='p2-recap';
card.innerHTML='<div class="p2-recap-title">📋 RECAP</div>'+lines.map(function(l){return'<div>'+esc(l)+'</div>';}).join('');
(shown.card||shown.ov).appendChild(card);burst(540,760,3);burst(300,900,2);burst(780,900,2);sfx(3,'good');
if(shown.card&&shown.card.animate)shown.card.animate([{transform:'scale(.82) translateY(46px)',opacity:.4},
{transform:'scale(1.045) translateY(-8px)',opacity:1,offset:.6},{transform:'scale(1) translateY(0)',opacity:1}],
{duration:560,easing:'cubic-bezier(.2,.9,.25,1.2)'});}
function tick(){var s=state(),now=Date.now(),h=null;try{h=heroOf(s);}catch(e){}
if(h){if(h.key!==heroKey){heroKey=h.key;shownNum=h.num;}targetNum=h.num;if(labelEl.textContent!==h.label)labelEl.textContent=h.label;
if(suffixEl.textContent!==(h.suffix||''))suffixEl.textContent=h.suffix||'';if(subEl.textContent!==(h.sub||''))subEl.textContent=h.sub||'';
var fw=Math.round(Math.max(0,Math.min(100,h.pct||0)))+'%';if(fillEl.style.width!==fw)fillEl.style.width=fw;hero.dataset.decimals=h.decimals||0;}
var mood='idle';try{mood=moodOf(s)||'idle';}catch(e){}
var attract=now-lastEventAt>12000;
if(attract){var step=Math.floor(now/3600)%ATTRACT.length;
if(step!==attractStep){attractStep=step;prompt.textContent=ATTRACT[step];}
prompt.classList.add('attract');hero.classList.add('attract');}
else{attractStep=-1;prompt.classList.remove('attract');hero.classList.remove('attract');
try{var pt=promptOf(s);if(prompt.textContent!==pt)prompt.textContent=pt;}catch(e){}}
var face=attract?FACES.attract:(now<faceUntil?FACES[faceMood]:FACES[mood]||FACES.idle);
if(faceEl.textContent!==face)faceEl.textContent=face;
var look=0;try{look=Math.max(-1,Math.min(1,lookOf(s)||0));}catch(e){}
var ft='translateX('+Math.round(look*13)+'px) rotate('+Math.round(look*7)+'deg)';if(faceEl.style.transform!==ft)faceEl.style.transform=ft;
var vc='p2-vignette '+(attract?'':mood);if(vignette.className!==vc)vignette.className=vc;
var t=null;try{t=tensionOf(s);}catch(e){}
if(t){if(t!==prevTension){tension.textContent=t;prevTension=t;
if(tension.animate)tension.animate([{transform:'translateX(-50%) scale(.7)',opacity:0},
{transform:'translateX(-50%) scale(1.1)',opacity:1,offset:.55},{transform:'translateX(-50%) scale(1)',opacity:1}],{duration:420,easing:'ease-out'});}
tension.classList.remove('hidden');}else{tension.classList.add('hidden');prevTension='';}
var rank=null;try{rank=rankOf(s);}catch(e){}
if(rank&&prevRank&&rank!==prevRank){floatText('▲ '+rank,2);burst(540,560+60,2);sfx(2,'good');}
if(rank)prevRank=rank;
if(combo>=3&&now<comboUntil){comboEl.classList.remove('hidden');
comboFill.style.width=Math.max(0,(comboUntil-now)/6000*100)+'%';}
else if(now>=comboUntil){comboEl.classList.add('hidden');combo=0;}
var layer=(now-(tick._par||0)>480)?document.querySelector('#bs-canvas'):null;if(layer){tick._par=now;layer.style.transform='scale(1.018) translate('+(-look*7+Math.sin(now/2600)*3)+'px,'+(Math.cos(now/3100)*3)+'px)';}
checkOverlays(s);}
function frame(now){if(shownNum===null)shownNum=targetNum;var diff=targetNum-shownNum;
if(Math.abs(diff)>.001)shownNum+=diff*.14;else shownNum=targetNum;
var dec=Number(hero.dataset.decimals||0);
numEl.textContent=shownNum.toLocaleString('en-US',{minimumFractionDigits:dec,maximumFractionDigits:dec});
fx.clearRect(0,0,1080,1920);
ambient.forEach(function(b){b.y-=b.sp;b.x+=Math.sin(now/2400+b.ph)*.35;
if(b.y<-b.r){b.y=1920+b.r;b.x=Math.random()*1080;}
fx.beginPath();fx.arc(b.x,b.y,b.r,0,6.283);fx.fillStyle='rgba(255,209,102,.07)';fx.fill();});
parts=parts.filter(function(p){return p.life>0;});
parts.forEach(function(p){p.x+=p.vx;p.y+=p.vy;p.vy+=0.22;p.vx*=.985;p.life-=p.decay;p.rot+=p.vr;drawShape(p);});
requestAnimationFrame(frame);}
tick();setInterval(tick,160);requestAnimationFrame(frame);})();
