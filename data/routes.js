// 速通路线定义：引用任务 ID、已核对地标 ID 与图鉴实体 ID，不重复维护坐标。
const SPEEDRUN_ROUTES = [
  {
    id: 'pangzhen-core',
    name: '庞镇 · 戏梦山庄速通段',
    region: 254,
    summary: '聚焦进入庞镇到打通戏梦山庄的主线最短路径，默认收起可选支线与真结局分支。',
    steps: [
      {
        id: 'sr-pz-1',
        title: '密道入镇，直抵地下酒馆',
        short: '秘密卸货处入镇',
        questId: 'm5',
        pinId: 911731,
        required: true,
        note: '从秘密卸货处沿主街穿行至废弃酒窖一线，直奔组织地下酒馆触发接应剧情，无需清街角支线。',
        prereqs: [{ label: '完成陆家村《失心村》开启密道', questId: 'm4' }],
        entities: ['npc-huangui']
      },
      {
        id: 'sr-pz-2',
        title: '会面幻鬼，顺路拿机关船线索',
        short: '酒馆会面幻鬼',
        questId: 'm5',
        pinId: 911811,
        required: true,
        note: '在地下酒馆与幻鬼交谈推进《死镇》，同时触发《机关船》线索，为后续去梅谷湖白蛇屋铺路。',
        prereqs: [{ label: '前置：抵达组织地下酒馆', questId: 'm5' }],
        entities: ['npc-huangui', 'wpn-pipa']
      },
      {
        id: 'sr-pz-3',
        title: '穿后街牌坊，进青蛇屋升级药瓶',
        short: '青蛇屋升药瓶',
        questId: 'm6',
        pinId: 911987,
        required: true,
        note: '过桥转入后街牌坊直奔青蛇屋，与谢小戎交谈开启药瓶升级并领取青蛇药剂。',
        prereqs: [{ label: '前置：完成《死镇》', questId: 'm5' }],
        entities: ['npc-xiexiaorong', 'item-qingsheyaoji']
      },
      {
        id: 'sr-pz-4',
        title: '检视蛇首，装入三部件开山庄密道',
        short: '蛇首开山庄密道',
        questId: 'm7',
        pinId: 911992,
        required: true,
        note: '检查蛇首接取《四大蛇屋》；集齐赤蛇屋蛇信、黑蛇屋蛇牙、白蛇屋蛇眼后回此装入开启密道。',
        prereqs: [
          { label: '前置：检查青蛇屋蛇首', questId: 'm6' },
          { label: '需先解开《机关船》前往白蛇屋', questId: 'boat' }
        ],
        entities: ['npc-xiexiaorong']
      },
      {
        id: 'sr-pz-5',
        title: '由后门入戏梦山庄，直推灵堂决战',
        short: '后门直推灵堂',
        questId: 'm8',
        pinId: 914194,
        required: true,
        note: '注意：进山庄前为不可逆节点（会关闭梅谷湖前期支线）。纯速通可直接经演武场、戏园直抵灵堂击败囚锋。',
        prereqs: [{ label: '前置：装齐三件蛇首部件', questId: 'm7' }],
        entities: ['npc-yuer']
      },
      {
        id: 'sr-pz-6',
        title: '顺路挑战连廊西端山庄龙柱（真结局可选）',
        short: '连廊西端龙柱',
        questId: 'blood',
        pinId: 914192,
        required: false,
        note: '若走真结局速通分支，进山庄后别漏掉连廊西端跳下木平台的这根龙柱；普通速通可跳过。',
        prereqs: [{ label: '前置：已进入戏梦山庄', questId: 'm8' }],
        entities: ['npc-yuer']
      }
    ]
  }
];
