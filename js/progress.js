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
    let legacyDone = new Set();

    const activePrefix = () => slotPrefix(slotState.active, mode);
    const usesLegacy = () => slotState.active === DEFAULT_SLOT_ID && Boolean(legacyKey);

    function apply(id, checked) {
      if (done.has(id) === checked) return false;
      if (checked) done.add(id); else done.delete(id);
      return true;
    }

    function readItem(id) {
      const prefix = activePrefix();
      const value = storage.getItem(prefix + id);
      if (usesLegacy()) {
        // 取消也需要记录，否则刷新时会恢复旧版的已完成状态。
        return apply(id, value === '1' || (value !== '0' && legacyDone.has(id)));
      }
      return apply(id, value === '1');
    }

    function sync(key) {
      if (!storage) return false;
      try {
        const prefix = activePrefix();
        if (key === null || (usesLegacy() && key === legacyKey)) {
          legacyDone = usesLegacy() ? loadLegacy(legacyKey, knownIds) : new Set();
          let changed = false;
          for (const id of knownIds) if (readItem(id)) changed = true;
          return changed;
        }
        const id = key.startsWith(prefix) ? key.slice(prefix.length) : null;
        // 读取当前值，避免较早排队的事件覆盖更新的勾选。
        return knownIds.has(id) && readItem(id);
      } catch (error) {
        warnUnavailable(error);
        return false;
      }
    }

    function set(id, checked) {
      if (!knownIds.has(id)) return false;
      const next = Boolean(checked);
      const prefix = activePrefix();
      try {
        if (next) storage?.setItem(prefix + id, '1');
        else if (usesLegacy()) storage?.setItem(prefix + id, '0');
        else storage?.removeItem(prefix + id);
      } catch (error) { warnUnavailable(error); }
      return apply(id, next);
    }

    function toggle(id) {
      if (!knownIds.has(id)) return false;
      return set(id, !done.has(id));
    }

    function exportList() {
      const list = [];
      for (const id of knownIds) if (done.has(id)) list.push(id);
      return list;
    }

    function readSlotList(slotId) {
      if (slotId === slotState.active) return exportList();
      if (!storage) return [];
      const prefix = slotPrefix(slotId, mode);
      const useLeg = slotId === DEFAULT_SLOT_ID && Boolean(legacyKey);
      let leg = null;
      try {
        if (useLeg) leg = loadLegacy(legacyKey, knownIds);
        const list = [];
        for (const id of knownIds) {
          const v = storage.getItem(prefix + id);
          if (useLeg ? (v === '1' || (v !== '0' && leg.has(id))) : v === '1') list.push(id);
        }
        return list;
      } catch (error) {
        warnUnavailable(error);
        return [];
      }
    }

    function writeSlotList(slotId, list) {
      if (!storage) return;
      const prefix = slotPrefix(slotId, mode);
      const valid = new Set(list.filter(id => knownIds.has(id)));
      try {
        for (const id of valid) storage.setItem(prefix + id, '1');
      } catch (error) { warnUnavailable(error); }
    }

    function wipeSlot(slotId) {
      if (!storage) return;
      const prefix = slotPrefix(slotId, mode);
      try {
        for (const id of knownIds) storage.removeItem(prefix + id);
      } catch (error) { warnUnavailable(error); }
    }

    function clear() {
      let removed = 0;
      const targets = new Set([...done, ...(usesLegacy() ? legacyDone : [])]);
      for (const id of targets) {
        const had = done.has(id);
        set(id, false);
        if (had) removed++;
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
        const targets = new Set([...done, ...(usesLegacy() ? legacyDone : [])]);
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
    const api = { mode, ids: knownIds, done, toggle, set, exportList, importList, clear, sync, readSlotList, writeSlotList, wipeSlot };
    stores.set(mode, api);
    return { done, toggle, set, exportList, importList, clear, ids: knownIds };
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

  function createSlot({ name = '', tag = '标准周目', copyFrom = null } = {}) {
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
    if (copyFrom && slotState.slots.some(s => s.id === copyFrom)) {
      for (const [mode, store] of stores) sourceData[mode] = store.readSlotList(copyFrom);
    }
    const entry = { id, name: cleanName, tag: cleanTag, createdAt: now, updatedAt: now };
    slotState.slots.push(entry);
    for (const store of stores.values()) store.wipeSlot(id);
    for (const [mode, list] of Object.entries(sourceData)) {
      stores.get(mode)?.writeSlotList(id, list);
    }
    slotState.active = id;
    saveSlotState();
    const changed = resyncAllStores();
    return { ok: true, slot: { ...entry, active: true }, changed };
  }

  function switchSlot(slotId) {
    const target = slotState.slots.find(s => s.id === slotId);
    if (!target) return { ok: false, error: '目标存档槽位不存在。' };
    if (slotState.active === slotId) return { ok: true, slot: { ...target, active: true }, changed: [] };
    slotState.active = slotId;
    saveSlotState();
    const changed = resyncAllStores();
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
    if (slotState.active === slotId) {
      slotState.active = slotState.slots[0].id;
      switchedTo = { ...slotState.slots[0], active: true };
      changed = resyncAllStores();
    }
    saveSlotState();
    return { ok: true, removed, switchedTo, changed };
  }

  function exportSnapshot() {
    const modes = {};
    for (const [mode, store] of stores) modes[mode] = store.exportList();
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
      } else if (replace) {
        removed += store.clear();
      }
    }
    return { ok: true, added, removed, ignored, modes: recognizedModes };
  }

  function resetAll() {
    let removed = 0;
    for (const store of stores.values()) removed += store.clear();
    return removed;
  }

  function sync(event) {
    if (event && event.storageArea !== storage) return [];
    const key = event ? event.key : null;
    if (key === null || key === SLOTS_KEY) {
      const prevSig = JSON.stringify(slotState);
      slotState = loadSlotState();
      const changed = resyncAllStores();
      if (JSON.stringify(slotState) !== prevSig && !changed.includes('slots')) changed.push('slots');
      return changed;
    }
    const changed = [];
    for (const [mode, store] of stores) if (store.sync(key)) changed.push(mode);
    return changed;
  }

  return {
    SLOTS_KEY,
    MAX_SLOTS,
    SLOT_TAGS,
    createStore,
    getStore,
    getActiveSlot,
    listSlots,
    createSlot,
    switchSlot,
    renameSlot,
    deleteSlot,
    exportSnapshot,
    importSnapshot,
    resetAll,
    sync
  };
})();
