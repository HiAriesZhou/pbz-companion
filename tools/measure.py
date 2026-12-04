"""使用同一 Chrome 实例比较两个构建的地图缩放和玩法切换。"""
import argparse
from pathlib import Path
from statistics import median

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = [(1280, 860, 1, 1), (390, 800, 2, 4)]
METRICS = ('TaskDuration', 'LayoutDuration', 'LayoutCount')

WHEEL = '''async () => {
    const map = document.getElementById('map');
    const {x, y, width, height} = map.getBoundingClientRect();
    const frames = [];
    let last = 0, raf;
    const tick = now => {
        if (last) frames.push(now - last);
        last = now;
        raf = requestAnimationFrame(tick);
    };
    const scroll = i => map.dispatchEvent(new WheelEvent('wheel', {
        clientX: x + width * .46, clientY: y + height * .48,
        deltaY: i < 7 ? -120 : 120, cancelable: true
    }));
    await new Promise(resolve => requestAnimationFrame(resolve));
    raf = requestAnimationFrame(tick);
    for (let i = 0; i < 14; i++) {
        scroll(i);
        await new Promise(resolve => setTimeout(resolve, 40));
    }
    while (target || frame) await new Promise(resolve => requestAnimationFrame(resolve));
    cancelAnimationFrame(raf);
    frames.sort((a,b) => a-b);
    return frames[Math.ceil(frames.length * .95) - 1];
}'''

SWITCH = '''async () => {
    const samples = [];
    await new Promise(resolve => requestAnimationFrame(resolve));
    for (const mode of ['speedrun', 'quest', 'collect', 'quest', 'speedrun', 'quest']) {
        const start = performance.now();
        document.querySelector(`#modes [data-mode="${mode}"]`).click();
        document.getElementById('mode-panel').getBoundingClientRect();
        samples.push(performance.now() - start);
        await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return samples;
}'''


def chrome_metrics(cdp):
    values = {m['name']: m['value'] for m in cdp.send('Performance.getMetrics')['metrics']}
    return [values[k] for k in METRICS]


def measure(browser, url, width, height, density, slowdown):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=density)
    try:
        page = ctx.new_page()
        cdp = ctx.new_cdp_session(page)
        cdp.send('Performance.enable')
        page.goto(url)
        page.locator('[data-lg-kind="全部"]').click()
        page.evaluate('() => document.fonts.ready.then(() => true)')
        cdp.send('Emulation.setCPUThrottlingRate', {'rate': slowdown})
        before = chrome_metrics(cdp)
        p95 = page.evaluate(WHEEL)
        after = chrome_metrics(cdp)
        switch = median(page.evaluate(SWITCH))
        task, layout, count = [b-a for a, b in zip(before, after)]
        return (task * 1000, layout * 1000, count, p95, switch)
    finally:
        ctx.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('baseline', help='旧版构建的 URL，也支持 file://')
    parser.add_argument('current', nargs='?', default=(ROOT / 'dist' / 'index.html').as_uri())
    parser.add_argument('--runs', type=int, choices=range(1, 11), default=3)
    args = parser.parse_args()
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel='chrome', headless=True)
        for width, height, density, slowdown in VIEWPORTS:
            urls = (args.baseline, args.current)
            samples = [[], []]
            for run in range(args.runs):
                for i in (run % 2, 1 - run % 2):
                    samples[i].append(measure(browser, urls[i], width, height, density, slowdown))
            print(f'{width}×{height}，处理器降速 {slowdown} 倍，{args.runs} 轮中位数', flush=True)
            for name, rows in zip(('旧版', '新版'), samples):
                task, layout, count, p95, switch = map(median, zip(*rows))
                print(f'{name}：缩放主线程 {task:.1f} 毫秒，布局 {layout:.1f} 毫秒 / {count:g} 次，'
                      f'第 95 百分位帧间隔 {p95:.1f} 毫秒；切换玩法 {switch:.1f} 毫秒', flush=True)
        browser.close()


if __name__ == '__main__':
    main()
