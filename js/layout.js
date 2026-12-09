/* 空间布局与图形工具模块：提供标签避让网格、文本宽度估算与关系曲线计算。 */
'use strict';
window.PBZLayout = (() => {
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ico = (id, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#ico-${id}"/></svg>`;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const textWidth = (s, fs) => [...s].reduce((w, ch) => w + (/[\x00-\x7f·]/.test(ch) ? fs * 0.56 : fs), 0);

  const hit = (a, b) => a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y;
  const GRID_CELL = 64;
  const gridKey = (gx, gy) => (gy + 32768) * 65536 + (gx + 32768);
  let gridQueryStamp = 0;

  function ensureGrid(taken) {
    let g = taken._grid;
    if (!g) {
      g = { cells: new Map(), synced: 0, stamps: [] };
      taken._grid = g;
    }
    for (let i = g.synced; i < taken.length; i++) {
      const b = taken[i];
      const x0 = Math.floor((b.x - 2) / GRID_CELL);
      const x1 = Math.floor((b.x + b.w + 2) / GRID_CELL);
      const y0 = Math.floor((b.y - 2) / GRID_CELL);
      const y1 = Math.floor((b.y + b.h + 2) / GRID_CELL);
      for (let gy = y0; gy <= y1; gy++) {
        for (let gx = x0; gx <= x1; gx++) {
          const k = gridKey(gx, gy);
          let bucket = g.cells.get(k);
          if (!bucket) {
            bucket = [];
            g.cells.set(k, bucket);
          }
          bucket.push(i);
        }
      }
      g.stamps[i] = 0;
    }
    g.synced = taken.length;
    return g;
  }

  function countGridHits(box, taken, g, limit, initial = 0) {
    let hits = initial;
    const stamp = ++gridQueryStamp;
    const x0 = Math.floor((box.x - 2) / GRID_CELL);
    const x1 = Math.floor((box.x + box.w + 2) / GRID_CELL);
    const y0 = Math.floor((box.y - 2) / GRID_CELL);
    const y1 = Math.floor((box.y + box.h + 2) / GRID_CELL);
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        const bucket = g.cells.get(gridKey(gx, gy));
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
          const idx = bucket[j];
          if (g.stamps[idx] === stamp) continue;
          g.stamps[idx] = stamp;
          if (hit(box, taken[idx]) && ++hits >= limit) return hits;
        }
      }
    }
    return hits;
  }

  function firstGridBlockerRight(left, top, w, h, taken, g) {
    const stamp = ++gridQueryStamp;
    const x0 = Math.floor((left - 2) / GRID_CELL);
    const x1 = Math.floor((left + w + 2) / GRID_CELL);
    const y0 = Math.floor((top - 2) / GRID_CELL);
    const y1 = Math.floor((top + h + 2) / GRID_CELL);
    let maxRight = -Infinity;
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        const bucket = g.cells.get(gridKey(gx, gy));
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
          const idx = bucket[j];
          if (g.stamps[idx] === stamp) continue;
          g.stamps[idx] = stamp;
          const b = taken[idx];
          if (left < b.x + b.w + 2 && left + w + 2 > b.x && top < b.y + b.h + 2 && top + h + 2 > b.y) {
            const right = b.x + b.w + 2;
            if (right > maxRight) maxRight = right;
          }
        }
      }
    }
    return maxRight;
  }

  // 保留 8 像素网格和并列时的选择顺序，用空间网格加速查询，遇到障碍整段跳过。
  function nearestFreeBox(x, y, w, h, taken, best, bounds) {
    const g = ensureGrid(taken);
    let distance = Infinity;
    for (let top = 2; top + h <= bounds.h - 2; top += h + 3) {
      const dy2 = (top + h / 2 - y) ** 2;
      if (dy2 >= distance) continue;
      for (let left = 3; left + w <= bounds.w - 3; left += 8) {
        const d = (left + w / 2 - x) ** 2 + dy2;
        if (d >= distance) continue;
        const blockRight = firstGridBlockerRight(left, top, w, h, taken, g);
        if (blockRight > -Infinity) {
          left += 8 * (Math.ceil((blockRight - left) / 8) - 1);
          continue;
        }
        distance = d;
        best = { x: left, y: top, w, h };
      }
    }
    return best;
  }

  function place(x, y, w, h, taken, bounds, center = false, avoid = null) {
    const bounded = x >= 0 && x <= bounds.w && y >= 0 && y <= bounds.h;
    const g = ensureGrid(taken);
    let best;
    let score = Infinity;
    const evaluate = (left, top) => {
      const box = {
        x: bounded ? clamp(left, 3, Math.max(3, bounds.w - w - 3)) : left,
        y: bounded ? clamp(top, 2, bounds.h - h - 2) : top,
        w,
        h
      };
      // 密集区域可接受普通标牌重叠，优先让正在定位的标牌露出。
      const base = avoid && hit(box, avoid) ? taken.length + 1 : 0;
      if (base >= score) return false;
      const collisions = countGridHits(box, taken, g, score, base);
      if (collisions < score) {
        best = box;
        score = collisions;
      }
      return collisions === 0;
    };
    search: for (let gap = 0; gap <= 360; gap += 10) {
      for (const dy of gap ? [0, -gap, gap] : [0]) {
        for (const side of [1, -1]) {
          const left = center
            ? x - w / 2 + (dy === 0 ? gap * side : 0)
            : side === 1
              ? x + 8 + (dy === 0 ? gap : 0)
              : x - 8 - w - (dy === 0 ? gap : 0);
          if (evaluate(left, y - h / 2 + dy)) break search;
        }
      }
    }
    if (score && bounded) {
      // 常用位置排满后再找其它空位，避免密集区域的任务签互相挡住。
      best = nearestFreeBox(x, y, w, h, taken, best, bounds);
    }
    taken.push(best);
    ensureGrid(taken);
    return best;
  }

  function questCurve(start, end, i) {
    const [x, y] = start;
    const [u, v] = end;
    const dx = u - x;
    const dy = v - y;
    const d = Math.hypot(dx, dy);
    // 相反方向的边向各自左侧弯曲；同一点位的关联用短回环。
    const bow = Math.min(34, d * 0.17);
    const side = 1 + (i % 3) * 0.18;
    const c1 = d < 1 ? [x - 23, y - 24] : [x + dx * 0.33 - dy / d * bow * side, y + dy * 0.33 + dx / d * bow * side];
    const c2 = d < 1 ? [u + 23, v - 24] : [u - dx * 0.33 - dy / d * bow * side, v - dy * 0.33 + dx / d * bow * side];
    const path = `M${start}C${c1} ${c2} ${end}`;
    const mx = (x + 3 * c1[0] + 3 * c2[0] + u) / 8;
    const my = (y + 3 * c1[1] + 3 * c2[1] + v) / 8;
    const angle = Math.atan2(v - y + c2[1] - c1[1], u - x + c2[0] - c1[0]) * 180 / Math.PI;
    return { path, mx, my, angle };
  }

  function wireArrow({ mx, my, angle }, className) {
    return `<g data-ax="${mx}" data-ay="${my}"><path class="${className}" d="M-3 -3L1 0L-3 3" transform="translate(${mx} ${my}) rotate(${angle})"/></g>`;
  }

  return { esc, ico, clamp, textWidth, place, questCurve, wireArrow };
})();
