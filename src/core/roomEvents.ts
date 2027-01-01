import type { BattlefieldLawSpec, RewardOption } from './types.ts';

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

export const ALTAR_LAW_PACT_SPEC: BattlefieldLawSpec = {
  id: 'altar_crimson_pact',
  name: '献祭狂律 · 猩红超频',
  description: '祭坛血契：暴击率 +16%、造牌 +1、伤害 ×1.12，但全场弹速 ×1.20。',
  critBonus: 0.16,
  cardGenBonus: 1,
  damageMul: 1.12,
  projectileSpeedMul: 1.2
};

export const LAW_ZONE_BONUSES = {
  critBonus: 0.12,
  cardGenBonus: 1,
  enemyProjectileSpeedMul: 1.18,
  friendlyProjectileSpeedMul: 1.15
} as const;

export function buildForgeAltarOptions(): RewardOption[] {
  return [
    {
      id: 'forge_upgrade',
      kind: 'forge_upgrade',
      title: '锻造祭坛 · 血淬强化',
      subtitle: '付出 10 HP，随机 1 张牌等级 +1（耐久 +2）',
      description: '以 10 点生命为代价永久强化 1 张卡牌威力 +28% 与耐久上限 +2。',
      rarity: 'rare',
      refId: 'forge_upgrade'
    },
    {
      id: 'forge_transform',
      kind: 'forge_transform',
      title: '锻造祭坛 · 法则重铸',
      subtitle: '付出 8 HP，转化 1 张普通牌为本流派高稀有度牌',
      description: '以 8 点生命为代价将 1 张普通牌重铸为稀有/史诗/法则牌。',
      rarity: 'epic',
      refId: 'forge_transform'
    },
    {
      id: 'forge_recharge',
      kind: 'forge_recharge',
      title: '锻造祭坛 · 核心充能',
      subtitle: '无代价 · 全牌库普通牌耐久 +3，基础攻击 +1',
      description: '稳健选择：修复全牌组有限次卡牌耐久 +3，永久基础攻击 +1。',
      rarity: 'common',
      refId: 'forge_recharge'
    }
  ];
}

export function buildLawSwitchOptions(): RewardOption[] {
  return BATTLEFIELD_LAW_PRESETS.map((law) => ({
    id: `law_${law.id}`,
    kind: 'law_switch',
    title: `法则切换 · ${law.name}`,
    subtitle: '改写当前战局全局律令',
    description: law.description,
    rarity: 'law',
    refId: law.id
  }));
}

export function buildHazardAltarOptions(): RewardOption[] {
  return [
    {
      id: 'altar_blood_forge',
      kind: 'altar_blood_forge',
      title: '献祭祭坛 · 血铸锻造',
      subtitle: '付出 15 HP → +35 金币，随机 2 张牌永久强化',
      description: '高风险换取即刻卡组质变：消耗 15 点生命（保底 15 HP），获得 35 金币并强化 2 张牌。',
      rarity: 'epic',
      refId: 'altar_blood_forge'
    },
    {
      id: 'altar_law_pact',
      kind: 'altar_law_pact',
      title: '献祭祭坛 · 律法改写',
      subtitle: '付出 10 HP → 激活【献祭狂律 · 猩红超频】',
      description: ALTAR_LAW_PACT_SPEC.description,
      rarity: 'law',
      refId: ALTAR_LAW_PACT_SPEC.id
    },
    {
      id: 'altar_elite_trial',
      kind: 'altar_elite_trial',
      title: '献祭祭坛 · 精英试炼',
      subtitle: '立即召唤 1 名章节精英 → +45 金币，清房升级为遗物奖励',
      description: '触发额外精英战，立刻获取 45 金币，并在清空本房间后获得高阶遗物三选一。',
      rarity: 'rare',
      refId: 'altar_elite_trial'
    }
  ];
}
