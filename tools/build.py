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
QUEST_DATA_KEYS = ('quests', 'links', 'scenes', 'details', 'mainChapters', 'threadGroups', 'checkpoints', 'guardrails')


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
    ids([step for route in data['routes'] for step in route['steps']])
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

    # 模块化数据（quests/routes/collectibles 均由 data/*.json 校验编译）
    copy_file(ROOT / 'geography.js', DIST / 'data' / 'geography.js')
    for name, script in modes.items():
        checked_output(DIST / 'data' / f'{name}.js').write_text(script, encoding='utf-8')

    # 模块化脚本
    for name in ('progress.js', 'qrcodegen.js', 'layout.js', 'thread.js', 'popup.js', 'modes.js', 'search.js', 'overview.js'):
        copy_file(ROOT / 'js' / name, DIST / 'js' / name)
    copy_file(ROOT / 'app.js', DIST / 'js' / 'app.js')

    for name in ('logo.webp', 'favicon.png', 'og-image.jpg'):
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
        'data/geography.js',
        'data/quests.js',
        'data/routes.js',
        'data/collectibles.js',
        'js/progress.js',
        'js/qrcodegen.js',
        'js/layout.js',
        'js/thread.js',
        'js/popup.js',
        'js/modes.js',
        'js/search.js',
        'js/overview.js',
        'js/app.js',
        'assets/logo.webp',
        'assets/favicon.png',
    ]
    checked_output(DIST / 'sw.js').write_text(render_service_worker(DIST, precache_paths), encoding='utf-8')

    clean_retired_assets(DIST)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--site-url', type=site_base, default=None,
                        help='部署后的完整 HTTPS 地址，用于生成分享链接和图片地址')
    build(parser.parse_args().site_url or '')
