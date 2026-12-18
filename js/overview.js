/* 攻略档案 · 本周目模块：防错过红线、真结局与五龙柱追踪、八区进度总览与多周目存档迁移。 */
'use strict';
window.PBZOverview = (() => {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  const REGION_ORDER = [251, 252, 253, 254, 255, 256, 257, 258];
  const PILLAR_ORDER = ['c-blood-912315', 'c-blood-912484', 'c-blood-913637', 'c-blood-913615', 'c-xm-pillar'];
  const GUARDRAIL_KIND = { deadline: '时限', choice: '初战·抉择', order: '顺序', prep: '前置准备' };
  const STAGE_SHORT = ['第一阶段', '第二阶段', '第三阶段'];
  function gateState(done, sequential = false) {
    let index = 0;
    // 完整攻略兼容漏勾；防剧透只信连续通过的关口，避免一笔后期进度提前解锁。
    for (const [i, cp] of CHECKPOINTS.entries()) {
      if (done.has(cp.anchorQuest)) index = i + 1;
      else if (sequential) break;
    }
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
  let journeySub = 'guardrails'; // 'guardrails' | 'ending'
  let archiveSub = 'regions'; // 'regions' | 'backup'
  const revealedPhases = new Set();
  let endingRevealed = false;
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

  function resetSpoilerReveals() {
    revealedPhases.clear();
    endingRevealed = false;
  }

  function setSubTab(next) {
    if (next === 'guardrails' || next === 'ending') {
      if (journeySub !== next) resetSpoilerReveals();
      journeySub = next;
    } else if (next === 'regions' || next === 'backup') {
      archiveSub = next;
      resetArmed = false;
      clearSlotUiState();
    }
  }

  function renderQuestCheck(q, checked) {
    return `<button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-quest="${esc(q.id)}" aria-pressed="${checked}" aria-label="${checked ? '取消完成' : '标记完成'} ${esc(q.name)}">${checked ? '✓' : ''}</button>`;
  }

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
    const byId = opts.byId || (opts.quests ? new Map(list.map(q => [q.id, q])) : ctx?.byId);
    const ready = [];
    for (const q of list) {
      if (doneSet.has(q.id)) continue;
      if (safe && futureCheck?.(q)) continue;
      const { incoming } = backtrackInfo(q.id);
      if (!incoming.length) continue;
      const met = [];
      const pending = [];
      for (const edge of incoming) {
        const source = byId?.get(edge.from);
        const visible = !safe || (source && !futureCheck?.(source));
        (visible && doneSet.has(edge.from) ? met : pending).push(edge);
      }
      if (met.length) ready.push({ quest: q, met, pending, allReady: pending.length === 0 });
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
    const region = ctx.marks[pin][0];
    return safe && isFutureRegion(region, gateIndex) ? '' : (ctx.regions[region] || '');
  }

  function renderBacktrackSection() {
    const safe = isSpoilerFree();
    const gs = gateState(ctx.done, safe);
    const items = backtrackReady(ctx.done, { safe });
    if (!items.length) return '';
    const rows = items.map(({ quest: q, met, pending, allReady }) => {
      const latestMet = met[met.length - 1];
      const rName = backtrackRegion(latestMet, q, { safe, gateIndex: gs.index });
      const metNames = met.map(e => `《${ctx.byId.get(e.from)?.name || e.from}》`).join('、');
      const visiblePending = [];
      let hiddenPending = 0;
      for (const e of pending) {
        const fq = ctx.byId.get(e.from);
        if (safe && (!fq || ctx.isFutureQuest?.(fq))) hiddenPending++;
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
    let title, tone, summary;
    if (!lakeDone) {
      tone = 'tone-warn';
      title = '当前走向：湮灭';
      summary = '尚未完成《湖心秘密》，终战将止步梦华圣母。完成《湖心秘密》可进入「龙吟」，再集齐五龙柱五胜解锁真结局「决战」。';
    } else if (!fiveWins) {
      tone = 'tone-mid';
      title = '当前走向：龙吟';
      summary = `已完成《湖心秘密》，五龙柱已记录 ${pillarGot}/${pillars.length} 胜${bloodQuestDone ? '（你已勾选《血脉觉醒》任务，请确认五根龙柱均已获胜）' : ''}。补齐剩余龙柱即可迎战左殇：真龙之躯。`;
    } else {
      tone = 'tone-ok';
      title = '已达成真结局条件：决战（真龙之躯）';
      summary = '《湖心秘密》已完成且五处龙柱全胜，在断魂山「最后的挽回之地」越过雾门后即可进入左殇：真龙之躯终战。';
    }
    return { title, tone, summary, lakeDone, pillars, pillarGot, bloodQuestDone, fiveWins };
  }

  function renderGuardrailPhase(cp, phase, gateIndex, safe) {
    const ahead = phase > gateIndex;
    if (ahead && !revealedPhases.has(phase)) {
      return `<section class="ov-sec ov-cp cp-ahead" data-gr-phase="${phase}">
        <div class="ov-spoiler-veil">
          <div class="ov-spoiler-veil-copy">${ico('shield')}<span>${esc(STAGE_SHORT[phase] || cp.short)} · 尚未到达</span></div>
          <button type="button" class="ov-mini-btn" data-ov-focus="phase-${phase}" data-ov-reveal-phase="${phase}">提前展开（含剧透）</button>
        </div>
      </section>`;
    }

    const items = GUARDRAILS.filter(g => g.phase === phase);
    const finished = items.filter(g => ctx.done.has(g.questId)).length;
    const allDone = finished === items.length && items.length > 0;
    const phaseState = phase < gateIndex ? 'passed' : ahead ? 'ahead' : 'current';
    const phaseText = { passed: '已通过', current: '当前阶段', ahead: '尚未到达' }[phaseState];
    const undoBtn = (!safe || !ahead) && ctx.done.has(cp.anchorQuest)
      ? `<button type="button" class="ov-mini-btn on" data-ov-quest="${esc(cp.anchorQuest)}" aria-pressed="true" title="取消标记${esc(STAGE_SHORT[phase] || cp.short)}已过">✓ 已过${esc(STAGE_SHORT[phase] || cp.short)}</button>`
      : '';
    const hideBtn = ahead
      ? `<button type="button" class="ov-mini-btn" data-ov-focus="phase-${phase}" data-ov-hide-phase="${phase}">收起</button>`
      : '';

    return `<section class="ov-sec ov-cp ${allDone ? 'all-done' : ''} cp-${phaseState}" data-gr-phase="${phase}">
      <div class="ov-sec-head">
        <div>
          <h3>${esc(cp.safeTitle)}<span class="ov-cp-phase">${phaseText}</span></h3>
          <p class="ov-sec-desc">${esc(cp.safeDesc)}</p>
        </div>
        <span class="ov-cp-acts">${hideBtn}${undoBtn}<span class="ov-count ${allDone ? 'ok' : ''}">${finished}/${items.length}</span></span>
      </div>
      <div class="ov-list">
        ${items.map(g => renderGuardrailRow(g, phase < gateIndex, safe, ahead)).join('')}
      </div>
    </section>`;
  }

  function renderGuardrailRow(g, passed, safe, ahead) {
    const q = ctx.byId.get(g.questId);
    if (!q) return '';
    const checked = ctx.done.has(q.id);
    const canAct = !safe || (!ahead && !ctx.isFutureQuest?.(q));
    return `<div class="ov-row ov-gr-row ${checked ? 'done' : ''}${passed && !checked ? ' missed' : ''}">
      ${canAct ? renderQuestCheck(q, checked) : ''}
      <div class="ov-row-main">
        <div class="ov-row-top">
          <span class="ov-gr-kind gr-${esc(g.kind)}">${GUARDRAIL_KIND[g.kind]}</span>
          <span class="ov-row-name">《${esc(q.name)}》</span>
          <span class="ov-row-tag">${esc(ctx.regions[g.region] || '')}</span>
        </div>
        <div class="ov-gr-when"><b>节点：</b>${esc(g.when)}</div>
        <div class="ov-gr-rule"><b>红线：</b>${esc(g.rule)}</div>
        <div class="ov-gr-risk"><b>影响：</b>${esc(g.risk)}</div>
      </div>
      ${canAct ? `<button type="button" class="ov-loc" data-ov-jump-quest="${esc(q.id)}" title="在地图定位">${ico('pin')}定位</button>` : ''}
    </div>`;
  }

  function renderGuardrailsTab() {
    const safe = isSpoilerFree();
    const gs = gateState(ctx.done, safe);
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

    const sections = CHECKPOINTS.map((cp, phase) => renderGuardrailPhase(cp, phase, gs.index, safe)).join('');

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

  function renderEndingGuide(safe) {
    if (safe && !endingRevealed) {
      return `<section class="ov-spoiler-veil">
        <div class="ov-spoiler-veil-copy">${ico('shield')}<span>结局攻略包含结局分支和最终对手。</span></div>
        <button type="button" class="ov-mini-btn" data-ov-focus="ending" data-ov-reveal-ending>展开结局攻略（含剧透）</button>
      </section>`;
    }

    const st = endingStatus();
    const lakeQ = ctx.byId.get('lake');
    const bloodQ = ctx.byId.get('blood');
    const pillarRows = st.pillars.map(p => renderPillarRow(p, safe)).join('');
    return `
      <section class="ov-banner ${st.tone}">
        <div class="ov-banner-head">
          <span class="f-kind t-end">${ico('end')}真结局推演</span>
          <strong>${esc(st.title)}</strong>
          ${safe ? '<button type="button" class="ov-mini-btn" data-ov-focus="ending" data-ov-hide-ending>收起攻略</button>' : ''}
        </div>
        <p>${esc(st.summary)}</p>
        <p class="ov-footnote">注：结局分支在断魂山与冷荼开战前锁定；六十六天模式耗尽天数为「饮恨」。</p>
      </section>

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>真结局两项核心条件</h3>
            <p class="ov-sec-desc">${safe ? '此处显示攻略与已有进度。' : '勾选与主地图任务、全收集视图实时互通。'}</p>
          </div>
          <span class="ov-count ${(st.lakeDone && st.fiveWins) ? 'ok' : ''}">${(st.lakeDone ? 1 : 0) + (st.fiveWins ? 1 : 0)}/2</span>
        </div>
        <div class="ov-list">
          ${lakeQ ? `<div class="ov-row ${st.lakeDone ? 'done' : ''}">
            ${safe ? '' : renderQuestCheck(lakeQ, st.lakeDone)}
            <div class="ov-row-main">
              <div class="ov-row-top">
                <span class="f-kind k-迷局">迷局</span>
                <span class="ov-row-name">《湖心秘密》取得紫金之花</span>
                <span class="ov-row-tag">梅谷湖</span>
              </div>
              <span class="ov-row-sub">六瓣萤火之花 → 四面具开护法四像镜 → 击败风雪刀客并装入阴阳双眼 → 回镜花水月找虚空取紫金之花。</span>
            </div>
            ${safe ? '' : `<button type="button" class="ov-loc" data-ov-jump-quest="lake">${ico('pin')}定位</button>`}
          </div>` : ''}
        </div>
        <div class="ov-subhead">
          <span>《血脉觉醒》五处试炼柱（${st.pillarGot}/${st.pillars.length} 胜）</span>
          ${safe ? '' : `<span class="ov-subhead-acts">
            ${bloodQ ? `<button type="button" class="ov-mini-btn ${st.bloodQuestDone ? 'on' : ''}" data-ov-quest="blood" aria-pressed="${st.bloodQuestDone}">${st.bloodQuestDone ? '✓ 任务已标完' : '标完《血脉觉醒》'}</button>` : ''}
            <button type="button" class="ov-mini-btn" data-ov-jump-quest="blood">${ico('pin')}看任务卡</button>
          </span>`}
        </div>
        <div class="ov-list">${pillarRows}</div>
      </section>`;
  }

  function renderPillarRow(p, safe) {
    const checked = ctx.clDone.has(p.id);
    return `<div class="ov-row ${checked ? 'done' : ''}">
      ${safe ? '' : `<button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-collect="${esc(p.id)}" aria-pressed="${checked}" aria-label="${checked ? '取消勾选' : '勾选'} ${esc(p.name)}">${checked ? '✓' : ''}</button>`}
      <div class="ov-row-main">
        <div class="ov-row-top">
          <span class="ov-row-name">${esc(p.name)}</span>
          <span class="ov-row-tag">${esc(ctx.regions[p.region] || '')}</span>
        </div>
        <span class="ov-row-sub">${esc(p.hint)}</span>
      </div>
      ${safe ? '' : `<button type="button" class="ov-loc" data-ov-jump-collect="${esc(p.id)}" title="在全收集视图定位">${ico('pin')}定位</button>`}
    </div>`;
  }

  function renderEndingTab() {
    const safe = isSpoilerFree();
    const gs = gateState(ctx.done, safe);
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
      if (safe && cpIndex > gs.index) return '';
      return renderCheckpoint(cp, cpIndex, gs, safe);
    }).join('');

    return `${renderEndingGuide(safe)}${gateNote}${renderBacktrackSection()}${cpCards}`;
  }

  function renderCheckpoint(cp, cpIndex, gs, safe) {
    const items = cp.quests.map(id => ctx.byId.get(id)).filter(q => q && (!safe || !ctx.isFutureQuest?.(q)));
    const finished = items.filter(q => ctx.done.has(q.id)).length;
    const allDone = finished === items.length && items.length > 0;
    const phase = cpIndex < gs.index ? 'passed' : cpIndex === gs.index ? 'current' : 'ahead';
    const phaseText = { passed: '已通过', current: '当前关口', ahead: '尚未到达' }[phase];
    const cpAnchor = ctx.byId.get(cp.anchorQuest);
    const undoBtn = ctx.done.has(cp.anchorQuest)
      ? `<button type="button" class="ov-mini-btn on" data-ov-quest="${esc(cp.anchorQuest)}" aria-pressed="true" title="取消勾选主线">${safe ? `✓ 已过${esc(STAGE_SHORT[cpIndex] || cp.short)}` : `✓ 《${esc(cpAnchor?.name || cp.anchorQuest)}》`}</button>`
      : '';
    return `<section class="ov-sec ov-cp ${allDone ? 'all-done' : ''} cp-${phase}">
      <div class="ov-sec-head">
        <div>
          <h3>${esc(safe ? cp.safeTitle : cp.title)}<span class="ov-cp-phase">${phaseText}</span></h3>
          ${safe ? '' : `<p class="ov-sec-desc">${esc(cp.desc)}</p>`}
        </div>
        <span class="ov-cp-acts">${undoBtn}<span class="ov-count ${allDone ? 'ok' : ''}">${finished}/${items.length}</span></span>
      </div>
      <div class="ov-list">${items.map(q => renderCheckpointRow(q, cpIndex, gs, safe)).join('')}</div>
    </section>`;
  }

  function renderCheckpointRow(q, cpIndex, gs, safe) {
    const checked = ctx.done.has(q.id);
    const rName = ctx.regions[ctx.marks[q.pins[0][0]][0]] || '';
    const missed = gs.byQuest.get(q.id)?.state === 'missed';
    const gr = safe && q.id !== 'blood' && (GUARDRAILS.find(g => g.questId === q.id && g.phase === cpIndex)
      || GUARDRAILS.find(g => g.questId === q.id && g.phase <= gs.index));
    const rawTip = safe ? (gr ? gr.rule : '本阶段截止前完成，避免后续关闭。') : (q.warning || q.intro);
    const tip = (missed ? '关口已过，可能已关闭。' : '') + rawTip;
    return `<div class="ov-row ${checked ? 'done' : ''}${missed ? ' missed' : ''}">
      ${renderQuestCheck(q, checked)}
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
  }

  function renderRegionsTab() {
    const safe = isSpoilerFree();
    const { index } = gateState(ctx.done, safe);
    const visibleRegion = region => !safe || !isFutureRegion(region, index);
    const quests = safe ? ctx.quests.filter(q => visibleRegion(ctx.marks[q.pins[0][0]][0]) && !ctx.isFutureQuest?.(q)) : ctx.quests;
    const collectibles = ctx.collectibles.filter(c => visibleRegion(c.region));
    const qTotal = quests.length;
    const qDone = quests.filter(q => ctx.done.has(q.id)).length;
    const cTotal = collectibles.length;
    const cDone = collectibles.filter(c => ctx.clDone.has(c.id)).length;
    const srSteps = ctx.routes.filter(r => visibleRegion(r.region)).flatMap(r => r.steps);
    const srTotal = srSteps.length;
    const srDone = srSteps.filter(s => ctx.srDone.has(s.id)).length;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

    const cards = REGION_ORDER.filter(visibleRegion).map(rId => {
      const rName = ctx.regions[rId] || String(rId);
      const rQuests = quests.filter(q => ctx.marks[q.pins[0][0]][0] === rId);
      const rQDone = rQuests.filter(q => ctx.done.has(q.id)).length;
      const rWarnLeft = rQuests.filter(q => q.warning && !ctx.done.has(q.id)).length;
      const rCollects = collectibles.filter(c => c.region === rId);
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
          <span class="ov-kpi-label">${safe ? '区域收集' : '全图收集'}</span>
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
            <p class="ov-sec-desc">将当前存档的手动进度压缩为离线短链接与二维码，全程不经过服务器；手机扫码或粘贴口令即可同步。仅包含本档手动勾选进度，不包含 Steam 账号绑定与自动推算项（换设备在「Steam 全成就」页重新绑定即可恢复推算）。</p>
          </div>
        </div>
        <p class="ov-hint-line">「${esc(active.name)}」暂无手动勾选进度；手动勾选任意任务、流程步骤、收集品、速通步骤、成就或资料库已阅后，会自动生成同步短链接与离线二维码。</p>
        ${syncNoticeHtml}
      </section>`;
    }
    return `<section class="ov-sec ov-sync-sec">
      <div class="ov-sec-head">
        <div>
          <h3>跨设备同步 · ${esc(active.name)}</h3>
          <p class="ov-sec-desc">将当前存档的手动进度压缩为离线短链接与二维码，全程不经过服务器；手机扫码或粘贴口令即可同步。仅包含本档手动勾选进度，不包含 Steam 账号绑定与自动推算项（换设备在「Steam 全成就」页重新绑定即可恢复推算）。</p>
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
            <p class="ov-sec-desc">仅导出本档手动勾选进度（不含 Steam 账号绑定与自动推算项）；数据保存在本机浏览器 localStorage，清理浏览器前建议额外导出 JSON 备份文件。</p>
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

  function activeOverviewPane() {
    const t = ctx?.compendium?.activeTab?.();
    return t === 'journey' || t === 'archive' ? t : null;
  }

  function getSlideEl(pane = activeOverviewPane()) {
    if (!modalEl || !pane) return null;
    return modalEl.querySelector(`.cp-slide[data-cp-pane="${pane}"]`);
  }

  function isOpen() {
    return Boolean(ctx?.compendium?.isOpen?.() && activeOverviewPane());
  }

  function renderPane(pane) {
    if (!ctx) return '';
    const safe = isSpoilerFree();
    if (pane === 'journey') {
      const sub = journeySub === 'ending' ? 'ending' : 'guardrails';
      return `
        <div class="ov-pane-body" data-ov-pane="journey">
          <div class="cp-subtabs" role="tablist" aria-label="红线与结局子页">
            <button type="button" class="cp-subtab ${sub === 'guardrails' ? 'active' : ''}" role="tab" aria-selected="${sub === 'guardrails'}" data-ov-tab="guardrails">防错过红线</button>
            <button type="button" class="cp-subtab ${sub === 'ending' ? 'active' : ''}" role="tab" aria-selected="${sub === 'ending'}" data-ov-tab="ending">真结局与关口</button>
          </div>
          ${sub === 'ending' ? renderEndingTab() : renderGuardrailsTab()}
        </div>
      `;
    }
    const sub = archiveSub === 'backup' ? 'backup' : 'regions';
    return `
      <div class="ov-pane-body" data-ov-pane="archive">
        <div class="cp-subtabs" role="tablist" aria-label="存档与进度子页">
          <button type="button" class="cp-subtab ${sub === 'regions' ? 'active' : ''}" role="tab" aria-selected="${sub === 'regions'}" data-ov-tab="regions">${safe ? '区域进度' : '八区进度'}</button>
          <button type="button" class="cp-subtab ${sub === 'backup' ? 'active' : ''}" role="tab" aria-selected="${sub === 'backup'}" data-ov-tab="backup">多周目存档与备份</button>
        </div>
        ${sub === 'backup' ? renderBackupTab() : renderRegionsTab()}
      </div>
    `;
  }

  function captureBodyFocus(container) {
    const el = document.activeElement;
    if (!container || !el || !container.contains(el)) return null;
    if (el.id) return { sel: `#${CSS.escape(el.id)}`, idx: 0 };
    for (const attr of el.attributes) {
      if (attr.name.startsWith('data-ov-')) {
        const sel = `[${attr.name}="${CSS.escape(attr.value)}"]`;
        const list = [...container.querySelectorAll(sel)];
        return { sel, idx: Math.max(0, list.indexOf(el)) };
      }
    }
    return null;
  }

  function render(paneOverride) {
    if (!modalEl || !ctx || !ctx.compendium?.isOpen?.()) return;
    const pane = paneOverride || activeOverviewPane();
    if (!pane) return;
    const slide = getSlideEl(pane);
    if (!slide) return;
    const scroll = slide.scrollTop;
    const focusInfo = captureBodyFocus(slide);
    slide.innerHTML = renderPane(pane);
    slide.scrollTop = scroll;
    if (focusInfo) {
      const list = slide.querySelectorAll(focusInfo.sel);
      (list[focusInfo.idx] || list[0])?.focus({ preventScroll: true });
    }
    ctx.compendium?.syncHeaderMeta?.();
  }

  function getBadgeStats() {
    if (!ctx) return { pillarGot: 0, lakeDone: false, fiveWins: false, doneQuests: 0, totalQuests: 0, activeSlotName: '一周目', multiSlots: false };
    const safe = isSpoilerFree();
    const st = safe ? null : endingStatus();
    const slotInfo = PBZProgress.listSlots();
    const active = PBZProgress.getActiveSlot();
    return {
      pillarGot: st ? st.pillarGot : 0,
      lakeDone: Boolean(st?.lakeDone),
      fiveWins: Boolean(st?.fiveWins),
      doneQuests: ctx.done.size,
      totalQuests: ctx.quests.length,
      activeSlotName: active.name,
      multiSlots: slotInfo.slots.length > 1
    };
  }

  function updateTriggerBadge() {
    ctx?.compendium?.syncHeaderMeta?.();
  }

  function clearSlotUiState() {
    clearTimeout(deleteTimer);
    deleteArmedId = null;
    editingSlotId = null;
  }

  function notifyProgressReloaded() {
    resetSpoilerReveals();
    ctx.onResetSpoilerReveals?.();
    if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
  }

  function notifySlotChanged(toastText) {
    clearSlotUiState();
    clearTimeout(resetTimer);
    resetArmed = false;
    backupNotice = null;
    syncNotice = null;
    if (ctx.onSlotChange) {
      resetSpoilerReveals();
      ctx.onSlotChange();
    } else notifyProgressReloaded();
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
    const steamBound = Boolean(window.PBZSteam?.getState?.().bound);
    slotNotice = {
      ok: true,
      text: clone
        ? `已复制并切换至「${res.slot.name}」。`
        : steamBound
          ? `已新建并切换至独立空白存档「${res.slot.name}」（默认不叠加 Steam 全局成就）。`
          : `已新建并切换至空白存档「${res.slot.name}」。`
    };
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
        if (activeOverviewPane() === 'archive' && archiveSub === 'backup') render('archive');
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
    archiveSub = 'backup';
    open('archive');
    const slide = getSlideEl('archive');
    if (slide) slide.scrollTop = 0;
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
    notifyProgressReloaded();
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
    notifyProgressReloaded();
    ctx.showToast?.(`${replace ? '覆盖' : '合并'}导入完成`);
  }

  function handleReset() {
    if (!resetArmed) {
      resetArmed = true;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        if (activeOverviewPane() === 'archive' && archiveSub === 'backup') render('archive');
      }, 3500);
      render();
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    const active = PBZProgress.getActiveSlot();
    const removed = PBZProgress.resetAll();
    backupNotice = { ok: true, text: removed ? `已清空「${active.name}」的 ${removed} 项进度记录。` : `「${active.name}」当前没有任何已保存的进度记录。` };
    notifyProgressReloaded();
    ctx.showToast?.(`已清空「${active.name}」进度`);
  }

  function onPaneLeave() {
    clearTimeout(resetTimer);
    resetArmed = false;
    clearSlotUiState();
    resetSpoilerReveals();
  }

  function onModalClose() {
    onPaneLeave();
  }

  function handleEscape() {
    if (editingSlotId && activeOverviewPane() === 'archive') {
      clearSlotUiState();
      render('archive');
      return true;
    }
    return false;
  }

  function open(initialTab) {
    if (!ctx) return;
    let pane = 'journey';
    if (initialTab === 'guardrails' || initialTab === 'ending') {
      setSubTab(initialTab);
      pane = 'journey';
    } else if (initialTab === 'regions' || initialTab === 'backup') {
      setSubTab(initialTab);
      pane = 'archive';
    } else if (initialTab === 'archive') {
      pane = 'archive';
    } else if (isSpoilerFree()) {
      setSubTab('guardrails');
      pane = 'journey';
    }
    resetArmed = false;
    ctx.compendium?.open?.(pane);
  }

  function close(restoreFocus = true) {
    onModalClose();
    ctx?.compendium?.close?.(restoreFocus);
  }

  function init(options) {
    ctx = options;
    modalEl = document.getElementById('compendium-modal');
    if (!modalEl) return;

    modalEl.addEventListener('click', e => {
      if (!ctx.compendium?.isOpen?.()) return;
      if (e.target.closest('[data-ov-spoiler]')) {
        resetSpoilerReveals();
        if (!isSpoilerFree() && journeySub === 'ending') setSubTab('guardrails');
        ctx.toggleSpoilerFree?.();
        return;
      }
      const revealBtn = e.target.closest('[data-ov-reveal-phase]');
      if (activeOverviewPane() === 'journey' && journeySub === 'guardrails' && revealBtn) {
        revealedPhases.add(Number(revealBtn.dataset.ovRevealPhase));
        render('journey');
        return;
      }
      const hideBtn = e.target.closest('[data-ov-hide-phase]');
      if (activeOverviewPane() === 'journey' && journeySub === 'guardrails' && hideBtn) {
        revealedPhases.delete(Number(hideBtn.dataset.ovHidePhase));
        render('journey');
        return;
      }
      if (activeOverviewPane() === 'journey' && journeySub === 'ending' && e.target.closest('[data-ov-reveal-ending],[data-ov-hide-ending]')) {
        endingRevealed = Boolean(e.target.closest('[data-ov-reveal-ending]'));
        render('journey');
        return;
      }
      if (e.target.closest('[data-ov-open-slots]')) {
        setSubTab('backup');
        if (activeOverviewPane() === 'archive') {
          render('archive');
          const slide = getSlideEl('archive');
          if (slide) slide.scrollTop = 0;
        } else {
          ctx.compendium?.open?.('archive');
        }
        return;
      }
      const tabBtn = e.target.closest('[data-ov-tab]');
      if (tabBtn) {
        const next = tabBtn.dataset.ovTab;
        if (next === 'guardrails' || next === 'ending') {
          setSubTab(next);
          render('journey');
          const slide = getSlideEl('journey');
          if (slide) slide.scrollTop = 0;
          slide?.querySelector(`[data-ov-tab="${next}"]`)?.focus({ preventScroll: true });
        } else if (next === 'regions' || next === 'backup') {
          setSubTab(next);
          render('archive');
          const slide = getSlideEl('archive');
          if (slide) slide.scrollTop = 0;
          slide?.querySelector(`[data-ov-tab="${next}"]`)?.focus({ preventScroll: true });
        }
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
      if (!ctx.compendium?.isOpen?.()) return;
      if (e.target.id === 'ov-import-text') backupDraft = e.target.value;
      else if (e.target.id === 'ov-slot-new-name') slotNameDraft = e.target.value;
      else if (e.target.id === 'ov-slot-edit-name') editNameDraft = e.target.value;
    });

    modalEl.addEventListener('change', e => {
      if (!ctx.compendium?.isOpen?.()) return;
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
      if (!ctx.compendium?.isOpen?.()) return;
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        if (e.target.id === 'ov-slot-edit-name' && editingSlotId) {
          e.preventDefault(); handleSlotSaveEdit(editingSlotId); return;
        }
        if (e.target.id === 'ov-slot-new-name') {
          e.preventDefault(); handleSlotCreate(false); return;
        }
      }
    });
  }

  return {
    init,
    open,
    openIncomingSync,
    close,
    isOpen,
    renderPane,
    refreshPane: pane => render(pane),
    setSubTab,
    getBadgeStats,
    handleEscape,
    onPaneLeave,
    onModalClose,
    resetSpoilerReveals,
    gateState,
    isFutureRegion,
    backtrackInfo,
    hasBacktrackLinks,
    unlockedByQuest,
    backtrackReady,
    backtrackRegion,
    refresh: () => { if (isOpen()) render(); else updateTriggerBadge(); }
  };
})();
