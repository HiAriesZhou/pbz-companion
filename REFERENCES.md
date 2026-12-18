# 影之刃零 · 江湖任务图志 参考资料与地标索引

本文件收录交互地图所依据的公开攻略资料、结局条件与地图地标编号，供核对与查证使用（不展示在交互界面中）。核对日期：2026-11-27。

## 综合参考资料

- [分段实玩路书（游民星空）](https://www.gamersky.com/tools/guide-map/roadbooks/53)
- [全中文任务列表（游民星空）](https://www.gamersky.com/handbook/202611/2240895_9.shtml)
- [多结局触发条件对照（游民星空）](https://www.gamersky.com/handbook/202610/2238407.shtml)
- [易错过支线与进度截断点（游民星空）](https://www.gamersky.com/handbook/202611/2240840.shtml)
- [《逆流而上》日志目标（BWIKI）](https://wiki.biligame.com/yingzhiren/%E9%80%86%E6%B5%81%E8%80%8C%E4%B8%8A)
- [《湖心秘密》日志目标（BWIKI）](https://wiki.biligame.com/yingzhiren/%E6%B9%96%E5%BF%83%E7%A7%98%E5%AF%86)

## 任务收录口径

- 以中文任务表的 9 项主线、11 项迷局、33 项异闻、9 项收集为基准。英语互动地图的数据目录有时把「龙柱」单列为第 10 项收集；本站在《血脉觉醒》下展示全部五根龙柱，不另算一个任务。[英文任务数据目录](https://phantombladezero.th.gl/db/quests)
- 下表按接取或首次拾取地点编排，不按解锁章节。中文表把《拳心》和《以彼之道》列在戏梦山庄章节；实玩图文与地标都指向落雪后的血色森林杀气塔。庞镇与戏梦山庄在地标数据中同属地图 254。
- 主线和迷局的路书索引见下文。异闻以中文任务表的名称为准；《白山秘闻》也见作《白山密闻》，《兰家大少》也见作《兰家公子》。「任务」后缀仅用于目录消歧，不是标题的一部分。
- 触发和交付参照[游民星空原作者分任务攻略](https://www.gamersky.com/handbook/202610/2236093.shtml)，并用 [PowerPyx 实玩攻略](https://www.powerpyx.com/phantom-blade-zero-all-side-quests-guide/)和[武侠朋克任务对照](https://wuxiapunk.com/zh/story/phantom-blade-zero-side-quests/)核对。PowerPyx 正文收录 32 项异闻，但中文实玩攻略及该页评论都有《入梦祈子》，本站列为第 33 项。
- 《白雪儿》的交战路线有实玩记录；宽恕路线能否继续，各攻略说法不一。本站推荐已核实可触发的交战路线。对于《再会兄长》《方块》《相煎何急》这类湖区后续，界面提示在入山庄前交付，不把通用建议写成每条任务已经证实的失败判定。
- 《狡兔三窟》确认以找到五处藏身点为完成条件。中文路书记为获得「养护机油」，PowerPyx 记为无额外奖励，地图不据此保证奖励。
- `data/quests.json` 保存逐步地标编号及路书引用。可以在 [原始区域地图](https://www.gamersky.com/tools/map/pb0/?mapId=251)用 `mapId` 和 `landmarkId` 核对。附近的铃铛只用作路标，不冒充人物或物品的精确位置。

### 新补异闻的实玩攻略索引

| 首次触发地区 | 图文攻略 |
| --- | --- |
| 悲泣溪谷 | [凶斧](https://www.gamersky.com/handbook/202610/2236093_4.shtml)、[清理门户](https://www.gamersky.com/handbook/202610/2236093_5.shtml)、[难言之隐](https://www.gamersky.com/handbook/202610/2236093_3.shtml)、[见习医师](https://www.gamersky.com/handbook/202610/2236093_6.shtml)、[隔绝楔子](https://www.gamersky.com/handbook/202610/2236093_7.shtml) |
| 血色森林 | [盗亦有道](https://www.gamersky.com/handbook/202610/2236093_9.shtml)、[白山秘闻](https://www.gamersky.com/handbook/202610/2236093_10.shtml)、[救死扶伤](https://www.gamersky.com/handbook/202610/2236093_11.shtml)、[拳心](https://www.gamersky.com/handbook/202610/2236093_37.shtml)、[以彼之道](https://www.gamersky.com/handbook/202610/2236093_38.shtml) |
| 陆家村 | [归途](https://www.gamersky.com/handbook/202610/2236093_13.shtml)、[一个不留](https://www.gamersky.com/handbook/202610/2236093_12.shtml)、[兰家大少](https://www.gamersky.com/handbook/202610/2236093_14.shtml)、[入梦祈子](https://www.gamersky.com/handbook/202610/2236093_16.shtml)、[人偶木心](https://www.gamersky.com/handbook/202610/2236093_15.shtml)、[大黄](https://www.gamersky.com/handbook/202610/2236093_17.shtml) |
| 庞镇 | [再会兄长](https://www.gamersky.com/handbook/202610/2236093_21.shtml)、[道剑佛心](https://www.gamersky.com/handbook/202610/2236093_19.shtml)、[头牌花旦](https://www.gamersky.com/handbook/202610/2236093_22.shtml)、[方块](https://www.gamersky.com/handbook/202610/2236093_23.shtml)、[不灭侠胆](https://www.gamersky.com/handbook/202610/2236093_20.shtml)、[相煎何急](https://www.gamersky.com/handbook/202610/2236093_32.shtml)、[慈母心](https://www.gamersky.com/handbook/202610/2236093_24.shtml)、[勿相忘](https://www.gamersky.com/handbook/202610/2236093_31.shtml) |
| 正道大营 | [崇拜大侠的小雪](https://www.gamersky.com/handbook/202610/2236093_25.shtml)、[魔教之女](https://www.gamersky.com/handbook/202610/2236093_26.shtml) |
| 枷笼山 | [横刀](https://www.gamersky.com/handbook/202610/2236093_33.shtml)、[英雄悲歌](https://www.gamersky.com/handbook/202610/2236093_34.shtml)、[赎罪名单](https://www.gamersky.com/handbook/202610/2236093_35.shtml)、[白雪儿](https://www.gamersky.com/handbook/202610/2236093_36.shtml) |

### 收集任务的对照出处

- [狡兔三窟](https://www.gamersky.com/handbook/202610/2236093_8.shtml)、[妙手空空](https://www.gamersky.com/handbook/202610/2236093_27.shtml)、[弦音](https://www.gamersky.com/handbook/202610/2236093_28.shtml)、[少主](https://www.gamersky.com/handbook/202610/2236093_29.shtml)、[舞狮尊主](https://www.gamersky.com/handbook/202610/2236093_30.shtml)。五区的 16 件珍宝与月雷华灯另核对[珍宝清单](https://wuxiapunk.com/zh/library/quick-hand-zhangs-relic-list/)和[物品条目](https://wiki.biligame.com/yingzhiren/%E6%9C%88%E9%9B%B7%E5%8D%8E%E7%81%AF)。
- 榕树之心：采用 PowerPyx 的五地试炼清单，与路书的大榕树地点核对。七星剑阵、白影、正义蒙尘：采用[任务与收集目录](https://thephantombladezero.wiki/quests/)区分花组，并按原始互动地图的「七星弟子」「风雪刀客」「荒行子」记忆之花编号定位。没有把同区域的其他人物记忆之花算入。

## 各任务地标编号与路书索引

### 主线 · 逆流而上
- **地图地标**：[溪谷起点（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=911723)
- **路书节点**：[开端之地](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=25879012&nodeId=2109016377)、[BOSS-斧老大](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=25879012&nodeId=812589706)

### 主线 · 钢铁巨塔
- **地图地标**：[溪谷平原（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912338)、[大瀑布决战（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912267)
- **路书节点**：[恶弓手营地](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=2047285571)、[BOSS-追命](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=1549011188)、[前往血色森林](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=1317274376)

### 主线 · 林中血，镜中蛇
- **地图地标**：[荒废官道（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912346)、[镜林决战（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912520)
- **路书节点**：[荒废官道](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1083371138&nodeId=1388067753)、[BOSS-双蛇夫人白赤练](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=821392609)

### 主线 · 失心村
- **地图地标**：[村中任务地标（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912605)、[三人偶水井（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912601)、[人偶试验场（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912787)
- **路书节点**：[兰公子藏身处](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=765190486&nodeId=1950410692)、[三人偶水井](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=765190486&nodeId=1564946176)、[人偶试验场](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=770066711)、[通知老根头、兰公子](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=725141146)、[前往庞镇](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=101730450)

### 主线 · 死镇
- **地图地标**：[秘密卸货处（入口铃铛）（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911731)、[幻鬼酒馆（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911811)
- **路书节点**：[废弃酒窖](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=800215775&nodeId=685748799)、[组织地下酒馆门前](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=800215775&nodeId=556634224)、[幻鬼酒馆](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=800215775&nodeId=1690969122)

### 主线 · 心之踪迹
- **地图地标**：[后街牌坊（入口铃铛）（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911889)、[青蛇屋（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911987)
- **路书节点**：[前往庞镇西部（后街）](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=222154969)、[青蛇屋](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=1119436333)

### 主线 · 四大蛇屋
- **地图地标**：[青蛇屋蛇首（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911992)、[赤蛇屋 · 蛇信（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=914454)、[黑蛇屋 · 蛇牙（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=914466)、[白蛇屋 · 蛇眼（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913587)
- **路书节点**：[青蛇屋](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=1119436333)、[前几张图可用内容](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=1883311320)、[白蛇屋、BOSS-鬼差断肠](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=285752126)、[吹火楼、后山](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1877372150&nodeId=1732923679)

### 主线 · 破局
- **地图地标**：[山庄后门（入口铃铛）（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=914194)、[连廊外龙柱（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=914192)
- **路书节点**：[吹火楼、后山](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1877372150&nodeId=1732923679)、[灵堂、BOSS-囚锋](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1877372150&nodeId=1592340268)、[甄子丹龙柱](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1877372150&nodeId=471758303)

### 主线 · 断魂
- **地图地标**：[山神庙（入口铃铛）（断魂山）](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=913992)、[最后的挽回之地（断魂山）](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=913996)、[断魂崖（断魂山）](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=913995)
- **路书节点**：[友善鬼差、小翠父母](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=2006588338)、[BOSS-力者和锯者](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=1758638444)、[完美结局条件](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=869069101)、[完美结局](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=209375461)

### 迷局 · 泣声何来
- **地图地标**：[溪边哭声（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912807)、[镜林深处（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912507)、[湖上雾门（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913246)、[枷笼山任务地标（枷笼山）](https://www.gamersky.com/tools/map/pb0/?mapId=257&landmarkId=913934)
- **路书节点**：[开端之地](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=25879012&nodeId=2109016377)、[BOSS-双蛇夫人白赤练](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=821392609)、[白蛇屋、BOSS-鬼差断肠](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=285752126)、[BOSS-荒行子](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=1268724945)

### 迷局 · 溪谷深处
- **地图地标**：[溪谷平原入口（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912204)、[塔顶取钥匙（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912245)
- **路书节点**：[恶弓手营地](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=2047285571)、[BOSS-追命](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=1549011188)、[进入溪谷深处](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=935112422)

### 迷局 · 昆仑三杰
- **地图地标**：[杀气塔下（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912248)、[陆家村文书（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912538)、[正道大营线索（正道大营）](https://www.gamersky.com/tools/map/pb0/?mapId=255&landmarkId=913179)、[枷笼山线索（枷笼山）](https://www.gamersky.com/tools/map/pb0/?mapId=257&landmarkId=913943)
- **路书节点**：[杀气塔](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=546289050)、[老根头藏身处](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=917752940&nodeId=1384547968)、[乱葬岗、BOSS-小雪](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=440656437&nodeId=653088599)、[昆仑三杰住所](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=440656437&nodeId=2022016057)、[议事厅](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=440656437&nodeId=12553100)、[BOSS-横刀毕峰](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=1370341743)

### 迷局 · 血脉觉醒
- **地图地标**：[溪谷龙柱（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912315)、[镜林龙柱（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912484)、[湖中龙柱（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913637)、[遗迹龙柱（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913615)、[山庄龙柱（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=914192)
- **路书节点**：[找到龙柱见甄子丹](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=543957936)、[甄子丹龙柱](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=1335216725)、[榕树之心、甄子丹龙柱](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=55919411)、[红房子、幻术师遗迹](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1070983091&nodeId=1285305273)、[甄子丹龙柱](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1877372150&nodeId=471758303)、[完美结局条件](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=869069101)

### 迷局 · 红房子
- **地图地标**：[塔底红房子（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912287)、[清道夫豢养处 · 阳眼（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=914448)
- **路书节点**：[杀气塔底](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=2133804717)、[人偶试验场](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=770066711)、[BOSS-荒行子](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=1268724945)、[红房子、幻术师遗迹](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1070983091&nodeId=1285305273)

### 迷局 · 虚空幻象
- **地图地标**：[血色森林入口（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912337)、[迷雾消散处（附近铃铛）（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=912494)
- **路书节点**：[荒废官道](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1083371138&nodeId=1388067753)、[迷雾森林](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=2014395025)、[BOSS-双蛇夫人白赤练](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=821392609)

### 迷局 · 幻术琵琶
- **地图地标**：[梦醒之地附近（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912528)、[琴头（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912825)、[背板（正道大营）](https://www.gamersky.com/tools/map/pb0/?mapId=255&landmarkId=913127)、[琴弦（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=914621)、[幻鬼酒馆（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911811)
- **路书节点**：[BOSS-双蛇夫人白赤练](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=141626437&nodeId=821392609)、[饰品升级-珍妖](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=917752940&nodeId=114863233)、[BOSS-操偶师荡秽](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=970920842)、[校场、BOSS-剑偶玉壁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=440656437&nodeId=529550978)、[乐坊、BOSS-琴女烟千岁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=1546241435)

### 迷局 · 湖心秘密
- **地图地标**：[萤火第一瓣（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912556)、[荡秽所在坑底（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912791)、[炎茹（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912744)、[雷婷（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=912937)、[蛊鹤（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913988)、[寒岁面具（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=914478)、[护法四像镜（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913235)、[风雪刀客（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913602)
- **路书节点**：[兰公子藏身处](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=765190486&nodeId=1950410692)、[BOSS-操偶师荡秽](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=970920842)、[BOSS-灭法之法·炎茹](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=765190486&nodeId=679757828)、[BOSS-灭法之法·雷婷](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=1161374899)、[梅谷村东岛、BOSS-蛊鹤](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=1601795057)、[红房子、幻术师遗迹](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1070983091&nodeId=1285305273)、[BOSS-风雪刀客](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1070983091&nodeId=1375980081)

### 迷局 · 梦差幻境
- **地图地标**：[井底传送门（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912833)、[校场传送门（正道大营）](https://www.gamersky.com/tools/map/pb0/?mapId=255&landmarkId=913198)、[囚室传送门（枷笼山）](https://www.gamersky.com/tools/map/pb0/?mapId=257&landmarkId=913941)、[阴眼（枷笼山）](https://www.gamersky.com/tools/map/pb0/?mapId=257&landmarkId=914634)
- **路书节点**：[人偶试验场](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=770066711)、[校场、BOSS-剑偶玉壁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=440656437&nodeId=529550978)、[BOSS-荒行子](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=1268724945)

### 迷局 · 机关船
- **地图地标**：[幻鬼酒馆（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=911811)、[庞镇船坞启航（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=914699)
- **路书节点**：[幻鬼酒馆](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=800215775&nodeId=1690969122)、[乐坊、BOSS-琴女烟千岁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=1546241435)

### 迷局 · 浮华引
- **地图地标**：[乐坊岛外（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913632)、[梅谷乐坊（梅谷湖）](https://www.gamersky.com/tools/map/pb0/?mapId=256&landmarkId=913611)
- **路书节点**：[乐坊、BOSS-琴女烟千岁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1188644482&nodeId=1546241435)

### 异闻 · 三面混沌
- **地图地标**：[圣母像裂缝（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912102)、[镜林玉琮（血色森林）](https://www.gamersky.com/tools/map/pb0/?mapId=252&landmarkId=914434)
- **路书节点**：[前几张图可用内容](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=1883311320)、[BOSS-混沌魔偶玉琮](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1689718511&nodeId=1249373200)

### 异闻 · 血肉花
- **地图地标**：[初见玉儿处（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912115)、[双生血肉花（悲泣溪谷）](https://www.gamersky.com/tools/map/pb0/?mapId=251&landmarkId=912258)、[庞镇后续（庞镇 · 戏梦山庄）](https://www.gamersky.com/tools/map/pb0/?mapId=254&landmarkId=912064)
- **路书节点**：[初见玉儿处](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=25879012&nodeId=424533281)、[杀气塔下隐藏BOSS](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=321313034&nodeId=1128258161)、[玉儿家](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1534282076&nodeId=625770329)

### 异闻 · 小翠
- **地图地标**：[人偶试验场（陆家村）](https://www.gamersky.com/tools/map/pb0/?mapId=253&landmarkId=912832)、[枷笼山线索（枷笼山）](https://www.gamersky.com/tools/map/pb0/?mapId=257&landmarkId=913928)、[小翠父母（断魂山）](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914655)
- **路书节点**：[人偶试验场](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=485431368&nodeId=770066711)、[小翠爷爷陆三迁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=1462536615)、[再遇陆三迁](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=1314059996&nodeId=306195041)、[友善鬼差、小翠父母](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=2006588338)、[BOSS-力者和锯者](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=1758638444)

## 玩法视图扩区补充

- 速通视图使用本页主线、四大蛇屋、机关船、幻术琵琶与梦差幻境的地点和前置条件。连线只表示参考顺序，未做实机计时验证。正道大营与枷笼山是可选绕行。
- 逐项清单收录九组收集任务、五根龙柱和八项断魂山收集。珍宝只计拾取点，不计小张的交付地点；《弦音》和《虚空幻象》共用的六朵花只计一次。
- 断魂山六朵花按互动地图原名整理：[玄礼其四](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914010)、[其五](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914012)、[其六](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914009)、[怪物其一](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914011)、[其二](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914014)、[其三](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914013)。
- [力者与锯者战斗路书](https://www.gamersky.com/tools/guide-map/roadbooks/53?areaId=748324193&nodeId=1758638444)核对[断肢锯](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914086)和[白山派头带](https://www.gamersky.com/tools/map/pb0/?mapId=258&landmarkId=914062)。头带需小翠支线解锁陆解元助战，战后与其对话。

## 影境藏经阁（成就规划、流派构筑与资料库 Wiki）

核对日期：2026-12-10。所有来源与口径说明仅收录在本文件，不写入前端界面。

### Steam 全成就规划（`data/achievements.json`）

- Steam 官方成就清单（App ID `4115450`）：共 66 项官方成就（35 项常规成就、31 项隐藏成就，含 1 项全成就总目标 `ACH_066`「逆天改命」；无 PS5 奖杯分级）。
- [Steam Achievement Guide · Phantom Blade Zero（App ID 4115450 中英文对照与隐藏标记）](https://steamachievementguide.app/zh-cn/game/4115450)
- [游民星空《影之刃零》全成就解锁条件一览（Steam 66 项对照与单周目防错过提示）](https://www.gamersky.com/handbook/202610/2237267.shtml)
- 收录口径：严格以 Steam 官方 66 项成就编号（`ACH_001`–`ACH_066`）、简中/英文名称、官方解锁条件与隐藏状态为准（任意难度、单周目可全达成、无联机/六十六天模式强制要求；全成就总目标 `ACH_066` 按同一存档内累计检测）。仅当关联的任务或收集组完成能严格等价保证游戏内解锁时开启 `autoSync: true` 自动联动，其余支线首领、多目标挑战、养成与武器招式成就提供任务/地区直达按钮并支持手动勾选。

### 玩法机制、流派构筑与核心武装（`data/builds.json`）

核对日期：2026-12-18。

- 机制口径：双主武器切换回补杀气并打出易武技；影之武装分力量、远程、武学、奇术奇门、召唤；杀气打空进入破防；异常包括流血、冰冻、燃烧、中毒。黑伤、长形黑伤、黑伤双刃铸魂后分别成为黑魔伤、炽刃、无影刃。饰品槽初始较少，后续靠容量加点增加。这些关系写进总览，不写进单件面板数字。
- 原有七套里的「冰控杀气永动流」把冰冻安在扇和念珠上，与成就条件、社区配装都不符。成就「使用白影冰冻敌人」表明冰冻来自白影。《三面混沌》只写明装备炽刃重战玉琮后获得刺骨混沌；霜、钢、混沌三态来自游民星空转载的配装说明，不是任务原文。该套已改为「白影冰雷控场流」，编号 `bd-frost-control` 保持不变。
- 新增八套，只收中文社区反复出现、并且能对上本站已有任务或成就的循环：举盾破防、斩马刀吸血、格挡碰瓷回血、破军霸体硬抗、破军妖锯速切、炽刃蓄力、人偶召唤、痴者醉剑。破军、乱莺剑、活木符、神奇刀鞘、操偶铃铛、痴者残剑等没有核到地标的，只出现在流派说明里，不进武装速查，也不编造坐标。
- 武装速查只补充任务原文已经写明奖励的饰品（香薰药盒、避箭护符、沉香念珠、慈母护符、舞扇、杀气头巾），以及任务原文写明获取关系的黑魔伤、炽刃、刺骨混沌。炽刃的铸魂材料地标仍标为未核实。
- 来源（口径说明，不写入界面）：
  - [游民星空转载的 13 套配装总表（AllThings.How，2026-11-12）](https://www.gamersky.com/handbook/202611/2245269.shtml)：前期流血、举盾、冰雷、召唤、破军、醉剑等循环与替换件。文中的基础伤害、精炼百分比和铃铛坐标没有逐条回游戏核对，界面不收录这些数字。
  - [18183《九套强度一览》（2026-11-02）](https://www.18183.com/gonglue/202611/eve33k20.html) 与 [52PK 同题汇总（2026-11-18）](https://pc.52pk.com/miji/7614748.shtml)：破军大运、碰瓷回血、斩马刀配活木符、妖锯印记、炽刃蓄力、苦叶寺珠串风筝。其中「黑伤万能碰瓷」署名哔哩哔哩作者浪里小青虫。
  - 哔哩哔哩检索（2026-12-18）里高播放标题集中在轮椅开荒、白影、破军、贪狼、燃烧刀保姆、少按键召唤、黑魔伤觉醒和入门到毕业武器，与上面几套方向一致；视频口播没有逐条转写进卡片。
  - [什么值得买汇编（2026-12-07）](https://post.smzdm.com/p/az8zx6rp/)：称 1.03 在修复「泥头车」的同时下调了舞扇、百相傩面等热门件。本站未对照官方补丁说明，界面只写成不要把输出只押在这两件上。
- 不确定、因此没有写成独立流派的：无影刃分身、贵妃扇混沌光束、金煌免伤、贪狼吸血旋转、终局圣母邪扇数值榜。它们在视频标题和武器表里出现，但没有一份能对上本站任务的完整循环。

### 影境资料库 Wiki（`data/lore.json`）

- 游戏内原始文献与记忆之花对白出处：
  - [《影之刃零》典藏文献与记忆之花专题（B 站 BWIKI）](https://wiki.biligame.com/yingzhiren/%E9%A6%96%E9%A1%B5)（收录 15 卷书卷原文与全部 37 朵记忆之花逐瓣对白）
  - [Phantom Blade Zero Lore Archive（MetaBot.gg）](https://metabot.gg/zh-cn/pbz/lore)（补齐剩余 7 卷官方典藏书卷原文：《武林通史》《心法图册》《黑商指南》《神兵谱》《江湖名录》《怪志》《门派图鉴》）
- 收录口径：共七大分类 51 篇词条，严格区分「游戏内完整原文」与「编注考据导读」：
  - **典藏书卷（全 22 卷原文）**：完整收录游戏内 22 卷典藏、案卷、书信、图谱与名录，共计 217 篇原始文献正文与落款（原 `lore-doc-four-axes` 编号保持稳定并就地升级为完整原文卷），供文献与档案爱好者逐篇研读。
  - **记忆之花（全 37 朵对白）**：按八大区域分 8 卷收录全部 37 朵记忆之花、128 瓣追忆片段、1,037 句完整角色对白与属性加成说明。
  - **考据与导读（21 篇）**：涵盖系列渊源（《雨血》三部曲到《影之刃》系列与「影境」世界观）、本作剧情与三关口考据、江湖人物志、案卷导读与碑文异闻录；在界面中与原始文献区隔呈现，并标注防剧透分级（0 级无剧透 / 1 级中后期剧透 / 2 级终局考据）。
- 版权声明：游戏内典藏书卷、案卷书信与记忆之花对白之原文著作权归灵游坊（S-GAME）所有，本库仅作非商业性质的玩家资料归档与检索使用。

