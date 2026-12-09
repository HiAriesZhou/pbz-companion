/* 跨区脉络关系网模块：维护显式关系分组索引、子图计算以及脉络面板和连线渲染。 */
'use strict';
window.PBZThread = (() => {
  const { esc, questCurve, wireArrow } = PBZLayout;
  const COLORS = ['#ebbd75', '#81cec0', '#ec9988', '#c6a7eb', '#9bbfe4'];
  const DASHES = ['none', '8 4', '2 4', '10 4 2 4', '5 3'];

  let ctx = null;
  let groups = [];

  function init(options) {
    ctx = options;
    const { links, rawGroups } = ctx;
    // 索引只建一次。按显式关系分组，不通过共享节点推断新的依赖。
    const edgeIndices = new Map(links.map(([a, b], i) => [`${a}:${b}`, i]));
    groups = rawGroups.map(([id, title, keys]) => ({ id, title, edges: keys.map(key => edgeIndices.get(key)) }));
    const groupedEdges = new Set(groups.flatMap(g => g.edges));
    links.forEach((e, i) => {
      if (!groupedEdges.has(i)) groups.push({ id: `edge-${e[0]}-${e[1]}`, title: e[3], edges: [i] });
    });
  }

  function style(g) {
    return `--thread-color:${g.color};--thread-dash:${g.dash}`;
  }

  function computeView(pickedId, activeGroup) {
    const { links } = ctx;
    const matched = groups
      .filter(g => g.edges.some(i => links[i].slice(0, 2).includes(pickedId)))
      .map((g, i) => ({ ...g, color: COLORS[i % 5], dash: DASHES[(i + Math.floor(i / 5)) % 5] }));
    const shown = matched.filter(g => !activeGroup || g.id === activeGroup);
    const edges = new Map();
    const nodes = new Map([[pickedId, new Set()]]);
    for (const g of shown) {
      for (const i of g.edges) {
        if (!edges.has(i)) edges.set(i, []);
        edges.get(i).push(g);
        for (const id of links[i].slice(0, 2)) {
          if (!nodes.has(id)) nodes.set(id, new Set());
          nodes.get(id).add(g.title);
        }
      }
    }
    return { groups: matched, shown, edges, nodes };
  }

  function renderPanel(view, activeGroup, pickedId, activeEdge) {
    const { byId, links, linkMeta } = ctx;
    if (!view.groups.length) return '<p class="p-intro">这项任务暂无已收录的脉络。</p>';
    const controls = view.groups.length > 1
      ? `<div class="thread-tabs" role="group" aria-label="选择脉络"><button class="chip" data-thread-group="" aria-pressed="${!activeGroup}">全部脉络</button>${view.groups.map(g => `<button class="chip" data-thread-group="${g.id}" aria-pressed="${activeGroup === g.id}"><svg aria-hidden="true" viewBox="0 0 18 8" style="${style(g)}"><path d="M0 4H18"/></svg>${esc(g.title)}</button>`).join('')}</div>`
      : '';
    const junctions = [...view.nodes].filter(([, gs]) => gs.size > 1);
    const junctionHtml = junctions.length
      ? `<p class="thread-note">交汇：${junctions.map(([id, gs]) => `${esc(byId.get(id).name)}（${[...gs].map(esc).join('、')}）`).join('；')}</p>`
      : '';
    const listHtml = view.shown.map(g => `<section class="p-sec thread-list" style="${style(g)}"><h3>${esc(g.title)}</h3><ul>${g.edges.map(i => {
      const [a, b, type, badge, why] = links[i];
      return `<li data-rel-idx="${i}" class="${activeEdge === i ? 'active' : ''}"><div><button data-thread-node="${a}" ${a === pickedId ? 'aria-current="true"' : ''}>${esc(byId.get(a).name)}</button><span aria-label="至"> → </span><button data-thread-node="${b}" ${b === pickedId ? 'aria-current="true"' : ''}>${esc(byId.get(b).name)}</button></div><small>${esc(badge || linkMeta[type].name)}：${esc(why)}</small></li>`;
    }).join('')}</ul></section>`).join('');
    return controls + junctionHtml + listHtml;
  }

  function drawWire(i, points, wireGroups, activeEdge) {
    const { byId, links, linkMeta } = ctx;
    const [a, b, type, badge, why] = links[i];
    const curve = questCurve(points.get(a), points.get(b), i);
    const { path } = curve;
    const label = esc(`${byId.get(a).name} → ${byId.get(b).name}：${badge || linkMeta[type].name}。${why}`);
    const paint = wireGroups.length === 1 ? style(wireGroups[0]) : '--thread-color:#e9e0cc;--thread-dash:3 3';
    return `<g class="wire thread-wire${activeEdge === i ? ' active' : ''}" tabindex="0" role="button" data-edge="${i}" style="${paint}" aria-label="${label}"><title>${wireGroups.map(g => esc(g.title)).join('、')} · ${label}</title><path data-map-scale class="thread-hit" d="${path}"/><path data-map-scale class="thread-casing" d="${path}"/><path data-map-scale class="visible" d="${path}"/>${wireArrow(curve, 'thread-arrow')}</g>`;
  }

  return { init, style, computeView, renderPanel, drawWire };
})();
