/* Steam 成就只读同步模块：无登录账号标识本地绑定、定时静默刷新与跨标签同步 */
(function () {
  'use strict';

  const STORAGE_KEY = 'pbz_steam_link_v1';
  const DEFAULT_SLOT_ID = 'slot-1';
  const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;
  const AUTO_RETRY_BACKOFF_MS = 2 * 60 * 1000;
  const MANUAL_COOLDOWN_MS = 15 * 1000;
  const API_PATH = './api/steam/achievements';
  const STEAM_ID_RE = /^\d{17}$/;
  const APINAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;

  const listeners = new Set();

  let state = emptyState();
  let syncing = false;
  let errorMsg = '';
  let errorCode = '';
  let noticeMsg = '';
  let lastManualAt = 0;
  let lastAutoAttemptAt = 0;
  let syncSeq = 0;

  function emptyState() {
    return {
      version: 1,
      steamId: '',
      personaName: '',
      lastSyncedAt: 0,
      unlocked: Object.create(null),
      ignoredSlots: [],
    };
  }

  function sanitizeUnlocked(raw) {
    const out = Object.create(null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [key, val] of Object.entries(raw)) {
      if (!APINAME_RE.test(key)) continue;
      const ts = Number(val);
      out[key] = Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : 0;
    }
    return out;
  }

  function sanitizeIgnoredSlots(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const id = item.trim();
      if (!id || id.length > 64 || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= 20) break;
    }
    return out;
  }

  function parseStored(raw) {
    if (!raw || typeof raw !== 'string') return emptyState();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return emptyState();
      const steamId = typeof parsed.steamId === 'string' && STEAM_ID_RE.test(parsed.steamId.trim())
        ? parsed.steamId.trim()
        : '';
      if (!steamId) return emptyState();
      const personaName = typeof parsed.personaName === 'string'
        ? parsed.personaName.trim().slice(0, 128)
        : '';
      const lastSyncedAt = Number.isFinite(Number(parsed.lastSyncedAt)) && Number(parsed.lastSyncedAt) > 0
        ? Math.floor(Number(parsed.lastSyncedAt))
        : 0;
      return {
        version: 1,
        steamId,
        personaName,
        lastSyncedAt,
        unlocked: sanitizeUnlocked(parsed.unlocked),
        ignoredSlots: sanitizeIgnoredSlots(parsed.ignoredSlots),
      };
    } catch {
      return emptyState();
    }
  }

  function loadFromStorage() {
    try {
      return parseStored(localStorage.getItem(STORAGE_KEY));
    } catch {
      return emptyState();
    }
  }

  function saveToStorage(next) {
    try {
      if (!next.steamId) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          version: 1,
          steamId: next.steamId,
          personaName: next.personaName,
          lastSyncedAt: next.lastSyncedAt,
          unlocked: { ...next.unlocked },
          ignoredSlots: next.ignoredSlots.slice(),
        }));
      }
    } catch {
      // 隐私模式或存储配额满时保留内存态，不阻断页面使用
    }
  }

  function isRemoteAvailable() {
    try {
      return location.protocol === 'http:' || location.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function isOnline() {
    try {
      return navigator.onLine !== false;
    } catch {
      return true;
    }
  }

  function notify() {
    const snap = getState();
    for (const fn of listeners) {
      try { fn(snap); } catch {}
    }
  }

  function getState() {
    return {
      bound: Boolean(state.steamId),
      steamId: state.steamId,
      personaName: state.personaName,
      lastSyncedAt: state.lastSyncedAt,
      unlockedCount: Object.keys(state.unlocked).length,
      ignoredSlots: state.ignoredSlots.slice(),
      syncing,
      error: errorMsg,
      errorCode,
      notice: noticeMsg,
      remoteAvailable: isRemoteAvailable(),
      online: isOnline(),
    };
  }

  function getUnlockTime(apiName) {
    if (!state.steamId || typeof apiName !== 'string') return null;
    if (!Object.prototype.hasOwnProperty.call(state.unlocked, apiName)) return null;
    return state.unlocked[apiName];
  }

  function normalizeSlotId(slotId) {
    return typeof slotId === 'string' && slotId.trim() ? slotId.trim() : DEFAULT_SLOT_ID;
  }

  function isAppliedToSlot(slotId) {
    if (!state.steamId) return false;
    const sid = normalizeSlotId(slotId);
    return !state.ignoredSlots.includes(sid);
  }

  function setAppliedToSlot(slotId, applied, opts) {
    if (!state.steamId) return;
    const sid = normalizeSlotId(slotId);
    const nextIgnored = applied
      ? state.ignoredSlots.filter(id => id !== sid)
      : state.ignoredSlots.includes(sid)
        ? state.ignoredSlots.slice()
        : [...state.ignoredSlots, sid].slice(-20);
    state = { ...state, ignoredSlots: nextIgnored };
    saveToStorage(state);
    if (!opts?.silent) notify();
  }

  function clearSlot(slotId, opts) {
    if (!state.steamId || typeof slotId !== 'string' || !slotId.trim()) return;
    const sid = slotId.trim();
    if (!state.ignoredSlots.includes(sid)) return;
    state = { ...state, ignoredSlots: state.ignoredSlots.filter(id => id !== sid) };
    saveToStorage(state);
    if (!opts?.silent) notify();
  }

  function copySlot(fromId, toId, opts) {
    if (!state.steamId || typeof toId !== 'string' || !toId.trim()) return;
    const src = typeof fromId === 'string' ? fromId.trim() : '';
    const dst = toId.trim();
    const shouldIgnore = Boolean(src && state.ignoredSlots.includes(src));
    const hasDst = state.ignoredSlots.includes(dst);
    if (shouldIgnore === hasDst) return;
    const nextIgnored = shouldIgnore
      ? [...state.ignoredSlots, dst].slice(-20)
      : state.ignoredSlots.filter(id => id !== dst);
    state = { ...state, ignoredSlots: nextIgnored };
    saveToStorage(state);
    if (!opts?.silent) notify();
  }

  function countUnlockedForItems(items) {
    if (!state.steamId || !Array.isArray(items)) return 0;
    let count = 0;
    for (const item of items) {
      if (item && item.apiName && Object.prototype.hasOwnProperty.call(state.unlocked, item.apiName)) {
        count++;
      }
    }
    return count;
  }

  const EMPTY_DERIVED = {
    quest: new Set(),
    qstep: new Set(),
    collect: new Set(),
    speedrun: new Set(),
  };

  let derivationDataset = null;
  let cachedDerivedUnlocked = null;
  let cachedDerivedDataset = null;
  let cachedDerivedResult = null;

  function deriveProgressFromAchievements(unlocked, dataset) {
    const quest = new Set();
    const qstep = new Set();
    const collect = new Set();
    const speedrun = new Set();
    if (!unlocked || !dataset) return { quest, qstep, collect, speedrun };

    const items = Array.isArray(dataset.achievements)
      ? dataset.achievements
      : (dataset.achievements && Array.isArray(dataset.achievements.items) ? dataset.achievements.items : []);
    if (!items.length) return { quest, qstep, collect, speedrun };

    const unlockedSet = unlocked instanceof Set
      ? unlocked
      : Array.isArray(unlocked)
        ? new Set(unlocked)
        : null;
    const isUnlocked = apiName => {
      if (!apiName || typeof apiName !== 'string') return false;
      if (unlockedSet) return unlockedSet.has(apiName);
      return Object.prototype.hasOwnProperty.call(unlocked, apiName);
    };

    const prereqs = dataset.prereqs && typeof dataset.prereqs === 'object' ? dataset.prereqs : null;
    let hasQuest, getStepCount, getSpeedrunStepsForQuest, hasSpeedrunStep;
    if (
      prereqs &&
      typeof prereqs.hasQuest === 'function' &&
      typeof prereqs.getStepCount === 'function' &&
      typeof prereqs.getSpeedrunStepsForQuest === 'function' &&
      typeof prereqs.hasSpeedrunStep === 'function'
    ) {
      hasQuest = prereqs.hasQuest;
      getStepCount = prereqs.getStepCount;
      getSpeedrunStepsForQuest = prereqs.getSpeedrunStepsForQuest;
      hasSpeedrunStep = prereqs.hasSpeedrunStep;
    } else {
      const stepCountByQuest = new Map();
      for (const row of (dataset.quests || [])) {
        const qid = Array.isArray(row) ? row[0] : row && row.id;
        const tasksRaw = Array.isArray(row) ? row[4] : row && row.tasks;
        if (!qid || typeof qid !== 'string') continue;
        const count = typeof tasksRaw === 'string'
          ? tasksRaw.split('|').map(s => s.trim()).filter(Boolean).length
          : Array.isArray(tasksRaw) ? tasksRaw.length : 0;
        stepCountByQuest.set(qid, count);
      }
      const speedrunByQuest = new Map();
      const validSpeedrun = new Set();
      for (const route of (dataset.routes || [])) {
        for (const step of (route && route.steps ? route.steps : [])) {
          if (!step || !step.id) continue;
          validSpeedrun.add(step.id);
          if (step.questId) {
            if (!speedrunByQuest.has(step.questId)) speedrunByQuest.set(step.questId, []);
            speedrunByQuest.get(step.questId).push(step.id);
          }
        }
      }
      hasQuest = qid => stepCountByQuest.has(qid);
      getStepCount = qid => stepCountByQuest.get(qid) || 0;
      getSpeedrunStepsForQuest = qid => speedrunByQuest.get(qid) || [];
      hasSpeedrunStep = sid => validSpeedrun.has(sid);
    }

    const collectByGroup = new Map();
    for (const c of (dataset.collectibles || [])) {
      if (!c || !c.id || !c.group) continue;
      if (!collectByGroup.has(c.group)) collectByGroup.set(c.group, []);
      collectByGroup.get(c.group).push(c.id);
    }

    const mainChapters = Array.isArray(dataset.mainChapters) ? dataset.mainChapters : [];
    const mainIndex = new Map(mainChapters.map((qid, idx) => [qid, idx]));

    for (const item of items) {
      if (!item || !item.apiName || !item.implies || !isUnlocked(item.apiName)) continue;
      const imp = item.implies;
      if (Array.isArray(imp.questIds)) {
        for (const qid of imp.questIds) {
          if (hasQuest(qid)) quest.add(qid);
        }
      }
      if (Array.isArray(imp.questSteps)) {
        for (const entry of imp.questSteps) {
          if (typeof entry !== 'string') continue;
          const sep = entry.indexOf(':');
          if (sep <= 0) continue;
          const qid = entry.slice(0, sep);
          const idx = Number(entry.slice(sep + 1));
          const maxSteps = getStepCount(qid);
          if (Number.isInteger(idx) && idx >= 0 && idx < maxSteps) {
            qstep.add(`${qid}:${idx}`);
          }
        }
      }
      if (Array.isArray(imp.collectGroups)) {
        for (const group of imp.collectGroups) {
          for (const cid of (collectByGroup.get(group) || [])) collect.add(cid);
        }
      }
      if (Array.isArray(imp.speedrunIds)) {
        for (const sid of imp.speedrunIds) {
          if (hasSpeedrunStep(sid)) speedrun.add(sid);
        }
      }
    }

    // 主线线性闭包：推导出较晚主线章节时，前置必经主线章节自动补齐；到 m7 及以后自动补齐渡船。
    let maxMainIdx = -1;
    for (const qid of quest) {
      if (mainIndex.has(qid)) {
        const idx = mainIndex.get(qid);
        if (idx > maxMainIdx) maxMainIdx = idx;
      }
    }
    if (maxMainIdx > 0) {
      for (let i = 0; i < maxMainIdx; i++) {
        const prevId = mainChapters[i];
        if (hasQuest(prevId)) quest.add(prevId);
      }
    }
    const m7Idx = mainIndex.has('m7') ? mainIndex.get('m7') : -1;
    if (m7Idx >= 0 && maxMainIdx >= m7Idx && hasQuest('boat')) {
      quest.add('boat');
    }

    // 任务完成闭包：已推导完成的任务同步补齐其全部流程步骤与对应速通节点。
    for (const qid of quest) {
      const count = getStepCount(qid);
      for (let i = 0; i < count; i++) qstep.add(`${qid}:${i}`);
      for (const sid of getSpeedrunStepsForQuest(qid)) speedrun.add(sid);
    }

    return { quest, qstep, collect, speedrun };
  }

  function configureDerivation(dataset) {
    derivationDataset = dataset && typeof dataset === 'object' ? dataset : null;
    cachedDerivedUnlocked = null;
    cachedDerivedDataset = null;
    cachedDerivedResult = null;
  }

  function getDerivedSets() {
    if (!state.steamId || !derivationDataset) return EMPTY_DERIVED;
    if (cachedDerivedUnlocked === state.unlocked && cachedDerivedDataset === derivationDataset && cachedDerivedResult) {
      return cachedDerivedResult;
    }
    cachedDerivedResult = deriveProgressFromAchievements(state.unlocked, derivationDataset);
    cachedDerivedUnlocked = state.unlocked;
    cachedDerivedDataset = derivationDataset;
    return cachedDerivedResult;
  }

  function getDerivedForSlot(slotId) {
    if (!isAppliedToSlot(slotId)) return EMPTY_DERIVED;
    return getDerivedSets();
  }

  function getDerivedSummary(slotId) {
    const derived = getDerivedForSlot(slotId);
    return {
      quest: derived.quest.size,
      qstep: derived.qstep.size,
      collect: derived.collect.size,
      speedrun: derived.speedrun.size,
      total: derived.quest.size + derived.collect.size + derived.speedrun.size,
    };
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatUnlockDate(unixSec) {
    if (!Number.isFinite(unixSec) || unixSec <= 0) return '';
    const d = new Date(unixSec * 1000);
    if (Number.isNaN(d.getTime())) return '';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function formatUnlockTitle(unixSec) {
    if (!Number.isFinite(unixSec) || unixSec <= 0) return '已通过 Steam 同步解锁';
    const d = new Date(unixSec * 1000);
    if (Number.isNaN(d.getTime())) return '已通过 Steam 同步解锁';
    return `Steam 解锁时间：${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatRelativeSync(tsMs) {
    if (!Number.isFinite(tsMs) || tsMs <= 0) return '尚未同步';
    const diff = Date.now() - tsMs;
    if (diff < 60 * 1000) return '刚刚同步';
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前同步`;
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前同步`;
    const d = new Date(tsMs);
    if (Number.isNaN(d.getTime())) return '已同步';
    return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())} 同步`;
  }

  async function requestSync({ query, force, silent, isBind }) {
    if (!isRemoteAvailable()) {
      const msg = '当前为本地文件打开，无法连接在线同步服务；在线访问时可自动同步 Steam 成就。';
      if (!silent) { errorMsg = msg; errorCode = 'unavailable'; noticeMsg = ''; notify(); }
      return { ok: false, error: 'unavailable', message: msg };
    }
    if (!isOnline()) {
      const msg = '当前处于离线状态，已保留本地进度与上次同步的 Steam 成就缓存。';
      if (!silent) { errorMsg = ''; errorCode = ''; noticeMsg = msg; notify(); }
      return { ok: false, error: 'offline', message: msg };
    }
    if (syncing) {
      return { ok: false, error: 'busy', message: '正在同步中，请稍候。' };
    }

    const seq = ++syncSeq;
    syncing = true;
    if (!silent) {
      errorMsg = '';
      errorCode = '';
      noticeMsg = '';
    }
    notify();

    try {
      const params = new URLSearchParams({ id: query, _t: String(Date.now()) });
      if (force) params.set('force', '1');
      const res = await fetch(`${API_PATH}?${params.toString()}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });

      if (seq !== syncSeq) {
        return { ok: false, error: 'cancelled', message: '' };
      }

      const ct = (res.headers && res.headers.get('content-type')) || '';
      const isJson = ct.toLowerCase().includes('application/json');
      let data = null;
      if (isJson) {
        try { data = await res.json(); } catch { data = null; }
      }

      if (seq !== syncSeq) {
        return { ok: false, error: 'cancelled', message: '' };
      }

      if (!res.ok) {
        const errCode = (data && typeof data.error === 'string' && data.error) || `http_${res.status}`;
        let msg = data && typeof data.message === 'string' && data.message.trim()
          ? data.message.trim()
          : '';
        if (!msg) {
          if (!isJson && (res.status === 404 || res.status === 405 || res.status === 501)) {
            msg = '当前环境未启用 Steam 同步代理（如本地纯静态预览），本地进度与缓存不受影响。';
          } else {
            msg = `Steam 同步失败（HTTP ${res.status}），请稍后再试。`;
          }
        }
        syncing = false;
        if (silent) {
          if (errCode === 'profile_private') {
            noticeMsg = 'Steam 资料当前为非公开，已保留上次同步缓存；需要更新时可临时公开后点击「立即同步」。';
          } else if (errCode === 'upstream_timeout' || errCode === 'upstream_error' || res.status >= 500) {
            noticeMsg = '后台刷新暂未连通 Steam 接口，已保留上次同步缓存；稍后可点击「立即同步」重试。';
          } else {
            noticeMsg = `自动刷新未完成：${msg}`;
          }
        } else {
          errorMsg = msg;
          errorCode = errCode;
          noticeMsg = '';
        }
        notify();
        return { ok: false, error: errCode, message: msg };
      }

      if (!data || typeof data.steamId !== 'string' || !STEAM_ID_RE.test(data.steamId)) {
        const msg = 'Steam 同步接口返回格式异常，请稍后再试。';
        syncing = false;
        if (silent) {
          noticeMsg = '后台刷新返回异常，已保留上次同步缓存。';
        } else {
          errorMsg = msg;
          errorCode = 'invalid_response';
        }
        notify();
        return { ok: false, error: 'invalid_response', message: msg };
      }

      const sameAccount = state.steamId === data.steamId;
      const incomingName = typeof data.personaName === 'string' ? data.personaName.trim().slice(0, 128) : '';
      const syncedNow = Date.now();
      const next = {
        version: 1,
        steamId: data.steamId,
        personaName: incomingName || (sameAccount ? state.personaName : ''),
        lastSyncedAt: syncedNow,
        unlocked: sanitizeUnlocked(data.unlocked),
        ignoredSlots: sameAccount ? state.ignoredSlots.slice() : [],
      };
      state = next;
      saveToStorage(state);
      if (!sameAccount && typeof window !== 'undefined') {
        window.PBZProgress?.clearAllSuppressed?.();
      }
      syncing = false;
      errorMsg = '';
      errorCode = '';
      noticeMsg = '';
      lastAutoAttemptAt = 0;
      if (!silent && !isBind) lastManualAt = syncedNow;
      notify();
      return { ok: true, state: getState() };
    } catch {
      if (seq !== syncSeq) {
        return { ok: false, error: 'cancelled', message: '' };
      }
      const msg = isOnline()
        ? '无法连接 Steam 同步服务，请检查网络后重试；上次同步缓存已保留。'
        : '当前处于离线状态，已保留本地进度与上次同步缓存。';
      syncing = false;
      if (silent) {
        noticeMsg = isOnline()
          ? '后台刷新暂未连通同步服务，已保留上次同步缓存。'
          : '当前处于离线状态，已保留本地进度与上次同步缓存。';
      } else {
        errorMsg = msg;
        errorCode = 'network_error';
      }
      notify();
      return { ok: false, error: 'network_error', message: msg };
    }
  }

  function bind(rawInput, opts) {
    const cleaned = typeof rawInput === 'string' ? rawInput.trim() : '';
    if (!cleaned) {
      errorMsg = '请输入 17 位 SteamID64、好友代码、主页链接或自定义主页名。';
      errorCode = 'empty_input';
      noticeMsg = '';
      notify();
      return Promise.resolve({ ok: false, error: 'empty_input', message: errorMsg });
    }
    if (cleaned.length > 200) {
      errorMsg = '输入内容过长，请粘贴 Steam 主页链接或 17 位 SteamID64。';
      errorCode = 'invalid_input';
      noticeMsg = '';
      notify();
      return Promise.resolve({ ok: false, error: 'invalid_input', message: errorMsg });
    }
    lastAutoAttemptAt = 0;
    const force = Boolean(opts && opts.force);
    return requestSync({ query: cleaned, force, silent: false, isBind: true });
  }

  function syncNow() {
    if (!state.steamId) {
      return Promise.resolve({ ok: false, error: 'not_bound', message: '尚未绑定 Steam 账号。' });
    }
    const elapsed = Date.now() - lastManualAt;
    if (lastManualAt > 0 && elapsed < MANUAL_COOLDOWN_MS) {
      const remain = Math.ceil((MANUAL_COOLDOWN_MS - elapsed) / 1000);
      noticeMsg = `操作过于频繁，请在 ${remain} 秒后重试手动同步。`;
      errorMsg = '';
      errorCode = '';
      notify();
      return Promise.resolve({ ok: false, error: 'cooldown', message: noticeMsg });
    }
    lastAutoAttemptAt = 0;
    return requestSync({ query: state.steamId, force: true, silent: false, isBind: false });
  }

  function maybeAutoSync() {
    if (!state.steamId || syncing || !isRemoteAvailable() || !isOnline()) {
      return Promise.resolve(null);
    }
    const nowMs = Date.now();
    if (state.lastSyncedAt > 0 && nowMs - state.lastSyncedAt < AUTO_SYNC_INTERVAL_MS) {
      return Promise.resolve(null);
    }
    if (lastAutoAttemptAt > 0 && nowMs - lastAutoAttemptAt < AUTO_RETRY_BACKOFF_MS) {
      return Promise.resolve(null);
    }
    lastAutoAttemptAt = nowMs;
    return requestSync({ query: state.steamId, force: false, silent: true, isBind: false });
  }

  function unlink() {
    syncSeq++;
    syncing = false;
    errorMsg = '';
    errorCode = '';
    noticeMsg = '';
    lastManualAt = 0;
    lastAutoAttemptAt = 0;
    state = emptyState();
    saveToStorage(state);
    if (typeof window !== 'undefined') {
      window.PBZProgress?.clearAllSuppressed?.();
    }
    notify();
  }

  function reloadFromStorage() {
    const next = loadFromStorage();
    const changed = JSON.stringify(next) !== JSON.stringify(state);
    if (changed) {
      const accountOrSyncChanged = next.steamId !== state.steamId || next.lastSyncedAt !== state.lastSyncedAt;
      if (accountOrSyncChanged) {
        syncSeq++;
        syncing = false;
        if (next.steamId !== state.steamId) {
          lastManualAt = 0;
          lastAutoAttemptAt = 0;
        }
      }
      state = next;
      errorMsg = '';
      errorCode = '';
      noticeMsg = '';
      notify();
    }
    return changed;
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // 初始化状态并监听跨标签/网络状态变化
  state = loadFromStorage();

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', e => {
      if (e.storageArea !== localStorage) return;
      if (e.key === STORAGE_KEY || e.key === null) reloadFromStorage();
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted) reloadFromStorage();
    });
    window.addEventListener('online', () => {
      if (noticeMsg && noticeMsg.includes('离线')) noticeMsg = '';
      notify();
    });
    window.addEventListener('offline', () => {
      notify();
    });
  }

  window.PBZSteam = {
    STORAGE_KEY,
    AUTO_SYNC_INTERVAL_MS,
    AUTO_RETRY_BACKOFF_MS,
    MANUAL_COOLDOWN_MS,
    getState,
    getUnlockTime,
    isAppliedToSlot,
    setAppliedToSlot,
    clearSlot,
    copySlot,
    countUnlockedForItems,
    deriveProgressFromAchievements,
    configureDerivation,
    getDerivedForSlot,
    getDerivedSummary,
    isRemoteAvailable,
    bind,
    syncNow,
    maybeAutoSync,
    unlink,
    reloadFromStorage,
    subscribe,
    formatUnlockDate,
    formatUnlockTitle,
    formatRelativeSync,
  };
})();
