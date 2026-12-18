/* 单地图：零偏移两阶段渲染，三档尺寸自适应，玩家速查卡片（无外链）。 */
'use strict';
const $=id=>document.getElementById(id), [terrain,marks]=GEO;
const regions={251:'悲泣溪谷',252:'血色森林',253:'陆家村',254:'庞镇 · 戏梦山庄',255:'正道大营',256:'梅谷湖',257:'枷笼山',258:'断魂山'};
const sheet={251:[195,550],252:[490,480],253:[590,340],254:[305,340],255:[879,237],256:[610,150],257:[355,76],258:[110,137]};
const passages=[[251,252],[252,253],[253,254],[253,255],[254,256],[256,257],[254,258]];
const {esc,ico,clamp,textWidth,questCurve,wireArrow}=PBZLayout;
const counts={},quests=QUESTS.map(([id,name,kind,intro,tasks,cast,pins,refs,warning])=>({id,name,kind,intro,tasks,cast,pins,refs,warning,num:String(counts[kind]=(counts[kind]||0)+1).padStart(2,'0')}));
const byId=new Map(quests.map(q=>[q.id,q])),colors={'主线':'#c94a35','迷局':'#9c7ad6','异闻':'#b89b66','收集':'#70b5a7'},KIND_ICO={'主线':'main','迷局':'mystery','异闻':'tale','收集':'collect'};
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
const questStore=PBZProgress.createStore('quest',STORE_KEY,byId.keys());
const {done,toggle:toggleQuestProgress}=questStore;
const questSteps=q=>q.tasks.split('|').map(s=>s.trim()).filter(Boolean);
const stepIds=quests.flatMap(q=>questSteps(q).map((_,i)=>`${q.id}:${i}`));
const stepStore=PBZProgress.createStore('qstep',null,stepIds);
const {done:stepDone,toggle:toggleStepProgress}=stepStore;
const {done:achDone,toggle:toggleAchProgress}=PBZProgress.createStore('achieve',null,(typeof ACHIEVEMENTS_DATA!=='undefined'?ACHIEVEMENTS_DATA.items:[]).map(a=>a.id));
const {done:loreDone,toggle:toggleLoreProgress}=PBZProgress.createStore('lore',null,(typeof LORE_DATA!=='undefined'?LORE_DATA.entries:[]).map(e=>e.id));
const prereqs=PBZProgress.createPrereqResolver({quests,links:LINKS,mainChapters:MAIN_CHAPTERS,marks,routes:SPEEDRUN_ROUTES,prereqRules:typeof PREREQ_RULES!=='undefined'?PREREQ_RULES:null});
PBZSteam?.configureDerivation?.({
 achievements:typeof ACHIEVEMENTS_DATA!=='undefined'?ACHIEVEMENTS_DATA:null,
 quests:QUESTS,
 mainChapters:MAIN_CHAPTERS,
 collectibles:COLLECTIBLES,
 routes:SPEEDRUN_ROUTES,
 prereqs
});
PBZProgress.setExternalOverlay((slotId,mode)=>PBZSteam?.getDerivedForSlot?.(slotId)?.[mode]||null);
const collectiblesByQuest=new Map();
for(const c of COLLECTIBLES){
 if(!collectiblesByQuest.has(c.questId))collectiblesByQuest.set(c.questId,[]);
 collectiblesByQuest.get(c.questId).push(c);
}
const model={kind:'主线',picked:null,open:false,edge:-1,pin:0,region:0,scope:0,spot:null,hideDone:false},cam={cx:500,cy:310,k:1},size={w:0,h:0};
const LEGEND_KEY='pbz-legend-collapsed-v1';
let legendCollapsed=(()=>{try{return localStorage.getItem(LEGEND_KEY)==='1'}catch{return false}})();
let phoneLegendOpen=false;
let collectLegendExpanded=false;
const LIGHTS_KEY='pbz_lights_v1';
let lightsOn=(()=>{try{return localStorage.getItem(LIGHTS_KEY)!=='0'}catch{return true}})();
const SPOILER_KEY='pbz_spoiler_free_v1';
const SPOILER_RESET_KEY='pbz_spoiler_reset_v1';
let spoilerFree=(()=>{try{return localStorage.getItem(SPOILER_KEY)==='1'}catch{return false}})();
let revealedQuestId=null,revealedMode=null,pendingModeHash='',lastProtectedStage=-1;
const getGateState=()=>PBZOverview.gateState(done,spoilerFree);
const modeDetailsVisible=()=>!spoilerFree||revealedMode===PBZModes.state.mode;
const isRegionLocked=(region,gs=getGateState())=>spoilerFree&&PBZOverview.isFutureRegion(region,gs.index);
const isMapRegionLocked=(region,gs)=>isRegionLocked(region,gs)&&!(PBZModes.state.mode!=='quest'&&modeDetailsVisible());
function resetSpoilerReveals(){
 revealedQuestId=null;revealedMode=null;pendingModeHash='';
 PBZOverview.resetSpoilerReveals();
 PBZCompendium.resetSpoilerReveals();
 if(spoilerFree){leaveThread();model.spot=null}
}
function syncSpoilerReset(){
 resetSpoilerReveals();
 if(!spoilerFree)return;
 try{localStorage.setItem(SPOILER_RESET_KEY,`${PBZProgress.getActiveSlot().id}|${Date.now()}`)}
 catch(error){console.warn('无法同步防剧透遮罩',error)}
}
function setSpoilerFree(next,{persist=true,notify=true}={}){
 if(spoilerFree===next)return;
 const resumeMode=!next&&pendingModeHash&&pendingModeHash===location.hash;
 spoilerFree=next;
 resetSpoilerReveals();
 if(!next&&model.spot?.safe){
  const {id,quest}=model.spot;
  const pin=byId.get(quest)?.pins.find(([pinId])=>pinId===id);
  model.spot={...model.spot,label:pin?.[1]||pinNames.get(id)||marks[id][3],safe:false};
 }
 if(persist){
  try{localStorage.setItem(SPOILER_KEY,spoilerFree?'1':'0')}
  catch(error){console.warn('无法保存防剧透设置',error)}
 }
 if(notify)showToast(spoilerFree?'防剧透已开启：未到阶段和详细攻略已遮罩':'防剧透已关闭：恢复完整攻略视图');
 if(resumeMode){applyHash(true);return}
 update(({panel})=>{if(!model.scope)fitWorld(panel)});
}
const LATE_STAGE_QUESTS={cry:1,red:1,chaos:1,'fist-heart':2,'use-against-them':2,mindseal:2};
function isFutureQuest(q,gs=getGateState()){
 if(!spoilerFree||!q||!gs.gate)return false;
 if(q.kind==='主线')return MAIN_CHAPTERS.indexOf(q.id)>MAIN_CHAPTERS.indexOf(gs.gate.anchorQuest);
 return gs.index<(LATE_STAGE_QUESTS[q.id]||0)||isRegionLocked(marks[q.pins[0][0]][0],gs);
}
const compactCollectLegend=()=>small()&&Boolean(activeCollectQuest()&&model.spot)&&size.h<=600;
const isLegendCollapsed=()=>compactCollectLegend()?!collectLegendExpanded:small()&&thread?!thread.legendExpanded:small()?!phoneLegendOpen:legendCollapsed;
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
function atlasY(el,edge){
 if(!el||!el.getClientRects().length||getComputedStyle(el).display==='none')return null;
 const rect=el.getBoundingClientRect();
 return (edge==='bottom'?rect.bottom:rect.top)-mapOrigin.y;
}
function topChromeBottom(){
 const nodes=[document.querySelector('.site-brand'),$('modes'),$('utility-bar')];
 return Math.max(48,...nodes.map(el=>atlasY(el,'bottom')).filter(v=>v!=null));
}
function bottomChromeTop(){
 const dock=atlasY($('map-dock'),'top');
 if(dock!=null)return dock;
 const region=atlasY($('region-bar'),'top');
 return region!=null?region:size.h-64;
}
function safe(){
 if(!small())return {l:30,r:size.w-30,t:82,b:size.h-56};
 const t=Math.max(56,topChromeBottom()+8);
 let b=Math.min(size.h-48,bottomChromeTop()-8);
 if(b-t<160)b=Math.min(size.h-48,t+Math.max(160,size.h*.5));
 return {l:12,r:size.w-12,t,b};
}
const FULL_BOUNDS=[-8,-28,1008,668],REGION_BOX=[-132,-126,132,126];
function fitScale(bounds,box=safe()){const [l,t,r,d]=bounds;return Math.min((box.r-box.l)/Math.max(1,r-l),(box.b-box.t)/Math.max(1,d-t))}
const minZoom=()=>Math.min(fitScale(FULL_BOUNDS)/1.2,thread?.fitMinimum??Infinity),maxZoom=()=>Math.max(minZoom(),fitScale(REGION_BOX));
function fit(bounds,limit=Infinity,b=safe()){cancelMotion();const [l,t,r,d]=bounds;cam.k=clamp(fitScale(bounds,b),minZoom(),Math.min(limit,maxZoom()));cam.cx=(r+l)/2-(b.r+b.l-size.w)/2/cam.k;cam.cy=(t+d)/2-(b.t+b.b-size.h)/2/cam.k;layoutCam={...cam};applyCamera();if(fingers.size)start()}
function fitRegion(r,panel){const [x,y]=sheet[r];fit([x+REGION_BOX[0],y+REGION_BOX[1],x+REGION_BOX[2],y+REGION_BOX[3]],maxZoom(),modeBox(panel))}
function fitWorld(panel){
 const visible=Object.entries(sheet).filter(([r])=>!isMapRegionLocked(+r)).map(([,center])=>center);
 const xs=visible.map(([x])=>x),ys=visible.map(([,y])=>y);
 const bounds=visible.length===Object.keys(sheet).length?FULL_BOUNDS:[
  Math.min(...xs)+REGION_BOX[0],Math.min(...ys)+REGION_BOX[1],Math.max(...xs)+REGION_BOX[2],Math.max(...ys)+REGION_BOX[3]
 ];
 fit(bounds,maxZoom(),modeBox(panel));
}
function home(){model.scope=0;model.region=0;clear(({panel})=>fitWorld(panel))}
function seekRegion(r){if(isMapRegionLocked(r))return;model.scope=r;model.region=r;if(!baseVisible().length)model.kind='全部';clear(({panel})=>fitRegion(r,panel))}
const scene=$('scene'),ink=$('ink'), reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const CAMERA_RESPONSE_MS=55, INPUT_IDLE_MS=100;
let layoutCam={...cam}, target=null, frame=0, idle=0, lastFrame=0, inputQuiet=true, lastInkScale=NaN, lastLod='';
function computeLod(){
 if(thread)return 'detail';
 const base=size.w>0&&size.h>0?Math.max(0.01,fitScale(FULL_BOUNDS)):1;
 const ratio=cam.k/base;
 if(model.scope)return ratio<1.35?'mid':'detail';
 return ratio<1.45?'world':ratio<2.2?'mid':'detail';
}
function syncLod(){
 const next=computeLod();
 if(next===lastLod)return;
 lastLod=next;
 $('atlas').dataset.lod=next;
}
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
 syncLod();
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
let terrainVisibility='';
function formTerrain(gs=getGateState()){
 const areas=Object.entries(sheet).filter(([r])=>!isMapRegionLocked(+r,gs));
 const visible=new Set(areas.map(([r])=>+r)),key=[...visible].join(',');
 if(key===terrainVisibility)return;
 terrainVisibility=key;
 const roads=passages.filter(([a,b])=>visible.has(a)&&visible.has(b)).map(([a,b])=>`<path class="passage-casing" d="M${sheet[a]}L${sheet[b]}"/><path class="passage" d="M${sheet[a]}L${sheet[b]}"/>`).join('');
 $('terrain').innerHTML=roads+areas.map(([r,[x,y]])=>`<g class="terrain-region region-${r}" transform="translate(${x-.88*128} ${y-.88*128}) scale(.88)">${terrain[r].map((d,i)=>`<path class="contour-${i}" fill-rule="evenodd" d="${d}"/>`).join('')}</g>`).join('');
}
const place=(x,y,w,h,taken,center=false,avoid=null)=>PBZLayout.place(x,y,w,h,taken,size,center,avoid);
function legendBottom(){
 if(small())return topChromeBottom();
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
 const boxes=[$('tools'),$('github-link'),$('modes'),$('search-btn'),$('overview-btn'),$('compendium-btn'),$('region-bar'),document.querySelector('.site-brand')].map(controlRect).filter(Boolean);
 if(legend)boxes.push(!small()&&isLegendCollapsed()?{...legend,h:legendBottom()-legend.y}:legend);
 if(panel)boxes.push(panel);
 return {legend,panel,boxes};
}
PBZThread.init({byId,links:LINKS,linkMeta:LINK_META,rawGroups:THREAD_GROUPS});
PBZPopup.init({
 byId,links:LINKS,linkMeta:LINK_META,questDetails:QUEST_DETAILS,
 neighbors,kindIco:KIND_ICO,regions,marks,pinPlace,
 done,stepDone,clDone:PBZModes.clDone,model,questSteps,collectiblesByQuest,
 isQuestDerived:questStore.isDerived,
 isStepDerived:stepStore.isDerived,
 isCollectDerived:PBZModes.isCollectDerived,
 isSpoilerFree:()=>spoilerFree,
 getGateState,isRegionLocked,
 isQuestRevealed:id=>revealedQuestId===id,
 isFutureQuest
});
const doneCaption=PBZPopup.doneCaption;
const renderSteps=PBZPopup.renderSteps;
function renderPinbar(){PBZPopup.renderPinbar($('pinbar'))}
let thread=null;
function threadView(){return thread?PBZThread.computeView(model.picked,thread.group):null}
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
 if(spoilerFree||PBZModes.state.mode!=='quest'||!model.picked)return;
 thread={camera:{...cam},layout:{...layoutCam},viewport:[size.w,size.h],group:null,expanded:$('popup').classList.contains('expanded'),selection:
  {picked:model.picked,pin:model.pin,edge:model.edge,open:model.open,spot:model.spot}};
 $('popup').classList.remove('expanded');
 model.open=true;model.edge=-1;update(fitThread);
 if(!trigger.isConnected||isLegendCollapsed())$('popup').querySelector('[data-thread-toggle]')?.focus({preventScroll:true});
}
function renderThreads(view){return PBZThread.renderPanel(view,thread?.group||null,model.picked,model.edge)}
// 平板任务卡使用遮罩；桌面侧栏和手机抽屉仍允许操作地图。
let modalOwner=null,searchModalOpen=false,overviewModalOpen=false,compendiumModalOpen=false;
function applyInert(){
 const topModal=searchModalOpen||overviewModalOpen||compendiumModalOpen;
 const bgInert=Boolean(modalOwner)||topModal;
 for(const id of ['map','modes','search-btn','overview-btn','compendium-btn','legend','pinbar','mode-panel','region-bar','github-link','tools'])$(id).inert=bgInert;
 $('popup').inert=topModal;
 $('search-modal').inert=overviewModalOpen||compendiumModalOpen;
 $('overview-modal').inert=searchModalOpen||compendiumModalOpen;
 $('compendium-modal').inert=searchModalOpen||overviewModalOpen;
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
function activeModalContainer(){
 if(compendiumModalOpen)return $('compendium-modal');
 if(overviewModalOpen)return $('overview-modal');
 if(searchModalOpen)return $('search-modal');
 if(modalOwner)return $('popup');
 return null;
}
function visibleToastAction(){
 const btn=document.querySelector('#toast.show:not([hidden]) [data-toast-action]:not(:disabled)');
 return btn&&btn.getClientRects().length?btn:null;
}
$('popup').addEventListener('keydown',e=>{
 if(!modalOwner||e.key!=='Tab')return;
 const buttons=[...$('popup').querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length);
 if(!buttons.length)return;
 const toastBtn=visibleToastAction();
 const first=buttons[0],last=buttons.at(-1);
 if(e.shiftKey&&document.activeElement===first){e.preventDefault();(toastBtn||last).focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();(toastBtn||first).focus()}
});
$('toast')?.addEventListener('keydown',e=>{
 if(e.key!=='Tab')return;
 const container=activeModalContainer();
 if(!container)return;
 const focusables=[...container.querySelectorAll('button:not(:disabled),select:not(:disabled),textarea,input:not([hidden]):not(:disabled),summary,[tabindex]:not([tabindex="-1"])')]
  .filter(el=>el.getClientRects().length);
 if(!focusables.length)return;
 e.preventDefault();
 (e.shiftKey?focusables.at(-1):focusables[0]).focus();
});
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
 const qAnchor=thread?threadAnchor(q):anchor(q);
 pop.innerHTML=PBZPopup.renderCard(q,{
  qAnchor,
  isThread:Boolean(thread),
  threadHtml:thread?renderThreads(threadView()):'',
  isCollect:isCollectQuest(q)
 });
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
 const label=overview?`${n} · ${counts?.get(r)??(counts?0:quests.filter(q=>hasRegion(q,r)&&!isFutureQuest(q)).length)}`:n;
 const w=Math.ceil(textWidth(label,fs)+label.length*fs*.12)+12,h=overview?26:25;
 const b=place(x,y,w,h,taken,true),ox=b.x+w/2,oy=b.y+h/2;
 const skin=overview?' area-count':'';
 return `<g class="area-label${skin}${active?' area-current':''}" role="button" tabindex="0" data-r="${r}" aria-label="放大${n}" aria-pressed="${active}"><title>查看${n}的任务</title><g data-ax="${ox}" data-ay="${oy}"><rect x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="${overview?5:4}"/><text x="${b.x+6}" y="${b.y+18}" style="font-size:${fs}px">${label}</text></g></g>`;
}
function draw(view=modeView(),controls=measureControls()){
 const active=document.activeElement,restore=active?.closest?.('#map [data-pick],#map [data-edge],#map [data-r],#map [data-sr-step],#map [data-cl-focus],#map [data-collect-site]');const restoreAttr=restore&&[...restore.attributes].find(a=>['data-pick','data-edge','data-r','data-sr-step','data-cl-focus','data-collect-site'].includes(a.name));
 $('terrain').setAttribute('transform',`translate(${sx(0)} ${sy(0)}) scale(${layoutCam.k})`);
 const taken=controls.boxes,mode=PBZModes.state.mode,summarize=!view.locked&&mode==='collect'&&small()&&!model.scope;
 const gs=getGateState();
 const flow=mode==='quest'?threadView():null;
 const overview=!flow&&mode==='quest'&&regionalOverview(),counts=summarize?new Map():null;
 if(counts)for(const c of view.items)counts.set(c.region,(counts.get(c.region)||0)+1);
 const baseQs=flow?quests.filter(q=>flow.nodes.has(q.id)):overview||mode!=='quest'?[]:baseVisible().filter(q=>canPlotQuest(q,gs));
 const baseSet=new Set(baseQs.map(q=>q.id));
 const selected=model.picked,near=neighbors(selected),nearIds=new Set(near.map(e=>e.id));
 const guestQs=!flow&&selected?quests.filter(q=>!baseSet.has(q.id)&&hasRegion(q,model.scope)&&(!overview&&(q.id===selected||nearIds.has(q.id))||q.id===selected&&isCollectQuest(q))):[];
 const pts=new Map();
 const popBox=flow&&!isModal()&&!$('popup').hidden?controlRect($('popup')):null;
 if(popBox)taken.push(popBox);
 for(const q of baseQs){const [x,y]=mapPoint((flow?threadAnchor(q):regionalEntry(q)||baseAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);taken.push({x:sx(x)-4,y:sy(y)-4,w:8,h:8})}
 $('areas').innerHTML=Object.entries(sheet).filter(([r])=>!isMapRegionLocked(+r,gs)).map(([r,[x,y]])=>regionLabel(+r,x,y,taken,overview||summarize,counts)).join('');
 if(mode==='quest')drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow,gs});
 else if(!view.locked)PBZModes.drawOverlay(view,{mapPoint,sx,sy,place,taken,textWidth,summarize});
 else{$('labels').replaceChildren();$('lines').replaceChildren()}
 const activeStep=mode==='speedrun'&&!view.locked?view.steps[view.index]:null;
 const hasModeLabel=mode==='collect'&&!summarize&&Boolean(view.locatedCollect)
  ||Boolean(activeStep&&model.spot?.id===activeStep.pinId&&(!model.scope||marks[activeStep.pinId][0]===model.scope));
 if(flow)$('spot').replaceChildren();else renderSpot(!hasModeLabel);
 drawCollectSites();
 cacheInk();
 const matrix=sceneMatrix();
 applyCamera(matrix);
 refreshRegionTabs(matrix);
 zoomButtons(target?.k??cam.k);
 if(restoreAttr)$('map').querySelector(`[${restoreAttr.name}="${CSS.escape(restoreAttr.value)}"]`)?.focus({preventScroll:true});
}
function drawThreadWire(i,points,groups){return PBZThread.drawWire(i,points,groups,model.edge)}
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
const GATE_NOTE={now:g=>`${g.short}前必清`,later:g=>`${g.short}前完成`,missed:g=>`${g.short}已过，可能已关闭`};
function questNodeLabel(q,entry,checked,guest,junction,light){
 return `${q.kind}：${q.name}${entry?'（本区地点）':''}${checked?'（已完成）':''}${light?'，'+GATE_NOTE[light.state](light.gate):''}${guest?'，跨类关联':''}${junction?'，脉络交汇':''}`;
}
function canPlotQuest(q,gs){
 const pin=(regionalEntry(q)||baseAnchor(q))[0];
 return !isFutureQuest(q,gs)&&!isRegionLocked(marks[pin][0],gs);
}
function drawQuestLayers({baseQs,guestQs,pts,taken,selected,near,nearIds,flow,gs}){
 const ns=[];
 const gates=lightsOn&&!flow?gs.byQuest:null;
 const hideWires=spoilerFree;
 const renderNode=(q,guest)=>{const [x,y]=pts.get(q.id),c=colors[q.kind],isDone=done.has(q.id),entry=!flow&&regionalEntry(q),light=gates?.get(q.id)||null,hasWarn=!flow&&(Boolean(q.warning)||Boolean(light));const name=(q.kind==='主线'?q.num+' ':'')+q.name+(entry?' · 本区地点':''),w=Math.ceil(textWidth(name,12.5))+28+(hasWarn?7:0);const b=place(x,y,w,24,taken);const tx=clamp(x,b.x,b.x+w),ty=clamp(y,b.y,b.y+24);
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
  const px=b.x+w-6.5,py=b.y+12;
  const warnPip=light?.state==='now'?`<circle class="gate-pip now" cx="${px}" cy="${py}" r="3.3"/>`:light?.state==='later'?`<circle class="gate-pip later" cx="${px}" cy="${py}" r="3"/>`:light?`<circle class="gate-pip missed" cx="${px}" cy="${py}" r="3.1"/><path class="gate-slash" d="M${px-2.2} ${py+2.2}L${px+2.2} ${py-2.2}"/>`:hasWarn?`<circle class="warn-pip" cx="${px}" cy="${py}" r="2.6"/>`:'';
  const dimmed=!flow&&selected&&q.id!==selected&&(hideWires||!nearIds.has(q.id));
  const joined=flow?.nodes.get(q.id),junction=joined?.size>1;
  const ring=junction?`<circle class="thread-junction" cx="${x}" cy="${y}" r="7"/>`:'';
  const point=flow?`${ring}<circle class="thread-point" cx="${x}" cy="${y}" r="4"/>`:`${halo}<g fill="${c}" stroke="#121619" stroke-width="1.6">${mark}</g>`;
  const nameplate=flow?`<rect class="nameplate thread-plate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="5"/>`:plate;
  const location=esc((flow?threadAnchor(q):entry||anchor(q))[1]);
  const ariaLabel=questNodeLabel(q,entry,isDone,guest,junction,light);
  const titleText=`${q.kind} · ${esc(q.name)}${spoilerFree?'':' · '+location}${light?' · '+GATE_NOTE[light.state](light.gate):hasWarn?' · 含易错过提醒':''}${junction?' · 交汇：'+[...joined].map(esc).join('、'):''}`;
  ns.push(`<g role="button" tabindex="0" data-pick="${q.id}" class="qnode k-${q.kind} ${selected===q.id?'picked':''} ${guest?'guest':''} ${isDone?'done':''} ${dimmed?'unrelated':''}${entry?' regional-entry':''}${hasWarn?' has-warn':''}${light?' gate-'+light.state:''}" data-anchor-pin="${(flow?threadAnchor(q):entry||anchor(q))[0]}" aria-label="${esc(ariaLabel)}"><title>${titleText}</title><path data-map-scale class="lead" d="M${x} ${y}L${tx} ${ty}"/><g class="node-mark" data-ax="${x}" data-ay="${y}">${point}</g><g class="plate" data-ax="${tx}" data-ay="${ty}">${nameplate}${nodeIco}<text x="${b.x+23}" y="${b.y+16}">${name}</text>${warnPip}</g></g>`);
 };
 for(const q of baseQs)renderNode(q,false);
 if(!hideWires)for(const q of guestQs){const [x,y]=mapPoint((regionalEntry(q)||guestAnchor(q))[0]);pts.set(q.id,[sx(x),sy(y)]);renderNode(q,true)}
 $('labels').innerHTML=ns.join('');
 const lines=[];
 if(flow){
  for(const [i,groups] of flow.edges)lines.push(drawThreadWire(i,pts,groups));
 }else if(selected&&!hideWires){
  for(const {i} of near)drawWireEntry(i,pts,taken,lines);
 }else if(model.kind==='主线'){
  for(let i=1;i<9;i++){const A=pts.get('m'+i),B=pts.get('m'+(i+1));if(A&&B)lines.push(`<path data-map-scale d="M${A}L${B}" stroke="rgba(207,169,104,.38)" stroke-width="1.2" vector-effect="non-scaling-stroke" fill="none"/>`)}
 }
 $('lines').innerHTML=lines.join('');
}
function drawCollectSites(){
 const layer=$('collect-sites'),quest=activeCollectQuest();
 if(!quest||spoilerFree&&revealedQuestId!==quest.id){layer.replaceChildren();return}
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
 const word=toggle.querySelector('.lg-toggle-label');
 const toggleWord=collapsed?(small()?'图例':'展开'):'收起';
 if(word)word.textContent=toggleWord;else toggle.textContent=toggleWord;
 lg.querySelectorAll('[data-lg-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lgKind===model.kind)));
 const doneBtn=lg.querySelector('[data-lg-done]');
 doneBtn.setAttribute('aria-pressed',String(model.hideDone));
 lg.querySelector('[data-lg-lights]')?.setAttribute('aria-pressed',String(lightsOn));
 const spBtn=lg.querySelector('[data-lg-spoiler]');
 if(spBtn){
  spBtn.setAttribute('aria-pressed',String(spoilerFree));
  const st=spBtn.querySelector('.spoiler-key-state');
  if(st)st.textContent=spoilerFree?'已开':'关';
 }
 const spotBtn=lg.querySelector('[data-lg-spot]'),hasSpot=Boolean(model.spot&&marks[model.spot.id]);
 spotBtn.setAttribute('aria-disabled',String(!hasSpot));
 spotBtn.classList.toggle('lg-ready',hasSpot);
 spotBtn.title=hasSpot?`点击回看定位：${model.spot.label}`:'有定位点时点击居中回看';

 const hiddenCount=model.hideDone?quests.filter(q=>inScope(q)&&done.has(q.id)).length:0;
 const label=`隐已完成(${hiddenCount})`;
 const badgeParts=[];
 if(spoilerFree)badgeParts.push('防剧透');
 if(model.hideDone)badgeParts.push(label);
 badge.hidden=!collapsed||!badgeParts.length;
 badge.textContent=badgeParts.join(' · ');
 status.hidden=!model.hideDone;
 status.innerHTML=model.hideDone?`<span>${label}</span><span class="lg-status-acts"><button type="button" class="lg-clear" data-lg-clear>复位</button></span>`:'';
 if(measure)syncLegendBottom();
}
function syncRegionBar(gs){
 const cur=String(model.scope||0);
 document.querySelectorAll('#region-bar [data-region-jump]').forEach(b=>{
  const on=b.dataset.regionJump===cur;
  b.setAttribute('aria-pressed',String(on));
  b.hidden=isMapRegionLocked(+b.dataset.regionJump,gs);
 });
}
function modeView(){
 return PBZModes.view(model.scope,regions,marks,model.spot?.collectId,{locked:!modeDetailsVisible(),canConceal:spoilerFree});
}
function update(beforeDraw){
 const gs=getGateState();
 if(spoilerFree&&gs.index<lastProtectedStage)resetSpoilerReveals();
 lastProtectedStage=spoilerFree?gs.index:-1;
 if(isMapRegionLocked(model.scope||model.region,gs)){
  model.scope=0;model.region=0;model.spot=null;
  beforeDraw=({panel})=>fitWorld(panel);
 }
 if(spoilerFree&&model.spot&&!modeDetailsVisible()){
  const {id,quest,safe}=model.spot;
  const reveal=Boolean(revealedQuestId&&quest===revealedQuestId);
  if(!(safe&&!isFutureQuest(byId.get(quest),gs)||reveal)||isRegionLocked(marks[id][0],gs))model.spot=null;
 }
 if(spoilerFree&&model.pin&&isRegionLocked(marks[model.pin][0],gs))model.pin=0;
 formTerrain(gs);
 const view=modeView();
 document.querySelectorAll('#modes [data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===PBZModes.state.mode)));
 syncRegionBar(gs);
 const atlas=$('atlas');
 atlas.dataset.mode=PBZModes.state.mode;
 atlas.dataset.filter=model.kind;
 atlas.dataset.scope=model.scope?'region':'world';
 atlas.dataset.spoilerFree=spoilerFree?'true':'false';
 atlas.dataset.modeLocked=String(Boolean(view.locked));
 atlas.classList.toggle('thread-open',Boolean(thread));
 atlas.classList.toggle('has-pick',Boolean(model.picked));
 syncLod();
 PBZModes.renderModePanel(view);
 syncLegend(false);
 const controls=measureControls();
 syncLegendBottom(controls.legend);
 beforeDraw?.(controls);renderPopup();draw(view,controls);
 PBZOverview?.refresh();
 PBZCompendium?.refresh();
 PBZSearch.refresh();
}
const POPUP_SHARE={peek:'18%',half:'46%',full:'82%'};
const MODE_DRAWER_H={peek:'112px',half:'40%',full:'78%'};
let skipSheetClick=false;
function setPopupSheet(stage='half'){
 const pop=$('popup');if(!pop)return;
 pop.dataset.sheet=stage;
 pop.classList.toggle('expanded',stage==='full');
 $('atlas')?.style.setProperty('--drawer-share',POPUP_SHARE[stage]||'46%');
}
function cyclePopupSheet(){
 const cur=$('popup').dataset.sheet||'half';
 setPopupSheet(cur==='half'?'full':cur==='full'?'peek':'half');
}
function setModeSheet(stage='half'){
 const panel=$('mode-panel');if(!panel)return;
 panel.dataset.sheet=stage;
 $('atlas')?.style.setProperty('--mode-drawer-h',MODE_DRAWER_H[stage]||'40%');
}
function cycleModeSheet(){
 const cur=$('mode-panel').dataset.sheet||'half';
 setModeSheet(cur==='half'?'full':cur==='full'?'peek':'half');
}
function modeSheetHeight(stage=$('mode-panel')?.dataset.sheet||'half'){
 return !modeDetailsVisible()||stage==='peek'?112:size.h*(stage==='full'?0.78:0.4);
}
function activateMode(nextMode){
 if(PBZModes.state.mode===nextMode)return false;
 PBZModes.state.mode=nextMode;
 revealedMode=null;pendingModeHash='';
 if(nextMode!=='quest')setModeSheet('half');
 return true;
}
function setMode(nextMode){if(activateMode(nextMode))clear()}
function modeBox(panel=controlRect($('mode-panel'))){
 const box=safe();
 if(!panel||PBZModes.state.mode==='quest')return box;
 if(small()){
  box.b=Math.min(box.b,size.h-modeSheetHeight()-12);
  box.t=Math.min(box.b-24,Math.max(box.t,legendBottom()+12));
 }else box.l=Math.max(box.l,panel.x+panel.w+20);
 return box;
}
function focusModePin(spot){
 const region=marks[spot.id][0],switchedRegion=Boolean(model.scope&&model.scope!==region);
 if(model.scope)model.scope=region;
 model.region=region;model.spot=spot;
 update(({panel})=>{
  const [x,y]=mapPoint(spot.id),b=modeBox(panel);
  const k=clamp(Math.max(cam.k,fitScale([x-120,y-96,x+120,y+96],b)),minZoom(),maxZoom());
  const next={k,cx:x-(b.l+b.r-size.w)/2/k,cy:y-(b.t+b.b-size.h)/2/k};
  // 按定位后的视野排标牌，避免跨区跳转、大幅放大或定位收集品后动画结束时标牌挤到一起。
  if(spot.collectId||switchedRegion||next.k>layoutCam.k*1.25)layoutCam={...next};
  setTarget(next);
 });
}
function focusSpeedrunStep(idx){
 const {route,steps}=modeView();
 if(!steps?.length)return;
 if(small()&&$('mode-panel').dataset.sheet==='full')setModeSheet('half');
 const index=clamp(idx,0,steps.length-1),step=steps[index];
 PBZModes.state.routeId=route.id;PBZModes.state.stepId=step.id;
 focusModePin({id:step.pinId,label:`第${index+1}步 · ${step.short||step.title}`,quest:step.questId});
 $('mode-panel').querySelector('.sr-step.active')?.scrollIntoView({block:'nearest'});
}
function focusCollectItem(itemId){
 const item=modeView().items?.find(c=>c.id===itemId);
 if(!item)return;
 if(small()&&$('mode-panel').dataset.sheet==='full')setModeSheet('half');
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
 if(model.picked!==id)revealedQuestId=null;
 const here=anchor(q)[0];model.picked=id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;setPopupSheet('half');update();
}
function clear(beforeDraw){leaveThread();revealedQuestId=null;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;setPopupSheet('half');update(beforeDraw)}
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
 setPopupSheet('half');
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
 activateMode('quest');model.picked=q.id;model.open=true;
 model.pin=isCollectQuest(q)?collectOrigin(q)[0]:q.pins.some(([id])=>id===model.spot.id)?model.spot.id:0;
 if(!sameQuestView){update();return}
 renderPopup();
 const body=$('popup').querySelector('.p-body');if(body)body.scrollTop=collectPopupScroll;
 $('popup').querySelector('[data-locate].active')?.focus({preventScroll:true});
}
function focusSpot(pinId,label,ownerId,moveAnchor=false,fromGuide=false){
 const owner=byId.get(ownerId);
 if(!owner||!marks[pinId])return;
 const safe=spoilerFree&&revealedQuestId!==ownerId;
 if(spoilerFree&&isRegionLocked(marks[pinId][0]))return;
 const pinIndex=owner.pins.findIndex(([id])=>id===pinId);
 if(safe&&(isFutureQuest(owner)||!fromGuide&&(isCollectQuest(owner)||pinIndex<0)))return;
 if(safe)label=pinIndex<0?'关联地点':`地点 ${pinIndex+1}`;
 if(!safe&&isCollectQuest(owner)&&activeCollectQuest()===owner){focusCollectSite(pinId,label,owner);return}
 model.picked=ownerId;model.edge=-1;
 if(isCollectQuest(owner))model.pin=collectOrigin(owner)[0];
 else{
  model.region=marks[pinId][0];
  if(model.scope)model.scope=model.region;
  if(moveAnchor||owner.pins.some(([p])=>p===pinId))model.pin=pinId;
  else if(marks[model.pin]?.[0]!==model.region)model.pin=0;
 }
 model.spot={id:pinId,label,quest:ownerId,safe};
 if(isModal())model.open=false;
 if(small())setPopupSheet('half');
 const [x,y]=mapPoint(pinId);fit([x-110,y-90,x+110,y+90],maxZoom(),visibleSpotBox());update();
}
function applyManualCascade(plan){
 const addedQuests=[],addedSteps=[],addedSpeedrun=[];
 for(const qid of plan.questIds||[]){
  if(!done.has(qid)){questStore.set(qid,true);addedQuests.push(qid)}
 }
 for(const sid of plan.qstepIds||[]){
  if(!stepDone.has(sid)){stepStore.set(sid,true);addedSteps.push(sid)}
 }
 for(const srid of plan.speedrunIds||[]){
  if(!PBZModes.srDone.has(srid)){PBZModes.setSpeedrunStep(srid,true);addedSpeedrun.push(srid)}
 }
 return {addedQuests,addedSteps,addedSpeedrun};
}
function makeCascadeUndo(slotId,expectedGen,primary,cascade){
 return ()=>{
  if(PBZProgress.getActiveSlot().id!==slotId||PBZProgress.getGeneration()!==expectedGen){
   showToast('进度已发生新变更，无法撤销较早的联动操作');
   return;
  }
  if(primary?.type==='quest')questStore.clearManual(primary.id);
  else if(primary?.type==='qstep')stepStore.clearManual(primary.id);
  else if(primary?.type==='speedrun')PBZModes.clearSpeedrunStepManual(primary.id);
  for(const qid of cascade.addedQuests)questStore.clearManual(qid);
  for(const sid of cascade.addedSteps)stepStore.clearManual(sid);
  for(const srid of cascade.addedSpeedrun)PBZModes.clearSpeedrunStepManual(srid);
  update();
  showToast('已撤销刚才的进度更新');
 };
}
function notifyBacktrackUnlock(id){
 if(!done.has(id))return;
 const unlocked=PBZOverview.unlockedByQuest(id,done,{safe:spoilerFree,isFutureQuest});
 if(!unlocked.length)return;
 const names=unlocked.slice(0,2).map(x=>`《${x.quest.name}》`).join('、');
 showToast(unlocked.length<=2?`已解锁回溯：${names}`:`已解锁 ${unlocked.length} 项回溯：${names} 等（可在手札查看）`);
}
function toggleQuestWithHint(id){
 const wasDone=done.has(id);
 if(!wasDone&&isFutureQuest(byId.get(id))){showToast('尚未到此阶段，不能标记此任务完成');return {ok:false,checked:false,addedQuests:[],addedSteps:[],addedSpeedrun:[]}}
 if(wasDone){
  toggleQuestProgress(id);
  return {ok:true,checked:false,addedQuests:[],addedSteps:[],addedSpeedrun:[]};
 }
 const gs=getGateState();
 const slotId=PBZProgress.getActiveSlot().id;
 const plan=prereqs.completeQuestPlan(id,{canIncludeQuest:pid=>!isFutureQuest(byId.get(pid),gs)});
 questStore.set(id,true);
 const cascade=applyManualCascade(plan);
 const expectedGen=PBZProgress.getGeneration();
 if(cascade.addedQuests.length){
  const unlocked=PBZOverview.unlockedByQuest(id,done,{safe:spoilerFree,isFutureQuest});
  const extra=unlocked.length?`；已解锁 ${unlocked.length} 项回溯`:'';
  showToast(`已同步完成 ${cascade.addedQuests.length} 项前置任务${extra}`,{label:'撤销',onClick:makeCascadeUndo(slotId,expectedGen,{type:'quest',id},cascade)});
 }else{
  notifyBacktrackUnlock(id);
 }
 return {ok:true,checked:true,...cascade};
}
function toggleDone(button){
 const id=button.dataset.done,q=byId.get(id);
 const res=toggleQuestWithHint(id);
 if(!res.ok)return;
 const touched=[id,...res.addedQuests];
 // 筛选会改变可见节点，脉络排版依赖卡片大小，关口锚点、成员任务、回溯前置或取消后续阶段 Steam 推算会改变灯态与遮罩，均按完整视图更新。
 const affectsGates=touched.some(qid=>CHECKPOINTS.some(cp=>cp.anchorQuest===qid||cp.quests.includes(qid)));
 const affectsBacktrack=touched.some(qid=>PBZOverview.hasBacktrackLinks(qid));
 const relockFuture=spoilerFree&&!done.has(id)&&isFutureQuest(q);
 if(model.hideDone||thread||!q||model.picked!==id||affectsGates||affectsBacktrack||relockFuture){
  const body=$('popup').querySelector('.p-body'),scroll=body?body.scrollTop:0;
  update();
  const nextBody=$('popup').querySelector('.p-body');
  if(nextBody&&model.picked===id)nextBody.scrollTop=scroll;
  if(model.picked===id&&!$('popup').hidden)$('popup').querySelector(`.p-done[data-done="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
  return;
 }
 const checked=done.has(id);
 const derived=checked&&questStore.isDerived(id);
 const headBtn=$('popup').querySelector(`.p-done[data-done="${CSS.escape(id)}"]`);
 const fromSuggest=button.classList.contains('p-suggest-btn');
 if(headBtn){
  headBtn.classList.toggle('on',checked);
  headBtn.classList.toggle('derived',derived);
  headBtn.setAttribute('aria-pressed',String(checked));
  if(derived)headBtn.setAttribute('title','已按 Steam 成就推算，点击可手动取消');
  else headBtn.removeAttribute('title');
  headBtn.innerHTML=doneCaption(checked);
 }
 if(!derived)$('popup').querySelector('.p-steam-badge')?.remove();
 const stepSec=$('popup').querySelector('[data-steps-sec]');
 if(stepSec)stepSec.outerHTML=renderSteps(q);
 if(fromSuggest&&headBtn)headBtn.focus({preventScroll:true});
 for(const tid of touched){
  const tq=byId.get(tid);
  const node=tq&&$('labels').querySelector(`[data-pick="${CSS.escape(tid)}"]`);
  if(!node)continue;
  const tDone=done.has(tid);
  node.classList.toggle('done',tDone);
  node.setAttribute('aria-label',questNodeLabel(tq,node.classList.contains('regional-entry'),tDone,node.classList.contains('guest'),false));
  node.querySelector('.node-ico').setAttribute('href',`#ico-${tDone?'check':KIND_ICO[tq.kind]}`);
 }
 PBZOverview?.refresh();
 PBZCompendium?.refresh();
 PBZSearch?.refresh();
}
function toggleStepWithPrereqs(sid){
 const focusSelector=`[data-step-toggle="${CSS.escape(sid)}"]`;
 if(stepDone.has(sid)){
  togglePopupPreservingScroll(()=>toggleStepProgress(sid),focusSelector);
  return;
 }
 const sep=sid.indexOf(':'),qid=sep>0?sid.slice(0,sep):'';
 if(qid&&isFutureQuest(byId.get(qid))){showToast('尚未到此阶段，不能标记此任务步骤完成');return}
 const gs=getGateState();
 const slotId=PBZProgress.getActiveSlot().id;
 const plan=prereqs.completeStepPlan(sid,{canIncludeQuest:pid=>!isFutureQuest(byId.get(pid),gs)});
 const body=$('popup').querySelector('.p-body'),scroll=body?body.scrollTop:0;
 stepStore.set(sid,true);
 const cascade=applyManualCascade(plan);
 const expectedGen=PBZProgress.getGeneration();
 const sameQuestSteps=cascade.addedSteps.filter(s=>s.startsWith(`${qid}:`)).length;
 if(cascade.addedQuests.length||sameQuestSteps){
  const msg=cascade.addedQuests.length&&sameQuestSteps
   ?`已同步完成 ${sameQuestSteps} 个前置步骤与 ${cascade.addedQuests.length} 项前置任务`
   :cascade.addedQuests.length
    ?`已同步完成 ${cascade.addedQuests.length} 项前置任务`
    :`已同步完成前序 ${sameQuestSteps} 个步骤`;
  showToast(msg,{label:'撤销',onClick:makeCascadeUndo(slotId,expectedGen,{type:'qstep',id:sid},cascade)});
 }
 if(cascade.addedQuests.length){
  update();
 }else{
  renderPopup();
  PBZOverview?.refresh();
  PBZCompendium?.refresh();
 }
 const nextBody=$('popup').querySelector('.p-body');
 if(nextBody)nextBody.scrollTop=scroll;
 $('popup').querySelector(focusSelector)?.focus({preventScroll:true});
}
function toggleSpeedrunWithPrereqs(stepId){
 if(PBZModes.srDone.has(stepId)){
  PBZModes.toggleSpeedrunStep(stepId);
  update();
  return;
 }
 const gs=getGateState();
 const meta=prereqs.getSpeedrunStepMeta(stepId);
 if(spoilerFree&&meta&&(isRegionLocked(meta.region,gs)||(meta.questId&&isFutureQuest(byId.get(meta.questId),gs)))){
  showToast('尚未到此阶段，不能标记此速通步骤完成');
  return;
 }
 const slotId=PBZProgress.getActiveSlot().id;
 const plan=prereqs.completeSpeedrunPlan(stepId,{canIncludeQuest:pid=>!isFutureQuest(byId.get(pid),gs)});
 PBZModes.setSpeedrunStep(stepId,true);
 const cascade=applyManualCascade(plan);
 const expectedGen=PBZProgress.getGeneration();
 const srCount=cascade.addedSpeedrun.length,qCount=cascade.addedQuests.length;
 if(srCount||qCount){
  const msg=srCount&&qCount
   ?`已同步完成 ${srCount} 个前置路线步骤与 ${qCount} 项前置任务`
   :srCount
    ?`已同步完成前序 ${srCount} 个路线步骤`
    :`已同步完成 ${qCount} 项前置任务`;
  showToast(msg,{label:'撤销',onClick:makeCascadeUndo(slotId,expectedGen,{type:'speedrun',id:stepId},cascade)});
 }
 update();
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
 PBZCompendium?.refresh();
}
function refreshProgress(event){
 if(event.type==='pageshow'&&!event.persisted)return;
 const storage=event.type==='storage';
 const slot=PBZProgress.getActiveSlot().id;
 const changed=PBZProgress.sync(storage?event:null);
 if(storage&&event.key===SPOILER_KEY&&event.storageArea===localStorage){
  setSpoilerFree(event.newValue==='1',{persist:false,notify:false});
  return;
 }
 if(!storage){
  resetSpoilerReveals();
  try{setSpoilerFree(localStorage.getItem(SPOILER_KEY)==='1',{persist:false,notify:false})}
  catch(error){console.warn('无法读取防剧透设置',error)}
  update();return;
 }
 if(event.key===SPOILER_RESET_KEY&&event.newValue?.split('|')[0]===slot&&event.storageArea===localStorage){
  resetSpoilerReveals();update();return;
 }
 if(changed.includes('slots')&&slot!==PBZProgress.getActiveSlot().id)resetSpoilerReveals();
 if(changed.some(key=>['slots','quest','qstep','collect','speedrun'].includes(key)))update();
 else if(changed.length){PBZOverview.refresh();PBZCompendium.refresh()}
}
window.addEventListener('storage',refreshProgress);
window.addEventListener('pageshow',refreshProgress);
function changeFilter(k){leaveThread();revealedQuestId=null;if(k!==model.kind){layoutCam={...cam};applyCamera()}model.kind=k;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;update()}
$('mode-panel').addEventListener('change', e=>{
 if(!e.target.matches('[data-sr-route]'))return;
 const route=modeView().routes?.find(r=>r.id===e.target.value);
 if(!route)return;
 PBZModes.state.routeId=route.id;PBZModes.state.stepId=null;
 focusSpeedrunStep(0);
});
let skipClick=false;
document.addEventListener('click',e=>{if(e.target===$('scrim')){clear();return}if(e.target.closest('#search-modal,#overview-modal,#compendium-modal'))return;const b=e.target.closest('[data-toast-action],[data-pick],[data-edge],[data-r],[data-region-jump],[data-copy-link],[data-locate],[data-spot],[data-done],[data-mode],[data-sr-step],[data-sr-done],[data-sr-nav],[data-sr-opt],[data-sr-quest],[data-cl-cat],[data-cl-missing],[data-cl-toggle],[data-cl-focus],[data-collect-site],[data-lg-toggle],[data-lg-kind],[data-lg-done],[data-lg-lights],[data-lg-spoiler],[data-lg-spot],[data-lg-clear],[data-reveal-quest],[data-hide-quest],button');if(skipClick)return;if(!b){if(e.target.closest('#map'))clear();return}const d=b.dataset;
 if(d.toastAction!==undefined){const fn=toastAction?.onClick;hideToast();fn?.();return}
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
  else if(small()){phoneLegendOpen=!phoneLegendOpen}
  else{legendCollapsed=!legendCollapsed;try{localStorage.setItem(LEGEND_KEY,legendCollapsed?'1':'0')}catch{}}
  syncLegend();draw();return;
 }
 if(d.lgKind){changeFilter(model.kind===d.lgKind?'全部':d.lgKind);return}
 if(d.lgDone!==undefined){leaveThread();model.hideDone=!model.hideDone;update();return}
 if(d.lgLights!==undefined){lightsOn=!lightsOn;try{localStorage.setItem(LIGHTS_KEY,lightsOn?'1':'0')}catch{}showToast(lightsOn?'关口灯已开启：红点必清 · 黄圈后续 · 灰斜线已过':'关口灯已关闭');update();return}
 if(d.lgSpoiler!==undefined){setSpoilerFree(!spoilerFree);return}
 if(d.revealQuest){revealedQuestId=d.revealQuest;update();return}
 if(d.hideQuest){revealedQuestId=null;model.spot=null;update();return}
 if(d.clearCollectSite!==undefined){clearCollectSpot();return}
 if(d.lgSpot!==undefined){if(activeCollectQuest()&&model.spot){panToCollectSpot();return}if(model.spot&&marks[model.spot.id]){const [x,y]=mapPoint(model.spot.id),box=PBZModes.state.mode==='quest'?visibleSpotBox():modeBox();const k=clamp(Math.max(cam.k,fitScale([x-115,y-92,x+115,y+92],box)),minZoom(),maxZoom());setTarget({k,cx:x-(box.l+box.r-size.w)/2/k,cy:y-(box.t+box.b-size.h)/2/k})}return}
 if(d.lgClear!==undefined){model.hideDone=false;update();return}
 if(d.mode){setMode(d.mode);return}
 if(d.modeReveal!==undefined&&spoilerFree&&PBZModes.state.mode!=='quest'){
  revealedMode=PBZModes.state.mode;
  const pending=pendingModeHash;pendingModeHash='';
  if(pending&&pending===location.hash)applyHash(true);else update();
  $('mode-panel').querySelector('[data-mode-conceal]')?.focus({preventScroll:true});return;
 }
 if(d.modeConceal!==undefined){revealedMode=null;model.spot=null;update(({panel})=>{if(!model.scope)fitWorld(panel)});$('mode-panel').querySelector('[data-mode-reveal]')?.focus();return}
 if(!modeDetailsVisible()&&PBZModes.state.mode!=='quest'&&b.closest('#mode-panel'))return;
 if(d.srStep!==undefined){focusSpeedrunStep(+d.srStep);return}
 if(d.srNav!==undefined){focusSpeedrunStep(modeView().index+Number(d.srNav));return}
 if(d.srDone){toggleSpeedrunWithPrereqs(d.srDone);return}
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
 if(d.stepToggle){toggleStepWithPrereqs(d.stepToggle);return}
 if(d.questCollect){const cid=d.questCollect;togglePopupPreservingScroll(()=>PBZModes.toggleCollectible(cid),`[data-quest-collect="${CSS.escape(cid)}"]`);return}
 if(d.spot){focusSpot(+d.spot,d.slabel,d.owner,false);return}
 if(d.collectSite){focusSpot(+d.collectSite,d.slabel,d.owner,true);return}
 if(d.locate){focusSpot(+d.locate,d.slabel||pinNames.get(+d.locate)||'',d.owner,true);return}
 switch(b.id){case 'home':home();break;case 'clear':clear();break;case 'reopen':reopenSpot();break;case 'clearspot':if(activeCollectQuest())clearCollectSpot();else{model.spot=null;update()}break;case 'grab':if(!skipSheetClick)cyclePopupSheet();break;case 'mode-grab':if(!skipSheetClick)cycleModeSheet();break;case 'plus':zoom(1.32);break;case 'minus':zoom(1/1.32);break;case 'search-btn':PBZOverview?.close(false);PBZCompendium?.close(false);PBZSearch.open();break;case 'overview-btn':PBZSearch.close(false);PBZCompendium?.close(false);PBZOverview?.open();break;case 'compendium-btn':PBZSearch.close(false);PBZOverview?.close(false);PBZCompendium?.open();break}});
function bindSheetDrag(kind,elId,grabSelector,getStage,setStage,onDismiss){
 const el=$(elId);if(!el)return;
 let drag=null;
 el.addEventListener('pointerdown',e=>{
  const grab=e.target.closest(grabSelector);
  if(!small()||!grab)return;
  if(e.pointerType==='mouse'&&e.button!==0)return;
  const h=el.getBoundingClientRect().height;
  drag={id:e.pointerId,startY:e.clientY,startH:h,lastY:e.clientY,lastT:e.timeStamp,vy:0,moved:false,curH:h,startStage:getStage()};
  try{grab.setPointerCapture(e.pointerId)}catch{}
 });
 window.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const dy=e.clientY-drag.startY;
  if(!drag.moved&&Math.abs(dy)<=6)return;
  if(!drag.moved){
   drag.moved=true;
   el.classList.add('dragging');
   $('atlas').classList.add('sheet-dragging');
  }
  const dt=Math.max(1,e.timeStamp-drag.lastT);
  drag.vy=(e.clientY-drag.lastY)/dt;
  drag.lastY=e.clientY;drag.lastT=e.timeStamp;
  const maxH=(size.h||innerHeight)*(kind==='popup'?0.86:0.84);
  const minH=kind==='popup'?48:92;
  const nextH=clamp(drag.startH-dy,minH,maxH);
  drag.curH=nextH;
  if(kind==='popup')el.style.maxHeight=nextH+'px';
  else{el.style.height=nextH+'px';$('atlas').style.setProperty('--mode-drawer-h',nextH+'px')}
 });
 const finish=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const d=drag;drag=null;
  el.classList.remove('dragging');
  $('atlas').classList.remove('sheet-dragging');
  if(!d.moved)return;
  if(kind==='popup')el.style.maxHeight='';
  else el.style.height='';
  if(e.type==='pointercancel'){setStage(d.startStage);return}
  skipSheetClick=true;setTimeout(()=>skipSheetClick=false,0);
  const H=size.h||innerHeight,peekH=112,halfH=H*(kind==='popup'?0.46:0.4),fullH=H*(kind==='popup'?0.82:0.78);
  let next;
  if(onDismiss&&d.curH<(d.vy>0.45?96:76))next='close';
  else if(d.vy<-0.45)next=d.curH>=(halfH+fullH)/2?'full':d.startStage==='peek'?'half':'full';
  else if(d.vy>0.45){
   if(d.curH<=(peekH+halfH)/2)next=d.startStage==='peek'&&onDismiss?'close':'peek';
   else next=d.startStage==='full'?'half':d.startStage==='half'?'peek':onDismiss?'close':'peek';
  }else{
   const dists=[['peek',Math.abs(d.curH-peekH)],['half',Math.abs(d.curH-halfH)],['full',Math.abs(d.curH-fullH)]];
   dists.sort((a,b)=>a[1]-b[1]);
   next=dists[0][0];
  }
  if(next==='close'){onDismiss();return}
  setStage(next);
 };
 window.addEventListener('pointerup',finish);
 window.addEventListener('pointercancel',finish);
}
bindSheetDrag('popup','popup','#grab',()=>$('popup').dataset.sheet||'half',setPopupSheet,()=>clear());
bindSheetDrag('mode','mode-panel','#mode-grab',()=>$('mode-panel').dataset.sheet||'half',setModeSheet,null);
window.addEventListener('keydown',e=>{
 const inField=e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();PBZOverview?.close(false);PBZCompendium?.close(false);PBZSearch.open();return}
 if(!inField&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key==='/'){e.preventDefault();PBZOverview?.close(false);PBZCompendium?.close(false);PBZSearch.open();return}
 if(!inField&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='g'){e.preventDefault();if(PBZOverview?.isOpen())PBZOverview.close(true);else{PBZSearch.close(false);PBZCompendium?.close(false);PBZOverview?.open()}return}
 if(!inField&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='b'){e.preventDefault();if(PBZCompendium?.isOpen())PBZCompendium.close(true);else{PBZSearch.close(false);PBZOverview?.close(false);PBZCompendium?.open()}return}
 if(e.key==='Escape'){
  if(PBZCompendium?.isOpen()){e.preventDefault();PBZCompendium.close(true);return}
  if(PBZOverview?.isOpen()){e.preventDefault();PBZOverview.close(true);return}
  if(PBZSearch.isOpen()){e.preventDefault();PBZSearch.close(true);return}
  if(thread){e.preventDefault();toggleThread($('popup').querySelector('[data-thread-toggle]'));return}
  if(model.open){e.preventDefault();clear();return}
 }
 if(!inField&&!PBZSearch.isOpen()&&!PBZOverview?.isOpen()&&!PBZCompendium?.isOpen()&&!modalOwner&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&/^[0-8]$/.test(e.key)){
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
function openQuest(q,region=null){
 leaveThread();activateMode('quest');
 revealedQuestId=null;model.picked=q.id;model.open=true;model.edge=-1;model.pin=0;model.spot=null;
 if(inLayer(q)===false)model.kind='全部';
 if(model.hideDone&&done.has(q.id))model.hideDone=false;
 setPopupSheet('half');
 if(isFutureQuest(q)){update();return}
 const primary=marks[q.pins[0][0]][0];
 if(region!==null){model.scope=regions[region]&&!isRegionLocked(region)&&hasRegion(q,region)?region:0;model.region=model.scope||primary}
 else if(model.scope&&!hasRegion(q,model.scope)){model.scope=primary;model.region=primary}
 const here=anchor(q)[0];
 if(isRegionLocked(marks[here][0])){update();return}
 model.pin=here;
 const [x,y]=mapPoint(here);
 fit([x-150,y-120,x+150,y+120],maxZoom(),visibleSpotBox());
 update();
}
function handleSearchSelect(item){
 if(item.type==='quest'){
  const q=byId.get(item.id);
  if(q)openQuest(q);
  return;
 }
 if(item.type==='collect'){
  leaveThread();
  activateMode('collect');
  if(!modeDetailsVisible()){clear();return}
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
  activateMode('quest');revealedQuestId=null;
  if(spoilerFree&&(isFutureQuest(q)||isRegionLocked(marks[item.pinId]?.[0]))){openQuest(q);return}
  if(model.kind!=='全部'&&model.kind!==q.kind)model.kind='全部';
  if(model.hideDone&&done.has(q.id))model.hideDone=false;
  focusSpot(item.pinId,item.title,q.id,false,true);
  if(!isModal()){model.open=true;update()}
  return;
 }
 if(item.type==='speedrun'){
  leaveThread();
  activateMode('speedrun');
  if(!modeDetailsVisible()){clear();return}
  PBZModes.state.routeId=item.routeId;
  if(!item.required)PBZModes.state.showOptional=true;
  if(model.scope&&model.scope!==item.regionId){model.scope=item.regionId;model.region=item.regionId}
  const {steps}=modeView();
  const idx=steps.findIndex(s=>s.id===item.stepId);
  if(idx>=0)focusSpeedrunStep(idx);else update();
  return;
 }
 if(item.type==='achievement'){PBZCompendium?.open('achievements',item.id);return}
 if(item.type==='build'||item.type==='arsenal'){PBZCompendium?.open('builds',item.id);return}
 if(item.type==='lore'){PBZCompendium?.open('lore',item.id);return}
 if(item.type==='pin'&&marks[item.pinId]){
  leaveThread();
  const rId=marks[item.pinId][0];
  if(isRegionLocked(rId))return;
  activateMode('quest');revealedQuestId=null;
  if(model.scope&&model.scope!==rId)model.scope=rId;
  model.region=rId;model.picked=null;model.open=false;model.edge=-1;
  model.spot={id:item.pinId,label:spoilerFree?'关联地点':item.title,quest:null,safe:spoilerFree};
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
 achievements:typeof ACHIEVEMENTS_DATA!=='undefined'?ACHIEVEMENTS_DATA:null,
 builds:typeof BUILDS_DATA!=='undefined'?BUILDS_DATA:null,
 lore:typeof LORE_DATA!=='undefined'?LORE_DATA:null,
 getScope:()=>model.scope,
 isSpoilerFree:()=>spoilerFree,
 isFutureEntry:e=>e.type!=='quest'||isFutureQuest(byId.get(e.id)),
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
 toggleQuest:id=>toggleQuestWithHint(id),
 toggleCollectible:id=>PBZModes.toggleCollectible(id),
 onProgressChange:()=>update(),
 onSlotChange:()=>{resetSpoilerReveals();update()},
 onResetSpoilerReveals:syncSpoilerReset,
 onJumpQuest:id=>handleSearchSelect({type:'quest',id}),
 onJumpCollect:id=>{const c=COLLECTIBLES.find(x=>x.id===id);if(c)handleSearchSelect({type:'collect',id:c.id,regionId:c.region})},
 onJumpRegion:rId=>{if(rId)seekRegion(rId);else home()},
 onJumpMode:mode=>setMode(mode),
 isSpoilerFree:()=>spoilerFree,
 isFutureQuest,
 toggleSpoilerFree:()=>setSpoilerFree(!spoilerFree),
 onToggle:open=>{overviewModalOpen=open;applyInert()},
 showToast
});
PBZSteam?.subscribe?.(()=>{
 const changed=PBZProgress.refreshExternal();
 if(changed.length)update();
 else{PBZOverview?.refresh();PBZCompendium?.refresh();}
});
PBZCompendium?.init({
 esc,
 achievements:typeof ACHIEVEMENTS_DATA!=='undefined'?ACHIEVEMENTS_DATA:null,
 builds:typeof BUILDS_DATA!=='undefined'?BUILDS_DATA:null,
 lore:typeof LORE_DATA!=='undefined'?LORE_DATA:null,
 checkpoints:CHECKPOINTS,
 collectibles:COLLECTIBLES,
 byId,regions,marks,done,
 collectDone:PBZModes.clDone,
 isQuestManual:questStore.isManual,
 isCollectManual:PBZModes.isCollectManual,
 achStore:{set:achDone,toggle:id=>{toggleAchProgress(id);PBZOverview?.refresh()}},
 loreStore:{set:loreDone,toggle:id=>{toggleLoreProgress(id);PBZOverview?.refresh()}},
 getSpoilerFree:()=>spoilerFree,
 getGateState,
 onToggleSpoiler:()=>setSpoilerFree(!spoilerFree),
 onOpenChange:open=>{compendiumModalOpen=open;applyInert()},
 onJumpQuest:id=>handleSearchSelect({type:'quest',id}),
 onJumpPin:(pinId,label,questId)=>{
  if(questId&&byId.has(questId))handleSearchSelect({type:'npc',questId,pinId,title:label||pinNames.get(pinId)||''});
  else handleSearchSelect({type:'pin',pinId,title:label||pinNames.get(pinId)||''});
 },
 onJumpRegion:rId=>{if(rId)seekRegion(rId);else home()},
 steam:window.PBZSteam,
 getActiveSlotId:()=>PBZProgress.getActiveSlot().id,
 showToast
});
let toastTimer=0,toastAction=null;
function hideToast(){
 const el=$('toast');if(!el)return;
 const hadFocus=el.contains(document.activeElement);
 clearTimeout(toastTimer);toastTimer=0;toastAction=null;
 el.classList.remove('show','has-action');el.hidden=true;
 if(hadFocus){
  const container=activeModalContainer();
  const next=container?.querySelector('button:not(:disabled),select:not(:disabled),textarea,input:not([hidden]):not(:disabled),summary,[tabindex]:not([tabindex="-1"])');
  next?.focus({preventScroll:true});
 }
}
function showToast(msg,action){
 const el=$('toast');if(!el)return;
 clearTimeout(toastTimer);
 toastAction=action&&typeof action.onClick==='function'?action:null;
 el.classList.toggle('has-action',Boolean(toastAction));
 if(toastAction){
  el.innerHTML=`<span class="toast-msg">${esc(msg)}</span><button type="button" class="toast-act" data-toast-action>${esc(toastAction.label||'撤销')}</button>`;
 }else{
  el.textContent=msg;
 }
 el.hidden=false;el.classList.add('show');
 toastTimer=setTimeout(hideToast,toastAction?4500:2200);
}
function buildShareUrl(){
 const base=location.href.split('#')[0],p=new URLSearchParams(),mode=PBZModes.state.mode;
 if(mode==='speedrun'){
  p.set('mode','speedrun');
  const v=modeView();
  if(v.route)p.set('route',v.route.id);
  const step=v.steps?.[v.index];
  if(step)p.set('step',step.id);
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
function applyHash(replayMode=false){
 const raw=location.hash.replace(/^#/,'');
 if(!raw)return;
 const p=new URLSearchParams(raw),syncRaw=p.get('sync');
 if(syncRaw){
  try{history.replaceState(null,'',location.pathname+location.search)}catch{}
  const decoded=PBZProgress.decodeShareToken(syncRaw);
  if(!decoded.ok){showToast(decoded.error);return}
  PBZSearch.close(false);PBZCompendium?.close(false);
  PBZOverview.openIncomingSync(decoded);
  return;
 }
 const cpTab=p.get('compendium');
 if(cpTab==='achievements'||cpTab==='builds'||cpTab==='lore'){
  PBZSearch.close(false);PBZOverview?.close(false);
  PBZCompendium?.open(cpTab,p.get('entry')||'');
  return;
 }
 const mode=p.get('mode'),rId=Number(p.get('region'));
 if(spoilerFree&&replayMode!==true&&(mode==='speedrun'||mode==='collect')){
  activateMode(mode);revealedMode=null;clear();pendingModeHash=location.hash;return;
 }
 if(mode==='speedrun'){
  leaveThread();activateMode('speedrun');setModeSheet('half');
  model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;
  const routeId=p.get('route'),stepId=p.get('step');
  const route=SPEEDRUN_ROUTES.find(r=>r.id===routeId);
  const rawStep=route&&stepId?route.steps.find(s=>s.id===stepId):null;
  if(route){
   PBZModes.state.routeId=route.id;
   if(rawStep&&!rawStep.required)PBZModes.state.showOptional=true;
  }
  const routeFits=rId&&(!route||route.steps.some(s=>marks[s.pinId][0]===rId));
  if(regions[rId]&&routeFits){model.scope=rId;model.region=rId}
  else{model.scope=0;model.region=rawStep?marks[rawStep.pinId][0]:0}
  const v=modeView(),idx=stepId?v.steps.findIndex(s=>s.id===stepId):-1;
  if(idx>=0)focusSpeedrunStep(idx);
  else update(({panel})=>model.scope?fitRegion(model.scope,panel):fit(FULL_BOUNDS,maxZoom(),modeBox(panel)));
  return;
 }
 if(mode==='collect'){
  leaveThread();activateMode('collect');PBZModes.state.collectCat='全部';setModeSheet('half');
  model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;
  const itemId=p.get('item'),item=itemId&&COLLECTIBLES.find(c=>c.id===itemId);
  if(item){
   if(PBZModes.state.onlyMissing&&PBZModes.clDone.has(item.id))PBZModes.state.onlyMissing=false;
   if(regions[rId]){model.scope=item.region;model.region=item.region}
   else{model.scope=0;model.region=item.region}
   focusCollectItem(item.id);
   $('mode-panel').querySelector(`[data-cl-row="${CSS.escape(item.id)}"]`)?.scrollIntoView({block:'nearest'});
  }else{
   if(regions[rId]){model.scope=rId;model.region=rId;update(({panel})=>fitRegion(rId,panel))}
   else{model.scope=0;model.region=0;update(({panel})=>fit(FULL_BOUNDS,maxZoom(),modeBox(panel)))}
  }
  return;
 }
 const qid=p.get('quest')||p.get('q'),q=qid&&byId.get(qid);
 if(q){openQuest(q,rId);return}
 if(regions[rId])seekRegion(rId);
}
function layout(){const h=window.self===window.top?innerHeight:(innerWidth<650?685:720);$('atlas').style.setProperty('--screen',h+'px');const r=$('atlas').getBoundingClientRect();mapOrigin=r;size.w=r.width;size.h=r.height;if(thread){update(fitThread);return}if(model.scope)fitRegion(model.scope);else fitWorld(spoilerFree?controlRect($('mode-panel')):null);update()}
if(window.ResizeObserver)new ResizeObserver(()=>syncLegendBottom()).observe($('legend'));
window.addEventListener('hashchange',applyHash);
formTerrain();layout();applyHash();window.addEventListener('resize',layout);
if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='127.0.0.1'||location.hostname==='localhost')){
 window.addEventListener('load',()=>{navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{})},{once:true});
}
