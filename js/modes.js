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

  function view(scope, regions, marks) {
    const routes = SPEEDRUN_ROUTES.filter(r => !scope || r.steps.some(s => marks[s.pinId][0] === scope));
    const route = routes.find(r => r.id === state.routeId) || routes.find(r => r.region === scope) || routes[0];
    const steps = route?.steps.filter(s => state.showOptional || s.required) || [];
    const saved = Math.min(route?.id === state.routeId ? state.stepIndex : 0, Math.max(0, steps.length - 1));
    const firstLocal = steps.findIndex(s => marks[s.pinId][0] === scope);
    const index = scope && firstLocal !== -1 && marks[steps[saved].pinId][0] !== scope ? firstLocal : saved;
    const all = COLLECTIBLES.filter(c => !scope || c.region === scope);
    const cats = ['全部', ...new Set(all.map(c => c.category))];
    const category = cats.includes(state.collectCat) ? state.collectCat : '全部';
    const matching = all.filter(c => category === '全部' || c.category === category);
    const items = matching.filter(c => !state.onlyMissing || !clDone.has(c.id));
    return {route, routes, steps, index, all, cats, category, items, scope, marks, name: regions[scope] || '全图'};
  }

  function toggleSpeedrunStep(stepId) {
    if (srDone.has(stepId)) srDone.delete(stepId); else srDone.add(stepId);
    saveSet(SR_STORE, srDone);
  }

  function toggleCollectible(itemId) {
    if (clDone.has(itemId)) clDone.delete(itemId); else clDone.add(itemId);
    saveSet(CL_STORE, clDone);
  }

  function renderModeBar(view) {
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
      const {route, steps, index} = view;
      const doneCount = steps.filter(s => srDone.has(s.id)).length;
      bar.innerHTML = `
        <span class="mb-tag sr">速通视图</span>
        <span class="mb-name">${esc(route?.name || view.name)}</span>
        <span class="mb-stat">${steps.length ? `第 ${index + 1}/${steps.length} 步 · 已过 ${doneCount}` : '尚未覆盖'}</span>
        <button class="mb-toggle" data-sr-opt aria-pressed="${state.showOptional}">含可选分支</button>
      `;
    } else {
      const {all} = view;
      const got = all.filter(c => clDone.has(c.id)).length;
      bar.innerHTML = `
        <span class="mb-tag cl">全收集视图</span>
        <span class="mb-name">${esc(view.name)}</span>
        <span class="mb-stat">${got} / ${all.length}</span>
        <button class="mb-toggle" data-cl-missing aria-pressed="${state.onlyMissing}">仅看未收集</button>
      `;
    }
  }

  function refreshPanel(view) {
    const panel = document.getElementById('mode-panel');
    const body = panel.querySelector('.mp-body');
    const scroll = body?.scrollTop || 0;
    const active = document.activeElement;
    const key = panel.contains(active) && [...active.attributes].find(a => a.name.startsWith('data-'));
    const sameMode = panel.dataset.mode === state.mode;
    const draft = panel.cloneNode(false);
    renderModePanel(view, draft);
    panel.hidden = draft.hidden;
    if (sameMode && body && draft.querySelector('.mp-body')) {
      const newBody = draft.querySelector('.mp-body');
      syncRows(body, newBody, '[data-sr-card],[data-cl-row]');
      for (const fresh of draft.children) {
        if (fresh === newBody) continue;
        const old = panel.querySelector(`:scope > .${fresh.classList[0]}`);
        if (old && !old.isEqualNode(fresh)) old.replaceWith(fresh.cloneNode(true));
      }
    } else panel.replaceChildren(...draft.children);
    panel.dataset.mode = state.mode;
    if (!sameMode) return;
    const next = panel.querySelector('.mp-body');
    if (next) next.scrollTop = scroll;
    if (key) (panel.querySelector(`[${key.name}="${CSS.escape(key.value)}"]`) || next)?.focus({preventScroll:true});
  }

  // 保留未变更的行，避免勾选时重建整个清单或地图上的其它标签。
  function syncRows(parent, draft, selector) {
    const key = el => [...el.attributes].find(a => a.name.startsWith('data-'))?.value || el.className;
    const old = new Map([...parent.children].map(el => [key(el), el]));
    let cursor = parent.firstElementChild;
    for (const fresh of [...draft.children]) {
      const id = key(fresh), prev = old.get(id);
      const row = prev?.matches(selector) && prev.isEqualNode(fresh) ? prev : fresh;
      if (prev === cursor && row !== cursor) cursor.replaceWith(row);
      else if (row !== cursor) parent.insertBefore(row, cursor);
      cursor = row.nextElementSibling;
    }
    while (cursor) { const next = cursor.nextElementSibling; cursor.remove(); cursor = next; }
  }

  function renderModePanel(view, panel) {
    if (state.mode === 'quest') {
      panel.hidden = true;
      panel.innerHTML = '';
      return;
    }
    panel.hidden = false;
    if (state.mode === 'speedrun') {
      const {route, steps, index} = view;
      if (!route) { panel.innerHTML = '<p class="mp-head">该区域尚无速通路线。</p>'; return; }
      const doneCount = steps.filter(s => srDone.has(s.id)).length;
      const pct = steps.length ? Math.round(doneCount / steps.length * 100) : 0;
      panel.innerHTML = `
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">${esc(route.name)}</span>
            <span class="f-kind k-主线">参考</span>
          </div>
          ${view.routes.length > 1 ? `<label class="sr-choice">
            <span>路线</span><select data-sr-route>${view.routes.map(r => `<option value="${esc(r.id)}" ${r.id === route.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
          </label>` : ''}
          <p class="mp-sub">${esc(route.summary)} 连线仅表示步骤顺序，不是可走路径。</p>
          <div class="mp-progress">
            <span>进度 ${doneCount}/${steps.length}</span>
            <span class="mp-bar sr"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-body" tabindex="-1">
          ${steps.map((s, idx) => {
            const active = idx === index;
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
          <button data-sr-nav="-1" ${index <= 0 ? 'disabled' : ''}>上一步</button>
          <button class="primary" data-sr-nav="1" ${index >= steps.length - 1 ? 'disabled' : ''}>下一步</button>
        </div>
      `;
    } else {
      const {all} = view;
      const got = all.filter(c => clDone.has(c.id)).length;
      const pct = all.length ? Math.round(got / all.length * 100) : 0;
      const {cats, category, items} = view;
      const zhangLocal = all.filter(c => c.group === 'zhang-treasures');
      const zhangGot = zhangLocal.filter(c => clDone.has(c.id)).length;
      panel.innerHTML = `
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">${esc(view.name)} · 收集清单</span>
            <span class="f-kind k-收集">${got}/${all.length}</span>
          </div>
          <div class="mp-progress">
            <span>已录入条目完成率 ${pct}%</span>
            <span class="mp-bar"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-cats" role="group" aria-label="收集品分类">
          ${cats.map(cat => `<button class="mp-cat" data-cl-cat="${cat}" aria-pressed="${category === cat}">${cat}</button>`).join('')}
        </div>
        <div class="mp-body" tabindex="-1">
          ${zhangLocal.length ? `<div class="cl-group-note">《妙手空空》已勾 ${zhangGot}/${zhangLocal.length} 件（此视图已录入；原任务共 ${zhangLocal[0].groupTotal} 件）。</div>` : ''}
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
          }).join('') : `<p class="mp-sub">${all.length ? '当前筛选条件下没有条目。' : '该区域尚无已录入收集品。'}</p>`}
        </div>
      `;
    }
  }

  function drawOverlay(view, { mapPoint, sx, sy, place, taken, textWidth, summarize }) {
    if (state.mode === 'speedrun') {
      const {steps, index} = view;
      const local = s => !view.scope || view.marks[s.pinId][0] === view.scope;
      const coords = steps.map(s => {
        const [wx, wy] = mapPoint(s.pinId);
        return [sx(wx), sy(wy)];
      });
      const lines = [];
      for (let i = 0; i < coords.length - 1; i++) {
        if (!local(steps[i]) || !local(steps[i+1])) continue;
        const [x1, y1] = coords[i], [x2, y2] = coords[i + 1];
        const cls = i === index ? 'sr-route-active' : 'sr-route-line';
        const marker = i === index ? 'marker-end="url(#arrow-end)"' : 'marker-end="url(#arrow-main)"';
        lines.push(`<path class="${cls}" d="M${x1} ${y1}L${x2} ${y2}" ${marker}/>`);
      }
      document.getElementById('lines').innerHTML = lines.join('');

      const nodes = steps.map((s, idx) => {
        if (!local(s)) return '';
        const [x, y] = coords[idx];
        const label = `${String(idx + 1).padStart(2, '0')} ${s.short || s.title}`;
        const w = Math.ceil(textWidth(label, 12)) + 22, h = 24;
        const b = place(x, y, w, h, taken);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        const active = idx === index, isDone = srDone.has(s.id);
        return `<g tabindex="0" role="button" data-sr-step="${idx}" class="sr-node ${active ? 'active' : ''} ${isDone ? 'done' : ''} ${!s.required ? 'opt' : ''}" aria-label="速通第${idx + 1}步：${esc(s.title)}">
          <path class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <g class="node-mark inv-s" style="transform-origin:${x}px ${y}px"><circle cx="${x}" cy="${y}" r="${active ? 6 : 4.5}" fill="${active ? '#e05c45' : isDone ? '#52b88d' : '#cfa968'}" stroke="#121619" stroke-width="1.6"/></g>
          <g class="plate inv-s" style="transform-origin:${tx}px ${ty}px"><rect class="sr-badge-bg" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="5"/><text x="${b.x + 10}" y="${b.y + 16}">${esc(label)}</text></g>
        </g>`;
      });
      renderNodes(nodes);
      return true;
    }

    if (state.mode === 'collect') {
      document.getElementById('lines').innerHTML = '';
      if (summarize) { renderNodes([]); return true; }
      const visible = new Set(view.items.map(c => c.id));
      const items = view.all;
      const nodes = items.map(c => {
        const [wx, wy] = mapPoint(c.pinId), x = sx(wx), y = sy(wy);
        const isDone = clDone.has(c.id), active = state.activeCollectId === c.id;
        const prefix = isDone ? '✓ ' : '· ';
        const label = prefix + c.name;
        const w = Math.ceil(textWidth('✓ ' + c.name, 11.5)) + 16, h = 22;
        const b = place(x, y, w, h, taken);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        if (!visible.has(c.id)) return '';
        return `<g tabindex="0" role="button" data-cl-focus="${c.id}" class="cl-node ${active ? 'active' : ''} ${isDone ? 'done' : ''}" aria-label="${esc(c.name)}${isDone ? '（已收集）' : '（未收集）'}">
          <path class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <g class="node-mark inv-s" style="transform-origin:${x}px ${y}px"><circle cx="${x}" cy="${y}" r="${active ? 5.5 : 4}" fill="${isDone ? '#52b88d' : '#62ccb7'}" stroke="#121619" stroke-width="1.5"/></g>
          <g class="plate inv-s" style="transform-origin:${tx}px ${ty}px"><rect class="cl-pill" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="11"/><text x="${b.x + 8}" y="${b.y + 15}">${esc(label)}</text></g>
        </g>`;
      });
      renderNodes(nodes);
      return true;
    }
    return false;
  }

  function renderNodes(nodes) {
    const labels = document.getElementById('labels');
    const draft = labels.cloneNode(false);
    draft.innerHTML = nodes.join('');
    syncRows(labels, draft, '.sr-node,.cl-node');
  }

  function clampVal(n, a, b) { return Math.max(a, Math.min(b, n)); }

  return {
    state,
    srDone,
    clDone,
    view,
    toggleSpeedrunStep,
    toggleCollectible,
    renderModeBar,
    renderModePanel: refreshPanel,
    drawOverlay
  };
})();
