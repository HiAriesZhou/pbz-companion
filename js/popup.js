/* 任务详情卡与定位底条渲染模块：组装任务卡正文、流程勾选、关联收集与关系分组。 */
'use strict';
window.PBZPopup = (() => {
  const { esc, ico } = PBZLayout;
  let ctx = null;

  function init(options) {
    ctx = options;
  }

  const doneCaption = checked => (checked ? ico('check') + ' 已完成' : '标为完成');

  function renderRelGroup(title, items) {
    if (!items.length) return '';
    const { links, linkMeta, byId, done, model } = ctx;
    return `<div class="p-sec"><h3>${title}</h3><div class="p-rels">${items.map(({ i, oid, dir }) => {
      const [, , type, badge, why] = links[i];
      const meta = linkMeta[type];
      const o = byId.get(oid);
      const isDone = done.has(oid);
      return `<div class="p-rel ${model.edge === i ? 'active' : ''}" data-rel-idx="${i}"><div class="p-rel-top"><span class="f-kind t-${type}">${meta.ico ? ico(meta.ico) : ''}${esc(badge)}</span><button class="p-rel-btn ${isDone ? 'done' : ''}" data-pick="${oid}">${isDone ? ico('check') : ''}${dir} ${esc(o.name)}</button></div><span class="p-rel-why">${esc(why)}</span></div>`;
    }).join('')}</div></div>`;
  }

  function renderLoot(q) {
    const { questDetails, linkMeta, model, pinPlace } = ctx;
    const items = questDetails[q.id]?.loot || [];
    if (!items.length) return '';
    return `<div class="p-sec"><h3>关键道具与线索</h3><div class="p-cards">${items.map(([type, name, desc, pid]) => {
      const meta = linkMeta[type] || linkMeta.clue;
      const active = model.spot && model.spot.id === pid && model.spot.label === name;
      const loc = pid ? `<button class="p-loc-btn ${active ? 'active' : ''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>` : '';
      return `<div class="p-card"><div class="p-card-top"><span class="p-card-name"><span class="f-kind t-${type}">${meta.ico ? ico(meta.ico) : ''}${meta.name}</span>${esc(name)}</span>${loc}</div><span class="p-card-desc">${esc(desc)}</span></div>`;
    }).join('')}</div></div>`;
  }

  function renderNpcs(q) {
    const { questDetails, model, pinPlace } = ctx;
    const npcs = questDetails[q.id]?.npcs || [];
    if (!npcs.length) return '';
    return `<div class="p-sec"><h3>相关人物</h3><div class="p-cards">${npcs.map(([name, role, pid]) => {
      const active = model.spot && model.spot.id === pid && model.spot.label === name;
      const loc = pid ? `<button class="p-loc-btn ${active ? 'active' : ''}" data-spot="${pid}" data-slabel="${esc(name)}" data-owner="${q.id}">${ico('pin')}${esc(pinPlace(pid))}</button>` : '';
      return `<div class="p-card"><div class="p-card-top"><span class="p-card-name">${ico('npc')}${esc(name)}</span>${loc}</div><span class="p-card-desc">${esc(role)}</span></div>`;
    }).join('')}</div></div>`;
  }

  function renderCastNote(q, hasNpcs) {
    const notes = (q.cast || '').split('|').map(s => s.trim()).filter(Boolean);
    if (!notes.length) return '';
    return `<div class="p-sec"><h3>${hasNpcs ? '要点补充' : '相关线索'}</h3><ul class="p-notes">${notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
  }

  const GATE_TAG = {
    now: g => `${g.short} · 当前必清`,
    later: g => `${g.short}前完成`,
    missed: g => `${g.short}已过 · 可能已关闭`
  };

  const GUARDRAIL_KIND = {
    deadline: '时限红线',
    choice: '初战·抉择红线',
    order: '顺序红线',
    prep: '前置准备红线'
  };

  function renderWarning(q) {
    const gate = ctx.getGateState().byQuest.get(q.id);
    if (!q.warning && !gate) return '';
    const tag = gate ? `<strong class="gate-tag ${gate.state}">${esc(GATE_TAG[gate.state](gate.gate))}</strong>` : '';
    const body = q.warning ? `注意：${esc(q.warning)}` : esc(gate.gate.desc);
    return `<p class="warning">${tag}${body}</p>`;
  }

  function renderSpoilerGuardrails(q, gs) {
    const gate = gs.byQuest.get(q.id);
    const allItems = GUARDRAILS.filter(g => g.questId === q.id);
    const items = allItems.filter(g => g.phase <= gs.index);
    const laterCount = allItems.length - items.length;
    const laterNote = laterCount ? `<p class="p-gr-later">${ico('shield')}此任务在后续阶段还有 ${laterCount} 条防错过红线，推进至对应阶段后自动解锁。</p>` : '';
    const hint = { now: '在本关口前完成，避免错过。', later: '此任务还有后续阶段的防错过提醒。', missed: '' };
    const gateLine = gate ? `<p class="warning"><strong class="gate-tag ${gate.state}">${esc(GATE_TAG[gate.state](gate.gate))}</strong>${hint[gate.state]}</p>` : '';
    if (items.length) {
      const cards = items.map(g => `<div class="p-guardrail gr-${esc(g.kind)}"><div class="p-gr-head"><span class="ov-gr-kind gr-${esc(g.kind)}">${GUARDRAIL_KIND[g.kind]}</span><span class="p-gr-when">${esc(g.when)}</span></div><p class="p-gr-rule"><b>红线：</b>${esc(g.rule)}</p><p class="p-gr-risk"><b>影响：</b>${esc(g.risk)}</p></div>`).join('');
      return gateLine + `<div class="p-sec"><h3>无剧透防错过红线</h3><div class="p-gr-list">${cards}</div>${laterNote}</div>`;
    }
    if (laterNote) return gateLine + laterNote;
    if (gateLine) return gateLine;
    if (q.warning) {
      return `<div class="p-guardrail p-guardrail-warn"><strong>此任务含易错过注意事项</strong><p class="p-gr-risk">可在下方临时展开详细攻略查看具体提醒。</p></div>`;
    }
    return `<div class="p-guardrail p-guardrail-ok">${ico('shield')}<span>此任务暂无已知不可逆截断红线，可放心自由探索。</span></div>`;
  }

  function renderBacktrackHint(q, { shielded }) {
    const { byId, done } = ctx;
    const { incoming } = PBZOverview.backtrackInfo(q.id);
    if (!done.has(q.id) && incoming.length) {
      const met = incoming.filter(e => done.has(e.from));
      const pending = incoming.filter(e => !done.has(e.from));
      const metNames = met.map(({ from }) => {
        const quest = byId.get(from);
        return shielded && ctx.isFutureQuest(quest) ? '一项后续前置' : `《${quest?.name || from}》`;
      }).join('、');
      if (!pending.length) {
        const desc = shielded
          ? `前置${metNames}已完成，现在可以回来处理此任务。`
          : `前置已就绪（${met.map(e => `《${byId.get(e.from)?.name || e.from}》· ${e.badge}`).join('、')}），现在可以回来处理此任务。`;
        return `<div class="p-bt p-bt-ready"><div class="p-bt-head"><span class="p-bt-tag ready">可回溯解锁</span></div><p class="p-bt-desc">${esc(desc)}</p></div>`;
      }
      const visiblePending = [];
      let hiddenPending = 0;
      for (const e of pending) {
        const fq = byId.get(e.from);
        if (shielded && fq && ctx.isFutureQuest?.(fq)) hiddenPending++;
        else visiblePending.push({ e, fq });
      }
      const chips = visiblePending.map(({ e, fq }) => {
        const label = shielded ? `← 《${fq?.name || e.from}》` : `← 《${fq?.name || e.from}》 · ${e.badge}`;
        return `<button type="button" class="p-bt-chip" data-pick="${esc(e.from)}">${esc(label)}</button>`;
      }).join('');
      if (met.length) {
        const hiddenNote = hiddenPending ? `（另有 ${hiddenPending} 项后续阶段前置）` : '';
        const desc = shielded
          ? `前置${metNames}已完成；其余阶段仍需先完成前置后再回溯${hiddenNote}。`
          : `已完成${metNames}；后续阶段仍需先完成下方前置：`;
        return `<div class="p-bt p-bt-partial"><div class="p-bt-head"><span class="p-bt-tag partial">部分阶段已解锁</span></div><p class="p-bt-desc">${esc(desc)}</p>${chips ? `<div class="p-bt-chips">${chips}</div>` : ''}</div>`;
      }
      const desc = shielded
        ? (visiblePending.length
          ? `初次路过若受阻可先放行，先完成当前阶段前置再回来处理${hiddenPending ? `（另有 ${hiddenPending} 项后续阶段前置）` : ''}：`
          : '此任务需推进至后续阶段并解锁对应能力后再回来处理（防剧透已隐藏前置名）。')
        : '初次路过若受阻可先放行，完成下方前置后再回来处理：';
      return `<div class="p-bt p-bt-locked"><div class="p-bt-head"><span class="p-bt-tag locked">需先推进前置</span></div><p class="p-bt-desc">${esc(desc)}</p>${chips ? `<div class="p-bt-chips">${chips}</div>` : ''}</div>`;
    }
    if (done.has(q.id)) {
      const unlocked = PBZOverview.unlockedByQuest(q.id, done, { safe: shielded, isFutureQuest: ctx.isFutureQuest });
      if (!unlocked.length) return '';
      const gs = shielded ? ctx.getGateState() : null;
      const chips = unlocked.map(({ edge, quest: target }) => {
        const rName = PBZOverview.backtrackRegion(edge, target, { safe: shielded, gateIndex: gs ? gs.index : 2 });
        const label = shielded ? `→ 《${target.name}》 · ${rName}` : `→ 《${target.name}》 · ${rName}（${edge.badge}）`;
        return `<button type="button" class="p-bt-chip ready" data-pick="${esc(target.id)}">${esc(label)}</button>`;
      }).join('');
      return `<div class="p-bt p-bt-ready"><div class="p-bt-head"><span class="p-bt-tag ready">已解锁 · 可回溯 (${unlocked.length})</span></div><p class="p-bt-desc">此任务已完成，以下关联任务现已解锁并可前往或折返处理：</p><div class="p-bt-chips">${chips}</div></div>`;
    }
    return '';
  }

  function renderSteps(q) {
    const { questSteps, stepDone, done } = ctx;
    const steps = questSteps(q);
    const got = steps.filter((_, i) => stepDone.has(`${q.id}:${i}`)).length;
    const allDone = steps.length > 0 && got === steps.length;
    const rows = steps.map((text, i) => {
      const sid = `${q.id}:${i}`;
      const checked = stepDone.has(sid);
      const isDerived = Boolean(checked && ctx.isStepDerived?.(sid));
      return `<li class="p-step-item ${checked ? 'done' : ''}${isDerived ? ' derived' : ''}"><button type="button" class="p-step-btn" data-step-toggle="${sid}" aria-pressed="${checked}"${isDerived ? ' title="已按 Steam 成就推算，点击可手动取消"' : ''}><span class="p-step-box ${checked ? 'on' : ''}${isDerived ? ' derived' : ''}" aria-hidden="true">${checked ? '✓' : String(i + 1).padStart(2, '0')}</span><span class="p-step-text">${esc(text)}</span></button></li>`;
    }).join('');
    const prompt = steps.length > 1 && allDone && !done.has(q.id) && !ctx.isFutureQuest(q)
      ? `<div class="p-step-done-tip"><span>全部流程步骤已勾选</span><button type="button" class="p-suggest-btn" data-done="${q.id}">标为已完成</button></div>`
      : '';
    return `<div class="p-sec" data-steps-sec><h3>任务流程<span class="p-sec-count ${allDone ? 'ok' : ''}">${got}/${steps.length}</span></h3><ol class="p-steps p-steps-check">${rows}</ol>${prompt}</div>`;
  }

  function renderQuestCollectibles(q) {
    const { collectiblesByQuest, clDone, model, regions } = ctx;
    const items = collectiblesByQuest.get(q.id) || [];
    if (!items.length) return '';
    const got = items.filter(c => clDone.has(c.id)).length;
    const allDone = got === items.length;
    const rows = items.map(c => {
      const checked = clDone.has(c.id);
      const isDerived = Boolean(checked && ctx.isCollectDerived?.(c.id));
      const active = model.spot && model.spot.id === c.pinId && model.spot.label === c.name;
      const rName = regions[c.region] || '';
      return `<div class="p-cl-row ${checked ? 'done' : ''}${isDerived ? ' derived' : ''}"><button type="button" class="p-cl-chk ${checked ? 'on' : ''}${isDerived ? ' derived' : ''}" data-quest-collect="${esc(c.id)}" aria-pressed="${checked}"${isDerived ? ' title="已按 Steam 成就推算，点击可手动取消"' : ''} aria-label="${checked ? '取消已收集' : '标为已收集'} ${esc(c.name)}">${checked ? '✓' : ''}</button><div class="p-cl-main"><div class="p-cl-top"><span class="p-cl-name">${esc(c.name)}</span><span class="p-cl-tag">${esc(rName)}</span></div><span class="p-cl-hint">${esc(c.hint)}</span></div><button type="button" class="p-loc-btn ${active ? 'active' : ''}" data-spot="${c.pinId}" data-slabel="${esc(c.name)}" data-owner="${q.id}" title="地图定位">${ico('pin')}定位</button></div>`;
    }).join('');
    return `<div class="p-sec"><h3>关联收集清单<span class="p-sec-count ${allDone ? 'ok' : ''}">${got}/${items.length}</span></h3><div class="p-cl-list">${rows}</div></div>`;
  }

  function renderPinbar(bar) {
    const { model, byId, pinPlace, regions, marks } = ctx;
    const sp = model.spot;
    const show = Boolean(sp && !model.open);
    bar.hidden = !show;
    if (!show) return;
    const owner = byId.get(sp.quest);
    const place = sp.safe ? regions[marks[sp.id][0]] : pinPlace(sp.id);
    bar.innerHTML = `<span>${ico('pin')} ${esc(sp.label)} · ${esc(place)}</span>${owner ? `<button id="reopen">返回《${esc(owner.name)}》</button>` : ''}<button id="clearspot" aria-label="清除定位">×</button>`;
  }

  function renderCard(q, { qAnchor, isThread, threadHtml, isCollect }) {
    const { links, neighbors, kindIco, regions, marks, done, model, questDetails } = ctx;
    const safe = Boolean(ctx.isSpoilerFree?.());
    const rels = { prereqs: [], unlocks: [], material: [], optional: [], ending: [], story: [] };
    for (const { i, id } of neighbors(q.id)) {
      const [from, , type, , , role] = links[i];
      if (type === 'main' || safe) continue;
      const incoming = from !== q.id;
      const group = role === 'prereq' ? (incoming ? 'prereqs' : 'unlocks') : role;
      const dir = role === 'optional' || role === 'story' ? '·' : incoming ? '←' : '→';
      rels[group].push({ i, oid: id, dir });
    }
    const activePin = qAnchor[0];
    const isDone = done.has(q.id);
    const revealed = Boolean(ctx.isQuestRevealed?.(q.id));
    const shielded = safe && !revealed && !isThread;
    const gs = safe ? ctx.getGateState() : null;
    const future = safe && ctx.isFutureQuest(q, gs);
    const futureLocked = shielded && future;
    const pins = q.pins.map(([id, name], index) => {
      if (shielded && isCollect || shielded && ctx.isRegionLocked(marks[id][0], gs)) return '';
      const label = shielded ? `地点 ${index + 1}` : name;
      return `<button class="chip ${(model.spot ? model.spot.id === id : id === activePin) ? 'active' : ''}" data-locate="${id}" data-slabel="${esc(label)}" data-owner="${q.id}">${ico('pin')}${esc(label)}</button>`;
    }).join('');
    const pinsSec = pins ? `<div class="p-sec"><h3>相关地点</h3><div class="p-pins">${pins}</div></div>` : '';
    const threadBtn = safe ? '' : `<button class="p-thread" data-thread-toggle aria-pressed="${isThread}">脉络</button>`;
    const revealBar = safe && revealed && !isThread
      ? `<div class="p-reveal-bar"><span>${ico('shield')}已临时展开此任务攻略，切换或关闭后恢复防剧透</span><button type="button" data-hide-quest="${esc(q.id)}">重新隐藏</button></div>`
      : '';
    const bodyHtml = isThread
      ? threadHtml
      : futureLocked
      ? `<div class="p-spoiler-veil"><p>${ico('shield')}此任务属于尚未到达的后续阶段，防剧透模式已隐藏名称、地点与详细攻略，推进主线后自动解锁。</p><button type="button" class="p-reveal-btn" data-reveal-quest="${esc(q.id)}">提前查看此任务详情（含剧透）</button></div>`
      : shielded
      ? renderSpoilerGuardrails(q, gs)
        + renderBacktrackHint(q, { shielded: true })
        + pinsSec
        + `<div class="p-spoiler-veil"><p>${ico('shield')}防剧透模式已隐藏剧情简介、任务流程、关键人物与后续关联。</p><button type="button" class="p-reveal-btn" data-reveal-quest="${esc(q.id)}">展开此任务详细攻略（含剧透）</button></div>`
      : revealBar
        + `<p class="p-intro">${esc(q.intro)}</p>`
        + renderWarning(q)
        + renderBacktrackHint(q, { shielded: false })
        + renderSteps(q)
        + renderQuestCollectibles(q)
        + `<div class="p-sec"><h3>相关地点</h3><div class="p-pins">${pins}</div></div>`
        + renderRelGroup('前置条件', rels.prereqs)
        + renderLoot(q)
        + renderRelGroup('道具与材料流转', rels.material)
        + renderNpcs(q)
        + renderCastNote(q, Boolean(questDetails[q.id]?.npcs?.length))
        + (q.id === 'm9' ? `<div class="p-sec"><h3>结局条件</h3><div class="p-cards"><div class="p-card"><span class="p-card-desc">结局分支在与冷荼开战前锁定：未完成《湖心秘密》→「湮灭」；完成《湖心秘密》但五龙柱不足五胜→「龙吟」；《湖心秘密》完成且龙柱五胜→「决战」（迎战左殇：真龙之躯）。六十六天模式耗尽天数为「饮恨」。</span></div></div></div>` : '')
        + renderRelGroup('结局分支关联', rels.ending)
        + renderRelGroup('后续影响', rels.unlocks)
        + renderRelGroup('可选内容', rels.optional)
        + renderRelGroup('相关剧情', rels.story);
    const displayTitle = futureLocked ? (q.kind === '主线' ? `后续主线 ${q.num}` : '后续阶段任务') : q.name;
    const activeRegion = marks[activePin][0];
    const displayLoc = shielded
      ? futureLocked || ctx.isRegionLocked(activeRegion, gs) ? '后续区域 · 尚未到达' : regions[activeRegion]
      : `${regions[activeRegion]} · ${qAnchor[1]}`;
    const isDerived = Boolean(isDone && ctx.isQuestDerived?.(q.id));
    const steamTag = isDerived && !futureLocked
      ? '<span class="p-steam-badge" title="根据已解锁 Steam 成就自动推算，点击右侧按钮可手动取消">Steam 推算</span>'
      : '';
    const doneButton = future && !isDone ? '' : `<button class="p-done ${isDone ? 'on' : ''}${isDerived ? ' derived' : ''}" data-done="${q.id}" aria-pressed="${isDone}"${isDerived ? ' title="已按 Steam 成就推算，点击可手动取消"' : ''}>${doneCaption(isDone)}</button>`;
    return `<button class="p-grab" id="grab" aria-label="展开或收起抽屉"></button><div class="p-head"><div class="p-head-info"><div class="p-title-row"><span class="f-kind k-${q.kind}">${ico(kindIco[q.kind])}${q.kind}${q.kind === '主线' ? ' ' + q.num : ''}</span><h2 id="poptitle">${esc(displayTitle)}</h2></div><span class="p-loc">${esc(displayLoc)}${steamTag}</span></div><div class="p-head-acts">${doneButton}${threadBtn}<button type="button" class="p-icon-btn" data-copy-link aria-label="复制直达链接" title="复制直达链接">${ico('link')}</button><button class="p-close" id="clear" aria-label="收起">×</button></div></div>`
      + (isCollect && !isThread ? '<div class="p-site-status" hidden><span role="status"></span><button type="button" data-clear-collect-site>清除定位</button></div>' : '')
      + `<div class="p-body">${bodyHtml}</div>`;
  }

  return { init, doneCaption, renderSteps, renderCard, renderPinbar };
})();
