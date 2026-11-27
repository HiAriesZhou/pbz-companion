"""用 Chrome 验证单击即出非模态 Popup、前置关联、分层交互、缩放约束与响应式布局。"""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run(output: Path) -> None:
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page(viewport={'width': 1280, 'height': 860})
        page.set_default_timeout(4000)
        errors, external = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', lambda r: external.append(r.url) if r.url.startswith(('https:', 'http:')) and r.url != url else None)
        url = sys.argv[2] if len(sys.argv) > 2 else (ROOT / 'dist' / 'index.html').as_uri()
        page.goto(url)
        assert page.locator('nav,aside,select,#list,#relations,#hint').count() == 0
        for kind, count in [('全部', 23), ('异闻', 3), ('迷局', 11), ('主线', 9)]:
            page.locator(f'[data-k="{kind}"]').click()
            assert page.locator('.qnode').count() == count

        # 主线视图单击《05 死镇》：验证所有已有主线节点与区域名坐标零偏移（即使出现跨类关联节点《机关船》）
        snap_fn = '()=>Object.fromEntries([...document.querySelectorAll(".qnode:not(.guest) .nameplate")].map(r=>[r.parentElement.dataset.pick,[r.x.baseVal.value,r.y.baseVal.value]]))'
        area_fn = '()=>[...document.querySelectorAll(".area-label text")].map(t=>[t.textContent,t.getAttribute("x"),t.getAttribute("y")])'
        main_before = page.evaluate(snap_fn)
        areas_before = page.evaluate(area_fn)
        page.locator('.qnode[data-pick="m5"] text').click()
        assert page.locator('#popup').is_visible()
        assert not page.locator('#scrim').is_visible()
        assert page.locator('.guest[data-pick="boat"]').count() == 1
        assert page.evaluate(snap_fn) == main_before
        assert page.evaluate(area_fn) == areas_before
        page.locator('#clear').click()

        # 单击主线《破局》直接弹出非模态 Popup（一步直达）
        page.locator('.qnode[data-pick="m8"] text').click()
        assert page.locator('#popup').is_visible()
        assert page.locator('#legend').is_visible()
        assert page.locator('#popup a').count() == 0
        assert page.locator('.guest[data-pick="flower"]').count() == 1
        assert page.locator('.guest[data-pick="blood"]').count() == 1
        assert page.evaluate(snap_fn) == main_before
        assert page.locator('.wire text', has_text='顺序').count() == 0
        assert page.evaluate('getComputedStyle(document.querySelector(".qnode.picked")).outlineStyle') == 'none'
        pop_text = page.locator('#popup').inner_text()
        assert '戏梦山庄' in pop_text and '任务流程' in pop_text and '相关人物' in pop_text and '玉儿重逢' in pop_text
        page.screenshot(path=output / 'v7-m8-desktop.png')

        # 测试任务完成标记与跨任务同步
        page.locator('#popup [data-done="m8"]').click()
        assert '已完成' in page.locator('#popup [data-done="m8"]').inner_text()
        assert page.locator('.qnode.done[data-pick="m8"]').count() == 1
        page.locator('#popup [data-done="m8"]').click()
        assert page.locator('.qnode.done[data-pick="m8"]').count() == 0

        # 点击地图连线直接高亮 Popup 内对应关联条目
        page.locator('.wire-story text', has_text='玉儿重逢').click()
        assert page.locator('#popup .p-rel.active').count() == 1
        assert '不影响进入山庄' in page.locator('#popup .p-rel.active').inner_text()

        # 直接在 Popup 中点击关联任务无缝切换
        page.locator('#popup [data-pick="flower"]').click()
        assert page.locator('#poptitle').inner_text() == '血肉花'
        assert page.locator('[data-k="主线"]').get_attribute('aria-pressed') == 'true'
        page.locator('#clear').click()
        assert not page.locator('#popup').is_visible()
        assert page.locator('.guest,.wire').count() == 0

        # 切到全部并单击《幻术琵琶》：验证 Popup 位于独立层级，打开前后 graph 相机与标牌坐标不被挤压
        page.locator('[data-k="全部"]').click()
        cam_before = page.evaluate('[cam.cx,cam.cy,cam.k]')
        m1_before = page.evaluate('(()=>{const r=document.querySelector(\'[data-pick="m1"] .nameplate\');return [r.x.baseVal.value,r.y.baseVal.value]})()')
        page.locator('.qnode[data-pick="pipa"] text').click()
        assert page.evaluate('[cam.cx,cam.cy,cam.k]') == cam_before
        assert page.evaluate('(()=>{const r=document.querySelector(\'[data-pick="m1"] .nameplate\');return [r.x.baseVal.value,r.y.baseVal.value]})()') == m1_before
        assert int(page.evaluate('getComputedStyle(document.querySelector("#popup")).zIndex')) > int(page.evaluate('getComputedStyle(document.querySelector("#map")).zIndex'))
        pipa_text = page.locator('#popup').inner_text()
        assert '前置条件' in pipa_text and '破损琵琶' in pipa_text and '琴弦' in pipa_text and '琴头' in pipa_text
        assert '道具与线索' in pipa_text and '相关人物' in pipa_text and '幻鬼' in pipa_text
        assert '后续影响' in pipa_text and '驱雾入枷笼山' in pipa_text
        # 点击关键人物《幻鬼》的地图定位按钮：出现脉冲靶标
        page.locator('#popup [data-spot][data-slabel="幻鬼"]').click()
        assert page.locator('#spot .spot-dot').count() == 1
        assert '幻鬼' in page.locator('#spot .spot-text').text_content()
        page.screenshot(path=output / 'v7-pipa-desktop.png')
        page.locator('#clear').click()
        assert page.locator('#spot .spot-dot').count() == 0
        page.locator('#home').click()

        # 逐一单击验证 23 个任务 Popup 内容完整（含物品/线索/人物位置，且零外链）
        assert page.evaluate('Object.values(QUEST_DETAILS).every(d=>d.loot.every(x=>!x[3]||marks[x[3]])&&d.npcs.every(x=>!x[2]||marks[x[2]]))')
        ids = page.locator('.qnode').evaluate_all('(xs)=>xs.map(x=>x.dataset.pick)')
        pins = page.evaluate('quests.flatMap(q=>q.pins.map(([id])=>[q.id,id]))')
        for quest in ids:
            page.locator(f'.qnode[data-pick="{quest}"] text').click()
            assert page.locator('#popup').is_visible()
            assert page.locator('#popup a').count() == 0
            assert page.locator('#popup .p-steps li').count() >= 1
            assert page.locator('#popup [data-spot]').count() >= 1
        page.locator('#clear').click()

        # 验证 69 处步骤定位（多步骤任务在 Popup 内直接定位且保持 Popup 打开）
        for quest, mark in pins:
            page.evaluate('id=>{if(model.picked!==id)pick(id)}', quest)
            loc_btn = page.locator(f'#popup [data-locate="{mark}"]')
            if loc_btn.count():
                loc_btn.click()
                assert page.locator('#popup').is_visible()
                assert page.evaluate('([q,id])=>model.pin===id && anchor(byId.get(q))[0]===id', [quest, mark])
        page.locator('#clear').click()
        assert page.evaluate('Object.entries(SCENES).every(([k,id])=>byId.get(k.split(":")[1]).pins.some(p=>p[0]===id))')

        # 4 种屏宽无横向溢出、全图层标签无碰撞
        for width in [1280, 728, 390, 320]:
            page.set_viewport_size({'width': width, 'height': 800})
            page.reload()
            page.locator('[data-k="全部"]').click()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            pills = page.locator('#legend .f-kind').evaluate_all('''xs => xs.map(x => {
                const {width, height} = x.getBoundingClientRect();
                const style = getComputedStyle(x);
                return {width, height, radius: style.borderRadius, fits: x.scrollWidth <= x.clientWidth};
            })''')
            assert len(pills) == 9 and all(p['fits'] for p in pills), (width, pills)
            assert len({(round(p['width']), p['height'], p['radius']) for p in pills}) == 1, (width, pills)
            rects = page.locator('.nameplate').evaluate_all('(rs)=>rs.map(r=>[r.x.baseVal.value,r.y.baseVal.value,r.width.baseVal.value,r.height.baseVal.value])')
            for i, (x, y, w, h) in enumerate(rects):
                for a, b, c, d in rects[i + 1:]:
                    assert not (x < a + c and a < x + w and y < b + d and b < y + h), (width, i)
            cam_m = page.evaluate('[cam.cx,cam.cy,cam.k]')
            all_before = page.evaluate(snap_fn)
            page.locator('.qnode[data-pick="lake"] text').click()
            assert page.evaluate('[cam.cx,cam.cy,cam.k]') == cam_m
            assert page.evaluate(snap_fn) == all_before
            assert '阴眼' in page.locator('#popup').inner_text() and '阳眼' in page.locator('#popup').inner_text()
            page.screenshot(path=output / f'v6-lake-{width}.png')
            if width >= 1024:
                assert not page.locator('#scrim').is_visible()
                assert page.locator('#popup').get_attribute('aria-modal') == 'false'
            elif width > 650:
                # 中屏（651-1023px）：居中模态浮层 + 遮罩；点击人物/点位收起遮罩并弹出底部返回条
                assert page.locator('#scrim').is_visible()
                assert page.locator('#popup').get_attribute('aria-modal') == 'true'
                box = page.locator('#popup').bounding_box()
                assert abs((box['x'] + box['width'] / 2) - width / 2) < 4
                page.locator('#scrim').click(position={'x': 12, 'y': 12})
                assert not page.locator('#popup').is_visible()
                page.locator('.qnode[data-pick="m4"] text').click()
                assert page.locator('#scrim').is_visible()
                page.locator('#popup [data-spot]').first.click()
                assert not page.locator('#popup').is_visible()
                assert page.locator('#spot .spot-dot').count() == 1
                assert page.locator('#pinbar').is_visible()
                page.locator('#reopen').click()
                assert page.locator('#popup').is_visible()
                page.locator('#clear').click()
            else:
                # 手机端（<=650px）：底部抽屉，无遮罩，支持展开/收起
                assert not page.locator('#scrim').is_visible()
                h1 = page.locator('#popup').bounding_box()['height']
                page.locator('#grab').click()
                assert page.locator('#popup.expanded').count() == 1
                page.wait_for_timeout(260)
                h2 = page.locator('#popup').bounding_box()['height']
                assert h2 > h1
                page.locator('#grab').click()
                assert page.locator('#popup.expanded').count() == 0

        # 缩放上下限验证
        page.locator('#clear').click()
        page.locator('#home').click()
        k = page.evaluate('cam.k')
        page.locator('#plus').click()
        assert page.evaluate('cam.k') > k
        for _ in range(12):
            page.evaluate('zoom(2)')
        assert page.evaluate('Math.abs(cam.k - maxZoom()) < 1e-6')
        assert page.locator('#plus').is_disabled()
        for _ in range(12):
            page.evaluate('zoom(0.5)')
        assert page.evaluate('Math.abs(cam.k - minZoom()) < 1e-6')
        assert page.evaluate('Math.abs(fitScale(FULL_BOUNDS) / cam.k - 1.2) < 1e-6')
        assert page.locator('#minus').is_disabled()
        page.locator('#home').click()
        assert not page.locator('#plus').is_disabled() and not page.locator('#minus').is_disabled()

        # 常驻图例卡片与键盘操作
        page.locator('#map').focus()
        page.keyboard.press('Home')
        page.keyboard.press('ArrowLeft')
        page.keyboard.press('Escape')
        assert page.locator('#legend').is_visible()
        assert page.locator('#legend a').count() == 0
        legend_text = page.locator('#legend').inner_text()
        for label in ('图例', '主线', '迷局', '异闻', '道具', '材料', '线索', '通路', '剧情关联', '结局'):
            assert label in legend_text, label
        assert not errors and not external, (errors, external)
        print(f'通过：玩家速查卡片（物品/材料/线索/人物位置直达/进度勾选/零外链），零偏移，三档响应式，{len(ids)} 个任务，{len(pins)} 处点位。外部请求 0，页面错误 0。')
        browser.close()


if __name__ == '__main__':
    run(Path(sys.argv[1]))
