/* 单地图：零偏移两阶段渲染，三档尺寸自适应，玩家速查卡片（无外链）。 */
'use strict';
const $=id=>document.getElementById(id), [terrain,marks]=GEO;
const regions={251:'悲泣溪谷',252:'血色森林',253:'陆家村',254:'庞镇 · 戏梦山庄',255:'正道大营',256:'梅谷湖',257:'枷笼山',258:'断魂山'};
const sheet={251:[195,550],252:[490,480],253:[590,340],254:[305,340],255:[879,237],256:[610,150],257:[355,76],258:[110,137]};
const passages=[[251,252],[252,253],[253,254],[253,255],[254,256],[256,257],[254,258]];
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const counts={},quests=QUESTS.map(([id,name,kind,intro,tasks,cast,pins,refs,warning])=>({id,name,kind,intro,tasks,cast,pins,refs,warning,num:String(counts[kind]=(counts[kind]||0)+1).padStart(2,'0')}));
const byId=new Map(quests.map(q=>[q.id,q])),colors={'主线':'#c94a35','迷局':'#9c7ad6','异闻':'#b89b66'},KIND_ICO={'主线':'main','迷局':'mystery','异闻':'tale'};
const ico=(id,cls='')=>`<svg class="ico ${cls}" aria-hidden="true"><use href="#ico-${id}"/></svg>`;
const pinNames=new Map();for(const q of quests)for(const [id,l] of q.pins)if(!pinNames.has(id))pinNames.set(id,l);
const pinPlace=id=>`${regions[marks[id][0]]} · ${pinNames.get(id)||marks[id][3]}`;
const LINK_META={
  item:{name:'道具',ico:'item',rx:10,marker:'url(#arrow-item)',box:true},
  mat:{name:'材料',ico:'mat',rx:10,marker:'url(#arrow-mat)',box:true},
  clue:{name:'线索',ico:'clue',rx:10,marker:'',box:true},
  path:{name:'通路',ico:'path',rx:3,marker:'url(#arrow-path)',box:true},
  story:{name:'剧情',ico:'',rx:0,marker:'',box:false},
  end:{name:'结局',ico:'end',rx:10,marker:'url(#arrow-end)',box:true},
  main:{name:'主线',ico:'',rx:0,marker:'url(#arrow-main)',box:false}
};
const STORE_KEY='pb0-quest-done-v1';
const done=new Set((()=>{try{return JSON.parse(localStorage.getItem(STORE_KEY)||'[]')}catch{return []}})());
function saveDone(){try{localStorage.setItem(STORE_KEY,JSON.stringify([...done]))}catch{}}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const textWidth=(s,fs)=>[...s].reduce((w,ch)=>w+(/[\x00-\x7f·]/.test(ch)?fs*.56:fs),0);
const model={kind:'主线',picked:null,open:false,edge:-1,pin:0,region:0,spot:null},cam={cx:500,cy:310,k:1},size={w:0,h:0};
const neighbors=id=>LINKS.flatMap(([a,b],i)=>a===id||b===id?[{id:a===id?b:a,i}]:[]);
function baseVisible(){return quests.filter(q=>model.kind==='全部'||q.kind===model.kind)}
function baseAnchor(q){return q.pins.find(([id])=>id===model.pin&&q.id===model.picked)||q.pins.find(([id])=>marks[id][0]===model.region)||q.pins[0]}
function guestAnchor(q){return q.pins.find(([id])=>id===model.pin&&q.id===model.picked)||q.pins.find(([id])=>SCENES[model.picked+':'+q.id]===id)||q.pins.find(([id])=>marks[id][0]===model.region)||q.pins[0]}
function anchor(q){const inBase=model.kind==='全部'||q.kind===model.kind;return inBase?baseAnchor(q):guestAnchor(q)}
function mapPoint(id){const [r,x,y]=marks[id],[cx,cy]=sheet[r];return [cx+(x-128)*.88,cy+(y-128)*.88]}
const sx=x=>(x-cam.cx)*cam.k+size.w/2,sy=y=>(y-cam.cy)*cam.k+size.h/2;
const small=()=>size.w<=650,isModal=()=>size.w>650&&size.w<1024;
const FULL_BOUNDS=[-8,-28,1008,668],REGION_BOX=[-132,-126,132,126];
function safe(){return {l:small()?12:30,r:size.w-(small()?12:30),t:small()?114:82,b:size.h-(small()?62:56)}}
function fitScale(bounds,box=safe()){const [l,t,r,d]=bounds;return Math.min((box.r-box.l)/Math.max(1,r-l),(box.b-box.t)/Math.max(1,d-t))}
const minZoom=()=>fitScale(FULL_BOUNDS)/1.2,maxZoom=()=>Math.max(minZoom(),fitScale(REGION_BOX));
function fit(bounds,limit=Infinity){const b=safe(),[l,t,r,d]=bounds;cam.k=clamp(fitScale(bounds,b),minZoom(),Math.min(limit,maxZoom()));cam.cx=(r+l)/2-(b.r+b.l-size.w)/2/cam.k;cam.cy=(t+d)/2-(b.b+b.t-size.h)/2/cam.k;}
function home(){model.region=0;model.pin=0;model.spot=null;fit(FULL_BOUNDS);renderPinbar();draw()}
function seekRegion(r){model.region=r;const [x,y]=sheet[r];fit([x+REGION_BOX[0],y+REGION_BOX[1],x+REGION_BOX[2],y+REGION_BOX[3]]);draw()}
function zoom(f,x=size.w/2,y=size.h/2){const old=cam.k;cam.k=clamp(old*f,minZoom(),maxZoom());cam.cx+=(x-size.w/2)*(1/old-1/cam.k);cam.cy+=(y-size.h/2)*(1/old-1/cam.k);draw()}
function formTerrain(){const roads=passages.map(([a,b])=>`<path class="passage" d="M${sheet[a]}L${sheet[b]}"/>`).join('');$('terrain').innerHTML=roads+Object.entries(sheet).map(([r,[x,y]])=>`<g transform="translate(${x-.88*128} ${y-.88*128}) scale(.88)">${terrain[r].map((d,i)=>`<path class="contour-${i}" fill-rule="evenodd" d="${d}"/>`).join('')}</g>`).join('')}
const hit=(a,b)=>a.x<b.x+b.w+2&&a.x+a.w+2>b.x&&a.y<b.y+b.h+2&&a.y+a.h+2>b.y;
function place(x,y,w,h,taken,center=false){const bounded=x>=0&&x<=size.w&&y>=0&&y<=size.h;let best,score=Infinity;
 for(let gap=0;gap<=360;gap+=10){for(const dy of gap?[0,-gap,gap]:[0])for(const side of [1,-1]){let left=center?x-w/2+(dy===0?gap*side:0):side===1?x+8+(dy===0?gap:0):x-8-w-(dy===0?gap:0);let top=y-h/2+dy;if(bounded){left=clamp(left,3,Math.max(3,size.w-w-3));top=clamp(top,2,size.h-h-2)}const box={x:left,y:top,w,h};const collisions=taken.reduce((n,b)=>n+Number(hit(box,b)),0);if(!collisions){taken.push(box);return box}if(collisions<score){best=box;score=collisions}}}taken.push(best);return best}
function obstacles(){const base=$('atlas').getBoundingClientRect();return ['filters','tools','notes'].filter(id=>!$(id).hidden).concat(['header']).map(id=>(id==='header'?document.querySelector('header'):$(id)).getBoundingClientRect()).map(b=>({x:b.x-base.x,y:b.y-base.y,w:b.width,h:b.height}))}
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
function renderPinbar(){
 const bar=$('pinbar'),sp=model.spot;
 const show=Boolean(sp&&!model.open);
 bar.hidden=!show;
 if(!show)return;
 const owner=byId.get(sp.quest);
 bar.innerHTML=`<span>${ico('pin')} ${esc(sp.label)} · ${esc(pinPlace(sp.id))}</span>${owner?`<button id="reopen">返回《${esc(owner.name)}》</button>`:''}<button id="clearspot" aria-label="清除定位">×</button>`;
}
function renderPopup(){
 const q=byId.get(model.picked),pop=$('popup'),show=Boolean(q&&model.open);
 pop.hidden=!show;
 $('scrim').hidden=!(show&&isModal());
 pop.setAttribute('aria-modal',String(show&&isModal()));
 renderPinbar();
 if(!show)return;
 const allRels=neighbors(q.id).filter(({i})=>LINKS[i][2]!=='main');
 const prereqs=allRels.filter(({i})=>LINKS[i][1]===q.id&&LINKS[i][2]!=='story').map(({i,id})=>({i,oid:id,dir:'←'}));
 const unlocks=allRels.filter(({i})=>LINKS[i][0]===q.id&&LINKS[i][2]!=='story').map(({i,id})=>({i,oid:id,dir:'→'}));
 const stories=allRels.filter(({i})=>LINKS[i][2]==='story').map(({i,id})=>({i,oid:id,dir:'·'}));
 const activePin=anchor(q)[0],isDone=done.has(q.id);
 const pins=q.pins.map(([id,l])=>`<button class="chip ${(model.spot?model.spot.id===id:id===activePin)?'active':''}" data-locate="${id}" data-slabel="${esc(l)}" data-owner="${q.id}">${ico('pin')}${esc(l)}</button>`).join('');
 pop.innerHTML=`<button class="p-grab" id="grab" aria-label="展开或收起抽屉"></button><div class="p-head"><div class="p-head-info"><div class="p-title-row"><span class="f-kind k-${q.kind}">${ico(KIND_ICO[q.kind])}${q.kind}${q.kind==='主线'?' '+q.num:''}</span><h2 id="poptitle">${esc(q.name)}</h2></div><span class="p-loc">${esc(regions[marks[activePin][0]])} · ${esc(anchor(q)[1])}</span></div><div class="p-head-acts"><button class="p-done ${isDone?'on':''}" data-done="${q.id}" aria-pressed="${isDone}">${isDone?ico('check')+' 已完成':'标为完成'}</button><button class="p-close" id="clear" aria-label="收起">×</button></div></div>`
 +`<div class="p-body">`
 +`<p class="p-intro">${q.intro}</p>`
 +(q.warning?`<p class="warning">注意：${q.warning}</p>`:'')
 +renderRelGroup('前置条件',prereqs)
 +renderLoot(q)
 +renderNpcs(q)
 +`<div class="p-sec"><h3>任务流程</h3><ol class="p-steps">${q.tasks.split('|').map(t=>`<li>${t}</li>`).join('')}</ol></div>`
 +(q.pins.length>1?`<div class="p-sec"><h3>相关地点</h3><div class="p-pins">${pins}</div></div>`:'')
 +(q.id==='m9'?`<div class="p-sec"><h3>结局条件</h3><div class="p-cards"><div class="p-card"><span class="p-card-desc">结局分支在与冷荼开战前锁定：未完成《湖心秘密》→「湮灭」；完成《湖心秘密》但五龙柱不足五胜→「龙吟」；《湖心秘密》完成且龙柱五胜→「决战」（迎战左殇：真龙之躯）。六十六天模式耗尽天数为「饮恨」。</span></div></div></div>`:'')
 +renderRelGroup('后续影响',unlocks)
 +renderRelGroup('相关剧情（不影响推进）',stories)
 +`</div>`;
 if(model.edge>=0){const el=pop.querySelector(`[data-rel-idx="${model.edge}"]`);if(el)el.scrollIntoView({block:'nearest',behavior:'smooth'})}
}
function draw(){const active=document.activeElement,restore=active?.closest?.('#map [data-pick],#map [data-edge],#map [data-r]');const restoreAttr=restore&&[...restore.attributes].find(a=>['data-pick','data-edge','data-r'].includes(a.name));
 $('terrain').setAttribute('transform',`translate(${sx(0)} ${sy(0)}) scale(${cam.k})`);$('ink').removeAttribute('transform');
 const taken=obstacles(),regionsSvg=[];
 const baseQs=baseVisible(),baseSet=new Set(baseQs.map(q=>q.id));
 const selected=model.picked,near=neighbors(selected),nearIds=new Set(near.map(e=>e.id));
 const guestQs=selected?quests.filter(q=>!baseSet.has(q.id)&&(q.id===selected||nearIds.has(q.id))):[];
 const pts=new Map();
 for(const q of baseQs){const [x,y]=mapPoint(baseAnchor(q)[0]);pts.set(q.id,[sx(x),sy(y)]);taken.push({x:sx(x)-4,y:sy(y)-4,w:8,h:8})}
 for(const [r,[cx,cy]] of Object.entries(sheet)){let x=sx(cx),y=sy(cy-80);if(x<-100||x>size.w+100||y<-30||y>size.h+20)continue;const n=regions[r],fs=small()?13:17,w=Math.ceil(textWidth(n,fs))+8,b=place(x,y,w,23,taken,true);regionsSvg.push(`<g class="area-label" role="button" tabindex="0" data-r="${r}" aria-label="放大${n}"><title>放大${n}</title><rect x="${b.x}" y="${b.y}" width="${w}" height="23" fill="transparent"/><text x="${b.x+3}" y="${b.y+17}" style="font-size:${fs}px">${n}</text></g>`)}$('areas').innerHTML=regionsSvg.join('');
 const ns=[],boxes=new Map();
 const renderNode=(q,guest)=>{const [x,y]=pts.get(q.id),c=colors[q.kind],isDone=done.has(q.id);const name=(q.kind==='主线'?q.num+' ':'')+q.name,w=Math.ceil(textWidth(name,12.5))+28;const b=place(x,y,w,24,taken);boxes.set(q.id,b);const tx=clamp(x,b.x,b.x+w),ty=clamp(y,b.y,b.y+24);
  const mark=q.kind==='主线'?`<circle cx="${x}" cy="${y}" r="5.2"/><circle cx="${x}" cy="${y}" r="2" fill="#14181b" stroke="none"/>`:q.kind==='迷局'?`<path d="M${x} ${y-5.8}l5.8 5.8-5.8 5.8-5.8-5.8Z"/>`:`<rect x="${x-4.5}" y="${y-4.5}" width="9" height="9" rx="1.5"/>`;
  const halo=selected===q.id?`<circle class="halo" cx="${x}" cy="${y}" r="11"/>`:'';
  const plate=q.kind==='主线'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="4"/><rect class="plate-accent" x="${b.x}" y="${b.y}" width="3" height="24" rx="1.5"/>`
   :q.kind==='迷局'
   ?`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24"/><polygon class="plate-shape" points="${b.x+5},${b.y} ${b.x+w-5},${b.y} ${b.x+w},${b.y+5} ${b.x+w},${b.y+19} ${b.x+w-5},${b.y+24} ${b.x+5},${b.y+24} ${b.x},${b.y+19} ${b.x},${b.y+5}"/>`
   :`<rect class="nameplate" x="${b.x}" y="${b.y}" width="${w}" height="24" rx="2"/><line class="scroll-rod" x1="${b.x+1}" y1="${b.y-1.5}" x2="${b.x+1}" y2="${b.y+25.5}"/><line class="scroll-rod" x1="${b.x+w-1}" y1="${b.y-1.5}" x2="${b.x+w-1}" y2="${b.y+25.5}"/>`;
  const nodeIco=`<use class="node-ico" href="#ico-${isDone?'check':KIND_ICO[q.kind]}" x="${b.x+7}" y="${b.y+5.5}" width="13" height="13"/>`;
  ns.push(`<g role="button" tabindex="0" data-pick="${q.id}" class="qnode k-${q.kind} ${selected===q.id?'picked':''} ${guest?'guest':''} ${isDone?'done':''} ${selected&&q.id!==selected&&!nearIds.has(q.id)?'unrelated':''}" aria-label="${q.kind}：${q.name}${isDone?'（已完成）':''}${guest?'，跨类关联':''}"><title>${q.kind} · ${q.name} · ${esc(anchor(q)[1])}</title><path class="lead" d="M${x} ${y}L${tx} ${ty}"/>${halo}<g fill="${c}" stroke="#121619" stroke-width="1.6">${mark}</g>${plate}${nodeIco}<text x="${b.x+23}" y="${b.y+16}">${name}</text></g>`);
 };
 for(const q of baseQs)renderNode(q,false);
 for(const q of guestQs){const [x,y]=mapPoint(guestAnchor(q)[0]);pts.set(q.id,[sx(x),sy(y)]);renderNode(q,true)}
 $('labels').innerHTML=ns.join('');
 const lines=[];
 if(selected){
  for(const {i} of near){
   const [a,b,type,badge,why]=LINKS[i],A=boxes.get(a),B=boxes.get(b);if(!A||!B)continue;
   const ax=A.x+A.w/2,ay=A.y+A.h/2,bx=B.x+B.w/2,by=B.y+B.h/2,dx=bx-ax,dy=by-ay;
   const crop=(w,h)=>Math.min(w/2/(Math.abs(dx)||.01),h/2/(Math.abs(dy)||.01));
   const u=crop(A.w,A.h),v=crop(B.w,B.h);
   const start=[ax+dx*u,ay+dy*u],end=[bx-dx*v,by-dy*v];
   const meta=LINK_META[type],activeCls=model.edge===i?'active':'';
   if(type==='main'){
    const mx=(start[0]+end[0])/2,my=(start[1]+end[1])/2-8;
    lines.push(`<g class="wire wire-main"><path class="visible" d="M${start} Q${mx},${my} ${end}" marker-end="${meta.marker}"/></g>`);
    continue;
   }
   const hasIco=Boolean(meta.box&&meta.ico);
   const lw=Math.ceil(textWidth(badge,11))+(meta.box?(hasIco?26:14):6),lh=20;
   const k=(i%3-1)*14,mx=(start[0]+end[0])/2,my=(start[1]+end[1])/2+k;
   const lb=place(mx,my,lw,lh,taken,true),lx=lb.x+lb.w/2,ly=lb.y+lh/2;
   const path=`M${start} Q${(start[0]+lx)/2},${ly} ${lx},${ly} T${end}`;
   const badgeEl=meta.box
    ?`<rect class="badge-bg" x="${lb.x}" y="${lb.y}" width="${lw}" height="${lh}" rx="${meta.rx}"/>${hasIco?`<use class="wire-ico" href="#ico-${meta.ico}" x="${lb.x+6}" y="${lb.y+4}" width="12" height="12"/><text x="${lb.x+21}" y="${ly+3.8}">${esc(badge)}</text>`:`<text x="${lx}" y="${ly+3.8}" text-anchor="middle">${esc(badge)}</text>`}`
    :`<text x="${lx}" y="${ly+3.8}" text-anchor="middle">${esc(badge)}</text>`;
   lines.push(`<g tabindex="0" role="button" class="wire wire-${type} ${activeCls}" data-edge="${i}" aria-label="${meta.name}：${esc(badge)}，${esc(why)}"><title>${meta.name} · ${esc(badge)}：${esc(why)}</title><path class="line-hit" d="${path}"/><path class="visible" d="${path}" ${meta.marker?`marker-end="${meta.marker}"`:''}/>${badgeEl}</g>`);
  }
 }else if(model.kind==='主线'){
  for(let i=1;i<9;i++){const A=pts.get('m'+i),B=pts.get('m'+(i+1));if(A&&B)lines.push(`<path d="M${A}L${B}" stroke="rgba(207,169,104,.38)" stroke-width="1.2" fill="none"/>`)}
 }
 $('lines').innerHTML=lines.join('');
 if(model.spot&&marks[model.spot.id]){
  const [wx,wy]=mapPoint(model.spot.id),x=sx(wx),y=sy(wy);
  const tag=model.spot.label,tw=Math.ceil(textWidth(tag,11.5))+28,tx=clamp(x-tw/2,6,Math.max(6,size.w-tw-6)),ty=Math.max(6,y-36);
  $('spot').innerHTML=`<circle class="spot-ring" cx="${x}" cy="${y}" r="8"/><circle class="spot-dot" cx="${x}" cy="${y}" r="5.5"/><rect class="spot-tag" x="${tx}" y="${ty}" width="${tw}" height="22" rx="11"/><use class="spot-ico" href="#ico-pin" x="${tx+7}" y="${ty+4.5}" width="13" height="13"/><text class="spot-text" x="${tx+23}" y="${ty+15}">${esc(tag)}</text>`;
 }else{$('spot').innerHTML=''}
 $('plus').disabled=cam.k>=maxZoom()-1e-4;$('minus').disabled=cam.k<=minZoom()+1e-4;
 if(restoreAttr&&document.activeElement!==document.body){const next=$('map').querySelector(`[${restoreAttr.name}="${restoreAttr.value}"]`);if(next)next.focus({preventScroll:true})}
}
function update(){document.querySelectorAll('#filters button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===model.kind)));renderPopup();draw()}
function pick(id){
 if(model.picked===id&&model.open&&model.edge===-1){clear();return}
 const q=byId.get(id),here=anchor(q)[0];model.picked=id;model.open=true;model.edge=-1;model.pin=here;model.spot=null;$('popup').classList.remove('expanded');update();
}
function clear(){model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;$('popup').classList.remove('expanded');update()}
function focusSpot(pinId,label,ownerId,moveAnchor=false){
 model.picked=ownerId;model.edge=-1;model.region=marks[pinId][0];
 if(moveAnchor)model.pin=pinId;
 model.spot={id:pinId,label,quest:ownerId};
 if(isModal())model.open=false;
 if(small())$('popup').classList.remove('expanded');
 const [x,y]=mapPoint(pinId);fit([x-110,y-90,x+110,y+90],maxZoom());update();
}
function toggleDone(id){if(done.has(id))done.delete(id);else done.add(id);saveDone();update()}
const section=(name,html)=>`<section><h3>${name}</h3>${html}</section>`;
function dialog(title,html){$('content').innerHTML=`<h2 id="dialogtitle">${esc(title)}</h2>${html}`;$('detail').style.setProperty('--panel',Math.max(180,size.h-44)+'px');if(!$('detail').open)$('detail').showModal();$('detail').scrollTop=0;$('close').focus()}
function notes(){dialog('图例',`${section('任务类型',`<div class="legend-grid"><div class="legend-row"><span class="f-kind k-主线">${ico('main')}主线</span>主线剧情，按章节推进</div><div class="legend-row"><span class="f-kind k-迷局">${ico('mystery')}迷局</span>紫色支线与解谜，部分影响结局</div><div class="legend-row"><span class="f-kind k-异闻">${ico('tale')}异闻</span>卷轴传闻与人物委托</div></div>`)}${section('图标说明',`<div class="legend-grid"><div class="legend-row"><span class="lg-pill lg-item">${ico('item')}道具</span>关键道具与钥匙</div><div class="legend-row"><span class="lg-pill lg-mat">${ico('mat')}材料</span>收集或修复材料</div><div class="legend-row"><span class="f-kind t-clue">${ico('clue')}线索</span>文书与线索</div><div class="legend-row"><span class="lg-pill lg-path">${ico('path')}通路</span>乘船、雾门与通道</div><div class="legend-row"><span class="lg-pill lg-story">剧情关联</span>仅剧情相关，不卡主线</div><div class="legend-row"><span class="lg-pill lg-end">${ico('end')}结局</span>影响最终战或结局</div></div>`)}${section('使用说明','点卡片里的地点按钮，可在地图上标出人物或道具位置；点右上角可勾选完成进度（自动保存在本地）。参考资料见目录中的 REFERENCES.md。')}`)}
function changeFilter(k){model.kind=k;model.picked=null;model.open=false;model.edge=-1;model.pin=0;model.spot=null;update()}
let skipClick=false;
document.addEventListener('click',e=>{if(e.target===$('scrim')){clear();return}const b=e.target.closest('[data-pick],[data-edge],[data-r],[data-k],[data-locate],[data-spot],[data-done],button');if(skipClick)return;if(!b){if(e.target.closest('#map'))clear();return}const d=b.dataset;
 if(d.pick){pick(d.pick);return}
 if(d.edge!==undefined){model.edge=+d.edge;update();return}
 if(d.r){seekRegion(+d.r);return}
 if(d.k){changeFilter(d.k);return}
 if(d.done){toggleDone(d.done);return}
 if(d.spot){focusSpot(+d.spot,d.slabel,d.owner,false);return}
 if(d.locate){focusSpot(+d.locate,d.slabel||pinNames.get(+d.locate)||'',d.owner,true);return}
 switch(b.id){case 'home':home();break;case 'clear':clear();break;case 'reopen':model.open=true;update();break;case 'clearspot':model.spot=null;renderPinbar();draw();break;case 'grab':$('popup').classList.toggle('expanded');break;case 'plus':zoom(1.32);break;case 'minus':zoom(1/1.32);break;case 'notes':notes();break;case 'close':$('detail').close();break}});
let sheetY=null;
$('popup').addEventListener('pointerdown',e=>{if(e.target.closest('#grab')){sheetY=e.clientY}});
window.addEventListener('pointerup',e=>{if(sheetY===null)return;const dy=e.clientY-sheetY;sheetY=null;if(dy>48){if($('popup').classList.contains('expanded'))$('popup').classList.remove('expanded');else clear()}else if(dy<-36)$('popup').classList.add('expanded')});
$('detail').addEventListener('click',e=>{if(e.target===$('detail')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('detail').close()}});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&model.open&&!$('detail').open){e.preventDefault();clear()}});
$('map').addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('[role="button"]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}if(!['+','=','-','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','Escape'].includes(e.key))return;e.preventDefault();if(e.key==='Escape')clear();else if(e.key==='Home')home();else if('+=-'.includes(e.key))zoom(e.key==='-'?.8:1.25);else{cam.cx+=({ArrowLeft:-55,ArrowRight:55}[e.key]||0)/cam.k;cam.cy+=({ArrowUp:-55,ArrowDown:55}[e.key]||0)/cam.k;draw()}});
const map=$('map'),fingers=new Map();let baseline,raf=0;
function gesture(){const a=[...fingers.values()],b=a[1]||a[0];return {x:(a[0].x+b.x)/2,y:(a[0].y+b.y)/2,d:Math.hypot(a[0].x-b.x,a[0].y-b.y)}}
function start(){baseline={...gesture(),...cam};}
function fastCamera(){const f=cam.k/baseline.k;const x=size.w/2*(1-f)+(baseline.cx-cam.cx)*cam.k,y=size.h/2*(1-f)+(baseline.cy-cam.cy)*cam.k;$('terrain').setAttribute('transform',`translate(${sx(0)} ${sy(0)}) scale(${cam.k})`);$('ink').setAttribute('transform',`translate(${x} ${y}) scale(${f})`)}
map.onpointerdown=e=>{if(e.button!==0)return;if(fingers.size){cancelAnimationFrame(raf);draw()}const rect=map.getBoundingClientRect();fingers.set(e.pointerId,{x:e.clientX-rect.left,y:e.clientY-rect.top});start();if(fingers.size===2)skipClick=true};
map.onpointermove=e=>{if(!fingers.has(e.pointerId))return;const r=map.getBoundingClientRect();fingers.set(e.pointerId,{x:e.clientX-r.left,y:e.clientY-r.top});const g=gesture();if(!skipClick&&fingers.size===1&&Math.hypot(g.x-baseline.x,g.y-baseline.y)<4)return;skipClick=true;map.setPointerCapture(e.pointerId);cam.k=clamp(baseline.k*(baseline.d>1&&g.d>1?g.d/baseline.d:1),minZoom(),maxZoom());cam.cx=baseline.cx+(baseline.x-size.w/2)/baseline.k-(g.x-size.w/2)/cam.k;cam.cy=baseline.cy+(baseline.y-size.h/2)/baseline.k-(g.y-size.h/2)/cam.k;cancelAnimationFrame(raf);raf=requestAnimationFrame(fastCamera)};
function end(e){if(!fingers.delete(e.pointerId))return;cancelAnimationFrame(raf);if(skipClick)draw();if(fingers.size)start();else setTimeout(()=>skipClick=false,0)}
window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);map.addEventListener('wheel',e=>{e.preventDefault();const r=map.getBoundingClientRect();zoom(Math.exp(-clamp(e.deltaY,-150,150)*.002),e.clientX-r.left,e.clientY-r.top)},{passive:false});
function layout(){const h=window.self===window.top?innerHeight:(innerWidth<650?685:720);$('atlas').style.setProperty('--screen',h+'px');const r=$('atlas').getBoundingClientRect();size.w=r.width;size.h=r.height;fit(FULL_BOUNDS);update()}
formTerrain();layout();window.addEventListener('resize',layout);
