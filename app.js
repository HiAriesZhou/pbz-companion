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
const {done,toggle:toggleQuestProgress}=PBZProgress.createStore('quest',STORE_KEY,byId.keys());
const questSteps=q=>q.tasks.split('|').map(s=>s.trim()).filter(Boolean);
const stepIds=quests.flatMap(q=>questSteps(q).map((_,i)=>`${q.id}:${i}`));
const {done:stepDone,toggle:toggleStepProgress}=PBZProgress.createStore('qstep',null,stepIds);
const collectiblesByQuest=new Map();
for(const c of COLLECTIBLES){
 if(!collectiblesByQuest.has(c.questId))collectiblesByQuest.set(c.questId,[]);
 collectiblesByQuest.get(c.questId).push(c);
}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const textWidth=(s,fs)=>[...s].reduce((w,ch)=>w+(/[\x00-\x7f·]/.test(ch)?fs*.56:fs),0);
const model={kind:'主线',picked:null,open:false,edge:-1,pin:0,region:0,scope:0,spot:null,hideDone:false},cam={cx:500,cy:310,k:1},size={w:0,h:0};
const LEGEND_KEY='pbz-legend-collapsed-v1';
let legendCollapsed=(()=>{try{return localStorage.getItem(LEGEND_KEY)==='1'}catch{return false}})();
let collectLegendExpanded=false;
const compactCollectLegend=()=>small()&&Boolean(activeCollectQuest()&&model.spot)&&size.h<=600;
const isLegendCollapsed=()=>compactCollectLegend()?!collectLegendExpanded:small()&&thread?!thread.legendExpanded:legendCollapsed;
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
// 标牌、地形和连线共用排版坐标。手势更新投影，不改排版位置。
const sx=x=>(x-layoutCam.cx)*layoutCam.k+size.w/2,sy=y=>(y-layoutCam.cy)*layoutCam.k+size.h/2;
const small=()=>size.w<=650,isModal=()=>size.w>650&&size.w<1024;
const FULL_BOUNDS=[-8,-28,1008,668],REGION_BOX=[-132,-126,132,126];
function safe(){return {l:small()?12:30,r:size.w-(small()?12:30),t:small()?62:82,b:size.h-(small()?62:56)}}
function fitScale(bounds,box=safe()){const [l,t,r,d]=bounds;return Math.min((box.r-box.l)/Math.max(1,r-l),(box.b-box.t)/Math.max(1,d-t))}
const minZoom=()=>Math.min(fitScale(FULL_BOUNDS)/1.2,thread?.fitMinimum??Infinity),maxZoom=()=>Math.max(minZoom(),fitScale(REGION_BOX));
function fit(bounds,limit=Infinity,b=safe()){cancelMotion();const [l,t,r,d]=bounds;cam.k=clamp(fitScale(bounds,b),minZoom(),Math.min(limit,maxZoom()));cam.cx=(r+l)/2-(b.r+b.l-size.w)/2/cam.k;cam.cy=(t+d)/2-(b.t+b.b-size.h)/2/cam.k;layoutCam={...cam};applyCamera();if(fingers.size)start()}
function fitRegion(r,panel){const [x,y]=sheet[r];fit([x+REGION_BOX[0],y+REGION_BOX[1],x+REGION_BOX[2],y+REGION_BOX[3]],maxZoom(),modeBox(panel))}
function home(){autoScoped=false;model.scope=0;model.region=0;clear(({panel})=>fit(FULL_BOUNDS,maxZoom(),modeBox(panel)))}
function seekRegion(r,auto=false){autoScoped=auto;model.scope=r;model.region=r;if(!baseVisible().length)model.kind='全部';clear(({panel})=>fitRegion(r,panel))}
const scene=$('scene'),ink=$('ink'), reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const CAMERA_RESPONSE_MS=55, INPUT_IDLE_MS=100;
let layoutCam={...cam}, target=null, frame=0, idle=0, lastFrame=0, inputQuiet=true, lastInkScale=NaN, autoScoped=false;
function sceneMatrix(){
 const f=cam.k/layoutCam.k;
 return {f,x:size.w/2*(1-f)+(layoutCam.cx-cam.cx)*cam.k,y:size.h/2*(1-f)+(layoutCam.cy-cam.cy)*cam.k};
}
let inkAnchors=[],inkPaths=[],areaTabs=[];
function readInkAnchors(root){
 return [...root.querySelectorAll('[data-ax]')].map(el=>({el,x:+el.dataset.ax,y:+el.dataset.ay}));
}
function cacheInk(){
 inkAnchors=readInkAnchors(ink);
 inkPaths=[...ink.querySelectorAll('[data-map-scale]')];
 areaTabs=[...$('areas').children].map(el=>{
  const {x,y,width,height}=el.querySelector('rect').attributes;
  const {ax,ay}=el.querySelector('[data-ax]').dataset;
  return {el,x:+x.value,y:+y.value,w:+width.value,h:+height.value,ax:+ax,ay:+ay};
 });
 lastInkScale=NaN;
}
function refreshRegionTabs({x,y,f}){
 // 根据已排好的标签位置判断可见性，避免读取屏幕尺寸触发重新布局。
 for(const a of areaTabs){
  const left=a.x+x+a.ax*(f-1),top=a.y+y+a.ay*(f-1);
  const tab=left+a.w>0&&left<size.w&&top+a.h>0&&top<size.h?0:-1;
  if(a.el.tabIndex!==tab)a.el.tabIndex=tab;
 }
}
function translateAnchors(anchors,f){
 for(const a of anchors)a.el.style.transform=f===1?'':`translate(${a.x*(f-1)}px,${a.y*(f-1)}px)`;
}
function applyCamera(matrix=sceneMatrix()){
 const {x,y,f}=matrix;
 scene.style.transform=(f===1&&x===0&&y===0)?'':`matrix(${f},0,0,${f},${x},${y})`;
 ink.style.transform=(x===0&&y===0)?'':`translate(${x}px,${y}px)`;
 if(f!==lastInkScale){
  lastInkScale=f;
  translateAnchors(inkAnchors,f);
  const scale=f===1?'':`scale(${f})`;
  for(const el of inkPaths)el.style.transform=scale;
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
 const matrix=sceneMatrix();
 applyCamera(matrix);
 if(!target&&inputQuiet&&!fingers.size){refreshRegionTabs(matrix);zoomButtons(cam.k)}
}
function formTerrain(){const roads=passages.map(([a,b])=>`<path class="passage-casing" d="M${sheet[a]}L${sheet[b]}"/><path class="passage" d="M${sheet[a]}L${sheet[b]}"/>`).join('');$('terrain').innerHTML=roads+Object.entries(sheet).map(([r,[x,y]])=>`<g class="terrain-region region-${r}" transform="translate(${x-.88*128} ${y-.88*128}) scale(.88)">${terrain[r].map((d,i)=>`<path class="contour-${i}" fill-rule="evenodd" d="${d}"/>`).join('')}</g>`).join('')}
const hit=(a,b)=>a.x<b.x+b.w+2&&a.x+a.w+2>b.x&&a.y<b.y+b.h+2&&a.y+a.h+2>b.y;
const GRID_CELL=64;
const gridKey=(gx,gy)=>(gy+32768)*65536+(gx+32768);
let gridQueryStamp=0;
function ensureGrid(taken){
 let g=taken._grid;
 if(!g){g={cells:new Map(),synced:0,stamps:[]};taken._grid=g}
 for(let i=g.synced;i<taken.length;i++){
  const b=taken[i];
  const x0=Math.floor((b.x-2)/GRID_CELL),x1=Math.floor((b.x+b.w+2)/GRID_CELL);
  const y0=Math.floor((b.y-2)/GRID_CELL),y1=Math.floor((b.y+b.h+2)/GRID_CELL);
  for(let gy=y0;gy<=y1;gy++){
   for(let gx=x0;gx<=x1;gx++){
    const k=gridKey(gx,gy);
    let bucket=g.cells.get(k);
    if(!bucket){bucket=[];g.cells.set(k,bucket)}
    bucket.push(i);
   }
  }
  g.stamps[i]=0;
 }
 g.synced=taken.length;
 return g;
}
function countGridHits(box,taken,g,limit,initial=0){
 let hits=initial;
 const stamp=++gridQueryStamp;
 const x0=Math.floor((box.x-2)/GRID_CELL),x1=Math.floor((box.x+box.w+2)/GRID_CELL);
 const y0=Math.floor((box.y-2)/GRID_CELL),y1=Math.floor((box.y+box.h+2)/GRID_CELL);
 for(let gy=y0;gy<=y1;gy++){
  for(let gx=x0;gx<=x1;gx++){
   const bucket=g.cells.get(gridKey(gx,gy));
   if(!bucket)continue;
   for(let j=0;j<bucket.length;j++){
    const idx=bucket[j];
    if(g.stamps[idx]===stamp)continue;
    g.stamps[idx]=stamp;
    if(hit(box,taken[idx])&&++hits>=limit)return hits;
   }
  }
 }
 return hits;
}
function firstGridBlockerRight(left,top,w,h,taken,g){
 const stamp=++gridQueryStamp;
 const x0=Math.floor((left-2)/GRID_CELL),x1=Math.floor((left+w+2)/GRID_CELL);
 const y0=Math.floor((top-2)/GRID_CELL),y1=Math.floor((top+h+2)/GRID_CELL);
 let maxRight=-Infinity;
 for(let gy=y0;gy<=y1;gy++){
  for(let gx=x0;gx<=x1;gx++){
   const bucket=g.cells.get(gridKey(gx,gy));
   if(!bucket)continue;
   for(let j=0;j<bucket.length;j++){
    const idx=bucket[j];
    if(g.stamps[idx]===stamp)continue;
    g.stamps[idx]=stamp;
    const b=taken[idx];
    if(left<b.x+b.w+2&&left+w+2>b.x&&top<b.y+b.h+2&&top+h+2>b.y){
     const right=b.x+b.w+2;
     if(right>maxRight)maxRight=right;
    }
   }
  }
 }
 return maxRight;
}
// 保留原来的 8 像素网格和并列时的选择顺序。用空间网格加速查询，遇到障碍整段跳过。
function nearestFreeBox(x,y,w,h,taken,best){
 const g=ensureGrid(taken);
 let distance=Infinity;
 for(let top=2;top+h<=size.h-2;top+=h+3){
  const dy2=(top+h/2-y)**2;
  if(dy2>=distance)continue;
  for(let left=3;left+w<=size.w-3;left+=8){
   const d=(left+w/2-x)**2+dy2;
   if(d>=distance)continue;
   const blockRight=firstGridBlockerRight(left,top,w,h,taken,g);
   if(blockRight>-Infinity){left+=8*(Math.ceil((blockRight-left)/8)-1);continue}
   distance=d;best={x:left,y:top,w,h};
  }
 }
 return best;
}
function place(x,y,w,h,taken,center=false,avoid=null){ const bounded=x>=0&&x<=size.w&&y>=0&&y<=size.h;
 const g=ensureGrid(taken);
 let best,score=Infinity;
 const evaluate=(left,top)=>{
  const box={x:bounded?clamp(left,3,Math.max(3,size.w-w-3)):left,y:bounded?clamp(top,2,size.h-h-2):top,w,h};
  // 密集区域可接受普通标牌重叠，优先让正在定位的标牌露出。
  const base=avoid&&hit(box,avoid)?taken.length+1:0;
  if(base>=score)return false;
  const collisions=countGridHits(box,taken,g,score,base);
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
  best=nearestFreeBox(x,y,w,h,taken,best);
 }
 taken.push(best);ensureGrid(taken);return best;
}
function legendBottom(){
 const lg=$('legend');
 if(lg.hidden)return $('modes').offsetTop+$('modes').offsetHeight;
 if(isLegendCollapsed()){
  const head=lg.querySelector('.lg-head'),cs=getComputedStyle(lg);
  return Math.ceil(lg.offsetTop+head.offsetHeight+parseFloat(cs.paddingTop)+parseFloat(cs.paddingBottom)+parseFloat(cs.borderTopWidth)+parseFloat(cs.borderBottomWidth));
 }
 return lg.offsetTop+lg.offsetHeight;
}
function controlRect(el){
 if(!el||el.hidden)return null;
 const {x,y,width:w,height:h}=el.getBoundingClientRect();
 if(!w||!h)return null;
 return {x:x-mapOrigin.x,y:y-mapOrigin.y,w,h};
}
function syncLegendBottom(legend=controlRect($('legend'))){
 if(!legend?.h)return;
 const atlas=$('atlas'),bottom=Math.ceil(legend.y+legend.h+12)+'px';
 if(atlas.style.getPropertyValue('--legend-bottom')!==bottom)atlas.style.setProperty('--legend-bottom',bottom);
}
function measureControls(){
 const legend=controlRect($('legend')),panel=controlRect($('mode-panel'));
 const boxes=[$('tools'),$('modes'),$('search-btn'),$('overview-btn'),$('region-bar'),document.querySelector('.site-brand')].map(controlRect).filter(Boolean);
 if(legend)boxes.push(isLegendCollapsed()?{...legend,h:legendBottom()-legend.y}:legend);
 if(panel)boxes.push(panel);
 return {legend,panel,boxes};
}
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
 return `<div class="p-sec"><h3>关键道具与线索</h3><div class="p-cards">${items.map(([type,name,desc,pid])=>{
  const meta=LINK_META[type]||LINK_META.clue,active=model.spot&&model.spot.id===pid&&model.spot.label===name;
  const loc=pid?`<button class="p-loc-btn ${active?'active':''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>`:'';
  return `<div class="p-card"><div class="p-card-top"><span class="p-card-name"><span class="f-kind t-${type}">${meta.ico?ico(meta.ico):''}${meta.name}</span>${esc(name)}</span>${loc}</div><span class="p-card-desc">${esc(desc)}</span></div>`;
 }).join('')}</div></div>`;
}
function renderNpcs(q){
 const npcs=QUEST_DETAILS[q.id]?.npcs||[];
 if(!npcs.length)return '';
 return `<div class="p-sec"><h3>相关人物</h3><div class="p-cards">${npcs.map(([name,role,pid])=>{
  const active=model.spot&&model.spot.id===pid&&model.spot.label===name;
  const loc=pid?`<button class="p-loc-btn ${active?'active':''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>`:'';
  return `<div class="p-card"><div class="p-card-top"><span class="p-card-name">${ico('npc')}${esc(name)}</span>${loc}</div><span class="p-card-desc">${esc(role)}</span></div>`;
 }).join('')}</div></div>`;
}
function renderCastNote(q,hasNpcs){
 const notes=(q.cast||'').split('|').map(s=>s.trim()).filter(Boolean);
 if(!notes.length)return '';
 return `<div class="p-sec"><h3>${hasNpcs?'要点补充':'相关线索'}</h3><ul class="p-notes">${notes.map(t=>`<li>${esc(t)}</li>`).join('')}</ul></div>`;
}
function renderSteps(q){
 const steps=questSteps(q);
 const got=steps.filter((_,i)=>stepDone.has(`${q.id}:${i}`)).length;
 const allDone=steps.length>0&&got===steps.length;
 const rows=steps.map((text,i)=>{
  const sid=`${q.id}:${i}`,checked=stepDone.has(sid);
  return `<li class="p-step-item ${checked?'done':''}"><button type="button" class="p-step-btn" data-step-toggle="${sid}" aria-pressed="${checked}"><span class="p-step-box ${checked?'on':''}" aria-hidden="true">${checked?'✓':String(i+1).padStart(2,'0')}</span><span class="p-step-text">${esc(text)}</span></button></li>`;
 }).join('');
 const prompt=steps.length>1&&allDone&&!done.has(q.id)?`<div class="p-step-done-tip"><span>全部流程步骤已勾选</span><button type="button" class="p-suggest-btn" data-done="${q.id}">标为已完成</button></div>`:'';
 return `<div class="p-sec" data-steps-sec><h3>任务流程<span class="p-sec-count ${allDone?'ok':''}">${got}/${steps.length}</span></h3><ol class="p-steps p-steps-check">${rows}</ol>${prompt}</div>`;
}
function renderQuestCollectibles(q){
 const items=collectiblesByQuest.get(q.id)||[];
 if(!items.length)return '';
 const got=items.filter(c=>PBZModes.clDone.has(c.id)).length;
 const allDone=got===items.length;
 const rows=items.map(c=>{
  const checked=PBZModes.clDone.has(c.id);
  const active=model.spot&&model.spot.id===c.pinId&&model.spot.label===c.name;
  const rName=regions[c.region]||'';
  return `<div class="p-cl-row ${checked?'done':''}"><button type="button" class="p-cl-chk ${checked?'on':''}" data-quest-collect="${esc(c.id)}" aria-pressed="${checked}" aria-label="${checked?'取消已收集':'标为已收集'} ${esc(c.name)}">${checked?'✓':''}</button><div class="p-cl-main"><div class="p-cl-top"><span class="p-cl-name">${esc(c.name)}</span><span class="p-cl-tag">${esc(rName)}</span></div><span class="p-cl-hint">${esc(c.hint)}</span></div><button type="button" class="p-loc-btn ${active?'active':''}" data-spot="${c.pinId}" data-slabel="${esc(c.name)}" data-owner="${q.id}" title="地图定位">${ico('pin')}定位</button></div>`;
 }).join('');
 return `<div class="p-sec"><h3>关联收集清单<span class="p-sec-count ${allDone?'ok':''}">${got}/${items.length}</span></h3><div class="p-cl-list">${rows}</div></div>`;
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
let thread=null;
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
 if(PBZModes.state.mode!=='quest'||!model.picked)return;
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
// 平板任务卡使用遮罩；桌面侧栏和手机抽屉仍允许操作地图。
let modalOwner=null,searchModalOpen=false,overviewModalOpen=false;
function applyInert(){
 const topModal=searchModalOpen||overviewModalOpen;
 const bgInert=Boolean(modalOwner)||topModal;
 for(const id of ['map','modes','search-btn','overview-btn','legend','pinbar','mode-panel','region-bar','tools'])$(id).inert=bgInert;
 $('popup').inert=topModal;
 $('search-modal').inert=overviewModalOpen;
 $('overview-modal').inert=searchModalOpen;
}
function syncPopupModal(modal,pop){
 if(modal===Boolean(modalOwner))return;
 const owner=modalOwner;
 modalOwner=modal?model.picked:null;
 applyInert();
 if(owner&&!modal&&pop.hidden){
  // 地图标牌稍后会重绘，恢复焦点时按任务编号重新查找。
  queueMicrotask(()=>{
   if(!pop.hidden||document.activeElement!==document.body&&!pop.contains(document.activeElement))return;
   const back=!$('pinbar').hidden&&$('reopen');
   (back||$('labels').querySelector(`[data-pick="${CSS.escape(owner)}"]`)||$('map')).focus({preventScroll:true});
  });
 }
}
$('popup').addEventListener('keydown',e=>{
 if(!modalOwner||e.key!=='Tab')return;
 const buttons=[...$('popup').querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length);
 const first=buttons[0],last=buttons.at(-1);
 if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
});
const doneCaption=checked=>checked?ico('check')+' 已完成':'标为完成';
function renderPopup(){
 const q=byId.get(model.picked),pop=$('popup'),show=Boolean(q&&model.open);
 pop.hidden=!show;
 const modal=show&&isModal()&&!thread;
 $('scrim').hidden=!modal;
 pop.setAttribute('aria-modal',String(modal));
 const focused=modal&&pop.contains(document.activeElement)?document.activeElement:null;
 const control=focused&&[...focused.attributes].find(a=>a.name==='id'||a.name.startsWith('data-'));
 syncPopupModal(modal,pop);
 renderPinbar();
 if(!show)return;
 const rels={prereqs:[],unlocks:[],material:[],optional:[],ending:[],story:[]};
 for(const {i,id} of neighbors(q.id)){
  const [from,,type,,,role]=LINKS[i];
  if(type==='main')continue;
  const incoming=from!==q.id,group=role==='prereq'?(incoming?'prereqs':'unlocks'):role;
  const dir=role==='optional'||role==='story'?'·':incoming?'←':'→';
  rels[group].push({i,oid:id,dir});
 }
 const qAnchor=thread?threadAnchor(q):anchor(q),activePin=qAnchor[0],isDone=done.has(q.id);
 const pins=q.pins.map(([id,l])=>`<button class="chip ${(model.spot?model.spot.id===id:id===activePin)?'active':''}" data-locate="${id}" data-slabel="${esc(l)}" data-owner="${q.id}">${ico('pin')}${esc(l)}</button>`).join('');
 pop.innerHTML=`<button class="p-grab" id="grab" aria-label="展开或收起抽屉"></button><div class="p-head"><div class="p-head-info"><div class="p-title-row"><span class="f-kind k-${q.kind}">${ico(KIND_ICO[q.kind])}${q.kind}${q.kind==='主线'?' '+q.num:''}</span><h2 id="poptitle">${esc(q.name)}</h2></div><span class="p-loc">${esc(regions[marks[activePin][0]])} · ${esc(qAnchor[1])}</span></div><div class="p-head-acts"><button class="p-done ${isDone?'on':''}" data-done="${q.id}" aria-pressed="${isDone}">${doneCaption(isDone)}</button><button class="p-thread" data-thread-toggle aria-pressed="${Boolean(thread)}">脉络</button><button type="button" class="p-icon-btn" data-copy-link aria-label="复制直达链接" title="复制直达链接">${ico('link')}</button><button class="p-close" id="clear" aria-label="收起">×</button></div></div>`
 + (isCollectQuest(q)&&!thread?'<div class="p-site-status" hidden><span role="status"></span><button type="button" data-clear-collect-site>清除定位</button></div>':'')
 +`<div class="p-body">`
 +(thread?renderThreads(threadView()):`<p class="p-intro">${esc(q.intro)}</p>`
 +(q.warning?`<p class="warning">注意：${esc(q.warning)}</p>`:'')
 +renderSteps(q)
 +renderQuestCollectibles(q)
 +`<div class="p-sec"><h3>相关地点</h3><div class="p-pins">${pins}</div></div>`
 +renderRelGroup('前置条件',rels.prereqs)
 +renderLoot(q)
 +renderRelGroup('道具与材料流转',rels.material)
 +renderNpcs(q)
 +renderCastNote(q,Boolean(QUEST_DETAILS[q.id]?.npcs?.length))
 +(q.id==='m9'?`<div class="p-sec"><h3>结局条件</h3><div class="p-cards"><div class="p-card"><span class="p-card-desc">结局分支在与冷荼开战前锁定：未完成《湖心秘密》→「湮灭」；完成《湖心秘密》但五龙柱不足五胜→「龙吟」；《湖心秘密》完成且龙柱五胜→「决战」（迎战左殇：真龙之躯）。六十六天模式耗尽天数为「饮恨」。</span></div></div></div>`:'')
 +renderRelGroup('结局分支关联',rels.ending)
 +renderRelGroup('后续影响',rels.unlocks)
 +renderRelGroup('可选内容',rels.optional)
 +renderRelGroup('相关剧情',rels.story))
 +`</div>`;
 if(modal){
  const next=control&&pop.querySelector(`[${control.name}="${CSS.escape(control.value)}"]`);
  (next||$('clear')).focus({preventScroll:true});
 }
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
 return `<g class="area-label${skin}${active?' area-current':''}" role="button" tabindex="0" data-r="${r}" aria-label="放大${n}" aria-pressed="${active}"><title>查看${n}的任务</title><g data-ax="${ox}" data-ay="${oy}"><rect x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="${overview?5:4}"/><text x="${b.x+6}" y="${b.y+18}" style="font-size:${fs}px">${label}</text></g></g>`;
}
function draw(view=modeView(),controls=measureControls()){
 const active=document.activeElement,restore=active?.closest?.('#map [data-pick],#map [data-edge],#map [data-r],#map [data-sr-step],#map [data-cl-focus],#map [data-collect-site]');const restoreAttr=restore&&[...restore.attributes].find(a=>['data-pick','data-edge','data-r','data-sr-step','data-cl-focus','data-collect-site'].includes(a.name));
 $('terrain').setAttribute('transform',`translate(${sx(0)} ${sy(0)}) scale(${layoutCam.k})`);
 const taken=controls.boxes,mode=PBZModes.state.mode,summarize=mode==='collect'&&small()&&!model.scope;
 const flow=mode==='quest'?threadView():null;
 const overview=!flow&&mode==='quest'&&regionalOverview(),counts=summarize?new Map():null;
 if(counts)for(const c of view.items)counts.set(c.region,(counts.get(c.region)||0)+1);
 const baseQs=flow?quests.filter(q=>flow.nodes.has(q.id)):overview||mode!=='quest'?[]:baseVisible(),baseSet=new Set(baseQs.map(q=>q.id));
 const selected=model.picked,near=neighbors(selected),nearIds=new Set(near.map(e=>e.id));
 const guestQs=!flow&&selected?quests.filter(q=>!baseSet.has(q.id)&&hasRegion(q,model.scope)&&(!overview&&(q.id===selected||nearIds.has(q.id))||q.id===selected&&isCollectQuest(q))):[];
 const pts=new Map();
 const popBox=flow&&!isModal()&&!$('popup').hidden?controlRect($('popup')):null;
 if(popBox)taken.push(popBox);
 for(const q of baseQs){const [x,y]=mapPoint((flow?threadAnchor(q):regionalEntry(q)||baseAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);taken.push({x:sx(x)-4,y:sy(y)-4,w:8,h:8})}
 $('areas').innerHTML=Object.entries(sheet).map(([r,[x,y]])=>regionLabel(+r,x,y,taken,overview||summarize,counts)).join('');
 if(mode!=='quest')PBZModes.drawOverlay(view,{mapPoint,sx,sy,place,taken,textWidth,summarize});
 else drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow});
 const hasCollectLabel=mode==='collect'&&!summarize&&view.locatedCollect;
 if(flow)$('spot').replaceChildren();else renderSpot(!hasCollectLabel);
 drawCollectSites();
 cacheInk();
 const matrix=sceneMatrix();
 applyCamera(matrix);
 refreshRegionTabs(matrix);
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
 return `<g data-ax="${mx}" data-ay="${my}"><path class="${className}" d="M-3 -3L1 0L-3 3" transform="translate(${mx} ${my}) rotate(${angle})"/></g>`;
}
function drawThreadWire(i,points,groups){
 const [a,b,type,badge,why]=LINKS[i],curve=questCurve(points.get(a),points.get(b),i),{path}=curve;
 const label=esc(`${byId.get(a).name} → ${byId.get(b).name}：${badge||LINK_META[type].name}。${why}`);
 const paint=groups.length===1?threadStyle(groups[0]):'--thread-color:#e9e0cc;--thread-dash:3 3';
 return `<g class="wire thread-wire${model.edge===i?' active':''}" tabindex="0" role="button" data-edge="${i}" style="${paint}" aria-label="${label}"><title>${groups.map(g=>esc(g.title)).join('、')} · ${label}</title><path data-map-scale class="thread-hit" d="${path}"/><path data-map-scale class="thread-casing" d="${path}"/><path data-map-scale class="visible" d="${path}"/>${wireArrow(curve,'thread-arrow')}</g>`;
}
function drawWireEntry(i,points,taken,lines){
 const [a,b,type,badge,why]=LINKS[i],start=points.get(a),end=points.get(b);if(!start||!end)return;
 const curve=questCurve(start,end,i),{path,mx,my}=curve;
 const meta=LINK_META[type],activeCls=model.edge===i?'active':'';
 const visible=`<path data-map-scale class="visible" d="${path}"/>${meta.directed?wireArrow(curve,'wire-arrow'):''}`;
 if(type==='main'){
  lines.push(`<g class="wire wire-main" data-main="${i}">${visible}</g>`);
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
 lines.push(`<g tabindex="0" role="button" class="wire wire-${type} ${activeCls}" data-edge="${i}" aria-label="${label}"><title>${label}</title><path data-map-scale class="line-hit" d="${path} ${lead}"/>${visible}<path data-map-scale class="wire-lead" d="${lead}"/><g class="wire-label" data-ax="${tx}" data-ay="${ty}">${badgeEl}</g></g>`);
}
function questNodeLabel(q,entry,checked,guest,junction){
 return `${q.kind}：${q.name}${entry?'（本区地点）':''}${checked?'（已完成）':''}${guest?'，跨类关联':''}${junction?'，脉络交汇':''}`;
}
function drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow}){
 const ns=[];
 const renderNode=(q,guest)=>{const [x,y]=pts.get(q.id),c=colors[q.kind],isDone=done.has(q.id),entry=!flow&&regionalEntry(q),hasWarn=!flow&&Boolean(q.warning);const name=(q.kind==='主线'?q.num+' ':'')+q.name+(entry?' · 本区地点':''),w=Math.ceil(textWidth(name,12.5))+28+(hasWarn?7:0);const b=place(x,y,w,24,taken);const tx=clamp(x,b.x,b.x+w),ty=clamp(y,b.y,b.y+24);
  const mark=q.kind==='主线'?`<circle cx="${x}" cy="${y}" r="5.6"/><circle cx="${x}" cy="${y}" r="2.1" fill="#14181b" stroke="none"/>`:q.kind==='迷局'?`<path d="M${x} ${y-5.8}l5.8 5.8-5.8 5.8-5.8-5.8Z"/>`:q.kind==='收集'?`<path d="M${x} ${y-5.5}l5.2 9h-10.4Z"/>`:`<rect x="${x-4.5}" y="${y-4.5}" width="9" height="9" rx="1.5"/>`;
  const halo=selected===q.id?`<circle class="halo" cx="${x}" cy="${y}" r="11"/>`:'';
  const plate=q.kind==='主线'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="4"/><rect class="plate-accent" x="${b.x}" y="${b.y}" width="3.5" height="24" rx="1.5"/>`
   :q.kind==='迷局'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24"/><polygon class="plate-shape" points="${b.x+5},${b.y} ${b.x+w-5},${b.y} ${b.x+w},${b.y+5} ${b.x+w},${b.y+19} ${b.x+w-5},${b.y+24} ${b.x+5},${b.y+24} ${b.x},${b.y+19} ${b.x},${b.y+5}"/>`
   :q.kind==='收集'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="5"/><rect class="plate-accent" x="${b.x}" y="${b.y+4}" width="2.5" height="16" rx="1.2"/>`
   :`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="2"/><line class="scroll-rod" x1="${b.x+1}" y1="${b.y-1.5}" x2="${b.x+1}" y2="${b.y+25.5}"/><line class="scroll-rod" x1="${b.x+w-1}" y1="${b.y-1.5}" x2="${b.x+w-1}" y2="${b.y+25.5}"/>`;
  const nodeIco=`<use class="node-ico" href="#ico-${isDone?'check':KIND_ICO[q.kind]}" x="${b.x+7}" y="${b.y+5.5}" width="13" height="13"/>`;
  const warnPip=hasWarn?`<circle class="warn-pip" cx="${b.x+w-6.5}" cy="${b.y+12}" r="2.6"/>`:'';
  const dimmed=!flow&&selected&&q.id!==selected&&!nearIds.has(q.id);
  const joined=flow?.nodes.get(q.id),junction=joined?.size>1;
  const ring=junction?`<circle class="thread-junction" cx="${x}" cy="${y}" r="7"/>`:'';
  const point=flow?`${ring}<circle class="thread-point" cx="${x}" cy="${y}" r="4"/>`:`${halo}<g fill="${c}" stroke="#121619" stroke-width="1.6">${mark}</g>`;
  const nameplate=flow?`<rect class="nameplate thread-plate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="5"/>`:plate;
  const location=esc((flow?threadAnchor(q):entry||anchor(q))[1]);
  ns.push(`<g role="button" tabindex="0" data-pick="${q.id}" class="qnode k-${q.kind} ${selected===q.id?'picked':''} ${guest?'guest':''} ${isDone?'done':''} ${dimmed?'unrelated':''}${entry?' regional-entry':''}${hasWarn?' has-warn':''}" data-anchor-pin="${(flow?threadAnchor(q):entry||anchor(q))[0]}" aria-label="${esc(questNodeLabel(q,entry,isDone,guest,junction))}"><title>${q.kind} · ${q.name} · ${location}${hasWarn?' · 含易错过提醒':''}${junction?' · 交汇：'+[...joined].map(esc).join('、'):''}</title><path data-map-scale class="lead" d="M${x} ${y}L${tx} ${ty}"/><g class="node-mark" data-ax="${x}" data-ay="${y}">${point}</g><g class="plate" data-ax="${tx}" data-ay="${ty}">${nameplate}${nodeIco}<text x="${b.x+23}" y="${b.y+16}">${name}</text>${warnPip}</g></g>`);
 };
 for(const q of baseQs)renderNode(q,false);
 for(const q of guestQs){const [x,y]=mapPoint((regionalEntry(q)||guestAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);renderNode(q,true)}
 $('labels').innerHTML=ns.join('');
 const lines=[];
 if(flow){
  for(const [i,groups] of flow.edges)lines.push(drawThreadWire(i,pts,groups));
 }else if(selected){
  for(const {i} of near)drawWireEntry(i,pts,taken,lines);
 }else if(model.kind==='主线'){
  for(let i=1;i<9;i++){const A=pts.get('m'+i),B=pts.get('m'+(i+1));if(A&&B)lines.push(`<path data-map-scale d="M${A}L${B}" stroke="rgba(207,169,104,.38)" stroke-width="1.2" vector-effect="non-scaling-stroke" fill="none"/>`)}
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
  lines.push(`<path data-map-scale class="collect-site-line" data-site-edge="${id}" d="M${start}L${x} ${y}"/>`);
  nodes.push(`<g class="collect-site${item?' is-item':''}" data-collect-site="${id}" data-owner="${quest.id}" data-slabel="${esc(label)}" role="button" tabindex="0" aria-label="${esc(label)}"><title>${esc(label)}</title><g data-ax="${x}" data-ay="${y}"><circle class="site-hit" cx="${x}" cy="${y}" r="9"/><circle class="site-dot" cx="${x}" cy="${y}" r="4"/></g></g>`);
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
function renderSpot(showLabel=true){
 const spot=model.spot,layer=$('spot');
 if(!spot||!marks[spot.id]){layer.replaceChildren();return}
 const [wx,wy]=mapPoint(spot.id),x=sx(wx),y=sy(wy);
 let label='';
 if(showLabel){
  const tw=Math.ceil(textWidth(spot.label,11.5))+28,collect=activeCollectQuest();
  const tx=collect?x-tw/2:clamp(x-tw/2,6,Math.max(6,size.w-tw-6)),ty=collect?y-36:Math.max(6,y-36);
  label=`<rect class="spot-tag" x="${tx}" y="${ty}" width="${tw}" height="22" rx="11"/><use class="spot-ico" href="#ico-pin" x="${tx+7}" y="${ty+4.5}" width="13" height="13"/><text class="spot-text" x="${tx+23}" y="${ty+15}">${esc(spot.label)}</text>`;
 }
 layer.innerHTML=`<g data-ax="${x}" data-ay="${y}"><circle class="spot-ring" cx="${x}" cy="${y}" r="8"/><circle class="spot-dot" cx="${x}" cy="${y}" r="5.5"/>${label}</g>`;
}
function drawSpot(){
 const spot=$('spot');
 inkAnchors=inkAnchors.filter(({el})=>!spot.contains(el));
 renderSpot();
 const anchors=readInkAnchors(spot);
 translateAnchors(anchors,sceneMatrix().f);
 inkAnchors.push(...anchors);
}
function syncLegend(measure=true){
 const lg=$('legend'),body=$('lg-body'),toggle=lg.querySelector('[data-lg-toggle]'),badge=$('lg-badge'),status=$('lg-status');
 lg.hidden=PBZModes.state.mode!=='quest';
 if(lg.hidden)return;
 const collapsed=isLegendCollapsed();
 lg.classList.toggle('collapsed',collapsed);
 body.inert=collapsed;
 toggle.setAttribute('aria-expanded',String(!collapsed));
 toggle.setAttribute('aria-label',collapsed?'展开图例':'收起图例');
 toggle.textContent=collapsed?'展开':'收起';
 lg.querySelectorAll('[data-lg-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lgKind===model.kind)));
 const doneBtn=lg.querySelector('[data-lg-done]');
 doneBtn.setAttribute('aria-pressed',String(model.hideDone));
 const spotBtn=lg.querySelector('[data-lg-spot]'),hasSpot=Boolean(model.spot&&marks[model.spot.id]);
 spotBtn.setAttribute('aria-disabled',String(!hasSpot));
 spotBtn.classList.toggle('lg-ready',hasSpot);
 spotBtn.title=hasSpot?`点击回看定位：${model.spot.label}`:'有定位点时点击居中回看';

 const hiddenCount=model.hideDone?quests.filter(q=>inScope(q)&&done.has(q.id)).length:0;
 const label=`隐已完成(${hiddenCount})`;
 badge.hidden=!collapsed||!model.hideDone;
 badge.textContent=label;
 status.hidden=!model.hideDone;
 status.innerHTML=model.hideDone?`<span>${label}</span><span class="lg-status-acts"><button type="button" class="lg-clear" data-lg-clear>复位</button></span>`:'';
 if(measure)syncLegendBottom();
}
function syncRegionBar(){
 const cur=String(model.scope||0);
 document.querySelectorAll('#region-bar [data-region-jump]').forEach(b=>{
  const on=b.dataset.regionJump===cur;
  b.setAttribute('aria-pressed',String(on));
 });
}
function modeView(){return PBZModes.view(model.scope,regions,marks,model.spot?.collectId)}
function update(beforeDraw){
 const view=modeView();
 document.querySelectorAll('#modes [data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===PBZModes.state.mode)));
 syncRegionBar();
 $('atlas').dataset.mode=PBZModes.state.mode;
 $('atlas').classList.toggle('thread-open',Boolean(thread));
 PBZModes.renderModePanel(view);
 syncLegend(false);
 const controls=measureControls();
 syncLegendBottom(controls.legend);
 beforeDraw?.(controls);renderPopup();draw(view,controls);
 PBZOverview?.refresh();
}
function setMode(nextMode){
 const previousMode=PBZModes.state.mode;
 if(previousMode===nextMode)return;
 PBZModes.state.mode=nextMode;
 if(!model.scope&&nextMode!=='quest'){
  const view=modeView(),step=(previousMode==='speedrun'||nextMode==='speedrun')&&view.steps[view.index];
  const region=step?marks[step.pinId][0]:view.route?.region||view.all[0]?.region;
  if(step&&model.spot?.id===step.pinId){model.scope=model.region=region;autoScoped=true;clear();return}
  if(region){seekRegion(region,true);return}
 }
 if(nextMode==='quest'&&autoScoped){
  model.scope=0;model.region=0;autoScoped=false;
 }
 clear();
}
function modeBox(panel=controlRect($('mode-panel'))){
 const box=safe();
 if(!panel||PBZModes.state.mode==='quest')return box;
 if(small()){
  box.b=Math.min(box.b,panel.y-12);
  box.t=Math.min(box.b-24,Math.max(box.t,legendBottom()+12));
 }else box.l=Math.max(box.l,panel.x+panel.w+20);
 return box;
}
function focusModePin(spot){
 const region=marks[spot.id][0];
 if(model.scope)model.scope=region;
 model.region=region;model.spot=spot;
 update(({panel})=>{
  const [x,y]=mapPoint(spot.id),b=modeBox(panel);
  const k=clamp(Math.max(cam.k,fitScale([x-120,y-96,x+120,y+96],b)),minZoom(),maxZoom());
  const next={k,cx:x-(b.l+b.r-size.w)/2/k,cy:y-(b.t+b.b-size.h)/2/k};
  // 按定位后的视野排收集标牌，避免动画结束时它们挤到一起。
  if(spot.collectId)layoutCam={...next};
  setTarget(next);
 });
}
function focusSpeedrunStep(idx){
 const {route,steps}=modeView();
 if(!steps.length)return;
 const index=clamp(idx,0,steps.length-1),step=steps[index];
 PBZModes.state.routeId=route.id;PBZModes.state.stepId=step.id;
 focusModePin({id:step.pinId,label:`第${index+1}步 · ${step.short||step.title}`,quest:step.questId});
 $('mode-panel').querySelector('.sr-step.active')?.scrollIntoView({block:'nearest'});
}
function focusCollectItem(itemId){
 const item=modeView().items.find(c=>c.id===itemId);
 if(!item)return;
 if(!model.scope&&small())model.scope=item.region;
 focusModePin({id:item.pinId,label:item.name,quest:item.questId,collectId:item.id});
}
function pick(id){
 if(thread){
  if(model.picked===id)return;
  model.picked=id;model.pin=0;model.edge=-1;thread.group=null;update(fitThread);return;
 }
 if(model.picked===id&&model.open&&model.edge===-1){clear();return}
 const q=byId.get(id);
 if(model.scope&&!hasRegion(q,model.scope)){model.scope=marks[q.pins[0][0]][0];model.region=model.scope;fitRegion(model.scope)}
 const here=anchor(q)[0];model.picked=id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;$('popup').classList.remove('expanded');update();
}
function clear(beforeDraw){leaveThread();model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;$('popup').classList.remove('expanded');update(beforeDraw)}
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
 collectLegendExpanded=false;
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
function toggleDone(button){
 const id=button.dataset.done,q=byId.get(id);
 toggleQuestProgress(id);
 // 筛选会改变可见节点；脉络排版还依赖卡片大小。两者仍按完整视图更新。
 if(model.hideDone||thread||!q||model.picked!==id){update();return}
 const checked=done.has(id);
 const headBtn=$('popup').querySelector(`.p-done[data-done="${CSS.escape(id)}"]`);
 const fromSuggest=button.classList.contains('p-suggest-btn');
 if(headBtn){
  headBtn.classList.toggle('on',checked);
  headBtn.setAttribute('aria-pressed',String(checked));
  headBtn.innerHTML=doneCaption(checked);
 }
 const stepSec=$('popup').querySelector('[data-steps-sec]');
 if(stepSec)stepSec.outerHTML=renderSteps(q);
 if(fromSuggest&&headBtn)headBtn.focus({preventScroll:true});
 const node=$('labels').querySelector(`[data-pick="${CSS.escape(id)}"]`);
 if(node){
  node.classList.toggle('done',checked);
  node.setAttribute('aria-label',questNodeLabel(q,node.classList.contains('regional-entry'),checked,node.classList.contains('guest'),false));
  node.querySelector('.node-ico').setAttribute('href',`#ico-${checked?'check':KIND_ICO[q.kind]}`);
 }
 PBZOverview?.refresh();
}
function togglePopupPreservingScroll(fn,focusSelector){
 const body=$('popup').querySelector('.p-body');
 const scroll=body?body.scrollTop:0;
 fn();
 renderPopup();
 const nextBody=$('popup').querySelector('.p-body');
 if(nextBody)nextBody.scrollTop=scroll;
 if(focusSelector)$('popup').querySelector(focusSelector)?.focus({preventScroll:true});
 PBZOverview?.refresh();
}
function refreshProgress(event){
 if(event.type==='pageshow'&&!event.persisted)return;
 const changed=PBZProgress.sync(event.type==='storage'?event:null);
 if(!changed.length)return;
 if(changed.includes(PBZModes.state.mode)||changed.includes('collect')||changed.includes('qstep'))update();
 else PBZOverview?.refresh();
}
window.addEventListener('storage',refreshProgress);
window.addEventListener('pageshow',refreshProgress);
function changeFilter(k){leaveThread();if(k!==model.kind){layoutCam={...cam};applyCamera()}model.kind=k;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;update()}
$('mode-panel').addEventListener('change', e=>{
 if(!e.target.matches('[data-sr-route]'))return;
 const route=modeView().routes.find(r=>r.id===e.target.value);
 if(!route)return;
 PBZModes.state.routeId=route.id;PBZModes.state.stepId=null;
 focusSpeedrunStep(0);
});
let skipClick=false;
document.addEventListener('click',e=>{if(e.target===$('scrim')){clear();return}if(e.target.closest('#search-modal,#overview-modal'))return;const b=e.target.closest('[data-pick],[data-edge],[data-r],[data-region-jump],[data-copy-link],[data-locate],[data-spot],[data-done],[data-mode],[data-sr-step],[data-sr-done],[data-sr-nav],[data-sr-opt],[data-sr-quest],[data-cl-cat],[data-cl-missing],[data-cl-toggle],[data-cl-focus],[data-collect-site],[data-lg-toggle],[data-lg-kind],[data-lg-done],[data-lg-spot],[data-lg-clear],button');if(skipClick)return;if(!b){if(e.target.closest('#map'))clear();return}const d=b.dataset;
 if(d.copyLink!==undefined){copyCurrentLink();return}
 if(d.threadToggle!==undefined){toggleThread(b);return}
 if(d.threadGroup!==undefined&&thread){const group=d.threadGroup;thread.group=group||null;model.edge=-1;update(fitThread);$('popup').querySelector(`[data-thread-group="${CSS.escape(group)}"]`)?.focus({preventScroll:true});return}
 if(d.threadNode&&thread){pick(d.threadNode);$('popup').querySelector('[data-thread-toggle]')?.focus({preventScroll:true});return}
 if(d.lgToggle!==undefined){
  if(compactCollectLegend()){
   collectLegendExpanded=!collectLegendExpanded;syncLegend();
   return;
  }
  if(small()&&thread){thread.legendExpanded=!thread.legendExpanded;syncLegend();fitThread()}
  else{legendCollapsed=!legendCollapsed;try{localStorage.setItem(LEGEND_KEY,legendCollapsed?'1':'0')}catch{}}
  syncLegend();draw();return;
 }
 if(d.lgKind){changeFilter(model.kind===d.lgKind?'全部':d.lgKind);return}
 if(d.lgDone!==undefined){leaveThread();model.hideDone=!model.hideDone;update();return}
 if(d.clearCollectSite!==undefined){clearCollectSpot();return}
 if(d.lgSpot!==undefined){if(activeCollectQuest()&&model.spot){panToCollectSpot();return}if(model.spot&&marks[model.spot.id]){const [x,y]=mapPoint(model.spot.id),box=PBZModes.state.mode==='quest'?visibleSpotBox():modeBox();const k=clamp(Math.max(cam.k,fitScale([x-115,y-92,x+115,y+92],box)),minZoom(),maxZoom());setTarget({k,cx:x-(box.l+box.r-size.w)/2/k,cy:y-(box.t+box.b-size.h)/2/k})}return}
 if(d.lgClear!==undefined){model.hideDone=false;update();return}
 if(d.mode){setMode(d.mode);return}
 if(d.srStep!==undefined){focusSpeedrunStep(+d.srStep);return}
 if(d.srNav!==undefined){focusSpeedrunStep(modeView().index+Number(d.srNav));return}
 if(d.srDone){PBZModes.toggleSpeedrunStep(d.srDone);update();return}
 if(d.srOpt!==undefined){
  PBZModes.state.showOptional=!PBZModes.state.showOptional;
  const view=modeView(),stepId=view.steps[view.index]?.id??null;
  if(stepId!==PBZModes.state.stepId)model.spot=null;
  PBZModes.state.stepId=stepId;update();return;
 }
 if(d.srQuest){setMode('quest');pick(d.srQuest);return}
 if(d.clCat){PBZModes.state.collectCat=d.clCat;update();return}
 if(d.clMissing!==undefined){PBZModes.state.onlyMissing=!PBZModes.state.onlyMissing;update();return}
 if(d.clToggle){PBZModes.toggleCollectible(d.clToggle);update();return}
 if(d.clFocus){focusCollectItem(d.clFocus);return}
 if(d.pick){pick(d.pick);return}
 if(d.edge!==undefined){const idx=+d.edge;if(thread){model.edge=idx;renderPopup();draw();return}if(!model.picked){const qid=LINKS[idx]?.[0];if(qid)pick(qid)}model.edge=idx;update();return}
 if(d.r){seekRegion(+d.r);return}
 if(d.regionJump!==undefined){const r=+d.regionJump;if(r===0)home();else seekRegion(r);return}
 if(d.done){toggleDone(b);return}
 if(d.stepToggle){const sid=d.stepToggle;togglePopupPreservingScroll(()=>toggleStepProgress(sid),`[data-step-toggle="${CSS.escape(sid)}"]`);return}
 if(d.questCollect){const cid=d.questCollect;togglePopupPreservingScroll(()=>PBZModes.toggleCollectible(cid),`[data-quest-collect="${CSS.escape(cid)}"]`);return}
 if(d.spot){focusSpot(+d.spot,d.slabel,d.owner,false);return}
 if(d.collectSite){focusSpot(+d.collectSite,d.slabel,d.owner,true);return}
 if(d.locate){focusSpot(+d.locate,d.slabel||pinNames.get(+d.locate)||'',d.owner,true);return}
 switch(b.id){case 'home':home();break;case 'clear':clear();break;case 'reopen':reopenSpot();break;case 'clearspot':if(activeCollectQuest())clearCollectSpot();else{model.spot=null;update()}break;case 'grab':$('popup').classList.toggle('expanded');break;case 'plus':zoom(1.32);break;case 'minus':zoom(1/1.32);break;case 'search-btn':PBZOverview?.close(false);PBZSearch.open();break;case 'overview-btn':PBZSearch.close(false);PBZOverview?.open();break}});
let sheetY=null;
$('popup').addEventListener('pointerdown',e=>{if(e.target.closest('#grab')){sheetY=e.clientY}});
window.addEventListener('pointerup',e=>{if(sheetY===null)return;const dy=e.clientY-sheetY;sheetY=null;if(dy>48){if($('popup').classList.contains('expanded'))$('popup').classList.remove('expanded');else clear()}else if(dy<-36)$('popup').classList.add('expanded')});
window.addEventListener('keydown',e=>{
 const inField=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();PBZOverview?.close(false);PBZSearch.open();return}
 if(!inField&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key==='/'){e.preventDefault();PBZOverview?.close(false);PBZSearch.open();return}
 if(!inField&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='g'){e.preventDefault();if(PBZOverview?.isOpen())PBZOverview.close(true);else{PBZSearch.close(false);PBZOverview?.open()}return}
 if(e.key==='Escape'){
  if(PBZOverview?.isOpen()){e.preventDefault();PBZOverview.close(true);return}
  if(PBZSearch.isOpen()){e.preventDefault();PBZSearch.close(true);return}
  if(thread){e.preventDefault();toggleThread($('popup').querySelector('[data-thread-toggle]'));return}
  if(model.open){e.preventDefault();clear();return}
 }
 if(!inField&&!PBZSearch.isOpen()&&!PBZOverview?.isOpen()&&!modalOwner&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&/^[0-8]$/.test(e.key)){
  e.preventDefault();
  const n=Number(e.key);
  if(n===0)home();else seekRegion(250+n);
 }
});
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
function handleSearchSelect(item){
 if(item.type==='quest'){
  const q=byId.get(item.id);
  if(!q)return;
  leaveThread();
  if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';autoScoped=false}
  if(model.kind!=='全部'&&model.kind!==q.kind)model.kind='全部';
  if(model.hideDone&&done.has(q.id))model.hideDone=false;
  const rId=marks[q.pins[0][0]][0];
  if(model.scope&&!hasRegion(q,model.scope)){model.scope=rId;model.region=rId}
  const here=anchor(q)[0];
  model.picked=q.id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;
  $('popup').classList.remove('expanded');
  const [x,y]=mapPoint(here);
  fit([x-150,y-120,x+150,y+120],maxZoom(),visibleSpotBox());
  update();
  return;
 }
 if(item.type==='collect'){
  leaveThread();
  PBZModes.state.mode='collect';autoScoped=false;
  PBZModes.state.collectCat='全部';
  if(PBZModes.state.onlyMissing&&PBZModes.clDone.has(item.id))PBZModes.state.onlyMissing=false;
  if(model.scope&&model.scope!==item.regionId){model.scope=item.regionId;model.region=item.regionId}
  focusCollectItem(item.id);
  $('mode-panel').querySelector(`[data-cl-row="${CSS.escape(item.id)}"]`)?.scrollIntoView({block:'nearest'});
  return;
 }
 if(item.type==='npc'||item.type==='loot'){
  const q=byId.get(item.questId);
  if(!q)return;
  leaveThread();
  if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';autoScoped=false}
  if(model.kind!=='全部'&&model.kind!==q.kind)model.kind='全部';
  if(model.hideDone&&done.has(q.id))model.hideDone=false;
  focusSpot(item.pinId,item.title,q.id,false);
  if(!isModal()){model.open=true;update()}
  return;
 }
 if(item.type==='speedrun'){
  leaveThread();
  PBZModes.state.mode='speedrun';autoScoped=false;
  PBZModes.state.routeId=item.routeId;
  if(!item.required)PBZModes.state.showOptional=true;
  if(model.scope&&model.scope!==item.regionId){model.scope=item.regionId;model.region=item.regionId}
  const {steps}=modeView();
  const idx=steps.findIndex(s=>s.id===item.stepId);
  if(idx>=0)focusSpeedrunStep(idx);else update();
  return;
 }
 if(item.type==='pin'&&marks[item.pinId]){
  leaveThread();
  if(PBZModes.state.mode!=='quest'){PBZModes.state.mode='quest';autoScoped=false}
  const rId=marks[item.pinId][0];
  model.scope=rId;model.region=rId;model.picked=null;model.open=false;model.edge=-1;
  model.spot={id:item.pinId,label:item.title,quest:null};
  const [x,y]=mapPoint(item.pinId);
  fit([x-115,y-92,x+115,y+92],maxZoom(),safe());
  update();
 }
}
PBZSearch.init({
 quests,regions,marks,pinNames,
 questDetails:QUEST_DETAILS,
 collectibles:COLLECTIBLES,
 routes:SPEEDRUN_ROUTES,
 getScope:()=>model.scope,
 onToggle:open=>{searchModalOpen=open;applyInert()},
 onSelect:handleSearchSelect
});
PBZOverview.init({
 quests,byId,regions,marks,
 collectibles:COLLECTIBLES,
 routes:SPEEDRUN_ROUTES,
 done,
 clDone:PBZModes.clDone,
 srDone:PBZModes.srDone,
 getScope:()=>model.scope,
 toggleQuest:id=>toggleQuestProgress(id),
 toggleCollectible:id=>PBZModes.toggleCollectible(id),
 onProgressChange:()=>update(),
 onJumpQuest:id=>handleSearchSelect({type:'quest',id}),
 onJumpCollect:id=>{const c=COLLECTIBLES.find(x=>x.id===id);if(c)handleSearchSelect({type:'collect',id:c.id,regionId:c.region})},
 onJumpRegion:rId=>{if(rId)seekRegion(rId);else home()},
 onJumpMode:mode=>setMode(mode),
 onToggle:open=>{overviewModalOpen=open;applyInert()},
 showToast
});
let toastTimer=0;
function showToast(msg){
 const el=$('toast');if(!el)return;
 el.textContent=msg;el.hidden=false;el.classList.add('show');
 clearTimeout(toastTimer);
 toastTimer=setTimeout(()=>{el.classList.remove('show');el.hidden=true},2200);
}
function buildShareUrl(){
 const base=location.href.split('#')[0],p=new URLSearchParams(),mode=PBZModes.state.mode;
 if(mode==='speedrun'){
  p.set('mode','speedrun');
  const v=modeView();
  if(v.route)p.set('route',v.route.id);
  if(v.steps[v.index])p.set('step',v.steps[v.index].id);
  if(model.scope)p.set('region',String(model.scope));
 }else if(mode==='collect'){
  p.set('mode','collect');
  if(model.scope)p.set('region',String(model.scope));
  if(model.spot?.collectId)p.set('item',model.spot.collectId);
 }else{
  if(model.picked)p.set('quest',model.picked);
  if(model.scope)p.set('region',String(model.scope));
 }
 const q=p.toString();
 return q?`${base}#${q}`:base;
}
function fallbackCopy(text){
 const ta=document.createElement('textarea');
 ta.value=text;ta.setAttribute('readonly','');
 ta.style.cssText='position:fixed;top:-999px;opacity:0';
 document.body.appendChild(ta);ta.select();
 let ok=false;try{ok=document.execCommand('copy')}catch{}
 ta.remove();
 showToast(ok?'已复制直达链接':'复制失败，请手动复制地址栏');
}
function copyCurrentLink(){
 const url=buildShareUrl();
 if(navigator.clipboard?.writeText){
  navigator.clipboard.writeText(url).then(()=>showToast('已复制直达链接'),()=>fallbackCopy(url));
 }else fallbackCopy(url);
}
function applyHash(){
 const raw=location.hash.replace(/^#/,'');
 if(!raw)return;
 const p=new URLSearchParams(raw),mode=p.get('mode'),rId=Number(p.get('region'));
 if(mode==='speedrun'){
  leaveThread();PBZModes.state.mode='speedrun';autoScoped=false;
  const routeId=p.get('route'),stepId=p.get('step');
  const route=SPEEDRUN_ROUTES.find(r=>r.id===routeId);
  const rawStep=route&&stepId?route.steps.find(s=>s.id===stepId):null;
  if(route){
   PBZModes.state.routeId=route.id;
   if(rawStep&&!rawStep.required)PBZModes.state.showOptional=true;
  }
  const routeFits=rId&&(!route||route.steps.some(s=>marks[s.pinId][0]===rId));
  if(regions[rId]&&routeFits){model.scope=rId;model.region=rId;fitRegion(rId)}
  else if(rawStep){const sr=marks[rawStep.pinId][0];model.scope=sr;model.region=sr;fitRegion(sr)}
  else{model.scope=0;model.region=0}
  const v=modeView(),idx=stepId?v.steps.findIndex(s=>s.id===stepId):0;
  if(idx>=0&&v.steps.length)focusSpeedrunStep(idx);else update();
  return;
 }
 if(mode==='collect'){
  leaveThread();PBZModes.state.mode='collect';PBZModes.state.collectCat='全部';autoScoped=false;
  const itemId=p.get('item'),item=itemId&&COLLECTIBLES.find(c=>c.id===itemId);
  if(item){
   if(PBZModes.state.onlyMissing&&PBZModes.clDone.has(item.id))PBZModes.state.onlyMissing=false;
   const targetRegion=item.region;
   if(regions[targetRegion]){model.scope=targetRegion;model.region=targetRegion}
   focusCollectItem(item.id);
   $('mode-panel').querySelector(`[data-cl-row="${CSS.escape(item.id)}"]`)?.scrollIntoView({block:'nearest'});
  }else{
   if(regions[rId]){model.scope=rId;model.region=rId;fitRegion(rId)}
   update();
  }
  return;
 }
 const qid=p.get('quest')||p.get('q'),q=qid&&byId.get(qid);
 if(q){
  leaveThread();PBZModes.state.mode='quest';autoScoped=false;
  if(model.kind!=='全部'&&model.kind!==q.kind)model.kind='全部';
  if(model.hideDone&&done.has(q.id))model.hideDone=false;
  if(regions[rId]&&hasRegion(q,rId)){model.scope=rId;model.region=rId}
  else{model.scope=0;model.region=marks[q.pins[0][0]][0]}
  const here=anchor(q)[0];
  model.picked=q.id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;
  $('popup').classList.remove('expanded');
  const [x,y]=mapPoint(here);fit([x-150,y-120,x+150,y+120],maxZoom(),visibleSpotBox());
  update();
  return;
 }
 if(regions[rId])seekRegion(rId);
}
function layout(){const h=window.self===window.top?innerHeight:(innerWidth<650?685:720);$('atlas').style.setProperty('--screen',h+'px');const r=$('atlas').getBoundingClientRect();mapOrigin=r;size.w=r.width;size.h=r.height;if(thread){update(fitThread);return}if(model.scope)fitRegion(model.scope);else fit(FULL_BOUNDS);update()}
if(window.ResizeObserver)new ResizeObserver(()=>syncLegendBottom()).observe($('legend'));
window.addEventListener('hashchange',applyHash);
formTerrain();layout();applyHash();window.addEventListener('resize',layout);
