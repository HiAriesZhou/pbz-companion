/* 江湖手札模块：真结局与五龙柱追踪、三大不可逆截断点核对、八区进度总览与进度备份迁移。 */
'use strict';
window.PBZOverview = (() => {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  const REGION_ORDER = [251, 252, 253, 254, 255, 256, 257, 258];
  const PILLAR_ORDER = ['c-blood-912315', 'c-blood-912484', 'c-blood-913637', 'c-blood-913615', 'c-xm-pillar'];
  const GUARDRAIL_KIND = { deadline: '时限', choice: '初战·抉择', order: '顺序', prep: '前置准备' };
  const STAGE_SHORT = ['第一阶段', '第二阶段', '第三阶段'];
  // 已过关口 = 最后一个已勾选锚点主线之前的全部关口；只看锚点，避免漏勾前一章时误判。
  function gateState(done) {
    let index = 0;
    CHECKPOINTS.forEach((cp, i) => { if (done.has(cp.anchorQuest)) index = i + 1; });
    const byQuest = new Map();
    CHECKPOINTS.forEach((cp, i) => {
      for (const id of cp.quests) {
        if (done.has(id)) continue;
        byQuest.set(id, { state: i < index ? 'missed' : i === index ? 'now' : 'later', gate: cp });
      }
    });
    return { index, gate: CHECKPOINTS[index] || null, byQuest };
  }

  let ctx = null;
  let modalEl = null;
  let bodyEl = null;
  let tab = 'ending'; // 'guardrails' | 'ending' | 'regions' | 'backup'
  let userPickedTab = false;
  let revealedPhases = new Set();
  let lastFocus = null;
  let backupDraft = '';
  let backupNotice = null; // { ok: boolean, text: string }
  let resetArmed = false;
  let resetTimer = 0;
  let slotNameDraft = '';
  let slotTagDraft = '标准周目';
  let editingSlotId = null;
  let editNameDraft = '';
  let editTagDraft = '标准周目';
  let deleteArmedId = null;
  let deleteTimer = 0;
  let slotNotice = null; // { ok: boolean, text: string }
  let syncNotice = null; // { ok: boolean, text: string }
  let incomingSync = null; // decoded PBZProgress.decodeShareToken payload

  const isSpoilerFree = () => Boolean(ctx?.isSpoilerFree?.());
  const isFutureRegion = (region, gateIndex) => (gateIndex === 0 ? region >= 253 : gateIndex === 1 ? region >= 258 : false);

  function backtrackInfo(questId) {
    const incoming = [];
    const outgoing = [];
    for (let i = 0; i < LINKS.length; i++) {
      const [from, to, type, badge, why, role] = LINKS[i];
      if (role !== 'prereq') continue;
      if (to === questId) incoming.push({ index: i, from, to, type, badge, why });
      if (from === questId) outgoing.push({ index: i, from, to, type, badge, why });
    }
    return { incoming, outgoing };
  }

  function hasBacktrackLinks(questId) {
    for (let i = 0; i < LINKS.length; i++) {
      const [from, to, , , , role] = LINKS[i];
      if (role === 'prereq' && (from === questId || to === questId)) return true;
    }
    return false;
  }

  function unlockedByQuest(questId, doneSet, opts = {}) {
    const map = opts.byId || ctx?.byId;
    if (!map) return [];
    const safe = Boolean(opts.safe);
    const futureCheck = opts.isFutureQuest || ctx?.isFutureQuest;
    const seen = new Set();
    const list = [];
    for (const edge of backtrackInfo(questId).outgoing) {
      if (seen.has(edge.to) || doneSet.has(edge.to)) continue;
      const target = map.get(edge.to);
      if (!target) continue;
      if (safe && futureCheck?.(target)) continue;
      seen.add(edge.to);
      list.push({ edge, quest: target });
    }
    return list;
  }

  function backtrackReady(doneSet, opts = {}) {
    const list = opts.quests || ctx?.quests || [];
    const safe = Boolean(opts.safe);
    const futureCheck = opts.isFutureQuest || ctx?.isFutureQuest;
    const ready = [];
    for (const q of list) {
      if (doneSet.has(q.id)) continue;
      if (safe && futureCheck?.(q)) continue;
      const { incoming } = backtrackInfo(q.id);
      if (!incoming.length) continue;
      const met = incoming.filter(e => doneSet.has(e.from));
      if (!met.length) continue;
      const pending = incoming.filter(e => !doneSet.has(e.from));
      ready.push({ quest: q, met, pending, allReady: pending.length === 0 });
    }
    ready.sort((a, b) => Number(b.allReady) - Number(a.allReady));
    return ready;
  }

  function backtrackRegion(edge, target, { safe = false, gateIndex = 2 } = {}) {
    const scenePin = edge && SCENES[`${edge.from}:${edge.to}`];
    const fallbackPin = target.pins[0][0];
    const pin = scenePin && ctx.marks[scenePin] && !(safe && isFutureRegion(ctx.marks[scenePin][0], gateIndex))
      ? scenePin
      : fallbackPin;
    return ctx.regions[ctx.marks[pin][0]] || '';
  }

  function renderBacktrackSection() {
    const safe = isSpoilerFree();
    const gs = gateState(ctx.done);
    const items = backtrackReady(ctx.done, { safe, isFutureQuest: ctx.isFutureQuest });
    if (!items.length) return '';
    const rows = items.map(({ quest: q, met, pending, allReady }) => {
      const latestMet = met[met.length - 1];
      const rName = backtrackRegion(latestMet, q, { safe, gateIndex: gs.index });
      const metNames = met.map(e => `《${ctx.byId.get(e.from)?.name || e.from}》`).join('、');
      const visiblePending = [];
      let hiddenPending = 0;
      for (const e of pending) {
        const fq = ctx.byId.get(e.from);
        if (safe && fq && ctx.isFutureQuest?.(fq)) hiddenPending++;
        else visiblePending.push(`《${fq?.name || e.from}》`);
      }
      const pendingParts = [...visiblePending, ...(hiddenPending ? [`${hiddenPending} 项后续阶段前置`] : [])];
      const pendingNote = pendingParts.length ? `；另需先完成${pendingParts.join('、')}` : '';
      const detail = met.length === 1
        ? `（${latestMet.badge}）：${latestMet.why}`
        : `：${met.map(e => e.badge).join('、')}`;
      const sub = safe
        ? `前置${metNames}已完成，现在可回溯处理${allReady ? '此任务' : '已解锁进度'}${pendingNote}。`
        : `已由${metNames}解锁${detail}${pendingNote}`;
      return `<div class="ov-row ov-bt-row">
        <button type="button" class="ov-chk" data-ov-quest="${esc(q.id)}" aria-pressed="false" aria-label="标记完成 ${esc(q.name)}"></button>
        <div class="ov-row-main">
          <div class="ov-row-top">
            <span class="ov-bt-pill ${allReady ? 'ready' : 'partial'}">${allReady ? '可回溯' : '部分解锁'}</span>
            <span class="ov-row-name">《${esc(q.name)}》</span>
            <span class="ov-row-tag">${esc(rName)}</span>
          </div>
          <span class="ov-row-sub">${esc(sub)}</span>
        </div>
        <button type="button" class="ov-loc" data-ov-jump-quest="${esc(q.id)}" title="在地图定位">${ico('pin')}定位</button>
      </div>`;
    }).join('');
    return `<section class="ov-sec ov-bt">
      <div class="ov-sec-head">
        <div>
          <h3>已解锁 · 可回溯处理</h3>
          <p class="ov-sec-desc">前置节点已勾完，这些先前受阻或后续开启的支线现在可以前往处理。</p>
        </div>
        <span class="ov-count ok">${items.length}</span>
      </div>
      <div class="ov-list">${rows}</div>
    </section>`;
  }

  function isOpen() {
    return Boolean(modalEl && !modalEl.hidden);
  }

  function getPillars() {
    const byCid = new Map(ctx.collectibles.filter(c => c.questId === 'blood').map(c => [c.id, c]));
    return PILLAR_ORDER.map(id => byCid.get(id)).filter(Boolean);
  }

  function endingStatus() {
    const lakeDone = ctx.done.has('lake');
    const pillars = getPillars();
    const pillarGot = pillars.filter(p => ctx.clDone.has(p.id)).length;
    const bloodQuestDone = ctx.done.has('blood');
    const fiveWins = pillarGot === pillars.length && pillars.length > 0;
    const safe = isSpoilerFree();
    let code, title, tone, summary;
    if (!lakeDone) {
      code = 'annihilation';
      tone = 'tone-warn';
      title = safe ? `隐藏结局条件：核心迷局未完成 · 试炼柱 ${pillarGot}/${pillars.length}` : '当前走向：湮灭';
      summary = safe
        ? '在终章越过雾门前，完成核心迷局《湖心秘密》并将全部 5 处试炼柱挑战获胜，即可解锁完整隐藏结局（防剧透模式已隐去结局名与对手名）。'
        : '尚未完成《湖心秘密》，终战将止步梦华圣母。完成《湖心秘密》可进入「龙吟」，再集齐五龙柱五胜解锁真结局「决战」。';
    } else if (!fiveWins) {
      code = 'dragon-roar';
      tone = 'tone-mid';
      title = safe ? `隐藏结局条件：核心迷局已完成 · 试炼柱 ${pillarGot}/${pillars.length}` : '当前走向：龙吟';
      summary = safe
        ? `核心迷局已完成，五处试炼柱已记录 ${pillarGot}/${pillars.length} 胜${bloodQuestDone ? '（请确认 5 处均已挑战获胜）' : ''}。在终章雾门前补齐剩余试炼即可解锁完整隐藏结局。`
        : `已完成《湖心秘密》，五龙柱已记录 ${pillarGot}/${pillars.length} 胜${bloodQuestDone ? '（你已勾选《血脉觉醒》任务，请确认五根龙柱均已获胜）' : ''}。补齐剩余龙柱即可迎战左殇：真龙之躯。`;
    } else {
      code = 'true-end';
      tone = 'tone-ok';
      title = safe ? '已达成全部隐藏结局前置条件' : '已达成真结局条件：决战（真龙之躯）';
      summary = safe
        ? '核心迷局与 5 处试炼柱均已完成，在终章越过雾门后即可进入完整隐藏结局。'
        : '《湖心秘密》已完成且五处龙柱全胜，在断魂山「最后的挽回之地」越过雾门后即可进入左殇：真龙之躯终战。';
    }
    return { code, title, tone, summary, lakeDone, pillars, pillarGot, bloodQuestDone, fiveWins };
  }

  function renderGuardrailsTab() {
    const gs = gateState(ctx.done);
    const safe = isSpoilerFree();
    const shieldAct = safe
      ? `<span class="ov-gr-shield-on">${ico('shield')}全站防剧透已开启</span>`
      : `<button type="button" class="ov-mini-btn" data-ov-spoiler>${ico('shield')}同步开启地图防剧透</button>`;

    const stageBanner = gs.gate
      ? `<section class="ov-gate-now" data-gate-index="${gs.index}">
          <div class="ov-gate-text">
            <strong>当前所处：${esc(gs.gate.safeTitle)}</strong>
            <span>通过本阶段前先核对下方未勾红线；推过后点右侧按钮自动解锁下一阶段。</span>
          </div>
          <button type="button" class="ov-mini-btn" data-ov-quest="${esc(gs.gate.anchorQuest)}" aria-pressed="false">标记${esc(STAGE_SHORT[gs.index] || gs.gate.short)}已过</button>
        </section>`
      : '<section class="ov-gate-now done" data-gate-index="done"><div class="ov-gate-text"><strong>三个阶段均已通过</strong><span>可在下方各阶段卡片右侧取消勾选以回退所处阶段。</span></div></section>';

    const sections = CHECKPOINTS.map((cp, phase) => {
      const items = GUARDRAILS.filter(g => g.phase === phase);
      const finished = items.filter(g => ctx.done.has(g.questId)).length;
      const allDone = finished === items.length && items.length > 0;
      const phaseState = phase < gs.index ? 'passed' : phase === gs.index ? 'current' : 'ahead';
      const phaseText = { passed: '已通过', current: '当前阶段', ahead: '尚未到达' }[phaseState];
      const anchorDone = ctx.done.has(cp.anchorQuest);
      const locked = phase > gs.index && !revealedPhases.has(phase);
      const undoBtn = anchorDone
        ? `<button type="button" class="ov-mini-btn on" data-ov-quest="${esc(cp.anchorQuest)}" aria-pressed="true" title="取消标记${esc(STAGE_SHORT[phase] || cp.short)}已过">✓ 已过${esc(STAGE_SHORT[phase] || cp.short)}</button>`
        : '';
      const hideBtn = phase > gs.index && !locked
        ? `<button type="button" class="ov-mini-btn" data-ov-hide-phase="${phase}">折叠防剧透</button>`
        : '';

      const body = locked
        ? `<div class="ov-spoiler-veil">
            <div class="ov-spoiler-veil-copy">${ico('shield')}<span>尚未到达此阶段 · 含 <b>${items.length}</b> 条无剧透防错过红线（默认折叠以免提前透露后续区域）</span></div>
            <button type="button" class="ov-mini-btn" data-ov-reveal-phase="${phase}">提前展开查看</button>
          </div>`
        : `<div class="ov-list">
            ${items.map(g => {
              const q = ctx.byId.get(g.questId);
              if (!q) return '';
              const checked = ctx.done.has(g.questId);
              const missed = phase < gs.index && !checked;
              const rName = ctx.regions[g.region] || '';
              return `<div class="ov-row ov-gr-row ${checked ? 'done' : ''}${missed ? ' missed' : ''}">
                <button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-quest="${esc(g.questId)}" aria-pressed="${checked}" aria-label="${checked ? '取消完成' : '标记完成'} ${esc(q.name)}">${checked ? '✓' : ''}</button>
                <div class="ov-row-main">
                  <div class="ov-row-top">
                    <span class="ov-gr-kind gr-${esc(g.kind)}">${GUARDRAIL_KIND[g.kind]}</span>
                    <span class="ov-row-name">《${esc(q.name)}》</span>
                    <span class="ov-row-tag">${esc(rName)}</span>
                  </div>
                  <div class="ov-gr-when"><b>节点：</b>${esc(g.when)}</div>
                  <div class="ov-gr-rule"><b>红线：</b>${esc(g.rule)}</div>
                  <div class="ov-gr-risk"><b>影响：</b>${esc(g.risk)}</div>
                </div>
                <button type="button" class="ov-loc" data-ov-jump-quest="${esc(g.questId)}" title="在地图定位">${ico('pin')}定位</button>
              </div>`;
            }).join('')}
          </div>`;

      return `<section class="ov-sec ov-cp ${allDone ? 'all-done' : ''} cp-${phaseState}" data-gr-phase="${phase}">
        <div class="ov-sec-head">
          <div>
            <h3>${esc(cp.safeTitle)}<span class="ov-cp-phase">${phaseText}</span></h3>
            <p class="ov-sec-desc">${esc(cp.safeDesc)}</p>
          </div>
          <span class="ov-cp-acts">${hideBtn}${undoBtn}<span class="ov-count ${allDone ? 'ok' : ''}">${finished}/${items.length}</span></span>
        </div>
        ${body}
      </section>`;
    }).join('');

    return `
      <section class="ov-gr-intro">
        <div class="ov-gr-intro-copy">
          <strong>无剧透防错过清单</strong>
          <span>只提示「在做什么之前，先做什么 / 别做什么」与错过后果，不剧透剧情、Boss 真名与结局内容；未到阶段默认折叠。</span>
        </div>
        ${shieldAct}
      </section>
      ${stageBanner}
      ${renderBacktrackSection()}
      ${sections}
    `;
  }

  function renderEndingTab() {
    const st = endingStatus();
    const gs = gateState(ctx.done);
    const safe = isSpoilerFree();
    const lakeQ = ctx.byId.get('lake');
    const bloodQ = ctx.byId.get('blood');
    const grByQuest = new Map();
    const grByPhaseQuest = new Map();
    for (const g of GUARDRAILS) {
      if (!grByQuest.has(g.questId)) grByQuest.set(g.questId, g);
      const pk = `${g.phase}:${g.questId}`;
      if (!grByPhaseQuest.has(pk)) grByPhaseQuest.set(pk, g);
    }

    const pillarRows = st.pillars.map((p, idx) => {
      const checked = ctx.clDone.has(p.id);
      const hiddenLater = safe && isFutureRegion(p.region, gs.index) && !checked;
      const rName = hiddenLater ? '后续区域' : (ctx.regions[p.region] || '');
      const title = hiddenLater ? `试炼柱 #${idx + 1}（尚未到达）` : p.name;
      const hint = safe ? '仅发现不算完成，须挑战并击败对手（防剧透模式已隐藏详情）。' : p.hint;
      return `<div class="ov-row ${checked ? 'done' : ''}">
        <button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-collect="${esc(p.id)}" aria-pressed="${checked}" aria-label="${checked ? '取消勾选' : '勾选'} ${esc(title)}">${checked ? '✓' : ''}</button>
        <div class="ov-row-main">
          <div class="ov-row-top">
            <span class="ov-row-name">${esc(title)}</span>
            <span class="ov-row-tag">${esc(rName)}</span>
          </div>
          <span class="ov-row-sub">${esc(hint)}</span>
        </div>
        ${hiddenLater ? '' : `<button type="button" class="ov-loc" data-ov-jump-collect="${esc(p.id)}" title="在全收集视图定位">${ico('pin')}定位</button>`}
      </div>`;
    }).join('');

    const anchorQ = gs.gate && ctx.byId.get(gs.gate.anchorQuest);
    const gateNote = gs.gate
      ? `<section class="ov-gate-now" data-gate-index="${gs.index}">
          <div class="ov-gate-text">
            <strong>当前关口：${esc(safe ? gs.gate.safeTitle : gs.gate.title)}</strong>
            <span>${safe ? '按当前阶段推导。地图上红点为当前必清，黄圈为后续关口。' : `依据：主线《${esc(anchorQ?.name || gs.gate.anchorQuest)}》尚未勾选。地图上红点为当前必清，黄圈为后续关口。`}</span>
          </div>
          <button type="button" class="ov-mini-btn" data-ov-quest="${esc(gs.gate.anchorQuest)}" aria-pressed="false">${safe ? `标记${esc(STAGE_SHORT[gs.index] || gs.gate.short)}已过` : `标记《${esc(anchorQ?.name || gs.gate.anchorQuest)}》已完成`}</button>
        </section>`
      : '<section class="ov-gate-now done" data-gate-index="done"><div class="ov-gate-text"><strong>三道关口均已通过</strong><span>未勾选的关口任务已标为「可能已关闭」。可在下方已通过关口取消勾选对应主线。</span></div></section>';

    const cpCards = CHECKPOINTS.map((cp, cpIndex) => {
      const items = cp.quests.map(id => ctx.byId.get(id)).filter(Boolean);
      const finished = items.filter(q => ctx.done.has(q.id)).length;
      const allDone = finished === items.length && items.length > 0;
      const phase = cpIndex < gs.index ? 'passed' : cpIndex === gs.index ? 'current' : 'ahead';
      const phaseText = { passed: '已通过', current: '当前关口', ahead: '尚未到达' }[phase];
      const cpAnchor = ctx.byId.get(cp.anchorQuest);
      const anchorDone = ctx.done.has(cp.anchorQuest);
      const locked = safe && cpIndex > gs.index && !revealedPhases.has(cpIndex);
      const undoBtn = anchorDone
        ? `<button type="button" class="ov-mini-btn on" data-ov-quest="${esc(cp.anchorQuest)}" aria-pressed="true" title="取消勾选主线">${safe ? `✓ 已过${esc(STAGE_SHORT[cpIndex] || cp.short)}` : `✓ 《${esc(cpAnchor?.name || cp.anchorQuest)}》`}</button>`
        : '';
      const hideBtn = safe && cpIndex > gs.index && !locked
        ? `<button type="button" class="ov-mini-btn" data-ov-hide-phase="${cpIndex}">折叠</button>`
        : '';
      const body = locked
        ? `<div class="ov-spoiler-veil">
            <div class="ov-spoiler-veil-copy">${ico('shield')}<span>防剧透模式已折叠尚未到达的关口清单（含 <b>${items.length}</b> 项任务）</span></div>
            <button type="button" class="ov-mini-btn" data-ov-reveal-phase="${cpIndex}">提前展开查看</button>
          </div>`
        : `<div class="ov-list">
          ${items.map(q => {
            const checked = ctx.done.has(q.id);
            const rName = ctx.regions[ctx.marks[q.pins[0][0]][0]] || '';
            const missed = gs.byQuest.get(q.id)?.state === 'missed';
            const gr = grByPhaseQuest.get(`${cpIndex}:${q.id}`) || grByQuest.get(q.id);
            const rawTip = safe ? (gr ? gr.rule : '本阶段截止前完成，避免后续关闭。') : (q.warning || q.intro);
            const tip = (missed ? '关口已过，可能已关闭。' : '') + rawTip;
            return `<div class="ov-row ${checked ? 'done' : ''}${missed ? ' missed' : ''}">
              <button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-quest="${esc(q.id)}" aria-pressed="${checked}" aria-label="${checked ? '取消完成' : '标记完成'} ${esc(q.name)}">${checked ? '✓' : ''}</button>
              <div class="ov-row-main">
                <div class="ov-row-top">
                  <span class="f-kind k-${esc(q.kind)}">${esc(q.kind)}</span>
                  <span class="ov-row-name">${esc(q.name)}</span>
                  <span class="ov-row-tag">${esc(rName)}</span>
                </div>
                <span class="ov-row-sub">${esc(tip)}</span>
              </div>
              <button type="button" class="ov-loc" data-ov-jump-quest="${esc(q.id)}" title="定位任务">${ico('pin')}定位</button>
            </div>`;
          }).join('')}
        </div>`;
      return `<section class="ov-sec ov-cp ${allDone ? 'all-done' : ''} cp-${phase}">
        <div class="ov-sec-head">
          <div>
            <h3>${esc(safe ? cp.safeTitle : cp.title)}<span class="ov-cp-phase">${phaseText}</span></h3>
            <p class="ov-sec-desc">${esc(safe ? cp.safeDesc : cp.desc)}</p>
          </div>
          <span class="ov-cp-acts">${hideBtn}${undoBtn}<span class="ov-count ${allDone ? 'ok' : ''}">${finished}/${items.length}</span></span>
        </div>
        ${body}
      </section>`;
    }).join('');

    return `
      <section class="ov-banner ${st.tone}">
        <div class="ov-banner-head">
          <span class="f-kind t-end">${ico(safe ? 'shield' : 'end')}${safe ? '隐藏结局进度（防剧透）' : '真结局推演'}</span>
          <strong>${esc(st.title)}</strong>
        </div>
        <p>${esc(st.summary)}</p>
        <p class="ov-footnote">${safe ? '注：结局分支在终章雾门前锁定；限时模式耗尽天数会触发特殊失败结局。' : '注：结局分支在断魂山与冷荼开战前锁定；六十六天模式耗尽天数为「饮恨」。'}</p>
      </section>

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>${safe ? '隐藏结局两项核心条件' : '真结局两项核心条件'}</h3>
            <p class="ov-sec-desc">勾选与主地图任务、全收集视图实时互通。</p>
          </div>
          <span class="ov-count ${(st.lakeDone && st.fiveWins) ? 'ok' : ''}">${(st.lakeDone ? 1 : 0) + (st.fiveWins ? 1 : 0)}/2</span>
        </div>
        <div class="ov-list">
          ${lakeQ ? `<div class="ov-row ${st.lakeDone ? 'done' : ''}">
            <button type="button" class="ov-chk ${st.lakeDone ? 'on' : ''}" data-ov-quest="lake" aria-pressed="${st.lakeDone}" aria-label="${st.lakeDone ? '取消完成' : '标记完成'} 湖心秘密">${st.lakeDone ? '✓' : ''}</button>
            <div class="ov-row-main">
              <div class="ov-row-top">
                <span class="f-kind k-迷局">迷局</span>
                <span class="ov-row-name">${safe ? '《湖心秘密》核心迷局' : '《湖心秘密》取得紫金之花'}</span>
                <span class="ov-row-tag">${safe && gs.index === 0 ? '中盘区域' : '梅谷湖'}</span>
              </div>
              <span class="ov-row-sub">${safe ? '中盘进入山庄前优先完成此迷局（防剧透模式已隐藏流程与Boss信息）。' : '六瓣萤火之花 → 四面具开护法四像镜 → 击败风雪刀客并装入阴阳双眼 → 回镜花水月找虚空取紫金之花。'}</span>
            </div>
            <button type="button" class="ov-loc" data-ov-jump-quest="lake">${ico('pin')}定位</button>
          </div>` : ''}
        </div>
        <div class="ov-subhead">
          <span>《血脉觉醒》五处试炼柱（${st.pillarGot}/${st.pillars.length} 胜）</span>
          <span class="ov-subhead-acts">
            ${bloodQ ? `<button type="button" class="ov-mini-btn ${st.bloodQuestDone ? 'on' : ''}" data-ov-quest="blood" aria-pressed="${st.bloodQuestDone}">${st.bloodQuestDone ? '✓ 任务已标完' : '标完《血脉觉醒》'}</button>` : ''}
            <button type="button" class="ov-mini-btn" data-ov-jump-quest="blood">${ico('pin')}看任务卡</button>
          </span>
        </div>
        <div class="ov-list">${pillarRows}</div>
      </section>

      ${gateNote}
      ${renderBacktrackSection()}
      ${cpCards}
    `;
  }

  function renderRegionsTab() {
    const qTotal = ctx.quests.length;
    const qDone = ctx.quests.filter(q => ctx.done.has(q.id)).length;
    const cTotal = ctx.collectibles.length;
    const cDone = ctx.collectibles.filter(c => ctx.clDone.has(c.id)).length;
    const srSteps = ctx.routes.flatMap(r => r.steps);
    const srTotal = srSteps.length;
    const srDone = srSteps.filter(s => ctx.srDone.has(s.id)).length;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

    const cards = REGION_ORDER.map(rId => {
      const rName = ctx.regions[rId] || String(rId);
      const rQuests = ctx.quests.filter(q => ctx.marks[q.pins[0][0]][0] === rId);
      const rQDone = rQuests.filter(q => ctx.done.has(q.id)).length;
      const rWarnLeft = rQuests.filter(q => q.warning && !ctx.done.has(q.id)).length;
      const rCollects = ctx.collectibles.filter(c => c.region === rId);
      const rCDone = rCollects.filter(c => ctx.clDone.has(c.id)).length;
      const qPct = pct(rQDone, rQuests.length);
      const cPct = pct(rCDone, rCollects.length);
      const active = ctx.getScope() === rId;
      return `<button type="button" class="ov-region-card ${active ? 'active' : ''}" data-ov-region="${rId}">
        <div class="ov-region-top">
          <strong>${esc(rName)}</strong>
          ${rWarnLeft ? `<span class="ov-warn-pill">${rWarnLeft} 项易错过未完</span>` : '<span class="ov-clear-pill">无剩余截断项</span>'}
        </div>
        <div class="ov-region-stat">
          <span>任务 <b>${rQDone}/${rQuests.length}</b></span>
          <span class="ov-bar"><i style="width:${qPct}%"></i></span>
        </div>
        <div class="ov-region-stat">
          <span>收集 <b>${rCDone}/${rCollects.length}</b></span>
          <span class="ov-bar cl"><i style="width:${cPct}%"></i></span>
        </div>
      </button>`;
    }).join('');

    return `
      <div class="ov-kpis">
        <button type="button" class="ov-kpi" data-ov-mode="quest">
          <span class="ov-kpi-label">江湖任务</span>
          <strong class="ov-kpi-val">${qDone}<em>/${qTotal}</em></strong>
          <span class="ov-bar"><i style="width:${pct(qDone, qTotal)}%"></i></span>
        </button>
        <button type="button" class="ov-kpi" data-ov-mode="collect">
          <span class="ov-kpi-label">全图收集</span>
          <strong class="ov-kpi-val">${cDone}<em>/${cTotal}</em></strong>
          <span class="ov-bar cl"><i style="width:${pct(cDone, cTotal)}%"></i></span>
        </button>
        <button type="button" class="ov-kpi" data-ov-mode="speedrun">
          <span class="ov-kpi-label">速通节点</span>
          <strong class="ov-kpi-val">${srDone}<em>/${srTotal}</em></strong>
          <span class="ov-bar sr"><i style="width:${pct(srDone, srTotal)}%"></i></span>
        </button>
      </div>
      <p class="ov-hint-line">按各任务首次接取地区归类；点击任意区域卡片立即跳转并聚焦地图。</p>
      <div class="ov-region-grid">${cards}</div>
    `;
  }

  function renderSlotsSection() {
    const info = PBZProgress.listSlots();
    const { slots, maxSlots, tags, totals } = info;
    const tagOptions = selected => tags.map(t => `<option value="${esc(t)}"${t === selected ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const rows = slots.map(s => {
      if (editingSlotId === s.id) {
        return `<div class="ov-slot editing ${s.active ? 'active' : ''}">
          <div class="ov-slot-edit">
            <input id="ov-slot-edit-name" class="ov-slot-input" type="text" maxlength="20" value="${esc(editNameDraft)}" placeholder="输入存档名称" aria-label="编辑存档名称">
            <select id="ov-slot-edit-tag" class="ov-slot-select" aria-label="编辑存档标签">${tagOptions(editTagDraft)}</select>
            <div class="ov-slot-acts">
              <button type="button" class="ov-mini-btn primary" data-ov-slot-save="${esc(s.id)}">保存</button>
              <button type="button" class="ov-mini-btn" data-ov-slot-cancel>取消</button>
            </div>
          </div>
        </div>`;
      }
      const statLine = `任务 ${s.counts.quest || 0}/${totals.quest || 0} · 收集 ${s.counts.collect || 0}/${totals.collect || 0} · 速通 ${s.counts.speedrun || 0}/${totals.speedrun || 0}${totals.achieve ? ` · 成就勾选 ${s.counts.achieve || 0}/${totals.achieve}` : ''}`;
      const switchBtn = s.active ? '' : `<button type="button" class="ov-mini-btn primary" data-ov-slot-switch="${esc(s.id)}">切换</button>`;
      const delBtn = slots.length > 1
        ? `<button type="button" class="ov-mini-btn danger ${deleteArmedId === s.id ? 'armed' : ''}" data-ov-slot-delete="${esc(s.id)}">${deleteArmedId === s.id ? '确认删除' : '删除'}</button>`
        : '';
      return `<div class="ov-slot ${s.active ? 'active' : ''}">
        <div class="ov-slot-main">
          <div class="ov-slot-top">
            <strong class="ov-slot-name">${esc(s.name)}</strong>
            ${s.tag ? `<span class="ov-slot-tag">${esc(s.tag)}</span>` : ''}
            ${s.active ? '<span class="ov-slot-active">使用中</span>' : ''}
          </div>
          <span class="ov-slot-meta">${esc(statLine)}</span>
        </div>
        <div class="ov-slot-acts">
          ${switchBtn}
          <button type="button" class="ov-mini-btn" data-ov-slot-edit="${esc(s.id)}">重命名</button>
          ${delBtn}
        </div>
      </div>`;
    }).join('');

    const createBlock = slots.length < maxSlots
      ? `<div class="ov-slot-create">
          <div class="ov-slot-fields">
            <input id="ov-slot-new-name" class="ov-slot-input" type="text" maxlength="20" value="${esc(slotNameDraft)}" placeholder="新存档名称（如：六十六天 / 真结局）" aria-label="新存档名称">
            <select id="ov-slot-new-tag" class="ov-slot-select" aria-label="新存档标签">${tagOptions(slotTagDraft)}</select>
          </div>
          <div class="ov-btn-row">
            <button type="button" class="ov-btn primary" data-ov-slot-create="blank">新建空白存档</button>
            <button type="button" class="ov-btn" data-ov-slot-create="clone">复制当前存档</button>
          </div>
        </div>`
      : `<p class="ov-hint-line">已达 ${maxSlots} 个存档上限；删除闲置槽位后可继续新建。</p>`;

    const slotNoticeHtml = slotNotice
      ? `<div class="ov-notice ${slotNotice.ok ? 'ok' : 'err'}" role="status">${esc(slotNotice.text)}</div>`
      : '';

    return `<section class="ov-sec ov-slots-sec">
      <div class="ov-sec-head">
        <div>
          <h3>多周目存档槽位</h3>
          <p class="ov-sec-desc">最多保存 ${maxSlots} 套独立进度，可分别记录一周目、六十六天挑战、真结局或全收集周目。</p>
        </div>
        <span class="ov-count">${slots.length}/${maxSlots}</span>
      </div>
      <div class="ov-slots">${rows}</div>
      ${createBlock}
      ${slotNoticeHtml}
    </section>`;
  }

  function isHttpOrigin() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  }

  function buildSyncUrl(token) {
    return isHttpOrigin() ? `${location.href.split('#')[0]}#sync=${token}` : token;
  }

  function renderQrSvg(text) {
    const QR = window.qrcodegen?.QrCode;
    if (!QR) return '<div class="ov-qr-fallback">离线二维码模块未加载</div>';
    try {
      const qr = QR.encodeText(text, QR.Ecc.MEDIUM);
      const size = qr.size;
      const qz = 4;
      const parts = [];
      for (let y = 0; y < size; y++) {
        let x = 0;
        while (x < size) {
          if (!qr.getModule(x, y)) { x++; continue; }
          let run = 1;
          while (x + run < size && qr.getModule(x + run, y)) run++;
          parts.push(`M${x + qz},${y + qz}h${run}v1h-${run}z`);
          x += run;
        }
      }
      const dim = size + qz * 2;
      return `<svg class="ov-qr-svg" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="跨设备同步二维码"><rect width="${dim}" height="${dim}" fill="#f7f3ea"/><path d="${parts.join('')}" fill="#121619" shape-rendering="crispEdges"/></svg>`;
    } catch {
      return '<div class="ov-qr-fallback">二维码生成失败，请复制同步链接</div>';
    }
  }

  function renderIncomingSyncBanner(active, slotInfo) {
    if (!incomingSync) return '';
    const c = incomingSync.counts;
    const fromName = incomingSync.slot?.name || '未命名存档';
    const fromTag = incomingSync.slot?.tag || '';
    const canNew = slotInfo.slots.length < slotInfo.maxSlots;
    return `<section class="ov-sec ov-sync-incoming" role="region" aria-label="检测到跨设备同步进度">
      <div class="ov-sec-head">
        <div>
          <h3>检测到跨设备同步进度</h3>
          <p class="ov-sec-desc">来自存档「${esc(fromName)}」${fromTag ? `（${esc(fromTag)}）` : ''}；请确认导入方式，未点击前不会改动本机数据。</p>
        </div>
        <span class="ov-count">${c.total} 项</span>
      </div>
      <div class="ov-snap-stats">
        <span>任务完成 <b>${c.quest || 0}</b></span>
        <span>流程步骤 <b>${c.qstep || 0}</b></span>
        <span>收集条目 <b>${c.collect || 0}</b></span>
        <span>速通步骤 <b>${c.speedrun || 0}</b></span>
        ${incomingSync.hasCompendium !== false ? `<span>成就勾选 <b>${c.achieve || 0}</b></span><span>资料库已阅 <b>${c.lore || 0}</b></span>` : ''}
      </div>
      <div class="ov-btn-row">
        ${canNew ? `<button type="button" class="ov-btn primary" data-ov-sync-apply="new">新建独立存档并导入</button>` : ''}
        <button type="button" class="ov-btn ${canNew ? '' : 'primary'}" data-ov-sync-apply="merge">合并到「${esc(active.name)}」</button>
        <button type="button" class="ov-btn" data-ov-sync-apply="replace">覆盖「${esc(active.name)}」</button>
        <button type="button" class="ov-btn" data-ov-sync-dismiss>暂不导入</button>
      </div>
    </section>`;
  }

  function renderSyncSection(active) {
    const info = PBZProgress.encodeShareToken();
    const hasHttp = isHttpOrigin();
    const qrPayload = buildSyncUrl(info.token);
    const syncNoticeHtml = syncNotice
      ? `<div class="ov-notice ${syncNotice.ok ? 'ok' : 'err'}" role="status">${esc(syncNotice.text)}</div>`
      : '';
    if (!info.total) {
      return `<section class="ov-sec ov-sync-sec">
        <div class="ov-sec-head">
          <div>
            <h3>跨设备同步 · ${esc(active.name)}</h3>
            <p class="ov-sec-desc">将当前存档压缩为离线短链接与二维码，全程不经过服务器；手机扫码或粘贴口令即可同步。</p>
          </div>
        </div>
        <p class="ov-hint-line">「${esc(active.name)}」暂无勾选进度；勾选任意任务、流程步骤、收集品、速通步骤、成就或资料库已阅后，会自动生成同步短链接与离线二维码。</p>
        ${syncNoticeHtml}
      </section>`;
    }
    return `<section class="ov-sec ov-sync-sec">
      <div class="ov-sec-head">
        <div>
          <h3>跨设备同步 · ${esc(active.name)}</h3>
          <p class="ov-sec-desc">将当前存档压缩为离线短链接与二维码，全程不经过服务器；手机扫码或粘贴口令即可同步。</p>
        </div>
        <span class="ov-count">${info.charLength} 字符</span>
      </div>
      <div class="ov-sync-grid">
        <div class="ov-sync-info">
          <div class="ov-snap-stats">
            <span>任务 <b>${info.counts.quest || 0}</b></span>
            <span>步骤 <b>${info.counts.qstep || 0}</b></span>
            <span>收集 <b>${info.counts.collect || 0}</b></span>
            <span>速通 <b>${info.counts.speedrun || 0}</b></span>
            <span>成就 <b>${info.counts.achieve || 0}</b></span>
            <span>资料 <b>${info.counts.lore || 0}</b></span>
          </div>
          <input type="text" readonly class="ov-sync-code" id="ov-sync-code" value="${esc(info.token)}" aria-label="当前存档同步口令">
          <div class="ov-btn-row">
            ${hasHttp ? `<button type="button" class="ov-btn primary" data-ov-sync-copy="url">${ico('link')}复制同步链接</button>` : ''}
            <button type="button" class="ov-btn ${hasHttp ? '' : 'primary'}" data-ov-sync-copy="token">复制进度口令</button>
          </div>
        </div>
        <div class="ov-sync-qr-wrap">
          <div class="ov-sync-qr">${renderQrSvg(qrPayload)}</div>
          <span class="ov-sync-qr-cap">${hasHttp ? '手机扫码同步' : '离线口令码'}</span>
        </div>
      </div>
      ${syncNoticeHtml}
    </section>`;
  }

  function renderBackupTab() {
    const active = PBZProgress.getActiveSlot();
    const slotInfo = PBZProgress.listSlots();
    const snap = PBZProgress.exportSnapshot();
    const m = snap.modes;
    const stepCount = Array.isArray(m.qstep) ? m.qstep.length : 0;
    const noticeHtml = backupNotice
      ? `<div class="ov-notice ${backupNotice.ok ? 'ok' : 'err'}" role="status">${esc(backupNotice.text)}</div>`
      : '';
    return `
      ${renderIncomingSyncBanner(active, slotInfo)}

      ${renderSlotsSection()}

      ${renderSyncSection(active)}

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>当前存档快照 · ${esc(active.name)}</h3>
            <p class="ov-sec-desc">所有勾选均保存在本机浏览器 localStorage，清理浏览器前建议额外导出 JSON 备份文件。</p>
          </div>
        </div>
        <div class="ov-snap-stats">
          <span>任务完成 <b>${(m.quest || []).length}</b></span>
          <span>流程步骤 <b>${stepCount}</b></span>
          <span>收集条目 <b>${(m.collect || []).length}</b></span>
          <span>速通步骤 <b>${(m.speedrun || []).length}</b></span>
          <span>成就勾选 <b>${(m.achieve || []).length}</b></span>
          <span>资料库已阅 <b>${(m.lore || []).length}</b></span>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn primary" data-ov-export-file>${ico('download')}下载当前存档 JSON</button>
          <button type="button" class="ov-btn" data-ov-copy-json>${ico('link')}复制备份文本</button>
        </div>
      </section>

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>导入与恢复（写入「${esc(active.name)}」）</h3>
            <p class="ov-sec-desc">支持 JSON 备份、同步链接或 v1. 进度口令，仅接收本手册已知白名单编号；支持合并或覆盖当前存档。</p>
          </div>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn" data-ov-pick-file>${ico('upload')}从 JSON 文件读取</button>
          <input type="file" id="ov-file-input" accept="application/json,.json" hidden>
        </div>
        <textarea id="ov-import-text" class="ov-textarea" rows="5" spellcheck="false" placeholder="粘贴导出的 JSON 备份文本、同步链接（#sync=v1.…）或进度口令（v1.…）…">${esc(backupDraft)}</textarea>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn primary" data-ov-import="merge">合并导入（保留现有）</button>
          <button type="button" class="ov-btn" data-ov-import="replace">覆盖导入（完全还原）</button>
        </div>
        ${noticeHtml}
      </section>

      <section class="ov-sec ov-danger">
        <div class="ov-sec-head">
          <div>
            <h3>重置当前存档「${esc(active.name)}」</h3>
            <p class="ov-sec-desc">仅清空当前存档的任务、步骤、全收集、速通、成就勾选与资料库已阅记录，不影响其他存档槽位。</p>
          </div>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn danger ${resetArmed ? 'armed' : ''}" data-ov-reset>${resetArmed ? `再次点击确认清空「${esc(active.name)}」` : `清空「${esc(active.name)}」进度`}</button>
        </div>
      </section>
    `;
  }

  function captureBodyFocus() {
    const el = document.activeElement;
    if (!bodyEl || !el || !bodyEl.contains(el)) return null;
    if (el.id) return { sel: `#${CSS.escape(el.id)}`, idx: 0 };
    for (const attr of el.attributes) {
      if (attr.name.startsWith('data-ov-')) {
        const sel = `[${attr.name}="${CSS.escape(attr.value)}"]`;
        const list = [...bodyEl.querySelectorAll(sel)];
        return { sel, idx: Math.max(0, list.indexOf(el)) };
      }
    }
    return null;
  }

  function render() {
    if (!modalEl || modalEl.hidden || !ctx) return;
    const safe = isSpoilerFree();
    const slotPill = modalEl.querySelector('[data-ov-open-slots]');
    if (slotPill) {
      const slotInfo = PBZProgress.listSlots();
      const active = PBZProgress.getActiveSlot();
      const label = slotPill.querySelector('[data-ov-active-slot]');
      if (label) label.textContent = active.name;
      slotPill.classList.toggle('multi', slotInfo.slots.length > 1);
      slotPill.classList.toggle('active', tab === 'backup');
    }
    const spoilerBtn = modalEl.querySelector('.ov-head [data-ov-spoiler]');
    if (spoilerBtn) {
      spoilerBtn.setAttribute('aria-pressed', String(safe));
      spoilerBtn.classList.toggle('on', safe);
      const label = spoilerBtn.querySelector('span');
      if (label) label.textContent = safe ? '防剧透：已开' : '防剧透';
    }
    modalEl.querySelectorAll('.ov-tabs [data-ov-tab]').forEach(btn => {
      const on = btn.dataset.ovTab === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('active', on);
    });
    const scroll = bodyEl.scrollTop;
    const focusInfo = captureBodyFocus();
    if (tab === 'guardrails') bodyEl.innerHTML = renderGuardrailsTab();
    else if (tab === 'ending') bodyEl.innerHTML = renderEndingTab();
    else if (tab === 'regions') bodyEl.innerHTML = renderRegionsTab();
    else bodyEl.innerHTML = renderBackupTab();
    bodyEl.scrollTop = scroll;
    if (focusInfo) {
      const list = bodyEl.querySelectorAll(focusInfo.sel);
      (list[focusInfo.idx] || list[0])?.focus({ preventScroll: true });
    }
    updateTriggerBadge();
  }

  function updateTriggerBadge() {
    const btn = document.getElementById('overview-btn');
    if (!btn || !ctx) return;
    const st = endingStatus();
    btn.classList.toggle('ov-ready', st.code === 'true-end');
    const dot = btn.querySelector('.ov-btn-count');
    if (dot) dot.textContent = `${st.pillarGot}/5`;
    const active = PBZProgress.getActiveSlot();
    btn.title = `江湖手札 · 当前存档：${active.name} (G)`;
  }

  function clearSlotUiState() {
    clearTimeout(deleteTimer);
    deleteArmedId = null;
    editingSlotId = null;
  }

  function notifySlotChanged(toastText) {
    clearSlotUiState();
    clearTimeout(resetTimer);
    resetArmed = false;
    backupNotice = null;
    syncNotice = null;
    if (ctx.onSlotChange) ctx.onSlotChange();
    else if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
    if (toastText) ctx.showToast?.(toastText);
  }

  function handleSlotCreate(clone) {
    const nameEl = document.getElementById('ov-slot-new-name');
    const tagEl = document.getElementById('ov-slot-new-tag');
    const name = (nameEl ? nameEl.value : slotNameDraft).trim();
    const tag = tagEl ? tagEl.value : slotTagDraft;
    const active = PBZProgress.getActiveSlot();
    const res = PBZProgress.createSlot({
      name: name || (clone ? `${active.name} 副本` : ''),
      tag,
      copyFrom: clone ? active.id : null
    });
    if (!res.ok) {
      slotNotice = { ok: false, text: res.error };
      render();
      return;
    }
    slotNameDraft = '';
    slotNotice = { ok: true, text: clone ? `已复制并切换至「${res.slot.name}」。` : `已新建并切换至空白存档「${res.slot.name}」。` };
    notifySlotChanged(`已切换存档：${res.slot.name}`);
  }

  function handleSlotSwitch(slotId) {
    const res = PBZProgress.switchSlot(slotId);
    if (!res.ok) {
      slotNotice = { ok: false, text: res.error };
      render();
      return;
    }
    slotNotice = { ok: true, text: `已切换至存档「${res.slot.name}」。` };
    notifySlotChanged(`已切换存档：${res.slot.name}`);
  }

  function handleSlotStartEdit(slotId) {
    const target = PBZProgress.listSlots().slots.find(s => s.id === slotId);
    if (!target) return;
    clearTimeout(deleteTimer);
    deleteArmedId = null;
    editingSlotId = slotId;
    editNameDraft = target.name;
    editTagDraft = target.tag || '标准周目';
    slotNotice = null;
    render();
    queueMicrotask(() => {
      const input = document.getElementById('ov-slot-edit-name');
      input?.focus();
      input?.select();
    });
  }

  function handleSlotSaveEdit(slotId) {
    const nameEl = document.getElementById('ov-slot-edit-name');
    const tagEl = document.getElementById('ov-slot-edit-tag');
    const name = nameEl ? nameEl.value : editNameDraft;
    const tag = tagEl ? tagEl.value : editTagDraft;
    const res = PBZProgress.renameSlot(slotId, name, tag);
    if (!res.ok) {
      slotNotice = { ok: false, text: res.error };
      render();
      return;
    }
    editingSlotId = null;
    slotNotice = { ok: true, text: `已更新存档名称为「${res.slot.name}」。` };
    updateTriggerBadge();
    render();
    ctx.showToast?.(`已重命名存档：${res.slot.name}`);
  }

  function handleSlotDelete(slotId) {
    if (deleteArmedId !== slotId) {
      deleteArmedId = slotId;
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => {
        deleteArmedId = null;
        if (isOpen() && tab === 'backup') render();
      }, 3500);
      render();
      return;
    }
    clearTimeout(deleteTimer);
    deleteArmedId = null;
    const res = PBZProgress.deleteSlot(slotId);
    if (!res.ok) {
      slotNotice = { ok: false, text: res.error };
      render();
      return;
    }
    const active = PBZProgress.getActiveSlot();
    slotNotice = {
      ok: true,
      text: res.switchedTo
        ? `已删除「${res.removed.name}」，并自动切换至「${active.name}」。`
        : `已删除存档「${res.removed.name}」。`
    };
    notifySlotChanged(`已删除存档：${res.removed.name}`);
  }

  function downloadBackup() {
    const snap = PBZProgress.exportSnapshot();
    const json = JSON.stringify(snap, null, 2);
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const safeSlug = String(snap.slot?.name || 'slot').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16) || 'slot';
    const filename = `pbz-progress-${safeSlug}-${stamp}.json`;
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupNotice = { ok: true, text: `已生成备份文件 ${filename}。` };
    render();
    ctx.showToast?.('已下载进度备份文件');
  }

  function copyText(text, onOk, onFail) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(onOk, onFail);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-999px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch {}
    ta.remove();
    if (ok) onOk(); else onFail();
  }

  function copySync(kind) {
    const info = PBZProgress.encodeShareToken();
    const isUrl = kind === 'url' && isHttpOrigin();
    const payload = isUrl ? buildSyncUrl(info.token) : info.token;
    const label = isUrl ? '同步链接' : '进度口令';
    copyText(
      payload,
      () => {
        syncNotice = { ok: true, text: `已复制${label}，在新设备打开或粘贴即可导入。` };
        render();
        ctx.showToast?.(`已复制${label}`);
      },
      () => {
        syncNotice = { ok: false, text: `剪贴板不可用，请点击上方口令框手动复制。` };
        render();
      }
    );
  }

  function openIncomingSync(decoded) {
    if (!decoded || !decoded.ok) return;
    clearSlotUiState();
    incomingSync = decoded;
    syncNotice = null;
    open('backup');
    if (bodyEl) bodyEl.scrollTop = 0;
  }

  function applyIncomingSync(mode) {
    if (!incomingSync) return;
    const payload = incomingSync;
    if (mode === 'new') {
      const created = PBZProgress.createSlot({
        name: payload.slot?.name || '跨设备同步',
        tag: payload.slot?.tag || '标准周目',
        copyFrom: null
      });
      if (!created.ok) {
        syncNotice = { ok: false, text: created.error };
        render();
        return;
      }
      const imp = PBZProgress.importSnapshot(payload, { replace: true });
      incomingSync = null;
      slotNotice = { ok: true, text: `已新建存档「${created.slot.name}」并导入 ${imp.added || 0} 项进度。` };
      notifySlotChanged(`已导入新存档：${created.slot.name}`);
      return;
    }
    const replace = mode === 'replace';
    const res = PBZProgress.importSnapshot(payload, { replace });
    if (!res.ok) {
      syncNotice = { ok: false, text: res.error };
      render();
      return;
    }
    incomingSync = null;
    const active = PBZProgress.getActiveSlot();
    const parts = [];
    if (res.added) parts.push(`新增 ${res.added} 项`);
    if (res.removed) parts.push(`移除 ${res.removed} 项`);
    if (res.ignored) parts.push(`忽略无效 ${res.ignored} 项`);
    const summary = parts.length ? parts.join('，') : '内容与当前进度一致，无变更';
    syncNotice = { ok: true, text: `已${replace ? '覆盖' : '合并'}同步至「${active.name}」：${summary}。` };
    if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
    ctx.showToast?.(`已${replace ? '覆盖' : '合并'}同步进度`);
  }

  function copyBackup() {
    const json = JSON.stringify(PBZProgress.exportSnapshot());
    copyText(
      json,
      () => {
        backupNotice = { ok: true, text: '备份 JSON 已复制到剪贴板。' };
        render();
        ctx.showToast?.('已复制进度备份');
      },
      () => {
        backupDraft = json;
        backupNotice = { ok: false, text: '剪贴板不可用，已将备份填入下方输入框，请手动复制。' };
        render();
      }
    );
  }

  function runImport(replace) {
    const ta = document.getElementById('ov-import-text');
    const raw = (ta ? ta.value : backupDraft).trim();
    backupDraft = raw;
    if (!raw) {
      backupNotice = { ok: false, text: '请先选择 JSON 备份文件，或粘贴备份文本 / 同步链接 / 进度口令。' };
      render();
      return;
    }
    let parsed;
    const shareToken = raw.startsWith('{') ? null : PBZProgress.extractShareToken(raw);
    if (shareToken) {
      const dec = PBZProgress.decodeShareToken(shareToken);
      if (!dec.ok) {
        backupNotice = { ok: false, text: dec.error };
        render();
        return;
      }
      parsed = dec;
    } else {
      try {
        parsed = JSON.parse(raw);
      } catch {
        backupNotice = { ok: false, text: '格式解析失败，请确认粘贴的是完整的 JSON 备份或 v1. 进度口令。' };
        render();
        return;
      }
    }
    const res = PBZProgress.importSnapshot(parsed, { replace });
    if (!res.ok) {
      backupNotice = { ok: false, text: res.error };
      render();
      return;
    }
    const parts = [];
    if (res.added) parts.push(`新增 ${res.added} 项`);
    if (res.removed) parts.push(`移除 ${res.removed} 项`);
    if (res.ignored) parts.push(`忽略无效 ${res.ignored} 项`);
    const summary = parts.length ? parts.join('，') : '内容与当前进度一致，无变更';
    const active = PBZProgress.getActiveSlot();
    backupNotice = { ok: true, text: `${replace ? '覆盖' : '合并'}导入至「${active.name}」完成：${summary}。` };
    if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
    ctx.showToast?.(`${replace ? '覆盖' : '合并'}导入完成`);
  }

  function handleReset() {
    if (!resetArmed) {
      resetArmed = true;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        if (isOpen() && tab === 'backup') render();
      }, 3500);
      render();
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    const active = PBZProgress.getActiveSlot();
    const removed = PBZProgress.resetAll();
    backupNotice = { ok: true, text: removed ? `已清空「${active.name}」的 ${removed} 项进度记录。` : `「${active.name}」当前没有任何已保存的进度记录。` };
    if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
    ctx.showToast?.(`已清空「${active.name}」进度`);
  }

  function open(initialTab) {
    if (!modalEl || !ctx) return;
    if (initialTab && ['guardrails', 'ending', 'regions', 'backup'].includes(initialTab)) {
      tab = initialTab;
      userPickedTab = true;
    } else if (!userPickedTab && isSpoilerFree()) {
      tab = 'guardrails';
    }
    const wasHidden = modalEl.hidden;
    if (wasHidden) {
      lastFocus = document.activeElement;
      modalEl.hidden = false;
      ctx.onToggle?.(true);
    }
    resetArmed = false;
    render();
    queueMicrotask(() => {
      (modalEl.querySelector('[data-ov-tab].active') || document.getElementById('overview-close'))?.focus({ preventScroll: true });
    });
  }

  function close(restoreFocus = true) {
    if (!modalEl || modalEl.hidden) return;
    clearTimeout(resetTimer);
    resetArmed = false;
    clearSlotUiState();
    modalEl.hidden = true;
    ctx.onToggle?.(false);
    if (restoreFocus && lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }

  function init(options) {
    ctx = options;
    modalEl = document.getElementById('overview-modal');
    bodyEl = document.getElementById('overview-body');
    if (!modalEl || !bodyEl) return;

    updateTriggerBadge();

    modalEl.addEventListener('click', e => {
      if (e.target === modalEl || e.target.closest('#overview-close')) { close(true); return; }
      if (e.target.closest('[data-ov-spoiler]')) {
        const next = !isSpoilerFree();
        if (next) {
          revealedPhases.clear();
          if (tab === 'ending') tab = 'guardrails';
        }
        ctx.toggleSpoilerFree?.();
        return;
      }
      const revealBtn = e.target.closest('[data-ov-reveal-phase]');
      if (revealBtn) {
        revealedPhases.add(Number(revealBtn.dataset.ovRevealPhase));
        render();
        return;
      }
      const hideBtn = e.target.closest('[data-ov-hide-phase]');
      if (hideBtn) {
        revealedPhases.delete(Number(hideBtn.dataset.ovHidePhase));
        render();
        return;
      }
      if (e.target.closest('[data-ov-open-slots]')) {
        tab = 'backup';
        userPickedTab = true;
        resetArmed = false;
        clearSlotUiState();
        bodyEl.scrollTop = 0;
        render();
        return;
      }
      const tabBtn = e.target.closest('.ov-tabs [data-ov-tab]');
      if (tabBtn) {
        tab = tabBtn.dataset.ovTab;
        userPickedTab = true;
        resetArmed = false;
        clearSlotUiState();
        bodyEl.scrollTop = 0;
        render();
        return;
      }
      const slotCreate = e.target.closest('[data-ov-slot-create]');
      if (slotCreate) { handleSlotCreate(slotCreate.dataset.ovSlotCreate === 'clone'); return; }
      const slotSwitch = e.target.closest('[data-ov-slot-switch]');
      if (slotSwitch) { handleSlotSwitch(slotSwitch.dataset.ovSlotSwitch); return; }
      const slotEdit = e.target.closest('[data-ov-slot-edit]');
      if (slotEdit) { handleSlotStartEdit(slotEdit.dataset.ovSlotEdit); return; }
      const slotSave = e.target.closest('[data-ov-slot-save]');
      if (slotSave) { handleSlotSaveEdit(slotSave.dataset.ovSlotSave); return; }
      if (e.target.closest('[data-ov-slot-cancel]')) { clearSlotUiState(); render(); return; }
      const slotDel = e.target.closest('[data-ov-slot-delete]');
      if (slotDel) { handleSlotDelete(slotDel.dataset.ovSlotDelete); return; }
      const syncCopy = e.target.closest('[data-ov-sync-copy]');
      if (syncCopy) { copySync(syncCopy.dataset.ovSyncCopy); return; }
      const syncApply = e.target.closest('[data-ov-sync-apply]');
      if (syncApply) { applyIncomingSync(syncApply.dataset.ovSyncApply); return; }
      if (e.target.closest('[data-ov-sync-dismiss]')) { incomingSync = null; render(); return; }
      if (e.target.id === 'ov-sync-code') { e.target.select(); return; }
      const qChk = e.target.closest('[data-ov-quest]');
      if (qChk) {
        ctx.toggleQuest(qChk.dataset.ovQuest);
        if (ctx.onProgressChange) ctx.onProgressChange();
        else render();
        return;
      }
      const cChk = e.target.closest('[data-ov-collect]');
      if (cChk) {
        ctx.toggleCollectible(cChk.dataset.ovCollect);
        if (ctx.onProgressChange) ctx.onProgressChange();
        else render();
        return;
      }
      const jQuest = e.target.closest('[data-ov-jump-quest]');
      if (jQuest) {
        close(false);
        ctx.onJumpQuest(jQuest.dataset.ovJumpQuest);
        return;
      }
      const jCol = e.target.closest('[data-ov-jump-collect]');
      if (jCol) {
        close(false);
        ctx.onJumpCollect(jCol.dataset.ovJumpCollect);
        return;
      }
      const jReg = e.target.closest('[data-ov-region]');
      if (jReg) {
        close(false);
        ctx.onJumpRegion(Number(jReg.dataset.ovRegion));
        return;
      }
      const jMode = e.target.closest('[data-ov-mode]');
      if (jMode) {
        close(false);
        ctx.onJumpMode(jMode.dataset.ovMode);
        return;
      }
      if (e.target.closest('[data-ov-pick-file]')) { document.getElementById('ov-file-input')?.click(); return; }
      if (e.target.closest('[data-ov-export-file]')) { downloadBackup(); return; }
      if (e.target.closest('[data-ov-copy-json]')) { copyBackup(); return; }
      const imp = e.target.closest('[data-ov-import]');
      if (imp) { runImport(imp.dataset.ovImport === 'replace'); return; }
      if (e.target.closest('[data-ov-reset]')) { handleReset(); }
    });

    modalEl.addEventListener('input', e => {
      if (e.target.id === 'ov-import-text') backupDraft = e.target.value;
      else if (e.target.id === 'ov-slot-new-name') slotNameDraft = e.target.value;
      else if (e.target.id === 'ov-slot-edit-name') editNameDraft = e.target.value;
    });

    modalEl.addEventListener('change', e => {
      if (e.target.id === 'ov-slot-new-tag') { slotTagDraft = e.target.value; return; }
      if (e.target.id === 'ov-slot-edit-tag') { editTagDraft = e.target.value; return; }
      if (e.target.id !== 'ov-file-input') return;
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 512 * 1024) {
        backupNotice = { ok: false, text: '文件超过 512KB，请选择本手册导出的 JSON 备份。' };
        render();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        backupDraft = String(reader.result || '');
        backupNotice = { ok: true, text: `已读取 ${file.name}，请选择「合并导入」或「覆盖导入」。` };
        render();
      };
      reader.onerror = () => {
        backupNotice = { ok: false, text: '读取文件失败，请重试或直接粘贴文本。' };
        render();
      };
      reader.readAsText(file, 'utf-8');
    });

    modalEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        if (e.target.id === 'ov-slot-edit-name' && editingSlotId) {
          e.preventDefault(); handleSlotSaveEdit(editingSlotId); return;
        }
        if (e.target.id === 'ov-slot-new-name') {
          e.preventDefault(); handleSlotCreate(false); return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (editingSlotId) { clearSlotUiState(); render(); return; }
        close(true); return;
      }
      if (e.key !== 'Tab') return;
      const focusable = [...modalEl.querySelectorAll('button:not(:disabled),select:not(:disabled),textarea,input:not([hidden]),[tabindex]:not([tabindex="-1"])')]
        .filter(el => el.getClientRects().length);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  return { init, open, openIncomingSync, close, isOpen, gateState, isFutureRegion, backtrackInfo, hasBacktrackLinks, unlockedByQuest, backtrackReady, backtrackRegion, refresh: () => { updateTriggerBadge(); if (isOpen()) render(); } };
})();
