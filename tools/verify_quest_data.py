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
        for name in ('LICENSE', '_headers', 'app.js', 'compendium.css', 'geography.js', 'manifest.webmanifest',
                     'map.css', 'modes.css', 'shell.html', 'style.css', 'tools/build.py'):
            target = self.root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, target)
        self.quests = self.root / 'data' / 'quests.json'

    def build(self, *args):
        # Python 自带的标准库应足以构建；PATH 中没有 Node 或其他构建工具。
        return subprocess.run([sys.executable, '-I', self.root / 'tools/build.py', *args],
                              cwd=self.root, env={**os.environ, 'PATH': ''},
                              capture_output=True, text=True, encoding='utf-8', timeout=15)

    def mutate_quests(self, mutator):
        data = json.loads(self.quests.read_text(encoding='utf-8'))
        mutator(data)
        self.quests.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')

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
        self.replace('"flower:m8"', '"flower:m88"')
        self.assert_build_rejected('脉络', '玉儿', 'flower:m88')

    def test_thread_group_rejects_reversed_edge(self):
        self.replace('"flower:m8"', '"m8:flower"')
        self.assert_build_rejected('脉络', '玉儿', 'm8:flower')

    def test_checkpoint_rejects_unknown_quest(self):
        self.mutate_quests(lambda data: data['checkpoints'][0]['quests'].append('ghost-quest'))
        self.assert_build_rejected('关口 cp-white-snake', 'ghost-quest')

    def test_checkpoint_anchor_must_be_main_quest(self):
        def set_anchor(data):
            data['checkpoints'][1]['anchorQuest'] = 'lake'
        self.mutate_quests(set_anchor)
        self.assert_build_rejected('关口 cp-manor', '锚点', 'lake')

    def test_checkpoint_rejects_quest_in_two_gates(self):
        self.mutate_quests(lambda data: data['checkpoints'][2]['quests'].append('lake'))
        self.assert_build_rejected('任务 lake', 'cp-manor', 'cp-duanhun')

    def test_guardrail_rejects_unknown_quest(self):
        def bad_quest(data):
            data['guardrails'][0]['questId'] = 'missing-quest'
        self.mutate_quests(bad_quest)
        self.assert_build_rejected('防错过红线', 'missing-quest')

    def test_guardrail_rejects_invalid_kind(self):
        def bad_kind(data):
            data['guardrails'][0]['kind'] = 'spoiler'
        self.mutate_quests(bad_kind)
        self.assert_build_rejected('防错过红线', '类型无效', 'spoiler')

    def test_guardrail_rejects_out_of_range_phase(self):
        def bad_phase(data):
            data['guardrails'][0]['phase'] = 9
        self.mutate_quests(bad_phase)
        self.assert_build_rejected('防错过红线', '阶段', '越界')

    def test_build_keeps_unpinned_card_entries(self):
        def add_unpinned(data):
            data['details']['m1']['loot'].insert(0, ['clue', '未确认地点', '引号"和分号;', None])

        self.mutate_quests(add_unpinned)
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.root / 'dist' / 'index.html').is_file())
        output = (self.root / 'dist' / 'data' / 'quests.js').read_text(encoding='utf-8')
        self.assertIn('["clue","未确认地点","引号\\"和分号;",null]', output)

    def test_cui_delivery_and_headband_have_distinct_locations(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        output = (self.root / 'dist' / 'data' / 'quests.js').read_text(encoding='utf-8')
        self.assertRegex(output, r'\["陆解元（小翠父母）","[^"]*先交付遗物[^"]*",914655\]')
        self.assertRegex(output, r'\["mat","白山派头带","[^"]*战前[^"]*交付遗物[^"]*击败力者与锯者后[^"]*",914062\]')
        self.assertIn('[914655,"小翠父母"]', output)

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
                'pipa': {'前置条件': ['破损琵琶'], '道具与材料流转': ['琴弦', '琴头'],
                         '后续影响': ['驱雾入枷笼山', '驱雾开泣声门', '市集楼门驱雾']},
                'm9': {'结局分支关联': ['终战分支', '左殇二阶段'], '可选内容': ['小翠后续']},
                'm8': {'后续影响': ['入庄见龙柱', '森林落雪后回塔', '森林落雪后切磋',
                                  '落雪后再战玉琮', '落雪后交第三枚'], '相关剧情': ['玉儿重逢']},
                'bai-xue': {'道具与材料流转': ['后街小院钥匙']},
            }.items():
                with self.subTest(quest=quest):
                    self.assertEqual(groups(quest), expected)

    def test_unknown_primary_landmark(self):
        self.mutate_quests(lambda d: d['quests'][0][6][0].__setitem__(0, MISSING_PIN))
        self.assert_build_rejected('任务 m1', '逆流而上', '主地标', MISSING_PIN)

    def test_unknown_secondary_landmark(self):
        self.mutate_quests(lambda d: d['quests'][1][6][1].__setitem__(0, MISSING_PIN))
        self.assert_build_rejected('任务 m2', '相关地点', MISSING_PIN)

    def test_unknown_card_item_landmark(self):
        def break_headband(data):
            for entry in data['details']['cui']['loot']:
                if entry[1] == '白山派头带':
                    entry[3] = MISSING_PIN
                    return
            self.fail('缺少白山派头带条目')

        self.mutate_quests(break_headband)
        self.assert_build_rejected('任务 cui', '道具与线索', '白山派头带', MISSING_PIN)

    def test_invalid_card_character_landmark_is_not_unpinned(self):
        def zero_pin(data):
            for entry in data['details']['m1']['npcs']:
                if entry[0] == '斧老大':
                    entry[2] = 0
                    return
            self.fail('缺少斧老大条目')

        self.mutate_quests(zero_pin)
        self.assert_build_rejected('任务 m1', '相关人物', '斧老大', '地标编号 0')

    def test_only_json_null_can_omit_a_landmark(self):
        self.replace('"溪谷头目，击败后取得巨凶斧",\n          null', '"溪谷头目，击败后取得巨凶斧",\n          None')
        self.assert_build_rejected('data/quests.json', '不是有效的 JSON')

    def test_missing_relation_role_cannot_break_the_popup(self):
        self.mutate_quests(lambda d: d['links'][0].pop())
        self.assert_build_rejected('m2', 'val', '缺少关系类型')

    def test_unknown_relation_landmark(self):
        self.mutate_quests(lambda d: d['scenes'].__setitem__('m9:cui', MISSING_PIN))
        self.assert_build_rejected('任务 cui', '与 m9 的关系地点', MISSING_PIN)

    def test_relation_landmark_must_belong_to_target_quest(self):
        self.mutate_quests(lambda d: d['scenes'].__setitem__('m9:cui', 913992))
        self.assert_build_rejected('m9:cui', '任务 cui', 913992)

    def test_scene_requires_an_existing_relation(self):
        def swap_scene(data):
            pin = data['scenes'].pop('m9:cui')
            data['scenes']['m6:cui'] = pin

        self.mutate_quests(swap_scene)
        self.assert_build_rejected('m6:cui', 914655, '没有对应的任务关系')

    def test_build_generates_hashed_manifest_and_service_worker(self) -> None:
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        dist = self.root / 'dist'
        html = (dist / 'index.html').read_text(encoding='utf-8')
        manifest_match = re.search(r'<link rel="manifest" href="(manifest\.webmanifest\?v=[0-9a-f]{8})">', html)
        self.assertIsNotNone(manifest_match, '入口 HTML 缺少带内容哈希的 manifest 链接')

        manifest = json.loads((dist / 'manifest.webmanifest').read_text(encoding='utf-8'))
        icon_srcs = [icon['src'] for icon in manifest['icons']]
        self.assertEqual(len(icon_srcs), 2)
        for src in icon_srcs:
            self.assertRegex(src, r'^assets/(favicon\.png|logo\.webp)\?v=[0-9a-f]{8}$')

        sw = (dist / 'sw.js').read_text(encoding='utf-8')
        self.assertRegex(sw, r"const CACHE_NAME = 'pbz-companion-[0-9a-f]{12}';")
        precache_match = re.search(r'const PRECACHE = (\[[\s\S]*?\]);', sw)
        self.assertIsNotNone(precache_match, 'sw.js 缺少 PRECACHE 清单')
        precache = json.loads(precache_match.group(1))
        self.assertIn('./', precache)
        self.assertIn(f'./{manifest_match.group(1)}', precache)
        self.assertTrue(any(entry.startswith('./data/quests.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./data/achievements.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./data/builds.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./data/lore.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./styles/compendium.css?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./js/qrcodegen.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./js/compendium.js?v=') for entry in precache))
        self.assertTrue(any(entry.startswith('./js/app.js?v=') for entry in precache))
        self.assertLess(html.index('js/qrcodegen.js?v='), html.index('js/overview.js?v='))
        self.assertFalse(any('og-image.jpg' in entry for entry in precache))
        self.assertFalse(any('index.html' in entry for entry in precache))
        self.assertIn("url.pathname === rootUrl.pathname || url.pathname === rootUrl.pathname + 'index.html'", sw)
        self.assertIn("ct.includes('text/html')", sw)

    def test_build_rejects_manifest_and_sw_symlinks(self) -> None:
        for name in ('manifest.webmanifest', 'sw.js'):
            with self.subTest(output=name):
                dist = self.root / 'dist'
                if dist.exists():
                    shutil.rmtree(dist)
                dist.mkdir()
                target = self.root / f'keep-{name}.txt'
                target.write_text('保留此文件', encoding='utf-8')
                (dist / name).symlink_to(target)
                result = self.build()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(f'构建输出是符号链接：dist/{name}', result.stderr)
                self.assertEqual(target.read_text(encoding='utf-8'), '保留此文件')

    def test_unknown_route_start_names_quest_and_landmark(self):
        path = self.root / 'data' / 'routes.json'
        routes = json.loads(path.read_text(encoding='utf-8'))
        start = routes[0]['steps'][0]
        start['pinId'] = MISSING_PIN
        path.write_text(json.dumps(routes), encoding='utf-8')
        self.assert_build_rejected(f"任务 {start['questId']}", start['id'], MISSING_PIN)


    def test_snowfall_backtrack_links_and_thread_group(self):
        data = json.loads(self.quests.read_text(encoding='utf-8'))
        prereqs = {(a, b): (kind, role) for a, b, kind, _badge, _why, role in data['links']}
        self.assertEqual(prereqs.get(('m8', 'chaos')), ('path', 'prereq'))
        self.assertEqual(prereqs.get(('m8', 'mindseal')), ('path', 'prereq'))
        self.assertEqual(data['scenes'].get('m8:chaos'), 914434)
        self.assertEqual(data['scenes'].get('m8:mindseal'), 914384)
        snow = next((g for g in data['threadGroups'] if g[0] == 'snow'), None)
        self.assertIsNotNone(snow)
        for edge in ('m8:fist-heart', 'm8:use-against-them', 'm8:chaos', 'm8:mindseal'):
            self.assertIn(edge, snow[2])
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        emitted = (self.root / 'dist' / 'data' / 'quests.js').read_text(encoding='utf-8')
        self.assertIn('["m8","chaos","path"', emitted)
        self.assertIn('["m8","mindseal","path"', emitted)
        self.assertIn('const PREREQ_RULES=', emitted)

    def test_prereq_rules_validation_rejects_bad_refs_and_cycles(self):
        # 1. 排除边指向不存在的连线时拒绝构建
        self.mutate_quests(lambda d: d['prereqRules']['excludedLinks'].append('m1:m9'))
        self.assert_build_rejected('excludedLinks', 'm1:m9')

        # 2. 补充严格前置引入环（m3 -> m1 与主线 m1 -> m2 -> m3 成环）时拒绝构建
        self.setUp()
        self.mutate_quests(lambda d: d['prereqRules']['extraStrict'].append(['m3', 'm1']))
        self.assert_build_rejected('循环前置依赖')

        # 3. 区域入口指向不存在的任务 ID 时拒绝构建
        self.setUp()
        self.mutate_quests(lambda d: d['prereqRules']['regionEntry'].__setitem__('252', 'missing-quest'))
        self.assert_build_rejected('regionEntry', 'missing-quest')

    def test_compendium_data_emitted_and_validated(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        dist = self.root / 'dist'
        for name, const_name in (('achievements', 'ACHIEVEMENTS_DATA'), ('builds', 'BUILDS_DATA'), ('lore', 'LORE_DATA')):
            text = (dist / 'data' / f'{name}.js').read_text(encoding='utf-8')
            self.assertTrue(text.startswith(f'const {const_name} = '), f'{name}.js 缺少常量声明')
        ach = json.loads((self.root / 'data' / 'achievements.json').read_text(encoding='utf-8'))
        items = ach['items']
        self.assertEqual(len(items), 66, 'Steam 官方成就应严格为 66 项')
        api_names = {item['apiName'] for item in items}
        self.assertEqual(api_names, {f'ACH_{i:03d}' for i in range(1, 67)})
        self.assertEqual(sum(1 for item in items if item['hidden']), 31)
        self.assertEqual(sum(1 for item in items if item.get('isMeta')), 1)
        self.assertTrue(all('tier' not in item for item in items))

    def test_invalid_achievement_quest_ref_rejected(self):
        path = self.root / 'data' / 'achievements.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        data['items'][1]['questIds'] = ['nonexistent-quest']
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected('nonexistent-quest')

    def test_invalid_achievement_autosync_without_links_rejected(self):
        path = self.root / 'data' / 'achievements.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        target = next(item for item in data['items'] if not item.get('isMeta') and not item['questIds'] and not item['collectGroups'])
        target['autoSync'] = True
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected(target['id'], '自动联动')

    def test_invalid_build_pin_region_mismatch_rejected(self):
        path = self.root / 'data' / 'builds.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        target = next(a for a in data['arsenal'] if a.get('pinId') is not None)
        target['region'] = 251 if target['region'] != 251 else 258
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected(target['id'], '不一致')

    def test_invalid_lore_related_entry_rejected(self):
        path = self.root / 'data' / 'lore.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        data['entries'][0]['related'].append('lore-missing-entry')
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected('lore-missing-entry')

    def test_invalid_lore_document_paragraphs_rejected(self):
        path = self.root / 'data' / 'lore.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        book = next(e for e in data['entries'] if e.get('documents'))
        book['documents'][0]['paragraphs'] = []
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected(book['id'], '缺少有效段落')

    def test_invalid_lore_memory_line_rejected(self):
        path = self.root / 'data' / 'lore.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        mem = next(e for e in data['entries'] if e.get('memories'))
        mem['memories'][0]['segments'][0]['lines'][0]['text'] = ''
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected(mem['id'], 'text')

    def test_invalid_lore_memory_petals_rejected(self):
        path = self.root / 'data' / 'lore.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        mem = next(e for e in data['entries'] if e.get('memories'))
        mem['memories'][0]['petals'] = 0
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        self.assert_build_rejected(mem['id'], 'petals')

    def test_progress_share_token_compendium_compatibility(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('未安装 Node.js，跳过进度同步口令兼容性测试')
        script = r"""
const fs = require('fs');
const vm = require('vm');
const root = process.argv[1];
const ach = JSON.parse(fs.readFileSync(root + '/data/achievements.json', 'utf8'));
const lore = JSON.parse(fs.readFileSync(root + '/data/lore.json', 'utf8'));
function makeStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}
const sandbox = {
  window: { localStorage: makeStorage() },
  TextEncoder,
  TextDecoder,
  atob,
  btoa,
  console,
};
sandbox.window.window = sandbox.window;
vm.runInNewContext(fs.readFileSync(root + '/js/progress.js', 'utf8'), sandbox);
const P = sandbox.window.PBZProgress;
const qStore = P.createStore('quest', null, ['m1', 'm2', 'm3']);
const sStore = P.createStore('qstep', null, ['m1:0', 'm2:0']);
const cStore = P.createStore('collect', null, ['c1', 'c2']);
const rStore = P.createStore('speedrun', null, ['sr1']);
const aStore = P.createStore('achieve', null, ach.items.map(i => i.id));
const lStore = P.createStore('lore', null, lore.entries.map(e => e.id));

// 1. 仅勾选主线时不应置位 SHARE_FLAG_COMPENDIUM (0x20)，保持与旧版 v1. 字节兼容
qStore.toggle('m1');
const baseEnc = P.encodeShareToken();
const baseHeader = Buffer.from(baseEnc.token.slice(3).replace(/-/g, '+').replace(/_/g, '/'), 'base64')[0];
if ((baseHeader & 0x20) !== 0) {
  console.error('UNEXPECTED_COMPENDIUM_FLAG_WHEN_EMPTY', baseHeader);
  process.exit(1);
}
const baseDec = P.decodeShareToken(baseEnc.token);
if (!baseDec.ok || baseDec.hasCompendium !== false || baseDec.counts.quest !== 1 || baseDec.counts.achieve !== 0 || baseDec.counts.lore !== 0) {
  console.error('BASE_DECODE_FAIL', baseDec);
  process.exit(2);
}

// 2. 勾选成就与资料库已阅后应置位 0x20 并完整往返同步
aStore.toggle('ach-049');
aStore.toggle('ach-065');
lStore.toggle(lore.entries[0].id);
const compEnc = P.encodeShareToken();
const compHeader = Buffer.from(compEnc.token.slice(3).replace(/-/g, '+').replace(/_/g, '/'), 'base64')[0];
if ((compHeader & 0x20) === 0) {
  console.error('MISSING_COMPENDIUM_FLAG', compHeader);
  process.exit(3);
}
const compDec = P.decodeShareToken(compEnc.token);
if (!compDec.ok || compDec.hasCompendium !== true || compDec.counts.achieve !== 2 || compDec.counts.lore !== 1 || compDec.counts.total !== 4) {
  console.error('COMP_DECODE_FAIL', compDec);
  process.exit(4);
}
const created = P.createSlot({ name: '二周目验证', tag: '真结局', copyFrom: null });
if (!created.ok) process.exit(5);
const imp = P.importSnapshot(compDec, { replace: true });
if (!imp.ok || !aStore.done.has('ach-049') || !aStore.done.has('ach-065') || !lStore.done.has(lore.entries[0].id)) {
  console.error('SLOT_IMPORT_FAIL', imp);
  process.exit(6);
}
console.log('OK');
"""
        res = subprocess.run([node, '-e', script, str(self.root)], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr or res.stdout)

    def test_search_index_builds_clean_compendium_entries(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('未安装 Node.js，跳过全局搜索索引测试')
        script = r"""
const fs = require('fs');
const vm = require('vm');
const root = process.argv[1];
const ach = JSON.parse(fs.readFileSync(root + '/data/achievements.json', 'utf8'));
const bld = JSON.parse(fs.readFileSync(root + '/data/builds.json', 'utf8'));
const lore = JSON.parse(fs.readFileSync(root + '/data/lore.json', 'utf8'));
const listeners = {};
const inputEl = { value: '', addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); }, focus(){}, select(){} };
const listEl = { innerHTML: '', addEventListener(){}, querySelectorAll(){ return []; } };
const countEl = { textContent: '' };
const modalEl = { hidden: true, addEventListener(){} };
const byId = { 'search-modal': modalEl, 'search-input': inputEl, 'search-list': listEl, 'search-count': countEl };
const sandbox = {
  window: {},
  document: { getElementById: id => byId[id] || null, activeElement: null },
  queueMicrotask: fn => fn(),
};
vm.runInNewContext(fs.readFileSync(root + '/js/search.js', 'utf8'), sandbox);
sandbox.window.PBZSearch.init({
  quests: [],
  regions: { 251: '悲泣溪谷', 252: '血色森林', 253: '陆家村', 254: '庞镇 · 戏梦山庄', 255: '正道大营', 256: '梅谷湖', 257: '枷笼山', 258: '断魂山' },
  marks: {},
  pinNames: new Map(),
  questDetails: {},
  collectibles: [],
  routes: [],
  achievements: ach,
  builds: bld,
  lore,
  getScope: () => 0,
  isSpoilerFree: () => false,
  isFutureEntry: () => false,
  onSelect: () => {},
});
const queries = [
  '成就', 'Steam', '逆天改命', 'Defy Destiny', 'ACH_066', '流派', '开荒', '武装', '资料库', '冰控',
  '斧老大的绝笔信', '狗屁凌云九座', '虚空的记忆之花', '今天能不能不练了',
];
for (const q of queries) {
  sandbox.window.PBZSearch.open(q);
  if (!listEl.innerHTML.includes('srch-item')) {
    console.error('EMPTY_RESULT for query:', q);
    process.exit(1);
  }
  if (listEl.innerHTML.includes('undefined')) {
    console.error('UNDEFINED_IN_RENDER for query:', q, listEl.innerHTML.slice(0, 300));
    process.exit(2);
  }
  sandbox.window.PBZSearch.close(false);
}
console.log('OK');
"""
        res = subprocess.run([node, '-e', script, str(self.root)], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr or res.stdout)

    def test_v1_share_token_replace_preserves_compendium_progress(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('未安装 Node.js，跳过进度同步兼容性测试')
        script = r"""
const fs = require('fs');
const vm = require('vm');
const root = process.argv[1];
const mem = new Map();
const localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => { mem.set(k, String(v)); },
  removeItem: k => { mem.delete(k); },
};
const sandbox = {
  window: { localStorage, addEventListener() {} },
  localStorage,
  TextEncoder,
  TextDecoder,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  Uint8Array,
  Date,
};
vm.runInNewContext(fs.readFileSync(root + '/js/progress.js', 'utf8'), sandbox);
const P = sandbox.window.PBZProgress;
const qStore = P.createStore('quest', '', ['m1', 'm2']);
const sStore = P.createStore('qstep', '', ['m1:0']);
const cStore = P.createStore('collect', '', ['c1', 'c2']);
const rStore = P.createStore('speedrun', '', ['r1']);
const aStore = P.createStore('achieve', '', ['ach-1', 'ach-2']);
const lStore = P.createStore('lore', '', ['lore-doc-four-axes', 'lore-mem-forest']);

qStore.set('m1', true);
const enc = P.encodeShareToken();
if (!enc || !enc.token) { console.error('ENCODE_FAILED'); process.exit(1); }

qStore.set('m1', false);
qStore.set('m2', true);
aStore.set('ach-1', true);
lStore.set('lore-doc-four-axes', true);

const dec = P.decodeShareToken(enc.token);
if (!dec.ok) { console.error('DECODE_FAILED', dec); process.exit(2); }
const imp = P.importSnapshot(dec, { replace: true });
if (!imp.ok) { console.error('IMPORT_FAILED', imp); process.exit(3); }
if (!qStore.done.has('m1') || qStore.done.has('m2')) { console.error('QUEST_NOT_REPLACED'); process.exit(4); }
if (!aStore.done.has('ach-1') || !lStore.done.has('lore-doc-four-axes')) {
  console.error('COMPENDIUM_WIPED', aStore.exportList(), lStore.exportList());
  process.exit(5);
}
// 完整 JSON 备份覆盖导入仍应按预期清空未列出的 mode
const jsonImp = P.importSnapshot({ modes: { quest: ['m2'] } }, { replace: true });
if (!jsonImp.ok || aStore.done.has('ach-1') || lStore.done.has('lore-doc-four-axes')) {
  console.error('JSON_REPLACE_SHOULD_CLEAR');
  process.exit(6);
}
console.log('OK');
"""
        res = subprocess.run([node, '-e', script, str(self.root)], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr or res.stdout)


if __name__ == '__main__':
    unittest.main()
