"""将静态站打成可离线打开的单文件，不读取外部资源。"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def combine(*names: str) -> str:
    return '\n'.join((ROOT / name).read_text() for name in names)


page = combine('shell.html').replace('/*STYLE*/', combine('style.css', 'map.css'))
page = page.replace('/*DATA*/', combine('quests.js', 'geography.js')).replace('/*APP*/', combine('app.js'))
output = ROOT / 'dist'
output.mkdir(exist_ok=True)
(output / 'index.html').write_text(page, encoding='utf-8')
