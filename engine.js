let serverStage=0,ready=[false,false],names=[],kits=[],arena=false,online=true,cpu=false,level=0,shots=[],follow='',think=0,seed=12
const rand=()=> (seed=seed*16807%2147483647)/2147483647
const kind=()=>0,$=()=>({selectedIndex:serverStage}),bound=x=>Math.max(16,Math.min(384,x))
function beep(){}function persist(){}function gain(){}function enqueue(){}function clearInput(){keys.clear()}
function drive(text){
 const a=JSON.parse(text)
 if(a.kits){kits=a.kits;arena=a.power;names=a.names;pick.splice(0,2,...(arena?[18,18]:[0,9]));reset();return ''}
 let {dt,i,cmd}=a
 while(dt>0&&mode!=='end'&&mode!=='select'){let d=Math.min(1/90,dt);step(d);dt-=d}
 if(cmd.out!==undefined&&mode!=='end'){
  let w=1-cmd.out;clash=null;mode='end';score[w]=2;msg=names[w]+' فاز بالانسحاب'
 }
 for(let [n,down,type] of cmd.batch||[]){
  if(mode==='select'){
   if(type==='stage'&&!i&&n>=0&&n<6){serverStage=n;reset()}
   if(type==='ready')ready[i]=!ready[i]
   if(!arena&&!ready[i]){
    if(type==='fighter'&&n>=0&&n<16)pick[i]=n
    if(type==='pick'&&n>=0&&n<4)pick[i]=(pick[i]+[-1,1,8,8][n]+16)%16
    reset()
   }
   if(ready.every(Boolean)){mode='play';reset()}
   continue
  }
  if(mode!=='play'||type)continue
  let codes=i?right:left,code=codes[n]
  if(n===-1){for(let k of codes)keys.delete(k);continue}
  if(!code)continue
  if(!down){keys.delete(code);continue}
  if(keys.has(code))continue
  keys.add(code)
  if(clash){if(n===4)clash.n[i]++;continue}
  input(players[i],code)
 }
 let result=frame()
 result.ready=ready;result.fx=fx.slice(-22)
 return JSON.stringify(result)
}

function personal(p,stats){
 const a=stats.avatar||{base:0,head:1,hair:0,coat:0,col:'#ff9769',dark:'#67325a'}
 const has=k=>stats.items?.[k]&&stats.equip?.[k]!==false
 Object.assign(p,roster[a.base],{id:18,avatar:a,col:a.col,dark:a.dark,skin:!!has('s'),blade:!!has('w'),halo:!!has('a'),name:'مقاتلي'})
 p.powerUp=has('p')?1.1:1;p.fast=!!has('f');p.double=!!has('b');p.ultra=!!has('u')
 p.rank=1+Math.floor((stats.total||0)/100)
 let extra=Math.min(10,p.rank-1)
 p.max=HP+(has('h')?20:0)+extra*2;p.powerUp+=extra*.01;p.hp=p.max
 return p
}
function dress(p){return p}
function upgrade(p){
 p.rank=1;p.max=p.hp=HP;p.powerUp=1;p.double=p.fast=p.ultra=p.skin=p.blade=p.halo=false;p.avatar=null
 if(p.id===18)personal(p,online?kits[p.i]||{}:save)
 return p
}

const roster=[
['جمر','سيف اللهب','#ff6538','شرارة','بركان الغضب',105,17,'burn',1],
['برق','رمح الصاعقة','#42e6ff','صعقة','عاصفة الرعد',134,14,'stun',1.08],
['صخر','مطرقة الجبل','#ffbd58','زلزال','انهيار الجبل',82,25,'launch',.86],
['شبح','منجل الظل','#b686ff','خطف','بوابة الظلام',120,15,'pull',1.13],
['ليث','فأس الأسد','#ff9962','زئير','سحق العرين',92,23,'push',.95],
['نصل','مخالب فولاذ','#c0d7ed','تمزيق','إعصار الحديد',76,20,'drain',1.19],
['موج','رمح ثلاثي','#439bff','مدّ عالٍ','الطوفان',128,16,'push',1.02],
['قيس','عصا الصحراء','#d6ed72','رمال متحركة','عين الإعصار',114,17,'slow',1.06],
['شمس','مروحة ذهبية','#ffdc49','وهج','كسوف الشمس',124,14,'burn',1.09],
['ليان','قوس الجليد','#81ffed','سهم الصقيع','العاصفة القطبية',166,12,'slow',1.04],
['رِيم','سوط الشوك','#69eb88','جذب الأشواك','غابة الشوك',150,12,'pull',1.12],
['سحر','صولجان القمر','#ed8cff','نبض القمر','ليلة الخسوف',107,15,'drain',1.02],
['ورد','خنجر الورد','#ff639a','لسعة','مطر الورود',72,22,'stun',1.23],
['نور','قرص الضوء','#fff3b2','شعاع','انفجار النجوم',140,16,'launch',1],
['ديم','كرة وسلسلة','#839cff','سحق','مدار الفناء',99,24,'push',.91],
['ياقوت','ساطور الياقوت','#ff435f','جرح ناري','المذنب الأحمر',86,21,'burn',.98]
].map(([name,weapon,col,spell,ult,reach,damage,effect,speed],id)=>({id,name,weapon,col,spell,ult,reach,damage,effect,speed,dark:'#'+col.slice(1).match(/../g).map(x=>Math.floor(parseInt(x,16)*.52).toString(16).padStart(2,'0')).join('')}))
const info={burn:'حرق تدريجي',stun:'شلّ الحركة',push:'دفع للخلف',pull:'سحب الخصم',slow:'إبطاء الحركة',drain:'استعادة صحة',launch:'قذف للأعلى'}
const HP=250,pick=[0,9]
let keys=new Set,mode='select',players,score=[0,0],time,round=1,msg='',delay=0,fx=[],shake=0,t=0,ac,mute=false
let clash=null,freeze=0,finish=0,cracks=[],progress=0,tour=null,bench=[[],[]],teams=[[1,2],[10,11]],guest=false,musicOn=false,stageNo=0,beat=0
const secret={'454':'صاعقة صاعدة','5454':'مخلب العاصفة','44555':'انفجار النجم'}
let save={gold:0,wins:0,xp:{},unlocked:[],items:{},ach:[],best:0}
function badge(name){if(!save.ach.includes(name))save.ach.push(name)}
const bossNames=['أطلس','سديم']
function character(id){return id===18?{...roster[0],id:18}:id<16?roster[id]:{...roster[id===16?2:11],id,name:bossNames[id-16],col:id===16?'#ff804f':'#cbfffd',speed:1.09,damage:24,spell:id===16?'صدع الأرض':'جليد الليل',ult:id===16?'غضب الجبل':'شمس سوداء'}}
const chapters=['حارس الصحراء • اقتحم البوابة','مبارزة البرق • اعبر المدينة','أطلس • حرّر المعبد','سيدة الجليد • اتبع العاصفة','سديم • استعد نور الغروب']
function begin(){
 if(kind()===2)tour=[pick[0],...roster.map(r=>r.id).filter(i=>i!==pick[0]).slice(0,15).sort(()=>Math.random()-.5)]
}
function prepare(){
 if(tour)pick[1]=tour[1]
 if(kind()===4)pick[1]=[7,1,16,9,17][progress]??17
 if(kind()===3)pick[1]=(pick[0]+progress*7+3)%16
 stageNo=kind()===4?[5,3,4,2,1][progress]||0:Number($('stage').selectedIndex)||0
 for(let p of players){
 Object.assign(p,character(pick[p.i]));dress(p);upgrade(p)
 if(p.i&&(kind()===6||kind()===4&&p.id>=16||kind()===2&&tour?.length===2)){
 p.boss=true;p.max=p.hp=400;p.energy=55;p.speed*=1.12}
 if(kind()===1)p.energy=100;if(kind()===3&&progress&&!p.i)p.hp=surviveHP
 bench[p.i]=teams[p.i].map(id=>upgrade(dress({...p,...character(id),skin:false,blade:false})))
 }
}
function swap(i,ko=false){
 if(kind()!==5)return
 let p=players[i],n=bench[i].findIndex(x=>x.hp>0)
 if(n<0||!ko&&(p.stun||p.atk||t<(p.lock||0)))return
 let other=bench[i].splice(n,1)[0];bench[i].push(p)
 Object.assign(other,{x:p.x,face:p.face,y:0,v:0,atk:0,skill:'',queued:'',stun:0,guard:false,buffer:null,lock:t+1.4,dodge:.12,dx:0,boost:0,burn:0,slow:0})
 players[i]=other;shots=shots.filter(o=>o.p!==p);burst(p.x,146,other.col)
}
function resolveRound(){
 const [a,b]=players,win=a.hp===b.hp?null:a.hp>b.hp?a:b
 mode='break';delay=1.85;msg=win?win.name+' فاز بالجولة':'تعادل'
 if(!win)return
 score[win.i]++
 if([2,3,4,6].includes(kind())){
 if(win.i){mode='end';msg=kind()===3?'صمدت '+progress+' نزالات':'انتهت المحاولة';return}
 gain(a);progress++
 if(kind()===2){let next=[tour[0]];for(let j=2;j<tour.length;j+=2)next.push(tour[j+Math.floor(Math.random()*2)]);tour=next
 }
 if(kind()===3){save.best=Math.max(save.best,progress);persist();surviveHP=a.hp;msg='بقاء • '+progress}
 if(kind()===6||kind()===2&&progress===4||kind()===4&&progress===5){
 mode='end';msg=kind()===6?'سقط الزعيم':kind()===2?'بطل البطولة':'استعدت الغروب';badge(msg);persist()}
 }else if(score[win.i]===2){mode='end';msg=win.name+' بطل النزال';if(!win.i||!cpu&&!online)gain(win)}
}
let surviveHP=HP
function parried(q,p){
 if(t>q.parry)return false
 q.parry=-1;q.energy=Math.min(100,q.energy+14);q.title='صدّ مثالي';q.flash=.52
 if(Math.abs(p.x-q.x)<80){p.stun=.19;p.atk=0;p.skill=p.queued=''}
 burst(q.x,148-q.y,'#a1ffff');beep(1150);freeze=.038;return true
}
function strike(p,q,n,blocked){
 if(blocked)return n
 p.hits=t-p.lastHit<.52?p.hits+1:1;p.lastHit=t
 if(!online&&p.hits===5&&kind()!==1&&(!p.i||!cpu&&!online)){badge('خمس ضربات');persist();enqueue('combo',{})}
 freeze=n>=20?.047:.019
 if(n>=18){cracks.push(q.x);if(cracks.length>16)cracks.shift()}
 return Math.round(n*(p.powerUp||1)*(p.boost?1.35:1)*(p.boss?1.32:1)*Math.max(.65,1-(p.hits-1)*.06))
}
function struggle(dt){
 clash.left-=dt
 if(cpu){clash.bot+=dt*[3,5.5,8][level];clash.n[1]=Math.floor(clash.bot)}
 if(clash.left>0)return
 let [a,b]=clash.n;clash=null;clearInput()
 for(let p of players){p.skill='';p.atk=0;p.ray=3.5;p.hit=true}
 if(a!==b){let q=players[a>b?1:0];q.hp=Math.max(0,q.hp-48);q.stun=.32;q.v=365;burst(q.x,145,q.col)}
 else burst(200,145,'white')
 shake=.17;beep(310,.28)
}
const physical=new Map(),left=['KeyA','KeyD','KeyW','KeyS','KeyZ','KeyX','KeyC','KeyQ','KeyE','KeyR','KeyT','ShiftLeft','KeyV'],right=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyJ','KeyK','KeyL','KeyU','KeyI','KeyO','KeyP','Slash','Period']
function frame(){return {players,mode,score,time,round,msg,t,fx,shake,finish,clash,stageNo,cracks,pick,shots:shots.map(o=>({...o,p:o.p.i}))}}
function reset(){clash=null;freeze=0;cracks=[];shots=[];think=.32;follow='';time=120;fx=[];players=[0,1].map(i=>({i,x:i?285:115,y:0,v:0,orb:0,ray:0,hp:HP,energy:0,burn:0,slow:0,face:i?-1:1,...roster[pick[i]],cmd:i?['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyJ','KeyK','KeyL']:['KeyA','KeyD','KeyW','KeyS','KeyZ','KeyX','KeyC'],prev:0,until:0,skill:"",queued:"",flash:0,stun:0,atk:0,walk:0,boost:0,dodge:0,cd:0,taps:'',hits:0,parry:-1,buffer:null})) ;prepare()}
const moves={'44':'موجة طاقة','45':'ركلة اندفاع','54':'لكمة صاعدة','55':'ركلة دائرية'}
function attack(p,id){
 p.skill=id.length>=2?id:''
 p.kick=id.endsWith('5');p.hit=false;p.guard=false
 p.atk=p.duration=id==="99"?.42:p.skill?.235:p.kick?.19:.13
 p.low=!p.skill&&keys.has(p.cmd[3])&&!p.y&&!p.v
 if(p.skill){p.flash=id==='99'?.85:.5;p.title=id==='99'?p.ult:id==='44'?p.spell:secret[id]||moves[id];if(id==='99')beep(980,.55)}
 beep(p.skill?370:155,.09)
}
function input(p,code,replay=false){let a=p.cmd.indexOf(code)
if(p.stun||p.dodge||casting(p)){if(a>=2&&a<=5)p.buffer=[code,t+.14];return}
if(code===(p.i?'Period':'KeyV'))return swap(p.i)
if(code===(p.i?'KeyP':'KeyT')&&!p.boost&&p.energy>=50){p.energy-=50;p.boost=p.ultra?10:7;burst(p.x,145-p.y,p.col);beep(930,.4);return}
if(code===(p.i?'Slash':'ShiftLeft')&&!p.cd&&!p.atk){
 p.cd=.92;p.dodge=.135;p.dx=keys.has(p.cmd[p.face>0?1:0])?p.face:-p.face
 if(p.dx===p.face&&Math.abs(players[1-p.i].x-p.x)<72){p.x=bound(players[1-p.i].x+p.face*29);p.dx=0}
 return}
if(a===6&&(!p.lastGuard||t-p.lastGuard>.42)){p.parry=t+.085;p.lastGuard=t}
if((a===4||a===5)&&!keys.has(p.cmd[6])){
 if(!replay)p.taps=(t-p.tapAt<.38?p.taps:'')+a;p.tapAt=t;p.taps=p.taps.slice(-5)
 if(secret[p.taps]){p.buffer=null;p.queued=p.taps;p.taps='';p.prev=0;return}
 if(p.queued||p.atk&&!p.prev){p.buffer=[code,t+.14];return}
}
if(casting(p))return
if(code===(p.i?'KeyU':'KeyQ')||code===(p.i?'KeyI':'KeyE')){
 let type=code==='KeyQ'||code==='KeyU'?'orb':'ray'
 if(!p.atk&&!p[type]&&!keys.has(p.cmd[6])){
 p.skill=type;p.atk=p.duration=type==='orb'?.28:.62;p[type]=(type==='orb'?1.15:4)*(p.fast?.8:1)
 p.prev=0;p.queued='';p.low=p.guard=p.kick=p.hit=false;p.flash=p.duration
 p.title=type==='orb'?'كرة طاقة':'شعاع اليدين';beep(type==='orb'?490:850,p.duration)
 }
 return
}
if(code===(p.i?'KeyO':'KeyR')&&p.energy>=100&&!p.atk){p.energy=0;p.queued='';p.prev=0;attack(p,'99');return}
if(a===2&&p.double&&p.y>0&&!p.airUsed){p.v=385;p.airUsed=true;burst(p.x,180-p.y,p.col);return}
if(a===2&&!p.y&&!p.v){p.v=475;p.low=false;beep(245,.08)}
if(a===6){p.prev=0;p.queued='';return}
if((a!==4&&a!==5)||keys.has(p.cmd[6])||p.queued)return
if(p.prev&&t<=p.until){
 let id=''+p.prev+a;p.prev=0
 if(p.atk)p.queued=id;else attack(p,id)
}else if(!p.atk){attack(p,String(a));p.prev=a;p.until=t+.35}
}
function casting(p){return p.skill==='orb'||p.skill==='ray'}
function burst(x,y,col){
 for(let j=0;j<32;j++){let a=j*2.4,r=40+rand()*125;fx.push({x,y,u:r*Math.cos(a),v:r*Math.sin(a),life:.1+rand()*.19,col:j%3?col:'#fff'})}
}
function powers(dt){
 for(let p of players)if(casting(p)&&!p.hit&&p.duration-p.atk>=(p.skill==='ray'?.34:.105)){
 let ray=p.skill==='ray'
 p.hit=true
 shots.push({p,ray,x:p.x+p.face*24,y:p.y+31,dir:p.face,life:ray?.19:1.75,done:false})
 beep(ray?260:680,ray?.34:.16)
 }
 if(!clash&&players.every(p=>p.skill==='ray')&&Math.abs(players[0].y-players[1].y)<16&&shots.some(o=>o.ray&&!o.done)&&players.every(p=>p.face*(players[1-p.i].x-p.x)>0)){
 clash={n:[0,0],left:2.4,bot:0};shots=[];keys.clear();beep(1050,.6);return}
 for(let o of shots){o.life-=dt;if(!o.ray)o.x+=o.dir*255*dt}
 for(let a of shots)for(let b of shots){
 if(a.life<=0||b.life<=0||a.p===b.p||b.ray||Math.abs(a.y-b.y)>15)continue
 if(a.ray?(b.x-a.x)*a.dir>=0:Math.abs(a.x-b.x)<15){
 b.life=0;if(!a.ray)a.life=0;burst(b.x,183-b.y,'#fff');beep(330)
 }}
 for(let o of shots){
 if(o.life<=0||o.done||o.ray&&o.life<.115)continue
 let p=o.p,q=players[1-p.i],gap=(q.x-o.x)*o.dir,h=o.y-q.y
 if(q.dodge||gap< -13||(!o.ray&&gap>15)||h< -6||h>(q.crouch?39:65))continue
 o.done=true;if(!o.ray)o.life=0
 let block=q.guard,damage=block?(o.ray?5:1):(o.ray?34:15)
 if(block&&parried(q,p))continue
 damage=strike(p,q,damage,block);q.hp=Math.max(0,q.hp-damage);p.energy=Math.min(100,p.energy+(block?2:damage*.58));q.energy=Math.min(100,q.energy+damage*.6)
 q.x=Math.max(16,Math.min(384,q.x+o.dir*(block?3:o.ray?26:10)))
 if(!block){q.stun=o.ray?.23:.115;q.atk=0;q.skill=q.queued='';q.prev=0;shake=o.ray?.13:.055}
 burst(q.x,183-o.y,block?'#abffff':p.col);beep(block?620:190,.16)
 }
 shots=shots.filter(o=>o.life>0&&o.x>=-12&&o.x<=412)
}
function step(dt){
if(mode==='pause')return;
if(mode==='finish'){finish-=dt;t+=dt*.18;for(let f of fx){f.x+=f.u*dt*.18;f.y+=f.v*dt*.18}if(finish<=0)resolveRound();return}
if(clash){struggle(dt);return}
if(freeze>0){freeze-=dt;return}t+=dt;shake=Math.max(0,shake-dt)
for(let f of fx){f.x+=f.u*dt;f.y+=f.v*dt;f.life-=dt}fx=fx.filter(f=>f.life>0)
if(mode==='break'&&(delay-=dt)<=0){round++;clearInput();reset();mode='play';beep(620)}
if(mode!=='play')return
if(cpu&&kind()!==1){botStep(dt);if(kind()===5&&players[1].hp<55&&bench[1].some(p=>p.hp>70))swap(1)}
if(kind()!==1)time-=dt
for(let p of players){let q=players[1-p.i],down=i=>keys.has(p.cmd[i]);p.stun=Math.max(0,p.stun-dt);p.atk=Math.max(0,p.atk-dt*(p.boost?1.2:1));p.flash=Math.max(0,p.flash-dt)
for(let k of ['boost','cd','dodge'])p[k]=Math.max(0,p[k]-dt)
if(p.dodge)p.x=bound(p.x+dt*p.dx*420)
if(p.buffer&&!p.stun&&!p.dodge&&!p.atk){let [key,until]=p.buffer;p.buffer=null;if(t<=until){input(p,key,true)}}
p.slow=Math.max(0,p.slow-dt);if(p.burn>0){p.burn-=dt;p.hp=Math.max(0,p.hp-7*dt)}
if(p.queued&&(!p.atk||p.duration-p.atk>=.105)){attack(p,p.queued);p.queued=''}
p.orb=Math.max(0,p.orb-dt);p.ray=Math.max(0,p.ray-dt)
if(!casting(p)&&down(6)&&p.atk&&p.atk<p.duration*.45)p.atk=0
if(!p.atk)p.skill=''
if(!p.atk)p.face=q.x>=p.x?1:-1
p.y=Math.max(0,p.y+p.v*dt);p.v=p.y?p.v-2380*dt:0;if(!p.y)p.airUsed=false
p.guard=!p.stun&&!p.atk&&down(6);p.crouch=!p.y&&(p.atk?p.low:down(3))
p.walk=p.stun||casting(p)&&!p.y?0:Number(down(1))-Number(down(0))
p.x+=p.walk*p.speed*(p.boost?1.4:1)*(p.slow?.45:1)*(p.guard?53:p.crouch?38:p.y?150:p.atk?104:125)*dt
if(p.skill==='45'&&p.atk>.12&&Math.abs(q.x-p.x)>30)p.x+=p.face*330*p.speed*dt
}
let [a,b]=players
if(Math.abs(a.y-b.y)<40&&Math.abs(a.x-b.x)<26){let l=a.x<=b.x?a:b,r=l===a?b:a;l.x=Math.max(16,Math.min(358,(a.x+b.x)/2-13));r.x=l.x+26}
const trades=players.map(p=>({...p}))
for(let p of players){let q=players[1-p.i],dist=(q.x-p.x)*p.face;p.x=Math.min(384,Math.max(16,p.x))
if(q.dodge||casting(p))continue
let original=p
if(p.stun&&trades[p.i].atk)p=trades[p.i]
let elapsed=p.duration-p.atk,start=p.skill==="99"?.13:p.skill?.065:p.kick?.055:.033
let reach=secret[p.skill]?92:({'99':195,'44':p.reach,'45':62,'54':48,'55':67})[p.skill]||(p.kick?58:39+Math.round(p.reach/10))
if(!p.hit&&p.atk>0&&elapsed>=start&&elapsed<start+(p.skill?.09:.052)&&dist>0&&dist<=reach){
let height=p.y+(p.low?14:p.skill==='54'?32:p.kick?29:43)-q.y
if(p.skill!=="99"&&(height<(p.skill==='54'?-24:0)||height>(q.crouch?37:60)))continue
p.hit=true;let block=q.guard&&(!p.low||q.crouch)
let power=secret[p.skill]?p.skill.length*7:({'99':76,'44':p.damage,'45':18,'54':19,'55':22})[p.skill]||(p.kick?12:7)
let superHit=p.skill==='99',special=p.skill==='44'||superHit
if(block&&parried(q,original))continue
q.hp=Math.max(0,q.hp-strike(original,q,block?superHit?12:p.skill?2:0:power,block))
if(!superHit)p.energy=Math.min(100,p.energy+(block?3:power*.85))
q.energy=Math.min(100,q.energy+(block?5:power*.53))
q.x=Math.max(16,Math.min(384,q.x+p.face*(block?4:p.skill?23:p.kick?12:6)))
if(!block){q.stun=p.skill?.18:.096;q.atk=0;q.skill=q.queued='';q.prev=0;shake=p.skill?.085:.045
if(p.skill==='54'||p.skill==='454'){q.v=530;q.juggle=0;original.atk=0;original.x=bound(original.x+p.face*15)}
else if(q.y&&p.y&&(q.juggle||0)<3){q.v=225;q.juggle=(q.juggle||0)+1;q.x=bound(q.x-p.face*12)}
else if(q.y)q.v=-180
if(special){
if(p.effect==='burn')q.burn=1.35
if(p.effect==='slow')q.slow=1.6
if(p.effect==='pull')q.x=Math.max(16,Math.min(384,p.x+p.face*30))
if(p.effect==='drain')p.hp=Math.min(HP,p.hp+9)
if(p.effect==='stun')q.stun=.34
if(p.effect==='launch')q.v=455
if(p.effect==='push')q.x=Math.max(16,Math.min(384,q.x+p.face*55))
if(superHit){shake=.22;q.stun=.39;q.v=390;beep(125,.45)}
}
}beep(block?510:210,.12)
for(let j=0;j<(superHit?75:19);j++)fx.push({x:q.x-p.face*10,y:183-q.y-height,u:rand()*200-100,v:rand()*160-100,life:.07+rand()*.22,col:block?'#9effff':j%2?'#fffaba':'#ff8933'})
}}
powers(dt)
if(kind()===1){for(let p of players){p.hp=p.max;p.energy=100}return}
if(kind()===5)for(let p of players)if(!p.hp)swap(p.i,true)
if(time<=0||players.some(p=>!p.hp)){mode='finish';finish=.85;beep(180,.5)}
}
