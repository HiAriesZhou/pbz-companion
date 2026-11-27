// 全收集逐项清单：按独立物品/点位 ID 记录进度，跨区任务不重复计数。
const COLLECTIBLES = [
  // 庞镇 · 戏梦山庄（254）珍宝：归属跨区任务《妙手空空》（全图共 16 件，本区 7 件）
  { id: 'c-pz-ink', name: '墨', category: '珍宝', region: 254, pinId: 911910, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'npc-zhang', hint: '庞镇寻宝四件之一，交由庞镇妙手小张。' },
  { id: 'c-pz-inkstone', name: '雕花边砚', category: '珍宝', region: 254, pinId: 911963, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'npc-zhang', hint: '庞镇寻宝四件之一，交由庞镇妙手小张。' },
  { id: 'c-pz-paperweight', name: '虎型镇纸', category: '珍宝', region: 254, pinId: 911864, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'item-huxingzhenzhi', hint: '天香阁二楼黄壁纸房间，可与《头牌花旦》顺路取得。' },
  { id: 'c-pz-brushrest', name: '玉笔架', category: '珍宝', region: 254, pinId: 912051, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'npc-zhang', hint: '庞镇寻宝四件之一，交由庞镇妙手小张。' },
  { id: 'c-xm-mirror', name: '将军铜镜', category: '珍宝', region: 254, pinId: 914627, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'wpn-yueleihuadeng', hint: '戏梦山庄三件珍宝之一，集齐交付得月雷华灯。' },
  { id: 'c-xm-sachet', name: '金银香囊', category: '珍宝', region: 254, pinId: 914219, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'wpn-yueleihuadeng', hint: '戏梦山庄三件珍宝之一，集齐交付得月雷华灯。' },
  { id: 'c-xm-hairpin', name: '云月金簪', category: '珍宝', region: 254, pinId: 914230, questId: 'zhang-treasures', group: 'zhang-treasures', groupTotal: 16, entityId: 'wpn-yueleihuadeng', hint: '戏梦山庄三件珍宝之一，集齐交付得月雷华灯。' },

  // 舞狮尊主（6 处记忆碎片）
  { id: 'c-pz-lion1', name: '舞狮尊主 · 其一 贺年', category: '记忆碎片', region: 254, pinId: 911774, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },
  { id: 'c-pz-lion2', name: '舞狮尊主 · 其二 引荐', category: '记忆碎片', region: 254, pinId: 911790, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },
  { id: 'c-pz-lion3', name: '舞狮尊主 · 其三 虚实', category: '记忆碎片', region: 254, pinId: 911897, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },
  { id: 'c-pz-lion4', name: '舞狮尊主 · 其四 妙法', category: '记忆碎片', region: 254, pinId: 911962, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },
  { id: 'c-pz-lion5', name: '舞狮尊主 · 其五 变故', category: '记忆碎片', region: 254, pinId: 912026, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },
  { id: 'c-pz-lion6', name: '舞狮尊主 · 其六 木人', category: '记忆碎片', region: 254, pinId: 912076, questId: 'lion-dance', group: 'lion-dance', groupTotal: 6, hint: '庞镇舞狮尊主六段记忆碎片之一。' },

  // 狡兔三窟（本区 2 处藏身处）
  { id: 'c-pz-den', name: '庞镇小张藏身处', category: '藏身处', region: 254, pinId: 911917, questId: 'zhang-dens', group: 'zhang-dens', groupTotal: 5, entityId: 'npc-zhang', hint: '庞镇后街屋下地道，五处藏身处之一。' },
  { id: 'c-xm-den', name: '戏梦山庄小张藏身处', category: '藏身处', region: 254, pinId: 914188, questId: 'zhang-dens', group: 'zhang-dens', groupTotal: 5, entityId: 'npc-zhang', hint: '戏梦山庄竹影道后房屋，五处藏身处之一。' },

  // 试炼与龙柱（本区 2 处）
  { id: 'c-pz-banyan', name: '庞镇 · 大榕树', category: '试炼与龙柱', region: 254, pinId: 912034, questId: 'banyan', group: 'banyan', groupTotal: 5, hint: '庞镇舞狮馆外大榕树，完成幻境重战得榕树之心。' },
  { id: 'c-xm-pillar', name: '戏梦山庄 · 连廊龙柱', category: '试炼与龙柱', region: 254, pinId: 914192, questId: 'blood', group: 'blood', groupTotal: 5, hint: '入庄后沿连廊西端跳下木平台抵达，五龙柱之一。' }
];
