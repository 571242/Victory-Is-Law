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
        subtitle: '付出 10 HP，随机 1 张牌等级 +1（耐久 +2）',
        description: '回廊霓虹能量灌注：以 10 点生命为代价永久强化 1 张卡牌威力 +28% 与耐久上限 +2。',
        rarity: 'rare',
        refId: 'forge_upgrade'
      },
      {
        id: 'forge_ch1_transform',
        kind: 'forge_transform',
        title: '霓虹锻台 · 棱镜重铸',
        subtitle: '付出 8 HP，转化 1 张普通牌为本流派高稀有度牌',
        description: '以 8 点生命为代价将 1 张普通牌重铸为本流派稀有/史诗/法则牌。',
        rarity: 'epic',
        refId: 'forge_transform'
      },
      {
        id: 'forge_ch1_recharge',
        kind: 'forge_recharge',
        title: '霓虹锻台 · 脉冲充能',
        subtitle: '无代价 · 全牌库普通牌耐久 +3，基础攻击 +1',
        description: '稳健选择：修复全牌组有限次卡牌耐久 +3，永久基础攻击 +1。',
        rarity: 'common',
        refId: 'forge_recharge'
      }
    ];
  }
  if (ch === 2) {
    return [
      {
        id: 'forge_ch2_upgrade',
        kind: 'forge_upgrade',
        title: '工坊熔炉 · 炽铁淬炼',
        subtitle: '付出 10 HP，随机 1 张牌等级 +1（耐久 +2）',
        description: '重型蒸汽锤锻打：以 10 点生命换取 1 张卡牌永久高能强化。',
        rarity: 'rare',
        refId: 'forge_upgrade'
      },
      {
        id: 'forge_ch2_transform',
        kind: 'forge_transform',
        title: '工坊熔炉 · 齿轮重组',
        subtitle: '付出 8 HP，转化 1 张普通牌为高阶武装',
        description: '拆解并重铸 1 张普通牌为高稀有度构筑核心牌。',
        rarity: 'epic',
        refId: 'forge_transform'
      },
      {
        id: 'forge_ch2_recharge',
        kind: 'forge_recharge',
        title: '工坊熔炉 · 润滑检修',
        subtitle: '无代价 · 全牌库耐久 +3，基础攻击 +1',
        description: '检修弹膛与传动轴：修复全牌组普通牌耐久 +3，基础攻击永久 +1。',
        rarity: 'common',
        refId: 'forge_recharge'
      }
    ];
  }
  if (ch === 3) {
    return [
      {
        id: 'forge_ch3_upgrade',
        kind: 'forge_upgrade',
        title: '镜殿星砧 · 折光精炼',
        subtitle: '付出 10 HP，随机 1 张牌等级 +1（耐久 +2）',
        description: '以虚空镜光精炼 1 张卡牌，永久提升威力 +28% 与耐久上限 +2。',
        rarity: 'rare',
        refId: 'forge_upgrade'
      },
      {
        id: 'forge_ch3_transform',
        kind: 'forge_transform',
        title: '镜殿星砧 · 镜像嬗变',
        subtitle: '付出 8 HP，将 1 张普通牌嬗变为高阶牌',
        description: '借镜界倒影重塑牌组结构，将 1 张普通牌转化为稀有/史诗/法则牌。',
        rarity: 'epic',
        refId: 'forge_transform'
      },
      {
        id: 'forge_ch3_recharge',
        kind: 'forge_recharge',
        title: '镜殿星砧 · 虚空回充',
        subtitle: '无代价 · 全牌库耐久 +3，基础攻击 +1',
        description: '汲取镜殿残光修复所有有限次卡牌耐久 +3，并令基础攻击 +1。',
        rarity: 'common',
        refId: 'forge_recharge'
      }
    ];
  }
  return [
    {
      id: 'forge_ch4_upgrade',
      kind: 'forge_upgrade',
      title: '终焉圣锻 · 敕令升华',
      subtitle: '付出 10 HP，随机 1 张牌等级 +1（耐久 +2）',
      description: '以终焉法庭圣火刻录律文，永久强化 1 张卡牌威力与耐久。',
      rarity: 'rare',
      refId: 'forge_upgrade'
    },
    {
      id: 'forge_ch4_transform',
      kind: 'forge_transform',
      title: '终焉圣锻 · 公理重塑',
      subtitle: '付出 8 HP，重塑 1 张普通牌为终极高阶牌',
      description: '改写牌库底层公理，将 1 张普通牌升格为本流派高稀有度核心牌。',
      rarity: 'epic',
      refId: 'forge_transform'
    },
    {
      id: 'forge_ch4_recharge',
      kind: 'forge_recharge',
      title: '终焉圣锻 · 圣律回溯',
      subtitle: '无代价 · 全牌库耐久 +3，基础攻击 +1',
      description: '回溯武器耐久与攻击印记：全牌库耐久 +3，永久基础攻击 +1。',
      rarity: 'common',
      refId: 'forge_recharge'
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
  const themeByChapter: Record<
    1 | 2 | 3 | 4,
    { prefix: string; forgeTitle: string; trialTitle: string }
  > = {
    1: {
      prefix: '回廊献祭坛',
      forgeTitle: '回廊献祭坛 · 霓虹血铸',
      trialTitle: '回廊献祭坛 · 守卫试炼'
    },
    2: {
      prefix: '工坊献祭坛',
      forgeTitle: '工坊献祭坛 · 熔渣血铸',
      trialTitle: '工坊献祭坛 · 巨像试炼'
    },
    3: {
      prefix: '镜殿献祭坛',
      forgeTitle: '镜殿献祭坛 · 虚空血铸',
      trialTitle: '镜殿献祭坛 · 镜魇试炼'
    },
    4: {
      prefix: '法庭献祭坛',
      forgeTitle: '法庭献祭坛 · 圣血锻造',
      trialTitle: '法庭献祭坛 · 裁决试炼'
    }
  };
  const theme = themeByChapter[ch];

  return [
    {
      id: `altar_ch${ch}_blood_forge`,
      kind: 'altar_blood_forge',
      title: theme.forgeTitle,
      subtitle: '付出 15 HP → +35 金币，随机 2 张牌永久强化',
      description: `第 ${ch} 章高风险祭典：消耗 15 点生命（保底 15 HP），获得 35 金币并强化 2 张牌。`,
      rarity: 'epic',
      refId: `altar_ch${ch}_blood_forge`
    },
    {
      id: `altar_ch${ch}_law_pact`,
      kind: 'altar_law_pact',
      title: `${theme.prefix} · ${pact.name}`,
      subtitle: `付出 10 HP → 激活【${pact.name}】`,
      description: pact.description,
      rarity: 'law',
      refId: pact.id
    },
    {
      id: `altar_ch${ch}_elite_trial`,
      kind: 'altar_elite_trial',
      title: theme.trialTitle,
      subtitle: '立即召唤 1 名章节精英 → +45 金币，清房升级为遗物奖励',
      description: `触发第 ${ch} 章额外精英战，立刻获取 45 金币，并在清空本房间后获得高阶遗物三选一。`,
      rarity: 'rare',
      refId: `altar_ch${ch}_elite_trial`
    }
  ];
}
