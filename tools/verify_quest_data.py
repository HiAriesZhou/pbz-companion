"""在临时副本中回归任务数据。安装 Playwright 和 Chrome 后也检查任务卡。"""
from contextlib import closing
from importlib.util import find_spec
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
MISSING_PIN = 999999


class QuestDataTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix='pbz-quest-data-')
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in ('assets', 'data', 'js'):
            shutil.copytree(ROOT / name, self.root / name)
        for name in ('LICENSE', '_headers', 'app.js', 'geography.js', 'map.css', 'modes.css',
                     'quests.js', 'shell.html', 'style.css', 'tools/build.py'):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, target)
        self.quests = self.root / 'quests.js'

    def build(self, *args):
        # Python 自带的标准库应足以构建；PATH 中没有 Node 或其他构建工具。
        return subprocess.run([sys.executable, '-I', self.root / 'tools/build.py', *args],
                              cwd=self.root, env={**os.environ, 'PATH': ''},
                              capture_output=True, text=True, encoding='utf-8', timeout=15)

    def replace(self, old, new):
        source = self.quests.read_text(encoding='utf-8')
        self.assertEqual(source.count(old), 1, old)
        self.quests.write_text(source.replace(old, new, 1), encoding='utf-8')

    def assert_build_rejected(self, *diagnostics):
        result = self.build()
        self.assertNotEqual(result.returncode, 0, '构建错误地接受了无效地标')
        for text in ('玩法数据无效', *diagnostics):
            self.assertIn(str(text), result.stderr)
        self.assertFalse((self.root / 'dist' / 'index.html').exists())

    def test_rebuild_removes_only_retired_codex_output(self):
        dist = self.root / 'dist'
        old_files = [dist / name for name in ('js/codex.js', 'data/entities.js', 'assets/brand-mark.svg',
                                              'assets/codex/npc-yuer.svg', 'assets/codex/wpn-pipa.svg')]
        for path in old_files:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('旧产物', encoding='utf-8')
        codex = dist / 'assets' / 'codex'
        keep = codex / 'keep.svg'
        keep.write_text('不是图鉴生成的文件', encoding='utf-8')
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(all(not path.exists() for path in old_files))
        self.assertTrue(keep.is_file(), '不应删除同目录的非图鉴文件')
        self.assertEqual(keep.read_text(encoding='utf-8'), '不是图鉴生成的文件')
        keep.unlink()
        self.assertEqual(self.build().returncode, 0)
        self.assertFalse(codex.exists(), '可以移除已经空了的旧图鉴目录')

    def test_build_distributes_license_verbatim(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        deployed = self.root / 'dist' / 'LICENSE'
        self.assertTrue(deployed.is_file(), '部署目录缺少 MIT 许可证')
        self.assertEqual(deployed.read_bytes(), (self.root / 'LICENSE').read_bytes())

    def test_build_distributes_headers_verbatim(self) -> None:
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        deployed = self.root / 'dist' / '_headers'
        self.assertEqual(deployed.read_bytes(), (self.root / '_headers').read_bytes())

    def test_build_rejects_headers_symlink_without_writing_target(self) -> None:
        dist = self.root / 'dist'
        dist.mkdir()
        target = self.root / 'keep.txt'
        target.write_text('保留此文件', encoding='utf-8')
        (dist / '_headers').symlink_to(target)
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('构建输出是符号链接：dist/_headers', result.stderr)
        self.assertEqual(target.read_text(encoding='utf-8'), '保留此文件')

    def test_build_requires_regular_license_output(self):
        dist = self.root / 'dist'
        dist.mkdir()
        (dist / 'LICENSE').symlink_to(self.root / 'LICENSE')
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('构建输出是符号链接：dist/LICENSE', result.stderr)

    def test_build_requires_regular_script_directory(self):
        dist = self.root / 'dist'
        (dist / 'shared').mkdir(parents=True)
        (dist / 'js').symlink_to('shared', target_is_directory=True)
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('构建输出是符号链接：dist/js', result.stderr)
        self.assertEqual(list((dist / 'shared').iterdir()), [])

    def test_share_image_supports_local_and_deployed_urls(self):
        dist = self.root / 'dist'
        for args, base in (((), ''), (('--site-url', 'https://example.test/guide'), 'https://example.test/guide/')):
            with self.subTest(base=base):
                result = self.build(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                html = (dist / 'index.html').read_text(encoding='utf-8')
                image = 'assets/og-image.jpg'
                self.assertRegex(html, rf'<meta property="og:image" content="{re.escape(base + image)}\?v=[0-9a-f]{{8}}">')
                self.assertEqual((dist / image).read_bytes(), (self.root / image).read_bytes())
                if base:
                    self.assertIn(f'<meta property="og:url" content="{base}">', html)

    def test_thread_group_rejects_unknown_edge(self):
        self.replace("'flower:m8'", "'flower:m88'")
        self.assert_build_rejected('脉络', '玉儿', 'flower:m88')

    def test_thread_group_rejects_reversed_edge(self):
        self.replace("'flower:m8'", "'m8:flower'")
        self.assert_build_rejected('脉络', '玉儿', 'm8:flower')

    def test_build_keeps_unpinned_card_entries(self):
        self.replace("loot:[['item','巨凶斧'", r"loot:[['clue','未确认地点','引号\'和分号;',null] /* 注释 ; */, ['item','巨凶斧'")
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.root / 'dist' / 'index.html').is_file())
        self.assertEqual((self.root / 'dist' / 'data' / 'quests.js').read_bytes(), self.quests.read_bytes())

    def test_cui_delivery_and_headband_have_distinct_locations(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        output = (self.root / 'dist' / 'data' / 'quests.js').read_text(encoding='utf-8')
        self.assertRegex(output, r"\['陆解元（小翠父母）','[^']*先交付遗物[^']*',914655\]")
        self.assertRegex(output, r"\['mat','白山派头带','[^']*战前[^']*交付遗物[^']*击败力者与锯者后[^']*',914062\]")
        self.assertIn("[914655,'小翠父母']", output)

    @unittest.skipUnless(find_spec('playwright'), '未安装 Playwright，跳过浏览器任务卡检查')
    def test_card_relations_use_roles_instead_of_edge_direction(self):
        from playwright.sync_api import sync_playwright

        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        with sync_playwright() as engine, closing(engine.chromium.launch(channel='chrome', headless=True)) as browser:
            page = browser.new_page(viewport={'width': 1280, 'height': 800})
            page.goto((self.root / 'dist' / 'index.html').as_uri())

            def groups(quest):
                page.evaluate('(id) => pick(id)', quest)
                return page.locator('#popup .p-sec:has(.p-rel)').evaluate_all('''sections =>
                    Object.fromEntries(sections.map(section => [section.querySelector('h3').textContent,
                        [...section.querySelectorAll('.p-rel .f-kind')].map(badge => badge.textContent)]))''')

            for quest, expected in {
                'm3': {'后续影响': ['破损琵琶'], '可选内容': ['六瓣记忆花', '虚空的六朵花']},
                'pipa': {'前置条件': ['破损琵琶'], '材料与任务物品': ['琴弦', '琴头'],
                         '后续影响': ['驱雾入枷笼山', '驱雾开泣声门', '市集楼门驱雾']},
                'm9': {'结局分支关联': ['终战分支', '左殇二阶段'], '可选内容': ['小翠后续']},
                'm8': {'后续影响': ['入庄见龙柱', '森林落雪后回塔', '森林落雪后切磋'], '相关剧情': ['玉儿重逢']},
                'bai-xue': {'材料与任务物品': ['后街小院钥匙']},
            }.items():
                with self.subTest(quest=quest):
                    self.assertEqual(groups(quest), expected)

    def test_unknown_primary_landmark(self):
        self.replace("[911723,'溪谷起点']", f"[{MISSING_PIN},'溪谷起点']")
        self.assert_build_rejected('任务 m1', '逆流而上', '主地标', MISSING_PIN)

    def test_unknown_secondary_landmark(self):
        self.replace("[912267,'大瀑布决战']", f"[{MISSING_PIN},'大瀑布决战']")
        self.assert_build_rejected('任务 m2', '相关地点', MISSING_PIN)

    def test_unknown_card_item_landmark(self):
        source = self.quests.read_text(encoding='utf-8')
        row = re.search(r"\['mat','白山派头带','[^']+',\d+\]", source)
        self.assertIsNotNone(row)
        self.replace(row[0], f"{row[0].rsplit(',', 1)[0]},{MISSING_PIN}]")
        self.assert_build_rejected('任务 cui', '道具与线索', '白山派头带', MISSING_PIN)

    def test_invalid_card_character_landmark_is_not_unpinned(self):
        self.replace("'溪谷头目，击败后取得巨凶斧',null", "'溪谷头目，击败后取得巨凶斧',0")
        self.assert_build_rejected('任务 m1', '相关人物', '斧老大', '地标编号 0')

    def test_only_javascript_null_can_omit_a_landmark(self):
        self.replace("'溪谷头目，击败后取得巨凶斧',null", "'溪谷头目，击败后取得巨凶斧',None")
        self.assert_build_rejected('quests.js', 'QUEST_DETAILS', '不是有效的数据字面量')

    def test_missing_relation_role_cannot_break_the_popup(self):
        self.replace("'击败追命取得，可钩上塔顶拿钥匙','prereq'", "'击败追命取得，可钩上塔顶拿钥匙'")
        self.assert_build_rejected('m2', 'val', '缺少关系类型')

    def test_unknown_relation_landmark(self):
        self.replace("'m9:cui':914655", f"'m9:cui':{MISSING_PIN}")
        self.assert_build_rejected('任务 cui', '与 m9 的关系地点', MISSING_PIN)

    def test_relation_landmark_must_belong_to_target_quest(self):
        self.replace("'m9:cui':914655", "'m9:cui':913992")
        self.assert_build_rejected('m9:cui', '任务 cui', 913992)

    def test_scene_requires_an_existing_relation(self):
        self.replace("'m9:cui':914655", "'m6:cui':914655")
        self.assert_build_rejected('m6:cui', 914655, '没有对应的任务关系')

    def test_unknown_route_start_names_quest_and_landmark(self):
        path = self.root / 'data' / 'routes.json'
        routes = json.loads(path.read_text(encoding='utf-8'))
        start = routes[0]['steps'][0]
        start['pinId'] = MISSING_PIN
        path.write_text(json.dumps(routes), encoding='utf-8')
        self.assert_build_rejected(f"任务 {start['questId']}", start['id'], MISSING_PIN)


if __name__ == '__main__':
    unittest.main()
