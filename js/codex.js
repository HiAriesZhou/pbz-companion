/* 图鉴模块：独立管理人物、武器、道具展示，按需加载立绘/器物图，关闭时原位返回地图。 */
'use strict';
window.PBZCodex = (() => {
  const KIND_LABEL = { character: '人物', weapon: '武器', item: '道具' };
  const KIND_ICO = { character: 'npc', weapon: 'main', item: 'item' };
  const byId = new Map(CODEX_ENTITIES.map(e => [e.id, e]));
  const byName = new Map(CODEX_ENTITIES.map(e => [e.name, e]));

  let state = { open: false, tab: 'all', entityId: null, returnSnapshot: null };
  let hooks = null;

  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = id => `<svg class="ico" aria-hidden="true"><use href="#ico-${id}"/></svg>`;

  function init(h) {
    hooks = h;
    const host = document.getElementById('codex');
    host.addEventListener('click', e => {
      if (e.target === host) { close(); return; }
      const btn = e.target.closest('[data-cx-tab],[data-cx-open],[data-cx-locate],[data-cx-quest],#cx-close,#cx-gallery');
      if (!btn) return;
      if (btn.id === 'cx-close') { close(); return; }
      if (btn.id === 'cx-gallery') { state.entityId = null; render(); return; }
      const d = btn.dataset;
      if (d.cxTab) { state.tab = d.cxTab; state.entityId = null; render(); return; }
      if (d.cxOpen) { state.entityId = d.cxOpen; render(); return; }
      if (d.cxLocate) {
        const pinId = +d.cxLocate, label = d.cxLabel || '', qid = d.cxQuest || '';
        const snap = state.returnSnapshot;
        close(false);
        hooks.locateFromCodex(pinId, label, qid, snap);
        return;
      }
      if (d.cxQuest) {
        const qid = d.cxQuest;
        close(false);
        hooks.openQuestFromCodex(qid);
      }
    });
  }

  function open(entityId = null, tab = 'all') {
    if (!state.open && hooks) state.returnSnapshot = hooks.captureState();
    state.open = true;
    state.entityId = entityId && byId.has(entityId) ? entityId : null;
    if (tab) state.tab = tab;
    render();
  }

  function close(restore = true) {
    if (!state.open) return;
    const snap = state.returnSnapshot;
    state.open = false;
    state.entityId = null;
    state.returnSnapshot = null;
    const host = document.getElementById('codex');
    host.hidden = true;
    host.innerHTML = '';
    if (restore && snap && hooks) hooks.restoreState(snap);
  }

  function findByName(name) {
    if (!name) return null;
    if (byName.has(name)) return byName.get(name);
    for (const e of CODEX_ENTITIES) {
      if (name.includes(e.name)) return e;
    }
    return null;
  }

  function renderGallery() {
    const items = state.tab === 'all'
      ? CODEX_ENTITIES
      : CODEX_ENTITIES.filter(e => e.kind === state.tab);
    return `<div class="cx-grid">${items.map(e => `
      <button class="cx-card" data-cx-open="${e.id}">
        <div class="cx-card-top">
          <span class="cx-card-name">${esc(e.name)}</span>
          <span class="f-kind t-${e.kind === 'character' ? 'story' : e.kind === 'weapon' ? 'end' : 'item'}">${ico(KIND_ICO[e.kind])}${KIND_LABEL[e.kind]}</span>
        </div>
        <span class="cx-card-sub">${esc(e.subtitle)}</span>
        <span class="cx-card-desc">${esc(e.summary)}</span>
        <div class="cx-tags">${e.tags.map(t => `<span class="cx-tag">${esc(t)}</span>`).join('')}</div>
      </button>
    `).join('')}</div>`;
  }

  function renderDetail(e) {
    const pinPlace = hooks.pinPlace;
    const questById = hooks.questById;
    const pinsHtml = e.pins.map(([pid, label]) =>
      `<button class="p-loc-btn" data-cx-locate="${pid}" data-cx-label="${esc(e.name + ' · ' + label)}" data-cx-quest="${e.quests[0] || ''}">${ico('pin')}${esc(pinPlace(pid))}</button>`
    ).join('');
    const questsHtml = e.quests.map(qid => {
      const q = questById.get(qid);
      return q ? `<button class="p-rel-btn" data-cx-quest="${qid}">${esc(q.name)}</button>` : '';
    }).join('');
    const relHtml = (e.related || []).map(rid => {
      const r = byId.get(rid);
      return r ? `<button class="sr-chip codex" data-cx-open="${r.id}">${ico(KIND_ICO[r.kind])}${esc(r.name)}</button>` : '';
    }).join('');

    return `<div class="cx-detail">
      <div class="cx-stage">
        <img class="cx-art-img" src="${esc(e.art)}" alt="${esc(e.name)}" loading="lazy" width="360" height="240">
        <div class="cx-stage-meta">
          <div class="cx-tags">
            <span class="f-kind t-${e.kind === 'character' ? 'story' : e.kind === 'weapon' ? 'end' : 'item'}">${ico(KIND_ICO[e.kind])}${KIND_LABEL[e.kind]}</span>
            ${e.tags.map(t => `<span class="cx-tag">${esc(t)}</span>`).join('')}
          </div>
        </div>
      </div>
      <div class="cx-detail-info">
        <div class="cx-detail-head">
          <div>
            <h2>${esc(e.name)}</h2>
            <div class="cx-detail-sub">${esc(e.subtitle)}</div>
          </div>
          <button class="sr-chip" id="cx-gallery">全部图鉴</button>
        </div>
        <div class="cx-sec"><h3>简介</h3><p>${esc(e.summary)}</p></div>
        <div class="cx-sec"><h3>获取与出现条件</h3><p>${esc(e.obtain)}</p></div>
        <div class="cx-sec"><h3>已核对地图位置</h3><div class="cx-actions">${pinsHtml}</div></div>
        ${questsHtml ? `<div class="cx-sec"><h3>关联任务</h3><div class="cx-actions">${questsHtml}</div></div>` : ''}
        ${relHtml ? `<div class="cx-sec"><h3>关联图鉴</h3><div class="cx-actions">${relHtml}</div></div>` : ''}
      </div>
    </div>`;
  }

  function render() {
    const host = document.getElementById('codex');
    const entity = state.entityId ? byId.get(state.entityId) : null;
    const tabs = [['all', '全部'], ['character', '人物'], ['weapon', '武器'], ['item', '道具']];
    host.innerHTML = `<div class="cx-shell" role="dialog" aria-modal="true" aria-label="人物武器道具图鉴">
      <div class="cx-head">
        <div class="cx-head-left">
          <span class="cx-title">图鉴 · 庞镇与戏梦山庄切片</span>
          <div class="cx-tabs" role="group" aria-label="图鉴分类">
            ${tabs.map(([k, label]) => `<button class="cx-tab" data-cx-tab="${k}" aria-pressed="${!entity && state.tab === k}">${label}</button>`).join('')}
          </div>
        </div>
        <button class="cx-back" id="cx-close">返回地图</button>
      </div>
      <div class="cx-body">${entity ? renderDetail(entity) : renderGallery()}</div>
    </div>`;
    host.hidden = false;
  }

  return {
    init,
    open,
    close,
    isOpen: () => state.open,
    byId,
    findByName
  };
})();
