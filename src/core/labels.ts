import type { ArchetypeId, CardCategory, CardDef, SpecialCardRule } from './types.ts';

export const CARD_CATEGORY_LABELS: Record<CardCategory, string> = {
  ATTACK_MOD: '弹道改装',
  DIRECT_STRIKE: '直接打击',
  STAT_SURVIVE: '属性续航',
  BUFF_LAW: '律法增益',
  SUMMON: '召唤协同',
  GENERATOR: '衍生造牌',
  TACTICAL: '战术位移',
  CURSE_DEBUFF: '诅咒减益'
};

export const SPECIAL_RULE_LABELS: Record<SpecialCardRule, string> = {
  AUTO_ON_DRAW: '抽即触发',
  PASSIVE_IN_HAND: '手持光环',
  BLOOD_PACT: '血契免能',
  ECHO_REPEAT: '双重回响',
  ONLY_IN_BULLET_TIME: '仅限慢放',
  CHARGE_ON_KILL: '击杀充能',
  SHIELD_BREAK_AUTO: '破盾瞬发',
  /** @deprecated Compatibility alias for canonical `SHIELD_BREAK_AUTO`. */
  AUTO_ON_SHIELD_BREAK: '破盾瞬发',
  SHATTER_ON_DEPLETE: '耗尽碎裂',
  TRIGGER_ON_EXPIRE: '消散触发',
  COPY_LAST_PLAYED: '镜像复刻',
  STREAK_FREE: '连杀免耗',
  LAST_SHOT_AMPLIFY: '末发增幅',
  HAND_DUMP: '快速倾泻'
};

export function getCardLifecyclePayoffTags(
  def: Pick<CardDef, 'specialRule' | 'onDepleteEffects' | 'onExpireEffects'>
): string[] {
  const tags: string[] = [];
  if (def.onDepleteEffects || def.specialRule === 'SHATTER_ON_DEPLETE') {
    tags.push(SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE);
  }
  if (def.onExpireEffects || def.specialRule === 'TRIGGER_ON_EXPIRE') {
    tags.push(SPECIAL_RULE_LABELS.TRIGGER_ON_EXPIRE);
  }
  return tags;
}

export const ARCHETYPE_LABELS: Record<ArchetypeId, string> = {
  barrage: '弹幕织网',
  cascade: '无限衍生',
  swarm: '机械蜂群',
  verdict: '裁决时刻'
};
