<div align="center">
  <a href="https://pbz.arieszhou.com">
    <img src="assets/og-image.jpg" alt="红绿灯：《影之刃零》江湖指南封面，题字：刀锋所向，皆有迹可循" width="820">
  </a>

  <h1>红绿灯｜《影之刃零》江湖指南</h1>

  <p><strong>刀锋所向，皆有迹可循</strong></p>

  <p>
    《影之刃零》非官方互动任务与收集地图，内置「影境藏经阁」成就、流派与完整典藏文献库。<br>
    一张共享矢量舆图，串联八个区域、62 项任务、8 组跨区脉络、7 条速通参考路线、74 项收集点位，以及全 22 卷典藏书卷原文（217 篇）与 37 朵记忆之花完整对白。<br>
    零外部依赖，界面不嵌第三方攻略或广告外链（仅保留本仓库 GitHub 入口和作者作品集入口），支持多周目存档槽位、防剧透模式与跨设备短链接/离线二维码同步。
  </p>

  <p>
    <a href="https://pbz.arieszhou.com"><strong>在线地图（pbz.arieszhou.com）</strong></a>
    &nbsp;·&nbsp;
    <a href="#界面预览">界面预览</a>
    &nbsp;·&nbsp;
    <a href="#八区收录总览">八区收录总览</a>
    &nbsp;·&nbsp;
    <a href="#本地运行与校验">本地运行与校验</a>
    &nbsp;·&nbsp;
    <a href="#部署">部署</a>
    &nbsp;·&nbsp;
    <a href="REFERENCES.md">参考资料</a>
  </p>
</div>

## 界面预览

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="docs/preview-quest.webp" alt="任务视图与任务详情卡截图">
      <br>
      <strong>任务视图与详情卡</strong>
      <br>
      <sub>八区总图、四类筛选与步骤地标定位</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/preview-thread.webp" alt="跨区任务脉络关系网截图">
      <br>
      <strong>跨区脉络关系网</strong>
      <br>
      <sub>一键展开当前任务的跨区关系与交汇点</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="docs/preview-speedrun.webp" alt="速通参考路线视图截图">
      <br>
      <strong>速通参考路线</strong>
      <br>
      <sub>按区查阅步骤、高亮路段与前置条件</sub>
    </td>
    <td width="50%" valign="top" align="center">
      <img src="docs/preview-collect.webp" alt="全收集清单视图截图">
      <br>
      <strong>全收集清单</strong>
      <br>
      <sub>分类筛选 74 项点位与「仅看未收集」</sub>
    </td>
  </tr>
</table>

## 三种玩法视图

- **任务视图（62 项任务，231 处点位）**：收录 9 项主线、11 项迷局、33 项异闻与 9 项收集，其中 30 项跨越多个区域。点击任意标牌可查看触发条件、流程步骤、相关人物、易错过提醒，以及只对精确地标开放的定位按钮。在任务卡点击「脉络」，即可在图上展开经过该任务的跨区关系链（共 8 组脉络、36 条任务关系，包含「龙柱与结局」「湖心与琵琶」「落雪后的杀气塔」等）。
- **速通参考（7 条路线，29 个步骤）**：包含 28 个必经步骤与 1 个可选步骤，默认收起可选分支，可随时手动展开。支持逐步勾选与前后步快捷跳转；切换到其他视图后再回到速通，会自动恢复上次停留的步骤。正道大营与枷笼山属于绕行参考段，并非普通通关必经。
- **全收集视图（74 项已核对点位）**：按单件唯一编号追踪进度，包含记忆之花 36 项、珍宝 16 项、试炼与龙柱 10 项、藏身处 5 项、红丝带 5 项、武器 1 项与铸魂材料 1 项。跨区收集任务（如《妙手空空》全图 16 件珍宝）在各区分别列出但不重复计数，支持分类筛选与「仅看未收集」。
- **影境藏经阁（Steam 全成就、流派与典藏文献 Wiki）**：内置 Steam 官方 66 项全成就规划（支持地图进度联动与免登录 Steam 账号只读同步）、战斗流派构筑与核心武装索引，以及 51 篇资料库词条。其中「典藏书卷」完整收录游戏内全 22 卷 217 篇案卷、书信、名录与图谱原文，「记忆之花」按八区完整收录 37 朵 128 瓣角色原声对白，支持卷内篇目跳转与全文检索（`⌘K` / `/`）。

同一区域内切换三种视图时会保持当前视角与缩放比例。任务、速通、全收集与藏经阁进度均逐项写入当前浏览器的 `localStorage`，支持多周目存档槽位、防剧透模式、同浏览器多标签同步，以及 JSON 备份与跨设备短链接/离线二维码同步。绑定 Steam 账号标识（SteamID64、好友代码、主页链接或自定义名）后，可自动拉取公开的《影之刃零》Steam 成就解锁进度，也支持按存档槽位切换「仅看本档进度」。

**防剧透模式**默认关闭。可在地图图例、手札或藏经阁开启，设置会在同一浏览器的标签页间同步。开启后，地图和搜索只显示已到阶段，手札保留防错过提醒。速通、全收集和藏经阁的详细攻略会先遮住，直达链接也不会自动揭开。手札按顺序勾选已通过的关口，即可解锁下一阶段。

<details>
<summary>常用操作与图例说明</summary>

### 地图与键盘操作

| 操作方式 | 作用 |
| --- | --- |
| 鼠标拖动 / 单指拖动 | 平移地图 |
| 滚轮 / 触控板 / 双指捏合 | 围绕指针连续缩放，标签与连线分层绘制不随缩放变形 |
| 点击区域名称 / 「全图」 | 进入单区视图或复位至八区总图 |
| `方向键` | 键盘平移地图 |
| `+` / `=` / `-` | 键盘放大或缩小 |
| `Home` | 复位至全图 |
| `Tab` / `Enter` / `空格` | 聚焦并打开任务标牌或关系连线 |
| `Esc` | 退出当前脉络视图，或收起任务详情卡 |

开启操作系统的「减少动态效果」后，滚轮、按钮与键盘缩放会自动取消缓动动画。

### 关联连线图例

- **道具（琥珀金胶囊）**：任务间传递的关键道具或信物。
- **材料（松石青胶囊）**：用于修复或合成的部件与材料。
- **线索（折角纸笺胶囊）**：指向后续事件或隐藏条件的线索。
- **通路（暗石灰路牌）**：开启新区域或隐藏入口的通路关联。
- **结局（朱砂胶囊）**：影响终战阶段或结局分支的关键条件。
- **剧情（青黛虚线）**：人物与支线之间的剧情呼应。
- **主线（细箭头）**：主线章节间的先后串联。

</details>

## 八区收录总览

下表按主线推进顺序列出八个区域的收录分布。「首次触发任务」按接取或首次拾取所在区域统计，括号内依次为 `主线 / 迷局 / 异闻 / 收集`。

| 区域 | 首次触发任务 | 本区涉及任务 | 已录收集项 | 速通参考段 |
| --- | --- | --- | --- | --- |
| 悲泣溪谷 | 14（2 / 5 / 7 / 0） | 16 | 1 | 入谷至瀑布（3 步） |
| 血色森林 | 11（1 / 1 / 5 / 4） | 17 | 12 | 官道至镜林（3 步） |
| 陆家村 | 12（1 / 3 / 7 / 1） | 18 | 9 | 水井至密道（3 步） |
| 庞镇 · 戏梦山庄 | 14（4 / 1 / 8 / 1） | 27 | 17 | 庞镇 · 戏梦山庄速通段（10 必经 + 1 可选） |
| 正道大营 | 3（0 / 0 / 2 / 1） | 9 | 7 | 琵琶修复绕行（3 步，非普通通关必经） |
| 梅谷湖 | 2（0 / 1 / 0 / 1） | 15 | 13 | 无独立速通段 |
| 枷笼山 | 5（0 / 0 / 4 / 1） | 11 | 7 | 囚室绕行（2 步，非普通通关必经） |
| 断魂山 | 1（1 / 0 / 0 / 0） | 3 | 8 | 雾门至终战（4 步） |
| **合计** | **62（9 / 11 / 33 / 9）** | **62（跨区去重）** | **74** | **7 条路线（28 必经 + 1 可选）** |

> 跨区任务会出现在所有存在已核对地标的区域（62 项任务共含 231 处点位），因此各区「本区涉及任务」之和大于 62；勾选完成状态时全局只计一次。

## 本地运行与校验

构建和预览仅需 Python 3.9 或更高版本，无需安装第三方包，过程也不访问网络。

```sh
python3 -I tools/build.py
python3 -I tools/serve.py
```

在浏览器打开 <http://127.0.0.1:4173/>。预览脚本启用 HTTP/1.1 长连接与 `Cache-Control: no-store`，修改源文件后重新执行构建命令再刷新即可。

执行 `tools/build.py` 时，脚本会先核验全部任务编号、地标引用、有向关系、脉络分组、速通起点与收集组计数，确认无误后再生成独立的静态产物目录 `dist/`，为入口 HTML 与 Web 应用清单（Web App Manifest）引用的样式、数据、脚本与图标附加 8 位 SHA-256 内容哈希，并按产物指纹生成离线缓存脚本 `dist/sw.js`（Service Worker）。部署到正式域名时传入 `--site-url` 参数即可把分享链接和海报地址写成完整 HTTPS 路径：

```sh
python3 -I tools/build.py --site-url https://pbz.arieszhou.com
```

### 仓库结构

| 路径 | 用途 |
| --- | --- |
| `shell.html`、`style.css`、`map.css`、`modes.css`、`compendium.css` | 页面骨架、SVG 符号表与分层样式（含影境藏经阁与文献阅读排版） |
| `manifest.webmanifest` | 渐进式 Web 应用（PWA）安装清单，构建时注入图标内容哈希并由 `dist/sw.js` 提供离线缓存 |
| `app.js`、`js/*.js` | 地图主控与分层缩放、标签避让布局、脉络图、详情卡、速通与收集视图、全局检索、江湖手札、影境藏经阁、多周目存档与离线二维码同步 |
| `geography.js` | 离线区域轮廓与地标坐标 |
| `data/*.json` | 任务正文、关系脉络、速通步骤、全收集条目、成就规划、流派武装与完整典藏文献/记忆之花原文（构建时校验并编译进 `dist/data/`） |
| `assets/` | 站点图标、徽标与链接分享海报 |
| `tools/` | 零依赖构建、本地预览、数据校验、浏览器回归与性能测量脚本 |
| `wrangler.jsonc`、`worker.js`、`worker-steam.js`、`_headers` | Cloudflare Workers 静态托管与 `/api/*` 无状态 Steam 成就只读代理配置、单实例限流、分层缓存策略与安全响应头 |
| `REFERENCES.md` | 公开攻略出处、收录口径与地标编号索引 |

### 语法检查与回归测试

```sh
# JavaScript 语法检查
node --check app.js
node --check worker.js
node --check worker-steam.js
for f in js/*.js; do node --check "$f"; done

# Steam 同步解析、Worker 代理与前端状态单元测试
node --test tools/test_steam_sync.mjs

# 任务数据与构建校验回归（无需额外依赖即可运行核心用例）
python3 -I tools/verify_quest_data.py
```

若本机已安装 Python Playwright 和 Google Chrome，还可运行完整浏览器回归与缩放性能对照：

```sh
# 核对 62 项任务、八区筛选、地点跳转、跨类连线、键盘缩放与四种屏宽
python -I tools/verify.py /tmp/pbz-verify http://127.0.0.1:4173/

# 用同一浏览器配置的两个标签页验证本地进度同步
python -I tools/verify_progress.py http://127.0.0.1:4173/

# 需另装 pytest；检查地图、直达链接、玩法、搜索、手札、藏经阁和多标签防剧透
python -I -m pytest -q tools/test_spoilers.py

# 在同一 Chrome 实例中对比两个版本的缩放与切换耗时
python -I tools/measure.py <旧版构建 URL> [新版构建 URL]
```

<details>
<summary>更新离线地理轮廓数据（可选）</summary>

如需基于原始地标重新生成 `geography.js`，先创建一个空临时目录，再从仓库根目录运行抓取脚本，最后在安装了 Pillow、numpy、scipy 与 scikit-image 的 Python 环境中运行轮廓生成脚本：

```sh
python3 -I tools/research.py <空临时目录>
python3 -I tools/geometry.py <空临时目录>
```

数据更新后请重新核对路书顺序与地标引用，并重新执行构建与测试。

</details>

## 部署

在 Cloudflare 的 [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) 中选择 **Create application → GitHub**，导入本仓库。静态页面与资源由 `dist/` 直接分发，仅 `/api/*` 通过无状态 `worker.js` 代理转发 Steam 官方 Web API（不持久化任何用户数据）；构建过程会自动复制 `_headers` 写入安全响应头，并为 `*.workers.dev` 子域名附加 `X-Robots-Tag: noindex`。本地使用 `tools/serve.py` 纯静态预览或离线访问时，Steam 同步会自动降级并保留已缓存的本地进度。

| 设置 | 值 |
| --- | --- |
| Worker 名称 | `pbz-companion`（与 [wrangler.jsonc](wrangler.jsonc) 一致） |
| 正式部署分支 | `main` |
| 根目录 | 仓库根目录（默认） |
| 构建命令 | `python3 -I tools/build.py --site-url https://pbz.arieszhou.com` |
| 部署命令 | `npx --yes wrangler@4.171.1 deploy` |

### Steam 同步密钥配置

在 Cloudflare Dashboard 的 **Workers & Pages → pbz-companion → Settings → Variables and Secrets** 中新增名为 `STEAM_API_KEY` 的 Secret（可在 [Steam Web API Key 页面](https://steamcommunity.com/dev/apikey) 免费申请），或运行：

```sh
npx --yes wrangler@4.171.1 secret put STEAM_API_KEY
```

本地联调 `/api/steam/achievements` 时，在仓库根目录新建 `.dev.vars`（已被 `.gitignore` 忽略，切勿提交到 Git），写入 `STEAM_API_KEY=<你的密钥>` 后启动 `npx --yes wrangler@4.171.1 dev` 即可。未配置密钥时，`/api/steam/achievements` 会返回明确提示，不影响其余纯静态功能。

**安全与限流建议**：`worker-steam.js` 内置同源校验（`Sec-Fetch-Site` / `Origin`）、单实例内存限流（每客户端每分钟 30 次）与降级短 TTL 缓存（15 秒）。注意 Cloudflare Workers 的 `caches.default` 仅在绑定自定义域名后生效（`*.workers.dev` 子域名下缓存会被跳过），且内存限流仅作用于单个 Worker 实例；正式上线自定义域名后，建议在 Cloudflare Dashboard 的 **Security → WAF → Rate limiting rules** 为 `/api/steam/achievements` 额外配置全节点速率限制规则。

**Save and Deploy** 会立即触发首次发布，请在点击前确认可以上线。部署成功后，在 **Settings → Domains & Routes → Add → Custom Domain** 添加 `pbz.arieszhou.com`（域名解析须由同一 Cloudflare 账号管理）。如果只需要正式站点，在 **Settings → Build → Branch control** 关闭 **Enable Preview Builds**。

完成关联后，合并到 `main` 会自动触发构建并发布，请在合并前确认可以上线。

## 资料口径与许可

- **地图与路线说明**：地图轮廓基于公开地标坐标与墨图明暗勾勒，属于示意舆图，并非游戏地形测绘。速通连线只表示步骤顺序，未做实机计时。全收集视图只统计本站已录入的 74 项条目，不等于游戏内完整收集率。
- **参考资料**：攻略与地标数据依据公开中文任务表、逐段实玩路书及多方 Wiki 交叉核对（核对日期 2026-11-27），非作者实机通关记录。详细来源与地标编号见 [参考资料与地标索引](REFERENCES.md)。
- **开源许可与版权说明**：本项目原创代码与文档采用 [MIT 许可](LICENSE)。该许可不覆盖第三方游戏名称、商标、素材、地图资料或游戏内原始文献与对白文本（其著作权归灵游坊 S-GAME 所有，仅作非商业性质的玩家资料归档与阅读检索）。
