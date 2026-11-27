"""将红绿灯玩家手册构建为模块化高性能静态站点（零外部依赖，支持本地与静态托管）。"""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'


def copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def build() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True, exist_ok=True)

    # 入口 HTML
    copy_file(ROOT / 'shell.html', DIST / 'index.html')

    # 分层样式
    copy_file(ROOT / 'style.css', DIST / 'styles' / 'base.css')
    copy_file(ROOT / 'map.css', DIST / 'styles' / 'map.css')
    copy_file(ROOT / 'modes.css', DIST / 'styles' / 'modes.css')

    # 模块化数据
    copy_file(ROOT / 'geography.js', DIST / 'data' / 'geography.js')
    copy_file(ROOT / 'quests.js', DIST / 'data' / 'quests.js')
    for name in ('entities.js', 'routes.js', 'collectibles.js'):
        copy_file(ROOT / 'data' / name, DIST / 'data' / name)

    # 模块化脚本
    copy_file(ROOT / 'js' / 'codex.js', DIST / 'js' / 'codex.js')
    copy_file(ROOT / 'js' / 'modes.js', DIST / 'js' / 'modes.js')
    copy_file(ROOT / 'app.js', DIST / 'js' / 'app.js')

    # 品牌标志与按需加载图鉴资源
    copy_file(ROOT / 'brand-mark.svg', DIST / 'assets' / 'brand-mark.svg')
    codex_dir = ROOT / 'assets' / 'codex'
    if codex_dir.exists():
        for asset in sorted(codex_dir.iterdir()):
            if asset.is_file():
                copy_file(asset, DIST / 'assets' / 'codex' / asset.name)


if __name__ == '__main__':
    build()
