"""将红绿灯玩家手册构建为模块化高性能静态站点（零外部依赖，支持本地与静态托管）。"""
import ast
import hashlib
import json
import re
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def require(ok, message):
    if not ok:
        raise ValueError(f'玩法数据无效：{message}')


# 只读取 quests.js 的数据字面量，不执行 JavaScript，也不需要 Node。
QUEST_LITERAL_TOKEN = re.compile(
    r'''(?P<string>'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")'''
    r'|(?P<comment>//[^\n]*|/\*[\s\S]*?\*/)'
    r'|(?P<key>[A-Za-z_$][\w$]*(?=\s*:))|(?P<end>;)',
)
QUEST_LITERAL_COMMA = re.compile(r'("(?:\\.|[^"\\])*")|,\s*(?=[}\]])')
QUEST_RELATION_ROLES = {'prereq', 'material', 'optional', 'ending', 'story'}


def read_quest_literal(source, name):
    declaration = re.search(rf'^\s*const\s+{name}\s*=\s*', source, re.M)
    require(declaration, f'quests.js 缺少 {name}')
    parts, pos = [], declaration.end()
    for token in QUEST_LITERAL_TOKEN.finditer(source, pos):
        parts.append(source[pos:token.start()])
        pos = token.end()
        kind = token.lastgroup
        try:
            if kind == 'end':
                literal = QUEST_LITERAL_COMMA.sub(r'\1', ''.join(parts))
                return json.loads(literal)
            if kind == 'string':
                parts.append(json.dumps(ast.literal_eval(token[0])))
            elif kind == 'key':
                parts.append(json.dumps(token[0]))
            else:  # 分开注释两侧的标记，避免无效数据被拼成一个有效字面量。
                parts.append(' ')
        except (SyntaxError, ValueError) as error:
            raise ValueError(f'玩法数据无效：quests.js 的 {name} 不是有效的数据字面量') from error
    raise ValueError(f'玩法数据无效：quests.js 的 {name} 缺少结束分号')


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
        pairs.add(frozenset((from_id, to_id)))
    return pairs


def validate_quest_scenes(scenes, pins_by_quest, marks, linked_pairs):
    require(isinstance(scenes, dict), 'SCENES 必须是按任务关系分组的对象')
    for relation, pin in scenes.items():
        from_id, _, to_id = relation.partition(':')
        label = f'任务关系 {relation!r} 的地标编号 {pin!r}'
        require(frozenset((from_id, to_id)) in linked_pairs, f'{label} 没有对应的任务关系')
        require_quest_pin(marks, to_id, pin, f'与 {from_id} 的关系地点')
        require(pin in pins_by_quest[to_id], f'{label} 不在任务 {to_id} 的地点列表')


def read_modes():
    names = {'entities': 'CODEX_ENTITIES', 'routes': 'SPEEDRUN_ROUTES', 'collectibles': 'COLLECTIBLES'}
    data = {name: json.loads((ROOT / 'data' / f'{name}.json').read_text(encoding='utf-8')) for name in names}
    terrain, marks, *_ = json.loads((ROOT / 'geography.js').read_text(encoding='utf-8').removeprefix('const GEO=').strip().removesuffix(';'))
    quest_source = (ROOT / 'quests.js').read_text(encoding='utf-8')
    pins_by_quest = read_quest_pins(read_quest_literal(quest_source, 'QUESTS'), marks)
    quests = set(pins_by_quest)
    validate_quest_cards(read_quest_literal(quest_source, 'QUEST_DETAILS'), quests, marks)
    linked_pairs = read_quest_links(read_quest_literal(quest_source, 'LINKS'), quests)
    validate_quest_scenes(read_quest_literal(quest_source, 'SCENES'), pins_by_quest, marks, linked_pairs)

    def ids(rows):
        values = [row['id'] for row in rows]
        require(all(isinstance(v, str) and re.fullmatch('[a-z0-9-]+', v) for v in values), '编号格式错误')
        require(len(values) == len(set(values)), '存在重复编号')
        return set(values)

    def check_pin(pin, quest, label):
        require(quest in quests, f'{label} 地标编号 {pin!r} 引用的任务 {quest!r} 不存在')
        require_quest_pin(marks, quest, pin, label)

    entities = ids(data['entities'])
    ids(data['routes'])
    ids(data['collectibles'])
    ids([step for route in data['routes'] for step in route['steps']])
    for entry in data['entities']:
        key = entry['id']
        require(set(entry['quests']) <= quests and set(entry['related']) <= entities, f'{key} 关联不存在')
        require(entry['art'] == f'assets/codex/{key}.svg' and (ROOT / entry['art']).is_file(), f'{key} 缺少图像')
        for pin, _, quest in entry['pins']:
            check_pin(pin, quest, key)
            require(quest in entry['quests'], f'{key} 点位任务不在关联列表')
    for route in data['routes']:
        require(str(route['region']) in terrain and any(s['required'] for s in route['steps']), f"{route['id']} 缺少有效入口或必经步骤")
        start = route['steps'][0]
        for step in route['steps']:
            key = step['id']
            check_pin(step['pinId'], step['questId'], key)
            require(set(step.get('entities', [])) <= entities, f'{key} 图鉴引用不存在')
            require(all(ref['questId'] in quests for ref in step.get('prereqs', [])), f'{key} 前置任务不存在')
        require(marks[str(start['pinId'])][0] == route['region'],
                f"{route['id']} 任务 {start['questId']} 地标编号 {start['pinId']} 起点地区不一致")
    groups = {}
    for item in data['collectibles']:
        key = item['id']
        check_pin(item['pinId'], item['questId'], key)
        require(marks[str(item['pinId'])][0] == item['region'],
                f"{key} 任务 {item['questId']} 地标编号 {item['pinId']} 与地区不一致")
        require('entityId' not in item or item['entityId'] in entities, f'{key} 图鉴引用不存在')
        total, seen = groups.setdefault(item['group'], (item['groupTotal'], set()))
        require(total == item['groupTotal'] and item['pinId'] not in seen and len(seen) < total, f'{key} 收集组计数或地点重复')
        seen.add(item['pinId'])
    return {name: f"const {key} = {json.dumps(data[name], ensure_ascii=False, separators=(',', ':'))};\n" for name, key in names.items()}


def asset_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:8]


def version_html(html: str, dist: Path) -> str:
    pattern = re.compile(r'((?:href|src)=")((?:styles|data|js)/[^"?]+)(")')

    def replace(match: re.Match) -> str:
        prefix, rel, suffix = match.groups()
        target = dist / rel
        if not target.is_file():
            raise ValueError(f'入口 HTML 引用了不存在的产物文件：{rel}')
        return f'{prefix}{rel}?v={asset_hash(target)}{suffix}'

    return pattern.sub(replace, html)


def build() -> None:
    modes = read_modes()
    DIST.mkdir(parents=True, exist_ok=True)

    # 分层样式
    copy_file(ROOT / 'style.css', DIST / 'styles' / 'base.css')
    copy_file(ROOT / 'map.css', DIST / 'styles' / 'map.css')
    copy_file(ROOT / 'modes.css', DIST / 'styles' / 'modes.css')

    # 模块化数据
    copy_file(ROOT / 'geography.js', DIST / 'data' / 'geography.js')
    copy_file(ROOT / 'quests.js', DIST / 'data' / 'quests.js')
    for name, script in modes.items():
        (DIST / 'data' / f'{name}.js').write_text(script, encoding='utf-8')

    # 模块化脚本
    copy_file(ROOT / 'js' / 'codex.js', DIST / 'js' / 'codex.js')
    copy_file(ROOT / 'js' / 'progress.js', DIST / 'js' / 'progress.js')
    copy_file(ROOT / 'js' / 'modes.js', DIST / 'js' / 'modes.js')
    copy_file(ROOT / 'app.js', DIST / 'js' / 'app.js')

    # 品牌标志与按需加载图鉴资源
    copy_file(ROOT / 'brand-mark.svg', DIST / 'assets' / 'brand-mark.svg')
    codex_dir = ROOT / 'assets' / 'codex'
    if codex_dir.exists():
        for asset in sorted(codex_dir.iterdir()):
            if asset.is_file():
                copy_file(asset, DIST / 'assets' / 'codex' / asset.name)

    # 入口 HTML（附加静态资源内容哈希，防止跨版本缓存混搭）
    shell_html = (ROOT / 'shell.html').read_text(encoding='utf-8')
    (DIST / 'index.html').write_text(version_html(shell_html, DIST), encoding='utf-8')


if __name__ == '__main__':
    build()
