"""用本地预览验证防剧透入口；PBZ_TEST_URL 可指向另一份构建。"""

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
    page.locator("[data-lg-spoiler]").click()
    expect(page.locator("#atlas")).to_have_attribute("data-spoiler-free", "true")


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
    page.goto(URL + "#quest=m9")
    page.locator('#popup [data-done="m9"]').click()
    page.locator("#clear").click()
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
    page.locator("#overview-btn").click()
    page.locator('#overview-body [data-ov-quest="m3"]').click()
    page.locator("#overview-close").click()
    expect(page.locator("#pinbar")).to_be_hidden()
    expect(page.locator('#labels [data-pick="m7"]')).to_have_count(0)


def test_disabling_spoiler_restores_link_target(page: Page) -> None:
    enable(page)
    page.goto(URL + "#mode=speedrun&route=duanhun-main&step=duanhun-main-913995")
    expect(page.locator("[data-mode-reveal]")).to_be_visible()
    page.locator("#overview-btn").click()
    page.locator(".ov-head [data-ov-spoiler]").click()
    page.locator("#overview-close").click()
    expect(page.locator("[data-sr-route]")).to_have_value("duanhun-main")
    expect(page.locator(".sr-step.active [data-sr-done]")).to_have_attribute(
        "data-sr-done", "duanhun-main-913995"
    )


def test_compendium_hides_unreviewed_content(page: Page) -> None:
    enable(page)
    page.locator("#compendium-btn").click()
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
    page.locator("#compendium-btn").click()
    page.locator('[data-cp-tab="lore"]').click()
    expect(page.locator(".cp-spoiler-gate")).to_be_visible()


def test_journal_hides_future_region_names(page: Page) -> None:
    enable(page)
    page.locator("#overview-btn").click()
    body = page.locator("#overview-body")
    expect(body.locator("[data-ov-reveal-phase]").first).to_be_visible()
    expect(body).not_to_contain_text("枷笼山")
    page.locator('[data-ov-tab="regions"]').click()
    expect(body.locator('[data-ov-region="251"]')).to_be_visible()
    expect(body.locator('[data-ov-region="258"]')).to_have_count(0)
    page.locator('[data-ov-tab="ending"]').click()
    expect(body).not_to_contain_text("湖心秘密")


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
    page.locator("#overview-btn").click()
    page.locator("[data-ov-open-slots]").click()
    page.locator('[data-ov-slot-create="blank"]').click()
    page.locator("#overview-close").click()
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
    other.locator("#overview-btn").click()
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
