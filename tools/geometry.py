"""从公开参考瓦片提取亮度边缘。从同一投影换算地标，不拼接原始游戏美术。"""
import json
import math
import pathlib
import runpy
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter, distance_transform_edt
from skimage.measure import approximate_polygon, find_contours

ROOT = pathlib.Path(__file__).resolve().parents[1]


def trace(image: np.ndarray, level: int, sigma: float) -> str:
    lines = []
    for curve in find_contours(gaussian_filter(image, sigma), level):
        if len(curve) < (45 if level < 20 else 19):
            continue
        pts = approximate_polygon(curve, tolerance=1.6)
        if len(pts) > 3:
            lines.append('M' + ' '.join(f'{round(x)},{round(y)}' for y, x in pts) + 'Z')
    return ''.join(lines)


def build(raw: pathlib.Path) -> None:
    # 与构建使用同一数据读取方式，保留任务卡和关系引用的地点。
    read_literal = runpy.run_path(str(ROOT / 'tools' / 'build.py'))['read_quest_literal']
    source = (ROOT / 'quests.js').read_text(encoding='utf-8')
    used = {pin for quest in read_literal(source, 'QUESTS') for pin, _ in quest[6]}
    for card in read_literal(source, 'QUEST_DETAILS').values():
        used.update(row[3] for row in card.get('loot', []) if row[3] is not None)
        used.update(row[2] for row in card.get('npcs', []) if row[2] is not None)
    used.update(read_literal(source, 'SCENES').values())
    routes = json.loads((ROOT / 'data' / 'routes.json').read_text(encoding='utf-8'))
    used.update(step['pinId'] for route in routes for step in route['steps'])
    items = json.loads((ROOT / 'data' / 'collectibles.json').read_text(encoding='utf-8'))
    used.update(item['pinId'] for item in items)
    regions, marks = {}, {}
    for i in range(251, 259):
        with Image.open(raw / f'{i}.webp') as ref:
            image = np.asarray(ref.convert('L'), dtype=float)
        # 以路书行走范围裁去纯背景，避免把方形图幅边框误画成疆界。
        def project(x: float, y: float) -> tuple[float, float]:
            return ((x + 180) / 360 * 65536 - 32512,
                    (1 - math.asinh(math.tan(math.radians(y))) / math.pi) / 2 * 65536 - 32512)

        mask = Image.new('1', (256, 256))
        pen = ImageDraw.Draw(mask)
        flows = json.loads((raw / 'flows.json').read_text())
        for flow in flows:
            if f'mapId={i}' not in flow['map_url'] or flow['title'] == '湖心秘密':
                continue
            for node in flow['nodes']:
                for route in node['route_options']:
                    for seg in (route.get('route_model') or {}).get('segments', []):
                        a, b = [project(seg[k]['longitude'], seg[k]['latitude']) for k in ('from','to')]
                        if math.dist(a, b) < 35:
                            pen.line([a, b], fill=1, width=2)
        for row in json.loads((raw / f'map-{i}.json').read_text()):
            pen.point(project(row['x'], row['y']), fill=1)
        dist = gaussian_filter(distance_transform_edt(~np.asarray(mask)), 2)
        inside = dist < 13
        weight = np.clip((15 - dist) / 5, 0, 1)
        local = gaussian_filter(image, 1) - gaussian_filter(image, 9) + 0.35 * image
        lo, hi = np.percentile(local[inside], [8, 92])
        tone = np.clip((local-lo)/(hi-lo), 0, 1)
        regions[i] = [trace(weight * 100, 25, 2)] + [trace(weight * (1-tone) * 100, k, 1) for k in (28, 48, 67)]
        for v in json.loads((raw / f'map-{i}.json').read_text()):
            if v['id'] not in used:
                continue
            lon, lat = v['x'], math.radians(v['y'])
            x = (lon + 180) / 360 * 65536 - 127 * 256
            y = (1 - math.asinh(math.tan(lat)) / math.pi) / 2 * 65536 - 127 * 256
            assert 0 <= x <= 256 and 0 <= y <= 256, v
            marks[v['id']] = [i, round(x, 2), round(y, 2), v['name']]
    assert used == set(marks), used - set(marks)
    refs = [[[n['area_id'], n['id'], n['title']] for n in f['nodes']] for f in json.loads((raw / 'flows.json').read_text())]
    (ROOT / 'geography.js').write_text('const GEO=' + json.dumps([regions, marks, refs], ensure_ascii=False, separators=(',', ':')) + ';\n')


if __name__ == '__main__':
    build(pathlib.Path(sys.argv[1]))
