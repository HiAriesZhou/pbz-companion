/* 逐项保存进度与多周目存档槽位；slot-1 兼容旧版键名，其余槽位按槽位隔离存储。 */
'use strict';
window.PBZProgress = (() => {
  const SLOTS_KEY = 'pbz_slots_v1';
  const MAX_SLOTS = 5;
  const SLOT_TAGS = ['标准周目', '六十六天', '真结局', '全收集', '速通'];
  const DEFAULT_SLOT_ID = 'slot-1';
  const stores = new Map();
  let storage;
  let warned = false;
  function warnUnavailable(error) {
    if (warned) return;
    warned = true;
    console.warn('无法访问本地进度，部分改动可能在刷新后丢失。', error.name);
  }
  try { storage = window.localStorage; } catch (error) { warnUnavailable(error); }

  const makeDefaultSlot = () => {
    const now = Date.now();
    return { id: DEFAULT_SLOT_ID, name: '一周目', tag: '标准周目', createdAt: now, updatedAt: now };
  };

  function sanitizeSlot(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const id = typeof raw.id === 'string' && /^[a-z0-9-]+$/.test(raw.id) ? raw.id : null;
    if (!id) return null;
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 20) : '';
    if (!name) return null;
    const tag = typeof raw.tag === 'string' && SLOT_TAGS.includes(raw.tag) ? raw.tag : '';
    const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
    const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
    return { id, name, tag, createdAt, updatedAt };
  }

  function loadSlotState() {
    const fallback = () => {
      const def = makeDefaultSlot();
      return { version: 1, active: def.id, slots: [def] };
    };
    if (!storage) return fallback();
    let raw = null;
    try { raw = storage.getItem(SLOTS_KEY); } catch (error) { warnUnavailable(error); return fallback(); }
    if (!raw) return fallback();
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.slots)) return fallback();
      const seen = new Set();
      const slots = [];
      for (const item of parsed.slots) {
        const clean = sanitizeSlot(item);
        if (!clean || seen.has(clean.id)) continue;
        seen.add(clean.id);
        slots.push(clean);
        if (slots.length >= MAX_SLOTS) break;
      }
      if (!slots.length) return fallback();
      const active = seen.has(parsed.active) ? parsed.active : slots[0].id;
      return { version: 1, active, slots };
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      console.warn('已忽略格式无效的存档槽位记录。');
      return fallback();
    }
  }

  let slotState = loadSlotState();

  function saveSlotState() {
    try { storage?.setItem(SLOTS_KEY, JSON.stringify(slotState)); }
    catch (error) { warnUnavailable(error); }
  }

  function slotPrefix(slotId, mode) {
    return slotId === DEFAULT_SLOT_ID
      ? `pbz_progress_v2:${mode}:`
      : `pbz_progress_v2:s:${slotId}:${mode}:`;
  }

  function suppressedPrefix(slotId, mode) {
    return slotId === DEFAULT_SLOT_ID
      ? `pbz_progress_v2:sup:${mode}:`
      : `pbz_progress_v2:s:${slotId}:sup:${mode}:`;
  }

  let externalOverlayProvider = null;
  let mutationGen = 0;

  function bumpGeneration() {
    mutationGen += 1;
    return mutationGen;
  }

  function getGeneration() {
    return mutationGen;
  }

  function getOverlayFor(slotId, mode) {
    if (typeof externalOverlayProvider !== 'function') return null;
    try {
      const result = externalOverlayProvider(slotId, mode);
      if (!result) return null;
      if (result instanceof Set) return result;
      if (Array.isArray(result)) return new Set(result);
    } catch {}
    return null;
  }

  function loadLegacy(key, ids) {
    if (!key || !storage) return new Set();
    const raw = storage.getItem(key);
    if (raw === null) return new Set();
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) return new Set(list.filter(id => ids.has(id)));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    console.warn('已忽略格式无效的旧版进度。');
    return new Set();
  }

  function createStore(mode, legacyKey, ids) {
    const knownIds = new Set(ids);
    const done = new Set();
    const manualDone = new Set();
    const suppressed = new Set();
    const derivedDone = new Set();
    let legacyDone = new Set();

    const activePrefix = () => slotPrefix(slotState.active, mode);
    const activeSupPrefix = () => suppressedPrefix(slotState.active, mode);
    const usesLegacy = () => slotState.active === DEFAULT_SLOT_ID && Boolean(legacyKey);

    function apply(id, checked) {
      if (done.has(id) === checked) return false;
      if (checked) done.add(id); else done.delete(id);
      return true;
    }

    function computeEffective(id, rawOverlay) {
      const isMan = manualDone.has(id);
      const prevDer = derivedDone.has(id);
      const isDer = Boolean(rawOverlay && rawOverlay.has(id)) && !suppressed.has(id);
      if (isDer) derivedDone.add(id); else derivedDone.delete(id);
      const effChanged = apply(id, isMan || isDer);
      return effChanged || prevDer !== isDer;
    }

    function readItem(id, rawOverlay) {
      const prefix = activePrefix();
      const supPrefix = activeSupPrefix();
      const prevMan = manualDone.has(id);
      const prevSup = suppressed.has(id);
      const value = storage.getItem(prefix + id);
      const isMan = usesLegacy()
        // 取消也需要记录，否则刷新时会恢复旧版的已完成状态。
        ? (value === '1' || (value !== '0' && legacyDone.has(id)))
        : value === '1';
      if (isMan) manualDone.add(id); else manualDone.delete(id);
      const supVal = storage.getItem(supPrefix + id);
      if (supVal === '1') suppressed.add(id); else suppressed.delete(id);
      const effOrDerChanged = computeEffective(id, rawOverlay);
      return effOrDerChanged || prevMan !== isMan || prevSup !== (supVal === '1');
    }

    function refreshExternal() {
      const rawOverlay = getOverlayFor(slotState.active, mode);
      let changed = false;
      for (const id of knownIds) {
        if (computeEffective(id, rawOverlay)) changed = true;
      }
      return changed;
    }

    function sync(key) {
      if (!storage) return key === null ? refreshExternal() : false;
      try {
        const prefix = activePrefix();
        const supPrefix = activeSupPrefix();
        const rawOverlay = getOverlayFor(slotState.active, mode);
        if (key === null || (usesLegacy() && key === legacyKey)) {
          legacyDone = usesLegacy() ? loadLegacy(legacyKey, knownIds) : new Set();
          let changed = false;
          for (const id of knownIds) if (readItem(id, rawOverlay)) changed = true;
          return changed;
        }
        let id = null;
        if (key.startsWith(prefix)) id = key.slice(prefix.length);
        else if (key.startsWith(supPrefix)) id = key.slice(supPrefix.length);
        // 读取当前值，避免较早排队的事件覆盖更新的勾选。
        return Boolean(id && knownIds.has(id) && readItem(id, rawOverlay));
      } catch (error) {
        warnUnavailable(error);
        return false;
      }
    }

    function set(id, checked) {
      if (!knownIds.has(id)) return false;
      const next = Boolean(checked);
      const prefix = activePrefix();
      const supPrefix = activeSupPrefix();
      const rawOverlay = getOverlayFor(slotState.active, mode);
      const inOverlay = Boolean(rawOverlay && rawOverlay.has(id));
      const prevMan = manualDone.has(id);
      const prevSup = suppressed.has(id);
      try {
        if (next) {
          storage?.setItem(prefix + id, '1');
          storage?.removeItem(supPrefix + id);
        } else {
          if (usesLegacy()) storage?.setItem(prefix + id, '0');
          else storage?.removeItem(prefix + id);
          if (inOverlay) storage?.setItem(supPrefix + id, '1');
          else storage?.removeItem(supPrefix + id);
        }
      } catch (error) { warnUnavailable(error); }
      if (next) {
        manualDone.add(id);
        suppressed.delete(id);
      } else {
        manualDone.delete(id);
        if (inOverlay) suppressed.add(id);
        else suppressed.delete(id);
      }
      const changed = computeEffective(id, rawOverlay);
      if (changed || prevMan !== manualDone.has(id) || prevSup !== suppressed.has(id)) {
        bumpGeneration();
      }
      return changed;
    }

    function clearManual(id) {
      if (!knownIds.has(id) || !manualDone.has(id)) return false;
      const prefix = activePrefix();
      const rawOverlay = getOverlayFor(slotState.active, mode);
      try {
        if (usesLegacy()) storage?.setItem(prefix + id, '0');
        else storage?.removeItem(prefix + id);
      } catch (error) { warnUnavailable(error); }
      manualDone.delete(id);
      const changed = computeEffective(id, rawOverlay);
      bumpGeneration();
      return changed;
    }

    function toggle(id) {
      if (!knownIds.has(id)) return false;
      return set(id, !done.has(id));
    }

    function isDerived(id) {
      return !manualDone.has(id) && derivedDone.has(id);
    }

    function isManual(id) {
      return manualDone.has(id);
    }

    function exportList() {
      const list = [];
      for (const id of knownIds) if (done.has(id)) list.push(id);
      return list;
    }

    function exportManualList() {
      const list = [];
      for (const id of knownIds) if (manualDone.has(id)) list.push(id);
      return list;
    }

    function clearSuppressedInSlot(slotId) {
      const supPrefix = suppressedPrefix(slotId, mode);
      if (storage) {
        try {
          for (const id of knownIds) storage.removeItem(supPrefix + id);
        } catch (error) { warnUnavailable(error); }
      }
      if (slotId === slotState.active) {
        suppressed.clear();
      }
    }

    function readSlotRaw(slotId) {
      if (slotId === slotState.active) {
        const manual = [];
        const sup = [];
        for (const id of knownIds) {
          if (manualDone.has(id)) manual.push(id);
          if (suppressed.has(id)) sup.push(id);
        }
        return { manual, suppressed: sup };
      }
      if (!storage) return { manual: [], suppressed: [] };
      const prefix = slotPrefix(slotId, mode);
      const supPrefix = suppressedPrefix(slotId, mode);
      const useLeg = slotId === DEFAULT_SLOT_ID && Boolean(legacyKey);
      let leg = null;
      try {
        if (useLeg) leg = loadLegacy(legacyKey, knownIds);
        const manual = [];
        const sup = [];
        for (const id of knownIds) {
          const v = storage.getItem(prefix + id);
          if (useLeg ? (v === '1' || (v !== '0' && leg.has(id))) : v === '1') manual.push(id);
          if (storage.getItem(supPrefix + id) === '1') sup.push(id);
        }
        return { manual, suppressed: sup };
      } catch (error) {
        warnUnavailable(error);
        return { manual: [], suppressed: [] };
      }
    }

    function readSlotList(slotId) {
      if (slotId === slotState.active) return exportList();
      const raw = readSlotRaw(slotId);
      const manSet = new Set(raw.manual);
      const supSet = new Set(raw.suppressed);
      const rawOverlay = getOverlayFor(slotId, mode);
      const list = [];
      for (const id of knownIds) {
        if (manSet.has(id) || (rawOverlay && rawOverlay.has(id) && !supSet.has(id))) {
          list.push(id);
        }
      }
      return list;
    }

    function writeSlotRaw(slotId, rawState) {
      if (!storage || !rawState) return;
      const prefix = slotPrefix(slotId, mode);
      const supPrefix = suppressedPrefix(slotId, mode);
      const validManual = new Set((rawState.manual || []).filter(id => knownIds.has(id)));
      const validSup = new Set((rawState.suppressed || []).filter(id => knownIds.has(id)));
      try {
        for (const id of validManual) storage.setItem(prefix + id, '1');
        for (const id of validSup) storage.setItem(supPrefix + id, '1');
      } catch (error) { warnUnavailable(error); }
    }

    function wipeSlot(slotId) {
      if (!storage) return;
      const prefix = slotPrefix(slotId, mode);
      const supPrefix = suppressedPrefix(slotId, mode);
      try {
        for (const id of knownIds) {
          storage.removeItem(prefix + id);
          storage.removeItem(supPrefix + id);
        }
      } catch (error) { warnUnavailable(error); }
    }

    function clear({ wipeSuppressed = false } = {}) {
      let removed = 0;
      const targets = new Set([...done, ...manualDone, ...(usesLegacy() ? legacyDone : [])]);
      for (const id of targets) {
        const had = done.has(id);
        set(id, false);
        if (had) removed++;
      }
      if (wipeSuppressed) {
        const supPrefix = activeSupPrefix();
        const supTargets = [...suppressed];
        for (const id of supTargets) {
          try { storage?.removeItem(supPrefix + id); } catch (error) { warnUnavailable(error); }
          suppressed.delete(id);
        }
        refreshExternal();
      }
      return removed;
    }

    function importList(list, { replace = false } = {}) {
      if (!Array.isArray(list)) return { added: 0, removed: 0, ignored: 0 };
      const valid = new Set();
      let ignored = 0;
      for (const item of list) {
        if (typeof item === 'string' && knownIds.has(item)) valid.add(item);
        else ignored++;
      }
      let added = 0, removed = 0;
      if (replace) {
        const targets = new Set([...done, ...manualDone, ...(usesLegacy() ? legacyDone : [])]);
        for (const id of targets) {
          if (!valid.has(id)) {
            const had = done.has(id);
            set(id, false);
            if (had) removed++;
          }
        }
      }
      for (const id of valid) {
        if (!done.has(id)) added++;
        set(id, true);
      }
      return { added, removed, ignored };
    }

    sync(null);
    const api = {
      mode,
      ids: knownIds,
      done,
      isDerived,
      isManual,
      toggle,
      set,
      clearManual,
      exportList,
      exportManualList,
      importList,
      clear,
      sync,
      refreshExternal,
      readSlotRaw,
      readSlotList,
      writeSlotRaw,
      wipeSlot,
      clearSuppressedInSlot
    };
    stores.set(mode, api);
    return {
      done,
      isDerived,
      isManual,
      toggle,
      set,
      clearManual,
      exportList,
      exportManualList,
      importList,
      clear,
      ids: knownIds
    };
  }

  function getStore(mode) {
    return stores.get(mode) || null;
  }

  function getActiveSlot() {
    const found = slotState.slots.find(s => s.id === slotState.active) || slotState.slots[0];
    return { ...found, active: true };
  }

  function listSlots() {
    const totals = {};
    for (const [mode, store] of stores) totals[mode] = store.ids.size;
    return {
      activeId: slotState.active,
      maxSlots: MAX_SLOTS,
      tags: [...SLOT_TAGS],
      totals,
      slots: slotState.slots.map(s => {
        const counts = {};
        for (const [mode, store] of stores) counts[mode] = store.readSlotList(s.id).length;
        return { ...s, active: s.id === slotState.active, counts };
      })
    };
  }

  function nextSlotId() {
    const used = new Set(slotState.slots.map(s => s.id));
    for (let n = 2; n <= 99; n++) {
      const candidate = `slot-${n}`;
      if (!used.has(candidate)) return candidate;
    }
    return `slot-${Date.now().toString(36)}`;
  }

  function resyncAllStores() {
    const changed = [];
    for (const [mode, store] of stores) {
      if (store.sync(null)) changed.push(mode);
    }
    return changed;
  }

  function refreshExternal() {
    const changed = [];
    for (const [mode, store] of stores) {
      if (store.refreshExternal()) changed.push(mode);
    }
    if (changed.length) bumpGeneration();
    return changed;
  }

  function clearAllSuppressed() {
    for (const slot of slotState.slots) {
      for (const store of stores.values()) store.clearSuppressedInSlot(slot.id);
    }
    bumpGeneration();
    return refreshExternal();
  }

  function setExternalOverlay(provider) {
    externalOverlayProvider = typeof provider === 'function' ? provider : null;
    return refreshExternal();
  }

  function createSlot({ name = '', tag = '标准周目', copyFrom = null, applySteam } = {}) {
    if (!storage) {
      return { ok: false, error: '当前浏览器禁用本地存储，无法保存多周目存档。' };
    }
    if (slotState.slots.length >= MAX_SLOTS) {
      return { ok: false, error: `最多保存 ${MAX_SLOTS} 个存档槽位，请先删除闲置存档。` };
    }
    const cleanName = String(name || '').trim().slice(0, 20) || `存档 ${slotState.slots.length + 1}`;
    const cleanTag = SLOT_TAGS.includes(tag) ? tag : '';
    const id = nextSlotId();
    const now = Date.now();
    const sourceData = {};
    const hasSource = Boolean(copyFrom && slotState.slots.some(s => s.id === copyFrom));
    if (hasSource) {
      for (const [mode, store] of stores) sourceData[mode] = store.readSlotRaw(copyFrom);
    }
    const entry = { id, name: cleanName, tag: cleanTag, createdAt: now, updatedAt: now };
    slotState.slots.push(entry);
    for (const store of stores.values()) store.wipeSlot(id);
    for (const [mode, rawState] of Object.entries(sourceData)) {
      stores.get(mode)?.writeSlotRaw(id, rawState);
    }
    const steamBound = Boolean(window.PBZSteam?.getState?.().bound);
    if (typeof applySteam === 'boolean') {
      if (steamBound) window.PBZSteam?.setAppliedToSlot?.(id, applySteam, { silent: true });
      else window.PBZSteam?.clearSlot?.(id, { silent: true });
    } else if (hasSource) {
      window.PBZSteam?.copySlot?.(copyFrom, id, { silent: true });
    } else if (steamBound) {
      // 绑定 Steam 后新建空白存档默认保持独立空白，不自动继承账号级永久成就。
      window.PBZSteam?.setAppliedToSlot?.(id, false, { silent: true });
    } else {
      window.PBZSteam?.clearSlot?.(id, { silent: true });
    }
    slotState.active = id;
    saveSlotState();
    const changed = resyncAllStores();
    bumpGeneration();
    return { ok: true, slot: { ...entry, active: true }, changed };
  }

  function switchSlot(slotId) {
    const target = slotState.slots.find(s => s.id === slotId);
    if (!target) return { ok: false, error: '目标存档槽位不存在。' };
    if (slotState.active === slotId) return { ok: true, slot: { ...target, active: true }, changed: [] };
    slotState.active = slotId;
    saveSlotState();
    const changed = resyncAllStores();
    bumpGeneration();
    return { ok: true, slot: { ...target, active: true }, changed };
  }

  function renameSlot(slotId, name, tag) {
    const target = slotState.slots.find(s => s.id === slotId);
    if (!target) return { ok: false, error: '目标存档槽位不存在。' };
    const cleanName = String(name || '').trim().slice(0, 20);
    if (!cleanName) return { ok: false, error: '存档名称不能为空。' };
    target.name = cleanName;
    if (tag !== undefined) target.tag = SLOT_TAGS.includes(tag) ? tag : '';
    target.updatedAt = Date.now();
    saveSlotState();
    return { ok: true, slot: { ...target, active: target.id === slotState.active } };
  }

  function deleteSlot(slotId) {
    if (slotState.slots.length <= 1) {
      return { ok: false, error: '至少保留 1 个存档槽位；如需清空请使用重置功能。' };
    }
    const idx = slotState.slots.findIndex(s => s.id === slotId);
    if (idx < 0) return { ok: false, error: '目标存档槽位不存在。' };
    const [removed] = slotState.slots.splice(idx, 1);
    for (const store of stores.values()) store.wipeSlot(slotId);
    let switchedTo = null;
    let changed = [];
    const wasActive = slotState.active === slotId;
    if (wasActive) {
      slotState.active = slotState.slots[0].id;
      switchedTo = { ...slotState.slots[0], active: true };
    }
    saveSlotState();
    window.PBZSteam?.clearSlot?.(slotId, { silent: true });
    if (wasActive) {
      changed = resyncAllStores();
      bumpGeneration();
    }
    return { ok: true, removed, switchedTo, changed };
  }

  function exportSnapshot() {
    const modes = {};
    // 仅导出玩家手动记录的进度，避免将 Steam 推导叠加态固化为手动勾选。
    for (const [mode, store] of stores) modes[mode] = store.exportManualList();
    const active = getActiveSlot();
    return {
      format: 'pbz_progress_backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      slot: { name: active.name, tag: active.tag },
      modes
    };
  }

  function importSnapshot(payload, { replace = false } = {}) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: '备份内容不是有效的 JSON 对象。' };
    }
    const source = payload.modes && typeof payload.modes === 'object' && !Array.isArray(payload.modes)
      ? payload.modes
      : null;
    if (!source) {
      return { ok: false, error: '备份缺少 modes 字段，请确认使用本手册导出的 JSON 备份。' };
    }
    const recognizedModes = [...stores.keys()].filter(m => Array.isArray(source[m]));
    if (!recognizedModes.length) {
      return { ok: false, error: '备份中未包含可识别的进度数据。' };
    }
    let added = 0, removed = 0, ignored = 0;
    for (const [mode, store] of stores) {
      if (Array.isArray(source[mode])) {
        const res = store.importList(source[mode], { replace });
        added += res.added;
        removed += res.removed;
        ignored += res.ignored;
      } else if (replace && !payload.token) {
        removed += store.clear();
      }
    }
    return { ok: true, added, removed, ignored, modes: recognizedModes };
  }

  function resetAll() {
    let beforeTotal = 0;
    for (const store of stores.values()) beforeTotal += store.done.size;
    if (window.PBZSteam?.getState?.().bound) {
      window.PBZSteam.setAppliedToSlot?.(slotState.active, false, { silent: true });
    }
    for (const store of stores.values()) store.clear({ wipeSuppressed: true });
    refreshExternal();
    bumpGeneration();
    return beforeTotal;
  }

  const SHARE_MODES = ['quest', 'qstep', 'collect', 'speedrun'];
  const SHARE_COMPENDIUM_MODES = ['achieve', 'lore'];
  const SHARE_VERSION = 1;
  const SHARE_FLAG_SLOT_META = 0x10;
  const SHARE_FLAG_COMPENDIUM = 0x20;
  const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { fatal: false }) : null;

  function crc16(bytes, len = bytes.length) {
    let crc = 0xffff;
    for (let i = 0; i < len; i++) {
      crc ^= bytes[i] << 8;
      for (let b = 0; b < 8; b++) {
        crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xffff) : ((crc << 1) & 0xffff);
      }
    }
    return crc;
  }

  function bytesToBase64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(str) {
    if (!/^[A-Za-z0-9_-]+$/.test(str) || str.length % 4 === 1) return null;
    const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
    try {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  function encodeUtf8(str) {
    if (textEncoder) return textEncoder.encode(str);
    const enc = unescape(encodeURIComponent(str));
    const out = new Uint8Array(enc.length);
    for (let i = 0; i < enc.length; i++) out[i] = enc.charCodeAt(i);
    return out;
  }

  function decodeUtf8(bytes) {
    if (textDecoder) return textDecoder.decode(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    try { return decodeURIComponent(escape(s)); } catch { return ''; }
  }

  function packModeBits(store) {
    if (!store) return new Uint8Array(0);
    const ids = [...store.ids];
    const maxBytes = Math.ceil(ids.length / 8);
    const buf = new Uint8Array(maxBytes);
    let lastNonZero = -1;
    for (let i = 0; i < ids.length; i++) {
      if (store.isManual(ids[i])) {
        const byteIdx = i >> 3;
        buf[byteIdx] |= 1 << (i & 7);
        if (byteIdx > lastNonZero) lastNonZero = byteIdx;
      }
    }
    return lastNonZero < 0 ? new Uint8Array(0) : buf.subarray(0, lastNonZero + 1);
  }

  function encodeShareToken({ includeSlotMeta = true } = {}) {
    const active = getActiveSlot();
    const sections = [];
    const compSections = [];
    const counts = {};
    let total = 0;
    for (const mode of SHARE_MODES) {
      const store = stores.get(mode);
      const count = store ? store.exportManualList().length : 0;
      counts[mode] = count;
      total += count;
      const bits = packModeBits(store);
      if (bits.length > 255) throw new RangeError(`mode ${mode} exceeds bitmap length`);
      sections.push(bits);
    }
    let compTotal = 0;
    for (const mode of SHARE_COMPENDIUM_MODES) {
      const store = stores.get(mode);
      const count = store ? store.exportManualList().length : 0;
      counts[mode] = count;
      compTotal += count;
      total += count;
      const bits = packModeBits(store);
      if (bits.length > 255) throw new RangeError(`mode ${mode} exceeds bitmap length`);
      compSections.push(bits);
    }
    const hasCompendium = compTotal > 0;

    let nameBytes = new Uint8Array(0);
    if (includeSlotMeta && active?.name) {
      let trimmed = active.name.slice(0, 20);
      nameBytes = encodeUtf8(trimmed);
      while (nameBytes.length > 60 && trimmed.length > 0) {
        trimmed = [...trimmed].slice(0, -1).join('');
        nameBytes = encodeUtf8(trimmed);
      }
    }
    const tagIdx = includeSlotMeta && active?.tag ? SLOT_TAGS.indexOf(active.tag) + 1 : 0;
    const hasMeta = Boolean(includeSlotMeta && (nameBytes.length || tagIdx > 0));

    let payloadLen = 1; // header
    for (const sec of sections) payloadLen += 1 + sec.length;
    if (hasMeta) payloadLen += 2 + nameBytes.length;
    if (hasCompendium) {
      for (const sec of compSections) payloadLen += 1 + sec.length;
    }

    const full = new Uint8Array(payloadLen + 2);
    let offset = 0;
    full[offset++] = SHARE_VERSION
      | (hasMeta ? SHARE_FLAG_SLOT_META : 0)
      | (hasCompendium ? SHARE_FLAG_COMPENDIUM : 0);
    for (const sec of sections) {
      full[offset++] = sec.length;
      full.set(sec, offset);
      offset += sec.length;
    }
    if (hasMeta) {
      full[offset++] = tagIdx;
      full[offset++] = nameBytes.length;
      full.set(nameBytes, offset);
      offset += nameBytes.length;
    }
    if (hasCompendium) {
      for (const sec of compSections) {
        full[offset++] = sec.length;
        full.set(sec, offset);
        offset += sec.length;
      }
    }
    const sum = crc16(full, payloadLen);
    full[offset++] = (sum >> 8) & 0xff;
    full[offset++] = sum & 0xff;

    const token = `v1.${bytesToBase64Url(full)}`;
    return { token, total, counts, byteLength: full.length, charLength: token.length };
  }

  function extractShareToken(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    const hashMatch = text.match(/(?:^|[#?&])sync=(v1\.[A-Za-z0-9_-]+)/);
    if (hashMatch) return hashMatch[1];
    const bareMatch = text.match(/^v1\.[A-Za-z0-9_-]+$/);
    if (bareMatch) return bareMatch[0];
    return null;
  }

  function decodeShareToken(raw) {
    const token = extractShareToken(raw);
    if (!token) {
      return { ok: false, error: '未识别到有效的进度同步口令（应为 v1. 开头）。' };
    }
    const body = token.slice(3);
    const bytes = base64UrlToBytes(body);
    if (!bytes || bytes.length < 7 || bytes.length > 1024) {
      return { ok: false, error: '同步口令格式无效或长度异常，请确认链接完整。' };
    }
    const payloadLen = bytes.length - 2;
    const expected = crc16(bytes, payloadLen);
    const actual = (bytes[payloadLen] << 8) | bytes[payloadLen + 1];
    if (expected !== actual) {
      return { ok: false, error: '同步口令校验失败，可能复制不完整或已被截断。' };
    }

    let offset = 0;
    const header = bytes[offset++];
    const version = header & 0x0f;
    const reserved = header & 0xc0;
    if (version !== SHARE_VERSION || reserved !== 0) {
      return { ok: false, error: '不支持的同步口令版本，请刷新页面后重试。' };
    }
    const hasMeta = Boolean(header & SHARE_FLAG_SLOT_META);
    const hasCompendium = Boolean(header & SHARE_FLAG_COMPENDIUM);

    const modes = {};
    const counts = {};
    let total = 0;
    let ignored = 0;
    function readModeSection(mode) {
      if (offset >= payloadLen) {
        return { ok: false, error: '同步口令内容不完整，请重新生成链接。' };
      }
      const len = bytes[offset++];
      if (offset + len > payloadLen) {
        return { ok: false, error: '同步口令数据段越界，请重新生成链接。' };
      }
      const store = stores.get(mode);
      const ids = store ? [...store.ids] : [];
      const list = [];
      for (let byteIdx = 0; byteIdx < len; byteIdx++) {
        const val = bytes[offset + byteIdx];
        if (!val) continue;
        for (let bit = 0; bit < 8; bit++) {
          if (!(val & (1 << bit))) continue;
          const idx = (byteIdx << 3) + bit;
          if (idx < ids.length) list.push(ids[idx]);
          else ignored++;
        }
      }
      offset += len;
      modes[mode] = list;
      counts[mode] = list.length;
      total += list.length;
      return null;
    }

    for (const mode of SHARE_MODES) {
      const err = readModeSection(mode);
      if (err) return err;
    }

    let slot = null;
    if (hasMeta) {
      if (offset + 2 > payloadLen) {
        return { ok: false, error: '同步口令槽位信息不完整，请重新生成链接。' };
      }
      const tagIdx = bytes[offset++];
      const nameLen = bytes[offset++];
      if (offset + nameLen > payloadLen) {
        return { ok: false, error: '同步口令存档名称越界，请重新生成链接。' };
      }
      const name = decodeUtf8(bytes.subarray(offset, offset + nameLen)).trim().slice(0, 20);
      offset += nameLen;
      const tag = tagIdx >= 1 && tagIdx <= SLOT_TAGS.length ? SLOT_TAGS[tagIdx - 1] : '';
      if (name || tag) slot = { name, tag };
    }

    if (hasCompendium) {
      for (const mode of SHARE_COMPENDIUM_MODES) {
        const err = readModeSection(mode);
        if (err) return err;
      }
    } else {
      for (const mode of SHARE_COMPENDIUM_MODES) {
        counts[mode] = 0;
      }
    }

    if (offset !== payloadLen) {
      return { ok: false, error: '同步口令包含多余字节，请确认链接未被修改。' };
    }

    return {
      ok: true,
      format: 'pbz_progress_backup',
      version: 1,
      token,
      hasCompendium,
      slot,
      modes,
      counts: { ...counts, total },
      ignored
    };
  }

  function createPrereqResolver(dataset) {
    const quests = Array.isArray(dataset?.quests) ? dataset.quests : [];
    const links = Array.isArray(dataset?.links) ? dataset.links : [];
    const mainChapters = Array.isArray(dataset?.mainChapters) ? dataset.mainChapters : [];
    const marks = dataset?.marks && typeof dataset.marks === 'object' ? dataset.marks : {};
    const routes = Array.isArray(dataset?.routes) ? dataset.routes : [];
    const rules = dataset?.prereqRules && typeof dataset.prereqRules === 'object' ? dataset.prereqRules : {};
    const excludedPrereqLinks = new Set(Array.isArray(rules.excludedLinks) ? rules.excludedLinks : []);
    const extraStrictPrereqs = Array.isArray(rules.extraStrict) ? rules.extraStrict : [];
    const regionEntryPrereq = rules.regionEntry && typeof rules.regionEntry === 'object' ? rules.regionEntry : {};

    const knownQuests = new Set();
    const stepCountByQuest = new Map();
    const firstRegionByQuest = new Map();
    const questOrder = new Map();

    quests.forEach((row, idx) => {
      const qid = Array.isArray(row) ? row[0] : row?.id;
      if (!qid || typeof qid !== 'string') return;
      knownQuests.add(qid);
      questOrder.set(qid, idx);
      const tasksRaw = Array.isArray(row) ? row[4] : row?.tasks;
      const count = typeof tasksRaw === 'string'
        ? tasksRaw.split('|').map(s => s.trim()).filter(Boolean).length
        : Array.isArray(tasksRaw) ? tasksRaw.length : 0;
      stepCountByQuest.set(qid, count);
      const pins = Array.isArray(row) ? row[6] : row?.pins;
      const firstPin = Array.isArray(pins) && pins.length ? (Array.isArray(pins[0]) ? pins[0][0] : pins[0]) : null;
      const reg = firstPin !== null && marks[firstPin] ? marks[firstPin][0] : null;
      if (typeof reg === 'number') firstRegionByQuest.set(qid, reg);
    });

    const mainIndex = new Map(mainChapters.map((qid, idx) => [qid, idx]));
    const directPrereqs = new Map();
    const addEdge = (from, to) => {
      if (!knownQuests.has(from) || !knownQuests.has(to) || from === to) return;
      if (!directPrereqs.has(to)) directPrereqs.set(to, new Set());
      directPrereqs.get(to).add(from);
    };

    for (let i = 1; i < mainChapters.length; i++) {
      addEdge(mainChapters[i - 1], mainChapters[i]);
    }
    for (const edge of links) {
      if (!Array.isArray(edge) || edge.length < 6 || edge[5] !== 'prereq') continue;
      const [from, to] = edge;
      if (!excludedPrereqLinks.has(`${from}:${to}`)) addEdge(from, to);
    }
    for (const pair of extraStrictPrereqs) {
      if (Array.isArray(pair) && pair.length >= 2) addEdge(pair[0], pair[1]);
    }
    for (const [qid, reg] of firstRegionByQuest) {
      const gate = regionEntryPrereq[reg] || regionEntryPrereq[String(reg)];
      if (gate && gate !== qid) addEdge(gate, qid);
    }

    const speedrunByQuest = new Map();
    const speedrunLoc = new Map();
    for (const route of routes) {
      const steps = Array.isArray(route?.steps) ? route.steps : [];
      steps.forEach((step, index) => {
        if (!step || !step.id) return;
        speedrunLoc.set(step.id, { route, index, step });
        if (step.questId) {
          if (!speedrunByQuest.has(step.questId)) speedrunByQuest.set(step.questId, []);
          speedrunByQuest.get(step.questId).push(step.id);
        }
      });
    }

    const closureCache = new Map();
    function questPrereqs(qid) {
      if (!knownQuests.has(qid)) return [];
      if (closureCache.has(qid)) return closureCache.get(qid).slice();
      const seen = new Set();
      const stack = [...(directPrereqs.get(qid) || [])];
      while (stack.length) {
        const cur = stack.pop();
        if (seen.has(cur) || cur === qid) continue;
        seen.add(cur);
        for (const p of (directPrereqs.get(cur) || [])) {
          if (!seen.has(p) && p !== qid) stack.push(p);
        }
      }
      const list = [...seen].sort((a, b) => (questOrder.get(a) ?? 9999) - (questOrder.get(b) ?? 9999));
      closureCache.set(qid, list);
      return list.slice();
    }

    function appendQuestArtifacts(questList, qstepSet, speedrunSet) {
      for (const qid of questList) {
        const count = stepCountByQuest.get(qid) || 0;
        for (let i = 0; i < count; i++) qstepSet.add(`${qid}:${i}`);
        for (const sid of (speedrunByQuest.get(qid) || [])) speedrunSet.add(sid);
      }
    }

    function filterQuests(ids, canIncludeQuest) {
      const list = [...ids].filter(id => knownQuests.has(id) && (!canIncludeQuest || canIncludeQuest(id)));
      list.sort((a, b) => (questOrder.get(a) ?? 9999) - (questOrder.get(b) ?? 9999));
      return list;
    }

    function completeQuestPlan(qid, { canIncludeQuest } = {}) {
      if (!knownQuests.has(qid) || (canIncludeQuest && !canIncludeQuest(qid))) {
        return { questIds: [], qstepIds: [], speedrunIds: [] };
      }
      const questIds = filterQuests(questPrereqs(qid), canIncludeQuest);
      const qstepSet = new Set();
      const speedrunSet = new Set();
      appendQuestArtifacts([qid, ...questIds], qstepSet, speedrunSet);
      return { questIds, qstepIds: [...qstepSet], speedrunIds: [...speedrunSet] };
    }

    function completeStepPlan(sid, { canIncludeQuest } = {}) {
      if (typeof sid !== 'string') return { questIds: [], qstepIds: [], speedrunIds: [] };
      const sep = sid.indexOf(':');
      if (sep <= 0) return { questIds: [], qstepIds: [], speedrunIds: [] };
      const qid = sid.slice(0, sep);
      const idx = Number(sid.slice(sep + 1));
      const count = stepCountByQuest.get(qid) || 0;
      if (!Number.isInteger(idx) || idx < 0 || idx >= count) {
        return { questIds: [], qstepIds: [], speedrunIds: [] };
      }
      if (canIncludeQuest && !canIncludeQuest(qid)) {
        return { questIds: [], qstepIds: [], speedrunIds: [] };
      }
      const qstepSet = new Set();
      for (let i = 0; i < idx; i++) qstepSet.add(`${qid}:${i}`);

      // 主线章节一旦开始任意步骤，上一章主线及其必经前置必然已完成；支线/迷局步骤可能早于外部前置，仅补齐本任务前置步骤。
      const questSet = new Set();
      if (mainIndex.has(qid)) {
        const mIdx = mainIndex.get(qid);
        if (mIdx > 0) {
          const prevMain = mainChapters[mIdx - 1];
          questSet.add(prevMain);
          for (const p of questPrereqs(prevMain)) questSet.add(p);
        }
      }
      const questIds = filterQuests(questSet, canIncludeQuest);
      const speedrunSet = new Set();
      appendQuestArtifacts(questIds, qstepSet, speedrunSet);
      qstepSet.delete(sid);
      return { questIds, qstepIds: [...qstepSet], speedrunIds: [...speedrunSet] };
    }

    function completeSpeedrunPlan(stepId, { canIncludeQuest } = {}) {
      const loc = speedrunLoc.get(stepId);
      if (!loc) return { questIds: [], qstepIds: [], speedrunIds: [] };
      const { route, index, step } = loc;
      if (step.questId && canIncludeQuest && !canIncludeQuest(step.questId)) {
        return { questIds: [], qstepIds: [], speedrunIds: [] };
      }
      const steps = Array.isArray(route.steps) ? route.steps : [];
      const speedrunSet = new Set();
      const considered = [];
      for (let i = 0; i < index; i++) {
        const prev = steps[i];
        if (!prev || prev.required === false) continue;
        if (prev.questId && canIncludeQuest && !canIncludeQuest(prev.questId)) continue;
        speedrunSet.add(prev.id);
        considered.push(prev);
      }
      considered.push(step);

      const questSeeds = new Set();
      const regionGate = regionEntryPrereq[route.region] || regionEntryPrereq[String(route.region)];
      if (regionGate && regionGate !== step.questId) questSeeds.add(regionGate);
      for (const s of considered) {
        for (const p of (Array.isArray(s.prereqs) ? s.prereqs : [])) {
          if (
            p?.questId &&
            p.questId !== step.questId &&
            knownQuests.has(p.questId) &&
            !excludedPrereqLinks.has(`${p.questId}:${s.questId || ''}`)
          ) {
            questSeeds.add(p.questId);
          }
        }
        if (s.questId && mainIndex.has(s.questId)) {
          const mIdx = mainIndex.get(s.questId);
          if (mIdx > 0) questSeeds.add(mainChapters[mIdx - 1]);
        }
      }

      const expandedQuests = new Set();
      for (const seed of questSeeds) {
        if (seed === step.questId) continue;
        expandedQuests.add(seed);
        for (const p of questPrereqs(seed)) {
          if (p !== step.questId) expandedQuests.add(p);
        }
      }

      const questIds = filterQuests(expandedQuests, canIncludeQuest);
      const qstepSet = new Set();
      appendQuestArtifacts(questIds, qstepSet, speedrunSet);
      speedrunSet.delete(stepId);
      return { questIds, qstepIds: [...qstepSet], speedrunIds: [...speedrunSet] };
    }

    function getSpeedrunStepMeta(stepId) {
      const loc = speedrunLoc.get(stepId);
      if (!loc) return null;
      return {
        id: loc.step.id,
        routeId: loc.route.id,
        region: loc.route.region,
        questId: loc.step.questId || '',
        required: loc.step.required !== false,
      };
    }

    return {
      hasQuest: qid => knownQuests.has(qid),
      getStepCount: qid => stepCountByQuest.get(qid) || 0,
      getSpeedrunStepsForQuest: qid => (speedrunByQuest.get(qid) || []).slice(),
      hasSpeedrunStep: sid => speedrunLoc.has(sid),
      getSpeedrunStepMeta,
      questPrereqs,
      completeQuestPlan,
      completeStepPlan,
      completeSpeedrunPlan
    };
  }

  function sync(event) {
    if (event && event.storageArea !== storage) return [];
    const key = event ? event.key : null;
    if (key === null || key === SLOTS_KEY) {
      const prevSig = JSON.stringify(slotState);
      slotState = loadSlotState();
      const changed = resyncAllStores();
      if (JSON.stringify(slotState) !== prevSig && !changed.includes('slots')) changed.push('slots');
      if (changed.length) bumpGeneration();
      return changed;
    }
    const changed = [];
    for (const [mode, store] of stores) if (store.sync(key)) changed.push(mode);
    if (changed.length) bumpGeneration();
    return changed;
  }

  return {
    SLOTS_KEY,
    MAX_SLOTS,
    SLOT_TAGS,
    createStore,
    createPrereqResolver,
    getStore,
    getActiveSlot,
    getGeneration,
    listSlots,
    createSlot,
    switchSlot,
    renameSlot,
    deleteSlot,
    exportSnapshot,
    importSnapshot,
    encodeShareToken,
    decodeShareToken,
    extractShareToken,
    resetAll,
    clearAllSuppressed,
    setExternalOverlay,
    refreshExternal,
    sync
  };
})();
