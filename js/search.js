/* 全局快捷检索模块：覆盖任务、收集品、人物、关键道具、速通步骤与地标，支持 ⌘K / / 呼出与键盘直达。 */
'use strict';
window.PBZSearch = (() => {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KIND_BADGE = { '主线': 'k-主线', '迷局': 'k-迷局', '异闻': 'k-异闻', '收集': 'k-收集' };
  const LOOT_META = { item: ['道具', 't-item'], mat: ['材料', 't-mat'], clue: ['线索', 't-clue'], path: ['通路', 't-path'], end: ['结局', 't-end'] };
  const TYPE_PRIORITY = { quest: 6, collect: 5, npc: 4, loot: 4, achievement: 4, build: 4, arsenal: 3, lore: 3, speedrun: 3, pin: 2 };

  let entries = [];
  let ctx = null;
  let results = [];
  let activeIdx = 0;
  let lastFocus = null;
  let modalEl = null;
  let inputEl = null;
  let listEl = null;
  let countEl = null;

  function buildIndex({ quests, regions, marks, pinNames, questDetails, collectibles, routes, achievements, builds, lore }) {
    const list = [];
    const regionName = r => regions[r] || '';

    for (const q of quests) {
      const rId = marks[q.pins[0][0]][0];
      const rName = regionName(rId);
      const pinLabels = q.pins.map(([, l]) => l).join(' ');
      const blob = [q.name, q.kind, rName, q.intro, q.tasks, q.cast, q.warning || '', pinLabels].join(' ').toLowerCase();
      list.push({
        type: 'quest',
        id: q.id,
        title: q.name,
        badge: q.kind,
        badgeClass: KIND_BADGE[q.kind] || 't-clue',
        regionId: rId,
        regionName: rName,
        sub: q.warning ? `注意：${q.warning}` : q.intro,
        warning: Boolean(q.warning),
        titleLower: q.name.toLowerCase(),
        metaLower: `${q.kind} ${rName}`.toLowerCase(),
        blob
      });
    }

    for (const c of collectibles) {
      const rName = regionName(c.region);
      const groupHint = c.group === 'zhang-treasures' ? '妙手空空 珍宝' : '';
      const blob = [c.name, c.category, rName, c.hint, groupHint].join(' ').toLowerCase();
      list.push({
        type: 'collect',
        id: c.id,
        title: c.name,
        badge: `收集 · ${c.category}`,
        badgeClass: 'k-收集',
        regionId: c.region,
        regionName: rName,
        sub: c.hint,
        titleLower: c.name.toLowerCase(),
        metaLower: `收集 ${c.category} ${rName} ${groupHint}`.toLowerCase(),
        blob
      });
    }

    const qById = new Map(quests.map(q => [q.id, q]));
    for (const [qid, detail] of Object.entries(questDetails || {})) {
      const q = qById.get(qid);
      if (!q) continue;
      for (const [name, role, pid] of (detail.npcs || [])) {
        const rId = pid && marks[pid] ? marks[pid][0] : marks[q.pins[0][0]][0];
        const rName = regionName(rId);
        list.push({
          type: 'npc',
          questId: qid,
          pinId: pid || q.pins[0][0],
          title: name,
          badge: '人物',
          badgeClass: 't-clue',
          regionId: rId,
          regionName: rName,
          sub: `《${q.name}》 · ${role}`,
          titleLower: name.toLowerCase(),
          metaLower: `人物 ${rName} ${q.name}`.toLowerCase(),
          blob: `${name} 人物 ${role} ${q.name} ${rName}`.toLowerCase()
        });
      }
      for (const [ltype, name, desc, pid] of (detail.loot || [])) {
        const [metaLabel, badgeClass] = LOOT_META[ltype] || ['线索', 't-clue'];
        const rId = pid && marks[pid] ? marks[pid][0] : marks[q.pins[0][0]][0];
        const rName = regionName(rId);
        list.push({
          type: 'loot',
          questId: qid,
          pinId: pid || q.pins[0][0],
          title: name,
          badge: metaLabel,
          badgeClass,
          regionId: rId,
          regionName: rName,
          sub: `《${q.name}》 · ${desc}`,
          titleLower: name.toLowerCase(),
          metaLower: `${metaLabel} ${rName} ${q.name}`.toLowerCase(),
          blob: `${name} ${metaLabel} ${desc} ${q.name} ${rName}`.toLowerCase()
        });
      }
    }

    for (const r of routes) {
      for (let i = 0; i < r.steps.length; i++) {
        const s = r.steps[i];
        const rId = marks[s.pinId]?.[0] || r.region;
        const rName = regionName(rId);
        list.push({
          type: 'speedrun',
          routeId: r.id,
          stepId: s.id,
          required: s.required !== false,
          title: s.title,
          badge: '速通',
          badgeClass: 't-end',
          regionId: rId,
          regionName: rName,
          sub: `${r.name} · 第 ${i + 1} 步 · ${s.note}`,
          titleLower: s.title.toLowerCase(),
          metaLower: `速通 ${r.name} ${rName}`.toLowerCase(),
          blob: `${s.title} ${s.short || ''} ${s.note} ${r.name} ${rName} 速通`.toLowerCase()
        });
      }
    }

    const seenPinTitles = new Set();
    for (const [pid, label] of pinNames.entries()) {
      const m = marks[pid];
      if (!m || !label) continue;
      const rId = m[0], rName = regionName(rId);
      const dedupKey = `${rId}:${label}`;
      if (seenPinTitles.has(dedupKey)) continue;
      seenPinTitles.add(dedupKey);
      list.push({
        type: 'pin',
        pinId: pid,
        title: label,
        badge: '地标',
        badgeClass: 't-pin',
        regionId: rId,
        regionName: rName,
        sub: `${rName} · 地图地标`,
        titleLower: label.toLowerCase(),
        metaLower: `地标 ${rName}`.toLowerCase(),
        blob: `${label} 地标 ${rName}`.toLowerCase()
      });
    }

    if (achievements && Array.isArray(achievements.items)) {
      const catLabel = new Map((achievements.categories || []).map(c => [c.id, c.label]));
      for (const a of achievements.items) {
        const cName = catLabel.get(a.category) || '成就';
        const cond = a.condition || '';
        const en = a.enName || '';
        const api = a.apiName || '';
        list.push({
          type: 'achievement',
          id: a.id,
          title: a.name,
          badge: '成就',
          badgeClass: 't-item',
          regionId: a.region || 0,
          regionName: `攻略档案 · ${cName}`,
          sub: a.missable ? `易错过 · ${cond}` : cond,
          warning: Boolean(a.missable),
          titleLower: `${a.name} ${en} ${api}`.toLowerCase(),
          metaLower: `成就 steam 全成就 ${cName} ${api} ${a.isMeta ? '全成就总目标' : ''}`.toLowerCase(),
          blob: `${a.name} ${en} ${api} 成就 steam 全成就 ${cName} ${cond} ${a.guide || ''} ${a.safeHint || ''}`.toLowerCase()
        });
      }
    }

    if (builds) {
      const tagLabel = new Map((builds.tags || []).map(t => [t.id, t.label]));
      for (const b of (builds.builds || [])) {
        const tagLabels = (b.tags || []).map(t => tagLabel.get(t) || t).join(' ');
        const gearText = [...(b.weapons || []), ...(b.arms || []), b.gear || ''].join(' ');
        const loopText = (b.loop || []).join(' ');
        list.push({
          type: 'build',
          id: b.id,
          title: b.name,
          badge: '流派',
          badgeClass: 't-story',
          regionId: 0,
          regionName: `流派 · ${b.subtitle}`,
          sub: b.core || b.subtitle,
          titleLower: b.name.toLowerCase(),
          metaLower: `流派 构筑 bd ${tagLabels} ${(b.tags || []).join(' ')} ${b.stage || ''} ${b.subtitle}`.toLowerCase(),
          blob: `${b.name} ${b.subtitle} 流派 构筑 bd ${tagLabels} ${(b.tags || []).join(' ')} ${b.stage || ''} ${b.core || ''} ${loopText} ${b.pros || ''} ${gearText}`.toLowerCase()
        });
      }
      for (const ar of (builds.arsenal || [])) {
        const rName = ar.region ? regionName(ar.region) : '';
        list.push({
          type: 'arsenal',
          id: ar.id,
          title: ar.name,
          badge: '武装',
          badgeClass: 't-mat',
          regionId: ar.region || 0,
          regionName: rName ? `${ar.slot} · ${rName}` : ar.slot,
          sub: `${ar.style || ''} · ${ar.obtain || ''}`,
          titleLower: ar.name.toLowerCase(),
          metaLower: `武装 武器 道具 饰品 ${ar.slot} ${ar.style || ''} ${rName}`.toLowerCase(),
          blob: `${ar.name} 武装 武器 道具 饰品 ${ar.slot} ${ar.style || ''} ${ar.obtain || ''} ${ar.note || ''} ${rName}`.toLowerCase()
        });
      }
    }

    if (lore && Array.isArray(lore.entries)) {
      const catShort = new Map((lore.categories || []).map(c => [c.id, c.short || c.name]));
      for (const e of lore.entries) {
        const cName = catShort.get(e.category) || '资料库';
        const secText = (e.sections || []).map(s => `${s.heading} ${(s.paragraphs || []).join(' ')}`).join(' ');
        const docTitles = (e.documents || []).map(d => d.title).join(' ');
        const docText = (e.documents || []).map(d => `${d.title} ${d.location || ''} ${(d.paragraphs || []).join(' ')} ${d.signature || ''}`).join(' ');
        const memNames = (e.memories || []).map(m => m.name).join(' ');
        const memText = (e.memories || []).map(m => {
          const segs = (m.segments || []).map(s => `${s.title} ${(s.lines || []).map(l => `${l.speaker} ${l.text}`).join(' ')}`).join(' ');
          return `${m.name} ${m.bonus || ''} ${m.description || ''} ${segs}`;
        }).join(' ');
        list.push({
          type: 'lore',
          id: e.id,
          title: e.title,
          badge: '资料库',
          badgeClass: 'k-异闻',
          regionId: e.region || 0,
          regionName: `Wiki · ${cName}`,
          sub: e.summary,
          titleLower: e.title.toLowerCase(),
          metaLower: `资料库 wiki 背景 文本 原文 典藏 记忆之花 异闻 ${cName} ${e.format} ${docTitles} ${memNames} ${(e.tags || []).join(' ')}`.toLowerCase(),
          blob: `${e.title} ${e.subtitle} ${e.summary} ${e.excerpt} ${secText} ${docText} ${memText} ${cName} ${e.format} ${(e.tags || []).join(' ')} 资料库 wiki`.toLowerCase()
        });
      }
    }

    return list;
  }

  function scoreEntry(e, qFull, tokens) {
    for (const t of tokens) {
      if (!e.blob.includes(t)) return -1;
    }
    let score = TYPE_PRIORITY[e.type] || 0;
    if (e.titleLower === qFull) score += 140;
    else if (e.titleLower.startsWith(qFull)) score += 90;
    else if (e.titleLower.includes(qFull)) score += 55;
    for (const t of tokens) {
      if (e.titleLower.includes(t)) score += 28;
      else if (e.metaLower.includes(t)) score += 12;
      else score += 4;
    }
    if (ctx.getScope && ctx.getScope() === e.regionId) score += 6;
    return score;
  }

  function isHiddenBySpoiler(e) {
    return Boolean(ctx?.isSpoilerFree?.() && ctx?.isFutureEntry?.(e));
  }

  function quickPicks() {
    const scope = ctx.getScope ? ctx.getScope() : 0;
    const picks = [];
    const seen = new Set();
    const safe = Boolean(ctx?.isSpoilerFree?.());
    const push = e => {
      if (!e || seen.has(e) || isHiddenBySpoiler(e)) return;
      seen.add(e);
      picks.push(e);
    };
    // 优先展示关键剧情/真结局/全图珍宝节点与当前区域任务
    for (const id of safe ? [] : ['m9', 'lake', 'blood', 'zhang-treasures']) {
      push(entries.find(e => e.type === 'quest' && e.id === id));
    }
    for (const e of entries) {
      if (picks.length >= 8) break;
      if (e.type === 'quest' && e.warning && (!scope || e.regionId === scope)) push(e);
    }
    for (const e of entries) {
      if (picks.length >= 8) break;
      if (e.type === 'quest' && (!scope || e.regionId === scope)) push(e);
    }
    return picks;
  }

  function highlight(text, tokens) {
    const str = String(text);
    const clean = tokens.filter(Boolean).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!clean.length) return esc(str);
    clean.sort((a, b) => b.length - a.length);
    const re = new RegExp(clean.join('|'), 'gi');
    let out = '', last = 0, m;
    while ((m = re.exec(str)) !== null) {
      if (m.index > last) out += esc(str.slice(last, m.index));
      out += `<mark>${esc(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    if (last < str.length) out += esc(str.slice(last));
    return out;
  }

  function renderList(query) {
    const raw = (query || '').trim();
    const qFull = raw.toLowerCase();
    const tokens = qFull ? qFull.split(/\s+/).filter(Boolean) : [];
    const safe = Boolean(ctx?.isSpoilerFree?.());
    if (!tokens.length) {
      results = quickPicks();
      countEl.textContent = safe ? '常用直达 · 防剧透仅检索已到阶段的任务' : '常用直达';
    } else {
      const scored = [];
      for (const e of entries) {
        if (safe && isHiddenBySpoiler(e)) continue;
        const searchable = safe ? { ...e, blob: `${e.titleLower} ${e.metaLower}` } : e;
        const s = scoreEntry(searchable, qFull, tokens);
        if (s >= 0) scored.push([s, e]);
      }
      scored.sort((a, b) => b[0] - a[0]);
      results = scored.slice(0, 24).map(([, e]) => e);
      const suffix = safe ? ' · 防剧透仅检索已到阶段的任务' : '';
      countEl.textContent = scored.length ? `找到 ${scored.length} 项${scored.length > 24 ? '（显示前 24 项）' : ''}${suffix}` : `无匹配条目${suffix}`;
    }
    activeIdx = 0;
    if (!results.length) {
      listEl.innerHTML = `<div class="srch-empty">未找到与“${esc(raw)}”相关的内容${safe ? '（防剧透只检索已到阶段的任务名、分类和区域）' : '，可尝试地区名、任务名、人物或物品关键词'}。</div>`;
      return;
    }
    listEl.innerHTML = results.map((e, i) => {
      const maskSub = safe;
      const subText = maskSub ? `${e.regionName}${e.warning ? ' · 含防错过红线（防剧透已隐藏剧透详情）' : ' · 防剧透已隐藏详细摘要'}` : e.sub;
      return `
      <button type="button" class="srch-item ${i === 0 ? 'active' : ''}" role="option" aria-selected="${i === 0}" data-srch-idx="${i}">
        <span class="srch-row-top">
          <span class="f-kind ${e.badgeClass}">${esc(e.badge)}</span>
          <span class="srch-title">${highlight(e.title, tokens)}</span>
          ${e.warning ? '<span class="srch-warn" title="含易错过或不可逆提示">易错过</span>' : ''}
          <span class="srch-region">${esc(e.regionName)}</span>
        </span>
        <span class="srch-sub">${maskSub ? esc(subText) : highlight(subText, tokens)}</span>
      </button>
    `;
    }).join('');
  }

  function setActive(idx) {
    if (!results.length) return;
    activeIdx = (idx + results.length) % results.length;
    const items = listEl.querySelectorAll('.srch-item');
    items.forEach((el, i) => {
      const on = i === activeIdx;
      el.classList.toggle('active', on);
      el.setAttribute('aria-selected', String(on));
      if (on) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function choose(idx) {
    const item = results[idx];
    if (!item || isHiddenBySpoiler(item)) return;
    close(false);
    ctx.onSelect(item);
  }

  function open(initial = '') {
    if (!modalEl) return;
    if (!modalEl.hidden) { inputEl.focus(); return; }
    lastFocus = document.activeElement;
    modalEl.hidden = false;
    inputEl.value = initial;
    renderList(initial);
    ctx.onToggle?.(true);
    queueMicrotask(() => { inputEl.focus(); inputEl.select(); });
  }

  function refresh() {
    if (!isOpen()) return;
    const previous = results[activeIdx];
    renderList(inputEl.value);
    const index = results.indexOf(previous);
    if (index > 0) setActive(index);
  }

  function close(restoreFocus = true) {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    ctx.onToggle?.(false);
    if (restoreFocus && lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }

  function isOpen() {
    return Boolean(modalEl && !modalEl.hidden);
  }

  function init(options) {
    ctx = options;
    entries = buildIndex(options);
    modalEl = document.getElementById('search-modal');
    inputEl = document.getElementById('search-input');
    listEl = document.getElementById('search-list');
    countEl = document.getElementById('search-count');
    if (!modalEl || !inputEl || !listEl) return;

    inputEl.addEventListener('input', () => renderList(inputEl.value));
    inputEl.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(activeIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(activeIdx - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(activeIdx); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    });
    listEl.addEventListener('click', e => {
      const btn = e.target.closest('[data-srch-idx]');
      if (btn) choose(Number(btn.dataset.srchIdx));
    });
    listEl.addEventListener('pointermove', e => {
      const btn = e.target.closest('[data-srch-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.srchIdx);
      if (idx !== activeIdx) setActive(idx);
    });
    modalEl.addEventListener('click', e => {
      if (e.target === modalEl || e.target.closest('#search-close')) close(true);
    });
  }

  return { init, open, close, isOpen, refresh };
})();
