/* 玩法视图模块：管理速通模式与全收集模式的数据状态、面板与地图覆盖物绘制。 */
'use strict';
window.PBZModes = (() => {
  const SR_STORE = 'pbz_speedrun_done_v1';
  const CL_STORE = 'pbz_collectibles_v1';

  const loadSet = key => { try { return new Set(JSON.parse(localStorage.getItem(key) || '[]')); } catch { return new Set(); } };
  const saveSet = (key, set) => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch {} };

  const srDone = loadSet(SR_STORE);
  const clDone = loadSet(CL_STORE);

  const state = {
    mode: 'quest', // 'quest' | 'speedrun' | 'collect'
    routeId: SPEEDRUN_ROUTES[0].id,
    stepIndex: 0,
    showOptional: false,
    collectCat: '全部',
    onlyMissing: false,
    activeCollectId: null
  };

  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  function activeRoute() {
    return SPEEDRUN_ROUTES.find(r => r.id === state.routeId) || SPEEDRUN_ROUTES[0];
  }

  function visibleSteps() {
    const r = activeRoute();
    return state.showOptional ? r.steps : r.steps.filter(s => s.required);
  }

  function currentStep() {
    const steps = visibleSteps();
    if (!steps.length) return null;
    if (state.stepIndex >= steps.length) state.stepIndex = steps.length - 1;
    if (state.stepIndex < 0) state.stepIndex = 0;
    return steps[state.stepIndex];
  }

  function regionCollectibles(region = 254) {
    return COLLECTIBLES.filter(c => c.region === region);
  }

  function visibleCollectibles(region = 254) {
    return regionCollectibles(region).filter(c =>
      (state.collectCat === '全部' || c.category === state.collectCat) &&
      (!state.onlyMissing || !clDone.has(c.id))
    );
  }

  function toggleSpeedrunStep(stepId) {
    if (srDone.has(stepId)) srDone.delete(stepId); else srDone.add(stepId);
    saveSet(SR_STORE, srDone);
  }

  function toggleCollectible(itemId) {
    if (clDone.has(itemId)) clDone.delete(itemId); else clDone.add(itemId);
    saveSet(CL_STORE, clDone);
  }

  function renderModeBar() {
    const bar = document.getElementById('modebar');
    const filters = document.getElementById('filters');
    if (state.mode === 'quest') {
      bar.hidden = true;
      bar.innerHTML = '';
      filters.hidden = false;
      return;
    }
    filters.hidden = true;
    bar.hidden = false;
    if (state.mode === 'speedrun') {
      const steps = visibleSteps();
      const step = currentStep();
      const doneCount = steps.filter(s => srDone.has(s.id)).length;
      bar.innerHTML = `
        <span class="mb-tag sr">速通视图</span>
        <span>${esc(activeRoute().name)}</span>
        <span class="mb-stat">第 ${state.stepIndex + 1}/${steps.length} 步 · 已过 ${doneCount}</span>
        <button class="mb-toggle" data-sr-opt aria-pressed="${state.showOptional}">含可选分支</button>
      `;
    } else {
      const all = regionCollectibles(254);
      const got = all.filter(c => clDone.has(c.id)).length;
      bar.innerHTML = `
        <span class="mb-tag cl">全收集视图</span>
        <span>庞镇 · 戏梦山庄</span>
        <span class="mb-stat">${got} / ${all.length}</span>
        <button class="mb-toggle" data-cl-missing aria-pressed="${state.onlyMissing}">仅看未收集</button>
      `;
    }
  }

  function renderModePanel(hooks) {
    const panel = document.getElementById('mode-panel');
    if (state.mode === 'quest') {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    panel.hidden = false;
    if (state.mode === 'speedrun') {
      const route = activeRoute();
      const steps = visibleSteps();
      const doneCount = steps.filter(s => srDone.has(s.id)).length;
      const pct = steps.length ? Math.round(doneCount / steps.length * 100) : 0;
      panel.innerHTML = `
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">${esc(route.name)}</span>
            <span class="f-kind k-主线">切片</span>
          </div>
          <p class="mp-sub">${esc(route.summary)}</p>
          <div class="mp-progress">
            <span>进度 ${doneCount}/${steps.length}</span>
            <span class="mp-bar sr"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-body">
          ${steps.map((s, idx) => {
            const active = idx === state.stepIndex;
            const isDone = srDone.has(s.id);
            const prereqs = (s.prereqs || []).map(p =>
              `<button class="sr-chip prereq" data-sr-quest="${p.questId || ''}">${esc(p.label)}</button>`
            ).join('');
            const entities = (s.entities || []).map(eid => {
              const ent = window.PBZCodex.byId.get(eid);
              return ent ? `<button class="sr-chip codex" data-open-codex="${eid}">${ico('clue')}图鉴 · ${esc(ent.name)}</button>` : '';
            }).join('');
            return `<article class="sr-step ${active ? 'active' : ''} ${isDone ? 'done' : ''}" data-sr-card="${idx}">
              <div class="sr-top">
                <span class="sr-num">${String(idx + 1).padStart(2, '0')}</span>
                <button class="sr-head-btn" data-sr-step="${idx}">${esc(s.title)}${!s.required ? '<span class="sr-opt-badge">可选</span>' : ''}</button>
                <button class="sr-chk ${isDone ? 'on' : ''}" data-sr-done="${s.id}" aria-pressed="${isDone}">${isDone ? '✓' : '过'}</button>
              </div>
              <p class="sr-note">${esc(s.note)}</p>
              <div class="sr-links">${prereqs}${entities}</div>
            </article>`;
          }).join('')}
        </div>
        <div class="mp-foot">
          <button data-sr-nav="-1" ${state.stepIndex <= 0 ? 'disabled' : ''}>上一步</button>
          <button class="primary" data-sr-nav="1" ${state.stepIndex >= steps.length - 1 ? 'disabled' : ''}>下一步</button>
        </div>
      `;
    } else {
      const all = regionCollectibles(254);
      const got = all.filter(c => clDone.has(c.id)).length;
      const pct = all.length ? Math.round(got / all.length * 100) : 0;
      const cats = ['全部', '珍宝', '记忆碎片', '藏身处', '试炼与龙柱'];
      const items = visibleCollectibles(254);
      const zhangLocal = all.filter(c => c.group === 'zhang-treasures');
      const zhangGot = zhangLocal.filter(c => clDone.has(c.id)).length;
      panel.innerHTML = `
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">庞镇 · 戏梦山庄 全收集</span>
            <span class="f-kind k-收集">${got}/${all.length}</span>
          </div>
          <div class="mp-progress">
            <span>本区完成率 ${pct}%</span>
            <span class="mp-bar"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-cats" role="group" aria-label="收集品分类">
          ${cats.map(cat => `<button class="mp-cat" data-cl-cat="${cat}" aria-pressed="${state.collectCat === cat}">${cat}</button>`).join('')}
        </div>
        <div class="mp-body">
          <div class="cl-group-note">跨区统计口径：《妙手空空》本区已勾 ${zhangGot}/${zhangLocal.length} 件（全图共 16 件，按单件唯一编号记录，跨区不重复计数）。</div>
          ${items.length ? items.map(c => {
            const isDone = clDone.has(c.id);
            const active = state.activeCollectId === c.id;
            const ent = c.entityId ? window.PBZCodex.byId.get(c.entityId) : null;
            return `<div class="cl-item ${active ? 'active' : ''} ${isDone ? 'done' : ''}" data-cl-row="${c.id}">
              <button class="cl-check ${isDone ? 'on' : ''}" data-cl-toggle="${c.id}" aria-pressed="${isDone}" aria-label="勾选 ${esc(c.name)}">${isDone ? '✓' : ''}</button>
              <div class="cl-main">
                <div class="cl-name-row">
                  <span class="cl-name">${esc(c.name)}</span>
                  <span class="cx-tag">${esc(c.category)}</span>
                </div>
                <span class="cl-hint">${esc(c.hint)}</span>
                <div class="cl-actions">
                  <button class="p-loc-btn ${active ? 'active' : ''}" data-cl-focus="${c.id}">${ico('pin')}定位</button>
                  ${ent ? `<button class="p-codex-btn" data-open-codex="${ent.id}">${ico('clue')}图鉴 · ${esc(ent.name)}</button>` : ''}
                </div>
              </div>
            </div>`;
          }).join('') : '<p class="mp-sub">当前筛选条件下已无未收集条目。</p>'}
        </div>
      `;
    }
  }

  function drawOverlay({ mapPoint, sx, sy, place, taken, textWidth }) {
    if (state.mode === 'speedrun') {
      const steps = visibleSteps();
      const coords = steps.map(s => {
        const [wx, wy] = mapPoint(s.pinId);
        return [sx(wx), sy(wy)];
      });
      const lines = [];
      for (let i = 0; i < coords.length - 1; i++) {
        const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
        const cls = i === state.stepIndex ? 'sr-route-active' : 'sr-route-line';
        const marker = i === state.stepIndex ? 'marker-end="url(#arrow-end)"' : 'marker-end="url(#arrow-main)"';
        lines.push(`<path class="${cls}" d="M${x1} ${y1}L${x2} ${y2}" ${marker}/>`);
      }
      document.getElementById('lines').innerHTML = lines.join('');

      const nodes = steps.map((s, idx) => {
        const [x, y] = coords[idx];
        const label = `${String(idx + 1).padStart(2, '0')} ${s.short || s.title}`;
        const w = Math.ceil(textWidth(label, 12)) + 22, h = 24;
        const b = place(x, y, w, h, taken);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        const active = idx === state.stepIndex, isDone = srDone.has(s.id);
        return `<g tabindex="0" role="button" data-sr-step="${idx}" class="sr-node ${active ? 'active' : ''} ${isDone ? 'done' : ''} ${!s.required ? 'opt' : ''}" aria-label="速通第${idx + 1}步：${esc(s.title)}">
          <path class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <circle cx="${x}" cy="${y}" r="${active ? 6 : 4.5}" fill="${active ? '#e05c45' : isDone ? '#52b88d' : '#cfa968'}" stroke="#121619" stroke-width="1.6"/>
          <rect class="sr-badge-bg" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="5"/>
          <text x="${b.x + 10}" y="${b.y + 16}">${esc(label)}</text>
        </g>`;
      });
      document.getElementById('labels').innerHTML = nodes.join('');
      return true;
    }

    if (state.mode === 'collect') {
      document.getElementById('lines').innerHTML = '';
      const items = visibleCollectibles(254);
      const nodes = items.map(c => {
        const [wx, wy] = mapPoint(c.pinId), x = sx(wx), y = sy(wy);
        const isDone = clDone.has(c.id), active = state.activeCollectId === c.id;
        const prefix = isDone ? '✓ ' : '· ';
        const label = prefix + c.name;
        const w = Math.ceil(textWidth(label, 11.5)) + 16, h = 22;
        const b = place(x, y, w, h, taken);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        return `<g tabindex="0" role="button" data-cl-focus="${c.id}" class="cl-node ${active ? 'active' : ''} ${isDone ? 'done' : ''}" aria-label="${esc(c.name)}${isDone ? '（已收集）' : '（未收集）'}">
          <path class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <circle cx="${x}" cy="${y}" r="${active ? 5.5 : 4}" fill="${isDone ? '#52b88d' : '#62ccb7'}" stroke="#121619" stroke-width="1.5"/>
          <rect class="cl-pill" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="11"/>
          <text x="${b.x + 8}" y="${b.y + 15}">${esc(label)}</text>
        </g>`;
      });
      document.getElementById('labels').innerHTML = nodes.join('');
      return true;
    }
    return false;
  }

  function clampVal(n, a, b) { return Math.max(a, Math.min(b, n)); }

  return {
    state,
    srDone,
    clDone,
    activeRoute,
    visibleSteps,
    currentStep,
    regionCollectibles,
    visibleCollectibles,
    toggleSpeedrunStep,
    toggleCollectible,
    renderModeBar,
    renderModePanel,
    drawOverlay
  };
})();
