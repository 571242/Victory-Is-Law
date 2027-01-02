import type { BattlefieldLawSpec, RewardOption } from './types.ts';

function normalizeChapterIndex(chapterIndex: number): 1 | 2 | 3 | 4 {
  const clamped = Math.max(1, Math.min(4, Math.floor(chapterIndex || 1)));
  return clamped as 1 | 2 | 3 | 4;
}

export const BATTLEFIELD_LAW_PRESETS: readonly BattlefieldLawSpec[] = [
  {
    id: 'law_overclock',
    name: '超频弹幕律',
    description: '【双刃律令】暴击率 +14%，但全场（含敌方）弹幕速度 ×1.28。',
    critBonus: 0.14,
    projectileSpeedMul: 1.28
  },
  {
    id: 'law_cascade',
    name: '无限衍生律',
    description: '【双刃律令】造牌 +1、子弹时间获取 ×1.15，但全场弹幕速度 ×1.22。',
    cardGenBonus: 1,
    btGainMul: 1.15,
    projectileSpeedMul: 1.22
  },
  {
    id: 'law_execution',
    name: '终焉裁决律',
    description: '【双刃律令】全伤害 ×1.12、裁决倍率 +0.18，但全场弹幕速度 ×1.26。',
    damageMul: 1.12,
    verdictMultBonus: 0.18,
    projectileSpeedMul: 1.26
  }
];

export const CHAPTER_BATTLEFIELD_LAW_PRESETS: Record<1 | 2 | 3 | 4, readonly BattlefieldLawSpec[]> = {
  1: BATTLEFIELD_LAW_PRESETS,
  2: [
    {
      id: 'law_foundry_piston',
      name: '工坊活塞律',
      description: '【齿轮双刃】全伤害 ×1.16、暴击率 +8%，但全场弹幕速度 ×1.24。',
      damageMul: 1.16,
      critBonus: 0.08,
      projectileSpeedMul: 1.24
    },
    {
      id: 'law_foundry_smelter',
      name: '熔炉加压律',
      description: '【齿轮双刃】造牌 +1、全伤害 ×1.08，但全场弹幕速度 ×1.25。',
      cardGenBonus: 1,
      damageMul: 1.08,
      projectileSpeedMul: 1.25
    },
    {
      id: 'law_foundry_overdrive',
      name: '齿轨超速律',
      description: '【齿轮双刃】子弹时间获取 ×1.25、裁决倍率 +0.16，但全场弹幕速度 ×1.30。',
      btGainMul: 1.25,
      verdictMultBonus: 0.16,
      projectileSpeedMul: 1.3
    }
  ],
  3: [
    {
      id: 'law_mirror_refract',
      name: '镜界折射律',
      description: '【虚空双刃】暴击率 +18%、裁决倍率 +0.14，但全场弹幕速度 ×1.26。',
      critBonus: 0.18,
      verdictMultBonus: 0.14,
      projectileSpeedMul: 1.26
    },
    {
      id: 'law_mirror_echo',
      name: '悖论回响律',
      description: '【虚空双刃】造牌 +1、子弹时间获取 ×1.22，但全场弹幕速度 ×1.24。',
      cardGenBonus: 1,
      btGainMul: 1.22,
      projectileSpeedMul: 1.24
    },
    {
      id: 'law_mirror_singularity',
      name: '奇点坍缩律',
      description: '【虚空双刃】全伤害 ×1.18、暴击率 +10%，但全场弹幕速度 ×1.32。',
      damageMul: 1.18,
      critBonus: 0.1,
      projectileSpeedMul: 1.32
    }
  ],
  4: [
    {
      id: 'law_court_edict',
      name: '法庭敕令律',
      description: '【终焉双刃】全伤害 ×1.22、暴击率 +12%，但全场弹幕速度 ×1.30。',
      damageMul: 1.22,
      critBonus: 0.12,
      projectileSpeedMul: 1.3
    },
    {
      id: 'law_court_tribunal',
      name: '时间审判律',
      description: '【终焉双刃】子弹时间获取 ×1.30、裁决倍率 +0.24，但全场弹幕速度 ×1.28。',
      btGainMul: 1.3,
      verdictMultBonus: 0.24,
      projectileSpeedMul: 1.28
    },
    {
      id: 'law_court_axiom',
      name: '公理超载律',
      description: '【终焉双刃】造牌 +1、暴击率 +15%、伤害 ×1.10，但全场弹幕速度 ×1.32。',
      cardGenBonus: 1,
      critBonus: 0.15,
      damageMul: 1.1,
      projectileSpeedMul: 1.32
    }
  ]
};

export const ALL_BATTLEFIELD_LAW_PRESETS: readonly BattlefieldLawSpec[] = [
  ...CHAPTER_BATTLEFIELD_LAW_PRESETS[1],
  ...CHAPTER_BATTLEFIELD_LAW_PRESETS[2],
  ...CHAPTER_BATTLEFIELD_LAW_PRESETS[3],
  ...CHAPTER_BATTLEFIELD_LAW_PRESETS[4]
];

export function findBattlefieldLawById(id: string): BattlefieldLawSpec {
  return (
    ALL_BATTLEFIELD_LAW_PRESETS.find((law) => law.id === id) ??
    BATTLEFIELD_LAW_PRESETS[0]
  );
}

export const ALTAR_LAW_PACT_SPEC: BattlefieldLawSpec = {
  id: 'altar_crimson_pact',
  name: '献祭狂律 · 猩红超频',
  description: '祭坛血契：暴击率 +16%、造牌 +1、伤害 ×1.12，但全场弹速 ×1.20。',
  critBonus: 0.16,
  cardGenBonus: 1,
  damageMul: 1.12,
  projectileSpeedMul: 1.2
};

export const CHAPTER_ALTAR_LAW_PACTS: Record<1 | 2 | 3 | 4, BattlefieldLawSpec> = {
  1: ALTAR_LAW_PACT_SPEC,
  2: {
    id: 'altar_foundry_slag_pact',
    name: '工坊血契 · 炽铁超压',
    description: '工坊祭坛血契：全伤害 ×1.18、暴击率 +12%、子弹时间获取 ×1.12，但全场弹速 ×1.22。',
    damageMul: 1.18,
    critBonus: 0.12,
    btGainMul: 1.12,
    projectileSpeedMul: 1.22
  },
  3: {
    id: 'altar_void_prism_pact',
    name: '镜殿血契 · 虚空折射',
    description: '镜殿祭坛血契：暴击率 +20%、造牌 +1、裁决倍率 +0.16，但全场弹速 ×1.24。',
    critBonus: 0.2,
    cardGenBonus: 1,
    verdictMultBonus: 0.16,
    projectileSpeedMul: 1.24
  },
  4: {
    id: 'altar_final_verdict_pact',
    name: '法庭血契 · 终末裁决',
    description: '终焉祭坛血契：全伤害 ×1.20、裁决倍率 +0.25、子弹时间获取 ×1.20，但全场弹速 ×1.26。',
    damageMul: 1.2,
    verdictMultBonus: 0.25,
    btGainMul: 1.2,
    projectileSpeedMul: 1.26
  }
};

export function findAltarLawPactById(id: string): BattlefieldLawSpec {
  for (const ch of [1, 2, 3, 4] as const) {
    if (CHAPTER_ALTAR_LAW_PACTS[ch].id === id) {
      return CHAPTER_ALTAR_LAW_PACTS[ch];
    }
  }
  return ALTAR_LAW_PACT_SPEC;
}

export const LAW_ZONE_BONUSES = {
  critBonus: 0.12,
  cardGenBonus: 1,
  enemyProjectileSpeedMul: 1.18,
  friendlyProjectileSpeedMul: 1.15
} as const;

export function buildForgeAltarOptions(chapterIndex = 1): RewardOption[] {
  const ch = normalizeChapterIndex(chapterIndex);
  if (ch === 1) {
    return [
      {
        id: 'forge_ch1_upgrade',
        kind: 'forge_upgrade',
        title: '霓虹锻台 · 血淬强化',
        subtitle: '付出 10 HP → 1 张牌强化 +1，额外获得 18 护盾',
        description: '回廊霓虹能量灌注：以 10 点生命永久强化 1 张卡牌威力 +28% 与耐久 +2，并附加 18 点棱镜护盾。',
        rarity: 'rare',
        refId: 'forge_ch1_upgrade'
      },
      {
        id: 'forge_ch1_transform',
        kind: 'forge_transform',
        title: '霓虹锻台 · 棱镜重铸',
        subtitle: '付出 8 HP → 重铸为高阶牌并回复 +15 子弹时间',
        description: '以 8 点生命将 1 张普通牌重铸为本流派稀有/史诗/法则牌，同时折光充能 +15 子弹时间。',
        rarity: 'epic',
        refId: 'forge_ch1_transform'
      },
      {
        id: 'forge_ch1_recharge',
        kind: 'forge_recharge',
        title: '霓虹锻台 · 脉冲充能',
        subtitle: '无代价 → 全牌库耐久 +3，基础攻击 +1，移速 +10',
        description: '稳健选择：修复全牌组有限次卡牌耐久 +3，永久基础攻击 +1 并提升机动移速 +10。',
        rarity: 'common',
        refId: 'forge_ch1_recharge'
      }
    ];
  }
  if (ch === 2) {
    return [
      {
        id: 'forge_ch2_upgrade',
        kind: 'forge_upgrade',
        title: '工坊熔炉 · 炽铁双锻',
        subtitle: '付出 12 HP → 随机 2 张牌同时强化 +1（耐久 +2）',
        description: '重型蒸汽锤双次锻打：以 12 点生命换取 2 张卡牌同时永久强化。',
        rarity: 'rare',
        refId: 'forge_ch2_upgrade'
      },
      {
        id: 'forge_ch2_transform',
        kind: 'forge_transform',
        title: '工坊熔炉 · 齿轮重组',
        subtitle: '付出 8 HP → 重铸为已强化 +1 的高阶武装',
        description: '拆解并重铸 1 张普通牌为高稀有度构筑核心牌，且重铸产物自带等级 +1 强化。',
        rarity: 'epic',
        refId: 'forge_ch2_transform'
      },
      {
        id: 'forge_ch2_recharge',
        kind: 'forge_recharge',
        title: '工坊熔炉 · 润滑检修',
        subtitle: '无代价 → 全牌库耐久 +5，基础攻击 +1，+18 金币',
        description: '检修弹膛并回收废料：全牌组耐久大幅修复 +5，基础攻击 +1 并获得 18 金币。',
        rarity: 'common',
        refId: 'forge_ch2_recharge'
      }
    ];
  }
  if (ch === 3) {
    return [
      {
        id: 'forge_ch3_upgrade',
        kind: 'forge_upgrade',
        title: '镜殿星砧 · 折光超限',
        subtitle: '付出 10 HP → 1 张牌叠加超限层数（含额外弹道）',
        description: '以虚空镜光超限精炼 1 张卡牌，直接叠加 1 层超限强化。',
        rarity: 'epic',
        refId: 'forge_ch3_upgrade'
      },
      {
        id: 'forge_ch3_transform',
        kind: 'forge_transform',
        title: '镜殿星砧 · 镜像嬗变',
        subtitle: '付出 8 HP → 嬗变为高阶牌，能量上限 +0.5 并回满',
        description: '借镜界倒影重塑牌组：转化 1 张普通牌为高阶牌，并永久提升能量上限 +0.5 且立即回满能量。',
        rarity: 'epic',
        refId: 'forge_ch3_transform'
      },
      {
        id: 'forge_ch3_recharge',
        kind: 'forge_recharge',
        title: '镜殿星砧 · 虚空回充',
        subtitle: '无代价 → 全牌库耐久 +3，攻击 +2，生命上限 +10',
        description: '汲取镜殿残光修复耐久 +3、永久基础攻击 +2，同时提升最大生命上限 +10 并回复 10 HP。',
        rarity: 'common',
        refId: 'forge_ch3_recharge'
      }
    ];
  }
  return [
    {
      id: 'forge_ch4_upgrade',
      kind: 'forge_upgrade',
      title: '终焉圣锻 · 敕令双超限',
      subtitle: '付出 12 HP → 随机 2 张牌叠加超限层数',
      description: '以终焉法庭圣火刻录律文，令 2 张卡牌直接叠加超限强化层数。',
      rarity: 'law',
      refId: 'forge_ch4_upgrade'
    },
    {
      id: 'forge_ch4_transform',
      kind: 'forge_transform',
      title: '终焉圣锻 · 公理重塑',
      subtitle: '付出 8 HP → 重塑为史诗/法则牌，+4 层裁决点数',
      description: '改写牌库底层公理：将 1 张普通牌升格为史诗或法则级核心牌，并立即蓄积 +4 层裁决点数。',
      rarity: 'law',
      refId: 'forge_ch4_transform'
    },
    {
      id: 'forge_ch4_recharge',
      kind: 'forge_recharge',
      title: '终焉圣锻 · 圣律回溯',
      subtitle: '无代价 → 全牌库耐久 +6，攻击 +3，+25 护盾',
      description: '回溯武器耐久与攻击印记：全牌库耐久 +6、永久基础攻击 +3，并赋予 25 点圣律护盾。',
      rarity: 'rare',
      refId: 'forge_ch4_recharge'
    }
  ];
}

export function buildLawSwitchOptions(chapterIndex = 1): RewardOption[] {
  const ch = normalizeChapterIndex(chapterIndex);
  const presets = CHAPTER_BATTLEFIELD_LAW_PRESETS[ch];
  const prefixByChapter: Record<1 | 2 | 3 | 4, string> = {
    1: '回廊法则切换',
    2: '工坊法则切换',
    3: '镜殿法则切换',
    4: '法庭法则切换'
  };
  return presets.map((law) => ({
    id: `law_ch${ch}_${law.id}`,
    kind: 'law_switch',
    title: `${prefixByChapter[ch]} · ${law.name}`,
    subtitle: `第 ${ch} 章专属律令 · 改写当前战局全局规则`,
    description: law.description,
    rarity: 'law',
    refId: law.id
  }));
}

export function buildHazardAltarOptions(chapterIndex = 1): RewardOption[] {
  const ch = normalizeChapterIndex(chapterIndex);
  const pact = CHAPTER_ALTAR_LAW_PACTS[ch];
  const configByChapter: Record<
    1 | 2 | 3 | 4,
    {
      prefix: string;
      forgeTitle: string;
      forgeSubtitle: string;
      forgeDesc: string;
      pactBonusText: string;
      trialTitle: string;
      trialSubtitle: string;
      trialDesc: string;
    }
  > = {
    1: {
      prefix: '回廊献祭坛',
      forgeTitle: '回廊献祭坛 · 霓虹血铸',
      forgeSubtitle: '付出 15 HP → +35 金币，2 张牌强化，+20 护盾',
      forgeDesc: '第 1 章霓虹血祭：消耗 15 HP（保底 15 HP），获 35 金币、强化 2 张牌并生成 20 护盾。',
      pactBonusText: '并附加 +10 护盾',
      trialTitle: '回廊献祭坛 · 守卫试炼',
      trialSubtitle: '召唤章节精英 → +45 金币，+20 护盾，清房获遗物',
      trialDesc: '触发第 1 章精英试炼，立刻获 45 金币与 20 护盾，清房后奖励高阶遗物三选一。'
    },
    2: {
      prefix: '工坊献祭坛',
      forgeTitle: '工坊献祭坛 · 熔渣血铸',
      forgeSubtitle: '付出 15 HP → +55 金币，2 张牌强化，全库耐久 +3',
      forgeDesc: '第 2 章熔炉血祭：消耗 15 HP（保底 15 HP），获 55 金币、强化 2 张牌并全牌库充能 +3。',
      pactBonusText: '并回收 +20 金币',
      trialTitle: '工坊献祭坛 · 巨像试炼',
      trialSubtitle: '召唤章节精英 → +60 金币，强化 1 张牌，清房获遗物',
      trialDesc: '触发第 2 章精英试炼，立刻获 60 金币并免费强化 1 张牌，清房后奖励遗物三选一。'
    },
    3: {
      prefix: '镜殿献祭坛',
      forgeTitle: '镜殿献祭坛 · 虚空血铸',
      forgeSubtitle: '付出 15 HP → +40 金币，2 张牌超限强化，+20 子弹时间',
      forgeDesc: '第 3 章虚空血祭：消耗 15 HP（保底 15 HP），获 40 金币、2 张牌叠加超限并回复 +20 子弹时间。',
      pactBonusText: '并回复 +25 子弹时间',
      trialTitle: '镜殿献祭坛 · 镜魇试炼',
      trialSubtitle: '召唤章节精英 → +50 金币，回满能量与 +30 子弹时间',
      trialDesc: '触发第 3 章精英试炼，立刻获 50 金币、回满能量与 +30 子弹时间，清房奖励遗物。'
    },
    4: {
      prefix: '法庭献祭坛',
      forgeTitle: '法庭献祭坛 · 圣血锻造',
      forgeSubtitle: '付出 18 HP → +60 金币，3 张牌强化，基础攻击 +2',
      forgeDesc: '第 4 章终焉血祭：消耗 18 HP（保底 15 HP），获 60 金币、强化 3 张牌并永久基础攻击 +2。',
      pactBonusText: '并获 +3 裁决点数与 +15 护盾',
      trialTitle: '法庭献祭坛 · 裁决试炼',
      trialSubtitle: '召唤章节精英 → +75 金币，攻击 +2 与 +3 裁决点数',
      trialDesc: '触发第 4 章精英试炼，立刻获 75 金币、基础攻击 +2 与 +3 裁决点数，清房奖励遗物。'
    }
  };
  const cfg = configByChapter[ch];

  return [
    {
      id: `altar_ch${ch}_blood_forge`,
      kind: 'altar_blood_forge',
      title: cfg.forgeTitle,
      subtitle: cfg.forgeSubtitle,
      description: cfg.forgeDesc,
      rarity: 'epic',
      refId: `altar_ch${ch}_blood_forge`
    },
    {
      id: `altar_ch${ch}_law_pact`,
      kind: 'altar_law_pact',
      title: `${cfg.prefix} · ${pact.name}`,
      subtitle: `付出 10 HP → 激活【${pact.name}】${cfg.pactBonusText}`,
      description: pact.description,
      rarity: 'law',
      refId: pact.id
    },
    {
      id: `altar_ch${ch}_elite_trial`,
      kind: 'altar_elite_trial',
      title: cfg.trialTitle,
      subtitle: cfg.trialSubtitle,
      description: cfg.trialDesc,
      rarity: 'rare',
      refId: `altar_ch${ch}_elite_trial`
    }
  ];
}

export function buildSynthesisBenchOptions(chapterIndex = 1): RewardOption[] {
  const ch = normalizeChapterIndex(chapterIndex);
  const catalystCost = 18 + (ch - 1) * 10;
  return [
    {
      id: `bench_ch${ch}_fuse`,
      kind: 'bench_fuse',
      title: '合成工作台 · 定向锻造',
      subtitle: '无代价 · 立即合成牌组首组兼容配方（无匹配则赠 1 张本流派锻造牌）',
      description: '启动高精度合成台：若牌组中存在可合成配对则直接执行确定性锻造；否则以工作台原料铸造 1 张强力锻造牌入库。',
      rarity: 'law',
      refId: `bench_ch${ch}_fuse`
    },
    {
      id: `bench_ch${ch}_catalyst`,
      kind: 'bench_catalyst',
      title: '合成工作台 · 购置催化素材',
      subtitle: `消耗 ${catalystCost} 金币（不足时免费赠 1 张基础素材）→ 获得催化/素材牌 + 护盾`,
      description: '补充合成催化核与高能素材牌，显著提高战斗中手牌触发双牌合成的概率，并获得 15 点护盾。',
      rarity: 'rare',
      refId: `bench_ch${ch}_catalyst`,
      costGold: catalystCost
    },
    {
      id: `bench_ch${ch}_empower`,
      kind: 'bench_empower',
      title: '合成工作台 · 锻造共鸣增幅',
      subtitle: '无代价 · 强化已有锻造/合成牌并全牌库耐久 +3',
      description: '对牌组中的锻造与合成体系卡牌进行二次增幅（强化 +1 并延长耐久），稳妥无风险。',
      rarity: 'epic',
      refId: `bench_ch${ch}_empower`
    }
  ];
}

export function buildVaultOptions(chapterIndex = 1): RewardOption[] {
  const ch = normalizeChapterIndex(chapterIndex);
  const wagerGold = 25 + (ch - 1) * 15;
  return [
    {
      id: `vault_ch${ch}_relic_wager`,
      kind: 'vault_relic_wager',
      title: '秘藏保险库 · 珍稀遗物豪赌',
      subtitle: `付出 ${wagerGold} 金币（不足则扣 14 HP）→ 立即开启 1 件高匹配珍稀遗物`,
      description: '强行撬开保险库主舱：支付金币或以 14 HP 为代价，直接获取 1 件高契合度珍稀遗物。',
      rarity: 'law',
      refId: `vault_ch${ch}_relic_wager`,
      costGold: wagerGold
    },
    {
      id: `vault_ch${ch}_forged_wager`,
      kind: 'vault_forged_wager',
      title: '秘藏保险库 · 超限密匣锻造',
      subtitle: '付出 12 HP → 随机 2 张牌叠加超限层数，+30 护盾',
      description: '承受高能反噬解锁超限密匣：扣减 12 HP（保底 15 HP），为 2 张牌叠加超限强化并获得 30 护盾。',
      rarity: 'epic',
      refId: `vault_ch${ch}_forged_wager`
    },
    {
      id: `vault_ch${ch}_safe_cache`,
      kind: 'vault_safe_cache',
      title: '秘藏保险库 · 外围应急补给',
      subtitle: '无代价 · +25 金币，回复 20 HP',
      description: '稳健撤离外围补给箱：无任何风险，直接拾取 25 金币并恢复 20 点生命。',
      rarity: 'common',
      refId: `vault_ch${ch}_safe_cache`
    }
  ];
}
