/* 单地图：零偏移两阶段渲染，三档尺寸自适应，玩家速查卡片（无外链）。 */
'use strict';
const $=id=>document.getElementById(id), [terrain,marks]=GEO;
const regions={251:'悲泣溪谷',252:'血色森林',253:'陆家村',254:'庞镇 · 戏梦山庄',255:'正道大营',256:'梅谷湖',257:'枷笼山',258:'断魂山'};
const sheet={251:[195,550],252:[490,480],253:[590,340],254:[305,340],255:[879,237],256:[610,150],257:[355,76],258:[110,137]};
const passages=[[251,252],[252,253],[253,254],[253,255],[254,256],[256,257],[254,258]];
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const counts={},quests=QUESTS.map(([id,name,kind,intro,tasks,cast,pins,refs,warning])=>({id,name,kind,intro,tasks,cast,pins,refs,warning,num:String(counts[kind]=(counts[kind]||0)+1).padStart(2,'0')}));
const byId=new Map(quests.map(q=>[q.id,q])),colors={'主线':'#c94a35','迷局':'#9c7ad6','异闻':'#b89b66','收集':'#70b5a7'},KIND_ICO={'主线':'main','迷局':'mystery','异闻':'tale','收集':'collect'};
const ico=(id,cls='')=>`<svg class="ico ${cls}" aria-hidden="true"><use href="#ico-${id}"/></svg>`;
const pinNames=new Map();for(const q of quests)for(const [id,l] of q.pins)if(!pinNames.has(id))pinNames.set(id,l);
const pinPlace=id=>`${regions[marks[id][0]]} · ${pinNames.get(id)||marks[id][3]}`;
const LINK_META={
  item:{name:'道具',ico:'item',rx:10,directed:true,box:true},
  mat:{name:'材料',ico:'mat',rx:10,directed:true,box:true},
  clue:{name:'线索',ico:'clue',rx:10,box:true},
  path:{name:'通路',ico:'path',rx:3,directed:true,box:true},
  story:{name:'剧情',ico:'',rx:0,box:false},
  end:{name:'结局',ico:'end',rx:10,directed:true,box:true},
  main:{name:'主线',ico:'',rx:0,directed:true,box:false}
};
const STORE_KEY='pb0-quest-done-v1';
const done=new Set((()=>{try{return JSON.parse(localStorage.getItem(STORE_KEY)||'[]')}catch{return []}})());
function saveDone(){try{localStorage.setItem(STORE_KEY,JSON.stringify([...done]))}catch{}}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const textWidth=(s,fs)=>[...s].reduce((w,ch)=>w+(/[\x00-\x7f·]/.test(ch)?fs*.56:fs),0);
const model={kind:'主线',picked:null,open:false,edge:-1,pin:0,region:0,scope:0,spot:null,relFilter:null,relHover:null,hideDone:false},cam={cx:500,cy:310,k:1},size={w:0,h:0};
const LEGEND_KEY='pbz-legend-collapsed-v1';
let legendCollapsed=(()=>{try{return localStorage.getItem(LEGEND_KEY)==='1'}catch{return false}})();
let legendModeExpanded=false;
const compactCollectLegend=()=>small()&&Boolean(activeCollectQuest()&&model.spot)&&size.h<=600;
const isLegendCollapsed=()=>compactCollectLegend()|| (small()&&thread?!thread.legendExpanded:small()&&PBZModes.state.mode!=='quest'?!legendModeExpanded:legendCollapsed);
const REL_GROUPS={item:{name:'物品',types:new Set(['item','mat'])}};
const matchesRel=(type,rel)=>Boolean(rel&&(REL_GROUPS[rel]?REL_GROUPS[rel].types.has(type):type===rel));
const activeRel=()=>model.relHover||model.relFilter;
const relQuestSet=rel=>{const s=new Set();for(const [a,b,t] of LINKS)if(matchesRel(t,rel)){s.add(a);s.add(b)}return s};
const neighbors=id=>LINKS.flatMap(([a,b],i)=>a===id||b===id?[{id:a===id?b:a,i}]:[]);
const hasRegion=(q,r)=>!r||q.pins.some(([id])=>marks[id][0]===r);
const inLayer=q=>model.kind==='全部'||q.kind===model.kind;
const inScope=q=>inLayer(q)&&hasRegion(q,model.scope);
function baseVisible(){return quests.filter(q=>inScope(q)&&(!model.hideDone||!done.has(q.id)))}
const isCollectQuest=q=>q?.kind==='收集';
const collectOrigin=q=>q.pins[0];
const collectibleSites=new Set(COLLECTIBLES.map(c=>`${c.questId}:${c.pinId}`));
const activeCollectQuest=()=>{const q=byId.get(model.picked);return !thread&&PBZModes.state.mode==='quest'&&isCollectQuest(q)?q:null};
function regionalEntry(q){
 if(!isCollectQuest(q)||q.id===model.picked||!model.scope||marks[collectOrigin(q)[0]][0]===model.scope)return null;
 return q.pins.find(([id])=>marks[id][0]===model.scope)||null;
}
function baseAnchor(q){return isCollectQuest(q)?collectOrigin(q):q.pins.find(([id])=>id===model.pin&&q.id===model.picked)||q.pins.find(([id])=>marks[id][0]===(model.scope||model.region))||q.pins[0]}
function guestAnchor(q){return isCollectQuest(q)?collectOrigin(q):q.pins.find(([id])=>id===model.pin&&q.id===model.picked)||q.pins.find(([id])=>SCENES[model.picked+':'+q.id]===id&&(!model.scope||marks[id][0]===model.scope))||q.pins.find(([id])=>marks[id][0]===(model.scope||model.region))||q.pins[0]}
const regionalOverview=()=>small()&&!model.scope&&model.kind==='全部';
function anchor(q){return !regionalOverview()&&inScope(q)?baseAnchor(q):guestAnchor(q)}
function mapPoint(id){const [r,x,y]=marks[id],[cx,cy]=sheet[r];return [cx+(x-128)*.88,cy+(y-128)*.88]}
// 标牌、地形和连线共用排版坐标。手势只移动外层场景，不改这些坐标。
const sx=x=>(x-layoutCam.cx)*layoutCam.k+size.w/2,sy=y=>(y-layoutCam.cy)*layoutCam.k+size.h/2;
const small=()=>size.w<=650,isModal=()=>size.w>650&&size.w<1024;
const FULL_BOUNDS=[-8,-28,1008,668],REGION_BOX=[-132,-126,132,126];
function safe(){return {l:small()?12:30,r:size.w-(small()?12:30),t:small()?114:82,b:size.h-(small()?62:56)}}
function fitScale(bounds,box=safe()){const [l,t,r,d]=bounds;return Math.min((box.r-box.l)/Math.max(1,r-l),(box.b-box.t)/Math.max(1,d-t))}
const minZoom=()=>Math.min(fitScale(FULL_BOUNDS)/1.2,thread?.fitMinimum??Infinity),maxZoom=()=>Math.max(minZoom(),fitScale(REGION_BOX));
function fit(bounds,limit=Infinity,b=safe()){cancelMotion();const [l,t,r,d]=bounds;cam.k=clamp(fitScale(bounds,b),minZoom(),Math.min(limit,maxZoom()));cam.cx=(r+l)/2-(b.r+b.l-size.w)/2/cam.k;cam.cy=(t+d)/2-(b.t+b.b-size.h)/2/cam.k;layoutCam={...cam};applyCamera();if(fingers.size)start()}
function fitRegion(r){const [x,y]=sheet[r];fit([x+REGION_BOX[0],y+REGION_BOX[1],x+REGION_BOX[2],y+REGION_BOX[3]],maxZoom(),modeBox())}
function home(){autoScoped=false;model.scope=0;model.region=0;clear(()=>fit(FULL_BOUNDS,maxZoom(),modeBox()))}
function seekRegion(r,auto=false){autoScoped=auto;model.scope=r;model.region=r;if(!baseVisible().length)model.kind='全部';clear(()=>fitRegion(r))}
const scene=$('scene'), reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const CAMERA_RESPONSE_MS=55, INPUT_IDLE_MS=100;
let layoutCam={...cam}, target=null, frame=0, idle=0, lastFrame=0, inputQuiet=true, lastInvS=1, autoScoped=false;
function sceneMatrix(){
 const f=cam.k/layoutCam.k;
 return {f,x:size.w/2*(1-f)+(layoutCam.cx-cam.cx)*cam.k,y:size.h/2*(1-f)+(layoutCam.cy-cam.cy)*cam.k};
}
function invScale(f){
 return f>=1?1/f:Math.min(1.6,Math.pow(1/f,.7));
}
function refreshRegionTabs(){
 // 保留屏外地名以便拖回，但键盘只遍历当前可见的地名。
 for(const el of $('areas').children){
  const r=el.querySelector('rect').getBoundingClientRect();
  const visible=r.right>0&&r.left<size.w&&r.bottom>0&&r.top<size.h;
  el.setAttribute('tabindex',visible?'0':'-1');
 }
}
function applyCamera(){
 const {x,y,f}=sceneMatrix();
 scene.style.transform=(f===1&&x===0&&y===0)?'':`matrix(${f},0,0,${f},${x},${y})`;
 const inv=f===1?1:invScale(f);
 if(Math.abs(inv-lastInvS)>1e-4){
  lastInvS=inv;
  if(inv===1)scene.style.removeProperty('--inv-s');
  else scene.style.setProperty('--inv-s',inv.toFixed(5));
 }
 if(!target&&inputQuiet&&!fingers.size)scene.style.removeProperty('will-change');
}
function cancelMotion(){
 cancelAnimationFrame(frame);clearTimeout(idle);frame=idle=lastFrame=0;target=null;inputQuiet=true;
}
function requestPaint(){
 if(!frame)frame=requestAnimationFrame(paintCamera);
}
function zoomButtons(k){$('plus').disabled=k>=maxZoom()-1e-4;$('minus').disabled=k<=minZoom()+1e-4}
function setTarget(next){
 if(fingers.size)return;
 // 只有倍率变化才使用临时位图；纯平移保持文字与静止时相同的绘制方式。
 if(next.k!==cam.k)scene.style.willChange='transform';
 target=next;inputQuiet=false;zoomButtons(next.k);
 clearTimeout(idle);idle=setTimeout(()=>{inputQuiet=true;requestPaint()},INPUT_IDLE_MS);
 requestPaint();
}
function zoom(f,x=size.w/2,y=size.h/2){
 const from=target||cam,k=clamp(from.k*f,minZoom(),maxZoom());if(k===from.k)return;
 const delta=1/from.k-1/k;
 setTarget({k,cx:from.cx+(x-size.w/2)*delta,cy:from.cy+(y-size.h/2)*delta});
}
function paintCamera(now){
 frame=0;
 if(target){
  const dt=lastFrame?now-lastFrame:16, t=reducedMotion.matches?1:1-Math.exp(-dt/CAMERA_RESPONSE_MS);
  // 中心和每像素的世界距离用相同权重插值，鼠标指向的世界坐标不会滑动。
  cam.cx+=(target.cx-cam.cx)*t;cam.cy+=(target.cy-cam.cy)*t;
  cam.k=1/(1/cam.k+(1/target.k-1/cam.k)*t);
  const error=Math.max(Math.abs(target.k/cam.k-1)*Math.max(size.w,size.h),Math.hypot(target.cx-cam.cx,target.cy-cam.cy)*cam.k);
  if(error<.25){Object.assign(cam,target);target=null}else{requestPaint()}
 }
 lastFrame=frame?now:0;
 applyCamera();
 if(!target&&inputQuiet&&!fingers.size){refreshRegionTabs(sceneMatrix());zoomButtons(cam.k)}
}
function formTerrain(){const roads=passages.map(([a,b])=>`<path class="passage" d="M${sheet[a]}L${sheet[b]}"/>`).join('');$('terrain').innerHTML=roads+Object.entries(sheet).map(([r,[x,y]])=>`<g transform="translate(${x-.88*128} ${y-.88*128}) scale(.88)">${terrain[r].map((d,i)=>`<path class="contour-${i}" fill-rule="evenodd" d="${d}"/>`).join('')}</g>`).join('')}
const hit=(a,b)=>a.x<b.x+b.w+2&&a.x+a.w+2>b.x&&a.y<b.y+b.h+2&&a.y+a.h+2>b.y;
function place(x,y,w,h,taken,center=false){ const bounded=x>=0&&x<=size.w&&y>=0&&y<=size.h;
 let best,score=Infinity;
 const evaluate=(left,top)=>{
  const box={x:bounded?clamp(left,3,Math.max(3,size.w-w-3)):left,y:bounded?clamp(top,2,size.h-h-2):top,w,h};
  let collisions=0;
  for(const other of taken)if(hit(box,other)&&++collisions>=score)return false;
  if(collisions<score){best=box;score=collisions}
  return collisions===0;
 };
 search: for(let gap=0;gap<=360;gap+=10){
  for(const dy of gap?[0,-gap,gap]:[0])for(const side of [1,-1]){
   const left=center?x-w/2+(dy===0?gap*side:0):side===1?x+8+(dy===0?gap:0):x-8-w-(dy===0?gap:0);
   if(evaluate(left,y-h/2+dy))break search;
  }
 }
 if(score&&bounded){
  // 常用位置排满后再找其它空位，避免密集区域的任务签互相挡住。
  let distance=Infinity;
  for(let top=2;top+h<=size.h-2;top+=h+3)for(let left=3;left+w<=size.w-3;left+=8){
   const d=(left+w/2-x)**2+(top+h/2-y)**2,box={x:left,y:top,w,h};
   if(d<distance&&!taken.some(b=>hit(box,b))){distance=d;best=box}
  }
 }
 taken.push(best);return best;
}
function legendBottom(){
 const lg=$('legend');
 if(isLegendCollapsed()){
  const head=lg.querySelector('.lg-head'),cs=getComputedStyle(lg);
  return Math.ceil(lg.offsetTop+head.offsetHeight+parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)+parseFloat(cs.borderTopWidth)+parseFloat(cs.borderBottomWidth));
 }
 return lg.offsetTop+lg.offsetHeight;
}
function syncLegendBottom(){
 const base=$('atlas').getBoundingClientRect(),box=$('legend').getBoundingClientRect();
 if(box.height)$('atlas').style.setProperty('--legend-bottom',Math.ceil(box.bottom-base.top+12)+'px');
}
function obstacles(){const base=$('atlas').getBoundingClientRect();return ['filters','modebar','tools','modes','legend','mode-panel'].filter(id=>$(id)&&!$(id).hidden).concat(['header']).map(id=>{const el=id==='header'?document.querySelector('header'):$(id),b=el.getBoundingClientRect(),h=id==='legend'&&isLegendCollapsed()?legendBottom()-el.offsetTop:b.height;return {x:b.x-base.x,y:b.y-base.y,w:b.width,h}})}
function renderRelGroup(title,items){
 if(!items.length)return '';
 return `<div class="p-sec"><h3>${title}</h3><div class="p-rels">${items.map(({i,oid,dir})=>{
  const [,,type,badge,why]=LINKS[i],meta=LINK_META[type],o=byId.get(oid),isDone=done.has(oid);
  return `<div class="p-rel ${model.edge===i?'active':''}" data-rel-idx="${i}"><div class="p-rel-top"><span class="f-kind t-${type}">${meta.ico?ico(meta.ico):''}${esc(badge)}</span><button class="p-rel-btn ${isDone?'done':''}" data-pick="${oid}">${isDone?ico('check'):''}${dir} ${esc(o.name)}</button></div><span class="p-rel-why">${esc(why)}</span></div>`;
 }).join('')}</div></div>`;
}
function renderLoot(q){
 const items=QUEST_DETAILS[q.id]?.loot||[];
 if(!items.length)return '';
 return `<div class="p-sec"><h3>道具与线索</h3><div class="p-cards">${items.map(([type,name,desc,pid])=>{
  const meta=LINK_META[type]||LINK_META.clue,active=model.spot&&model.spot.id===pid&&model.spot.label===name;
  const ent=window.PBZCodex?.findByName(name);
  const cx=ent?`<button class="p-codex-btn" data-open-codex="${ent.id}">${ico('clue')}图鉴</button>`:'';
  const loc=pid?`<button class="p-loc-btn ${active?'active':''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>`:'';
  return `<div class="p-card"><div class="p-card-top"><span class="p-card-name"><span class="f-kind t-${type}">${meta.ico?ico(meta.ico):''}${meta.name}</span>${esc(name)}</span><span style="display:inline-flex;gap:5px;flex-wrap:wrap">${cx}${loc}</span></div><span class="p-card-desc">${esc(desc)}</span></div>`;
 }).join('')}</div></div>`;
}
function renderNpcs(q){
 const npcs=QUEST_DETAILS[q.id]?.npcs||[];
 if(!npcs.length)return '';
 return `<div class="p-sec"><h3>相关人物</h3><div class="p-cards">${npcs.map(([name,role,pid])=>{
  const active=model.spot&&model.spot.id===pid&&model.spot.label===name;
  const ent=window.PBZCodex?.findByName(name);
  const cx=ent?`<button class="p-codex-btn" data-open-codex="${ent.id}">${ico('npc')}图鉴</button>`:'';
  const loc=pid?`<button class="p-loc-btn ${active?'active':''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>`:'';
  return `<div class="p-card"><div class="p-card-top"><span class="p-card-name">${ico('npc')}${esc(name)}</span><span style="display:inline-flex;gap:5px;flex-wrap:wrap">${cx}${loc}</span></div><span class="p-card-desc">${esc(role)}</span></div>`;
 }).join('')}</div></div>`;
}
function renderPinbar(){
 const bar=$('pinbar'),sp=model.spot;
 const show=Boolean(sp&&!model.open);
 bar.hidden=!show;
 if(!show)return;
 const owner=byId.get(sp.quest);
 bar.innerHTML=`<span>${ico('pin')} ${esc(sp.label)} · ${esc(pinPlace(sp.id))}</span>${owner?`<button id="reopen">返回《${esc(owner.name)}》</button>`:''}<button id="clearspot" aria-label="清除定位">×</button>`;
}
// 索引只建一次。按显式关系分组，不通过共享节点推断新的依赖。
const edgeIndices=new Map(LINKS.map(([a,b],i)=>[`${a}:${b}`,i]));
const threadGroups=THREAD_GROUPS.map(([id,title,keys])=>({id,title,edges:keys.map(key=>edgeIndices.get(key))}));
const groupedEdges=new Set(threadGroups.flatMap(g=>g.edges));
LINKS.forEach((e,i)=>{if(!groupedEdges.has(i))threadGroups.push({id:`edge-${e[0]}-${e[1]}`,title:e[3],edges:[i]})});
const threadColors=['#ebbd75','#81cec0','#ec9988','#c6a7eb','#9bbfe4'];
const threadDashes=['none','8 4','2 4','10 4 2 4','5 3'];
let thread=null,threadHint=false;
function threadView(){
 if(!thread)return null;
 const groups=threadGroups.filter(g=>g.edges.some(i=>LINKS[i].slice(0,2).includes(model.picked)))
  .map((g,i)=>({...g,color:threadColors[i%5],dash:threadDashes[(i+Math.floor(i/5))%5]}));
 const shown=groups.filter(g=>!thread.group||g.id===thread.group),edges=new Map(),nodes=new Map([[model.picked,new Set()]]);
 for(const g of shown)for(const i of g.edges){
  if(!edges.has(i))edges.set(i,[]);
  edges.get(i).push(g);
  for(const id of LINKS[i].slice(0,2)){
   if(!nodes.has(id))nodes.set(id,new Set());
   nodes.get(id).add(g.title);
  }
 }
 return {groups,shown,edges,nodes};
}
function threadStyle(g){return `--thread-color:${g.color};--thread-dash:${g.dash}`}
function threadAnchor(q){return isCollectQuest(q)?collectOrigin(q):q.pins.find(([id])=>q.id===model.picked&&id===model.pin)||q.pins[0]}
function fitThread(){
 const points=[...threadView().nodes.keys()].map(id=>mapPoint(threadAnchor(byId.get(id))[0]));
 const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),box=safe();
 if(small()){box.t=Math.max(box.t,legendBottom()+8);box.b=size.h*.54-8;if(box.b-box.t<72)box.t=box.b-72}
 else box.r=Math.max(box.l+180,size.w-Math.min(372,size.w*.42)-42);
 const bounds=[Math.min(...xs)-70,Math.min(...ys)-45,Math.max(...xs)+70,Math.max(...ys)+45];
 thread.fitMinimum=fitScale(bounds,box);
 fit(bounds,maxZoom(),box);
}
function leaveThread(){
 if(!thread)return;
 const {camera,layout,viewport,selection,expanded}=thread;thread=null;cancelMotion();Object.assign(model,selection);
 $('popup').classList.toggle('expanded',expanded);
 if(viewport[0]===size.w&&viewport[1]===size.h){Object.assign(cam,camera);layoutCam=layout;applyCamera()}
 else if(model.scope)fitRegion(model.scope);else fit(FULL_BOUNDS);
}
function toggleThread(trigger){
 if(thread){leaveThread();update();if(!trigger.isConnected)$('popup').querySelector('[data-thread-toggle]')?.focus();return}
 if(PBZModes.state.mode!=='quest'||!model.picked){threadHint=true;syncLegend();return}
 threadHint=false;
 thread={camera:{...cam},layout:{...layoutCam},viewport:[size.w,size.h],group:null,expanded:$('popup').classList.contains('expanded'),selection:
  {picked:model.picked,pin:model.pin,edge:model.edge,open:model.open,spot:model.spot}};
 $('popup').classList.remove('expanded');
 model.open=true;model.edge=-1;update(fitThread);
 if(!trigger.isConnected||isLegendCollapsed())$('popup').querySelector('[data-thread-toggle]')?.focus({preventScroll:true});
}
function renderThreads(view){
 if(!view.groups.length)return '<p class="p-intro">这项任务暂无已收录的脉络。</p>';
 const controls=view.groups.length>1?`<div class="thread-tabs" role="group" aria-label="选择脉络"><button class="chip" data-thread-group="" aria-pressed="${!thread.group}">全部脉络</button>${view.groups.map(g=>`<button class="chip" data-thread-group="${g.id}" aria-pressed="${thread.group===g.id}"><svg aria-hidden="true" viewBox="0 0 18 8" style="${threadStyle(g)}"><path d="M0 4H18"/></svg>${esc(g.title)}</button>`).join('')}</div>`:'';
 const junctions=[...view.nodes].filter(([,groups])=>groups.size>1);
 return controls+(junctions.length?`<p class="thread-note">交汇：${junctions.map(([id,groups])=>`${esc(byId.get(id).name)}（${[...groups].map(esc).join('、')}）`).join('；')}</p>`:'')+view.shown.map(g=>`<section class="p-sec thread-list" style="${threadStyle(g)}"><h3>${esc(g.title)}</h3><ul>${g.edges.map(i=>{
  const [a,b,type,badge,why]=LINKS[i];
  return `<li data-rel-idx="${i}" class="${model.edge===i?'active':''}"><div><button data-thread-node="${a}" ${a===model.picked?'aria-current="true"':''}>${esc(byId.get(a).name)}</button><span aria-label="至"> → </span><button data-thread-node="${b}" ${b===model.picked?'aria-current="true"':''}>${esc(byId.get(b).name)}</button></div><small>${esc(badge||LINK_META[type].name)}：${esc(why)}</small></li>`;
 }).join('')}</ul></section>`).join('');
}
function renderPopup(){
 const q=byId.get(model.picked),pop=$('popup'),show=Boolean(q&&model.open);
 pop.hidden=!show;
 const modal=show&&isModal()&&!thread;
 $('scrim').hidden=!modal;
 pop.setAttribute('aria-modal',String(modal));
 renderPinbar();
 if(!show)return;
 const allRels=neighbors(q.id).filter(({i})=>LINKS[i][2]!=='main');
 const prereqs=allRels.filter(({i})=>LINKS[i][1]===q.id&&LINKS[i][2]!=='story').map(({i,id})=>({i,oid:id,dir:'←'}));
 const unlocks=allRels.filter(({i})=>LINKS[i][0]===q.id&&LINKS[i][2]!=='story').map(({i,id})=>({i,oid:id,dir:'→'}));
 const stories=allRels.filter(({i})=>LINKS[i][2]==='story').map(({i,id})=>({i,oid:id,dir:'·'}));
 const qAnchor=thread?threadAnchor(q):anchor(q),activePin=qAnchor[0],isDone=done.has(q.id);
 const pins=q.pins.map(([id,l])=>`<button class="chip ${(model.spot?model.spot.id===id:id===activePin)?'active':''}" data-locate="${id}" data-slabel="${esc(l)}" data-owner="${q.id}">${ico('pin')}${esc(l)}</button>`).join('');
 pop.innerHTML=`<button class="p-grab" id="grab" aria-label="展开或收起抽屉"></button><div class="p-head"><div class="p-head-info"><div class="p-title-row"><span class="f-kind k-${q.kind}">${ico(KIND_ICO[q.kind])}${q.kind}${q.kind==='主线'?' '+q.num:''}</span><h2 id="poptitle">${esc(q.name)}</h2></div><span class="p-loc">${esc(regions[marks[activePin][0]])} · ${esc(qAnchor[1])}</span></div><div class="p-head-acts"><button class="p-done ${isDone?'on':''}" data-done="${q.id}" aria-pressed="${isDone}">${isDone?ico('check')+' 已完成':'标为完成'}</button><button class="p-thread" data-thread-toggle aria-pressed="${Boolean(thread)}">脉络</button><button class="p-close" id="clear" aria-label="收起">×</button></div></div>`
 + (isCollectQuest(q)&&!thread?'<div class="p-site-status" hidden><span role="status"></span><button type="button" data-clear-collect-site>清除定位</button></div>':'')
 +`<div class="p-body">`
 +(thread?renderThreads(threadView()):`<p class="p-intro">${esc(q.intro)}</p>`
 +(q.warning?`<p class="warning">注意：${esc(q.warning)}</p>`:'')
 +renderRelGroup('前置条件',prereqs)
 +renderLoot(q)
 +(renderNpcs(q)||`<div class="p-sec"><h3>相关线索</h3><p class="p-card-desc">${esc(q.cast.replaceAll('|',' '))}</p></div>`)
 +`<div class="p-sec"><h3>任务流程</h3><ol class="p-steps">${q.tasks.split('|').map(t=>`<li>${esc(t)}</li>`).join('')}</ol></div>`
 +`<div class="p-sec"><h3>相关地点</h3><div class="p-pins">${pins}</div></div>`
 +(q.id==='m9'?`<div class="p-sec"><h3>结局条件</h3><div class="p-cards"><div class="p-card"><span class="p-card-desc">结局分支在与冷荼开战前锁定：未完成《湖心秘密》→「湮灭」；完成《湖心秘密》但五龙柱不足五胜→「龙吟」；《湖心秘密》完成且龙柱五胜→「决战」（迎战左殇：真龙之躯）。六十六天模式耗尽天数为「饮恨」。</span></div></div></div>`:'')
 +renderRelGroup('后续影响',unlocks)
 +renderRelGroup('相关剧情（不影响推进）',stories))
 +`</div>`;
 if(isCollectQuest(q)&&!thread)syncCollectPopup();
 if(model.edge>=0){const el=pop.querySelector(`[data-rel-idx="${model.edge}"]`);if(el)el.scrollIntoView({block:'nearest',behavior:thread?'instant':'smooth'})}
}
function regionLabel(r,cx,cy,taken,overview,counts){
 const x=sx(cx),y=sy(cy-80);
 const n=regions[r],active=model.scope===r,fs=small()?13:17;
 const label=overview?`${n} · ${counts?.get(r)??(counts?0:quests.filter(q=>hasRegion(q,r)).length)}`:n;
 const w=Math.ceil(textWidth(label,fs)+label.length*fs*.12)+12,h=overview?26:25;
 const b=place(x,y,w,h,taken,true),ox=b.x+w/2,oy=b.y+h/2;
 const skin=overview?' area-count':'';
 return `<g class="area-label${skin}${active?' area-current':''}" role="button" tabindex="0" data-r="${r}" aria-label="放大${n}" aria-pressed="${active}"><title>查看${n}的任务</title><g class="inv-s" data-ax="${ox}" data-ay="${oy}" style="transform-origin:${ox}px ${oy}px"><rect x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="${overview?5:4}"/><text x="${b.x+6}" y="${b.y+18}" style="font-size:${fs}px">${label}</text></g></g>`;
}
function draw(view=modeView()){
 const active=document.activeElement,restore=active?.closest?.('#map [data-pick],#map [data-edge],#map [data-r],#map [data-sr-step],#map [data-cl-focus],#map [data-collect-site]');const restoreAttr=restore&&[...restore.attributes].find(a=>['data-pick','data-edge','data-r','data-sr-step','data-cl-focus','data-collect-site'].includes(a.name));
 $('terrain').setAttribute('transform',`translate(${sx(0)} ${sy(0)}) scale(${layoutCam.k})`);
 const taken=obstacles(),mode=PBZModes.state.mode,summarize=mode==='collect'&&small()&&!model.scope;
 const flow=mode==='quest'?threadView():null;
 const overview=!flow&&mode==='quest'&&regionalOverview(),counts=summarize?new Map():null;
 if(counts)for(const c of view.items)counts.set(c.region,(counts.get(c.region)||0)+1);
 const baseQs=flow?quests.filter(q=>flow.nodes.has(q.id)):overview||mode!=='quest'?[]:baseVisible(),baseSet=new Set(baseQs.map(q=>q.id));
 const selected=model.picked,near=neighbors(selected),nearIds=new Set(near.map(e=>e.id));
 const guestQs=!flow&&selected?quests.filter(q=>!baseSet.has(q.id)&&hasRegion(q,model.scope)&&(!overview&&(q.id===selected||nearIds.has(q.id))||q.id===selected&&isCollectQuest(q))):[];
 const pts=new Map();
 if(flow&&!isModal()&&!$('popup').hidden){const r=$('popup').getBoundingClientRect(),base=$('atlas').getBoundingClientRect();taken.push({x:r.left-base.left,y:r.top-base.top,w:r.width,h:r.height})}
 for(const q of baseQs){const [x,y]=mapPoint((flow?threadAnchor(q):regionalEntry(q)||baseAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);taken.push({x:sx(x)-4,y:sy(y)-4,w:8,h:8})}
 $('areas').innerHTML=Object.entries(sheet).map(([r,[x,y]])=>regionLabel(+r,x,y,taken,overview||summarize,counts)).join('');
 refreshRegionTabs(sceneMatrix());
 if(mode!=='quest')PBZModes.drawOverlay(view,{mapPoint,sx,sy,place,taken,textWidth,summarize});
 else drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow});
 if(flow)$('spot').replaceChildren();else drawSpot();
 drawCollectSites();
 zoomButtons(target?.k??cam.k);
 if(restoreAttr)$('map').querySelector(`[${restoreAttr.name}="${CSS.escape(restoreAttr.value)}"]`)?.focus({preventScroll:true});
}
function questCurve(start,end,i){
 const [x,y]=start,[u,v]=end,dx=u-x,dy=v-y,d=Math.hypot(dx,dy);
 // 相反方向的边向各自左侧弯曲；同一点位的关联用短回环。
 const bow=Math.min(34,d*.17),side=1+(i%3)*.18;
 const c1=d<1?[x-23,y-24]:[x+dx*.33-dy/d*bow*side,y+dy*.33+dx/d*bow*side];
 const c2=d<1?[u+23,v-24]:[u-dx*.33-dy/d*bow*side,v-dy*.33+dx/d*bow*side];
 const path=`M${start}C${c1} ${c2} ${end}`;
 const mx=(x+3*c1[0]+3*c2[0]+u)/8,my=(y+3*c1[1]+3*c2[1]+v)/8;
 const angle=Math.atan2(v-y+c2[1]-c1[1],u-x+c2[0]-c1[0])*180/Math.PI;
 return {path,mx,my,angle};
}
function wireArrow({mx,my,angle},className){
 return `<g class="inv-s" style="transform-origin:${mx}px ${my}px"><path class="${className}" d="M-3 -3L1 0L-3 3" transform="translate(${mx} ${my}) rotate(${angle})"/></g>`;
}
function drawThreadWire(i,points,groups){
 const [a,b,type,badge,why]=LINKS[i],curve=questCurve(points.get(a),points.get(b),i),{path}=curve;
 const label=esc(`${byId.get(a).name} → ${byId.get(b).name}：${badge||LINK_META[type].name}。${why}`);
 const paint=groups.length===1?threadStyle(groups[0]):'--thread-color:#e9e0cc;--thread-dash:3 3';
 return `<g class="wire thread-wire${model.edge===i?' active':''}" tabindex="0" role="button" data-edge="${i}" style="${paint}" aria-label="${label}"><title>${groups.map(g=>esc(g.title)).join('、')} · ${label}</title><path class="thread-hit" d="${path}"/><path class="thread-casing" d="${path}"/><path class="visible" d="${path}"/>${wireArrow(curve,'thread-arrow')}</g>`;
}
function drawWireEntry(i,points,taken,lines,dim=false,forceActive=false){
 const [a,b,type,badge,why]=LINKS[i],start=points.get(a),end=points.get(b);if(!start||!end)return;
 const curve=questCurve(start,end,i),{path,mx,my}=curve;
 const meta=LINK_META[type],activeCls=(model.edge===i||forceActive)?'active':'',dimCls=dim?'wire-dim':'';
 const visible=`<path class="visible" d="${path}"/>${meta.directed?wireArrow(curve,'wire-arrow'):''}`;
 if(type==='main'){
  lines.push(`<g class="wire wire-main ${dimCls}" data-main="${i}">${visible}</g>`);
  return;
 }
 const hasIco=Boolean(meta.box&&meta.ico);
 const lw=Math.ceil(textWidth(badge,11))+(meta.box?(hasIco?26:14):6),lh=20;
 // 胶囊和任务标牌一样单独避让，线身始终由两端地标决定。
 const lb=place(mx,my-19,lw,lh,taken,true),lx=lb.x+lb.w/2,ly=lb.y+lh/2;
 const tx=clamp(mx,lb.x,lb.x+lw),ty=clamp(my,lb.y,lb.y+lh),lead=`M${mx} ${my}L${tx} ${ty}`;
 const badgeEl=meta.box
  ?`<rect class="badge-bg" x="${lb.x}" y="${lb.y}" width="${lw}" height="${lh}" rx="${meta.rx}"/>${hasIco?`<use class="wire-ico" href="#ico-${meta.ico}" x="${lb.x+6}" y="${lb.y+4}" width="12" height="12"/><text x="${lb.x+21}" y="${ly+3.8}">${esc(badge)}</text>`:`<text x="${lx}" y="${ly+3.8}" text-anchor="middle">${esc(badge)}</text>`}`
  :`<text x="${lx}" y="${ly+3.8}" text-anchor="middle">${esc(badge)}</text>`;
 const label=esc(`${meta.name}：${badge}，${why}`);
 lines.push(`<g tabindex="0" role="button" class="wire wire-${type} ${activeCls} ${dimCls}" data-edge="${i}" aria-label="${label}"><title>${label}</title><path class="line-hit" d="${path} ${lead}"/>${visible}<path class="wire-lead" d="${lead}"/><g class="wire-label inv-s" style="transform-origin:${tx}px ${ty}px">${badgeEl}</g></g>`);
}
function drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow}){
 const ns=[];
 const rel=flow?null:activeRel(),relIds=rel?relQuestSet(rel):null;
 const relNearIds=selected&&rel?new Set(near.filter(({i})=>matchesRel(LINKS[i][2],rel)).map(e=>e.id)):null;
 const renderNode=(q,guest)=>{const [x,y]=pts.get(q.id),c=colors[q.kind],isDone=done.has(q.id),entry=!flow&&regionalEntry(q);const name=(q.kind==='主线'?q.num+' ':'')+q.name+(entry?' · 本区地点':''),w=Math.ceil(textWidth(name,12.5))+28;const b=place(x,y,w,24,taken);const tx=clamp(x,b.x,b.x+w),ty=clamp(y,b.y,b.y+24);
  const mark=q.kind==='主线'?`<circle cx="${x}" cy="${y}" r="5.2"/><circle cx="${x}" cy="${y}" r="2" fill="#14181b" stroke="none"/>`:q.kind==='迷局'?`<path d="M${x} ${y-5.8}l5.8 5.8-5.8 5.8-5.8-5.8Z"/>`:q.kind==='收集'?`<path d="M${x} ${y-5.5}l5.2 9h-10.4Z"/>`:`<rect x="${x-4.5}" y="${y-4.5}" width="9" height="9" rx="1.5"/>`;
  const halo=selected===q.id?`<circle class="halo" cx="${x}" cy="${y}" r="11"/>`:'';
  const plate=q.kind==='主线'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="4"/><rect class="plate-accent" x="${b.x}" y="${b.y}" width="3" height="24" rx="1.5"/>`
   :q.kind==='迷局'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24"/><polygon class="plate-shape" points="${b.x+5},${b.y} ${b.x+w-5},${b.y} ${b.x+w},${b.y+5} ${b.x+w},${b.y+19} ${b.x+w-5},${b.y+24} ${b.x+5},${b.y+24} ${b.x},${b.y+19} ${b.x},${b.y+5}"/>`
   :`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="2"/><line class="scroll-rod" x1="${b.x+1}" y1="${b.y-1.5}" x2="${b.x+1}" y2="${b.y+25.5}"/><line class="scroll-rod" x1="${b.x+w-1}" y1="${b.y-1.5}" x2="${b.x+w-1}" y2="${b.y+25.5}"/>`;
  const nodeIco=`<use class="node-ico" href="#ico-${isDone?'check':KIND_ICO[q.kind]}" x="${b.x+7}" y="${b.y+5.5}" width="13" height="13"/>`;
  const dimmed=!flow&&(selected?(q.id!==selected&&(relNearIds?!relNearIds.has(q.id):!nearIds.has(q.id))):(relIds?!relIds.has(q.id):false));
  const joined=flow?.nodes.get(q.id),junction=joined?.size>1;
  const ring=junction?`<circle class="thread-junction" cx="${x}" cy="${y}" r="7"/>`:'';
  const point=flow?`${ring}<circle class="thread-point" cx="${x}" cy="${y}" r="4"/>`:`${halo}<g fill="${c}" stroke="#121619" stroke-width="1.6">${mark}</g>`;
  const nameplate=flow?`<rect class="nameplate thread-plate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="5"/>`:plate;
  const location=esc((flow?threadAnchor(q):entry||anchor(q))[1]);
  const relMatch=!selected&&relIds&&relIds.has(q.id);
  ns.push(`<g role="button" tabindex="0" data-pick="${q.id}" class="qnode k-${q.kind} ${selected===q.id?'picked':''} ${guest?'guest':''} ${isDone?'done':''} ${relMatch?'rel-match':''} ${dimmed?'unrelated':''}${entry?' regional-entry':''}" data-anchor-pin="${(flow?threadAnchor(q):entry||anchor(q))[0]}" aria-label="${q.kind}：${q.name}${entry?'（本区地点）':''}${isDone?'（已完成）':''}${guest?'，跨类关联':''}${junction?'，脉络交汇':''}"><title>${q.kind} · ${q.name} · ${location}${junction?' · 交汇：'+[...joined].map(esc).join('、'):''}</title><path class="lead" d="M${x} ${y}L${tx} ${ty}"/><g class="node-mark inv-s" style="transform-origin:${x}px ${y}px">${point}</g><g class="plate inv-s" data-ax="${tx}" data-ay="${ty}" style="transform-origin:${tx}px ${ty}px">${nameplate}${nodeIco}<text x="${b.x+23}" y="${b.y+16}">${name}</text></g></g>`);
 };
 for(const q of baseQs)renderNode(q,false);
 for(const q of guestQs){const [x,y]=mapPoint((regionalEntry(q)||guestAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);renderNode(q,true)}
 $('labels').innerHTML=ns.join('');
 const lines=[];
 if(flow){
  for(const [i,groups] of flow.edges)lines.push(drawThreadWire(i,pts,groups));
 }else if(selected){
  for(const {i} of near){
   const type=LINKS[i][2],hit=matchesRel(type,rel);
   drawWireEntry(i,pts,taken,lines,Boolean(rel&&!hit),Boolean(rel&&hit));
  }
 }else if(rel){
  for(let i=0;i<LINKS.length;i++)if(matchesRel(LINKS[i][2],rel))drawWireEntry(i,pts,taken,lines,false,true);
 }else if(model.kind==='主线'){
  for(let i=1;i<9;i++){const A=pts.get('m'+i),B=pts.get('m'+(i+1));if(A&&B)lines.push(`<path d="M${A}L${B}" stroke="rgba(207,169,104,.38)" stroke-width="1.2" vector-effect="non-scaling-stroke" fill="none"/>`)}
 }
 $('lines').innerHTML=lines.join('');
}
function drawCollectSites(){
 const layer=$('collect-sites'),quest=activeCollectQuest();
 if(!quest){layer.replaceChildren();return}
 const project=id=>{const [x,y]=mapPoint(id);return [sx(x),sy(y)]};
 const origin=collectOrigin(quest)[0],start=project(origin),lines=[],nodes=[];
 for(const [id,label] of new Map(quest.pins)){
  if(id===origin)continue;
  const [x,y]=project(id),item=collectibleSites.has(`${quest.id}:${id}`);
  lines.push(`<path class="collect-site-line" data-site-edge="${id}" d="M${start}L${x} ${y}"/>`);
  nodes.push(`<g class="collect-site${item?' is-item':''}" data-collect-site="${id}" data-owner="${quest.id}" data-slabel="${esc(label)}" role="button" tabindex="0" aria-label="${esc(label)}"><title>${esc(label)}</title><g class="inv-s" style="transform-origin:${x}px ${y}px"><circle class="site-hit" cx="${x}" cy="${y}" r="9"/><circle class="site-dot" cx="${x}" cy="${y}" r="4"/></g></g>`);
 }
 layer.innerHTML=lines.join('')+nodes.join('');
 syncCollectSites();
}
function syncCollectSites(){
 const pin=model.spot?.id;
 for(const el of $('collect-sites').querySelectorAll('[data-collect-site]'))el.setAttribute('aria-pressed',String(+el.dataset.collectSite===pin));
 for(const el of $('collect-sites').querySelectorAll('[data-site-edge]'))el.classList.toggle('active',+el.dataset.siteEdge===pin);
}
function syncCollectPopup(){
 const q=activeCollectQuest(),pop=$('popup'),status=pop.querySelector('.p-site-status');
 if(!q||!status||pop.hidden)return;
 const spot=model.spot;
 status.hidden=!spot;
 status.querySelector('span').textContent=spot?`当前地点：${regions[marks[spot.id][0]]} · ${spot.label}`:'';
 for(const button of pop.querySelectorAll('[data-locate],[data-spot]')){
  const id=+(button.dataset.locate||button.dataset.spot);
  const active=spot?id===spot.id&&(button.dataset.locate||button.dataset.slabel===spot.label):Boolean(button.dataset.locate)&&id===collectOrigin(q)[0];
  button.classList.toggle('active',Boolean(active));
  button.setAttribute('aria-pressed',String(Boolean(active)));
 }
}
function drawSpot(){
 if(model.spot&&marks[model.spot.id]){
  const [wx,wy]=mapPoint(model.spot.id),x=sx(wx),y=sy(wy);
  const tag=model.spot.label,tw=Math.ceil(textWidth(tag,11.5))+28,collect=activeCollectQuest(),tx=collect?x-tw/2:clamp(x-tw/2,6,Math.max(6,size.w-tw-6)),ty=collect?y-36:Math.max(6,y-36);
  $('spot').innerHTML=`<g class="inv-s" style="transform-origin:${x}px ${y}px"><circle class="spot-ring" cx="${x}" cy="${y}" r="8"/><circle class="spot-dot" cx="${x}" cy="${y}" r="5.5"/><rect class="spot-tag" x="${tx}" y="${ty}" width="${tw}" height="22" rx="11"/><use class="spot-ico" href="#ico-pin" x="${tx+7}" y="${ty+4.5}" width="13" height="13"/><text class="spot-text" x="${tx+23}" y="${ty+15}">${esc(tag)}</text></g>`;
 }else{$('spot').innerHTML=''}
}
function syncLegend(){
 const lg=$('legend'),body=$('lg-body'),toggle=lg.querySelector('[data-lg-toggle]'),badge=$('lg-badge'),status=$('lg-status');
 const collapsed=isLegendCollapsed();
 lg.classList.toggle('collapsed',collapsed);
 body.inert=collapsed;
 toggle.setAttribute('aria-expanded',String(!collapsed));
 toggle.setAttribute('aria-label',collapsed?'展开图例':'收起图例');
 toggle.textContent=collapsed?'展开':'收起';
 toggle.disabled=compactCollectLegend();
 toggle.title=toggle.disabled?'清除定位后可展开图例':'收起或展开图例';
 const isQuest=PBZModes.state.mode==='quest';
 lg.querySelector('[data-thread-toggle]').setAttribute('aria-pressed',String(Boolean(thread)));
 lg.querySelectorAll('[data-lg-kind]').forEach(b=>b.setAttribute('aria-pressed',String(isQuest&&b.dataset.lgKind===model.kind)));
 lg.querySelectorAll('[data-lg-rel]').forEach(b=>b.setAttribute('aria-pressed',String(isQuest&&b.dataset.lgRel===model.relFilter)));
 const doneBtn=lg.querySelector('[data-lg-done]');
 doneBtn.setAttribute('aria-pressed',String(isQuest&&model.hideDone));
 const spotBtn=lg.querySelector('[data-lg-spot]'),hasSpot=Boolean(model.spot&&marks[model.spot.id]);
 spotBtn.setAttribute('aria-disabled',String(!hasSpot));
 spotBtn.classList.toggle('lg-ready',hasSpot);
 spotBtn.title=hasSpot?`点击回看定位：${model.spot.label}`:'有定位点时点击居中回看';
 const tags=[];
 let emptyRel=false;
 if(isQuest&&model.relFilter){
  const relIds=relQuestSet(model.relFilter),matched=baseVisible().filter(q=>relIds.has(q.id)).length;
  emptyRel=matched===0&&model.kind!=='全部';
  tags.push(`${(REL_GROUPS[model.relFilter]||LINK_META[model.relFilter]).name}·${matched}项`);
 }
 if(isQuest&&model.hideDone){
  const hiddenCount=quests.filter(q=>inScope(q)&&done.has(q.id)).length;
  tags.push(`隐已完成(${hiddenCount})`);
 }
 badge.hidden=!collapsed||!tags.length;
 badge.textContent=tags.join(' / ');
 status.hidden=!threadHint&&!tags.length;
 status.innerHTML=threadHint?'<span role="status">先在任务地图选一个任务。</span>':tags.length?`<span>${esc(tags.join(' · '))}</span><span class="lg-status-acts">${emptyRel?'<button type="button" class="lg-clear" data-lg-all>看全部</button>':''}<button type="button" class="lg-clear" data-lg-clear>复位</button></span>`:'';
 syncLegendBottom();
}
function modeView(){return PBZModes.view(model.scope,regions,marks)}
function update(beforeDraw){
 const view=modeView();
 document.querySelectorAll('#filters button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===model.kind)));
 document.querySelectorAll('#modes [data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===PBZModes.state.mode)));
 $('atlas').dataset.mode=PBZModes.state.mode;
 $('atlas').classList.toggle('thread-open',Boolean(thread));
 PBZModes.renderModeBar(view);PBZModes.renderModePanel(view);
 syncLegend();
 beforeDraw?.();renderPopup();draw(view);
}
function setMode(nextMode){
 if(PBZModes.state.mode===nextMode)return;
 PBZModes.state.mode=nextMode;
 if(!model.scope&&nextMode!=='quest'){
  const view=modeView(),region=view.route?.region||view.all[0]?.region;
  if(region){seekRegion(region,true);return}
 }
 if(nextMode==='quest'&&autoScoped){
  model.scope=0;model.region=0;autoScoped=false;
 }
 clear();
}
function modeBox(){
 const box=safe(),panel=$('mode-panel');
 if(panel.hidden||PBZModes.state.mode==='quest')return box;
 const base=$('atlas').getBoundingClientRect(), b=panel.getBoundingClientRect();
 if(small()){
  box.b=Math.min(box.b,b.top-base.top-12);
  box.t=Math.min(box.b-24,Math.max(box.t,legendBottom()+12));
 }else box.l=Math.max(box.l,b.right-base.left+20);
 return box;
}
function focusModePin(pinId,label,quest){
 const region=marks[pinId][0];
 if(model.scope)model.scope=region;
 model.region=region;model.spot={id:pinId,label,quest};
 update(()=>{
  const [x,y]=mapPoint(pinId),b=modeBox();
  const k=clamp(Math.max(cam.k,fitScale([x-120,y-96,x+120,y+96],b)),minZoom(),maxZoom());
  setTarget({k,cx:x-(b.l+b.r-size.w)/2/k,cy:y-(b.t+b.b-size.h)/2/k});
 });
}
function focusSpeedrunStep(idx){
 const {route,steps}=modeView();
 if(!steps.length)return;
 PBZModes.state.routeId=route.id;
 PBZModes.state.stepIndex=clamp(idx,0,steps.length-1);
 const step=steps[PBZModes.state.stepIndex];
 focusModePin(step.pinId,`第${PBZModes.state.stepIndex+1}步 · ${step.short||step.title}`,step.questId);
 $('mode-panel').querySelector('.sr-step.active')?.scrollIntoView({block:'nearest'});
}
function focusCollectItem(itemId){
 const item=modeView().items.find(c=>c.id===itemId);
 if(!item)return;
 PBZModes.state.activeCollectId=itemId;
 if(!model.scope&&small())model.scope=item.region;
 focusModePin(item.pinId,item.name,item.questId);
}
function pick(id){
 threadHint=false;
 if(thread){
  if(model.picked===id)return;
  model.picked=id;model.pin=0;model.edge=-1;thread.group=null;update(fitThread);return;
 }
 if(model.picked===id&&model.open&&model.edge===-1){clear();return}
 const q=byId.get(id);
 if(model.scope&&!hasRegion(q,model.scope)){model.scope=marks[q.pins[0][0]][0];model.region=model.scope;fitRegion(model.scope)}
 const here=anchor(q)[0];model.picked=id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;$('popup').classList.remove('expanded');update();
}
function clear(beforeDraw){leaveThread();threadHint=false;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;$('popup').classList.remove('expanded');update(beforeDraw)}
function visibleSpotBox(){
 const box=safe();
 if(small()&&model.open){
  const atlas=$('atlas'),share=parseFloat(getComputedStyle(atlas).getPropertyValue('--drawer-share'))/100;
  box.b=Math.min(box.b,size.h*(1-share)-8);
  const belowLegend=legendBottom()+28;
  box.t=Math.min(box.b-36,Math.max(box.t,belowLegend));
 }
 return box;
}
let collectPopupScroll=0;
function collectSpotBox(){
 const box=safe(),pop=$('popup');
 if(small()){
  box.t=legendBottom()+8;
  box.b=pop.hidden?size.h-52:Math.max(pop.offsetTop,size.h*.54)-8;
 }else if(!pop.hidden&&!isModal())box.r=Math.min(box.r,pop.offsetLeft-10);
 const bar=$('pinbar');
 if(!bar.hidden)box.b=Math.min(box.b,bar.offsetTop-8);
 return box;
}
function panToCollectSpot(){
 const box=collectSpotBox(),atlas=$('atlas').getBoundingClientRect(),spot=$('spot');
 const tag=spot.querySelector('.spot-tag')?.getBoundingClientRect(),dot=spot.querySelector('.spot-dot')?.getBoundingClientRect();
 if(!tag||!dot)return;
 const shift=(lo,hi,min,max)=>hi-lo>max-min?(min+max-lo-hi)/2:Math.min(0,max-hi)+Math.max(0,min-lo);
 const legend=$('legend'),boxes=small()?[box]:[
  {...box,r:Math.min(box.r,legend.offsetLeft-8)},
  {...box,t:Math.max(box.t,legendBottom()+8)}
 ];
 const candidates=boxes.filter(b=>b.r-b.l>=tag.width&&b.b-b.t>=dot.bottom-tag.top);
 const moves=(candidates.length?candidates:[box]).map(b=>[
  shift(tag.left-atlas.left,tag.right-atlas.left,b.l,b.r),
  shift(tag.top-atlas.top,dot.bottom-atlas.top,b.t,b.b)
 ]);
 const [dx,dy]=moves.reduce((a,b)=>Math.hypot(...a)<=Math.hypot(...b)?a:b);
 cancelMotion();applyCamera();zoomButtons(cam.k);
 if(Math.abs(dx)>.25||Math.abs(dy)>.25)setTarget({k:cam.k,cx:cam.cx-dx/cam.k,cy:cam.cy-dy/cam.k});
}
function focusCollectSite(pinId,label,quest){
 model.spot={id:pinId,label,quest:quest.id};
 const pop=$('popup');
 pop.classList.remove('expanded');
 syncLegend();syncCollectPopup();
 if(model.open&&(isModal()||small()&&collectSpotBox().b-collectSpotBox().t<48)){
  collectPopupScroll=pop.querySelector('.p-body')?.scrollTop||0;
  model.open=false;renderPopup();$('reopen')?.focus({preventScroll:true});
 }else if(!model.open)renderPinbar();
 syncCollectPopup();syncCollectSites();drawSpot();panToCollectSpot();
}
function clearCollectSpot(){
 model.spot=null;syncLegend();syncCollectPopup();syncCollectSites();renderPinbar();drawSpot();
 ($('popup').hidden?$('map'):$('popup').querySelector('[data-locate].active'))?.focus({preventScroll:true});
}
function reopenSpot(){
 const q=byId.get(model.spot?.quest);
 if(!q)return;
 const sameQuestView=activeCollectQuest()===q;
 PBZModes.state.mode='quest';model.picked=q.id;model.open=true;
 model.pin=isCollectQuest(q)?collectOrigin(q)[0]:q.pins.some(([id])=>id===model.spot.id)?model.spot.id:0;
 if(!sameQuestView){update();return}
 renderPopup();
 const body=$('popup').querySelector('.p-body');if(body)body.scrollTop=collectPopupScroll;
 $('popup').querySelector('[data-locate].active')?.focus({preventScroll:true});
}
function focusSpot(pinId,label,ownerId,moveAnchor=false){
 const owner=byId.get(ownerId);
 if(isCollectQuest(owner)&&activeCollectQuest()===owner){focusCollectSite(pinId,label,owner);return}
 model.picked=ownerId;model.edge=-1;
 if(isCollectQuest(owner))model.pin=collectOrigin(owner)[0];
 else{
  model.region=marks[pinId][0];
  if(model.scope)model.scope=model.region;
  if(moveAnchor||owner.pins.some(([p])=>p===pinId))model.pin=pinId;
  else if(marks[model.pin]?.[0]!==model.region)model.pin=0;
 }
 model.spot={id:pinId,label,quest:ownerId};
 if(isModal())model.open=false;
 if(small())$('popup').classList.remove('expanded');
 const [x,y]=mapPoint(pinId);fit([x-110,y-90,x+110,y+90],maxZoom(),visibleSpotBox());update();
}
function toggleDone(id){if(done.has(id))done.delete(id);else done.add(id);saveDone();update()}
function changeFilter(k){leaveThread();threadHint=false;if(k!==model.kind){layoutCam={...cam};applyCamera()}model.kind=k;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;update()}
$('mode-panel').addEventListener('change', e=>{
 if(!e.target.matches('[data-sr-route]'))return;
 const route=modeView().routes.find(r=>r.id===e.target.value);
 if(!route)return;
 PBZModes.state.routeId=route.id;PBZModes.state.stepIndex=0;
 focusSpeedrunStep(0);
});
let skipClick=false;
$('legend').addEventListener('pointerover',e=>{
 if(e.pointerType==='touch'||thread||PBZModes.state.mode!=='quest')return;
 const rel=e.target.closest('[data-lg-rel]')?.dataset.lgRel||null;
 if(rel!==model.relHover){model.relHover=rel;draw()}
});
$('legend').addEventListener('pointerleave',()=>{
 if(model.relHover){model.relHover=null;draw()}
});
document.addEventListener('click',e=>{if(e.target===$('scrim')){clear();return}if(e.target.closest('#codex'))return;const b=e.target.closest('[data-pick],[data-edge],[data-r],[data-k],[data-locate],[data-spot],[data-done],[data-mode],[data-open-codex],[data-sr-step],[data-sr-done],[data-sr-nav],[data-sr-opt],[data-sr-quest],[data-cl-cat],[data-cl-missing],[data-cl-toggle],[data-cl-focus],[data-collect-site],[data-lg-toggle],[data-lg-kind],[data-lg-rel],[data-lg-done],[data-lg-spot],[data-lg-clear],[data-lg-all],button');if(skipClick)return;if(!b){if(e.target.closest('#map'))clear();return}const d=b.dataset;
 if(d.threadToggle!==undefined){toggleThread(b);return}
 if(d.threadGroup!==undefined&&thread){const group=d.threadGroup;thread.group=group||null;model.edge=-1;update(fitThread);$('popup').querySelector(`[data-thread-group="${CSS.escape(group)}"]`)?.focus({preventScroll:true});return}
 if(d.threadNode&&thread){pick(d.threadNode);$('popup').querySelector('[data-thread-toggle]')?.focus({preventScroll:true});return}
 if(d.lgToggle!==undefined){if(small()&&thread){thread.legendExpanded=!thread.legendExpanded;syncLegend();fitThread()}else if(small()&&PBZModes.state.mode!=='quest')legendModeExpanded=!legendModeExpanded;else{legendCollapsed=!legendCollapsed;try{localStorage.setItem(LEGEND_KEY,legendCollapsed?'1':'0')}catch{}}syncLegend();draw();return}
 if(d.lgKind){if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';if(autoScoped){model.scope=0;model.region=0;autoScoped=false}}changeFilter(model.kind===d.lgKind?'全部':d.lgKind);return}
 if(d.lgRel){leaveThread();if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';if(autoScoped){model.scope=0;model.region=0;autoScoped=false}}model.relFilter=model.relFilter===d.lgRel?null:d.lgRel;model.relHover=null;update();return}
 if(d.lgDone!==undefined){leaveThread();if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';if(autoScoped){model.scope=0;model.region=0;autoScoped=false}}model.hideDone=!model.hideDone;update();return}
 if(d.clearCollectSite!==undefined){clearCollectSpot();return}
 if(d.lgSpot!==undefined){if(activeCollectQuest()&&model.spot){panToCollectSpot();return}if(model.spot&&marks[model.spot.id]){const [x,y]=mapPoint(model.spot.id),box=PBZModes.state.mode==='quest'?visibleSpotBox():modeBox();const k=clamp(Math.max(cam.k,fitScale([x-115,y-92,x+115,y+92],box)),minZoom(),maxZoom());setTarget({k,cx:x-(box.l+box.r-size.w)/2/k,cy:y-(box.t+box.b-size.h)/2/k})}return}
 if(d.lgClear!==undefined){model.relFilter=null;model.relHover=null;model.hideDone=false;update();return}
 if(d.lgAll!==undefined){if(PBZModes.state.mode!=='quest')PBZModes.state.mode='quest';layoutCam={...cam};applyCamera();model.kind='全部';update();return}
 if(d.mode){setMode(d.mode);return}
 if(d.openCodex!==undefined){window.PBZCodex.open(d.openCodex||null,b);return}
 if(d.srStep!==undefined){focusSpeedrunStep(+d.srStep);return}
 if(d.srNav!==undefined){focusSpeedrunStep(modeView().index+Number(d.srNav));return}
 if(d.srDone){PBZModes.toggleSpeedrunStep(d.srDone);update();return}
 if(d.srOpt!==undefined){PBZModes.state.showOptional=!PBZModes.state.showOptional;const view=modeView();if(view.index!==PBZModes.state.stepIndex)model.spot=null;PBZModes.state.stepIndex=view.index;update();return}
 if(d.srQuest){setMode('quest');pick(d.srQuest);return}
 if(d.clCat){PBZModes.state.collectCat=d.clCat;update();return}
 if(d.clMissing!==undefined){PBZModes.state.onlyMissing=!PBZModes.state.onlyMissing;update();return}
 if(d.clToggle){PBZModes.toggleCollectible(d.clToggle);update();return}
 if(d.clFocus){focusCollectItem(d.clFocus);return}
 if(d.pick){pick(d.pick);return}
 if(d.edge!==undefined){const idx=+d.edge;if(thread){model.edge=idx;renderPopup();draw();return}if(!model.picked){const qid=LINKS[idx]?.[0];if(qid)pick(qid)}model.edge=idx;update();return}
 if(d.r){seekRegion(+d.r);return}
 if(d.k){changeFilter(d.k);return}
 if(d.done){toggleDone(d.done);return}
 if(d.spot){focusSpot(+d.spot,d.slabel,d.owner,false);return}
 if(d.collectSite){focusSpot(+d.collectSite,d.slabel,d.owner,true);return}
 if(d.locate){focusSpot(+d.locate,d.slabel||pinNames.get(+d.locate)||'',d.owner,true);return}
 switch(b.id){case 'home':home();break;case 'clear':clear();break;case 'reopen':reopenSpot();break;case 'clearspot':if(activeCollectQuest())clearCollectSpot();else{model.spot=null;renderPinbar();draw()}break;case 'grab':$('popup').classList.toggle('expanded');break;case 'plus':zoom(1.32);break;case 'minus':zoom(1/1.32);break}});
let sheetY=null;
$('popup').addEventListener('pointerdown',e=>{if(e.target.closest('#grab')){sheetY=e.clientY}});
window.addEventListener('pointerup',e=>{if(sheetY===null)return;const dy=e.clientY-sheetY;sheetY=null;if(dy>48){if($('popup').classList.contains('expanded'))$('popup').classList.remove('expanded');else clear()}else if(dy<-36)$('popup').classList.add('expanded')});
window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(PBZCodex.isOpen())return;if(thread){e.preventDefault();toggleThread($('popup').querySelector('[data-thread-toggle]'));return}if(model.open){e.preventDefault();clear()}}});
$('map').addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('[role="button"]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}if(!['+','=','-','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','Escape'].includes(e.key))return;e.preventDefault();if(e.key==='Escape'&&!thread)clear();else if(e.key==='Escape')return;else if(e.key==='Home')home();else if('+=-'.includes(e.key))zoom(e.key==='-'?.8:1.25);else{const from=target||cam;setTarget({...from,cx:from.cx+({ArrowLeft:-55,ArrowRight:55}[e.key]||0)/from.k,cy:from.cy+({ArrowUp:-55,ArrowDown:55}[e.key]||0)/from.k})}});
const map=$('map'),fingers=new Map();let baseline,mapOrigin;
function gesture(){const a=[...fingers.values()],b=a[1]||a[0];return {x:(a[0].x+b.x)/2,y:(a[0].y+b.y)/2,d:Math.hypot(a[0].x-b.x,a[0].y-b.y)}}
function start(){baseline={...gesture(),...cam};if(fingers.size===1)scene.style.removeProperty('will-change')}
function localPoint(e){return {x:e.clientX-mapOrigin.x,y:e.clientY-mapOrigin.y}}
window.addEventListener('scroll',()=>{mapOrigin=map.getBoundingClientRect()},{passive:true});
map.onpointerdown=e=>{
 if(e.button!==0)return;
 cancelMotion();zoomButtons(cam.k);fingers.set(e.pointerId,localPoint(e));start();if(fingers.size>=2)skipClick=true;
};
map.onpointermove=e=>{
 if(!fingers.has(e.pointerId))return;
 fingers.set(e.pointerId,localPoint(e));const g=gesture();
 if(!skipClick&&fingers.size===1&&Math.hypot(g.x-baseline.x,g.y-baseline.y)<4)return;
 skipClick=true;if(!map.hasPointerCapture(e.pointerId))map.setPointerCapture(e.pointerId);
 if(fingers.size===1){
  // 从按下位置计算总位移，整层共用一个物理像素步长，不逐个让文字取整。
  const dpr=window.devicePixelRatio||1;
  cam.cx=baseline.cx-Math.round((g.x-baseline.x)*dpr)/(dpr*baseline.k);
  cam.cy=baseline.cy-Math.round((g.y-baseline.y)*dpr)/(dpr*baseline.k);
 }else{
  const k=clamp(baseline.k*(baseline.d>1&&g.d>1?g.d/baseline.d:1),minZoom(),maxZoom());
  if(k!==cam.k)scene.style.willChange='transform';
  cam.k=k;
  cam.cx=baseline.cx+(baseline.x-size.w/2)/baseline.k-(g.x-size.w/2)/k;
  cam.cy=baseline.cy+(baseline.y-size.h/2)/baseline.k-(g.y-size.h/2)/k;
 }
 requestPaint();
};
function end(e){
 if(!fingers.delete(e.pointerId))return;
 if(fingers.size){start();requestPaint();return}
 if(skipClick||scene.style.transform)requestPaint();
 setTimeout(()=>skipClick=false,0);
}
window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
map.addEventListener('wheel',e=>{
 e.preventDefault();if(fingers.size)return;
 const {x,y}=localPoint(e),unit=e.deltaMode===1?16:e.deltaMode===2?size.h:1;
 zoom(Math.exp(-clamp(e.deltaY*unit,-150,150)*.002),x,y);
},{passive:false});
function layout(){const h=window.self===window.top?innerHeight:(innerWidth<650?685:720);$('atlas').style.setProperty('--screen',h+'px');const r=$('atlas').getBoundingClientRect();mapOrigin=r;size.w=r.width;size.h=r.height;if(thread){update(fitThread);return}if(model.scope)fitRegion(model.scope);else fit(FULL_BOUNDS);update()}
if(window.PBZCodex){
 PBZCodex.init({
  pinPlace,
  questById:byId,
  pauseMap:()=>{cancelMotion();applyCamera();zoomButtons(cam.k)},
  locateFromCodex:(pinId,label,qid)=>{
   if(!marks[pinId])return;
   PBZModes.state.mode='quest';
   model.scope=model.region=marks[pinId][0];
   model.picked=null;model.open=false;model.edge=-1;model.pin=0;
   model.spot={id:pinId,label,quest:qid};
   const [x,y]=mapPoint(pinId);
   fit([x-110,y-90,x+110,y+90],maxZoom(),visibleSpotBox());
   update();
   $('map').focus({preventScroll:true});
  },
  openQuestFromCodex:qid=>{
   if(!byId.has(qid))return;
   if(PBZModes.state.mode!=='quest')setMode('quest');
   if(model.picked!==qid||!model.open)pick(qid);
   $('clear')?.focus({preventScroll:true});
  }
 });
}
if(window.ResizeObserver)new ResizeObserver(syncLegendBottom).observe($('legend'));
formTerrain();layout();window.addEventListener('resize',layout);
