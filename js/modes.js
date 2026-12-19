/* 玩法视图模块：管理速通模式与全收集模式的数据状态、面板与地图覆盖物绘制。 */
'use strict';
window.PBZModes = (() => {
  const srStore = PBZProgress.createStore(
    'speedrun', 'pbz_speedrun_done_v1', SPEEDRUN_ROUTES.flatMap(route => route.steps.map(step => step.id))
  );
  const clStore = PBZProgress.createStore(
    'collect', 'pbz_collectibles_v1', COLLECTIBLES.map(item => item.id)
  );
  const { done: srDone, toggle: toggleSpeedrunStep } = srStore;
  const { done: clDone, toggle: toggleCollectible } = clStore;

  const state = {
    mode: 'quest', // 'quest' | 'speedrun' | 'collect'
    routeId: SPEEDRUN_ROUTES[0].id,
    stepId: null,
    showOptional: false,
    collectCat: '全部',
    onlyMissing: false
  };

  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  function view(scope, regions, marks, locatedCollectId, { locked = false, canConceal = false } = {}) {
    if (locked && state.mode !== 'quest') return { locked: true };
    const routes = SPEEDRUN_ROUTES.filter(r => !scope || r.steps.some(s => marks[s.pinId][0] === scope));
    const route = routes.find(r => r.id === state.routeId) || routes.find(r => r.region === scope) || routes[0];
    const steps = route?.steps.filter(s => state.showOptional || s.required) || [];
    // 编号不随地区或可选步骤筛选改变。若当前步骤已隐藏，回到之前最近的可见步骤。
    const savedPosition = route?.id === state.routeId ? route.steps.findIndex(s => s.id === state.stepId) : -1;
    const saved = savedPosition < 0 ? 0 : Math.max(0,
      route.steps.slice(0, savedPosition + 1).filter(s => state.showOptional || s.required).length - 1);
    const firstLocal = steps.findIndex(s => marks[s.pinId][0] === scope);
    const index = scope && firstLocal !== -1 && marks[steps[saved].pinId][0] !== scope ? firstLocal : saved;
    const all = COLLECTIBLES.filter(c => !scope || c.region === scope);
    const cats = ['全部', ...new Set(all.map(c => c.category))];
    const category = cats.includes(state.collectCat) ? state.collectCat : '全部';
    const matching = all.filter(c => category === '全部' || c.category === category);
    const items = matching.filter(c => !state.onlyMissing || !clDone.has(c.id));
    const locatedCollect = items.find(c => c.id === locatedCollectId);
    return {route, routes, steps, index, all, cats, category, items, locatedCollect, scope, marks, regions, canConceal, name: regions[scope] || '全图'};
  }

  function refreshPanel(view) {
    const panel = document.getElementById('mode-panel');
    const body = panel.querySelector('.mp-body');
    const scroll = body?.scrollTop || 0;
    const active = document.activeElement;
    const key = panel.contains(active) && [...active.attributes].find(a => a.name.startsWith('data-'));
    const sameMode = panel.dataset.mode === state.mode && panel.dataset.locked === String(Boolean(view.locked));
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
    panel.dataset.locked = String(Boolean(view.locked));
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
    if (view.locked) {
      const label = state.mode === 'speedrun' ? '速通' : '全收集';
      const count = state.mode === 'speedrun' ? srDone.size : clDone.size;
      panel.innerHTML = `
        <div class="mp-head">
          <div class="mp-head-row"><span class="mp-title">${label} · 防剧透</span>
            <button type="button" class="mp-toggle" data-mode-reveal>查看${label}攻略（含剧透）</button></div>
          <p class="mp-sub">已记录 ${count} 项进度。路线、地点和攻略提示已隐藏。</p>
        </div>`;
      return;
    }
    const conceal = view.canConceal ? '<button type="button" class="mp-toggle" data-mode-conceal>重新遮住</button>' : '';
    if (state.mode === 'speedrun') {
      const {route, steps, index} = view;
      if (!route) { panel.innerHTML = '<p class="mp-head">该区域尚无速通路线。</p>'; return; }
      const doneCount = steps.filter(s => srDone.has(s.id)).length;
      const pct = steps.length ? Math.round(doneCount / steps.length * 100) : 0;
      const shortRegion = r => (view.regions?.[r] || '').split(' · ')[0];
      panel.innerHTML = `
        <button type="button" class="m-grab" id="mode-grab" aria-label="展开或收起抽屉"></button>
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">${esc(route.name)}</span>
            <span class="mp-head-acts">${conceal}
              <button class="mp-toggle" data-sr-opt aria-pressed="${state.showOptional}">含可选分支</button>
              <button type="button" class="mp-icon-btn" data-copy-link aria-label="复制当前速通链接" title="复制直达链接">${ico('link')}</button>
            </span>
          </div>
          ${view.routes.length > 1 ? `<label class="sr-choice">
            <span>路线</span><select data-sr-route>${view.routes.map(r => `<option value="${esc(r.id)}" ${r.id === route.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
          </label>` : ''}
          <div class="mp-progress">
            <span>第 ${index + 1}/${steps.length} 步 · 已完成 ${doneCount}</span>
            <span class="mp-bar sr"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-body" tabindex="-1">
          ${steps.map((s, idx) => {
            const active = idx === index;
            const isDone = srDone.has(s.id);
            const isDerived = srStore.isDerived(s.id);
            const stepRegion = view.marks[s.pinId][0];
            const crossBadge = view.scope && stepRegion !== view.scope
              ? `<span class="sr-region-badge">${esc(shortRegion(stepRegion))}</span>`
              : '';
            const prereqs = (s.prereqs || []).map(p =>
              `<button class="sr-chip prereq" data-sr-quest="${p.questId || ''}">${esc(p.label)}</button>`
            ).join('');
            return `<article class="sr-step ${active ? 'active' : ''} ${isDone ? 'done' : ''}" data-sr-card="${idx}">
              <div class="sr-top">
                <span class="sr-num">${String(idx + 1).padStart(2, '0')}</span>
                <button class="sr-head-btn" data-sr-step="${idx}">${esc(s.title)}${crossBadge}${!s.required ? '<span class="sr-opt-badge">可选</span>' : ''}</button>
                <button class="sr-chk ${isDone ? 'on' : ''}${isDerived ? ' derived' : ''}" data-sr-done="${s.id}" aria-pressed="${isDone}"${isDerived ? ' title="已按 Steam 成就推算，点击可手动取消"' : ''} aria-label="${isDone ? '取消完成' : '标记完成'} ${esc(s.title)}">${isDone ? '✓ 已过' : '标为已过'}</button>
              </div>
              <p class="sr-note">${esc(s.note)}</p>
              ${prereqs ? `<div class="sr-links">${prereqs}</div>` : ''}
            </article>`;
          }).join('')}
          <p class="mp-sub mp-disclaimer">${esc(route.summary.replace(/（未计时验证）/g, ''))} <span>连线仅示步骤先后。</span></p>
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
      const zhangTotal = zhangLocal.length ? zhangLocal[0].groupTotal : 0;
      const zhangAllGot = zhangLocal.length ? COLLECTIBLES.filter(c => c.group === 'zhang-treasures' && clDone.has(c.id)).length : 0;
      const zhangNote = !zhangLocal.length ? '' : view.scope
        ? `《妙手空空》本区已勾 ${zhangGot}/${zhangLocal.length} 件 · 全图 ${zhangAllGot}/${zhangTotal}`
        : `《妙手空空》全图已勾 ${zhangAllGot}/${zhangTotal} 件`;
      panel.innerHTML = `
        <button type="button" class="m-grab" id="mode-grab" aria-label="展开或收起抽屉"></button>
        <div class="mp-head">
          <div class="mp-head-row">
            <span class="mp-title">${esc(view.name)} · 收集清单</span>
            <span class="mp-head-acts">${conceal}
              <button class="mp-toggle" data-cl-missing aria-pressed="${state.onlyMissing}">仅看未收集</button>
              <button type="button" class="mp-icon-btn" data-copy-link aria-label="复制当前收集链接" title="复制直达链接">${ico('link')}</button>
            </span>
          </div>
          <div class="mp-progress">
            <span>已收集 ${got}/${all.length}</span>
            <span class="mp-bar"><i style="width:${pct}%"></i></span>
          </div>
        </div>
        <div class="mp-cats" role="group" aria-label="收集品分类">
          ${cats.map(cat => `<button class="mp-cat" data-cl-cat="${cat}" aria-pressed="${category === cat}">${cat}</button>`).join('')}
        </div>
        <div class="mp-body" tabindex="-1">
          ${zhangNote ? `<div class="cl-group-note">${zhangNote}</div>` : ''}
          ${items.length ? items.map(c => {
            const isDone = clDone.has(c.id);
            const isDerived = clStore.isDerived(c.id);
            const active = view.locatedCollect === c;
            return `<div class="cl-item ${active ? 'active' : ''} ${isDone ? 'done' : ''}" data-cl-row="${c.id}">
              <button class="cl-check ${isDone ? 'on' : ''}${isDerived ? ' derived' : ''}" data-cl-toggle="${c.id}" aria-pressed="${isDone}"${isDerived ? ' title="已按 Steam 成就推算，点击可手动取消"' : ''} aria-label="勾选 ${esc(c.name)}">${isDone ? '✓' : ''}</button>
              <div class="cl-main">
                <div class="cl-name-row">
                  <span class="cl-name">${esc(c.name)}</span>
                  <span class="cl-category">${esc(c.category)}</span>
                  <button type="button" class="p-loc-btn cl-locate ${active ? 'active' : ''}" data-cl-focus="${c.id}" aria-label="定位 ${esc(c.name)}" title="定位">${ico('pin')}</button>
                </div>
                <span class="cl-hint">${esc(c.hint)}</span>
              </div>
            </div>`;
          }).join('') : `<p class="mp-sub">${all.length ? '当前筛选条件下没有条目。' : '该区域尚无已录入收集品。'}</p>`}
        </div>
      `;
    }
  }

  function drawOverlay(view, { mapPoint, sx, sy, place, taken, textWidth, summarize, collectCompact = false }) {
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
        lines.push(`<path data-map-scale class="${cls}" d="M${x1} ${y1}L${x2} ${y2}" ${marker}/>`);
      }

      // 预先将全部可见步骤坐标点写入避让区域，防止标牌遮挡相邻圆点。
      for (let i = 0; i < coords.length; i++) {
        if (!local(steps[i])) continue;
        const [x, y] = coords[i];
        taken.push({ x: x - 7, y: y - 7, w: 14, h: 14 });
      }
      const nodes = steps.map((s, idx) => {
        if (!local(s)) return '';
        const [x, y] = coords[idx];
        const label = `${String(idx + 1).padStart(2, '0')} ${s.short || s.title}`;
        const w = Math.ceil(textWidth(label, 12)) + 22, h = 24;
        const b = place(x, y, w, h, taken);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        const active = idx === index, isDone = srDone.has(s.id);
        return `<g tabindex="0" role="button" data-sr-step="${idx}" class="sr-node ${active ? 'active' : ''} ${isDone ? 'done' : ''} ${!s.required ? 'opt' : ''}" aria-label="速通第${idx + 1}步：${esc(s.title)}">
          <path data-map-scale class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <g class="node-mark" data-ax="${x}" data-ay="${y}"><circle cx="${x}" cy="${y}" r="${active ? 6 : 4.5}" fill="${active ? '#e05c45' : isDone ? '#52b88d' : '#cfa968'}" stroke="#121619" stroke-width="1.6"/></g>
          <g class="plate" data-ax="${tx}" data-ay="${ty}"><rect class="sr-badge-bg" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="5"/><text x="${b.x + 10}" y="${b.y + 16}">${esc(label)}</text></g>
        </g>`;
      });

      // 单区速通视图中，为跨区衔接的前后步骤绘制可点击路牌与虚线指引。
      if (view.scope) {
        const shortRegion = r => (view.regions?.[r] || '').split(' · ')[0];
        const exits = [];
        for (let i = 0; i < steps.length - 1; i++) {
          const aLocal = local(steps[i]), bLocal = local(steps[i + 1]);
          if (aLocal && !bLocal) {
            const toRegion = view.marks[steps[i + 1].pinId][0];
            exits.push({
              kind: 'out',
              fromIdx: i,
              toIdx: i + 1,
              regionName: shortRegion(toRegion),
              label: `去${shortRegion(toRegion)} · 第${i + 2}步 →`,
              active: i === index
            });
          } else if (!aLocal && bLocal) {
            const fromRegion = view.marks[steps[i].pinId][0];
            exits.push({
              kind: 'in',
              fromIdx: i + 1,
              toIdx: i,
              regionName: shortRegion(fromRegion),
              label: `← 接${shortRegion(fromRegion)} · 第${i + 1}步`,
              active: i + 1 === index
            });
          }
        }
        for (const ex of exits) {
          const [ax, ay] = coords[ex.fromIdx];
          const w = Math.ceil(textWidth(ex.label, 11.5)) + 20, h = 23;
          const b = place(ax, ay, w, h, taken);
          const tx = clampVal(ax, b.x, b.x + w), ty = clampVal(ay, b.y, b.y + h);
          const rayCls = ex.active ? 'sr-exit-line active' : 'sr-exit-line';
          const rayMarker = ex.kind === 'out'
            ? (ex.active ? 'marker-end="url(#arrow-end)"' : 'marker-end="url(#arrow-main)"')
            : '';
          lines.push(`<path data-map-scale class="${rayCls}" d="M${ax} ${ay}L${tx} ${ty}" ${rayMarker}/>`);
          const aria = ex.kind === 'out'
            ? `跨区跳转：前往${ex.regionName}执行第${ex.toIdx + 1}步（${steps[ex.toIdx].title}）`
            : `跨区回看：来自${ex.regionName}的第${ex.toIdx + 1}步（${steps[ex.toIdx].title}）`;
          nodes.push(`<g tabindex="0" role="button" data-sr-exit="${ex.kind}:${ex.fromIdx}:${ex.toIdx}" data-sr-step="${ex.toIdx}" class="sr-exit ${ex.kind} ${ex.active ? 'active' : ''}" aria-label="${esc(aria)}">
            <g class="plate" data-ax="${tx}" data-ay="${ty}"><rect class="sr-exit-bg" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="11.5"/><text x="${b.x + 10}" y="${b.y + 15.5}">${esc(ex.label)}</text></g>
          </g>`);
        }
      }
      document.getElementById('lines').innerHTML = lines.join('');
      renderNodes(nodes);
      return true;
    }

    if (state.mode === 'collect') {
      document.getElementById('lines').innerHTML = '';
      if (summarize) { renderNodes([]); return true; }
      const visible = new Set(view.items.map(c => c.id));
      const {locatedCollect} = view;
      // 预先将当前区域收集点坐标圆点写入避让区域，防止标牌遮挡相邻圆点。
      const seenPins = new Set();
      for (const c of view.all) {
        if (seenPins.has(c.pinId)) continue;
        seenPins.add(c.pinId);
        const [wx, wy] = mapPoint(c.pinId), x = sx(wx), y = sy(wy);
        taken.push({ x: x - 7, y: y - 7, w: 14, h: 14 });
      }
      function placeItem(c, avoid = null) {
        const [wx, wy] = mapPoint(c.pinId), x = sx(wx), y = sy(wy);
        const w = Math.ceil(textWidth('✓ ' + c.name, 11.5)) + 16, h = 22;
        return {x, y, w, h, b: place(x, y, w, h, taken, false, avoid)};
      }
      // 给定位中的物品优先留位置，同时保留地图标牌的键盘顺序。
      const locatedBox = locatedCollect && placeItem(locatedCollect);
      const nodes = view.all.map(c => {
        const isDone = clDone.has(c.id), active = locatedCollect === c;
        // 全图视野装不下全部名称胶囊。零碰撞搜索会把胶囊推到离点位几百像素外，所以未定位的条目只画在锚点上。
        if (collectCompact && !active) {
          if (!visible.has(c.id)) return '';
          const [wx, wy] = mapPoint(c.pinId), x = sx(wx), y = sy(wy);
          return `<g tabindex="0" role="button" data-cl-focus="${c.id}" class="cl-node cl-mark ${isDone ? 'done' : ''}" aria-label="${esc(c.name)}${isDone ? '（已收集）' : '（未收集）'}">
            <g class="node-mark" data-ax="${x}" data-ay="${y}"><circle class="cl-hit" cx="${x}" cy="${y}" r="9"/><circle cx="${x}" cy="${y}" r="4.5" fill="${isDone ? '#52b88d' : '#62ccb7'}" stroke="#121619" stroke-width="1.5"/></g>
          </g>`;
        }
        const label = (isDone ? '✓ ' : '· ') + c.name;
        const {x, y, w, h, b} = active ? locatedBox : placeItem(c, locatedBox?.b);
        const tx = clampVal(x, b.x, b.x + w), ty = clampVal(y, b.y, b.y + h);
        if (!visible.has(c.id)) return '';
        return `<g tabindex="0" role="button" data-cl-focus="${c.id}" class="cl-node ${active ? 'active' : ''} ${isDone ? 'done' : ''}" aria-label="${esc(c.name)}${isDone ? '（已收集）' : '（未收集）'}">
          <path data-map-scale class="lead" d="M${x} ${y}L${tx} ${ty}"/>
          <g class="node-mark" data-ax="${x}" data-ay="${y}"><circle cx="${x}" cy="${y}" r="${active ? 5.5 : 4}" fill="${isDone ? '#52b88d' : '#62ccb7'}" stroke="#121619" stroke-width="1.5"/></g>
          <g class="plate" data-ax="${tx}" data-ay="${ty}"><rect class="cl-pill" x="${b.x}" y="${b.y}" width="${w}" height="${h}" rx="11"/><text x="${b.x + 8}" y="${b.y + 15}">${esc(label)}</text></g>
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
    syncRows(labels, draft, '.sr-node,.sr-exit,.cl-node');
  }

  function clampVal(n, a, b) { return Math.max(a, Math.min(b, n)); }

  return {
    state,
    srDone,
    clDone,
    isCollectDerived: clStore.isDerived,
    isCollectManual: clStore.isManual,
    view,
    toggleSpeedrunStep,
    setSpeedrunStep: srStore.set,
    clearSpeedrunStepManual: srStore.clearManual,
    toggleCollectible,
    renderModePanel: refreshPanel,
    drawOverlay
  };
})();
