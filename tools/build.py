"""将红绿灯玩家手册构建为模块化高性能静态站点（零外部依赖，支持本地与静态托管）。"""
from argparse import ArgumentParser, ArgumentTypeError
import hashlib
from html import escape
import json
import re
from pathlib import Path
import shutil
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'


def checked_output(path: Path) -> Path:
    # 仅写入真实的构建路径，不沿旧部署留下的文件或目录链接读写目标。
    current = DIST
    if current.is_symlink():
        raise ValueError('构建输出是符号链接：dist')
    for part in path.relative_to(DIST).parts:
        current = current / part
        if current.is_symlink():
            raise ValueError(f'构建输出是符号链接：{current.relative_to(ROOT)}')
    return path


def copy_file(src: Path, dst: Path) -> None:
    checked_output(dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def require(ok, message):
    if not ok:
        raise ValueError(f'玩法数据无效：{message}')


QUEST_RELATION_ROLES = {'prereq', 'material', 'optional', 'ending', 'story'}
GUARDRAIL_KINDS = {'deadline', 'order', 'choice', 'prep'}
QUEST_DATA_KEYS = ('quests', 'links', 'scenes', 'details', 'mainChapters', 'threadGroups', 'checkpoints', 'guardrails', 'prereqRules')


def load_json_data(path: Path, label: str):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except json.JSONDecodeError as error:
        raise ValueError(f'玩法数据无效：{label} 不是有效的 JSON（{error.msg}）') from error


def read_quest_data(path: Path) -> dict:
    raw = load_json_data(path, 'data/quests.json')
    require(isinstance(raw, dict), 'data/quests.json 必须是 JSON 对象')
    for key in QUEST_DATA_KEYS:
        require(key in raw, f'data/quests.json 缺少 {key}')
    return raw


def require_quest_pin(marks, quest, pin, label):
    require(type(pin) is int and str(pin) in marks, f'任务 {quest} {label}：地标编号 {pin!r} 不存在或无效')


def read_quest_pins(rows, marks):
    require(isinstance(rows, list) and rows, 'QUESTS 必须包含任务')
    pins_by_quest = {}
    for row in rows:
        require(isinstance(row, list) and len(row) >= 7, f'任务记录格式错误：{row!r}')
        quest, name = row[:2]
        require(isinstance(quest, str) and re.fullmatch('[a-z0-9-]+', quest), f'任务 {name} 编号 {quest!r} 无效')
        require(quest not in pins_by_quest, f'任务 {name} 编号 {quest} 重复')
        pins = row[6]
        require(isinstance(pins, list) and pins, f'任务 {quest}（{name}）缺少主地标编号')
        for index, entry in enumerate(pins):
            require(isinstance(entry, list) and len(entry) == 2, f'任务 {quest} 地标记录格式错误：{entry!r}')
            pin, label = entry
            kind = '主地标' if index == 0 else '相关地点'
            require_quest_pin(marks, f'{quest}（{name}）', pin, f'{kind}「{label}」')
        pins_by_quest[quest] = {pin for pin, _ in pins}
    return pins_by_quest


def validate_quest_cards(details, quests, marks):
    require(isinstance(details, dict), 'QUEST_DETAILS 必须是按任务编号分组的对象')
    for quest, card in details.items():
        require(quest in quests and isinstance(card, dict), f'任务 {quest} 的任务卡无效')
        for key, label, name_index, pin_index in [('loot', '道具与线索', 1, 3), ('npcs', '相关人物', 0, 2)]:
            entries = card.get(key, [])
            require(isinstance(entries, list), f'任务 {quest} 的{label}必须是列表')
            for entry in entries:
                require(isinstance(entry, list) and len(entry) > pin_index, f'任务 {quest} 的{label}记录格式错误：{entry!r}')
                pin = entry[pin_index]
                if pin is not None:  # 未确认地点的任务卡条目不显示定位按钮。
                    require_quest_pin(marks, quest, pin, f'{label}「{entry[name_index]}」')


def read_quest_links(links, quests):
    require(isinstance(links, list), 'LINKS 必须是任务关系列表')
    pairs = set()
    for edge in links:
        require(isinstance(edge, list) and len(edge) >= 2, f'任务关系格式错误：{edge!r}')
        from_id, to_id = edge[:2]
        label = f'任务关系 {from_id!r} → {to_id!r}'
        require(all(isinstance(quest, str) and quest in quests for quest in (from_id, to_id)), f'{label} 引用的任务不存在')
        require(len(edge) == 6, f'{label} 缺少关系类型或记录格式错误')
        role = edge[5]
        require(isinstance(role, str) and role in QUEST_RELATION_ROLES, f'{label} 的关系类型 {role!r} 无效')
        pairs.add((from_id, to_id))
    return pairs


def validate_thread_groups(groups, links):
    require(isinstance(groups, list), 'THREAD_GROUPS 必须是脉络分组列表')
    valid = {f'{start}:{end}' for start, end in links}
    ids = {'chapters'}  # 主线分组由章节关系自动生成。
    for group in groups:
        require(isinstance(group, list) and len(group) == 3, f'脉络分组格式错误：{group!r}')
        key, title, refs = group
        require(isinstance(key, str) and re.fullmatch('[a-z0-9-]+', key) and key not in ids,
                f'脉络「{title}」分组编号无效或重复：{key!r}')
        ids.add(key)
        require(isinstance(refs, list) and refs, f'脉络「{title}」缺少关系')
        for ref in refs:
            require(isinstance(ref, str) and ref in valid, f'脉络「{title}」引用的有向关系不存在：{ref!r}')


def validate_quest_scenes(scenes, pins_by_quest, marks, linked_pairs):
    require(isinstance(scenes, dict), 'SCENES 必须是按任务关系分组的对象')
    for relation, pin in scenes.items():
        from_id, _, to_id = relation.partition(':')
        label = f'任务关系 {relation!r} 的地标编号 {pin!r}'
        require((from_id, to_id) in linked_pairs or (to_id, from_id) in linked_pairs, f'{label} 没有对应的任务关系')
        require_quest_pin(marks, to_id, pin, f'与 {from_id} 的关系地点')
        require(pin in pins_by_quest[to_id], f'{label} 不在任务 {to_id} 的地点列表')


def validate_checkpoints(checkpoints, rows) -> None:
    require(isinstance(checkpoints, list) and checkpoints, 'CHECKPOINTS 必须是非空的关口列表')
    kinds = {row[0]: row[2] for row in rows}
    ids, owners = set(), {}
    for gate in checkpoints:
        require(isinstance(gate, dict), f'关口记录格式错误：{gate!r}')
        key = gate.get('id')
        require(isinstance(key, str) and re.fullmatch('[a-z0-9-]+', key) and key not in ids,
                f'关口编号无效或重复：{key!r}')
        ids.add(key)
        for field in ('title', 'short', 'desc', 'safeTitle', 'safeDesc'):
            require(isinstance(gate.get(field), str) and gate[field].strip(), f'关口 {key} 缺少 {field}')
        anchor = gate.get('anchorQuest')
        require(kinds.get(anchor) == '主线', f'关口 {key} 的锚点 {anchor!r} 不是已知主线任务')
        members = gate.get('quests')
        require(isinstance(members, list) and members, f'关口 {key} 缺少任务')
        for quest in members:
            require(isinstance(quest, str) and quest in kinds, f'关口 {key} 引用的任务不存在：{quest!r}')
            require(quest not in owners, f'任务 {quest} 同时属于关口 {owners.get(quest)} 和 {key}')
            owners[quest] = key


def validate_guardrails(guardrails, rows, checkpoints, terrain) -> None:
    require(isinstance(guardrails, list) and guardrails, 'GUARDRAILS 必须是非空的防错过红线列表')
    quests = {row[0] for row in rows}
    ids = set()
    max_phase = len(checkpoints) - 1
    for item in guardrails:
        require(isinstance(item, dict), f'防错过红线记录格式错误：{item!r}')
        key = item.get('id')
        require(isinstance(key, str) and re.fullmatch('[a-z0-9-]+', key) and key not in ids,
                f'防错过红线编号无效或重复：{key!r}')
        ids.add(key)
        phase = item.get('phase')
        require(type(phase) is int and 0 <= phase <= max_phase, f'防错过红线 {key} 的阶段 {phase!r} 越界')
        require(item.get('kind') in GUARDRAIL_KINDS, f'防错过红线 {key} 的类型无效：{item.get("kind")!r}')
        quest = item.get('questId')
        require(isinstance(quest, str) and quest in quests, f'防错过红线 {key} 引用的任务不存在：{quest!r}')
        region = item.get('region')
        require(type(region) is int and str(region) in terrain, f'防错过红线 {key} 引用的地区无效：{region!r}')
        for field in ('when', 'rule', 'risk'):
            require(isinstance(item.get(field), str) and item[field].strip(), f'防错过红线 {key} 缺少 {field}')


def validate_prereq_rules(rules, rows, links, chapters, terrain, marks) -> None:
    require(isinstance(rules, dict), 'PREREQ_RULES 必须是对象')
    quests = {row[0] for row in rows}
    prereq_link_keys = {f'{edge[0]}:{edge[1]}' for edge in links if edge[5] == 'prereq'}

    excluded = rules.get('excludedLinks')
    require(isinstance(excluded, list), 'PREREQ_RULES.excludedLinks 必须是列表')
    excluded_set = set()
    for ref in excluded:
        require(isinstance(ref, str) and ref in prereq_link_keys,
                f'PREREQ_RULES.excludedLinks 引用了不存在的 prereq 任务关系：{ref!r}')
        require(ref not in excluded_set, f'PREREQ_RULES.excludedLinks 重复：{ref!r}')
        excluded_set.add(ref)

    extra = rules.get('extraStrict')
    require(isinstance(extra, list), 'PREREQ_RULES.extraStrict 必须是列表')
    extra_pairs = set()
    for pair in extra:
        require(isinstance(pair, list) and len(pair) == 2, f'PREREQ_RULES.extraStrict 记录格式错误：{pair!r}')
        src, dst = pair
        require(isinstance(src, str) and src in quests and isinstance(dst, str) and dst in quests and src != dst,
                f'PREREQ_RULES.extraStrict 引用的任务无效或自环：{src!r} → {dst!r}')
        require((src, dst) not in extra_pairs, f'PREREQ_RULES.extraStrict 重复：{src} → {dst}')
        extra_pairs.add((src, dst))

    region_entry = rules.get('regionEntry')
    require(isinstance(region_entry, dict), 'PREREQ_RULES.regionEntry 必须是对象')
    entry_map = {}
    for region_key, gate_quest in region_entry.items():
        require(isinstance(region_key, str) and region_key in terrain,
                f'PREREQ_RULES.regionEntry 引用的地区无效：{region_key!r}')
        require(isinstance(gate_quest, str) and gate_quest in quests,
                f'PREREQ_RULES.regionEntry 地区 {region_key} 的门禁任务无效：{gate_quest!r}')
        entry_map[int(region_key)] = gate_quest

    # 校验合并后的必经前置有向图严格无环（DAG）。
    direct = {qid: set() for qid in quests}
    for i in range(1, len(chapters)):
        direct[chapters[i]].add(chapters[i - 1])
    for edge in links:
        if edge[5] == 'prereq' and f'{edge[0]}:{edge[1]}' not in excluded_set and edge[0] != edge[1]:
            direct[edge[1]].add(edge[0])
    for src, dst in extra_pairs:
        direct[dst].add(src)
    for row in rows:
        qid = row[0]
        first_pin = row[6][0][0]
        region_id = marks[str(first_pin)][0]
        gate = entry_map.get(region_id)
        if gate and gate != qid:
            direct[qid].add(gate)

    state = {}
    stack = []

    def dfs(node: str) -> None:
        state[node] = 1
        stack.append(node)
        for nxt in sorted(direct[node]):
            st = state.get(nxt, 0)
            if st == 1:
                cycle = ' → '.join(stack[stack.index(nxt):] + [nxt])
                require(False, f'PREREQ_RULES 存在循环前置依赖：{cycle}')
            if st == 0:
                dfs(nxt)
        stack.pop()
        state[node] = 2

    for qid in sorted(quests):
        if state.get(qid, 0) == 0:
            dfs(qid)


def require_non_empty_str(obj, field, label):
    val = obj.get(field)
    require(isinstance(val, str) and val.strip(), f'{label} 缺少 {field}')


def validate_achievements(data, quests, checkpoints, collect_groups, terrain, quest_step_counts=None, speedrun_ids=None) -> None:
    require(isinstance(data, dict), 'data/achievements.json 必须是 JSON 对象')
    for key in ('summary', 'categories', 'items'):
        require(key in data, f'data/achievements.json 缺少 {key}')
    cp_ids = {cp['id'] for cp in checkpoints}
    step_counts = quest_step_counts or {}
    sr_ids = speedrun_ids or set()
    allowed_implies_keys = {'questIds', 'questSteps', 'collectGroups', 'speedrunIds'}

    summary = data['summary']
    require(isinstance(summary, dict), '成就 summary 必须是对象')
    for field in ('platformNote', 'difficulty', 'playthroughs', 'online'):
        require_non_empty_str(summary, field, '成就 summary')
    roadmap = summary.get('roadmap')
    require(isinstance(roadmap, list) and roadmap, '成就 summary.roadmap 必须是非空列表')
    for idx, step in enumerate(roadmap):
        require(isinstance(step, dict), f'成就路线第 {idx + 1} 项格式错误')
        require_non_empty_str(step, 'phase', f'成就路线第 {idx + 1} 项')
        require_non_empty_str(step, 'focus', f'成就路线第 {idx + 1} 项')
        cp_id = step.get('checkpointId')
        require(isinstance(cp_id, str) and cp_id in cp_ids, f'成就路线第 {idx + 1} 项引用的关口不存在：{cp_id!r}')

    categories = data['categories']
    require(isinstance(categories, list) and categories, '成就 categories 必须是非空列表')
    cat_ids = set()
    for cat in categories:
        require(isinstance(cat, dict), f'成就分类格式错误：{cat!r}')
        cid = cat.get('id')
        require(isinstance(cid, str) and re.fullmatch('[a-z0-9-]+', cid) and cid not in cat_ids,
                f'成就分类编号无效或重复：{cid!r}')
        cat_ids.add(cid)
        require_non_empty_str(cat, 'label', f'成就分类 {cid}')
    require('all' in cat_ids, '成就 categories 缺少 all')
    item_cats = cat_ids - {'all', 'missable'}

    items = data['items']
    require(isinstance(items, list) and items, '成就 items 必须是非空列表')
    seen_ids = set()
    seen_api = set()
    meta_count = 0
    for item in items:
        require(isinstance(item, dict), f'成就条目格式错误：{item!r}')
        aid = item.get('id')
        require(isinstance(aid, str) and re.fullmatch('[a-z0-9-]+', aid) and aid not in seen_ids,
                f'成就编号无效或重复：{aid!r}')
        seen_ids.add(aid)
        label = f'成就 {aid}'
        api_name = item.get('apiName')
        require(isinstance(api_name, str) and re.fullmatch(r'ACH_\d{3}', api_name) and api_name not in seen_api,
                f'{label} Steam API 编号无效或重复：{api_name!r}')
        seen_api.add(api_name)
        require('tier' not in item, f'{label} 不应包含旧版奖杯等级字段 tier')
        for field in ('name', 'enName', 'condition', 'guide', 'safeHint'):
            require_non_empty_str(item, field, label)
        require(item.get('category') in item_cats, f'{label} 分类无效：{item.get("category")!r}')
        require(isinstance(item.get('hidden'), bool), f'{label} hidden 必须是布尔值')
        require(isinstance(item.get('missable'), bool), f'{label} missable 必须是布尔值')
        auto_sync = item.get('autoSync')
        require(isinstance(auto_sync, bool), f'{label} autoSync 必须是布尔值')
        is_meta = item.get('isMeta', False)
        require(isinstance(is_meta, bool), f'{label} isMeta 必须是布尔值')
        if is_meta:
            meta_count += 1
        cp_id = item.get('checkpointId')
        require(cp_id is None or (isinstance(cp_id, str) and cp_id in cp_ids), f'{label} 引用的关口不存在：{cp_id!r}')
        region = item.get('region')
        require(region is None or (type(region) is int and str(region) in terrain), f'{label} 引用的地区无效：{region!r}')
        qids = item.get('questIds')
        require(isinstance(qids, list) and all(isinstance(q, str) and q in quests for q in qids),
                f'{label} 引用的任务列表无效：{qids!r}')
        cgroups = item.get('collectGroups')
        require(isinstance(cgroups, list) and all(isinstance(g, str) and g in collect_groups for g in cgroups),
                f'{label} 引用的收集组无效：{cgroups!r}')
        if auto_sync and not is_meta:
            require(bool(qids or cgroups), f'{label} 开启自动联动但缺少关联任务或收集组')
        if 'implies' in item and item['implies'] is not None:
            imp = item['implies']
            require(isinstance(imp, dict) and bool(imp), f'{label} implies 必须是非空对象')
            unknown = set(imp) - allowed_implies_keys
            require(not unknown, f'{label} implies 含未知字段：{sorted(unknown)!r}')
            has_any = False
            if 'questIds' in imp:
                iq = imp['questIds']
                require(isinstance(iq, list) and iq and len(iq) == len(set(iq))
                        and all(isinstance(q, str) and q in quests for q in iq),
                        f'{label} implies.questIds 无效或重复：{iq!r}')
                has_any = True
            if 'questSteps' in imp:
                ist = imp['questSteps']
                require(isinstance(ist, list) and ist and len(ist) == len(set(ist)),
                        f'{label} implies.questSteps 必须是非空且无重复列表：{ist!r}')
                for entry in ist:
                    require(isinstance(entry, str) and ':' in entry, f'{label} implies.questSteps 格式无效：{entry!r}')
                    qid, raw_idx = entry.split(':', 1)
                    require(qid in step_counts and raw_idx.isdigit(), f'{label} implies.questSteps 引用无效：{entry!r}')
                    idx = int(raw_idx)
                    require(0 <= idx < step_counts[qid], f'{label} implies.questSteps 下标越界：{entry!r}')
                has_any = True
            if 'collectGroups' in imp:
                icg = imp['collectGroups']
                require(isinstance(icg, list) and icg and len(icg) == len(set(icg))
                        and all(isinstance(g, str) and g in collect_groups for g in icg),
                        f'{label} implies.collectGroups 无效或重复：{icg!r}')
                has_any = True
            if 'speedrunIds' in imp:
                isr = imp['speedrunIds']
                require(isinstance(isr, list) and isr and len(isr) == len(set(isr))
                        and all(isinstance(s, str) and s in sr_ids for s in isr),
                        f'{label} implies.speedrunIds 无效或重复：{isr!r}')
                has_any = True
            require(has_any, f'{label} implies 至少需要一项推导目标')
    require(meta_count == 1, f'成就列表必须且只能有 1 项全成就总目标（isMeta=true），当前为 {meta_count}')


def validate_builds(data, quests, marks, terrain) -> None:
    require(isinstance(data, dict), 'data/builds.json 必须是 JSON 对象')
    for key in ('overview', 'tags', 'builds', 'arsenal'):
        require(key in data, f'data/builds.json 缺少 {key}')

    overview = data['overview']
    require(isinstance(overview, dict), '流派 overview 必须是对象')
    require_non_empty_str(overview, 'headline', '流派 overview')
    require_non_empty_str(overview, 'intro', '流派 overview')
    pillars = overview.get('pillars')
    require(isinstance(pillars, list) and pillars, '流派 overview.pillars 必须是非空列表')
    pillar_ids = set()
    for p in pillars:
        require(isinstance(p, dict), f'流派机制卡片格式错误：{p!r}')
        pid = p.get('id')
        require(isinstance(pid, str) and re.fullmatch('[a-z0-9-]+', pid) and pid not in pillar_ids,
                f'流派机制编号无效或重复：{pid!r}')
        pillar_ids.add(pid)
        for field in ('title', 'summary', 'tip'):
            require_non_empty_str(p, field, f'流派机制 {pid}')

    tags = data['tags']
    require(isinstance(tags, list) and tags, '流派 tags 必须是非空列表')
    tag_ids = set()
    for tag in tags:
        require(isinstance(tag, dict), f'流派标签格式错误：{tag!r}')
        tid = tag.get('id')
        require(isinstance(tid, str) and re.fullmatch('[a-z0-9-]+', tid) and tid not in tag_ids,
                f'流派标签编号无效或重复：{tid!r}')
        tag_ids.add(tid)
        require_non_empty_str(tag, 'label', f'流派标签 {tid}')
    build_tags = tag_ids - {'all'}

    builds = data['builds']
    require(isinstance(builds, list) and builds, '流派 builds 必须是非空列表')
    seen_builds = set()
    for bd in builds:
        require(isinstance(bd, dict), f'流派配置格式错误：{bd!r}')
        bid = bd.get('id')
        require(isinstance(bid, str) and re.fullmatch('[a-z0-9-]+', bid) and bid not in seen_builds,
                f'流派编号无效或重复：{bid!r}')
        seen_builds.add(bid)
        label = f'流派 {bid}'
        for field in ('name', 'subtitle', 'stage', 'difficulty', 'gear', 'core', 'pros', 'cons'):
            require_non_empty_str(bd, field, label)
        btags = bd.get('tags')
        require(isinstance(btags, list) and btags and all(isinstance(t, str) and t in build_tags for t in btags),
                f'{label} 标签无效：{btags!r}')
        for list_field in ('weapons', 'arms', 'loop'):
            vals = bd.get(list_field)
            require(isinstance(vals, list) and vals and all(isinstance(v, str) and v.strip() for v in vals),
                    f'{label} 缺少有效的 {list_field}')
        qids = bd.get('questIds')
        require(isinstance(qids, list) and all(isinstance(q, str) and q in quests for q in qids),
                f'{label} 引用的任务无效：{qids!r}')

    arsenal = data['arsenal']
    require(isinstance(arsenal, list) and arsenal, '流派 arsenal 必须是非空列表')
    seen_ar = set()
    for item in arsenal:
        require(isinstance(item, dict), f'武装速查格式错误：{item!r}')
        aid = item.get('id')
        require(isinstance(aid, str) and re.fullmatch('[a-z0-9-]+', aid) and aid not in seen_ar,
                f'武装编号无效或重复：{aid!r}')
        seen_ar.add(aid)
        label = f'武装 {aid}'
        for field in ('name', 'slot', 'style', 'obtain', 'note'):
            require_non_empty_str(item, field, label)
        region = item.get('region')
        require(region is None or (type(region) is int and str(region) in terrain), f'{label} 引用的地区无效：{region!r}')
        qid = item.get('questId')
        require(qid is None or (isinstance(qid, str) and qid in quests), f'{label} 引用的任务不存在：{qid!r}')
        pin = item.get('pinId')
        if pin is not None:
            require(type(pin) is int and str(pin) in marks, f'{label} 地标编号 {pin!r} 不存在或无效')
            if region is not None:
                require(marks[str(pin)][0] == region, f'{label} 地标编号 {pin} 所在地区与标注地区 {region} 不一致')


def validate_lore(data, quests, marks, terrain) -> None:
    require(isinstance(data, dict), 'data/lore.json 必须是 JSON 对象')
    for key in ('overview', 'categories', 'entries'):
        require(key in data, f'data/lore.json 缺少 {key}')

    overview = data['overview']
    require(isinstance(overview, dict), '资料库 overview 必须是对象')
    for field in ('title', 'subtitle', 'note'):
        require_non_empty_str(overview, field, '资料库 overview')

    categories = data['categories']
    require(isinstance(categories, list) and categories, '资料库 categories 必须是非空列表')
    cat_ids = set()
    for cat in categories:
        require(isinstance(cat, dict), f'资料库分类格式错误：{cat!r}')
        cid = cat.get('id')
        require(isinstance(cid, str) and re.fullmatch('[a-z0-9-]+', cid) and cid not in cat_ids,
                f'资料库分类编号无效或重复：{cid!r}')
        cat_ids.add(cid)
        for field in ('name', 'short', 'desc'):
            require_non_empty_str(cat, field, f'资料库分类 {cid}')

    entries = data['entries']
    require(isinstance(entries, list) and entries, '资料库 entries 必须是非空列表')
    entry_ids = set()
    for entry in entries:
        require(isinstance(entry, dict), f'资料库词条格式错误：{entry!r}')
        eid = entry.get('id')
        require(isinstance(eid, str) and re.fullmatch('[a-z0-9-]+', eid) and eid not in entry_ids,
                f'资料库词条编号无效或重复：{eid!r}')
        entry_ids.add(eid)

    for entry in entries:
        eid = entry['id']
        label = f'资料库词条 {eid}'
        require(entry.get('category') in cat_ids, f'{label} 分类无效：{entry.get("category")!r}')
        for field in ('title', 'subtitle', 'format', 'sourceNote', 'summary', 'excerpt'):
            require_non_empty_str(entry, field, label)
        sl = entry.get('spoilerLevel')
        require(type(sl) is int and sl in (0, 1, 2), f'{label} spoilerLevel 无效：{sl!r}')
        region = entry.get('region')
        require(region is None or (type(region) is int and str(region) in terrain), f'{label} 引用的地区无效：{region!r}')
        qid = entry.get('questId')
        require(qid is None or (isinstance(qid, str) and qid in quests), f'{label} 引用的任务不存在：{qid!r}')
        pin = entry.get('pinId')
        if pin is not None:
            require(type(pin) is int and str(pin) in marks, f'{label} 地标编号 {pin!r} 不存在或无效')
            if region is not None:
                require(marks[str(pin)][0] == region, f'{label} 地标编号 {pin} 所在地区与标注地区 {region} 不一致')
        sections = entry.get('sections')
        require(isinstance(sections, list) and sections, f'{label} 缺少正文分段 sections')
        for idx, sec in enumerate(sections):
            require(isinstance(sec, dict), f'{label} 第 {idx + 1} 节格式错误')
            require_non_empty_str(sec, 'heading', f'{label} 第 {idx + 1} 节')
            paras = sec.get('paragraphs')
            require(isinstance(paras, list) and paras and all(isinstance(p, str) and p.strip() for p in paras),
                    f'{label} 第 {idx + 1} 节缺少有效段落')
        if 'documents' in entry and entry['documents'] is not None:
            docs = entry['documents']
            require(isinstance(docs, list) and docs, f'{label} documents 必须是非空列表')
            for idx, doc in enumerate(docs):
                dlabel = f'{label} 原文第 {idx + 1} 篇'
                require(isinstance(doc, dict), f'{dlabel}格式错误')
                require_non_empty_str(doc, 'title', dlabel)
                dparas = doc.get('paragraphs')
                require(isinstance(dparas, list) and dparas and all(isinstance(p, str) and p.strip() for p in dparas),
                        f'{dlabel}缺少有效段落')
                if 'signature' in doc and doc['signature'] is not None:
                    require(isinstance(doc['signature'], str), f'{dlabel} signature 必须是字符串')
                if 'location' in doc and doc['location'] is not None:
                    require(isinstance(doc['location'], str), f'{dlabel} location 必须是字符串')
                if 'centered' in doc and doc['centered'] is not None:
                    require(isinstance(doc['centered'], bool), f'{dlabel} centered 必须是布尔值')
        if 'memories' in entry and entry['memories'] is not None:
            mems = entry['memories']
            require(isinstance(mems, list) and mems, f'{label} memories 必须是非空列表')
            for idx, mem in enumerate(mems):
                mlabel = f'{label} 记忆之花第 {idx + 1} 朵'
                require(isinstance(mem, dict), f'{mlabel}格式错误')
                require_non_empty_str(mem, 'name', mlabel)
                petals = mem.get('petals')
                require(type(petals) is int and petals >= 1, f'{mlabel} petals 必须是正整数')
                require_non_empty_str(mem, 'bonus', mlabel)
                require_non_empty_str(mem, 'description', mlabel)
                segs = mem.get('segments')
                require(isinstance(segs, list), f'{mlabel} segments 必须是列表')
                for sidx, seg in enumerate(segs):
                    slabel = f'{mlabel} 第 {sidx + 1} 瓣'
                    require(isinstance(seg, dict), f'{slabel}格式错误')
                    require_non_empty_str(seg, 'title', slabel)
                    lines = seg.get('lines')
                    require(isinstance(lines, list) and lines, f'{slabel}缺少有效台词 lines')
                    for lidx, ln in enumerate(lines):
                        require(isinstance(ln, dict), f'{slabel} 第 {lidx + 1} 句格式错误')
                        require(isinstance(ln.get('speaker'), str), f'{slabel} 第 {lidx + 1} 句 speaker 必须是字符串')
                        require_non_empty_str(ln, 'text', f'{slabel} 第 {lidx + 1} 句')
        related = entry.get('related')
        require(isinstance(related, list), f'{label} related 必须是列表')
        for rel in related:
            require(isinstance(rel, str) and rel in entry_ids and rel != eid, f'{label} 关联词条无效：{rel!r}')
        tags = entry.get('tags')
        require(isinstance(tags, list) and tags and all(isinstance(t, str) and t.strip() for t in tags),
                f'{label} 缺少有效标签 tags')


def render_quests_script(quest_data: dict) -> str:
    chapters = quest_data['mainChapters']
    links = [list(edge) for edge in quest_data['links']]
    main_edges = [[chapters[i - 1], chapters[i], 'main', '', '主线章节顺序'] for i in range(1, len(chapters))]
    links.extend(main_edges)
    thread_groups = [['chapters', '主线章节', [f'{a}:{b}' for a, b, *_ in main_edges]]] + list(quest_data['threadGroups'])

    def dump(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))

    return (
        f'const QUESTS={dump(quest_data["quests"])};\n'
        f'const LINKS={dump(links)};\n'
        f'const SCENES={dump(quest_data["scenes"])};\n'
        f'const QUEST_DETAILS={dump(quest_data["details"])};\n'
        f'const MAIN_CHAPTERS={dump(chapters)};\n'
        f'const THREAD_GROUPS={dump(thread_groups)};\n'
        f'const CHECKPOINTS={dump(quest_data["checkpoints"])};\n'
        f'const GUARDRAILS={dump(quest_data["guardrails"])};\n'
        f'const PREREQ_RULES={dump(quest_data["prereqRules"])};\n'
    )


def read_modes():
    names = {'routes': 'SPEEDRUN_ROUTES', 'collectibles': 'COLLECTIBLES'}
    data = {name: load_json_data(ROOT / 'data' / f'{name}.json', f'data/{name}.json') for name in names}
    terrain, marks, *_ = json.loads((ROOT / 'geography.js').read_text(encoding='utf-8').removeprefix('const GEO=').strip().removesuffix(';'))
    quest_data = read_quest_data(ROOT / 'data' / 'quests.json')
    pins_by_quest = read_quest_pins(quest_data['quests'], marks)
    quests = set(pins_by_quest)
    validate_quest_cards(quest_data['details'], quests, marks)
    linked_pairs = read_quest_links(quest_data['links'], quests)
    chapters = quest_data['mainChapters']
    require(isinstance(chapters, list) and len(chapters) >= 2 and
            all(isinstance(q, str) and q in quests for q in chapters) and len(chapters) == len(set(chapters)),
            '主线脉络的章节顺序含无效或重复的任务编号')
    linked_pairs.update(zip(chapters, chapters[1:]))
    validate_thread_groups(quest_data['threadGroups'], linked_pairs)
    validate_quest_scenes(quest_data['scenes'], pins_by_quest, marks, linked_pairs)
    validate_checkpoints(quest_data['checkpoints'], quest_data['quests'])
    validate_guardrails(quest_data['guardrails'], quest_data['quests'], quest_data['checkpoints'], terrain)
    validate_prereq_rules(quest_data['prereqRules'], quest_data['quests'], quest_data['links'], chapters, terrain, marks)

    def ids(rows):
        values = [row['id'] for row in rows]
        require(all(isinstance(v, str) and re.fullmatch('[a-z0-9-]+', v) for v in values), '编号格式错误')
        require(len(values) == len(set(values)), '存在重复编号')
        return set(values)

    def check_pin(pin, quest, label):
        require(quest in quests, f'{label} 地标编号 {pin!r} 引用的任务 {quest!r} 不存在')
        require_quest_pin(marks, quest, pin, label)

    ids(data['routes'])
    ids(data['collectibles'])
    speedrun_ids = ids([step for route in data['routes'] for step in route['steps']])
    for route in data['routes']:
        require(str(route['region']) in terrain and any(s['required'] for s in route['steps']), f"{route['id']} 缺少有效入口或必经步骤")
        start = route['steps'][0]
        for step in route['steps']:
            key = step['id']
            check_pin(step['pinId'], step['questId'], key)
            require(all(ref['questId'] in quests for ref in step.get('prereqs', [])), f'{key} 前置任务不存在')
        require(marks[str(start['pinId'])][0] == route['region'],
                f"{route['id']} 任务 {start['questId']} 地标编号 {start['pinId']} 起点地区不一致")
    groups = {}
    for item in data['collectibles']:
        key = item['id']
        check_pin(item['pinId'], item['questId'], key)
        require(marks[str(item['pinId'])][0] == item['region'],
                f"{key} 任务 {item['questId']} 地标编号 {item['pinId']} 与地区不一致")
        total, seen = groups.setdefault(item['group'], (item['groupTotal'], set()))
        require(total == item['groupTotal'] and item['pinId'] not in seen and len(seen) < total, f'{key} 收集组计数或地点重复')
        seen.add(item['pinId'])
    scripts = {name: f"const {key} = {json.dumps(data[name], ensure_ascii=False, separators=(',', ':'))};\n" for name, key in names.items()}
    scripts['quests'] = render_quests_script(quest_data)

    quest_step_counts = {
        row[0]: len([s for s in str(row[4]).split('|') if s.strip()])
        for row in quest_data['quests']
    }
    achievements_data = load_json_data(ROOT / 'data' / 'achievements.json', 'data/achievements.json')
    validate_achievements(
        achievements_data,
        quests,
        quest_data['checkpoints'],
        set(groups),
        terrain,
        quest_step_counts=quest_step_counts,
        speedrun_ids=speedrun_ids,
    )
    scripts['achievements'] = f"const ACHIEVEMENTS_DATA = {json.dumps(achievements_data, ensure_ascii=False, separators=(',', ':'))};\n"

    builds_data = load_json_data(ROOT / 'data' / 'builds.json', 'data/builds.json')
    validate_builds(builds_data, quests, marks, terrain)
    scripts['builds'] = f"const BUILDS_DATA = {json.dumps(builds_data, ensure_ascii=False, separators=(',', ':'))};\n"

    lore_data = load_json_data(ROOT / 'data' / 'lore.json', 'data/lore.json')
    validate_lore(lore_data, quests, marks, terrain)
    scripts['lore'] = f"const LORE_DATA = {json.dumps(lore_data, ensure_ascii=False, separators=(',', ':'))};\n"

    return scripts


def asset_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:8]


def site_base(value: str) -> str:
    try:
        url = urlsplit(value)
        valid_port = url.port != 0
    except ValueError as exc:
        raise ArgumentTypeError('站点地址无效，需使用完整的 HTTPS 地址') from exc
    if (url.scheme != 'https' or not url.hostname or url.username is not None or not valid_port
            or re.search(r'[\s\\?#\x00-\x1f\x7f]', value)):
        raise ArgumentTypeError('请使用完整的 HTTPS 站点地址，可含子目录，不能含账号、查询参数或片段')
    return value.rstrip('/') + '/'


def render_manifest(raw: str, dist: Path) -> str:
    manifest = json.loads(raw)
    for icon in manifest.get('icons', []):
        rel = icon.get('src', '').split('?', 1)[0]
        target = dist / rel
        if not rel or not target.is_file():
            raise ValueError(f'Web App 清单引用了不存在的图标文件：{rel!r}')
        icon['src'] = f'{rel}?v={asset_hash(target)}'
    return json.dumps(manifest, ensure_ascii=False, indent=2) + '\n'


def render_html(html: str, dist: Path, site_url: str) -> str:
    pattern = re.compile(
        r'((?:href|src)="|<meta property="og:image" content=")((?:styles|data|js|assets)/[^"?]+|manifest\.webmanifest)(")'
    )

    def replace(match: re.Match) -> str:
        prefix, rel, suffix = match.groups()
        target = dist / rel
        if not target.is_file():
            raise ValueError(f'入口 HTML 引用了不存在的产物文件：{rel}')
        base = site_url if prefix.startswith('<meta ') else ''
        return f'{prefix}{escape(base + rel)}?v={asset_hash(target)}{suffix}'

    html = pattern.sub(replace, html)
    if site_url:
        html = html.replace('</head>', f'  <meta property="og:url" content="{escape(site_url)}">\n</head>', 1)
    return html


def render_service_worker(dist: Path, precache_paths: list[str]) -> str:
    precache = ['./']
    digest = hashlib.sha256()
    digest.update((dist / 'index.html').read_bytes())
    for rel in precache_paths:
        target = dist / rel
        if not target.is_file():
            raise ValueError(f'离线缓存清单引用了不存在的产物文件：{rel}')
        h = asset_hash(target)
        digest.update(f'{rel}:{h}\n'.encode('utf-8'))
        precache.append(f'./{rel}?v={h}')
    version = digest.hexdigest()[:12]
    items_json = json.dumps(precache, ensure_ascii=False, indent=2)
    return (
        '/* 离线缓存与版本更新服务（由 tools/build.py 自动生成，请勿手改） */\n'
        "'use strict';\n"
        f"const CACHE_NAME = 'pbz-companion-{version}';\n"
        f'const PRECACHE = {items_json};\n\n'
        "self.addEventListener('install', event => {\n"
        '  event.waitUntil(\n'
        '    caches.open(CACHE_NAME)\n'
        '      .then(cache => cache.addAll(PRECACHE))\n'
        '      .then(() => self.skipWaiting())\n'
        '  );\n'
        '});\n\n'
        "self.addEventListener('activate', event => {\n"
        '  event.waitUntil(\n'
        '    caches.keys()\n'
        '      .then(keys => Promise.all(\n'
        "        keys.filter(key => key.startsWith('pbz-companion-') && key !== CACHE_NAME)\n"
        '          .map(key => caches.delete(key))\n'
        '      ))\n'
        '      .then(() => self.clients.claim())\n'
        '  );\n'
        '});\n\n'
        "self.addEventListener('fetch', event => {\n"
        '  const req = event.request;\n'
        "  if (req.method !== 'GET') return;\n"
        '  const url = new URL(req.url);\n'
        '  if (url.origin !== self.location.origin) return;\n'
        "  if (url.pathname.endsWith('/sw.js')) return;\n"
        '  const rootUrl = new URL(\'./\', self.registration.scope);\n'
        "  if (url.pathname.startsWith('/api/') || url.pathname.startsWith(rootUrl.pathname + 'api/')) return;\n"
        "  if (req.mode === 'navigate') {\n"
        "    const isAppDoc = url.pathname === rootUrl.pathname || url.pathname === rootUrl.pathname + 'index.html';\n"
        '    if (!isAppDoc) return;\n'
        '    event.respondWith(\n'
        '      fetch(req).then(res => {\n'
        "        const ct = (res && res.headers && res.headers.get('content-type')) || '';\n"
        "        if (res && res.ok && !res.redirected && ct.includes('text/html')) {\n"
        '          const copy = res.clone();\n'
        '          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(rootUrl, copy)).catch(() => {}));\n'
        '        }\n'
        '        return res;\n'
        '      }).catch(() => caches.match(rootUrl))\n'
        '    );\n'
        '    return;\n'
        '  }\n'
        '  event.respondWith(\n'
        '    caches.match(req).then(cached => {\n'
        '      if (cached) return cached;\n'
        '      return fetch(req).then(res => {\n'
        "        if (res && res.ok && res.type === 'basic') {\n"
        '          const copy = res.clone();\n'
        '          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {}));\n'
        '        }\n'
        '        return res;\n'
        '      });\n'
        '    })\n'
        '  );\n'
        '});\n'
    )


def clean_retired_assets(dist: Path) -> None:
    # 只删除本项目曾经生成的文件。保留手动添加的内容，不跟随目录链接。
    def unlink_file(path):
        checked_output(path.parent)
        if path.is_symlink() or path.is_file():
            path.unlink()

    for name in ('js/codex.js', 'data/entities.js', 'assets/brand-mark.svg'):
        unlink_file(dist / name)
    directory = dist / 'assets' / 'codex'
    if directory.is_symlink() or not directory.is_dir():
        return
    for stem in ('item-huxingzhenzhi', 'item-kaiguangyupei', 'item-qingsheyaoji',
                 'npc-huangui', 'npc-xiexiaorong', 'npc-yuer', 'npc-zhang',
                 'wpn-chase-sickle', 'wpn-limb-saw', 'wpn-pipa', 'wpn-wushan', 'wpn-yueleihuadeng'):
        unlink_file(directory / f'{stem}.svg')
    if not any(directory.iterdir()):
        directory.rmdir()


def build(site_url: str = '') -> None:
    modes = read_modes()
    DIST.mkdir(parents=True, exist_ok=True)
    copy_file(ROOT / 'LICENSE', DIST / 'LICENSE')
    copy_file(ROOT / '_headers', DIST / '_headers')

    # 分层样式
    copy_file(ROOT / 'style.css', DIST / 'styles' / 'base.css')
    copy_file(ROOT / 'map.css', DIST / 'styles' / 'map.css')
    copy_file(ROOT / 'modes.css', DIST / 'styles' / 'modes.css')
    copy_file(ROOT / 'compendium.css', DIST / 'styles' / 'compendium.css')

    # 模块化数据（quests/routes/collectibles/achievements/builds/lore 均由 data/*.json 校验编译）
    copy_file(ROOT / 'geography.js', DIST / 'data' / 'geography.js')
    for name, script in modes.items():
        checked_output(DIST / 'data' / f'{name}.js').write_text(script, encoding='utf-8')

    # 模块化脚本
    for name in ('progress.js', 'qrcodegen.js', 'steam.js', 'layout.js', 'thread.js', 'popup.js', 'modes.js', 'search.js', 'overview.js', 'compendium.js'):
        copy_file(ROOT / 'js' / name, DIST / 'js' / name)
    copy_file(ROOT / 'app.js', DIST / 'js' / 'app.js')

    for name in ('logo.webp', 'favicon.png', 'og-image.jpg', 'aries-avatar.webp'):
        asset = Path('assets') / name
        copy_file(ROOT / asset, DIST / asset)

    manifest_raw = (ROOT / 'manifest.webmanifest').read_text(encoding='utf-8')
    checked_output(DIST / 'manifest.webmanifest').write_text(render_manifest(manifest_raw, DIST), encoding='utf-8')

    # 入口 HTML 附加静态资源内容哈希，防止跨版本缓存混搭。
    shell_html = (ROOT / 'shell.html').read_text(encoding='utf-8')
    checked_output(DIST / 'index.html').write_text(render_html(shell_html, DIST, site_url), encoding='utf-8')

    precache_paths = [
        'manifest.webmanifest',
        'styles/base.css',
        'styles/map.css',
        'styles/modes.css',
        'styles/compendium.css',
        'data/geography.js',
        'data/quests.js',
        'data/routes.js',
        'data/collectibles.js',
        'data/achievements.js',
        'data/builds.js',
        'data/lore.js',
        'js/progress.js',
        'js/qrcodegen.js',
        'js/steam.js',
        'js/layout.js',
        'js/thread.js',
        'js/popup.js',
        'js/modes.js',
        'js/search.js',
        'js/overview.js',
        'js/compendium.js',
        'js/app.js',
        'assets/logo.webp',
        'assets/favicon.png',
        'assets/aries-avatar.webp',
    ]
    checked_output(DIST / 'sw.js').write_text(render_service_worker(DIST, precache_paths), encoding='utf-8')

    clean_retired_assets(DIST)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--site-url', type=site_base, default=None,
                        help='部署后的完整 HTTPS 地址，用于生成分享链接和图片地址')
    build(parser.parse_args().site_url or '')
