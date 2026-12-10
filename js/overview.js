/* 江湖手札模块：真结局与五龙柱追踪、三大不可逆截断点核对、八区进度总览与进度备份迁移。 */
'use strict';
window.PBZOverview = (() => {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  const REGION_ORDER = [251, 252, 253, 254, 255, 256, 257, 258];
  const PILLAR_ORDER = ['c-blood-912315', 'c-blood-912484', 'c-blood-913637', 'c-blood-913615', 'c-xm-pillar'];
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
  let tab = 'ending'; // 'ending' | 'regions' | 'backup'
  let lastFocus = null;
  let backupDraft = '';
  let backupNotice = null; // { ok: boolean, text: string }
  let resetArmed = false;
  let resetTimer = 0;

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
    let code, title, tone, summary;
    if (!lakeDone) {
      code = 'annihilation';
      title = '当前走向：湮灭';
      tone = 'tone-warn';
      summary = '尚未完成《湖心秘密》，终战将止步梦华圣母。完成《湖心秘密》可进入「龙吟」，再集齐五龙柱五胜解锁真结局「决战」。';
    } else if (!fiveWins) {
      code = 'dragon-roar';
      title = '当前走向：龙吟';
      tone = 'tone-mid';
      summary = `已完成《湖心秘密》，五龙柱已记录 ${pillarGot}/${pillars.length} 胜${bloodQuestDone ? '（你已勾选《血脉觉醒》任务，请确认五根龙柱均已获胜）' : ''}。补齐剩余龙柱即可迎战左殇：真龙之躯。`;
    } else {
      code = 'true-end';
      title = '已达成真结局条件：决战（真龙之躯）';
      tone = 'tone-ok';
      summary = '《湖心秘密》已完成且五处龙柱全胜，在断魂山「最后的挽回之地」越过雾门后即可进入左殇：真龙之躯终战。';
    }
    return { code, title, tone, summary, lakeDone, pillars, pillarGot, bloodQuestDone, fiveWins };
  }

  function renderEndingTab() {
    const st = endingStatus();
    const lakeQ = ctx.byId.get('lake');
    const bloodQ = ctx.byId.get('blood');

    const pillarRows = st.pillars.map(p => {
      const checked = ctx.clDone.has(p.id);
      const rName = ctx.regions[p.region] || '';
      return `<div class="ov-row ${checked ? 'done' : ''}">
        <button type="button" class="ov-chk ${checked ? 'on' : ''}" data-ov-collect="${esc(p.id)}" aria-pressed="${checked}" aria-label="${checked ? '取消勾选' : '勾选'} ${esc(p.name)}">${checked ? '✓' : ''}</button>
        <div class="ov-row-main">
          <div class="ov-row-top">
            <span class="ov-row-name">${esc(p.name)}</span>
            <span class="ov-row-tag">${esc(rName)}</span>
          </div>
          <span class="ov-row-sub">${esc(p.hint)}</span>
        </div>
        <button type="button" class="ov-loc" data-ov-jump-collect="${esc(p.id)}" title="在全收集视图定位">${ico('pin')}定位</button>
      </div>`;
    }).join('');

    const gs = gateState(ctx.done);
    const anchorQ = gs.gate && ctx.byId.get(gs.gate.anchorQuest);
    const gateNote = gs.gate
      ? `<section class="ov-gate-now" data-gate-index="${gs.index}">
          <div class="ov-gate-text">
            <strong>当前关口：${esc(gs.gate.title)}</strong>
            <span>依据：主线《${esc(anchorQ?.name || gs.gate.anchorQuest)}》尚未勾选。地图上红点为当前必清，黄圈为后续关口。</span>
          </div>
          <button type="button" class="ov-mini-btn" data-ov-quest="${esc(gs.gate.anchorQuest)}" aria-pressed="false">标记《${esc(anchorQ?.name || gs.gate.anchorQuest)}》已完成</button>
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
      const undoBtn = anchorDone
        ? `<button type="button" class="ov-mini-btn on" data-ov-quest="${esc(cp.anchorQuest)}" aria-pressed="true" title="取消勾选主线《${esc(cpAnchor?.name || cp.anchorQuest)}》">✓ 《${esc(cpAnchor?.name || cp.anchorQuest)}》</button>`
        : '';
      return `<section class="ov-sec ov-cp ${allDone ? 'all-done' : ''} cp-${phase}">
        <div class="ov-sec-head">
          <div>
            <h3>${esc(cp.title)}<span class="ov-cp-phase">${phaseText}</span></h3>
            <p class="ov-sec-desc">${esc(cp.desc)}</p>
          </div>
          <span class="ov-cp-acts">${undoBtn}<span class="ov-count ${allDone ? 'ok' : ''}">${finished}/${items.length}</span></span>
        </div>
        <div class="ov-list">
          ${items.map(q => {
            const checked = ctx.done.has(q.id);
            const rName = ctx.regions[ctx.marks[q.pins[0][0]][0]] || '';
            const missed = gs.byQuest.get(q.id)?.state === 'missed';
            const tip = (missed ? '关口已过，可能已关闭。' : '') + (q.warning || q.intro);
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
        </div>
      </section>`;
    }).join('');

    return `
      <section class="ov-banner ${st.tone}">
        <div class="ov-banner-head">
          <span class="f-kind t-end">${ico('end')}真结局推演</span>
          <strong>${esc(st.title)}</strong>
        </div>
        <p>${esc(st.summary)}</p>
        <p class="ov-footnote">注：结局分支在断魂山与冷荼开战前锁定；六十六天模式耗尽天数为「饮恨」。</p>
      </section>

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>真结局两项核心条件</h3>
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
                <span class="ov-row-name">《湖心秘密》取得紫金之花</span>
                <span class="ov-row-tag">梅谷湖</span>
              </div>
              <span class="ov-row-sub">六瓣萤火之花 → 四面具开护法四像镜 → 击败风雪刀客并装入阴阳双眼 → 回镜花水月找虚空取紫金之花。</span>
            </div>
            <button type="button" class="ov-loc" data-ov-jump-quest="lake">${ico('pin')}定位</button>
          </div>` : ''}
        </div>
        <div class="ov-subhead">
          <span>《血脉觉醒》五龙柱试炼（${st.pillarGot}/${st.pillars.length} 胜）</span>
          <span class="ov-subhead-acts">
            ${bloodQ ? `<button type="button" class="ov-mini-btn ${st.bloodQuestDone ? 'on' : ''}" data-ov-quest="blood" aria-pressed="${st.bloodQuestDone}">${st.bloodQuestDone ? '✓ 任务已标完' : '标完《血脉觉醒》'}</button>` : ''}
            <button type="button" class="ov-mini-btn" data-ov-jump-quest="blood">${ico('pin')}看任务卡</button>
          </span>
        </div>
        <div class="ov-list">${pillarRows}</div>
      </section>

      ${gateNote}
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

  function renderBackupTab() {
    const snap = PBZProgress.exportSnapshot();
    const m = snap.modes;
    const stepCount = Array.isArray(m.qstep) ? m.qstep.length : 0;
    const noticeHtml = backupNotice
      ? `<div class="ov-notice ${backupNotice.ok ? 'ok' : 'err'}" role="status">${esc(backupNotice.text)}</div>`
      : '';
    return `
      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>当前本地进度快照</h3>
            <p class="ov-sec-desc">所有勾选均保存在本机浏览器 localStorage，跨设备或清理浏览器前建议导出 JSON 备份。</p>
          </div>
        </div>
        <div class="ov-snap-stats">
          <span>任务完成 <b>${(m.quest || []).length}</b></span>
          <span>流程步骤 <b>${stepCount}</b></span>
          <span>收集条目 <b>${(m.collect || []).length}</b></span>
          <span>速通步骤 <b>${(m.speedrun || []).length}</b></span>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn primary" data-ov-export-file>${ico('download')}下载 JSON 备份文件</button>
          <button type="button" class="ov-btn" data-ov-copy-json>${ico('link')}复制备份文本</button>
        </div>
      </section>

      <section class="ov-sec">
        <div class="ov-sec-head">
          <div>
            <h3>导入与恢复进度</h3>
            <p class="ov-sec-desc">仅接收本手册已知白名单编号，异常或未知字段会自动忽略；支持合并叠加或完全覆盖。</p>
          </div>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn" data-ov-pick-file>${ico('upload')}从 JSON 文件读取</button>
          <input type="file" id="ov-file-input" accept="application/json,.json" hidden>
        </div>
        <textarea id="ov-import-text" class="ov-textarea" rows="5" spellcheck="false" placeholder="也可直接在此粘贴导出的 JSON 备份文本…">${esc(backupDraft)}</textarea>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn primary" data-ov-import="merge">合并导入（保留现有）</button>
          <button type="button" class="ov-btn" data-ov-import="replace">覆盖导入（完全还原）</button>
        </div>
        ${noticeHtml}
      </section>

      <section class="ov-sec ov-danger">
        <div class="ov-sec-head">
          <div>
            <h3>重置本地进度</h3>
            <p class="ov-sec-desc">清空当前所有任务、步骤、全收集与速通勾选记录。建议先导出备份。</p>
          </div>
        </div>
        <div class="ov-btn-row">
          <button type="button" class="ov-btn danger ${resetArmed ? 'armed' : ''}" data-ov-reset>${resetArmed ? '再次点击确认清空全部进度' : '清空全部进度'}</button>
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
    modalEl.querySelectorAll('[data-ov-tab]').forEach(btn => {
      const on = btn.dataset.ovTab === tab;
      btn.setAttribute('aria-selected', String(on));
      btn.classList.toggle('active', on);
    });
    const scroll = bodyEl.scrollTop;
    const focusInfo = captureBodyFocus();
    if (tab === 'ending') bodyEl.innerHTML = renderEndingTab();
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
  }

  function downloadBackup() {
    const json = JSON.stringify(PBZProgress.exportSnapshot(), null, 2);
    const now = new Date();
    const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pbz-progress-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupNotice = { ok: true, text: `已生成备份文件 pbz-progress-${stamp}.json。` };
    render();
    ctx.showToast?.('已下载进度备份文件');
  }

  function copyBackup() {
    const json = JSON.stringify(PBZProgress.exportSnapshot());
    const okMsg = () => {
      backupNotice = { ok: true, text: '备份 JSON 已复制到剪贴板。' };
      render();
      ctx.showToast?.('已复制进度备份');
    };
    const failMsg = () => {
      backupDraft = json;
      backupNotice = { ok: false, text: '剪贴板不可用，已将备份填入下方输入框，请手动复制。' };
      render();
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(json).then(okMsg, failMsg);
    } else {
      const ta = document.createElement('textarea');
      ta.value = json;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:-999px;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch {}
      ta.remove();
      if (ok) okMsg(); else failMsg();
    }
  }

  function runImport(replace) {
    const ta = document.getElementById('ov-import-text');
    const raw = (ta ? ta.value : backupDraft).trim();
    backupDraft = raw;
    if (!raw) {
      backupNotice = { ok: false, text: '请先选择 JSON 备份文件，或在输入框粘贴备份文本。' };
      render();
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      backupNotice = { ok: false, text: 'JSON 格式解析失败，请确认备份内容完整。' };
      render();
      return;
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
    backupNotice = { ok: true, text: `${replace ? '覆盖' : '合并'}导入完成：${summary}。` };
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
    const removed = PBZProgress.resetAll();
    backupNotice = { ok: true, text: removed ? `已清空 ${removed} 项本地进度记录。` : '当前没有任何已保存的进度记录。' };
    if (ctx.onProgressChange) ctx.onProgressChange();
    else render();
    ctx.showToast?.('已清空本地进度');
  }

  function open(initialTab) {
    if (!modalEl || !ctx) return;
    if (initialTab && ['ending', 'regions', 'backup'].includes(initialTab)) tab = initialTab;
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
      const tabBtn = e.target.closest('[data-ov-tab]');
      if (tabBtn) {
        tab = tabBtn.dataset.ovTab;
        resetArmed = false;
        bodyEl.scrollTop = 0;
        render();
        return;
      }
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
    });

    modalEl.addEventListener('change', e => {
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
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key !== 'Tab') return;
      const focusable = [...modalEl.querySelectorAll('button:not(:disabled),textarea,input:not([hidden]),[tabindex]:not([tabindex="-1"])')]
        .filter(el => el.getClientRects().length);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  return { init, open, close, isOpen, gateState, refresh: () => { updateTriggerBadge(); if (isOpen()) render(); } };
})();
