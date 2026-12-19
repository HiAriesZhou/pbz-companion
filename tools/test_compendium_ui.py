"""验证影境藏经阁布局、弹簧切页、键盘无障碍与异步刷新的回归测试。"""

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


def open_compendium(page: Page, tab: str | None = None) -> None:
    page.locator("#compendium-btn").click()
    expect(page.locator("#compendium-modal")).to_be_visible()
    if tab:
        btn = page.locator(f'#compendium-modal [data-cp-tab="{tab}"]')
        if btn.get_attribute("aria-selected") != "true":
            btn.click()
            page.wait_for_timeout(520)


def test_tab_pill_animates_mid_flight_from_rest(page: Page) -> None:
    open_compendium(page)
    page.wait_for_timeout(120)

    samples = page.evaluate(
        """() => new Promise(resolve => {
          const pill = document.querySelector('#compendium-modal .cp-tabs-indicator');
          const startBtn = document.querySelector('#compendium-modal [data-cp-tab="journey"]');
          const targetBtn = document.querySelector('#compendium-modal [data-cp-tab="lore"]');
          const parseX = el => {
            const m = getComputedStyle(el).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([\\d.-]+)/);
            return m ? parseFloat(m[1]) : 0;
          };
          const startX = parseX(pill);
          const targetX = targetBtn.offsetLeft;
          const baseMinW = Math.min(startBtn.offsetWidth, targetBtn.offsetWidth);
          const xs = [];
          const widths = [];
          let frames = 0;
          targetBtn.click();
          const step = () => {
            xs.push(parseX(pill));
            widths.push(pill.getBoundingClientRect().width);
            frames += 1;
            if (frames < 14) {
              requestAnimationFrame(step);
            } else {
              resolve({ startX, targetX, baseMinW, xs, widths });
            }
          };
          requestAnimationFrame(step);
        })"""
    )

    assert samples["targetX"] > samples["startX"] + 80
    mid_frames = [
        x for x in samples["xs"]
        if samples["startX"] + 4 < x < samples["targetX"] - 15
    ]
    assert mid_frames, f"胶囊从静止切换时发生瞬移，未出现中间帧：{samples}"

    page.wait_for_timeout(550)
    settled_x = page.evaluate(
        """() => {
          const pill = document.querySelector('#compendium-modal .cp-tabs-indicator');
          const targetBtn = document.querySelector('#compendium-modal [data-cp-tab="lore"]');
          const m = getComputedStyle(pill).transform.match(/matrix\\([^,]+,[^,]+,[^,]+,[^,]+,\\s*([\\d.-]+)/);
          return { x: m ? parseFloat(m[1]) : 0, targetX: targetBtn.offsetLeft };
        }"""
    )
    assert abs(settled_x["x"] - settled_x["targetX"]) <= 2.0


def test_mid_slide_tab_focus_does_not_corrupt_body_scroll_left(page: Page) -> None:
    open_compendium(page)
    page.wait_for_timeout(80)

    overflow_x = page.evaluate("() => getComputedStyle(document.getElementById('compendium-body')).overflowX")
    assert overflow_x == "clip"

    page.locator('#compendium-modal [data-cp-tab="lore"]').click()
    for _ in range(6):
        page.keyboard.press("Tab")
    mid_scroll_left = page.evaluate("() => document.getElementById('compendium-body').scrollLeft")
    assert mid_scroll_left == 0

    page.wait_for_timeout(600)
    end_scroll_left = page.evaluate("() => document.getElementById('compendium-body').scrollLeft")
    assert end_scroll_left == 0


def test_search_auto_expand_cards_can_collapse_and_preserve_focus(page: Page) -> None:
    open_compendium(page, "achievements")

    ach_target = page.evaluate(
        """() => {
          const items = (typeof ACHIEVEMENTS_DATA !== 'undefined' ? ACHIEVEMENTS_DATA.items : []) || [];
          for (const it of items) {
            if (it.apiName && it.guide && !(`${it.name} ${it.condition}`).toLowerCase().includes(it.apiName.toLowerCase())) {
              return { id: it.id, query: it.apiName };
            }
          }
          return null;
        }"""
    )
    assert ach_target is not None

    search = page.locator("#cp-ach-search")
    search.fill(ach_target["query"])
    card = page.locator(f'[data-ach-card="{ach_target["id"]}"]')
    expect(card).to_have_class(re.compile(r"\bexpanded\b"))

    btn = card.locator(f'[data-ach-expand="{ach_target["id"]}"]')
    btn.focus()
    page.keyboard.press("Enter")

    expect(card).not_to_have_class(re.compile(r"\bexpanded\b"))
    focused_expand = page.evaluate("() => document.activeElement?.getAttribute('data-ach-expand')")
    assert focused_expand == ach_target["id"]

    search.fill("")
    expect(page.locator(f'[data-ach-card="{ach_target["id"]}"]')).not_to_have_class(re.compile(r"\bexpanded\b"))

    page.locator('#compendium-modal [data-cp-tab="builds"]').click()
    page.wait_for_timeout(550)
    bd_target = page.evaluate(
        """() => {
          const builds = (typeof BUILDS_DATA !== 'undefined' ? BUILDS_DATA.builds : []) || [];
          for (const bd of builds) {
            const front = `${bd.name} ${bd.subtitle} ${bd.stage} ${bd.weapons.join(' ')} ${bd.arms.join(' ')} ${bd.gear}`.toLowerCase();
            const token = (bd.core || '').split(/[，。、；\\s]+/).find(w => w.length >= 2 && !front.includes(w.toLowerCase()));
            if (token) return { id: bd.id, query: token };
          }
          return null;
        }"""
    )
    assert bd_target is not None

    bd_search = page.locator("#cp-bd-search")
    bd_search.fill(bd_target["query"])
    bd_card = page.locator(f'[data-bd-card="{bd_target["id"]}"]')
    expect(bd_card).to_have_class(re.compile(r"\bexpanded\b"))

    bd_btn = bd_card.locator(f'[data-bd-expand="{bd_target["id"]}"]')
    bd_btn.focus()
    page.keyboard.press("Enter")

    expect(bd_card).not_to_have_class(re.compile(r"\bexpanded\b"))
    focused_bd = page.evaluate("() => document.activeElement?.getAttribute('data-bd-expand')")
    assert focused_bd == bd_target["id"]

    bd_search.fill("")
    expect(page.locator(f'[data-bd-card="{bd_target["id"]}"]')).not_to_have_class(re.compile(r"\bexpanded\b"))


def test_first_open_with_target_id_expands_achievement(page: Page) -> None:
    target_id = page.evaluate(
        """() => {
          const items = (typeof ACHIEVEMENTS_DATA !== 'undefined' ? ACHIEVEMENTS_DATA.items : []) || [];
          const item = items.find(it => it.guide);
          if (!item) return '';
          window.PBZCompendium.open('achievements', item.id);
          return item.id;
        }"""
    )
    assert target_id
    expect(page.locator(f'[data-ach-card="{target_id}"]')).to_have_class(re.compile(r"\bexpanded\b"))


def test_roving_tabindex_arrow_keys_and_reveal_focus(page: Page) -> None:
    page.locator("#spoiler-btn").click()
    expect(page.locator("#atlas")).to_have_attribute("data-spoiler-free", "true")
    open_compendium(page)

    journey_tab = page.locator('#compendium-modal [data-cp-tab="journey"]')
    ach_tab = page.locator('#compendium-modal [data-cp-tab="achievements"]')
    archive_tab = page.locator('#compendium-modal [data-cp-tab="archive"]')
    builds_tab = page.locator('#compendium-modal [data-cp-tab="builds"]')
    lore_tab = page.locator('#compendium-modal [data-cp-tab="lore"]')

    expect(journey_tab).to_have_attribute("tabindex", "0")
    expect(ach_tab).to_have_attribute("tabindex", "-1")
    expect(archive_tab).to_have_attribute("tabindex", "-1")
    expect(builds_tab).to_have_attribute("tabindex", "-1")
    expect(lore_tab).to_have_attribute("tabindex", "-1")

    journey_tab.focus()
    page.keyboard.press("ArrowRight")
    expect(ach_tab).to_have_attribute("aria-selected", "true")
    expect(ach_tab).to_have_attribute("tabindex", "0")
    expect(journey_tab).to_have_attribute("tabindex", "-1")

    page.keyboard.press("End")
    expect(lore_tab).to_have_attribute("aria-selected", "true")
    expect(lore_tab).to_have_attribute("tabindex", "0")

    page.keyboard.press("Home")
    expect(journey_tab).to_have_attribute("aria-selected", "true")

    page.keyboard.press("ArrowRight")
    expect(ach_tab).to_have_attribute("aria-selected", "true")
    page.wait_for_timeout(520)

    reveal_btn = page.locator("#cp-ach-list [data-ach-reveal]").first
    expect(reveal_btn).to_be_visible()
    target_id = reveal_btn.get_attribute("data-ach-reveal")
    assert target_id
    reveal_btn.focus()
    page.keyboard.press("Enter")

    focused_inside = page.evaluate(
        """id => {
          const active = document.activeElement;
          const card = document.querySelector(`[data-ach-card="${CSS.escape(id)}"]`);
          return Boolean(active && card && card.contains(active) && active !== document.body);
        }""",
        target_id,
    )
    assert focused_inside


def test_async_refresh_preserves_builds_pillars_and_lore_scroll(page: Page) -> None:
    open_compendium(page)
    page.locator('#compendium-modal [data-cp-tab="builds"]').click()
    page.wait_for_timeout(550)

    pillars = page.locator(".cp-pillars-fold")
    pillars.locator("summary").click()
    assert pillars.evaluate("el => el.open") is True

    page.evaluate("() => window.PBZCompendium.refresh()")
    assert page.locator(".cp-pillars-fold").evaluate("el => el.open") is True

    page.locator('#compendium-modal [data-cp-tab="lore"]').click()
    page.wait_for_timeout(550)
    page.evaluate(
        """() => {
          const wrap = document.getElementById('cp-wiki-article-wrap');
          if (wrap) wrap.scrollTop = 120;
          window.PBZCompendium.refresh();
        }"""
    )
    preserved_scroll = page.evaluate("() => document.getElementById('cp-wiki-article-wrap')?.scrollTop ?? -1")
    assert preserved_scroll >= 100


def test_hover_transparency_single_gap_and_narrow_mobile_tabs(browser: Browser) -> None:
    with browser.new_context(viewport={"width": 1280, "height": 860}) as context:
        page = context.new_page()
        page.goto(URL)
        open_compendium(page, "achievements")

        builds_tab = page.locator('#compendium-modal [data-cp-tab="builds"]')
        builds_tab.hover()
        bg = builds_tab.evaluate("el => getComputedStyle(el).backgroundColor")
        assert bg in ("rgba(0, 0, 0, 0)", "transparent"), bg

        gap = page.evaluate(
            """() => {
              const meter = document.querySelector('.cp-ach-meter').getBoundingClientRect();
              const bar = document.querySelector('.cp-steam-bar').getBoundingClientRect();
              return Math.round(bar.top - meter.bottom);
            }"""
        )
        assert 8 <= gap <= 12, f"规则收起时应为单倍 10px 间距，实际为 {gap}px"

    with browser.new_context(viewport={"width": 320, "height": 640}) as narrow_ctx:
        narrow_page = narrow_ctx.new_page()
        narrow_page.goto(URL)
        narrow_page.evaluate(
            """() => {
              const items = (typeof ACHIEVEMENTS_DATA !== 'undefined' ? ACHIEVEMENTS_DATA.items : []) || [];
              for (const it of items) {
                localStorage.setItem('pbz_progress_v2:achieve:' + it.id, '1');
              }
            }"""
        )
        narrow_page.reload()
        open_compendium(narrow_page)
        narrow_page.wait_for_timeout(120)

        overflow_report = narrow_page.evaluate(
            """() => {
              const tabs = document.querySelector('#compendium-modal .cp-tabs');
              const tr = tabs.getBoundingClientRect();
              return [...tabs.querySelectorAll('button[data-cp-tab]')].map(btn => {
                const br = btn.getBoundingClientRect();
                return {
                  tab: btn.dataset.cpTab,
                  scrollW: btn.scrollWidth,
                  clientW: btn.clientWidth,
                  rightOverflow: br.right - tr.right,
                };
              });
            }"""
        )
        assert len(overflow_report) == 5
        for row in overflow_report:
            assert row["scrollW"] <= row["clientW"] + 1, row
            assert row["rightOverflow"] <= 1, row


def test_modal_close_buttons_use_icon_and_escape_key_still_closes(page: Page) -> None:
    expect(page.locator("#overview-btn")).to_have_count(0)
    expect(page.locator("#overview-modal")).to_have_count(0)
    modals = [
        ("#search-btn", "#search-modal", "#search-close"),
        ("#compendium-btn", "#compendium-modal", "#compendium-close"),
    ]
    for trigger_sel, modal_sel, close_sel in modals:
        page.locator(trigger_sel).click()
        modal = page.locator(modal_sel)
        expect(modal).to_be_visible()

        close_btn = page.locator(close_sel)
        expect(close_btn.locator("svg use")).to_have_attribute("href", "#ico-close")
        assert (close_btn.inner_text() or "").strip() == ""
        expect(close_btn).to_have_attribute("title", "关闭 (Esc)")

        # Esc 键关闭仍可用
        page.keyboard.press("Escape")
        expect(modal).to_be_hidden()

        # 点击叉号按钮也可关闭
        page.locator(trigger_sel).click()
        expect(modal).to_be_visible()
        close_btn.click()
        expect(modal).to_be_hidden()


def test_unified_archive_hub_and_canvas_simplification(page: Page) -> None:
    # 画布已移除独立手札按钮和冗余全图文字。GitHub 与作者入口固定在主界面，不放进攻略档案。
    expect(page.locator("#overview-btn")).to_have_count(0)
    expect(page.locator("#site-credits")).to_be_visible()
    expect(page.locator("#github-link")).to_be_visible()
    expect(page.locator("#github-link")).to_have_attribute("href", "https://github.com/HiAriesZhou/pbz-companion")
    expect(page.locator("#author-link")).to_be_visible()
    expect(page.locator("#author-link")).to_have_attribute("href", "https://www.arieszhou.com/")
    expect(page.locator("#site-credits .author-credit")).to_have_text("Made with ❤️ by")
    expect(page.locator("#author-link img")).to_be_visible()
    expect(page.locator("#tools #home svg use")).to_have_attribute("href", "#ico-recenter")
    assert (page.locator("#tools #home").inner_text() or "").strip() == ""

    # 顶栏统一防剧透按钮常驻可见且跨模式可用
    expect(page.locator("#spoiler-btn")).to_be_visible()
    expect(page.locator("#legend")).to_be_visible()
    page.locator('#modes [data-mode="speedrun"]').click()
    expect(page.locator("#legend")).to_be_hidden()
    expect(page.locator("#spoiler-btn")).to_be_visible()
    page.locator('#modes [data-mode="quest"]').click()
    expect(page.locator("#legend")).to_be_visible()

    # G 键开关红线与结局，B 键开关 Steam 全成就
    page.keyboard.press("g")
    expect(page.locator("#compendium-modal")).to_be_visible()
    expect(page.locator('#compendium-modal [data-cp-tab="journey"]')).to_have_attribute("aria-selected", "true")
    expect(page.locator("#compendium-modal .modal-gh-link")).to_have_count(0)
    expect(page.locator("#site-credits")).to_be_visible()
    expect(page.locator("#compendium-modal [data-cp-spoiler]")).to_have_count(0)

    # 头部存档胶囊点击切至「存档与进度 -> 多周目存档与备份」
    page.locator("#compendium-modal [data-ov-open-slots]").click()
    expect(page.locator('#compendium-modal [data-cp-tab="archive"]')).to_have_attribute("aria-selected", "true")
    expect(page.locator('#compendium-modal [data-ov-tab="backup"]')).to_have_attribute("aria-selected", "true")

    # 编辑存档名称时按 Esc 仅取消重命名，不关闭外层模态窗；再按一次 Esc 才关闭
    page.locator("#compendium-modal [data-ov-slot-edit]").first.click()
    edit_input = page.locator("#ov-slot-edit-name")
    expect(edit_input).to_be_visible()
    edit_input.focus()
    page.keyboard.press("Escape")
    expect(edit_input).to_have_count(0)
    expect(page.locator("#compendium-modal")).to_be_visible()

    # 按 B 切至成就，再按 B 关闭弹窗
    page.keyboard.press("Escape")
    expect(page.locator("#compendium-modal")).to_be_hidden()
    page.keyboard.press("b")
    expect(page.locator("#compendium-modal")).to_be_visible()
    expect(page.locator('#compendium-modal [data-cp-tab="achievements"]')).to_have_attribute("aria-selected", "true")
    page.keyboard.press("b")
    expect(page.locator("#compendium-modal")).to_be_hidden()

    # 兼容旧版深链别名（backup -> archive/backup）
    page.goto(URL + "#compendium=backup")
    expect(page.locator("#compendium-modal")).to_be_visible()
    expect(page.locator('#compendium-modal [data-cp-tab="archive"]')).to_have_attribute("aria-selected", "true")
    expect(page.locator('#compendium-modal [data-ov-tab="backup"]')).to_have_attribute("aria-selected", "true")

