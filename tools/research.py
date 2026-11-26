"""读取公开游民路书、地标与低分辨率地图，不运行下载的代码。"""
import concurrent.futures
import json
import pathlib
import re
import sys
import urllib.request
from typing import Any

BASE = 'https://mapapi.gamersky.com/'
BOOK = 'https://www.gamersky.com/tools/guide-map/roadbooks/53'


def public_data(method: str, data: dict) -> dict:
    request = urllib.request.Request(BASE + method, data=json.dumps(data).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=20) as response:
        result = json.load(response)
    if result.get('error'):
        raise ValueError(result['error'])
    return result


def collect_region(root: pathlib.Path, region: int) -> None:
    rows = public_data('landmark/getLandmarkList', {'gameMapId': region, 'catalogIdsSelected': [], 'isConditionNoneEnable': False})['landmarks']
    data = [{key: row[key] for key in ('id', 'name', 'x', 'y', 'gameMapId', 'landmarkCatalogName')} for row in rows]
    (root / f'map-{region}.json').write_text(json.dumps(data, ensure_ascii=False))
    url = public_data('map/getMap', {'id': region, 'gameMapId': region})['map']['mapTileUrlsRoot'].format(z=8, x=127, y=127)
    if not url.startswith('https://image.gamersky.com/'):
        raise ValueError(url)
    (root / f'{region}.webp').write_bytes(urllib.request.urlopen(url, timeout=20).read())


def main(root: pathlib.Path) -> None:
    html = urllib.request.urlopen(BOOK, timeout=30).read().decode()
    pool = json.loads(re.search(r'id="__NUXT_DATA__">(.*?)</script>', html, re.S)[1])

    def unpack(index: int) -> Any:
        if index < 0:
            return None
        value = pool[index]
        if isinstance(value, dict):
            return {k: unpack(v) for k, v in value.items()}
        if isinstance(value, list):
            return [unpack(v) for v in value]
        return value

    book = next(value for value in pool if isinstance(value, dict) and 'flows' in value and 'roadbook_id' not in value)
    (root / 'flows.json').write_text(json.dumps(unpack(book['flows']), ensure_ascii=False))
    with concurrent.futures.ThreadPoolExecutor(3) as executor:
        list(executor.map(lambda i: collect_region(root, i), range(251, 259)))


if __name__ == '__main__':
    main(pathlib.Path(sys.argv[1]))
