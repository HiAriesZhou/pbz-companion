/* 影境藏经阁模块：Steam 全成就规划、流派构筑（BD 与武装速查）、资料库 Wiki */
(function () {
  'use strict';

  const FONT_KEY = 'pbz-wiki-font-v1';
  const FONT_SIZES = [
    ['sm', '小'],
    ['md', '中'],
    ['lg', '大'],
  ];

  const ACH_MASK_TITLE = '含剧透成就';
  const LORE_MASK_TITLE = '含剧透词条';

  let ctx = null;
  let openFlag = false;
  let activeTab = 'achievements';
  let returnFocusEl = null;
  let lastSpoilerFree = false;
  let lastSlotId;
  let lastRenderedSpoilerFree = false;
  let lastRenderedSlotId = '';
  let lastRenderedLoreSig = '';

  // 成就板块状态
  let achCat = 'all';
  let achCpFilter = '';
  let achHideDone = false;
  let achOnlyHidden = false;
  let achQuery = '';
  let steamInputDraft = '';
  let visBound = false;
  let lastAchSteamSig = '';
  const revealedAch = new Set();

  // 流派板块状态
  let buildSub = 'builds'; // 'builds' | 'arsenal'
  let buildRevealed = false;
  let buildTargetId = '';
  let buildTag = 'all';
  let buildQuery = '';
  let arsenalSlot = 'all';
  let arsenalQuery = '';

  // 资料库 Wiki 状态
  let loreSelectedId = '';
  let loreQuery = '';
  let loreQueryFromTag = false;
  let loreUnreadOnly = false;
  let loreDrawerOpen = false;
  let loreFont = 'md';
  const loreCollapsedCats = new Set();
  const revealedLore = new Set();
  const loreHistory = [];

  // 索引缓存
  let collectGroupIds = new Map();
  let achCatById = new Map();
  let loreById = new Map();
  let loreNumberById = new Map();
  let loreCatById = new Map();
  let cpById = new Map();

  const $ = id => document.getElementById(id);

  function loadFontPref() {
    try {
      const saved = localStorage.getItem(FONT_KEY);
      if (saved === 'sm' || saved === 'md' || saved === 'lg') loreFont = saved;
    } catch {}
  }

  function saveFontPref(size) {
    loreFont = size;
    try { localStorage.setItem(FONT_KEY, size); } catch {}
  }

  function isSpoilerFree() {
    return Boolean(ctx && ctx.getSpoilerFree && ctx.getSpoilerFree());
  }

  function resetSpoilerReveals() {
    revealedAch.clear();
    revealedLore.clear();
    buildRevealed = false;
    if (loreQueryFromTag && isSpoilerFree()) {
      loreQuery = '';
      loreQueryFromTag = false;
    }
  }

  function syncSpoilerRevealScope() {
    const safe = isSpoilerFree();
    const slotId = getActiveSlotId();
    if (safe !== lastSpoilerFree || slotId !== lastSlotId) resetSpoilerReveals();
    lastSpoilerFree = safe;
    lastSlotId = slotId;
  }

  function questDoneCount(qids, manualOnly = false) {
    if (!qids || !qids.length) return { done: 0, total: 0 };
    let n = 0;
    const hasQuest = manualOnly && typeof ctx.isQuestManual === 'function'
      ? qid => ctx.isQuestManual(qid)
      : qid => ctx.done.has(qid);
    for (const qid of qids) if (hasQuest(qid)) n++;
    return { done: n, total: qids.length };
  }

  function collectGroupsCount(groups, manualOnly = false) {
    if (!groups || !groups.length) return { done: 0, total: 0 };
    let doneN = 0, totalN = 0;
    const hasCollect = manualOnly && typeof ctx.isCollectManual === 'function'
      ? id => ctx.isCollectManual(id)
      : id => ctx.collectDone.has(id);
    for (const g of groups) {
      const ids = collectGroupIds.get(g) || [];
      totalN += ids.length;
      for (const id of ids) if (hasCollect(id)) doneN++;
    }
    return { done: doneN, total: totalN };
  }

  function getSteamApi() {
    return (ctx && ctx.steam) || window.PBZSteam || null;
  }

  function getActiveSlotId() {
    return (ctx && ctx.getActiveSlotId ? ctx.getActiveSlotId() : window.PBZProgress?.getActiveSlot?.()?.id) || 'slot-1';
  }

  function getSteamUnlockTime(item) {
    const api = getSteamApi();
    if (!api || !item || !item.apiName) return null;
    if (!api.isAppliedToSlot(getActiveSlotId())) return null;
    return api.getUnlockTime(item.apiName);
  }

  function evalSingleAchievement(item) {
    const manual = ctx.achStore.set.has(item.id);
    const steamUnlockTime = getSteamUnlockTime(item);
    const steam = steamUnlockTime !== null;
    // 正向 autoSync 仅依据玩家手动勾选的任务/收集品，避免 Steam 倒推进度反向制造未解锁成就
    const qStat = questDoneCount(item.questIds, true);
    const cStat = collectGroupsCount(item.collectGroups, true);
    const linkTotal = qStat.total + cStat.total;
    const linkDone = qStat.done + cStat.done;
    const canAuto = Boolean(item.autoSync) && !item.isMeta && linkTotal > 0;
    const auto = canAuto && linkDone === linkTotal;
    return { manual, auto, steam, steamUnlockTime, done: steam || manual || auto, linkDone, linkTotal, canAuto };
  }

  function evalAllAchievements() {
    const items = ctx.achievements.items;
    const steamApi = getSteamApi();
    const steamApplied = Boolean(steamApi && steamApi.isAppliedToSlot(getActiveSlotId()));
    const map = new Map();
    let otherTotal = 0, otherDone = 0;
    for (const item of items) {
      if (item.isMeta) continue;
      const st = evalSingleAchievement(item);
      map.set(item.id, st);
      otherTotal++;
      if (st.done) otherDone++;
    }
    const meta = items.find(i => i.isMeta);
    if (meta) {
      const manual = ctx.achStore.set.has(meta.id);
      const steamUnlockTime = getSteamUnlockTime(meta);
      const steam = steamUnlockTime !== null;
      const canAuto = Boolean(meta.autoSync);
      // 启用 Steam 同步时，全成就元成就（ACH_066）以 Steam 实际解锁或玩家手动勾选为准，不跨存档自动推算
      const auto = canAuto && !steamApplied && otherTotal > 0 && otherDone === otherTotal;
      map.set(meta.id, {
        manual,
        auto,
        steam,
        steamUnlockTime,
        done: steam || manual || auto,
        linkDone: otherDone,
        linkTotal: otherTotal,
        canAuto,
      });
    }
    return map;
  }

  function buildAchStatusSig(statusMap) {
    const safe = isSpoilerFree();
    const gs = ctx.getGateState?.();
    let out = `${safe ? 1 : 0}|${gs ? `${gs.index}:${gs.gate ? 1 : 0}` : ''}|`;
    for (const item of ctx.achievements.items) {
      const st = statusMap.get(item.id);
      if (!st) continue;
      const qFlags = (item.questIds || []).map(qid => (ctx.done.has(qid) ? '1' : '0')).join('');
      out += `${item.id}:${st.done ? 1 : 0}${st.steam ? 1 : 0}${st.auto ? 1 : 0}${st.manual ? 1 : 0}:${st.linkDone}:${revealedAch.has(item.id) ? 1 : 0}:${qFlags}:${st.steamUnlockTime ?? ''};`;
    }
    return out;
  }

  function buildLoreStatusSig() {
    return [...ctx.loreStore.set].sort().join(',');
  }

  function computeStats() {
    if (!ctx) return { achDone: 0, achTotal: 0, loreRead: 0, loreTotal: 0 };
    const achMap = evalAllAchievements();
    let achDone = 0;
    for (const st of achMap.values()) if (st.done) achDone++;
    return {
      achDone,
      achTotal: ctx.achievements.items.length,
      loreRead: ctx.loreStore.set.size,
      loreTotal: ctx.lore.entries.length,
    };
  }

  function syncTabBadges() {
    const modal = $('compendium-modal');
    if (!modal || !ctx) return;
    const st = computeStats();
    const achBadge = modal.querySelector('[data-cp-badge="achievements"]');
    const buildBadge = modal.querySelector('[data-cp-badge="builds"]');
    const loreBadge = modal.querySelector('[data-cp-badge="lore"]');
    if (achBadge) achBadge.textContent = `${st.achDone}/${st.achTotal}`;
    if (buildBadge) buildBadge.textContent = `${ctx.builds.builds.length}套`;
    if (loreBadge) loreBadge.textContent = `${st.loreRead}/${st.loreTotal}`;

    const trig = $('compendium-btn');
    if (trig) {
      trig.classList.toggle('cp-ready', st.achTotal > 0 && st.achDone === st.achTotal);
      const dot = trig.querySelector('.cp-btn-count');
      if (dot) dot.textContent = `${st.achDone}/${st.achTotal}`;
    }

    const spBtn = modal.querySelector('[data-cp-spoiler]');
    if (spBtn) {
      const safe = isSpoilerFree();
      spBtn.setAttribute('aria-pressed', String(safe));
      spBtn.classList.toggle('on', safe);
      spBtn.querySelector('span').textContent = safe ? '防剧透：开' : '防剧透';
    }
  }

  function syncTabsUI() {
    const modal = $('compendium-modal');
    if (!modal) return;
    for (const btn of modal.querySelectorAll('[data-cp-tab]')) {
      const on = btn.dataset.cpTab === activeTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    }
    const body = $('compendium-body');
    if (body) body.classList.toggle('is-wiki', activeTab === 'lore');
  }

  function renderQuestChip(qid) {
    const q = ctx.byId.get(qid);
    if (!q) return '';
    const isDone = ctx.done.has(qid);
    const esc = ctx.esc;
    return `<button type="button" class="cp-chip-btn${isDone ? ' done' : ''}" data-cp-jump-quest="${esc(qid)}" title="前往地图查看任务《${esc(q.name)}》">${isDone ? '✓ ' : ''}《${esc(q.name)}》</button>`;
  }

  function renderPinChip(pinId, label, questId) {
    if (pinId == null || !ctx.marks[pinId]) return '';
    const esc = ctx.esc;
    const regName = ctx.regions[ctx.marks[pinId][0]] || '';
    return `<button type="button" class="cp-chip-btn" data-cp-jump-pin="${pinId}" data-cp-pin-label="${esc(label)}" data-cp-pin-quest="${esc(questId || '')}" title="在地图上定位该地点"><svg class="ico" aria-hidden="true"><use href="#ico-pin"/></svg>定位 · ${esc(regName)}</button>`;
  }

  function renderRegionChip(regionId) {
    if (regionId == null || !ctx.regions[regionId]) return '';
    const esc = ctx.esc;
    return `<button type="button" class="cp-chip-btn" data-cp-jump-region="${regionId}" title="切换到${esc(ctx.regions[regionId])}地图"><svg class="ico" aria-hidden="true"><use href="#ico-pin"/></svg>${esc(ctx.regions[regionId])}</button>`;
  }

  /* ==================== 板块一：Steam 全成就规划 ==================== */
  function renderRoadmap(summary) {
    const esc = ctx.esc;
    const gateState = ctx.getGateState?.();
    const cpPhaseIdx = gateState ? gateState.index : 0;
    const allClear = Boolean(gateState && !gateState.gate);
    const roadmapHtml = summary.roadmap.map((rm, idx) => {
      const isCurrent = gateState && !allClear && idx === cpPhaseIdx;
      const isPast = gateState && (allClear || idx < cpPhaseIdx);
      const stateCls = isPast ? 'done' : isCurrent ? 'now' : '';
      const stateText = isPast ? '阶段已过' : isCurrent ? '当前关口' : '后续阶段';
      const active = achCpFilter === rm.checkpointId;
      return `<button type="button" class="cp-rm-card${active ? ' active' : ''}" data-ach-cp="${esc(rm.checkpointId)}" aria-pressed="${active}">
        <div class="cp-rm-head"><strong>${esc(rm.phase)}</strong><span class="cp-rm-state ${stateCls}">${stateText}</span></div>
        <p class="cp-rm-focus">${esc(rm.focus)}</p>
      </button>`;
    }).join('');
    return `<section class="cp-roadmap" aria-label="单周目三阶段路线">${roadmapHtml}</section>`;
  }

  function renderSteamPrivateGuide(st, isBound) {
    const btnText = st.syncing ? '重试中…' : '我已设为公开，立即重试';
    const disabled = st.syncing || !st.remoteAvailable ? 'disabled' : '';
    return `
      <div class="cp-steam-guide" data-steam-private-guide role="alert">
        <div class="cp-steam-guide-title">Steam 成就记录目前未公开，暂时无法读取</div>
        <ol class="cp-steam-guide-steps">
          <li>打开 Steam 个人资料 →「编辑个人资料」→「隐私设置」。</li>
          <li>将「我的个人资料」与「游戏详情」两项均设为「公开」，等待约 10–30 秒生效。</li>
        </ol>
        <p class="cp-steam-guide-note">${isBound
          ? '提示：本机已保留上次同步缓存；成功刷新一次后，可随时改回「仅限好友」或「私密」。'
          : '提示：成功同步一次后，即可随时改回「仅限好友」或「私密」，已同步到本机的成就进度会一直保留。'}</p>
        <div class="cp-steam-guide-acts">
          <button type="button" class="cp-steam-btn primary" data-steam-retry ${disabled}>${btnText}</button>
        </div>
      </div>
    `;
  }

  function formatDerivedSummary(steamApi) {
    if (!steamApi || typeof steamApi.getDerivedSummary !== 'function') return '';
    const slotId = getActiveSlotId();
    if (!steamApi.isAppliedToSlot(slotId)) return '';
    const sum = steamApi.getDerivedSummary(slotId);
    if (!sum || !sum.total) return '';
    const parts = [];
    if (sum.quest) parts.push(`${sum.quest} 任务`);
    if (sum.collect) parts.push(`${sum.collect} 收集`);
    if (sum.speedrun) parts.push(`${sum.speedrun} 速通`);
    return parts.join(' / ');
  }

  function renderSteamSyncBar(statusMap) {
    const steamApi = getSteamApi();
    if (!steamApi) return '';
    const esc = ctx.esc;
    const st = steamApi.getState();
    const total = ctx.achievements.items.length;

    if (!st.bound) {
      let msgHtml = '';
      if (!st.remoteAvailable) {
        msgHtml = '<p class="cp-steam-msg warn" role="status">当前以本地文件打开，暂无法连接在线同步接口；在线访问时可自动同步 Steam 成就。</p>';
      } else if (st.errorCode === 'profile_private') {
        msgHtml = renderSteamPrivateGuide(st, false);
      } else if (st.error) {
        msgHtml = `<p class="cp-steam-msg error" role="alert">${esc(st.error)}</p>`;
      } else if (st.notice) {
        msgHtml = `<p class="cp-steam-msg warn" role="status">${esc(st.notice)}</p>`;
      } else if (!st.online) {
        msgHtml = '<p class="cp-steam-msg warn" role="status">当前处于离线状态，联网后可绑定并同步 Steam 成就。</p>';
      }
      return `
        <div class="cp-steam-bar" data-steam-bar="unbound">
          <form class="cp-steam-form" data-steam-form>
            <label class="cp-steam-label" for="cp-steam-input">
              <svg class="ico${st.syncing ? ' spin' : ''}" aria-hidden="true"><use href="#ico-sync"/></svg>
              <span>Steam 成就同步</span>
            </label>
            <div class="cp-steam-controls">
              <input type="text" id="cp-steam-input" class="cp-steam-input" value="${esc(steamInputDraft)}" placeholder="粘贴 Steam 个人主页链接，或输入好友代码 / SteamID" autocomplete="off" spellcheck="false" ${st.syncing || !st.remoteAvailable ? 'disabled' : ''}>
              <button type="submit" class="cp-steam-btn primary" data-steam-bind ${st.syncing || !st.remoteAvailable ? 'disabled' : ''}>${st.syncing ? '同步中…' : '绑定并同步'}</button>
            </div>
          </form>
          <details class="cp-steam-help">
            <summary>不知道怎么找好友代码或主页链接？</summary>
            <ol class="cp-steam-help-list">
              <li>方法一（最快）：打开 Steam 客户端 → 顶部「好友」→「添加好友」，直接复制「您的好友代码」数字粘贴到上方即可。</li>
              <li>方法二：打开 Steam 个人资料页，在页面空白处右键 →「复制网页 URL」后直接粘贴。</li>
            </ol>
          </details>
          ${msgHtml}
          <p class="cp-steam-hint">无需登录，账号仅保存在本机浏览器。同步前请先在 Steam 隐私设置中将「我的个人资料」与「游戏详情」设为公开；同步一次后可随时改回私密，本机进度会一直保留。</p>
        </div>
      `;
    }

    const applied = steamApi.isAppliedToSlot(getActiveSlotId());
    const matchedCount = steamApi.countUnlockedForItems(ctx.achievements.items);
    const derivedSummary = formatDerivedSummary(steamApi);
    const { doneCount } = summarizeAchStatus(statusMap || evalAllAchievements());
    const remainCount = Math.max(0, total - doneCount);
    const showRemainBtn = (doneCount > 0 && remainCount > 0) || achHideDone;
    const displayName = st.personaName || st.steamId;
    const syncTimeText = st.syncing ? '同步中…' : steamApi.formatRelativeSync(st.lastSyncedAt);
    let msgHtml = '';
    if (!st.remoteAvailable) {
      msgHtml = '<p class="cp-steam-msg warn" role="status">当前以本地文件打开，已保留上次同步的缓存；在线访问时可继续刷新。</p>';
    } else if (!st.online) {
      msgHtml = '<p class="cp-steam-msg warn" role="status">当前处于离线状态，已保留上次同步的 Steam 成就缓存。</p>';
    } else if (st.errorCode === 'profile_private') {
      msgHtml = renderSteamPrivateGuide(st, true);
    } else if (st.error) {
      msgHtml = `<p class="cp-steam-msg error" role="alert">${esc(st.error)}</p>`;
    } else if (st.notice) {
      msgHtml = `<p class="cp-steam-msg warn" role="status">${esc(st.notice)}</p>`;
    }

    return `
      <div class="cp-steam-bar bound" data-steam-bar="bound">
        <div class="cp-steam-row">
          <div class="cp-steam-id">
            <svg class="ico${st.syncing ? ' spin' : ''}" aria-hidden="true"><use href="#ico-sync"/></svg>
            <div class="cp-steam-id-text">
              <div class="cp-steam-id-line">
                <span class="cp-steam-tag">已绑定 Steam</span>
                <strong class="cp-steam-name" title="${esc(st.steamId)}">${esc(displayName)}</strong>
                ${st.personaName ? `<span class="cp-steam-uid">${esc(st.steamId)}</span>` : ''}
              </div>
              <div class="cp-steam-meta">
                <span>Steam 已解锁 ${matchedCount}/${total}</span>
                <span aria-hidden="true">·</span>
                <span>${esc(syncTimeText)}</span>
                ${derivedSummary ? `<span aria-hidden="true">·</span><span class="cp-steam-derived" data-steam-derived title="已根据 Steam 成就推算对应地图与手札进度，无法唯一匹配的项保留原状，点击条目可手动取消">已推算进度：${esc(derivedSummary)}</span>` : ''}
                ${showRemainBtn ? `<span aria-hidden="true">·</span><button type="button" class="cp-steam-link-btn" data-ach-hide-done aria-pressed="${achHideDone}">${achHideDone ? '显示全部' : `只看剩余 ${remainCount} 项`}</button>` : ''}
                ${!applied ? '<span class="cp-steam-ignored">本档已忽略 Steam 状态</span>' : ''}
              </div>
            </div>
          </div>
          <div class="cp-steam-acts">
            <button type="button" class="cp-pill" data-steam-toggle-slot aria-pressed="${!applied}" title="开启后忽略 Steam 全局解锁状态，仅显示本档进度">仅看本档进度</button>
            <button type="button" class="cp-steam-btn" data-steam-sync ${st.syncing || !st.remoteAvailable ? 'disabled' : ''}>${st.syncing ? '同步中…' : '立即同步'}</button>
            <button type="button" class="cp-steam-btn ghost" data-steam-unlink>解除绑定</button>
          </div>
        </div>
        ${msgHtml}
        <p class="cp-steam-hint">已同步的成就会自动推算对应地图任务、流程步骤、收集与速通进度，无法匹配的项保留原状，手动取消后不会反弹；同步完成后可随时将 Steam 改回私密，跨设备分享链接不包含 Steam 绑定。</p>
      </div>
    `;
  }

  function summarizeAchStatus(statusMap) {
    const items = ctx.achievements.items;
    const total = items.length;
    let doneCount = 0, missTotal = 0, missDone = 0, hiddenTotal = 0, hiddenDone = 0;
    for (const item of items) {
      const st = statusMap.get(item.id);
      if (st.done) doneCount++;
      if (item.missable) {
        missTotal++;
        if (st.done) missDone++;
      }
      if (item.hidden) {
        hiddenTotal++;
        if (st.done) hiddenDone++;
      }
    }
    const pct = total ? Math.round((doneCount / total) * 100) : 0;
    return { total, doneCount, missTotal, missDone, hiddenTotal, hiddenDone, pct };
  }

  function renderAchievementsTab() {
    const esc = ctx.esc;
    const ach = ctx.achievements;
    const safe = isSpoilerFree();
    const statusMap = evalAllAchievements();
    lastAchSteamSig = buildAchStatusSig(statusMap);
    const { total, doneCount, missTotal, missDone, hiddenTotal, hiddenDone, pct } = summarizeAchStatus(statusMap);

    const catCounts = new Map();
    for (const c of ach.categories) catCounts.set(c.id, 0);
    for (const item of ach.items) {
      catCounts.set('all', (catCounts.get('all') || 0) + 1);
      if (item.missable) catCounts.set('missable', (catCounts.get('missable') || 0) + 1);
      catCounts.set(item.category, (catCounts.get(item.category) || 0) + 1);
    }

    const pillsHtml = ach.categories.map(c => {
      const active = achCat === c.id;
      return `<button type="button" class="cp-pill" data-ach-cat="${esc(c.id)}" aria-pressed="${active}">${esc(c.label)}<span class="cp-pill-count">${catCounts.get(c.id) || 0}</span></button>`;
    }).join('');

    return `
      <section class="cp-ach-hero" aria-label="Steam 全成就规划总览">
        <div class="cp-ach-hero-top">
          <div class="cp-ach-meter">
            <div class="cp-ach-meter-head">
              <strong>Steam 全成就进度 ${doneCount} / ${total}</strong>
              <span>${pct}% · 隐藏 ${hiddenDone}/${hiddenTotal} · 易错过 ${missDone}/${missTotal}</span>
            </div>
            <div class="cp-bar" role="progressbar" aria-valuenow="${doneCount}" aria-valuemin="0" aria-valuemax="${total}"><i style="width:${pct}%"></i></div>
          </div>
          ${safe ? '' : `<div class="cp-ach-facts">
            <span class="cp-fact"><b>难度</b>${esc(ach.summary.difficulty)}</span>
            <span class="cp-fact"><b>周目</b>${esc(ach.summary.playthroughs)}</span>
            <span class="cp-fact"><b>联机</b>${esc(ach.summary.online)}</span>
          </div>`}
        </div>
        <p class="cp-ach-note">${safe
          ? '可绑定 Steam 自动同步，也可手动勾选进度或单独揭开成就查看详情（防剧透模式下同步不会自动揭开遮罩内容）。'
          : `${esc(ach.summary.platformNote)} 仅当任务完成能严格保证解锁时自动联动达成；其余首领讨伐、养成与武器招式成就可绑定 Steam 自动同步，或点击左侧勾选框手动记录。`}</p>
        ${renderSteamSyncBar(statusMap)}
      </section>
      ${safe ? '<section class="cp-empty" data-ach-roadmap-masked>成就路线含剧透，已隐藏。</section>' : renderRoadmap(ach.summary)}
      <div class="cp-toolbar">
        <div class="cp-pills" role="group" aria-label="成就分类筛选">${pillsHtml}</div>
        <div class="cp-tools-right">
          ${!safe && achCpFilter ? `<button type="button" class="cp-pill" data-ach-cp-clear aria-pressed="true">关口筛选：${esc(cpById.get(achCpFilter)?.short || achCpFilter)} ✕</button>` : ''}
          <button type="button" class="cp-pill" data-ach-only-hidden aria-pressed="${achOnlyHidden}">仅看隐藏</button>
          <button type="button" class="cp-pill" data-ach-hide-done aria-pressed="${achHideDone}">隐藏已完成</button>
          <input type="search" class="cp-search" id="cp-ach-search" value="${esc(achQuery)}" placeholder="${safe ? '搜成就编号或已显示内容…' : '搜中英文名、ACH 编号或攻略…'}" aria-label="搜索 Steam 成就">
        </div>
      </div>
      <div id="cp-ach-list" class="cp-ach-list">${renderAchievementRows(statusMap)}</div>
    `;
  }

  function isAchievementMasked(item) {
    return isSpoilerFree() && !item.isMeta && !revealedAch.has(item.id);
  }

  function maskedAchievementCode(item) {
    return /^ACH_\d+$/.test(item.apiName) ? item.apiName : '';
  }

  function renderAchievementRows(statusMap) {
    const esc = ctx.esc;
    const safe = isSpoilerFree();
    const terms = achQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = ctx.achievements.items.filter(item => {
      const st = statusMap.get(item.id);
      if (achHideDone && st.done) return false;
      if (achOnlyHidden && !item.hidden) return false;
      if (achCat === 'missable' && !item.missable) return false;
      if (achCat !== 'all' && achCat !== 'missable' && item.category !== achCat) return false;
      if (!safe && achCpFilter && item.checkpointId !== achCpFilter) return false;
      if (terms.length) {
        const content = isAchievementMasked(item)
          ? maskedAchievementCode(item)
          : `${item.apiName} ${item.name} ${item.enName} ${item.condition} ${item.guide} ${item.safeHint}`;
        const maskLabels = safe && !item.isMeta
          ? `${ACH_MASK_TITLE}${item.hidden ? ' 隐藏' : ''}${item.missable ? ' 易错过' : ''}`
          : '';
        const hay = `${content} ${maskLabels}`.toLowerCase();
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });

    if (!rows.length) {
      return '<div class="cp-empty">当前筛选条件下没有匹配的成就条目，试试切换分类或清空关键词。</div>';
    }

    return rows.map(item => {
      const st = statusMap.get(item.id);
      const masked = isAchievementMasked(item);
      const cp = !masked && item.checkpointId ? cpById.get(item.checkpointId) : null;
      const catLabel = achCatById.get(item.category)?.label || item.category;
      const title = masked ? ACH_MASK_TITLE : item.name;
      const code = masked ? maskedAchievementCode(item) : item.apiName;
      const guide = masked ? '' : item.guide;

      const steamApi = getSteamApi();
      const steamDate = st.steam && steamApi ? steamApi.formatUnlockDate(st.steamUnlockTime) : '';
      const steamTitle = st.steam && steamApi ? steamApi.formatUnlockTitle(st.steamUnlockTime) : '已通过 Steam 同步解锁';

      const badges = [
        item.isMeta ? '<span class="cp-badge-meta">全成就总目标</span>' : '',
        !item.isMeta && !masked ? `<span class="cp-ach-cat">${esc(catLabel)}</span>` : '',
        code ? `<span class="cp-ach-api">${esc(code)}</span>` : '',
        item.missable ? `<span class="cp-badge-miss">易错过${cp ? ` · ${esc(cp.short)}` : ''}</span>` : '',
        item.hidden ? '<span class="cp-badge-hid">隐藏</span>' : '',
        st.steam ? `<span class="cp-badge-steam" title="${esc(steamTitle)}">Steam 已解锁${steamDate ? ` · ${esc(steamDate)}` : ''}</span>` : '',
        st.auto ? '<span class="cp-badge-auto">进度联动已达成</span>' : '',
        !st.done && st.canAuto && st.linkTotal > 0
          ? `<span class="ov-row-tag">${item.isMeta ? `其余成就 ${st.linkDone}/${st.linkTotal}` : `联动进度 ${st.linkDone}/${st.linkTotal}`}</span>`
          : '',
      ].filter(Boolean).join('');

      const links = [];
      if (masked) {
        links.push(`<button type="button" class="cp-chip-btn" data-ach-reveal="${esc(item.id)}">揭开此成就（含剧透）</button>`);
      } else {
        for (const qid of item.questIds) links.push(renderQuestChip(qid));
        if (!item.questIds.length && item.region != null) links.push(renderRegionChip(item.region));
      }

      const chkTitle = st.steam && !st.manual
        ? (st.auto
          ? '已通过 Steam 同步与地图进度达成（点击可附加手动勾选）'
          : '已通过 Steam 同步解锁（点击可附加手动勾选）')
        : st.auto && !st.manual
          ? '已由地图任务/收集自动达成（点击可附加手动勾选）'
          : st.manual
            ? (st.steam ? '取消手动勾选（Steam 同步解锁状态仍会保留）' : '取消手动勾选')
            : '标记为已达成';
      const chkStateClass = st.done
        ? (st.steam && !st.manual ? ' on steam' : st.auto && !st.manual ? ' on auto' : ' on')
        : '';

      return `<article class="cp-ach-card${item.isMeta ? ' meta' : ''}${st.done ? ' done' : ''}${item.missable ? ' missable' : ''}" data-ach-card="${esc(item.id)}">
        <button type="button" class="cp-ach-chk${chkStateClass}" data-ach-toggle="${esc(item.id)}" aria-pressed="${st.done}" aria-label="${esc(title)}：${chkTitle}" title="${esc(chkTitle)}">${st.done ? '✓' : ''}</button>
        <div class="cp-ach-main">
          <div class="cp-ach-top"><span class="cp-ach-name">${esc(title)}</span>${!masked && item.enName ? `<span class="cp-ach-en">${esc(item.enName)}</span>` : ''}${badges}</div>
          ${masked ? '' : `<div class="cp-ach-cond">${esc(item.condition)}</div>`}
          ${guide ? `<div class="cp-ach-guide">${esc(guide)}</div>` : ''}
          ${links.length ? `<div class="cp-ach-links">${links.join('')}</div>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  /* ==================== 板块二：流派构筑 ==================== */
  function isBuildPageMasked() {
    return isSpoilerFree() && !buildRevealed;
  }

  function renderBuildsTab() {
    const esc = ctx.esc;
    const data = ctx.builds;
    const subtabs = `
      <div class="cp-subtabs" role="tablist" aria-label="流派与武装视图">
        <button type="button" role="tab" class="cp-subtab${buildSub === 'builds' ? ' active' : ''}" data-bd-sub="builds" aria-selected="${buildSub === 'builds'}">推荐流派构筑（${data.builds.length}）</button>
        <button type="button" role="tab" class="cp-subtab${buildSub === 'arsenal' ? ' active' : ''}" data-bd-sub="arsenal" aria-selected="${buildSub === 'arsenal'}">核心武装与饰品速查（${data.arsenal.length}）</button>
      </div>
    `;

    if (isBuildPageMasked()) {
      const label = buildSub === 'arsenal' ? '武装速查' : '流派构筑';
      return `${subtabs}
        <section class="cp-spoiler-gate" data-bd-masked="${buildSub}">
          <svg class="ico" aria-hidden="true"><use href="#ico-shield"/></svg>
          <h3>${label}已隐藏</h3>
          <p>本页可能透露装备名称、获取地点和关联任务。</p>
          <button type="button" class="ov-btn primary" data-bd-reveal="${buildSub}">展开${label}（含剧透）</button>
        </section>`;
    }

    if (buildSub === 'arsenal') {
      const slots = [
        ['all', '全部装备'],
        ['weapon', '主武器'],
        ['arm', '影之武装'],
        ['gear', '关键饰品'],
      ];
      const slotPills = slots.map(([id, label]) =>
        `<button type="button" class="cp-pill" data-ar-slot="${id}" aria-pressed="${arsenalSlot === id}">${label}</button>`
      ).join('');
      return `
        ${subtabs}
        <div class="cp-toolbar">
          <div class="cp-pills" role="group" aria-label="武装槽位筛选">${slotPills}</div>
          <div class="cp-tools-right">
            <input type="search" class="cp-search" id="cp-ar-search" value="${esc(arsenalQuery)}" placeholder="搜武器、武装名或获取途径…" aria-label="搜索武装速查">
          </div>
        </div>
        <div id="cp-ar-grid" class="cp-arsenal-grid">${renderArsenalCards()}</div>
      `;
    }

    const pillarsHtml = data.overview.pillars.map(p => `
      <div class="cp-pillar">
        <h4>${esc(p.title)}</h4>
        <p>${esc(p.summary)}</p>
        <p class="cp-pillar-tip">要点：${esc(p.tip)}</p>
      </div>
    `).join('');

    const tagPills = data.tags.map(t =>
      `<button type="button" class="cp-pill" data-bd-tag="${esc(t.id)}" aria-pressed="${buildTag === t.id}">${esc(t.label)}</button>`
    ).join('');

    return `
      ${subtabs}
      <section class="cp-pillars-wrap" aria-label="战斗构筑核心机制">
        <div class="cp-pillars-head"><strong>${esc(data.overview.headline)}</strong></div>
        <p class="cp-pillars-intro">${esc(data.overview.intro)}</p>
        <div class="cp-pillars">${pillarsHtml}</div>
      </section>
      <div class="cp-toolbar">
        <div class="cp-pills" role="group" aria-label="流派风格筛选">${tagPills}</div>
        <div class="cp-tools-right">
          <input type="search" class="cp-search" id="cp-bd-search" value="${esc(buildQuery)}" placeholder="搜流派、武器或关键词…" aria-label="搜索流派构筑">
        </div>
      </div>
      <div id="cp-bd-grid" class="cp-build-grid">${renderBuildCards()}</div>
    `;
  }

  function renderBuildCards() {
    const esc = ctx.esc;
    const terms = buildQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const tagLabelMap = new Map(ctx.builds.tags.map(t => [t.id, t.label]));
    const list = ctx.builds.builds.filter(bd => {
      if (buildTag !== 'all' && !bd.tags.includes(buildTag)) return false;
      if (terms.length) {
        const hay = `${bd.name} ${bd.subtitle} ${bd.stage} ${bd.weapons.join(' ')} ${bd.arms.join(' ')} ${bd.gear} ${bd.core}`.toLowerCase();
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });
    if (!list.length) return '<div class="cp-empty">没有找到匹配的流派构筑，试试切换风格标签或清空搜索词。</div>';

    return list.map(bd => {
      const loopHtml = bd.loop.map((step, i) =>
        `<li><span class="cp-loop-num">${i + 1}</span><span>${esc(step)}</span></li>`
      ).join('');
      const qChips = bd.questIds.map(renderQuestChip).filter(Boolean).join('');
      const tagChips = bd.tags.map(t => `<span class="cp-diff-tag">${esc(tagLabelMap.get(t) || t)}</span>`).join('');
      return `<article class="cp-build-card" data-bd-card="${esc(bd.id)}">
        <div class="cp-build-head">
          <div>
            <h3>${esc(bd.name)}</h3>
            <p class="cp-build-sub">${esc(bd.subtitle)}</p>
          </div>
          <div class="cp-build-meta">
            <span class="cp-stage-tag">${esc(bd.stage)}</span>
            <span class="cp-diff-tag">${esc(bd.difficulty)}</span>
            ${tagChips}
          </div>
        </div>
        <div class="cp-loadout">
          <div class="cp-loadout-row"><span>主武器</span><b>${esc(bd.weapons.join(' / '))}</b></div>
          <div class="cp-loadout-row"><span>影之武装</span><b>${esc(bd.arms.join(' / '))}</b></div>
          <div class="cp-loadout-row"><span>饰品秘药</span><b>${esc(bd.gear)}</b></div>
        </div>
        <p class="cp-build-core">${esc(bd.core)}</p>
        <ol class="cp-loop">${loopHtml}</ol>
        <div class="cp-proscons">
          <div class="cp-pros"><b>优势</b>${esc(bd.pros)}</div>
          <div class="cp-cons"><b>注意</b>${esc(bd.cons)}</div>
        </div>
        ${qChips ? `<div class="cp-build-foot"><span class="cp-build-foot-label">核心获取任务：</span>${qChips}</div>` : ''}
      </article>`;
    }).join('');
  }

  function matchArsenalSlot(slotText, filter) {
    if (filter === 'all') return true;
    if (filter === 'weapon') return slotText.includes('主武器');
    if (filter === 'arm') return slotText.includes('影之武装');
    if (filter === 'gear') return slotText.includes('饰品');
    return true;
  }

  function renderArsenalCards() {
    const esc = ctx.esc;
    const terms = arsenalQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = ctx.builds.arsenal.filter(item => {
      if (!matchArsenalSlot(item.slot, arsenalSlot)) return false;
      if (terms.length) {
        const regName = item.region != null ? (ctx.regions[item.region] || '') : '';
        const hay = `${item.name} ${item.slot} ${item.style} ${item.obtain} ${item.note} ${regName}`.toLowerCase();
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });
    if (!list.length) return '<div class="cp-empty">没有找到匹配的武装或饰品条目。</div>';

    return list.map(item => {
      const acts = [];
      if (item.questId) acts.push(renderQuestChip(item.questId));
      if (item.pinId != null) acts.push(renderPinChip(item.pinId, item.name, item.questId));
      else if (item.region != null) acts.push(renderRegionChip(item.region));
      return `<article class="cp-ar-card" data-ar-card="${esc(item.id)}">
        <div class="cp-ar-head">
          <h4>${esc(item.name)}</h4>
          <span class="cp-ar-slot">${esc(item.slot)}</span>
        </div>
        <div class="cp-ar-style">定位：${esc(item.style)}</div>
        <div class="cp-ar-obtain">获取：${esc(item.obtain)}</div>
        <div class="cp-ar-note">${esc(item.note)}</div>
        ${acts.length ? `<div class="cp-ar-acts">${acts.join('')}</div>` : ''}
      </article>`;
    }).join('');
  }

  /* ==================== 板块三：资料库 Wiki ==================== */
  function escLines(text) {
    return ctx.esc(text).replace(/\n/g, '<br>');
  }

  function isLoreMasked(entry) {
    return isSpoilerFree() && !revealedLore.has(entry.id);
  }

  function maskedLoreTitle(entry) {
    return `${LORE_MASK_TITLE} ${loreNumberById.get(entry.id)}`;
  }

  // 遮罩时用目录编号，避免在按钮属性中暴露带语义的词条 ID。
  function loreEntryId(ref) {
    if (loreById.has(ref)) return ref;
    if (!/^\d+$/.test(ref)) return '';
    return ctx.lore.entries[Number(ref) - 1]?.id || '';
  }

  function matchesLoreQuery(entry, terms) {
    const maskLabel = isSpoilerFree() ? maskedLoreTitle(entry) : '';
    if (isLoreMasked(entry)) return terms.every(t => maskLabel.includes(t));
    const cat = loreCatById.get(entry.category);
    const regName = entry.region != null ? (ctx.regions[entry.region] || '') : '';
    const docText = (entry.documents || []).map(d =>
      `${d.title} ${d.location || ''} ${(d.paragraphs || []).join(' ')} ${d.signature || ''}`
    ).join(' ');
    const memText = (entry.memories || []).map(m =>
      `${m.name} ${m.bonus || ''} ${m.description || ''} ${(m.segments || []).map(s => `${s.title} ${(s.lines || []).map(l => `${l.speaker} ${l.text}`).join(' ')}`).join(' ')}`
    ).join(' ');
    const hay = `${maskLabel} ${entry.title} ${entry.subtitle} ${entry.format} ${entry.summary} ${entry.excerpt} ${entry.sourceNote} ${entry.tags.join(' ')} ${entry.sections.map(s => s.heading + ' ' + s.paragraphs.join(' ')).join(' ')} ${docText} ${memText} ${cat ? cat.name : ''} ${regName}`.toLowerCase();
    return terms.every(t => hay.includes(t));
  }

  function filteredLoreEntries() {
    const terms = loreQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return ctx.lore.entries.filter(entry => {
      if (loreUnreadOnly && ctx.loreStore.set.has(entry.id)) return false;
      return !terms.length || matchesLoreQuery(entry, terms);
    });
  }

  function ensureLoreSelection() {
    if (loreSelectedId && loreById.has(loreSelectedId)) return;
    const first = ctx.lore.entries[0];
    if (first) loreSelectedId = first.id;
  }

  function renderLoreTab() {
    ensureLoreSelection();
    const esc = ctx.esc;
    const readCount = ctx.loreStore.set.size;
    const total = ctx.lore.entries.length;
    const placeholder = isSpoilerFree() ? '搜词条编号或已揭开的内容…' : '检索书卷原文、记忆之花、人物、碑文…';
    return `
      <div class="cp-wiki-shell${loreDrawerOpen ? ' drawer-open' : ''}" id="cp-wiki-shell">
        <div class="cp-wiki-backdrop" data-wiki-drawer-close></div>
        <aside class="cp-wiki-nav" aria-label="资料库目录">
          <div class="cp-wiki-nav-head">
            <input type="search" class="cp-search" id="cp-wiki-search" value="${esc(loreQuery)}" placeholder="${placeholder}" aria-label="检索资料库">
            <div class="cp-wiki-nav-stats">
              <span>已阅 <b>${readCount}/${total}</b> 篇</span>
              <button type="button" class="cp-pill" data-wiki-unread aria-pressed="${loreUnreadOnly}" style="min-height:24px;padding:0 8px;font-size:11px">仅看未读</button>
            </div>
          </div>
          <div class="cp-wiki-tree" id="cp-wiki-tree" role="navigation" aria-label="藏经阁目录树">${renderWikiTree()}</div>
        </aside>
        <section class="cp-wiki-reader" id="cp-wiki-reader" aria-label="词条正文阅读器">${renderWikiReader()}</section>
      </div>
    `;
  }

  function renderWikiTree() {
    const esc = ctx.esc;
    const entries = filteredLoreEntries();
    if (!entries.length) {
      return '<div class="cp-empty" style="margin:8px">没有找到匹配的词条，试试换个关键词或关闭「仅看未读」。</div>';
    }
    const byCat = new Map();
    for (const e of entries) {
      if (!byCat.has(e.category)) byCat.set(e.category, []);
      byCat.get(e.category).push(e);
    }

    return ctx.lore.categories.map(cat => {
      const list = byCat.get(cat.id);
      if (!list || !list.length) return '';
      const collapsed = !loreQuery.trim() && loreCollapsedCats.has(cat.id);
      const readInCat = list.filter(e => ctx.loreStore.set.has(e.id)).length;
      const itemsHtml = collapsed ? '' : list.map(entry => {
        const active = entry.id === loreSelectedId;
        const isRead = ctx.loreStore.set.has(entry.id);
        const masked = isLoreMasked(entry);
        const ref = masked ? loreNumberById.get(entry.id) : entry.id;
        const displayTitle = masked ? maskedLoreTitle(entry) : entry.title;
        return `<button type="button" class="cp-wiki-item${active ? ' active' : ''}${isRead ? ' read' : ''}" data-wiki-select="${esc(ref)}" aria-current="${active ? 'page' : 'false'}">
          <span class="cp-wiki-dot" aria-hidden="true"></span>
          <span class="cp-wiki-item-main">
            <span class="cp-wiki-item-title">${esc(displayTitle)}</span>
            ${masked ? '' : `<span class="cp-wiki-item-meta">
              <span>${esc(entry.format)}</span>
              ${entry.region != null && ctx.regions[entry.region] ? `<span>· ${esc(ctx.regions[entry.region])}</span>` : ''}
            </span>`}
          </span>
        </button>`;
      }).join('');

      return `<div class="cp-wiki-group">
        <button type="button" class="cp-wiki-cat-btn" data-wiki-cat="${esc(cat.id)}" aria-expanded="${!collapsed}">
          <span>${collapsed ? '▸' : '▾'} ${esc(cat.name)}</span>
          <span class="cp-wiki-cat-meta">${readInCat}/${list.length}</span>
        </button>
        ${collapsed ? '' : `<div class="cp-wiki-items">${itemsHtml}</div>`}
      </div>`;
    }).filter(Boolean).join('');
  }

  function renderWikiReader() {
    ensureLoreSelection();
    const esc = ctx.esc;
    const entry = loreById.get(loreSelectedId);
    if (!entry) return '<div class="cp-empty" style="margin:20px">请选择左侧目录中的任意词条开始阅读。</div>';

    const cat = loreCatById.get(entry.category);
    const isRead = ctx.loreStore.set.has(entry.id);
    const masked = isLoreMasked(entry);
    const ref = masked ? loreNumberById.get(entry.id) : entry.id;

    const fontBtns = FONT_SIZES.map(([key, label]) =>
      `<button type="button" data-wiki-font="${key}" aria-pressed="${loreFont === key}" title="切换正文为${label}字号">${label}</button>`
    ).join('');

    const backBtn = loreHistory.length
      ? `<button type="button" class="ov-mini-btn" data-wiki-back title="返回上一篇词条">← 返回上一篇</button>`
      : '';

    const rbar = `
      <div class="cp-wiki-rbar">
        <div class="cp-wiki-rbar-left">
          <button type="button" class="ov-mini-btn cp-wiki-drawer-btn" data-wiki-drawer-open aria-expanded="${loreDrawerOpen}">☰ 目录</button>
          ${backBtn}
          <span class="cp-wiki-crumb">${masked ? esc(maskedLoreTitle(entry)) : `<b>${esc(cat ? cat.short : '')}</b> › ${esc(entry.format)}`}</span>
        </div>
        <div class="cp-wiki-rbar-right">
          <div class="cp-font-group" role="group" aria-label="正文字号">${fontBtns}</div>
          <button type="button" class="ov-mini-btn${isRead ? ' on' : ''}" data-wiki-toggle-read="${esc(ref)}" aria-pressed="${isRead}">${isRead ? '✓ 已阅' : '标为已阅'}</button>
        </div>
      </div>
    `;

    if (masked) {
      return `${rbar}
        <div class="cp-wiki-article-wrap" id="cp-wiki-article-wrap">
          <div class="cp-spoiler-gate" data-wiki-masked>
            <svg class="ico" aria-hidden="true"><use href="#ico-shield"/></svg>
            <h3>本篇词条已隐藏</h3>
            <p>展开后可能看到剧情、人物和地点信息。</p>
            <button type="button" class="ov-btn primary" data-wiki-reveal="${esc(ref)}">揭开本篇（含剧透）</button>
          </div>
        </div>
      `;
    }

    const acts = [];
    if (entry.questId) acts.push(renderQuestChip(entry.questId));
    if (entry.pinId != null) acts.push(renderPinChip(entry.pinId, entry.title, entry.questId));
    else if (entry.region != null) acts.push(renderRegionChip(entry.region));

    const hasDocs = Array.isArray(entry.documents) && entry.documents.length > 0;
    const hasMems = Array.isArray(entry.memories) && entry.memories.length > 0;
    const hasPrimary = hasDocs || hasMems;

    const docsHtml = hasDocs ? `
      <nav class="cp-wiki-toc" aria-label="卷内篇目快速跳转">
        <div class="cp-wiki-toc-head"><span>卷内篇目</span><span class="cp-wiki-toc-count">共 ${entry.documents.length} 篇原文</span></div>
        <div class="cp-wiki-toc-list">
          ${entry.documents.map((doc, idx) => `<button type="button" class="cp-wiki-toc-btn" data-doc-jump="cp-doc-${idx}"><span class="cp-wiki-toc-idx">${String(idx + 1).padStart(2, '0')}</span><span>${esc(doc.title)}</span></button>`).join('')}
        </div>
      </nav>
      <div class="cp-wiki-manuscripts" aria-label="游戏典藏原文">
        <div class="cp-wiki-block-label">典藏原文 · 完整收录</div>
        ${entry.documents.map((doc, idx) => `
          <article class="cp-doc-card" id="cp-doc-${idx}">
            <header class="cp-doc-head">
              <div class="cp-doc-title-row">
                <span class="cp-doc-num">${String(idx + 1).padStart(2, '0')}</span>
                <h4>${esc(doc.title)}</h4>
              </div>
              ${doc.location ? `<span class="cp-doc-loc"><svg class="ico" aria-hidden="true"><use href="#ico-pin"/></svg>${esc(doc.location)}</span>` : ''}
            </header>
            <div class="cp-doc-body${doc.centered ? ' is-centered' : ''}">
              ${doc.paragraphs.map(p => `<p>${escLines(p)}</p>`).join('')}
            </div>
            ${doc.signature ? `<footer class="cp-doc-sig">${escLines(doc.signature)}</footer>` : ''}
          </article>
        `).join('')}
      </div>
    ` : '';

    const memsHtml = hasMems ? `
      <nav class="cp-wiki-toc" aria-label="本区记忆之花快速跳转">
        <div class="cp-wiki-toc-head"><span>本区记忆之花</span><span class="cp-wiki-toc-count">共 ${entry.memories.length} 朵</span></div>
        <div class="cp-wiki-toc-list">
          ${entry.memories.map((m, idx) => `<button type="button" class="cp-wiki-toc-btn" data-doc-jump="cp-mem-${idx}"><span class="cp-wiki-toc-idx">${String(idx + 1).padStart(2, '0')}</span><span>${esc(m.name)}</span><span class="cp-wiki-toc-sub">${m.petals}瓣</span></button>`).join('')}
        </div>
      </nav>
      <div class="cp-wiki-memories" aria-label="记忆之花原声追忆">
        <div class="cp-wiki-block-label">记忆之花 · 原声追忆</div>
        ${entry.memories.map((m, idx) => `
          <article class="cp-mem-card" id="cp-mem-${idx}">
            <header class="cp-mem-head">
              <h4>${esc(m.name)}</h4>
              <div class="cp-mem-meta">
                <span class="cp-mem-pill">${m.petals} 瓣</span>
                <span class="cp-mem-pill bonus">${esc(m.bonus)}</span>
              </div>
            </header>
            <p class="cp-mem-desc">${escLines(m.description)}</p>
            ${m.segments && m.segments.length ? `<div class="cp-mem-segs">${m.segments.map(seg => `
              <section class="cp-mem-seg">
                <h5>${esc(seg.title)}</h5>
                <div class="cp-mem-lines">
                  ${seg.lines.map(ln => ln.speaker
                    ? `<div class="cp-mem-line"><span class="cp-mem-spk">${esc(ln.speaker)}</span><span class="cp-mem-txt">${escLines(ln.text)}</span></div>`
                    : `<div class="cp-mem-line is-aside"><span class="cp-mem-txt">${escLines(ln.text)}</span></div>`
                  ).join('')}
                </div>
              </section>
            `).join('')}</div>` : ''}
          </article>
        `).join('')}
      </div>
    ` : '';

    const sectionsHtml = entry.sections.map(sec => `
      <section class="cp-wiki-sec">
        <h3>${esc(sec.heading)}</h3>
        ${sec.paragraphs.map(p => `<p>${esc(p)}</p>`).join('')}
      </section>
    `).join('');

    const editorialHtml = hasPrimary
      ? `<div class="cp-wiki-editorial"><div class="cp-wiki-block-label">编注与导读</div>${sectionsHtml}</div>`
      : `<blockquote class="cp-wiki-excerpt">${esc(entry.excerpt)}</blockquote>${sectionsHtml}`;

    const tagsHtml = entry.tags.map(t =>
      `<button type="button" class="cp-wiki-tag" data-wiki-tag="${esc(t)}" title="按标签「${esc(t)}」筛选目录"># ${esc(t)}</button>`
    ).join('');

    const relatedEntries = entry.related.map(id => loreById.get(id)).filter(Boolean);
    const relatedHtml = relatedEntries.length ? `
      <div class="cp-wiki-related">
        <h4>关联词条延展阅读</h4>
        <div class="cp-wiki-rel-grid">
          ${relatedEntries.map(rel => {
            const relMasked = isLoreMasked(rel);
            const relRef = relMasked ? loreNumberById.get(rel.id) : rel.id;
            const relCat = loreCatById.get(rel.category);
            return `<button type="button" class="cp-wiki-rel-card" data-wiki-select="${esc(relRef)}">
              <strong>${esc(relMasked ? maskedLoreTitle(rel) : rel.title)}</strong>
              <span>${relMasked ? '选择后可单独揭开' : `${esc(relCat ? relCat.short : '')} · ${esc(rel.summary)}`}</span>
            </button>`;
          }).join('')}
        </div>
      </div>
    ` : '';

    return `${rbar}
      <div class="cp-wiki-article-wrap" id="cp-wiki-article-wrap">
        <article class="cp-wiki-article fs-${loreFont}">
          <header class="cp-wiki-art-head">
            <div class="cp-wiki-art-kicker">
              <span>${esc(cat ? cat.name : '')}</span>
              <span>·</span>
              <span>${esc(entry.format)}</span>
              ${entry.spoilerLevel === 2 ? '<span class="cp-wiki-lock">终局考据</span>' : entry.spoilerLevel === 1 ? '<span class="cp-wiki-lock">中后期剧透</span>' : ''}
            </div>
            <h1>${esc(entry.title)}</h1>
            <p class="cp-wiki-art-sub">${esc(entry.subtitle)}</p>
            <p class="cp-wiki-art-source">收录出处：${esc(entry.sourceNote)}</p>
            ${acts.length ? `<div class="cp-wiki-art-acts">${acts.join('')}</div>` : ''}
          </header>
          ${docsHtml}
          ${memsHtml}
          ${editorialHtml}
          <div class="cp-wiki-tags">${tagsHtml}</div>
          ${relatedHtml}
        </article>
      </div>
    `;
  }

  /* ==================== 主渲染与局部刷新 ==================== */
  function renderBody() {
    const body = $('compendium-body');
    if (!body || !ctx) return;
    syncSpoilerRevealScope();
    lastRenderedSpoilerFree = isSpoilerFree();
    lastRenderedSlotId = getActiveSlotId();
    lastRenderedLoreSig = buildLoreStatusSig();
    syncTabsUI();
    syncTabBadges();
    if (activeTab === 'achievements') {
      body.innerHTML = renderAchievementsTab();
    } else if (activeTab === 'builds') {
      body.innerHTML = renderBuildsTab();
      if (buildTargetId && !isBuildPageMasked()) {
        const card = buildSub === 'arsenal' ? 'data-ar-card' : 'data-bd-card';
        scrollToSelector(`[${card}="${CSS.escape(buildTargetId)}"]`);
        buildTargetId = '';
      }
    } else {
      body.innerHTML = renderLoreTab();
    }
  }

  function scrollToSelector(selector) {
    requestAnimationFrame(() => {
      const el = $('compendium-body')?.querySelector(selector);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.style.outline = '2px solid rgba(232,203,146,.85)';
      setTimeout(() => { if (el.isConnected) el.style.outline = ''; }, 1600);
    });
  }

  function selectLoreEntry(id, pushHistory = true) {
    if (!loreById.has(id)) return;
    if (pushHistory && loreSelectedId && loreSelectedId !== id) {
      loreHistory.push(loreSelectedId);
      if (loreHistory.length > 24) loreHistory.shift();
    }
    loreSelectedId = id;
    const entry = loreById.get(id);
    if (entry) loreCollapsedCats.delete(entry.category);
    loreDrawerOpen = false;
    const shell = $('cp-wiki-shell');
    if (shell) shell.classList.remove('drawer-open');
    const tree = $('cp-wiki-tree');
    if (tree) tree.innerHTML = renderWikiTree();
    const reader = $('cp-wiki-reader');
    if (reader) reader.innerHTML = renderWikiReader();
    const wrap = $('cp-wiki-article-wrap');
    if (wrap) wrap.scrollTop = 0;
  }

  /* ==================== 开关与事件绑定 ==================== */
  function clearBuildView() {
    buildRevealed = false;
    buildTargetId = '';
  }

  function setActiveTab(tab) {
    if (tab !== activeTab) clearBuildView();
    activeTab = tab;
  }

  function setBuildSub(sub) {
    if (sub !== buildSub) clearBuildView();
    buildSub = sub;
  }

  function open(tab, targetId) {
    if (!ctx) return;
    const modal = $('compendium-modal');
    if (!modal) return;
    if (tab === 'achievements' || tab === 'builds' || tab === 'lore') setActiveTab(tab);
    if (targetId) {
      if (activeTab === 'lore' && loreById.has(targetId)) {
        loreQuery = '';
        loreQueryFromTag = false;
        loreUnreadOnly = false;
        loreSelectedId = targetId;
        const entry = loreById.get(targetId);
        if (entry) loreCollapsedCats.delete(entry.category);
      } else if (activeTab === 'builds') {
        setBuildSub(targetId.startsWith('ar-') ? 'arsenal' : 'builds');
        buildTargetId = targetId;
        if (buildSub === 'arsenal') {
          arsenalSlot = 'all';
          arsenalQuery = '';
        } else {
          buildTag = 'all';
          buildQuery = '';
        }
      } else if (activeTab === 'achievements') {
        achCat = 'all';
        achCpFilter = '';
        achHideDone = false;
        achOnlyHidden = false;
        achQuery = '';
      }
    }

    if (!openFlag) {
      returnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openFlag = true;
      modal.hidden = false;
      ctx.onOpenChange?.(true);
    }
    renderBody();
    if (activeTab === 'achievements') getSteamApi()?.maybeAutoSync?.();
    if (targetId && activeTab === 'achievements') scrollToSelector(`[data-ach-card="${CSS.escape(targetId)}"]`);
    else if (targetId && activeTab === 'builds' && isBuildPageMasked()) scrollToSelector(`[data-bd-masked="${buildSub}"]`);
    const activeTabBtn = modal.querySelector(`[data-cp-tab="${activeTab}"]`);
    (activeTabBtn || $('compendium-close'))?.focus({ preventScroll: true });
  }

  function close(restoreFocus = true) {
    if (!openFlag) return;
    const modal = $('compendium-modal');
    openFlag = false;
    loreDrawerOpen = false;
    resetSpoilerReveals();
    buildTargetId = '';
    if (modal) modal.hidden = true;
    $('compendium-body')?.replaceChildren();
    ctx?.onOpenChange?.(false);
    if (restoreFocus) {
      const target = returnFocusEl && returnFocusEl.isConnected ? returnFocusEl : $('compendium-btn');
      target?.focus({ preventScroll: true });
    }
    returnFocusEl = null;
  }

  function bindEvents() {
    const modal = $('compendium-modal');
    if (!modal || modal.dataset.bound) return;
    modal.dataset.bound = '1';

    modal.addEventListener('click', e => {
      if (!openFlag) return;
      if (e.target === modal) { close(true); return; }
      const el = e.target.closest('button,[data-wiki-drawer-close]');
      if (!el) return;

      if (el.id === 'compendium-close') { close(true); return; }
      if (el.hasAttribute('data-cp-spoiler')) {
        ctx.onToggleSpoiler?.();
        return;
      }
      if (el.dataset.cpTab) {
        setActiveTab(el.dataset.cpTab);
        renderBody();
        if (activeTab === 'achievements') getSteamApi()?.maybeAutoSync?.();
        return;
      }

      // 通用地图直达动作
      if (el.dataset.cpJumpQuest) {
        const qid = el.dataset.cpJumpQuest;
        close(false);
        ctx.onJumpQuest?.(qid);
        return;
      }
      if (el.dataset.cpJumpPin) {
        const pin = +el.dataset.cpJumpPin;
        const label = el.dataset.cpPinLabel || '';
        const qid = el.dataset.cpPinQuest || '';
        close(false);
        ctx.onJumpPin?.(pin, label, qid);
        return;
      }
      if (el.dataset.cpJumpRegion) {
        const reg = +el.dataset.cpJumpRegion;
        close(false);
        ctx.onJumpRegion?.(reg);
        return;
      }

      // 成就板块交互
      if (el.dataset.achToggle) {
        ctx.achStore.toggle(el.dataset.achToggle);
        renderBody();
        return;
      }
      if (el.dataset.achReveal) {
        const id = el.dataset.achReveal;
        if (activeTab !== 'achievements' || !isSpoilerFree()) return;
        revealedAch.add(id);
        const list = $('cp-ach-list');
        if (list) list.innerHTML = renderAchievementRows(evalAllAchievements());
        return;
      }
      if (el.dataset.achCat) {
        achCat = el.dataset.achCat;
        renderBody();
        return;
      }
      if (el.dataset.achCp && !isSpoilerFree()) {
        achCpFilter = achCpFilter === el.dataset.achCp ? '' : el.dataset.achCp;
        renderBody();
        return;
      }
      if (el.hasAttribute('data-ach-cp-clear')) {
        achCpFilter = '';
        renderBody();
        return;
      }
      if (el.hasAttribute('data-ach-only-hidden')) {
        achOnlyHidden = !achOnlyHidden;
        renderBody();
        return;
      }
      if (el.hasAttribute('data-ach-hide-done')) {
        achHideDone = !achHideDone;
        renderBody();
        return;
      }
      if (el.hasAttribute('data-steam-sync')) {
        handleSteamSync();
        return;
      }
      if (el.hasAttribute('data-steam-retry')) {
        const steamApi = getSteamApi();
        if (steamApi?.getState().bound) handleSteamSync();
        else handleSteamBind({ force: true });
        return;
      }
      if (el.hasAttribute('data-steam-unlink')) {
        const steamApi = getSteamApi();
        if (steamApi) {
          steamInputDraft = '';
          steamApi.unlink();
          ctx.showToast?.('已解除 Steam 成就绑定');
        }
        return;
      }
      if (el.hasAttribute('data-steam-toggle-slot')) {
        const steamApi = getSteamApi();
        if (steamApi) {
          const sid = getActiveSlotId();
          steamApi.setAppliedToSlot(sid, !steamApi.isAppliedToSlot(sid));
        }
        return;
      }

      // 流派板块交互
      if (el.dataset.bdSub) {
        setBuildSub(el.dataset.bdSub);
        renderBody();
        return;
      }
      if (el.dataset.bdReveal) {
        if (activeTab !== 'builds' || el.dataset.bdReveal !== buildSub || !isBuildPageMasked()) return;
        buildRevealed = true;
        renderBody();
        return;
      }
      if (el.dataset.bdTag) {
        buildTag = el.dataset.bdTag;
        renderBody();
        return;
      }
      if (el.dataset.arSlot) {
        arsenalSlot = el.dataset.arSlot;
        renderBody();
        return;
      }

      // 资料库 Wiki 交互
      if (el.dataset.wikiSelect) {
        selectLoreEntry(loreEntryId(el.dataset.wikiSelect));
        return;
      }
      if (el.dataset.wikiCat) {
        const cid = el.dataset.wikiCat;
        if (loreCollapsedCats.has(cid)) loreCollapsedCats.delete(cid);
        else loreCollapsedCats.add(cid);
        const tree = $('cp-wiki-tree');
        if (tree) tree.innerHTML = renderWikiTree();
        return;
      }
      if (el.hasAttribute('data-wiki-unread')) {
        loreUnreadOnly = !loreUnreadOnly;
        renderBody();
        return;
      }
      if (el.dataset.wikiFont) {
        saveFontPref(el.dataset.wikiFont);
        const reader = $('cp-wiki-reader');
        if (reader) reader.innerHTML = renderWikiReader();
        return;
      }
      if (el.dataset.wikiToggleRead) {
        const id = loreEntryId(el.dataset.wikiToggleRead);
        if (!id) return;
        ctx.loreStore.toggle(id);
        syncTabBadges();
        const tree = $('cp-wiki-tree');
        if (tree) tree.innerHTML = renderWikiTree();
        const reader = $('cp-wiki-reader');
        if (reader) reader.innerHTML = renderWikiReader();
        const statsEl = modal.querySelector('.cp-wiki-nav-stats b');
        if (statsEl) statsEl.textContent = `${ctx.loreStore.set.size}/${ctx.lore.entries.length}`;
        return;
      }
      if (el.dataset.wikiReveal) {
        const id = loreEntryId(el.dataset.wikiReveal);
        const entry = loreById.get(id);
        if (activeTab !== 'lore' || id !== loreSelectedId || !entry || !isLoreMasked(entry)) return;
        revealedLore.add(id);
        const tree = $('cp-wiki-tree');
        if (tree) tree.innerHTML = renderWikiTree();
        const reader = $('cp-wiki-reader');
        if (reader) reader.innerHTML = renderWikiReader();
        return;
      }
      if (el.hasAttribute('data-wiki-back')) {
        const prev = loreHistory.pop();
        if (prev) selectLoreEntry(prev, false);
        return;
      }
      if (el.dataset.docJump) {
        const target = $('cp-wiki-article-wrap')?.querySelector(`#${CSS.escape(el.dataset.docJump)}`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          target.classList.add('is-target');
          setTimeout(() => { if (target.isConnected) target.classList.remove('is-target'); }, 1500);
        }
        return;
      }
      if (el.dataset.wikiTag) {
        loreQuery = el.dataset.wikiTag;
        loreQueryFromTag = true;
        loreDrawerOpen = true;
        renderBody();
        return;
      }
      if (el.hasAttribute('data-wiki-drawer-open')) {
        loreDrawerOpen = !loreDrawerOpen;
        $('cp-wiki-shell')?.classList.toggle('drawer-open', loreDrawerOpen);
        el.setAttribute('aria-expanded', String(loreDrawerOpen));
        return;
      }
      if (el.hasAttribute('data-wiki-drawer-close')) {
        loreDrawerOpen = false;
        $('cp-wiki-shell')?.classList.remove('drawer-open');
        const btn = modal.querySelector('[data-wiki-drawer-open]');
        if (btn) btn.setAttribute('aria-expanded', 'false');
      }
    });

    modal.addEventListener('submit', e => {
      if (!openFlag) return;
      const form = e.target;
      if (form instanceof HTMLFormElement && form.hasAttribute('data-steam-form')) {
        e.preventDefault();
        handleSteamBind();
      }
    });

    // 输入框局部刷新（避免重绘销毁 input 导致输入法失焦）
    modal.addEventListener('input', e => {
      if (!openFlag) return;
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.id === 'cp-steam-input') {
        steamInputDraft = target.value;
      } else if (target.id === 'cp-ach-search') {
        achQuery = target.value;
        const list = $('cp-ach-list');
        if (list) list.innerHTML = renderAchievementRows(evalAllAchievements());
      } else if (target.id === 'cp-bd-search') {
        buildQuery = target.value;
        const grid = $('cp-bd-grid');
        if (grid) grid.innerHTML = renderBuildCards();
      } else if (target.id === 'cp-ar-search') {
        arsenalQuery = target.value;
        const grid = $('cp-ar-grid');
        if (grid) grid.innerHTML = renderArsenalCards();
      } else if (target.id === 'cp-wiki-search') {
        loreQuery = target.value;
        loreQueryFromTag = false;
        const tree = $('cp-wiki-tree');
        if (tree) tree.innerHTML = renderWikiTree();
      }
    });

    // Tab 焦点环困在模态窗内
    modal.addEventListener('keydown', e => {
      if (!openFlag) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = [...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),summary,[tabindex]:not([tabindex="-1"])')]
        .filter(el => el.getClientRects().length);
      if (!focusables.length) return;
      const toastBtn = document.querySelector('#toast.show:not([hidden]) [data-toast-action]:not(:disabled)');
      const visibleToast = toastBtn && toastBtn.getClientRects().length ? toastBtn : null;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); (visibleToast || last).focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); (visibleToast || first).focus(); }
    });
  }

  function refreshSteamInPlace() {
    const body = $('compendium-body');
    if (!body || !ctx) return;
    const barEl = body.querySelector('.cp-steam-bar');
    const heroEl = body.querySelector('.cp-ach-hero');
    const listEl = $('cp-ach-list');
    if (!barEl || !heroEl || !listEl) {
      renderBody();
      return;
    }

    const activeEl = document.activeElement;
    const hadSteamFocus = activeEl?.id === 'cp-steam-input';
    const selStart = hadSteamFocus ? activeEl.selectionStart : null;
    const selEnd = hadSteamFocus ? activeEl.selectionEnd : null;
    const wasHelpOpen = Boolean(barEl.querySelector('.cp-steam-help')?.open);

    const statusMap = evalAllAchievements();
    const tmp = document.createElement('div');
    tmp.innerHTML = renderSteamSyncBar(statusMap).trim();
    const nextBar = tmp.firstElementChild;
    if (nextBar) {
      if (wasHelpOpen) {
        const nextHelp = nextBar.querySelector('.cp-steam-help');
        if (nextHelp) nextHelp.open = true;
      }
      barEl.replaceWith(nextBar);
    }

    const nextSig = buildAchStatusSig(statusMap);
    if (nextSig !== lastAchSteamSig) {
      lastAchSteamSig = nextSig;
      const { total, doneCount, missTotal, missDone, hiddenTotal, hiddenDone, pct } = summarizeAchStatus(statusMap);
      const headStrong = heroEl.querySelector('.cp-ach-meter-head strong');
      const headSpan = heroEl.querySelector('.cp-ach-meter-head span');
      const bar = heroEl.querySelector('.cp-bar');
      const barFill = bar?.querySelector('i');
      if (headStrong) headStrong.textContent = `Steam 全成就进度 ${doneCount} / ${total}`;
      if (headSpan) headSpan.textContent = `${pct}% · 隐藏 ${hiddenDone}/${hiddenTotal} · 易错过 ${missDone}/${missTotal}`;
      if (bar) bar.setAttribute('aria-valuenow', String(doneCount));
      if (barFill) barFill.style.width = `${pct}%`;
      if (!isSpoilerFree()) {
        const roadmapEl = body.querySelector('.cp-roadmap');
        if (roadmapEl) {
          const rmTmp = document.createElement('div');
          rmTmp.innerHTML = renderRoadmap(ctx.achievements.summary).trim();
          if (rmTmp.firstElementChild) roadmapEl.replaceWith(rmTmp.firstElementChild);
        }
      }
      listEl.innerHTML = renderAchievementRows(statusMap);
    }

    syncTabBadges();

    if (hadSteamFocus) {
      const nextInput = $('cp-steam-input');
      if (nextInput && !nextInput.disabled) {
        nextInput.focus({ preventScroll: true });
        if (selStart != null && selEnd != null) {
          try { nextInput.setSelectionRange(selStart, selEnd); } catch {}
        }
      }
    }
  }

  function steamSpoilerMaskSuffix(steamApi) {
    if (!isSpoilerFree() || !steamApi) return '';
    const hasMaskedUnlocked = ctx.achievements.items.some(
      item => isAchievementMasked(item) && steamApi.getUnlockTime(item.apiName) !== null
    );
    return hasMaskedUnlocked ? '（未揭开成就仍保持遮罩）' : '';
  }

  async function handleSteamBind(opts) {
    const steamApi = getSteamApi();
    if (!steamApi) return;
    const inputEl = $('cp-steam-input');
    const raw = inputEl ? inputEl.value : steamInputDraft;
    steamInputDraft = raw;
    const res = await steamApi.bind(raw, opts);
    if (res && res.ok) {
      steamInputDraft = '';
      const count = steamApi.countUnlockedForItems(ctx.achievements.items);
      const suffix = steamSpoilerMaskSuffix(steamApi);
      const derived = formatDerivedSummary(steamApi);
      const derivedSuffix = derived ? `，已推算地图进度（${derived}）` : '';
      ctx.showToast?.(`已绑定 Steam，已同步 ${count}/${ctx.achievements.items.length} 项成就${derivedSuffix}${suffix}`);
    } else if (res && !res.ok && res.error !== 'cancelled' && openFlag && activeTab === 'achievements') {
      if (res.error === 'profile_private') {
        const retryBtn = $('compendium-body')?.querySelector('[data-steam-retry]');
        if (retryBtn && !retryBtn.disabled) {
          retryBtn.focus({ preventScroll: true });
          return;
        }
      }
      const nextInput = $('cp-steam-input');
      if (nextInput && !nextInput.disabled) {
        nextInput.focus({ preventScroll: true });
      }
    }
  }

  async function handleSteamSync() {
    const steamApi = getSteamApi();
    if (!steamApi) return;
    const prevCount = steamApi.countUnlockedForItems(ctx.achievements.items);
    const res = await steamApi.syncNow();
    if (res && res.ok) {
      const nextCount = steamApi.countUnlockedForItems(ctx.achievements.items);
      const total = ctx.achievements.items.length;
      const diff = nextCount - prevCount;
      const suffix = steamSpoilerMaskSuffix(steamApi);
      const derived = formatDerivedSummary(steamApi);
      const derivedSuffix = diff > 0 && derived ? `，已更新地图推算（${derived}）` : '';
      const text = diff > 0
        ? `Steam 同步完成：新增 ${diff} 项（共 ${nextCount}/${total}）${derivedSuffix}${suffix}`
        : `Steam 成就已是最新（${nextCount}/${total}）${suffix}`;
      ctx.showToast?.(text);
    }
  }

  function init(options) {
    ctx = options;
    loadFontPref();

    collectGroupIds = new Map();
    for (const item of (ctx.collectibles || [])) {
      if (!collectGroupIds.has(item.group)) collectGroupIds.set(item.group, []);
      collectGroupIds.get(item.group).push(item.id);
    }
    achCatById = new Map((ctx.achievements?.categories || []).map(c => [c.id, c]));
    loreById = new Map((ctx.lore?.entries || []).map(e => [e.id, e]));
    loreNumberById = new Map((ctx.lore?.entries || []).map((e, i) => [e.id, String(i + 1)]));
    loreCatById = new Map((ctx.lore?.categories || []).map(c => [c.id, c]));
    cpById = new Map((ctx.checkpoints || []).map(cp => [cp.id, cp]));

    ensureLoreSelection();
    bindEvents();

    if (!visBound && typeof document !== 'undefined') {
      visBound = true;
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && openFlag && activeTab === 'achievements') {
          getSteamApi()?.maybeAutoSync?.();
        }
      });
    }

    syncTabBadges();
  }

  function refresh() {
    if (!ctx) return;
    if (!openFlag) {
      syncTabBadges();
      return;
    }
    const modal = $('compendium-modal');
    const activeEl = document.activeElement;
    const activeId = activeEl && modal?.contains(activeEl) ? activeEl.id || '' : '';
    const scopeChanged = isSpoilerFree() !== lastRenderedSpoilerFree || getActiveSlotId() !== lastRenderedSlotId;
    if (scopeChanged) {
      const selStart = activeEl && 'selectionStart' in activeEl ? activeEl.selectionStart : null;
      const selEnd = activeEl && 'selectionEnd' in activeEl ? activeEl.selectionEnd : null;
      renderBody();
      if (activeId) {
        const nextEl = $(activeId);
        if (nextEl && !nextEl.disabled) {
          nextEl.focus({ preventScroll: true });
          if (selStart != null && selEnd != null && typeof nextEl.setSelectionRange === 'function') {
            try { nextEl.setSelectionRange(selStart, selEnd); } catch {}
          }
        } else {
          $('compendium-close')?.focus({ preventScroll: true });
        }
      }
      return;
    }
    if (activeTab === 'achievements') {
      refreshSteamInPlace();
      return;
    }
    if (activeTab === 'builds' && (activeId === 'cp-bd-search' || activeId === 'cp-ar-search')) {
      syncTabBadges();
      return;
    }
    if (activeTab === 'lore' && activeId === 'cp-wiki-search') {
      const nextLoreSig = buildLoreStatusSig();
      if (nextLoreSig !== lastRenderedLoreSig) {
        lastRenderedLoreSig = nextLoreSig;
        const tree = $('cp-wiki-tree');
        if (tree) tree.innerHTML = renderWikiTree();
        const reader = $('cp-wiki-reader');
        if (reader) reader.innerHTML = renderWikiReader();
      }
      syncTabBadges();
      return;
    }
    renderBody();
  }

  window.PBZCompendium = {
    init,
    open,
    close,
    isOpen: () => openFlag,
    refresh,
    resetSpoilerReveals,
    stats: computeStats,
  };
})();
