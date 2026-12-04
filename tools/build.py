"""将红绿灯玩家手册构建为模块化高性能静态站点（零外部依赖，支持本地与静态托管）。"""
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


def read_modes():
    names = {'entities': 'CODEX_ENTITIES', 'routes': 'SPEEDRUN_ROUTES', 'collectibles': 'COLLECTIBLES'}
    data = {name: json.loads((ROOT / 'data' / f'{name}.json').read_text(encoding='utf-8')) for name in names}
    terrain, marks, *_ = json.loads((ROOT / 'geography.js').read_text().removeprefix('const GEO=').strip().removesuffix(';'))
    quest_source = (ROOT / 'quests.js').read_text().split('const LINKS', 1)[0]
    quests = set(re.findall(r"^\s*\['([a-z0-9-]+)',", quest_source, re.M))

    def require(ok, message):
        if not ok:
            raise ValueError(f'玩法数据无效：{message}')

    def ids(rows):
        values = [row['id'] for row in rows]
        require(all(isinstance(v, str) and re.fullmatch('[a-z0-9-]+', v) for v in values), '编号格式错误')
        require(len(values) == len(set(values)), '存在重复编号')
        return set(values)

    def check_pin(pin, quest, label):
        require(str(pin) in marks and quest in quests, f'{label} 引用的地标或任务不存在')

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
        require(str(route['steps'][0]['pinId']) in marks and marks[str(route['steps'][0]['pinId'])][0] == route['region'], f"{route['id']} 起点地区不一致")
        for step in route['steps']:
            key = step['id']
            check_pin(step['pinId'], step['questId'], key)
            require(set(step.get('entities', [])) <= entities, f'{key} 图鉴引用不存在')
            require(all(ref['questId'] in quests for ref in step.get('prereqs', [])), f'{key} 前置任务不存在')
    groups = {}
    for item in data['collectibles']:
        key = item['id']
        check_pin(item['pinId'], item['questId'], key)
        require(marks[str(item['pinId'])][0] == item['region'], f'{key} 地标与地区不一致')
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
