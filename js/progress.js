/* 逐项保存进度；旧版清单只读，新记录优先。 */
'use strict';
window.PBZProgress = (() => {
  const stores = new Map();
  let storage;
  let warned = false;
  function warnUnavailable(error) {
    if (warned) return;
    warned = true;
    console.warn('无法访问本地进度，部分改动可能在刷新后丢失。', error.name);
  }
  try { storage = window.localStorage; } catch (error) { warnUnavailable(error); }

  function loadLegacy(key, ids) {
    if (!key) return new Set();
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
    const prefix = `pbz_progress_v2:${mode}:`;
    const done = new Set();
    let legacyDone = new Set();

    function apply(id, checked) {
      if (done.has(id) === checked) return false;
      if (checked) done.add(id); else done.delete(id);
      return true;
    }

    function readItem(id) {
      // 取消也需要记录，否则刷新时会恢复旧版的已完成状态。
      const value = storage.getItem(prefix + id);
      return apply(id, value === '1' || (value !== '0' && legacyDone.has(id)));
    }

    function sync(key) {
      if (!storage) return false;
      try {
        if (key === null || (legacyKey && key === legacyKey)) {
          legacyDone = loadLegacy(legacyKey, knownIds);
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
      try { storage?.setItem(prefix + id, next ? '1' : '0'); }
      catch (error) { warnUnavailable(error); }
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

    function clear() {
      let removed = 0;
      const targets = new Set([...done, ...legacyDone]);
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
        const targets = new Set([...done, ...legacyDone]);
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
    const api = { mode, ids: knownIds, done, toggle, set, exportList, importList, clear, sync };
    stores.set(mode, api);
    return { done, toggle, set, exportList, importList, clear, ids: knownIds };
  }

  function getStore(mode) {
    return stores.get(mode) || null;
  }

  function exportSnapshot() {
    const modes = {};
    for (const [mode, store] of stores) modes[mode] = store.exportList();
    return {
      format: 'pbz_progress_backup',
      version: 1,
      exportedAt: new Date().toISOString(),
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
    const changed = [];
    for (const [mode, store] of stores) if (store.sync(event ? event.key : null)) changed.push(mode);
    return changed;
  }

  return { createStore, getStore, exportSnapshot, importSnapshot, resetAll, sync };
})();
