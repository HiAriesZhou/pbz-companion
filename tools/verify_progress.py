"""用同一 Chrome 配置的两个标签页验证进度。运行：python -I tools/verify_progress.py [本地预览地址]。"""
import argparse
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from threading import Thread

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
MODES = {
    # index 0 放下游节点、index 1 放上游节点，确保 check_mode 独立测试两个标签页的并行写入而不被前置级联干扰。
    'quest': ('data-done', ('m2', 'm1')),
    'speedrun': ('data-sr-done', ('sr-pz-2', 'sr-pz-1')),
    'collect': ('data-cl-toggle', ('c-pz-ink', 'c-pz-inkstone')),
}
SPEEDRUN_INDEX = {'sr-pz-1': 0, 'sr-pz-2': 1}
DONE_CLASS = re.compile(r'\bdone\b')


class QuietHandler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, format, *args):
        pass


class PreviewServer(ThreadingHTTPServer):
    request_queue_size = 64


@contextmanager
def preview(url):
    if url:
        yield url
        return
    dist = ROOT / 'dist'
    if not (dist / 'index.html').is_file():
        raise SystemExit('请先运行 python3 -I tools/build.py。')
    handler = partial(QuietHandler, directory=dist)
    with PreviewServer(('127.0.0.1', 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}/'
        finally:
            server.shutdown()
            thread.join()


def legacy_key(page, mode):
    return page.evaluate('STORE_KEY') if mode == 'quest' else {
        'speedrun': 'pbz_speedrun_done_v1',
        'collect': 'pbz_collectibles_v1',
    }[mode]


def open_mode(page, mode, index):
    if mode == 'quest':
        item = MODES[mode][1][index]
        page.locator(f'#map .qnode[data-pick="{item}"]').press('Enter')
    else:
        page.locator(f'#modes [data-mode="{mode}"]').click()
    page.wait_for_function('!target && !frame')


def toggle_button(page, mode, index):
    attr, items = MODES[mode]
    prefix = 'button.p-done' if mode == 'quest' else 'button'
    return page.locator(f'{prefix}[{attr}="{items[index]}"]')


def expect_marker(page, mode, index, checked):
    item = MODES[mode][1][index]
    selector = {
        'quest': f'.qnode[data-pick="{item}"]',
        'speedrun': f'.sr-node[data-sr-step="{SPEEDRUN_INDEX.get(item, index)}"]',
        'collect': f'.cl-node[data-cl-focus="{item}"]',
    }[mode]
    marker = page.locator(f'#map {selector}')
    expect(marker).to_have_count(1)
    if checked:
        expect(marker).to_have_class(DONE_CLASS)
    else:
        expect(marker).not_to_have_class(DONE_CLASS)


def check_mode(tabs, url, mode):
    first, second = tabs
    first.goto(url)
    key = legacy_key(first, mode)
    legacy = [MODES[mode][1][0], 'removed-item-id', None, {}]
    first.evaluate('([key, value]) => localStorage.setItem(key, JSON.stringify(value))', [key, legacy])
    first.reload()
    second.goto(url)
    for index, page in enumerate(tabs):
        open_mode(page, mode, index)
        expect_marker(page, mode, 0, True)
        expect_marker(page, mode, 1, False)
        expect(toggle_button(page, mode, index)).to_have_attribute('aria-pressed', str(index == 0).lower())

    # 延迟接收方更新，确定两页会从同一旧快照分别修改不同条目。
    second.evaluate('window.holdProgressEvents = true')
    toggle_button(first, mode, 0).click()
    toggle_button(second, mode, 1).click()
    second.evaluate('window.holdProgressEvents = false')
    expect(toggle_button(first, mode, 0)).to_have_attribute('aria-pressed', 'false')
    expect_marker(first, mode, 0, False)
    expect_marker(first, mode, 1, True)

    # 重载既保留另一页新增的勾选，也不会恢复从旧清单取消的条目。
    second.reload()
    open_mode(second, mode, 1)
    expect_marker(second, mode, 0, False)
    expect(toggle_button(second, mode, 1)).to_have_attribute('aria-pressed', 'true')
    assert second.evaluate('key => JSON.parse(localStorage.getItem(key))', key) == legacy

    # 两页同时打开时，勾选和取消都应即时改变另一页的进度，不改变相机或所选条目。
    state = '[cam.cx, cam.cy, cam.k, model.scope, model.picked, PBZModes.state.stepIndex]'
    before = first.evaluate(state)
    toggle_button(second, mode, 1).click()
    expect_marker(first, mode, 1, False)
    assert first.evaluate(state) == before
    if mode == 'quest':
        first.locator(f'#popup .p-done[data-done="{MODES["quest"][1][0]}"]').press('Escape')
        open_mode(first, mode, 1)
    before = second.evaluate(state)
    toggle_button(first, mode, 1).click()
    expect(toggle_button(second, mode, 1)).to_have_attribute('aria-pressed', 'true')
    assert second.evaluate(state) == before
    toggle_button(first, mode, 1).click()
    expect(toggle_button(second, mode, 1)).to_have_attribute('aria-pressed', 'false')
    second.reload()
    open_mode(second, mode, 1)
    expect_marker(second, mode, 0, False)
    expect_marker(second, mode, 1, False)


def check_invalid_legacy(page, url):
    page.goto(url)
    values = ('[', '"sr-pz-1"', '{"c-pz-ink":true}')
    keys = [legacy_key(page, mode) for mode in MODES]
    page.evaluate('pairs => pairs.forEach(([key, value]) => localStorage.setItem(key, value))', list(zip(keys, values)))
    page.reload()
    for mode in MODES:
        open_mode(page, mode, 0)
        button = toggle_button(page, mode, 0)
        expect(button).to_have_attribute('aria-pressed', 'false')
        button.click()
        expect_marker(page, mode, 0, True)


def check_prereq_cascade(tabs, url):
    first, second = tabs
    first.goto(url)
    second.goto(url)

    # 1. 任务前置级联跨标签实时同步，取消下游不回退上游
    open_mode(first, 'quest', 0)  # m2
    open_mode(second, 'quest', 1)  # m1
    expect_marker(second, 'quest', 1, False)
    toggle_button(first, 'quest', 0).click()
    expect_marker(first, 'quest', 0, True)
    expect_marker(first, 'quest', 1, True)
    expect_marker(second, 'quest', 0, True)
    expect_marker(second, 'quest', 1, True)
    expect(toggle_button(second, 'quest', 1)).to_have_attribute('aria-pressed', 'true')
    toggle_button(first, 'quest', 0).click()
    expect_marker(second, 'quest', 0, False)
    expect_marker(second, 'quest', 1, True)

    # 2. 速通步骤前置级联跨标签实时同步，取消下游不回退上游
    open_mode(first, 'speedrun', 0)  # sr-pz-2
    open_mode(second, 'speedrun', 1)  # sr-pz-1
    expect_marker(second, 'speedrun', 1, False)
    toggle_button(first, 'speedrun', 0).click()
    expect_marker(first, 'speedrun', 0, True)
    expect_marker(first, 'speedrun', 1, True)
    expect_marker(second, 'speedrun', 0, True)
    expect_marker(second, 'speedrun', 1, True)
    toggle_button(first, 'speedrun', 0).click()
    expect_marker(second, 'speedrun', 0, False)
    expect_marker(second, 'speedrun', 1, True)


def run(url):
    errors = []
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel='chrome', headless=True)
        for mode in MODES:
            with browser.new_context(viewport={'width': 1280, 'height': 860}) as context:
                context.add_init_script('''
                    window.addEventListener('storage', event => {
                        if (window.holdProgressEvents) event.stopImmediatePropagation();
                    }, true);
                ''')
                tabs = [context.new_page(), context.new_page()]
                for tab in tabs:
                    tab.on('pageerror', lambda error: errors.append(str(error)))
                check_mode(tabs, url, mode)
        with browser.new_context(viewport={'width': 1280, 'height': 860}) as context:
            tabs = [context.new_page(), context.new_page()]
            for tab in tabs:
                tab.on('pageerror', lambda error: errors.append(str(error)))
            check_prereq_cascade(tabs, url)
        with browser.new_context(viewport={'width': 1280, 'height': 860}) as context:
            page = context.new_page()
            page.on('pageerror', lambda error: errors.append(str(error)))
            check_invalid_legacy(page, url)
        browser.close()
    assert not errors, errors
    print('通过：任务、速通、全收集的多标签独立保存与同步、前置级联同步、取消后重载、旧数据兼容。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url', nargs='?')
    with preview(parser.parse_args().url) as url:
        run(url)
