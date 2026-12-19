"""用 Chrome 验证单击即出非模态 Popup、前置关联、分层交互、缩放约束与响应式布局。"""
from base64 import b64encode
from pathlib import Path
import sys
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
LAYER_TOTALS = [('全部', 62), ('异闻', 33), ('迷局', 11), ('收集', 9), ('主线', 9)]


def choose_layer(page, kind):
    button = page.locator(f'#legend [data-lg-kind="{kind}"]')
    if button.get_attribute('aria-pressed') == 'true':
        return
    button.click()


def check_regions(page):
    page.locator('[data-lg-kind="全部"]').click()
    compact = page.viewport_size['width'] <= 650
    assert page.locator('.area-count').count() == (8 if compact else 0)
    for region in range(251, 259):
        area = page.locator(f'.area-label[data-r="{region}"]')
        if region == 251:
            area.focus()
            page.keyboard.press('Enter')
            assert area.evaluate('(el) => el === document.activeElement')
        else:
            area.locator('text').click()
        assert area.get_attribute('aria-pressed') == 'true'
        expected = page.evaluate('r=>quests.filter(q=>q.pins.some(([p])=>marks[p][0]===r)).map(q=>q.id)', region)
        actual = page.locator('.qnode').evaluate_all('xs=>xs.map(x=>x.dataset.pick)')
        assert expected and actual == expected, (region, actual, expected)
        assert page.evaluate('r=>baseVisible().every(q=>marks[(regionalEntry(q)||baseAnchor(q))[0]][0]===r)', region)
        page.locator('#home').click()
    assert page.evaluate('model.scope') == 0


def check_cross_region_spot(page):
    page.set_viewport_size({'width': 320, 'height': 568})
    page.reload()
    page.locator('[data-lg-kind="全部"]').click()
    page.locator('.area-count[data-r="252"] text').click()
    page.locator('.qnode[data-pick="m7"] text').click()
    assert page.evaluate('''() => [...document.querySelectorAll('.qnode')].every(el=>
        hasRegion(byId.get(el.dataset.pick),252))''')
    assert page.locator('#popup .p-loc').inner_text().startswith('血色森林')
    page.locator('#popup [data-spot="913587"][data-slabel="白色蛇眼"]').click()
    assert page.locator('#popup .p-loc').inner_text().startswith('梅谷湖')
    assert page.evaluate('''() => model.scope===256 && model.pin===913587 &&
        $('spot').querySelector('.spot-dot').getBoundingClientRect().bottom < $('popup').getBoundingClientRect().top''')
    page.locator('#map').focus()
    page.keyboard.press('Home')
    assert page.locator('.area-count').count() == 8 and page.locator('.qnode').count() == 0
    assert not page.locator('#popup').is_visible()


def check_label_anchors(page, output=None):
    page.locator('[data-lg-kind="全部"]').click()
    # 用实际绘制矩阵把每枚标牌的挂载点（任务标牌为引线端点，地名为中心）换回地图坐标，
    # 同时记录屏幕视觉高度，确保放大时标牌锚定不动且视觉尺寸保持稳定。
    sample = '''() => Object.fromEntries([...document.querySelectorAll('.qnode .plate,.area-label > [data-ax]')].map(el=>{
        const node=el.closest('[data-pick],[data-r]'), key=node.dataset.pick||node.dataset.r;
        const p=new DOMPoint(+el.dataset.ax,+el.dataset.ay).matrixTransform(el.getScreenCTM())
            .matrixTransform($('terrain').getScreenCTM().inverse());
        const rect=(el.querySelector('.nameplate')||el.querySelector('rect')).getBoundingClientRect();
        return [key,[p.x,p.y,rect.height]];
    }))'''
    before = page.evaluate(sample)
    page.evaluate("window.firstPlate = document.querySelector('.qnode .plate')")
    assert len(before) == 70
    for idx, delta in enumerate([-140, -140, 140, 140, 140]):
        page.mouse.move(520, 435)
        scale = page.evaluate('cam.k')
        page.mouse.wheel(0, delta)
        page.wait_for_function('k=>Math.abs(cam.k-k)>.001', arg=scale)
        page.wait_for_function('!target && !frame && inputQuiet')
        # 等待旧实现的停稳让位动画结束，不能只测手势中的帧。
        page.evaluate('() => Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished))')
        after = page.evaluate(sample)
        drift = {key: round(((x-before[key][0])**2+(y-before[key][1])**2)**.5, 3)
                 for key, (x, y, _) in after.items() if key in before}
        assert max(drift.values()) < .01, sorted(drift.items(), key=lambda p:-p[1])[:3]
        assert after.keys() == before.keys()
        height_drift = max(abs(h - before[key][2]) for key, (_, _, h) in after.items())
        assert height_drift < .6, height_drift
        if idx == 0:
            assert page.evaluate("firstPlate === document.querySelector('.qnode .plate')")
        if delta < 0:
            if idx == 1 and output is not None:
                page.screenshot(path=output / 'zoomed-stable-1280.png')
            page.locator('#map').evaluate("map => map.querySelector('[data-pick=\"m5\"]').dispatchEvent(new MouseEvent('click',{bubbles:true}))")
            assert page.evaluate(sample) == after  # 打开详情不能触发第二次让位。
            page.locator('#clear').click()
        assert page.evaluate('''() => [...document.querySelectorAll('.area-label')].every(el=>{
            const r=el.querySelector('rect').getBoundingClientRect();
            return (el.tabIndex===0)===(r.right>0 && r.left<innerWidth && r.bottom>0 && r.top<innerHeight);
        })''')
    page.locator('#home').click()


def check_quest_wire_anchors(page, output):
    choose_layer(page, '主线')
    page.locator('.qnode[data-pick="m4"] text').click()
    measure = '''() => [...document.querySelectorAll('#lines .wire')].map(wire=>{
        const i=+(wire.dataset.edge??wire.dataset.main), [from,to,type,badge]=LINKS[i];
        const path=wire.querySelector('.visible'), matrix=path.getScreenCTM();
        const ends=[0,path.getTotalLength()].map(n=>path.getPointAtLength(n).matrixTransform(matrix));
        const nodes=[from,to].map(id=>{
            const lead=document.querySelector(`#labels [data-pick="${id}"] .lead`);
            return lead.getPointAtLength(0).matrixTransform(lead.getScreenCTM());
        });
        const error=Math.max(...ends.map((p,j)=>Math.hypot(p.x-nodes[j].x,p.y-nodes[j].y)));
        const arrow=wire.querySelector('.wire-arrow')?.getScreenCTM();
        return {from,to,type,badge,error,arrowScale:arrow?Math.hypot(arrow.a,arrow.b):null};
    })'''
    before = page.evaluate(measure)
    expected = {
        ('m3', 'm4', 'main', ''), ('m4', 'm5', 'main', ''),
        ('m4', 'dream', 'path', '井底传送门'), ('m4', 'cui', 'story', '井底遇小翠'),
        ('m4', 'journey-home', 'path', '试验场通路'), ('m4', 'young-lan', 'path', '回报兰公子'),
    }
    k = page.evaluate('cam.k')
    page.locator('#map').dispatch_event('wheel', {'deltaY': -430, 'clientX': 600, 'clientY': 380})
    page.wait_for_function('!target && !frame && inputQuiet')
    assert page.evaluate('cam.k') > k
    after = page.evaluate(measure)
    for edges in (before, after):
        actual = {(e['from'], e['to'], e['type'], e['badge']) for e in edges}
        assert actual == expected and len(edges) == len(expected), edges
        assert max(e['error'] for e in edges) < .05, edges
        assert all(e['arrowScale'] is not None for e in edges if e['type'] in ('main', 'path'))
    assert all(abs(a['arrowScale'] - b['arrowScale']) < .01
               for a, b in zip(before, after, strict=True) if a['arrowScale'] is not None)
    page.screenshot(path=output / 'm4-anchored-wires.png')
    page.locator('#home').click()
    page.locator('.qnode[data-pick="m4"] text').click()
    lead = page.locator('.wire-path', has_text='试验场通路').locator('.wire-lead')
    point = lead.evaluate('''el=>{
        const wire=el.closest('.wire'), length=el.getTotalLength();
        for(const fraction of [.5,.65,.35,.8,.2]){
            const p=el.getPointAtLength(length*fraction).matrixTransform(el.getScreenCTM());
            if(document.elementFromPoint(p.x,p.y)?.closest('.wire')===wire)return [p.x,p.y];
        }
        return null;
    }''')
    assert point is not None, '试验场通路的引线没有可点击的露出部分'
    page.mouse.click(*point)
    assert '试验场通路' in page.locator('#popup .p-rel.active').inner_text()
    page.locator('#home').click()


def check_zoom_motion(page):
    page.locator('[data-lg-kind="全部"]').click()
    result = page.evaluate('''async () => {
        const tick=()=>new Promise(requestAnimationFrame), map=$('map'), labels=$('labels');
        const first=labels.firstElementChild, k=cam.k, x=520, y=435;
        const point=new DOMPoint(cam.cx+(x-size.w/2)/k,cam.cy+(y-size.h/2)/k);
        let rebuilds=0, drift=0, stable=true;
        const obs=new MutationObserver(rs=>rebuilds+=rs.length);obs.observe(labels,{childList:true});
        const expected=k*Math.exp(.48), scales=new Set();
        for(let i=0;i<24;i++){
            map.dispatchEvent(new WheelEvent('wheel',{deltaY:-10,clientX:x,clientY:y,cancelable:true}));
            await tick();stable &&= labels.firstElementChild===first;
            const matrix=$('terrain').getScreenCTM(), p=point.matrixTransform(matrix);
            scales.add(matrix.a);drift=Math.max(drift,Math.hypot(p.x-x,p.y-y));
        }
        const trailing=cam.k<expected;
        for(let i=0;i<120&&(target||frame||!inputQuiet);i++)await tick();
        obs.disconnect();return {stable,drift,trailing,rebuilds,steps:scales.size,error:Math.abs(cam.k-expected)};
    }''')
    assert result['stable'] and result['trailing'] and result['rebuilds'] == 0, result
    assert result['steps'] > 1 and result['drift'] < .1 and result['error'] < 1e-6, result
    # 图层切换不丢失已接收的滚轮输入。
    end_scale = page.evaluate('''()=>{const k=cam.k/1.2;zoom(1/1.2);changeFilter('异闻');return k}''')
    page.wait_for_function('k=>Math.abs(cam.k-k)<1e-6', arg=end_scale)
    # 中途复位，旧动画不能再改写相机。
    page.evaluate('''()=>{zoom(.8);home()}''')
    initial = page.evaluate('[cam.cx,cam.cy,cam.k]')
    page.wait_for_timeout(200)
    assert page.evaluate('[cam.cx,cam.cy,cam.k]') == initial
    page.emulate_media(reduced_motion='reduce')
    page.locator('#map').focus()
    page.keyboard.press('=')
    page.wait_for_function('k=>Math.abs(cam.k-k)<1e-6', arg=initial[2]*1.25)
    assert page.evaluate('target===null')
    page.emulate_media(reduced_motion='no-preference')
    page.locator('#home').click()
    choose_layer(page, '主线')


def check_drag_pixels(page):
    # 几何坐标不能反映文字切换绘制图层时的模糊。比较同一任务签在整数位移前后的截图。
    page.locator('[data-lg-kind="全部"]').click()
    label = page.locator('.qnode[data-pick="m5"] .nameplate')
    compare = '''async ({images,x,y,w,h}) => {
        const pixels=await Promise.all(images.map(async (src,i)=>{
            const img=new Image(); img.src='data:image/png;base64,'+src; await img.decode();
            const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d');ctx.drawImage(img,0,0);
            return ctx.getImageData(x+40*i,y+20*i,w,h).data;
        }));
        const [a,b]=pixels;let count=0,changed=0;
        for(let i=0;i<a.length;i+=4){
            if(Math.max(a[i],a[i+1],a[i+2])<=100)continue;
            count++;if([0,1,2].some(c=>Math.abs(a[i+c]-b[i+c])>24))changed++;
        }
        return {count,changed};
    }'''
    def sample():
        return b64encode(page.screenshot(scale='css')).decode('ascii')
    for zoomed in (False, True):
        if zoomed:
            page.locator('#plus').click()
            page.wait_for_function('!target && !frame && inputQuiet')
        page.mouse.move(230, 300)
        box = label.bounding_box()
        before = sample()
        page.mouse.down()
        try:
            page.mouse.move(270, 320, steps=5)
            page.wait_for_function('!frame')
            assert page.locator('#scene').evaluate("el=>getComputedStyle(el).willChange") == 'auto', '纯平移不应切换到缩放缓存层'
            after = label.bounding_box()
            assert abs(after['x']-box['x']-40)<.01 and abs(after['y']-box['y']-20)<.01
            result = page.evaluate(compare, dict(images=[before, sample()], x=int(box['x'])+2,
                                                 y=int(box['y'])+2, w=int(box['width'])-4, h=int(box['height'])-4))
            assert result['count']>100 and result['changed']<result['count']*.05, (zoomed,result)
        finally:
            page.mouse.up()
        page.locator('#home').click()
    choose_layer(page, '主线')


def check_pan_and_pinch(page):
    page.locator('#map').focus()
    start_x = page.evaluate('cam.cx')
    page.mouse.move(230, 300)
    page.mouse.down()
    page.mouse.move(265, 300)
    page.keyboard.press('=')
    page.mouse.move(330, 300)
    page.mouse.up()
    page.wait_for_function("!frame && !$('scene').style.willChange")
    assert page.evaluate('x=>Math.abs((x-cam.cx)*cam.k-100)<.1', arg=start_x)

    # 用 Chrome 的触屏输入重放双指、抬一指后继续拖动和松手。
    session = page.context.new_cdp_session(page)
    session.send('Emulation.setTouchEmulationEnabled', {'enabled': True, 'maxTouchPoints': 2})
    def touch(kind, *points):
        session.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [
            {'id': i, 'x': x, 'y': y} for i, x, y in points]})
    k = page.evaluate('cam.k')
    touch('touchStart', (1, 250, 350), (2, 350, 350))
    touch('touchMove', (1, 225, 350), (2, 375, 350))
    page.wait_for_function('k=>Math.abs(cam.k-k*1.5)<.001', arg=k)
    touch('touchEnd', (2, 375, 350))
    before = page.evaluate('cam.cx')
    touch('touchMove', (1, 255, 350))
    touch('touchEnd')
    page.wait_for_function("!frame && !$('scene').style.willChange")
    assert page.evaluate('x=>Math.abs((x-cam.cx)*cam.k-30)<.1', arg=before)
    session.send('Emulation.setTouchEmulationEnabled', {'enabled': False})
    session.detach()
    page.locator('#home').click()


def check_gameplay_modes(page, output: Path):
    page.set_viewport_size({'width': 1280, 'height': 860})
    page.reload()
    # 1. 全图下切换玩法模式不擅自改动地区导航，并保持当前相机
    cam_world = page.evaluate('[cam.cx, cam.cy, cam.k]')
    page.locator('#modes [data-mode="speedrun"]').click()
    assert page.evaluate('PBZModes.state.mode === "speedrun" && model.scope === 0')
    assert page.locator('#region-bar [data-region-jump="0"]').get_attribute('aria-pressed') == 'true'
    assert page.evaluate('[cam.cx, cam.cy, cam.k]') == cam_world
    assert page.locator('.sr-step').count() == 10
    assert page.locator('.sr-node').count() == 10
    page.locator('#modes [data-mode="collect"]').click()
    assert page.evaluate('PBZModes.state.mode === "collect" && model.scope === 0')
    assert page.evaluate('[cam.cx, cam.cy, cam.k]') == cam_world
    assert page.locator('.cl-item').count() == 74
    page.locator('#modes [data-mode="speedrun"]').click()
    assert page.evaluate('model.scope === 0')

    # 2. 手动切入庞镇·戏梦山庄单区后，速通只显示本区步骤（6 个）并支持切换可选分支（10 -> 11 步）
    page.locator('#region-bar [data-region-jump="254"]').click()
    page.wait_for_function('!target && !frame')
    assert page.evaluate('PBZModes.state.mode === "speedrun" && model.scope === 254')
    assert page.locator('#region-bar [data-region-jump="254"]').get_attribute('aria-pressed') == 'true'
    assert page.locator('.sr-step').count() == 10
    assert page.locator('.sr-node').count() == 6
    page.locator('[data-sr-nav="1"]').click()
    page.wait_for_function('!target && !frame')
    assert page.evaluate('PBZModes.state.stepId === "sr-pz-2"')
    page.locator('[data-sr-opt]').click()
    assert page.locator('.sr-step').count() == 11
    page.screenshot(path=output / 'slice-speedrun-1280.png')

    # 3. 同一区域内切换模式不复位相机，也不改动地区导航
    page.locator('#minus').click()
    page.wait_for_function('!target && !frame && inputQuiet')
    cam_before_switch = page.evaluate('[cam.cx, cam.cy, cam.k]')
    page.locator('#modes [data-mode="collect"]').click()
    assert page.evaluate('[cam.cx, cam.cy, cam.k]') == cam_before_switch
    assert page.evaluate('model.scope === 254')
    assert page.locator('.cl-item').count() == 17

    # 逐件勾选收集品（《妙手空空》虎型镇纸），跨区不重复计数
    page.locator('[data-cl-toggle="c-pz-paperweight"]').click()
    assert '已收集 1/17' in page.locator('#mode-panel .mp-progress').inner_text()
    assert '已勾 1/7' in page.locator('#mode-panel').inner_text()
    page.locator('[data-cl-cat="珍宝"]').click()
    assert page.locator('.cl-item').count() == 7
    page.locator('[data-cl-missing]').click()
    assert page.locator('.cl-item').count() == 6
    page.locator('[data-cl-missing]').click()
    page.screenshot(path=output / 'slice-collect-1280.png')

    cam_cl = page.evaluate('[cam.cx, cam.cy, cam.k]')
    # 单区内切回任务模式保持当前相机和当前地区，点击全图后再恢复全图覆盖
    page.locator('#modes [data-mode="quest"]').click()
    assert page.evaluate('[cam.cx, cam.cy, cam.k]') == cam_cl
    assert page.evaluate('model.scope === 254')
    page.locator('#home').click()
    assert page.evaluate('model.scope === 0')
    assert page.locator('.qnode[data-pick="m3"]').count() == 1  # 血色森林任务正常显示

    # 单区内点跨区步骤会切到目标区；在全图下则保持全图
    page.locator('#region-bar [data-region-jump="254"]').click()
    page.locator('[data-mode="speedrun"]').click()
    page.locator('[data-sr-card="4"] .sr-head-btn').click()
    page.wait_for_function('!target && !frame')
    assert page.evaluate('model.scope===252 && model.spot.id===914454 && cam.k<=maxZoom()')
    assert page.locator('.sr-node').count() == 1
    cross_camera = page.evaluate('[cam.cx,cam.cy,cam.k]')
    page.locator('[data-mode="collect"]').click()
    assert page.evaluate('[cam.cx,cam.cy,cam.k]') == cross_camera
    assert page.locator('.cl-node').count() == page.locator('.cl-item').count() == 3
    page.locator('[data-cl-toggle="c-forest-snuff"]').click()
    page.locator('#home').click()
    assert '已收集 2/74' in page.locator('#mode-panel .mp-progress').inner_text()
    assert '已勾 2/16' in page.locator('#mode-panel').inner_text()
    page.locator('.area-label[data-r="256"] text').click()
    assert '梅谷湖' in page.locator('#mode-panel .mp-title').inner_text()
    assert page.locator('.cl-node').count() == 3
    page.locator('#home').click()
    page.locator('[data-cl-cat="全部"]').click()
    last = page.locator('[data-cl-toggle="c-forest-crossbow"]')
    last.scroll_into_view_if_needed()
    scroll = page.locator('.mp-body').evaluate('el=>el.scrollTop')
    page.evaluate("window.unchangedCollectRow = document.querySelector('[data-cl-row=\"c-forest-seal\"]')")
    last.click()
    assert page.evaluate("unchangedCollectRow === document.querySelector('[data-cl-row=\"c-forest-seal\"]')")
    assert scroll > 0 and page.locator('.mp-body').evaluate('el=>el.scrollTop') == scroll
    assert last.evaluate('el=>document.activeElement===el')
    page.reload()
    page.locator('[data-mode="collect"]').click()
    assert page.evaluate('model.scope === 0')
    assert '已收集 3/74' in page.locator('#mode-panel .mp-progress').inner_text()

    # 短屏实际点击工具及路线定位，可见范围不含面板，倍率不越界，且保持全图导航。
    for width, height in ((390, 800), (320, 568)):
        page.set_viewport_size({'width': width, 'height': height})
        page.reload()
        page.locator('#modes [data-mode="speedrun"]').click()
        assert page.evaluate('model.scope === 0')
        page.locator('[data-sr-nav="1"]').click()
        page.wait_for_function('!target && !frame')
        assert page.evaluate('''()=>{
            const r=$('spot').querySelector('.spot-dot').getBoundingClientRect();
            return model.scope===0 && cam.k<=maxZoom() && Boolean(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#map'));
        }''')
        page.screenshot(path=output / f'slice-speedrun-{width}.png')
        page.locator('#home').click()
        assert page.evaluate('model.scope===0 && document.documentElement.scrollWidth<=innerWidth')
    page.locator('#modes [data-mode="quest"]').click()


def check_resume_cross_region(page):
    page.set_viewport_size({'width': 1280, 'height': 860})
    page.reload()
    # 全图下跨区步骤往返模式：保持全图并恢复当前步骤
    page.locator('#modes [data-mode="speedrun"]').click()
    page.locator('[data-sr-card="4"] .sr-head-btn').click()
    assert page.evaluate('model.scope === 0 && modeView().steps[modeView().index].id === "sr-pz-red"')
    assert '第 5/10 步' in page.locator('.mp-progress').inner_text()
    page.locator('#modes [data-mode="quest"]').click()
    assert page.evaluate('model.scope === 0')
    page.locator('#modes [data-mode="speedrun"]').click()
    assert page.evaluate('model.scope === 0')
    assert '第 5/10 步' in page.locator('.mp-progress').inner_text()
    assert page.locator('.sr-node.active').get_attribute('data-sr-step') == '4'
    page.locator('#modes [data-mode="collect"]').click()
    assert page.evaluate('model.scope === 0'), '全图下从速通切全收集应保持全图'
    page.locator('#modes [data-mode="speedrun"]').click()
    assert '第 5/10 步' in page.locator('.mp-progress').inner_text()
    page.locator('[data-sr-nav="1"]').click()
    assert '第 6/10 步' in page.locator('.mp-progress').inner_text()

    # 单区内跨区后往返任务模式：停留在目标单区（不意外弹回全图），切回速通仍恢复当前步骤
    page.locator('#region-bar [data-region-jump="254"]').click()
    page.locator('[data-sr-card="4"] .sr-head-btn').click()
    assert page.evaluate('model.scope === 252')
    page.locator('#modes [data-mode="quest"]').click()
    assert page.evaluate('model.scope === 252')
    page.locator('#modes [data-mode="speedrun"]').click()
    assert page.evaluate('model.scope === 252')
    assert '第 5/10 步' in page.locator('.mp-progress').inner_text()
    assert page.locator('.sr-node.active').get_attribute('data-sr-step') == '4'

    # 全图检索地标与全图分享链接也不应擅自锁区
    page.locator('#home').click()
    page.evaluate("handleSearchSelect({type:'pin',pinId:914454,title:'血色森林入口'})")
    assert page.evaluate('model.scope === 0 && model.spot.id === 914454')
    page.evaluate("location.hash='#mode=speedrun&route=pangzhen-core&step=sr-pz-red'")
    page.wait_for_function('!target && !frame')
    assert page.evaluate('PBZModes.state.mode === "speedrun" && model.scope === 0 && model.spot.id === 914454')
    page.evaluate("location.hash='#mode=collect&item=c-pz-ink'")
    page.wait_for_function('!target && !frame')
    assert page.evaluate('PBZModes.state.mode === "collect" && model.scope === 0 && model.spot.collectId === "c-pz-ink"')
    page.evaluate("history.replaceState(null,'',location.pathname+location.search)")


def check_tablet_focus(page):
    page.set_viewport_size({'width': 800, 'height': 800})
    page.reload()
    origin = page.locator('.qnode[data-pick="m1"]')
    origin.press('Enter')
    assert page.locator('#popup').get_attribute('aria-modal') == 'true'
    for key in ('Tab', 'Shift+Tab', 'Shift+Tab'):
        page.keyboard.press(key)
        assert page.evaluate("$('popup').contains(document.activeElement)")
    # 在卡片最后一个按钮按 Tab，再从第一个反向遍历。
    buttons = page.locator('#popup button:visible:not(:disabled)')
    buttons.last.focus()
    page.keyboard.press('Tab')
    assert buttons.first.evaluate('el => el === document.activeElement')
    page.keyboard.press('Shift+Tab')
    assert buttons.last.evaluate('el => el === document.activeElement')
    page.keyboard.press('Escape')
    assert page.locator('#popup').is_hidden() and origin.evaluate('el => el === document.activeElement')


def check_navigation_layout(page, output):
    for width, height in ((1280, 860), (728, 800), (390, 800), (320, 568)):
        page.set_viewport_size({'width': width, 'height': height})
        page.reload()
        page.get_by_role('heading', name='红绿灯 《影之刃零》江湖指南', exact=True).wait_for()
        assert page.locator('.brand-slogan').count() == 0
        assert page.locator('.brand-mark').evaluate('img => img.complete && img.naturalWidth > 0'), width
        nav = page.locator('#modes')
        expected_modes = ['任务', '速通', '收集'] if width <= 650 else ['地图任务', '速通路线', '点位收集']
        assert [t.strip() for t in nav.get_by_role('button').all_inner_texts()] == expected_modes, width
        assert page.locator('[data-open-codex],#codex,#overview-btn').count() == 0
        credits = page.locator('#site-credits')
        assert credits.is_visible()
        placement = page.evaluate('''() => {
            const credits = $('site-credits').getBoundingClientRect();
            const regions = $('region-bar');
            const regionBox = regions && getComputedStyle(regions).display !== 'none' ? regions.getBoundingClientRect() : null;
            const tools = $('tools').getBoundingClientRect();
            const overlap = (a, b) => a.width && b.width && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
            const avatar = document.querySelector('#author-link img');
            return {
                overlapRegions: regionBox ? overlap(credits, regionBox) : false,
                overlapTools: overlap(credits, tools),
                avatar: !!(avatar && avatar.complete && avatar.naturalWidth > 0),
                github: document.querySelector('#github-link').href,
                author: document.querySelector('#author-link').href,
                inArchive: !!document.querySelector('#compendium-modal .modal-gh-link, #compendium-modal #author-link'),
            };
        }''')
        assert placement['avatar'] and not placement['inArchive'], (width, placement)
        assert placement['github'] == 'https://github.com/HiAriesZhou/pbz-companion'
        assert placement['author'] == 'https://www.arieszhou.com/'
        assert not placement['overlapRegions'] and not placement['overlapTools'], (width, placement)
        bounds = nav.bounding_box()
        assert page.locator('#filters,#modebar').count() == 0
        assert page.evaluate('''() => {
            const brand = document.querySelector('.site-brand').getBoundingClientRect();
            const modes = $('modes').getBoundingClientRect();
            const util = $('utility-bar').getBoundingClientRect();
            return brand.left >= 0 && brand.right <= modes.left + 1 && modes.right <= util.left + 1 && util.right <= window.innerWidth - 4;
        }'''), width
        assert page.locator('#legend').is_visible()
        assert page.locator('#spoiler-btn').is_visible()
        assert page.locator('[data-lg-kind="全部"]').count() == 1
        all_tasks = page.locator('[data-lg-kind="全部"]')
        all_tasks.click()
        assert all_tasks.get_attribute('aria-pressed') == 'true'
        page.screenshot(path=output / f'navigation-quest-{width}.png', animations='disabled', timeout=15000)
        for mode, option, locate in (
            ('speedrun', '[data-sr-opt]', '[data-sr-nav="1"]'),
            ('collect', '[data-cl-missing]', '[data-cl-focus]'),
        ):
            nav.locator(f'[data-mode="{mode}"]').click()
            assert nav.bounding_box() == bounds, (width, mode)
            assert page.locator('[data-open-codex],#codex').count() == 0
            assert page.locator('#legend').is_hidden()
            assert page.locator('#spoiler-btn').is_visible()
            toggle = page.locator(f'#mode-panel {option}')
            was_pressed = toggle.get_attribute('aria-pressed')
            toggle.click()
            assert toggle.get_attribute('aria-pressed') != was_pressed
            assert toggle.evaluate('el=>document.activeElement===el')
            page.locator(f'#mode-panel {locate}').first.click()
            page.wait_for_function('!target && !frame')
            assert page.locator('#pinbar').is_visible() and page.locator('#spot .spot-dot').count() == 1
            for button in nav.locator('button').all():
                button.click(trial=True)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert page.locator('#mode-panel .mp-body').bounding_box()['height'] >= 72, (width, mode)
            page.screenshot(path=output / f'navigation-{mode}-{width}.png', animations='disabled', timeout=15000)
        nav.locator('[data-mode="quest"]').click()
        assert nav.bounding_box() == bounds
        assert all_tasks.get_attribute('aria-pressed') == 'true'


def check_regional_modes(page):
    page.set_viewport_size({'width': 1280, 'height': 860})
    page.reload()
    totals = [1, 12, 9, 17, 7, 13, 7, 8]
    page.locator('[data-mode="collect"]').click()
    page.locator('#home').click()
    page.wait_for_function('!target && !frame')
    assert page.evaluate('model.scope===0')
    assert page.locator('.cl-pill').count() == 0
    assert page.locator('.cl-node.cl-mark').count() == sum(totals)
    page.locator('[data-cl-row="c-pz-ink"] [data-cl-focus]').click()
    page.wait_for_function('!target && !frame')
    assert page.locator('.cl-node.active .cl-pill').count() == 1
    assert page.locator('.cl-node:not(.active) .cl-pill').count() == 0
    gap = page.evaluate('''() => {
        const node = document.querySelector('.cl-node.active');
        const pill = node.querySelector('.cl-pill').getBoundingClientRect();
        const dot = node.querySelector('.node-mark').getBoundingClientRect();
        return Math.hypot((pill.x + pill.width / 2) - (dot.x + dot.width / 2), (pill.y + pill.height / 2) - (dot.y + dot.height / 2));
    }''')
    assert gap < 160, gap
    for region, total in enumerate(totals, 251):
        page.locator('#home').click()
        page.locator(f'.area-label[data-r="{region}"]').evaluate('el=>el.dispatchEvent(new MouseEvent("click",{bubbles:true}))')
        assert page.locator('.cl-item').count() == page.locator('.cl-node').count() == total
        assert page.evaluate('''() => [...document.querySelectorAll('.cl-node')].every(el=>
            COLLECTIBLES.find(c=>c.id===el.dataset.clFocus).region===model.scope)''')
        page.locator('[data-mode="speedrun"]').click()
        assert page.locator('.sr-node').count() > 0
        page.locator('[data-mode="collect"]').click()
    page.locator('[data-mode="speedrun"]').click()
    page.locator('#home').click()
    page.locator('[data-sr-route]').select_option('valley-main')
    page.wait_for_function('!target && !frame')
    assert page.locator('.sr-step').count() == 3
    assert page.locator('[data-sr-route]').input_value() == 'valley-main'
    assert page.locator('.sr-step.active').get_attribute('data-sr-card') == '0'
    page.set_viewport_size({'width': 390, 'height': 800})
    page.locator('[data-mode="collect"]').click()
    page.locator('#home').click()
    assert page.locator('.area-count').count() == 8 and page.locator('.cl-node').count() == 0
    page.locator('[data-cl-row="c-limb-saw-914086"] [data-cl-focus]').click()
    page.wait_for_function('!target && !frame')
    assert page.evaluate('model.scope===0 && model.region===258 && model.spot.id===914086')
    assert page.locator('#spot .spot-dot').count() == 1 and page.locator('#spot .spot-tag').count() == 1
    page.locator('#home').click()
    page.locator('.area-count[data-r="258"]').evaluate('el=>el.dispatchEvent(new MouseEvent("click",{bubbles:true}))')
    page.wait_for_function('!target && !frame')
    assert page.evaluate('model.scope===258')
    assert page.locator('.cl-node').count() == 8


def check_collect_location_label(page):
    page.set_viewport_size({'width': 320, 'height': 568})
    page.reload()
    page.locator('#modes [data-mode="collect"]').click()
    page.locator('.area-count[data-r="254"]').evaluate('el=>el.dispatchEvent(new MouseEvent("click",{bubbles:true}))')
    page.wait_for_function('!target && !frame')
    row = page.locator('[data-cl-row="c-pz-ink"]')
    row.locator('[data-cl-focus]').click()
    page.wait_for_function('!target && !frame')
    node = page.locator('#labels [data-cl-focus="c-pz-ink"]')
    assert node.locator('.plate text').text_content().endswith('墨')
    assert page.locator('#spot .spot-dot').count() == 1
    assert page.locator('#spot .spot-tag').count() == 0
    assert node.locator('.cl-pill').evaluate('''pill => {
        const {x,y,width,height} = pill.getBoundingClientRect();
        return document.elementFromPoint(x+width/2,y+height/2)?.closest('.cl-node') === pill.closest('.cl-node');
    }''')
    page.locator('#clearspot').click()
    assert node.count() == 1 and page.locator('.cl-node.active,.cl-item.active,#spot .spot-dot').count() == 0
    node.press('Enter')
    assert node.evaluate('el => el === document.activeElement')
    page.keyboard.press('Tab')
    assert page.locator('#labels [data-cl-focus="c-pz-inkstone"]').evaluate('el => el === document.activeElement')


def check_threads(page, output):
    for width, height in [(1280, 860), (728, 800), (390, 800), (320, 568)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.reload()
        toggle = page.locator('#popup [data-thread-toggle]')
        assert page.locator('#legend [data-thread-toggle]').count() == 0
        # 先锁定庞镇，并保留「主线」筛选：脉络仍应包含其他区域和任务类别。
        page.locator('[data-r="254"] text').click()
        before = page.evaluate('[model.scope,model.kind,cam.cx,cam.cy,cam.k]')
        page.locator('.qnode[data-pick="m8"] text').click()
        if width >= 1024:
            toggle.click()
        else:
            toggle.press('Enter')
        tabs = page.locator('#popup .thread-tabs')
        assert {'玉儿', '龙柱与结局', '主线章节'} <= set(tabs.locator('button').all_text_contents())
        assert page.locator('.qnode[data-pick="m8"] .thread-junction').count() == 1
        assert page.locator('.qnode[data-pick="flower"]').count() == 1
        assert page.locator('.qnode[data-pick="blood"]').count() == 1
        assert page.evaluate('''() => {
            const wires=[...document.querySelectorAll('.thread-wire')];
            return wires.length===new Set(wires.map(e=>e.dataset.edge)).size &&
                new Set(wires.map(e=>getComputedStyle(e.querySelector('.visible')).strokeDasharray)).size>=3;
        }''')
        assert page.evaluate('''() => [...document.querySelectorAll('.thread-wire')].every(el=>{
            const path=el.querySelector('.visible'), length=path.getTotalLength();
            return length>0 && !el.querySelector('.wire-label') && LINKS[el.dataset.edge].slice(0,2).every((id,i)=>{
                const dot=document.querySelector(`.qnode[data-pick="${id}"] .thread-point`);
                const center=new DOMPoint(dot.cx.baseVal.value,dot.cy.baseVal.value).matrixTransform(dot.getScreenCTM());
                const tip=path.getPointAtLength(i?length:0).matrixTransform(path.getScreenCTM());
                return Math.hypot(tip.x-center.x,tip.y-center.y)<.05;
            });
        })'''), width
        page.screenshot(path=output / f'threads-{width}.png')
        tabs.get_by_role('button', name='玉儿', exact=True).click()
        assert set(page.locator('.qnode').evaluate_all('xs=>xs.map(e=>e.dataset.pick)')) == {'m1', 'flower', 'm8'}
        assert page.locator('.thread-wire').count() == 2
        assert page.evaluate('''() => [...document.querySelectorAll('.qnode .node-mark')].every(el=>{
            const r=el.getBoundingClientRect(),x=(r.left+r.right)/2,y=(r.top+r.bottom)/2;
            return Boolean(document.elementFromPoint(x,y)?.closest('#map'));
        })'''), width
        assert page.locator('#legend [data-lg-kind="主线"]').get_attribute('aria-pressed') == 'true'
        tabs.get_by_role('button', name='龙柱与结局').click()
        wire = page.locator('.thread-wire').filter(has_text='左殇二阶段')
        if width == 1280:
            point = wire.evaluate('''el=>{
                const p=el.querySelector('.visible'), n=p.getTotalLength();
                for(let i=1;i<20;i++){
                    const {x,y}=p.getPointAtLength(n*i/20).matrixTransform(p.getScreenCTM());
                    if(document.elementFromPoint(x,y)?.closest('.thread-wire')===el)return [x,y];
                }
                return null;
            }''')
            assert point is not None
            page.mouse.click(*point)
        else:
            wire.press('Enter')
        assert '龙柱五胜' in page.locator('.thread-list li.active').inner_text()
        if width == 320:
            page.keyboard.press('Escape')
        else:
            page.locator('#popup [data-thread-toggle]').click()
        assert page.evaluate('[model.scope,model.kind,cam.cx,cam.cy,cam.k]') == before
        assert page.locator('#poptitle').inner_text() == '破局'
        assert page.locator('.thread-wire').count() == 0
    page.set_viewport_size({'width': 1280, 'height': 860})
    page.reload()
    assert page.evaluate('''() => {
        const pairs = new Set(LINKS.map(([from, to]) => `${from}:${to}`));
        const declaredIds = THREAD_GROUPS.map(([id]) => id);
        const declaredKeys = new Set(THREAD_GROUPS.flatMap(([, , keys]) => keys));
        const independentIds = LINKS.filter(([from, to]) => !declaredKeys.has(`${from}:${to}`))
            .map(([from, to]) => `edge-${from}-${to}`);
        const groupIds = [...declaredIds, ...independentIds];
        return pairs.size === LINKS.length && new Set(groupIds).size === groupIds.length &&
            [...declaredKeys].every(key => pairs.has(key)) &&
            LINKS.every(([from, to], index) => {
                const view = PBZThread.computeView(from, null);
                const key = `${from}:${to}`;
                const expectedIds = THREAD_GROUPS.filter(([, , keys]) => keys.includes(key)).map(([id]) => id);
                if (!expectedIds.length) expectedIds.push(`edge-${from}-${to}`);
                const actualIds = (view.edges.get(index) ?? []).map(group => group.id);
                return actualIds.length === expectedIds.length && expectedIds.every(id => actualIds.includes(id));
            });
    }''')
    page.locator('[data-lg-kind="全部"]').click()
    page.locator('[data-pick="four-axes"]').dispatch_event('click')
    page.locator('#popup [data-thread-toggle]').click()
    assert {'m2','festering-secret','four-axes'} <= set(page.locator('.qnode').evaluate_all('xs=>xs.map(e=>e.dataset.pick)'))
    page.locator('#home').click()
    page.locator('.qnode[data-pick="lake"]').dispatch_event('click')
    page.locator('#popup [data-thread-toggle]').click()
    page.locator('#popup [data-thread-group="lake"]').click()
    assert page.locator('.thread-wire').count() == 7
    assert '无须先完成仪式' in page.locator('.thread-list').inner_text()
    page.locator('#home').click()
    page.locator('.qnode[data-pick="young-lan"]').dispatch_event('click')
    page.locator('#popup [data-thread-toggle]').click()
    assert page.locator('.thread-wire').count() == 1
    assert '回报兰公子' in page.locator('.thread-list').inner_text()
    page.locator('#home').click()
    unlinked = page.evaluate('quests.find(q=>!LINKS.some(e=>e.slice(0,2).includes(q.id))).id')
    page.locator(f'.qnode[data-pick="{unlinked}"]').dispatch_event('click')
    page.locator('#popup [data-thread-toggle]').click()
    assert '暂无已收录' in page.locator('#popup .p-body').inner_text()
    page.locator('[data-mode="collect"]').click()
    assert not page.locator('#atlas').evaluate('el=>el.classList.contains("thread-open")')


def check_collect_sites(page, output):
    page.set_viewport_size({'width': 1280, 'height': 860})
    page.reload()
    page.locator('#legend [data-lg-kind="收集"]').click()
    quests_to_check = page.evaluate("quests.filter(q=>q.kind==='收集').map(q=>[q.id,q.pins.map(p=>p[0])])")
    assert len(quests_to_check) == 9 and sum(len(pins)-1 for _,pins in quests_to_check) == 57
    for quest, pins in quests_to_check:
        page.locator(f'.qnode[data-pick="{quest}"]').dispatch_event('click')
        assert page.locator(f'.qnode[data-pick="{quest}"]').get_attribute('data-anchor-pin') == str(pins[0])
        actual = page.locator('[data-collect-site]').evaluate_all('xs=>xs.map(e=>+e.dataset.collectSite)')
        assert actual == pins[1:]
        assert page.locator('.collect-site-line').count() == len(actual)
        assert page.evaluate('''origin => {
            const [wx,wy]=mapPoint(origin);
            return [...document.querySelectorAll('.collect-site-line')].every(line=>{
                const a=line.getPointAtLength(0),b=line.getPointAtLength(line.getTotalLength());
                const [x,y]=mapPoint(+line.dataset.siteEdge);
                return Math.hypot(a.x-sx(wx),a.y-sy(wy))<.01&&Math.hypot(b.x-sx(x),b.y-sy(y))<.01;
            });
        }''', pins[0])
        assert page.evaluate('''pins=>{
            const nodes=[...$('collect-sites').children], base=layoutCam, scale=cam.k;
            const plate=document.querySelector('.qnode.picked .nameplate');
            return pins.every(id=>{
                $('popup').querySelector(`[data-locate="${id}"]`).click();
                return model.spot?.id===id && layoutCam===base && cam.k===scale &&
                    document.querySelector('.qnode.picked .nameplate')===plate &&
                    nodes.every((el,i)=>el===$('collect-sites').children[i]);
            });
        }''', pins), quest
        if quest == 'zhang-treasures':
            assert page.locator('.collect-site.is-item').count() == 16
            page.screenshot(path=output / 'collection-sites-1280.png')
        page.locator('#clear').click()
        assert page.locator('[data-collect-site]').count() == 0

    for width,height in [(1280,860),(728,800),(390,800),(320,568)]:
        page.set_viewport_size({'width':width,'height':height})
        page.reload()
        choose_layer(page, '收集')
        page.locator('.area-label[data-r="254"] text').click()
        quest=page.locator('.qnode[data-pick="zhang-treasures"]')
        assert '本区地点' in quest.locator('text').text_content()
        quest.locator('text').click()
        assert quest.get_attribute('data-anchor-pin') == '912421'
        snapshot=page.evaluate('''() => {
            window.collectionNodes=[...$('collect-sites').children];
            return [cam.k,model.scope,{...layoutCam},[...PBZModes.clDone]];
        }''')
        treasure = page.locator('[data-locate="911864"]')
        for step,pin in enumerate(['911864','914534','911864']):
            if step==2 and width==1280:
                page.locator(f'[data-collect-site="{pin}"]').press('Enter')
            else:
                page.locator(f'[data-locate="{pin}"]').click()
            page.wait_for_function('!frame && !target')
            assert page.evaluate('''() => {
                const tag=document.querySelector('.spot-tag').getBoundingClientRect(), dot=document.querySelector('.spot-dot').getBoundingClientRect();
                return [[tag.left+2,tag.top+2],[tag.right-2,tag.bottom-2],[(dot.left+dot.right)/2,(dot.top+dot.bottom)/2]].every(([x,y])=>document.elementFromPoint(x,y)?.closest('#map'));
            }'''), (width,pin)
            assert page.locator(f'[data-collect-site="{pin}"]').get_attribute('aria-pressed') == 'true'
            assert page.evaluate('''() => [cam.k,model.scope,{...layoutCam},[...PBZModes.clDone]]''') == snapshot
            assert page.evaluate('collectionNodes.every((el,i)=>el===$("collect-sites").children[i])')
            if page.locator('#reopen').is_visible():
                page.locator('#reopen').press('Enter')
                assert page.locator(f'[data-locate="{pin}"]').evaluate('e=>e===document.activeElement')
        assert treasure.get_attribute('aria-pressed') == 'true'
        page.screenshot(path=output / f'collect-focus-{width}.png')
        page.locator('[data-clear-collect-site]').click()
        assert page.locator('.spot-tag').count() == 0
        assert page.locator('.collect-site-line').count() == 20
        assert page.evaluate('collectionNodes.every((el,i)=>el===$("collect-sites").children[i])')
        page.locator('#popup [data-thread-toggle]').click()
        assert page.locator('.collect-site-line').count() == 0
        page.keyboard.press('Escape')
        assert page.locator('.collect-site-line').count() == 20
        if width == 320:
            treasure.click()
            page.locator('#legend [data-lg-kind="主线"]').click()
            assert page.locator('#legend [data-lg-kind="主线"]').get_attribute('aria-pressed') == 'true'


def run(output: Path) -> None:
    with sync_playwright() as engine:
        browser = engine.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page(viewport={'width': 1280, 'height': 860})
        page.set_default_timeout(4000)
        errors, external, codex_requests = [], [], []
        url = sys.argv[2] if len(sys.argv) > 2 else (ROOT / 'dist' / 'index.html').as_uri()
        origin = f"{urlparse(url).scheme}://{urlparse(url).netloc}" if url.startswith(('http:', 'https:')) else 'file://'
        def on_req(r):
            if urlparse(r.url).path.endswith(('/js/codex.js', '/data/entities.js')) or '/assets/codex/' in r.url:
                codex_requests.append(r.url)
            if r.url.startswith(('https:', 'http:')) and not r.url.startswith(origin):
                external.append(r.url)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('request', on_req)
        page.goto(url)
        assert page.get_by_role('navigation', name='地区快速切换').is_visible()
        assert page.locator('nav:not(#region-bar),aside,select,#list,#relations,#hint').count() == 0
        for kind, count in LAYER_TOTALS:
            page.locator(f'[data-lg-kind="{kind}"]').click()
            assert page.locator('.qnode').count() == count
        assert page.evaluate('''() => quests.length === byId.size && quests.every(q =>
            q.pins.length && q.pins.every(([id]) => marks[id] && regions[marks[id][0]]) &&
            q.refs.every(([area, row]) => GEO[2][area]?.[row])) &&
            LINKS.every(([a,b,type]) => byId.has(a) && byId.has(b) && LINK_META[type])''')
        assert page.evaluate('''() => {
            const q=byId.get('resonant-strings');
            return q.pins.length===6 && ['banyan','zhang-dens','zhang-treasures'].every(id=>
                new Set(byId.get(id).pins.map(([p])=>marks[p][0])).size>=4) &&
                ['fist-heart','use-against-them'].every(id=>marks[byId.get(id).pins[0][0]][0]===252);
        }''')

        check_quest_wire_anchors(page, output)
        check_label_anchors(page, output)
        check_zoom_motion(page)
        check_drag_pixels(page)
        check_pan_and_pinch(page)
        # 主线视图单击《05 死镇》：验证所有已有主线节点与区域名坐标零偏移（即使出现跨类关联节点《机关船》）
        snap_fn = '()=>Object.fromEntries([...document.querySelectorAll(".qnode:not(.guest) .nameplate")].map(r=>[r.closest(".qnode").dataset.pick,[r.x.baseVal.value,r.y.baseVal.value]]))'
        area_fn = '()=>[...document.querySelectorAll(".area-label text")].map(t=>[t.textContent,t.getAttribute("x"),t.getAttribute("y")])'
        main_before = page.evaluate(snap_fn)
        areas_before = page.evaluate(area_fn)
        page.locator('.qnode[data-pick="m5"] text').click()
        assert page.locator('#popup').is_visible()
        assert not page.locator('#scrim').is_visible()
        assert page.locator('.guest[data-pick="boat"]').count() == 1
        assert page.evaluate(snap_fn) == main_before
        assert page.evaluate(area_fn) == areas_before
        # 普通任务只更新勾选状态，不替换任务卡或相邻地图节点（选用无前置且不牵动关口灯态的 m1）。
        page.locator('#clear').click()
        page.locator('.qnode[data-pick="m1"] text').click()
        ordinary = page.locator('#popup .p-done[data-done="m1"]')
        ordinary_body = page.locator('#popup .p-body').element_handle()
        neighbor = page.locator('.qnode[data-pick="m2"]').element_handle()
        ordinary.focus()
        for pressed in ('true', 'false'):
            page.keyboard.press('Space')
            assert ordinary.get_attribute('aria-pressed') == pressed
            assert ordinary.evaluate('el => document.activeElement === el')
            assert ordinary_body.evaluate('el => el.isConnected')
            assert neighbor.evaluate('el => el.isConnected')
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

        # 更新关口会重绘地图和任务卡，但不能改变地图视角或卡片阅读位置，也要恢复键盘焦点。
        button = page.locator('#popup .p-done[data-done="m8"]')
        marker = page.locator('.qnode[data-pick="m8"]')
        body = page.locator('#popup .p-body')
        camera_before = page.evaluate('[cam.cx,cam.cy,cam.k]')
        button.focus()
        scroll_before = body.evaluate('el => {el.scrollTop = 120; return el.scrollTop}')
        assert scroll_before > 0
        for checked in (True, False):
            page.keyboard.press('Space')
            assert button.get_attribute('aria-pressed') == str(checked).lower()
            assert ('已完成' in button.inner_text()) == checked
            assert marker.evaluate("el=>el.classList.contains('done')") == checked
            assert ('已完成' in marker.get_attribute('aria-label')) == checked
            assert marker.locator('.node-ico').get_attribute('href') == ('#ico-check' if checked else '#ico-main')
            assert button.evaluate('el=>document.activeElement===el')
            assert body.evaluate('el => el.scrollTop') == scroll_before
            assert page.evaluate('[cam.cx,cam.cy,cam.k]') == camera_before
            assert page.evaluate(snap_fn) == main_before

        # 点击地图连线直接高亮 Popup 内对应关联条目
        page.locator('.wire-story text', has_text='玉儿重逢').click()
        assert page.locator('#popup .p-rel.active').count() == 1
        assert '不影响进入山庄' in page.locator('#popup .p-rel.active').inner_text()

        # 直接在 Popup 中点击关联任务无缝切换
        page.locator('#popup [data-pick="flower"]').click()
        assert page.locator('#poptitle').inner_text() == '血肉花'
        assert page.locator('[data-lg-kind="主线"]').get_attribute('aria-pressed') == 'true'
        page.locator('#clear').click()
        assert not page.locator('#popup').is_visible()
        assert page.locator('.guest,.wire').count() == 0

        # 切到全部并单击《幻术琵琶》：验证 Popup 位于独立层级，打开前后 graph 相机与标牌坐标不被挤压
        page.locator('[data-lg-kind="全部"]').click()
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

        # 逐一打开任务并验证每个实际地点按钮都定位到已核对的地标。
        assert page.evaluate('''Object.values(QUEST_DETAILS).every(d =>
            (d.loot ?? []).every(x => x[3] === null || marks[x[3]]) &&
            (d.npcs ?? []).every(x => x[2] === null || marks[x[2]]))''')
        ids = page.locator('.qnode').evaluate_all('(xs)=>xs.map(x=>x.dataset.pick)')
        pins = page.evaluate('quests.flatMap(q=>q.pins.map(([id])=>[q.id,id]))')
        coverage = page.evaluate('''() => {
            const checked = {quests: 0, pins: 0};
            for (const q of quests) {
                document.querySelector(`.qnode[data-pick="${q.id}"]`).dispatchEvent(new MouseEvent('click', {bubbles:true}));
                const panel = $('popup');
                const steps = panel.querySelectorAll('.p-steps li');
                if (panel.hidden || panel.querySelector('a') || !steps.length || $('poptitle').textContent !== q.name) break;
                const buttons = [...panel.querySelectorAll('[data-locate]')];
                if (buttons.length !== q.pins.length) break;
                checked.quests++;
                for (const [id] of q.pins) {
                    panel.querySelector(`[data-locate="${id}"]`).click();
                    const expectedAnchor = q.kind === '收集' ? q.pins[0][0] : id;
                    if (!panel.hidden && model.spot?.id === id && model.pin === expectedAnchor && anchor(q)[0] === expectedAnchor && $('spot').querySelector('.spot-dot')) checked.pins++;
                }
                $('clear').click();
            }
            return checked;
        }''')
        assert coverage == {'quests': 62, 'pins': len(pins)}, coverage
        assert page.evaluate('Object.entries(SCENES).every(([k,id])=>byId.get(k.split(":")[1]).pins.some(p=>p[0]===id))')
        page.locator('#home').click()
        check_regions(page)

        # 4 种屏宽无横向溢出、全图层标签无碰撞
        for width in [1280, 728, 390, 320]:
            page.set_viewport_size({'width': width, 'height': 800})
            page.reload()
            page.locator('[data-lg-kind="全部"]').click()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            pills = page.locator('#legend .lg-pill:visible').evaluate_all('''xs => xs.map(x => {
                const {width, height} = x.getBoundingClientRect();
                const style = getComputedStyle(x);
                return {width, height, radius: style.borderRadius, fits: x.scrollWidth <= x.clientWidth + 1};
            })''')
            assert len(pills) == 7 and all(p['fits'] and p['width'] > 0 and p['height'] >= 22 for p in pills), (width, pills)
            assert len({(round(p['height']), p['radius']) for p in pills}) == 1, (width, pills)
            if width <= 650:
                assert page.locator('.nameplate').count() == 0
                blocked = page.evaluate('''() => {
                    const toast = $('toast');
                    toast.hidden = false;
                    toast.textContent = '关口灯已开启：红点必清 · 黄圈后续 · 灰斜线已过';
                    const a = toast.getBoundingClientRect();
                    const hit = (sel) => [...document.querySelectorAll(sel)].some(el => {
                        const b = el.getBoundingClientRect();
                        if (!b.width || !b.height || getComputedStyle(el).visibility === 'hidden') return false;
                        return a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
                    });
                    const overlap = ['#map-dock','#tools','#top-hud','#legend','#mode-panel'].some(hit);
                    const off = a.left < 0 || a.right > innerWidth + 1 || a.top < 0 || a.bottom > innerHeight + 1;
                    toast.hidden = true;
                    toast.textContent = '';
                    return overlap || off;
                }''')
                assert not blocked, width
                if width == 390:
                    page.evaluate("pick(quests.find(q => q.kind === '主线').id)")
                    assert page.locator('#popup').is_visible()
                    assert page.locator('#spoiler-btn').evaluate('''el => {
                        const r = el.getBoundingClientRect();
                        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
                    }''')
                    page.keyboard.press('Escape')
                check_regions(page)
                page.screenshot(path=output / f'quest-overview-{width}.png')
                page.locator('.area-count[data-r="253"] text').click()
                page.screenshot(path=output / f'quest-region-{width}.png')
            else:
                assert page.locator('.nameplate').count() == 62
                if width == 1280:
                    page.screenshot(path=output / 'quest-overview-1280.png')
            rects = page.locator('.nameplate').evaluate_all('(rs)=>rs.map(r=>[r.x.baseVal.value,r.y.baseVal.value,r.width.baseVal.value,r.height.baseVal.value])')
            for i, (x, y, w, h) in enumerate(rects):
                for a, b, c, d in rects[i + 1:]:
                    assert not (x < a + c and a < x + w and y < b + d and b < y + h), (width, i)
            cam_m = page.evaluate('[cam.cx,cam.cy,cam.k]')
            all_before = page.evaluate(snap_fn)
            page.locator('.qnode[data-pick="lake"] text').click()
            assert page.evaluate('[cam.cx,cam.cy,cam.k]') == cam_m
            assert page.evaluate(snap_fn) == all_before
            assert page.locator('#popup [data-open-codex]').count() == 0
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
        page.wait_for_function('k=>cam.k>k', arg=k)
        for _ in range(12):
            page.evaluate('zoom(2)')
        page.wait_for_function('Math.abs(cam.k - maxZoom()) < 1e-6')
        assert page.locator('#plus').is_disabled()
        for _ in range(12):
            page.evaluate('zoom(0.5)')
        page.wait_for_function('Math.abs(cam.k - minZoom()) < 1e-6')
        assert page.evaluate('Math.abs(fitScale(FULL_BOUNDS) / cam.k - 1.2) < 1e-6')
        assert page.locator('#minus').is_disabled()
        page.locator('#home').click()
        assert not page.locator('#plus').is_disabled() and not page.locator('#minus').is_disabled()

        # 短屏跨区定位仍能看见标记，返回全图后只显示地区计数。
        check_cross_region_spot(page)

        # 玩法视图切片、跨区切换及位置直达
        check_gameplay_modes(page, output)
        check_resume_cross_region(page)
        check_tablet_focus(page)
        check_regional_modes(page)
        check_collect_location_label(page)
        check_navigation_layout(page, output)

        # 轻量胶囊筛选条、交互筛选与键盘操作
        page.set_viewport_size({'width': 1280, 'height': 800})
        page.locator('#modes [data-mode="quest"]').click()
        page.locator('#home').click()
        page.locator('#map').focus()
        page.keyboard.press('Home')
        page.keyboard.press('ArrowLeft')
        page.keyboard.press('Escape')
        assert page.locator('#legend').is_visible()
        assert page.locator('#legend a').count() == 0
        assert page.locator('#legend [data-lg-kind="收集"]').inner_text().strip() == '寻宝'
        assert page.locator('#modes [data-mode="collect"]').inner_text().strip() == '点位收集'
        legend_text = page.locator('#legend').inner_text()
        for label in ('全部', '主线', '迷局', '异闻', '寻宝', '隐已完成', '关口灯'):
            assert label in legend_text, label
        for removed in ('关系', '物品', '脉络', '材料', '线索', '通路', '结局', '定位', '防剧透'):
            assert removed not in legend_text, removed

        # 1) 筛选条点击任务分类切图层，再点回全部
        page.locator('#legend [data-lg-kind="迷局"]').click()
        assert page.locator('#legend [data-lg-kind="迷局"]').get_attribute('aria-pressed') == 'true'
        page.locator('#legend [data-lg-kind="迷局"]').click()
        assert page.locator('#legend [data-lg-kind="全部"]').get_attribute('aria-pressed') == 'true'

        # 选择任务后仍可查看道具和材料来源。
        page.locator('.qnode[data-pick="pipa"]').press('Enter')
        assert page.locator('#lines .wire-item').filter(has_text='破损琵琶').count() == 1
        assert page.locator('#lines .wire-mat').filter(has_text='琴弦').count() == 1
        assert page.get_by_role('button', name='脉络', exact=True).count() == 1
        page.locator('#clear').click()

        # 3) 筛选条点击「隐已完成」隐藏已勾选任务，并显示行内「复位」按钮
        before_nodes = page.locator('.qnode').count()
        page.locator('.qnode[data-pick="m1"] text').click()
        if page.locator('#popup .p-done[data-done="m1"]').get_attribute('aria-pressed') != 'true':
            page.locator('#popup .p-done[data-done="m1"]').click()
        page.locator('#clear').click()
        page.locator('#legend [data-lg-done]').click()
        assert page.locator('#legend [data-lg-done]').get_attribute('aria-pressed') == 'true'
        assert page.locator('#legend [data-lg-clear]').is_visible()
        assert page.locator('.qnode').count() < before_nodes
        page.locator('#legend [data-lg-clear]').click()
        assert page.locator('#legend [data-lg-done]').get_attribute('aria-pressed') == 'false'
        assert page.locator('.qnode').count() == before_nodes

        # 4) 宽屏右侧详情窗释放顶部空间（top ≈ 64px），中等桌面端自动避让筛选条，且选中地名/脉络无下划线
        page.locator('.area-label[data-r="254"] text').click()
        assert page.evaluate("getComputedStyle(document.querySelector('.area-current text')).textDecorationLine") == 'none'
        page.screenshot(path=output / 'region-current-1280.png')
        page.locator('.qnode[data-pick="m8"] text').click()
        page.wait_for_function("Math.abs(document.querySelector('#popup').getBoundingClientRect().top - 64) <= 2")
        page.set_viewport_size({'width': 1100, 'height': 800})
        page.wait_for_function("size.w === 1100 && document.querySelector('#popup').getBoundingClientRect().top >= document.querySelector('#legend').getBoundingClientRect().bottom + 6")
        page.set_viewport_size({'width': 1280, 'height': 800})
        page.wait_for_function("size.w === 1280 && Math.abs(document.querySelector('#popup').getBoundingClientRect().top - 64) <= 2")
        page.locator('#popup [data-thread-toggle]').click()
        assert page.evaluate("getComputedStyle(document.querySelector('.thread-list button[aria-current=\"true\"]')).textDecorationLine") == 'none'
        page.locator('#home').click()

        check_threads(page, output)
        check_collect_sites(page, output)
        assert not errors and not external and not codex_requests, (errors, external, codex_requests)
        print(f'通过：玩家速查卡片（物品/材料/线索/人物位置直达/进度勾选/零外链），零偏移，四档屏宽，{len(ids)} 个任务，{len(pins)} 处点位。外部请求 0，页面错误 0。')
        browser.close()


if __name__ == '__main__':
    run(Path(sys.argv[1]))
