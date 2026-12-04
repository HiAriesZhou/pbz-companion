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
        if (key === null || key === legacyKey) {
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

    function toggle(id) {
      if (!knownIds.has(id)) return;
      const checked = !done.has(id);
      try { storage?.setItem(prefix + id, checked ? '1' : '0'); }
      catch (error) { warnUnavailable(error); }
      apply(id, checked);
    }

    sync(null);
    stores.set(mode, sync);
    return {done, toggle};
  }

  function sync(event) {
    if (event && event.storageArea !== storage) return [];
    const changed = [];
    for (const [mode, refresh] of stores) if (refresh(event ? event.key : null)) changed.push(mode);
    return changed;
  }

  return {createStore, sync};
})();
