# 红绿灯｜《影之刃零》江湖指南

![红蓝刀光交错的指南封面，题字：刀锋所向，皆有迹可循](assets/og-image.jpg)

《影之刃零》的非官方互动地图，覆盖八个区域。

部署地址：<https://pbz.arieszhou.com>

## 玩法

- **任务**：查阅 62 项任务的触发条件、步骤和相关地点。点任务卡上的「脉络」可查看跨区任务关系。
- **速通**：按步骤查阅 7 条参考路线。连线表示步骤顺序，路线未做实机计时。
- **全收集**：定位并勾选已录入的 74 项收集内容，可筛选未收集项。

进度保存在当前浏览器。

## 本地预览

在仓库根目录运行以下命令。只需 Python 3.9 或更新版本，无需安装额外依赖。

```sh
python3 -I tools/build.py
python3 -I tools/serve.py
```

打开 <http://127.0.0.1:4173/>。修改源文件后，重新执行构建命令再刷新。

## 部署

在 Cloudflare 的 [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) 中选择 **Create application → GitHub**，导入本仓库。部署只上传 `dist/`，不运行后端代码。

| 设置 | 值 |
| --- | --- |
| Worker 名称 | `pbz-companion`（与 [wrangler.jsonc](wrangler.jsonc) 一致） |
| 正式部署分支 | `main` |
| 根目录 | 仓库根目录（默认） |
| 构建命令 | `python3 -I tools/build.py --site-url https://pbz.arieszhou.com` |
| 部署命令 | `npx --yes wrangler@4.171.1 deploy` |

**Save and Deploy** 会立即触发首次发布，请在点击前确认可以上线。部署成功后，在 **Settings → Domains & Routes → Add → Custom Domain** 添加 `pbz.arieszhou.com`。该域名的解析须由同一 Cloudflare 账号管理。只需要正式站点时，在 **Settings → Build → Branch control** 关闭 **Enable Preview Builds**。

关联后，合并到 `main` 会自动发布。请在合并前确认可以上线。

## 资料与许可

地图为示意图。攻略依据公开资料整理，出处见 [参考资料与地标索引](REFERENCES.md)。

原创代码和文档采用 [MIT 许可](LICENSE)。该许可不覆盖第三方游戏名称、商标、素材或地图资料。
