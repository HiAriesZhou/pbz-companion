"""用本地预览验证防剧透入口；PBZ_TEST_URL 可指向另一份构建。"""

import json
import os
import re
from collections.abc import Iterator

import pytest
from playwright.sync_api import Browser, Page, expect, sync_playwright

URL = os.environ.get("PBZ_TEST_URL", "http://127.0.0.1:4173/").rstrip("/") + "/"


@pytest.fixture(scope="module")
def browser() -> Iterator[Browser]:
    with sync_playwright() as engine:
        with engine.chromium.launch(channel="chrome") as instance:
            yield instance


@pytest.fixture
def page(browser: Browser) -> Iterator[Page]:
    with browser.new_context(viewport={"width": 1280, "height": 860}) as context:
        current = context.new_page()
        errors: list[str] = []
        current.on("pageerror", lambda error: errors.append(str(error)))
        current.goto(URL)
        yield current
        assert not errors, errors


def enable(page: Page) -> None:
    page.locator("#spoiler-btn").click()
    expect(page.locator("#atlas")).to_have_attribute("data-spoiler-free", "true")


def open_archive(page: Page, tab: str = "journey") -> None:
    page.locator("#compendium-btn").click()
    expect(page.locator("#compendium-modal")).to_be_visible()
    btn = page.locator(f'#compendium-modal [data-cp-tab="{tab}"]')
    if btn.get_attribute("aria-selected") != "true":
        btn.click()


def test_map_and_future_quest(page: Page) -> None:
    expect(page.locator('#areas [data-r="258"]')).to_have_count(1)
    enable(page)
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)
    expect(page.locator('#region-bar [data-region-jump="258"]')).to_be_hidden()
    expect(page.locator('#labels [data-pick="m9"]')).to_have_count(0)
    expect(page.locator('#labels [data-pick="m1"]')).to_have_count(1)
    page.goto(URL + "#quest=m9")
    expect(page.locator("#popup [data-reveal-quest]")).to_be_visible()
    expect(page.locator('#popup [data-done="m9"]')).to_have_count(0)
    page.locator("#popup [data-reveal-quest]").click()
    expect(page.locator("#popup .p-intro")).to_be_visible()
    expect(page.locator('#popup [data-done="m9"]')).to_have_count(0)
    expect(page.locator("#popup [data-thread-toggle]")).to_have_count(0)
    page.locator("#clear").click()
    page.reload()
    expect(page.locator("#popup .p-intro")).to_have_count(0)
    page.goto(URL + "#quest=young-mistress")
    expect(page.locator("#popup [data-reveal-quest]")).to_be_visible()
    expect(page.locator("#collect-sites [data-collect-site]")).to_have_count(0)


def test_sparse_progress_does_not_unlock_ending(page: Page) -> None:
    # 模拟旧备份/外部导入产生的稀疏进度（仅 m9 已勾而前置关口未勾），防剧透不得提前解锁终章区域。
    page.goto(URL)
    page.evaluate("() => localStorage.setItem('pbz_progress_v2:quest:m9', '1')")
    page.reload()
    enable(page)
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)
    page.goto(URL + "#quest=m3")
    expect(page.locator('#popup [data-done="m3"]')).to_be_visible()
    page.locator('#popup [data-done="m3"]').click()
    expect(page.locator('#areas [data-r="253"]')).to_have_count(1)
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)


@pytest.mark.parametrize(
    ("mode", "row", "map_marker"),
    [
        ("speedrun", "[data-sr-card]", "[data-sr-step]"),
        ("collect", "[data-cl-row]", "[data-cl-focus]"),
    ],
)
def test_modes_require_reveal(page: Page, mode: str, row: str, map_marker: str) -> None:
    mode_button = page.locator(f'#modes [data-mode="{mode}"]')
    mode_button.click()
    expect(page.locator(f"#mode-panel {row}").first).to_be_attached()
    page.locator('#modes [data-mode="quest"]').click()
    enable(page)
    page.goto(URL + f"#mode={mode}")
    panel = page.locator("#mode-panel")
    expect(panel.locator(row)).to_have_count(0)
    expect(page.locator(f"#map {map_marker}")).to_have_count(0)
    panel.locator("[data-mode-reveal]").click()
    expect(panel.locator(row).first).to_be_attached()
    panel.locator("[data-mode-conceal]").click()
    expect(panel.locator(row)).to_have_count(0)
    mode_button.click()
    page.locator('#modes [data-mode="quest"]').click()
    mode_button.click()
    expect(panel.locator("[data-mode-reveal]")).to_be_visible()


def test_search_matches_only_visible_task_fields(page: Page) -> None:
    page.locator("#search-btn").click()
    query = page.locator("#search-input")
    query.fill("武装")
    expect(page.locator("#search-list .srch-item").first).to_be_visible()
    query.press("ArrowDown")
    second_title = page.locator('#search-list [data-srch-idx="1"] .srch-title')
    page.set_viewport_size({"width": 1260, "height": 860})
    expect(page.locator("#search-list .srch-item.active .srch-title")).to_have_text(
        second_title.inner_text()
    )
    page.locator("#search-close").click()
    enable(page)
    page.locator("#search-btn").click()
    query.fill("武装")
    expect(page.locator("#search-list .srch-item")).to_have_count(0)
    query.fill("逆流而上")
    expect(page.locator("#search-list .srch-title").first).to_have_text("逆流而上")
    query.fill("断魂")
    expect(page.locator("#search-list .srch-item")).to_have_count(0)


def test_rollback_clears_sidebar_location(page: Page) -> None:
    page.set_viewport_size({"width": 800, "height": 860})
    enable(page)
    page.goto(URL + "#quest=blood")
    expect(page.locator("#popup")).not_to_contain_text("结局分支")
    page.goto(URL + "#quest=m3")
    page.locator('#popup [data-done="m3"]').click()
    page.goto(URL + "#quest=m7")
    page.get_by_role("button", name="地点 2", exact=True).click()
    expect(page.locator("#pinbar #reopen")).to_be_visible()
    open_archive(page, "journey")
    page.locator('#compendium-modal [data-ov-quest="m3"]').click()
    page.locator("#compendium-close").click()
    expect(page.locator("#pinbar")).to_be_hidden()
    expect(page.locator('#labels [data-pick="m7"]')).to_have_count(0)


def test_disabling_spoiler_restores_link_target(page: Page) -> None:
    enable(page)
    page.goto(URL + "#mode=speedrun&route=duanhun-main&step=duanhun-main-913995")
    expect(page.locator("[data-mode-reveal]")).to_be_visible()
    page.locator("#spoiler-btn").click()
    expect(page.locator("[data-sr-route]")).to_have_value("duanhun-main")
    expect(page.locator(".sr-step.active [data-sr-done]")).to_have_attribute(
        "data-sr-done", "duanhun-main-913995"
    )


def test_compendium_hides_unreviewed_content(page: Page) -> None:
    enable(page)
    open_archive(page, "achievements")
    ordinary = page.locator('[data-ach-card="ach-032"]')
    expect(ordinary.locator("[data-ach-reveal]")).to_be_attached()
    expect(ordinary.locator(".cp-ach-guide")).to_have_count(0)
    page.locator('[data-cp-tab="builds"]').click()
    expect(page.locator(".cp-build-card")).to_have_count(0)
    page.locator('[data-bd-sub="arsenal"]').click()
    expect(page.locator(".cp-ar-card")).to_have_count(0)
    page.locator('[data-cp-tab="lore"]').click()
    expect(page.locator(".cp-spoiler-gate")).to_be_visible()
    page.locator("[data-wiki-reveal]").click()
    expect(page.locator(".cp-spoiler-gate")).to_have_count(0)
    page.locator("#compendium-close").click()
    open_archive(page, "lore")
    expect(page.locator(".cp-spoiler-gate")).to_be_visible()


def test_journal_hides_future_region_names(page: Page) -> None:
    enable(page)
    open_archive(page, "journey")
    journey_pane = page.locator('#compendium-modal [data-cp-pane="journey"]')
    expect(journey_pane.locator("[data-ov-reveal-phase]").first).to_be_visible()
    expect(journey_pane).not_to_contain_text("枷笼山")
    page.locator('#compendium-modal [data-cp-tab="archive"]').click()
    archive_pane = page.locator('#compendium-modal [data-cp-pane="archive"]')
    expect(archive_pane.locator('[data-ov-region="251"]')).to_be_visible()
    expect(archive_pane.locator('[data-ov-region="258"]')).to_have_count(0)
    page.locator('#compendium-modal [data-cp-tab="journey"]').click()
    journey_pane.locator('[data-ov-tab="ending"]').click()
    expect(journey_pane).not_to_contain_text("湖心秘密")


def test_mobile_collection_link_and_slot_change(page: Page) -> None:
    page.set_viewport_size({"width": 390, "height": 844})
    enable(page)
    page.goto(URL + "#mode=collect&region=258")
    panel = page.locator("#mode-panel")
    expect(panel.locator("[data-mode-reveal]")).to_be_visible()
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)
    page.wait_for_function('''() => {
        const panel = document.querySelector('#mode-panel').getBoundingClientRect();
        const tools = document.querySelector('#tools').getBoundingClientRect();
        return panel.height <= 113 && tools.bottom < panel.top;
    }''')
    panel.locator("[data-mode-reveal]").click()
    expect(panel.locator("[data-cl-row]").first).to_be_attached()
    expect(page.locator("#atlas")).to_have_attribute("data-scope", "region")
    page.locator("#compendium-btn").click()
    page.locator("[data-ov-open-slots]").click()
    page.locator('[data-ov-slot-create="blank"]').click()
    page.locator("#compendium-close").click()
    expect(panel.locator("[data-mode-reveal]")).to_be_visible()
    expect(panel.locator("[data-cl-row]")).to_have_count(0)
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)


def test_other_tab_reset_conceals_revealed_task(page: Page) -> None:
    enable(page)
    page.goto(URL + "#quest=m1")
    page.locator('#popup [data-done="m1"]').click()
    page.goto(URL + "#quest=m4")
    page.locator("#popup [data-reveal-quest]").click()
    expect(page.locator("#popup .p-intro")).to_be_visible()
    other = page.context.new_page()
    other.goto(URL)
    other.locator("#compendium-btn").click()
    other.locator("[data-ov-open-slots]").click()
    reset = other.locator("[data-ov-reset]")
    reset.click()
    reset.click()
    expect(page.locator("#popup [data-reveal-quest]")).to_be_visible()
    expect(page.locator("#popup .p-intro")).to_have_count(0)


def test_revealed_guide_pin_keeps_location(page: Page) -> None:
    enable(page)
    page.locator("#compendium-btn").click()
    page.locator('[data-cp-tab="builds"]').click()
    page.locator('[data-bd-sub="arsenal"]').click()
    page.locator('[data-bd-reveal="arsenal"]').click()
    page.locator('[data-cp-jump-pin="912267"]').click()
    expect(page.locator("#spot .spot-text")).to_have_text("地点 2")
    assert page.evaluate("model.spot.id") == 912267


def test_enabling_in_another_tab_masks_open_view(page: Page) -> None:
    other = page.context.new_page()
    other.goto(URL + "#mode=speedrun")
    expect(other.locator("[data-sr-card]").first).to_be_attached()
    enable(page)
    expect(other.locator("#atlas")).to_have_attribute("data-spoiler-free", "true")
    expect(other.locator("[data-sr-card]")).to_have_count(0)
    expect(other.locator("[data-mode-reveal]")).to_have_text(re.compile("含剧透"))


def test_steam_sync_preserves_spoiler_mask_and_slot_toggle(page: Page) -> None:
    page.route(
        "**/api/steam/achievements*",
        lambda route: route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body='{"steamId":"76561197960265770","personaName":"影境行者","fetchedAt":1765944000000,"unlocked":{"ACH_001":1765900000,"ACH_032":1765903600}}',
        ),
    )
    enable(page)
    open_archive(page, "achievements")
    page.locator("#cp-steam-input").fill("42")
    page.locator("[data-steam-bind]").click()

    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    expect(page.locator(".cp-steam-name")).to_have_text("影境行者")
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("2/66")

    masked_card = page.locator('[data-ach-card="ach-032"]')
    expect(masked_card).to_have_class(re.compile(r"\bdone\b"))
    expect(masked_card.locator(".cp-ach-chk")).to_have_attribute("aria-pressed", "true")
    expect(masked_card.locator(".cp-badge-steam")).to_be_visible()
    expect(masked_card.locator(".cp-ach-name")).to_have_text("含剧透成就")
    expect(masked_card.locator("[data-ach-reveal]")).to_be_visible()
    expect(masked_card.locator(".cp-ach-guide")).to_have_count(0)

    slot_toggle = page.locator("[data-steam-toggle-slot]")
    slot_toggle.click()
    expect(slot_toggle).to_have_attribute("aria-pressed", "true")
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("0/66")
    expect(masked_card.locator(".cp-badge-steam")).to_have_count(0)

    slot_toggle.click()
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("2/66")

    page.locator("[data-steam-unlink]").click()
    expect(page.locator('[data-steam-bar="unbound"]')).to_be_visible()
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("0/66")


def test_steam_sync_meta_achievement_focus_and_slot_lifecycle(page: Page) -> None:
    import json

    all_65 = {f"ACH_{i:03d}": 1765900000 + i for i in range(1, 66)}
    payload_65 = json.dumps({
        "steamId": "76561197960265770",
        "personaName": "影境行者",
        "fetchedAt": 1765944000000,
        "unlocked": all_65,
    })

    def handle_route(route) -> None:
        if "id=bad" in route.request.url:
            route.fulfill(
                status=400,
                content_type="application/json; charset=utf-8",
                body=json.dumps({"error": "invalid_input", "message": "无效输入"}),
            )
            return
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=payload_65,
        )

    page.route("**/api/steam/achievements*", handle_route)
    open_archive(page, "achievements")

    # 1. 绑定失败时焦点保持在 #cp-steam-input，不掉落至 body
    steam_input = page.locator("#cp-steam-input")
    steam_input.fill("bad!")
    steam_input.press("Enter")
    expect(page.locator(".cp-steam-msg.error")).to_be_visible()
    assert page.evaluate("document.activeElement?.id") == "cp-steam-input"

    # 2. Steam 返回 65/66（未解锁 ACH_066）时，ach-066 不得被 auto 误判为已完成
    steam_input.fill("42")
    steam_input.press("Enter")
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("65/66")
    meta_card = page.locator('[data-ach-card="ach-066"]')
    expect(meta_card).not_to_have_class(re.compile(r"\bdone\b"))
    expect(meta_card.locator(".cp-ach-chk")).to_have_attribute("aria-pressed", "false")
    expect(meta_card.locator(".ov-row-tag")).to_have_text("其余成就 65/65")

    # 3. 在成就搜索框输入时，后台 Steam 通知不得销毁搜索框或抢走焦点
    search = page.locator("#cp-ach-search")
    search.click()
    search.fill("逆天")
    assert page.evaluate("document.activeElement?.id") == "cp-ach-search"
    page.evaluate("window.PBZSteam.syncNow()")
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    assert page.evaluate("document.activeElement?.id") == "cp-ach-search"
    expect(search).to_have_value("逆天")

    # 4. 空白新档默认隔离 Steam 叠加；删除后再新建复制档复用 slotId 不应残留旧忽略状态
    page.evaluate("""() => {
      const r1 = window.PBZProgress.createSlot({ name: '二周目' });
      if (window.PBZSteam.isAppliedToSlot(r1.slot.id) !== false) throw new Error('expected blank slot to isolate Steam by default');
      window.PBZProgress.deleteSlot(r1.slot.id);
      if (window.PBZSteam.isAppliedToSlot(r1.slot.id) !== true) throw new Error('deleteSlot should clear ignoredSlots entry');
      const r2 = window.PBZProgress.createSlot({ name: '复制档', copyFrom: 'slot-1' });
      if (r2.slot.id !== r1.slot.id) throw new Error('expected slot reuse');
      if (window.PBZSteam.isAppliedToSlot(r2.slot.id) !== true) throw new Error('ignoredSlots leaked across slot reuse');
    }""")


def test_steam_sync_ux_privacy_guide_retry_and_filter(page: Page) -> None:
    import json

    requests: list[str] = []
    stage = {"mode": "private"}

    def handle_route(route) -> None:
        requests.append(route.request.url)
        if stage["mode"] == "private":
            route.fulfill(
                status=403,
                content_type="application/json; charset=utf-8",
                body=json.dumps({"error": "profile_private", "message": "未公开"}),
            )
            return
        unlocked = {"ACH_001": 1765900000, "ACH_032": 1765903600}
        if stage["mode"] == "updated":
            unlocked["ACH_002"] = 1765907200
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=json.dumps({
                "steamId": "76561197960265770",
                "personaName": "影境行者",
                "fetchedAt": 1765944000000,
                "unlocked": unlocked,
            }),
        )

    page.route("**/api/steam/achievements*", handle_route)
    enable(page)
    open_archive(page, "achievements")

    # 1. 折叠指引可展开，且同步失败重绘后保持展开
    help_details = page.locator(".cp-steam-help")
    help_details.locator("summary").click()
    assert help_details.evaluate("el => el.open") is True

    page.locator("#cp-steam-input").fill("好友代码：42")
    page.locator("[data-steam-bind]").click()

    expect(page.locator("[data-steam-private-guide]")).to_be_visible()
    expect(page.locator("[data-steam-retry]")).to_be_visible()
    assert page.locator(".cp-steam-help").evaluate("el => el.open") is True
    assert "force=1" not in requests[-1]

    # 2. 点击「我已设为公开，立即重试」带 force=1，成功后 Toast 含防剧透遮罩提示
    stage["mode"] = "public"
    page.locator("[data-steam-retry]").click()
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    assert "force=1" in requests[-1]
    expect(page.locator("#toast")).to_contain_text("已同步 2/66 项成就")
    expect(page.locator("#toast")).to_contain_text("未揭开成就仍保持遮罩")

    # 3. 已绑定栏「只看剩余 N 项」与工具栏隐藏已完成按钮联动
    remain_btn = page.locator(".cp-steam-link-btn[data-ach-hide-done]")
    expect(remain_btn).to_have_text("只看剩余 64 项")
    remain_btn.click()
    expect(remain_btn).to_have_text("显示全部")
    expect(page.locator('.cp-toolbar [data-ach-hide-done]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('[data-ach-card="ach-001"]')).to_have_count(0)
    remain_btn.click()
    expect(page.locator('[data-ach-card="ach-001"]')).to_have_count(1)

    # 4. 手动同步新增 1 项时 Toast 展示增量反馈
    stage["mode"] = "updated"
    page.locator("[data-steam-sync]").click()
    expect(page.locator("#toast")).to_contain_text("新增 1 项（共 3/66）")

    # 5. 跨设备同步说明明确提示不含 Steam 绑定
    page.locator("[data-ov-open-slots]").click()
    expect(page.locator(".ov-sync-sec")).to_contain_text("不包含 Steam 账号绑定")


def test_steam_derives_map_progress_and_preserves_unmatched(page: Page) -> None:
    import json

    def handle_route(route) -> None:
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=json.dumps({
                "steamId": "76561197960265770",
                "personaName": "影境行者",
                "fetchedAt": 1765944000000,
                # ACH_001 无地图映射；ACH_058 倒推 young-mistress + m1..m3 + m4:0 + 5 收集 + 速通
                "unlocked": {
                    "ACH_001": 1765900000,
                    "ACH_058": 1765903600,
                },
            }),
        )

    page.route("**/api/steam/achievements*", handle_route)

    # 1. 绑定前先手动勾选无前置且无法由本次 Steam 成就匹配的任务 purge-sect，确认后续保留
    page.goto(URL + "#quest=purge-sect")
    expect(page.locator('#popup [data-done="purge-sect"]')).to_be_visible()
    page.locator('#popup [data-done="purge-sect"]').click()
    expect(page.locator('#popup [data-done="purge-sect"]')).to_have_attribute("aria-pressed", "true")
    page.locator("#popup .p-close").click()

    # 2. 绑定 Steam 并同步，检查成就计数严格为 2/66（不因倒推任务反向循环虚构未解锁成就）
    open_archive(page, "achievements")
    page.locator("#cp-steam-input").fill("42")
    page.locator("[data-steam-bind]").click()
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    expect(page.locator('[data-cp-badge="achievements"]')).to_have_text("2/66")
    derived_badge = page.locator("[data-steam-derived]")
    expect(derived_badge).to_be_visible()
    expect(derived_badge).to_contain_text("4 任务")
    expect(derived_badge).to_contain_text("5 收集")
    expect(page.locator("#toast")).to_contain_text("已推算地图进度")
    page.locator("#compendium-close").click()

    # 3. 切回地图检查倒推的任务、步骤与收集品标记
    page.goto(URL + "#quest=m1")
    done_m1 = page.locator('#popup .p-done[data-done="m1"]')
    expect(done_m1).to_have_attribute("aria-pressed", "true")
    expect(done_m1).to_have_class(re.compile(r"\bderived\b"))
    expect(page.locator("#popup .p-steam-badge")).to_have_text("Steam 推算")
    expect(page.locator("#popup .p-step-box").first).to_have_class(re.compile(r"\bderived\b"))

    # 精确单步推导：m4 未完成，但第一步 m4:0 为 Steam 推算完成，第二步未完成
    page.goto(URL + "#quest=m4")
    expect(page.locator('#popup .p-done[data-done="m4"]')).to_have_attribute("aria-pressed", "false")
    expect(page.locator('#popup [data-step-toggle="m4:0"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('#popup [data-step-toggle="m4:0"] .p-step-box')).to_have_class(re.compile(r"\bderived\b"))
    expect(page.locator('#popup [data-step-toggle="m4:1"]')).to_have_attribute("aria-pressed", "false")

    # 4. 手动取消 Steam 推导项 m1，立即清除推算样式与徽章，刷新页面后保持未完成不反弹，而 m2 与手动项 purge-sect 仍在
    page.goto(URL + "#quest=m1")
    done_m1_btn = page.locator('#popup .p-done[data-done="m1"]')
    done_m1_btn.click()
    expect(done_m1_btn).to_have_attribute("aria-pressed", "false")
    expect(done_m1_btn).not_to_have_class(re.compile(r"\bderived\b"))
    expect(done_m1_btn).not_to_have_attribute("title", re.compile("Steam"))
    expect(page.locator("#popup .p-steam-badge")).to_have_count(0)
    page.reload()
    page.goto(URL + "#quest=m1")
    expect(page.locator('#popup .p-done[data-done="m1"]')).to_have_attribute("aria-pressed", "false")
    expect(page.locator('#popup .p-done[data-done="m1"]')).not_to_have_class(re.compile(r"\bderived\b"))
    expect(page.locator("#popup .p-steam-badge")).to_have_count(0)
    page.goto(URL + "#quest=m2")
    expect(page.locator('#popup .p-done[data-done="m2"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('#popup .p-done[data-done="m2"]')).to_have_class(re.compile(r"\bderived\b"))
    page.goto(URL + "#quest=purge-sect")
    expect(page.locator('#popup .p-done[data-done="purge-sect"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('#popup .p-done[data-done="purge-sect"]')).not_to_have_class(re.compile(r"\bderived\b"))
    page.locator("#popup .p-close").click()

    # 5. 速通与全收集视图同步反映 Steam 推算状态
    page.locator('#modes [data-mode="speedrun"]').click()
    page.locator("#mode-panel select[data-sr-route]").select_option("valley-main")
    expect(page.locator("#mode-panel .sr-chk.on.derived").first).to_be_visible()
    page.locator('#modes [data-mode="collect"]').click()
    expect(page.locator("#mode-panel .cl-check.on.derived").first).to_be_visible()
    page.locator('#modes [data-mode="quest"]').click()

    # 6. 开启「仅看本档进度」后，推导项全部撤回，仅保留手动项 cry；关闭后恢复
    open_archive(page, "achievements")
    page.locator("[data-steam-toggle-slot]").click()
    expect(page.locator("[data-steam-derived]")).to_have_count(0)
    page.locator("#compendium-close").click()
    page.goto(URL + "#quest=m2")
    expect(page.locator('#popup .p-done[data-done="m2"]')).to_have_attribute("aria-pressed", "false")
    page.goto(URL + "#quest=purge-sect")
    expect(page.locator('#popup .p-done[data-done="purge-sect"]')).to_have_attribute("aria-pressed", "true")
    page.locator("#popup .p-close").click()

    # 恢复后验证清空本档进度彻底归零且刷新不反弹
    open_archive(page, "achievements")
    page.locator("[data-steam-toggle-slot]").click()
    expect(page.locator("[data-steam-derived]")).to_be_visible()

    page.locator("[data-ov-open-slots]").click()
    page.locator("[data-ov-reset]").click()
    page.locator("[data-ov-reset]").click()
    page.locator("#compendium-close").click()
    page.reload()
    page.goto(URL + "#quest=m2")
    expect(page.locator('#popup .p-done[data-done="m2"]')).to_have_attribute("aria-pressed", "false")
    page.goto(URL + "#quest=purge-sect")
    expect(page.locator('#popup .p-done[data-done="purge-sect"]')).to_have_attribute("aria-pressed", "false")


def test_manual_prereq_cascade_and_undo(page: Page) -> None:
    # 1. 手动勾选主线 m5，自动补齐必经前置 m1..m4 并提供「撤销」按钮
    page.goto(URL + "#quest=m5")
    page.locator('#popup .p-done[data-done="m5"]').click()
    expect(page.locator('#popup .p-done[data-done="m5"]')).to_have_attribute("aria-pressed", "true")
    for qid in ("m1", "m2", "m3", "m4", "m5"):
        expect(page.locator(f'.qnode[data-pick="{qid}"]')).to_have_class(re.compile(r"\bdone\b"))
    toast = page.locator("#toast")
    expect(toast).to_contain_text("已同步完成 4 项前置任务")
    undo_btn = page.locator("#toast [data-toast-action]")
    expect(undo_btn).to_be_visible()
    undo_btn.click()
    for qid in ("m1", "m2", "m3", "m4", "m5"):
        expect(page.locator(f'.qnode[data-pick="{qid}"]')).not_to_have_class(re.compile(r"\bdone\b"))

    # 2. 重新勾选 m5 后取消勾选 m5：不反向回退已完成的 m1..m4
    page.locator('#popup .p-done[data-done="m5"]').click()
    expect(page.locator('.qnode[data-pick="m4"]')).to_have_class(re.compile(r"\bdone\b"))
    page.locator('#popup .p-done[data-done="m5"]').click()
    expect(page.locator('.qnode[data-pick="m5"]')).not_to_have_class(re.compile(r"\bdone\b"))
    for qid in ("m1", "m2", "m3", "m4"):
        expect(page.locator(f'.qnode[data-pick="{qid}"]')).to_have_class(re.compile(r"\bdone\b"))

    # 3. 半程边边界：勾选 blood 自动补齐 m7/red 等必经前置，但绝不误补 lake 或 m8
    page.goto(URL + "#quest=blood")
    page.locator('#popup .p-done[data-done="blood"]').click()
    state = page.evaluate("() => ({blood: done.has('blood'), m7: done.has('m7'), red: done.has('red'), lake: done.has('lake'), m8: done.has('m8')})")
    assert state == {"blood": True, "m7": True, "red": True, "lake": False, "m8": False}, state

    # 4. 清空后验证流程步骤级联（m4:1 -> m4:0 + m1..m3）与一键撤销
    page.evaluate("() => { localStorage.clear(); }")
    page.reload()
    page.goto(URL + "#quest=m4")
    page.locator('#popup [data-step-toggle="m4:1"]').click()
    expect(page.locator('#popup [data-step-toggle="m4:0"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('#popup [data-step-toggle="m4:1"]')).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("() => ['m1', 'm2', 'm3'].every(id => done.has(id)) && !done.has('m4')")
    page.locator("#toast [data-toast-action]").click()
    assert page.evaluate("() => ['m1', 'm2', 'm3'].every(id => !done.has(id)) && !stepDone.has('m4:0') && !stepDone.has('m4:1')")

    # 5. 速通步骤级联（sr-pz-2 -> sr-pz-1 + m1..m4）与一键撤销
    page.goto(URL)
    page.locator('#modes [data-mode="speedrun"]').click()
    page.locator('#mode-panel [data-sr-done="sr-pz-2"]').click()
    assert page.evaluate("() => PBZModes.srDone.has('sr-pz-1') && PBZModes.srDone.has('sr-pz-2') && ['m1', 'm2', 'm3', 'm4'].every(id => done.has(id))")
    page.locator("#toast [data-toast-action]").click()
    assert page.evaluate("() => !PBZModes.srDone.has('sr-pz-1') && !PBZModes.srDone.has('sr-pz-2') && ['m1', 'm2', 'm3', 'm4'].every(id => !done.has(id))")

    # 6. 防剧透开启时，标记当前阶段任务 m3 正常补齐 m1..m2，且不提前解锁后续未到区域
    page.locator('#modes [data-mode="quest"]').click()
    enable(page)
    page.goto(URL + "#quest=m3")
    page.locator('#popup .p-done[data-done="m3"]').click()
    assert page.evaluate("() => ['m1', 'm2', 'm3'].every(id => done.has(id))")
    expect(page.locator('#areas [data-r="258"]')).to_have_count(0)

    # 7. 与 Steam 推算叠加共存：Steam 已推算 m1..m3 后手动勾选 m4，不覆盖 m1 的 Steam 推算徽章，撤销 m4 亦不误清 m1
    page.evaluate("() => { localStorage.clear(); }")
    page.reload()

    def handle_steam(route):
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=json.dumps({
                "steamId": "76561197960265770",
                "personaName": "影境行者",
                "fetchedAt": 1765944000000,
                "unlocked": {"ACH_058": 1765903600},
            }),
        )

    page.route("**/api/steam/achievements*", handle_steam)
    open_archive(page, "achievements")
    page.locator("#cp-steam-input").fill("42")
    page.locator("[data-steam-bind]").click()
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    page.locator("#compendium-close").click()

    page.goto(URL + "#quest=m5")
    page.locator('#popup .p-done[data-done="m5"]').click()
    # m1..m3 原本就由 Steam 推算完成，因此仅同步补齐 m4（1 项）且 m1 保持 Steam 推算标记
    expect(page.locator("#toast")).to_contain_text("已同步完成 1 项前置任务")
    assert page.evaluate("() => questStore.isDerived('m1') && !questStore.isManual('m1') && questStore.isManual('m4') && questStore.isManual('m5')")
    page.locator("#toast [data-toast-action]").click()
    assert page.evaluate("() => done.has('m1') && questStore.isDerived('m1') && !done.has('m4') && !done.has('m5')")


def test_review_round1_e2e_regressions(page: Page) -> None:
    # 1. 防剧透模式下速通面板揭开后，勾选未到阶段速通步骤必须被拦截且不触发前置级联
    enable(page)
    page.locator('#modes [data-mode="speedrun"]').click()
    page.locator('#mode-panel [data-mode-reveal]').click()
    page.locator('#mode-panel [data-sr-done="sr-pz-4"]').click()
    expect(page.locator("#toast")).to_contain_text("尚未到此阶段，不能标记此速通步骤完成")
    assert page.evaluate("() => !PBZModes.srDone.has('sr-pz-4') && !done.has('m6') && !done.has('m1')")
    page.locator('#modes [data-mode="quest"]').click()

    # 2. 搜索框聚焦时，跨标签开启防剧透必须立即遮罩隐藏成就，不得因输入聚焦跳过重绘
    page.locator("#spoiler-btn").click()
    expect(page.locator("#atlas")).to_have_attribute("data-spoiler-free", "false")
    open_archive(page, "achievements")
    search = page.locator("#cp-ach-search")
    search.focus()
    expect(page.locator('[data-ach-card="ach-002"]')).to_contain_text("逆行不逆心")
    page.evaluate("""() => {
      localStorage.setItem('pbz_spoiler_free_v1', '1');
      window.dispatchEvent(new StorageEvent('storage', { key: 'pbz_spoiler_free_v1', newValue: '1', storageArea: localStorage }));
    }""")
    expect(page.locator("#atlas")).to_have_attribute("data-spoiler-free", "true")
    expect(page.locator('[data-ach-card="ach-002"]')).not_to_contain_text("逆行不逆心")
    expect(page.locator('[data-ach-card="ach-002"] [data-ach-reveal="ach-002"]')).to_be_visible()
    page.locator("#compendium-close").click()

    # 3. 防剧透开启 + Steam 推算解锁未来任务 young-mistress，手动取消勾选后弹窗立即重锁（隐藏 .p-done）
    def handle_steam(route):
        route.fulfill(
            status=200,
            content_type="application/json; charset=utf-8",
            body=json.dumps({
                "steamId": "76561197960265770",
                "personaName": "影境行者",
                "fetchedAt": 1765944000000,
                "unlocked": {"ACH_058": 1765903600},
            }),
        )

    page.route("**/api/steam/achievements*", handle_steam)
    open_archive(page, "achievements")
    page.locator("#cp-steam-input").fill("42")
    page.locator("[data-steam-bind]").click()
    expect(page.locator('[data-steam-bar="bound"]')).to_be_visible()
    page.locator("#compendium-close").click()

    # 取消关口锚点 m3 使防剧透阶段回到 0，此时 Steam 推算出的 young-mistress 属于未来任务但仍可取消勾选；取消后弹窗必须重锁（隐藏 .p-done）
    page.goto(URL + "#quest=m3")
    page.locator('#popup .p-done[data-done="m3"]').click()
    page.goto(URL + "#quest=young-mistress")
    expect(page.locator('#popup .p-done[data-done="young-mistress"]')).to_be_visible()
    page.locator('#popup .p-done[data-done="young-mistress"]').click()
    expect(page.locator('#popup .p-done[data-done="young-mistress"]')).to_have_count(0)
    expect(page.locator("#popup [data-reveal-quest]")).to_be_visible()
    page.locator("#popup .p-close").click()

    # 4. 联动撤销守卫 + 弹窗焦点陷阱允许 Tab 到达 Toast 撤销按钮
    page.locator("#spoiler-btn").click()
    page.evaluate("() => { localStorage.clear(); }")
    page.reload()
    page.goto(URL + "#quest=m5")
    page.locator('#popup .p-done[data-done="m5"]').click()
    undo_btn = page.locator("#toast [data-toast-action]")
    expect(undo_btn).to_be_visible()

    # 从弹窗最后一个焦点元素按 Tab 应能落到 Toast 撤销按钮
    reached_toast = False
    for _ in range(40):
        page.keyboard.press("Tab")
        if page.evaluate("() => document.activeElement?.matches('#toast [data-toast-action]')"):
            reached_toast = True
            break
    assert reached_toast, "弹窗打开时 Tab 应可到达可见 Toast 的撤销按钮"

    # 中途发生其它进度变更后，较早的联动撤销按钮必须拒绝回退并保留新状态
    page.evaluate("() => { questStore.toggle('cry'); }")
    undo_btn.click()
    expect(page.locator("#toast")).to_contain_text("进度已发生新变更，无法撤销较早的联动操作")
    assert page.evaluate("() => done.has('m5') && done.has('m4') && done.has('cry')")





