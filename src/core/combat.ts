import { AFFIX_MAP, RELIC_MAP, getCardDef, getEnemyDef } from '../data/index.ts';
import { safeAdd, safeMul, safeNum } from './bignum.ts';
import { ARENA_H, ARENA_W, WALL_PAD } from './levelGen.ts';
import type { SeededRng } from './rng.ts';
import type {
  CardInstance,
  EnemyEntity,
  EndlessAffixDef,
  PlayerState
} from './types.ts';

export interface OnHitGenerateStatSpec {
  cardId: string;
  chance: number;
  count: number;
  cooldownSec: number;
}

export interface ComputedPlayerStats {
  damageMul: number;
  critChance: number;
  critMul: number;
  bonusProjectiles: number;
  bounceAdd: number;
  pierceAdd: number;
  splitAdd: number;
  summonCap: number;
  fireRateMul: number;
  moveSpeedMul: number;
  btDrainMul: number;
  btGainMul: number;
  energyRegenMul: number;
  lifesteal: number;
  exhaustToDamage: number;
  genCardBonus: number;
  chainTriggerBonus: number;
  verdictMultBonus: number;
  autoChainNext: boolean;
  rearCritGuaranteed?: boolean;
  rearCritMulAdd?: number;
  nextRearVolleyMul?: number;
  soulLinkPerEchoMul?: number;
  onHitGenerateSpecs?: OnHitGenerateStatSpec[];
  volatileOverdrawDamageMul?: number;
}

export interface ArenaPoint {
  x: number;
  y: number;
}

export function computePlayerStats(
  player: PlayerState,
  hand: readonly CardInstance[] = [],
  lawCritBonus = 0,
  lawGenBonus = 0,
  out?: ComputedPlayerStats,
  lawDamageMul = 1,
  lawVerdictBonus = 0,
  lawBtGainMul = 1,
  hazardFireRateMul = 1
): ComputedPlayerStats {
  let damageMul = safeMul(1, lawDamageMul);
  let critChance = 0.14 + lawCritBonus;
  let critMul = 1.75;
  let bonusProjectiles = 0;
  let bounceAdd = 0;
  let pierceAdd = 0;
  let splitAdd = 0;
  let summonCap = 5;
  let fireRateMul = hazardFireRateMul;
  let moveSpeedMul = 1;
  let btDrainMul = 1;
  let btGainMul = lawBtGainMul;
  let energyRegenMul = 1;
  let lifesteal = 0;
  let exhaustToDamage = 0;
  let genCardBonus = lawGenBonus;
  let chainTriggerBonus = 0;
  let verdictMultBonus = lawVerdictBonus;
  let autoChainNext = false;
  let rearCritGuaranteed = false;
  let rearCritMulAdd = 0;
  let nextRearVolleyMul = 1;
  let soulLinkPerEchoMul = 0;
  let volatileOverdrawDamageMul = 0;
  const onHitGenerateSpecs: OnHitGenerateStatSpec[] = out?.onHitGenerateSpecs ?? [];
  onHitGenerateSpecs.length = 0;

  for (const r of player.relics) {
    const def = RELIC_MAP.get(r.id);
    if (!def) continue;
    const s = r.stacks;
    const st = def.stats;
    if (st.damageMul) {
      damageMul = safeMul(damageMul, Math.pow(st.damageMul, s));
    }
    if (st.critChanceAdd) critChance += st.critChanceAdd * s;
    if (st.critMulAdd) critMul += st.critMulAdd * s;
    if (st.bonusProjectiles) bonusProjectiles += st.bonusProjectiles * s;
    if (st.bounceAdd) bounceAdd += st.bounceAdd * s;
    if (st.pierceAdd) pierceAdd += st.pierceAdd * s;
    if (st.splitAdd) splitAdd += st.splitAdd * s;
    if (st.summonCapAdd) summonCap += st.summonCapAdd * s;
    if (st.btDrainMul) btDrainMul *= Math.pow(st.btDrainMul, s);
    if (st.btCritAdd && player.bulletTimeActive) critChance += st.btCritAdd * s;
    if (st.genCardBonus) genCardBonus += st.genCardBonus * s;
    if (st.chainTriggerBonus) chainTriggerBonus += st.chainTriggerBonus * s;
    if (st.verdictMultBonus) verdictMultBonus += st.verdictMultBonus * s;
    if (st.energyRegenMul) energyRegenMul *= Math.pow(st.energyRegenMul, s);
  }

  // Passive auras from SPECIAL (PASSIVE_IN_HAND) cards held in hand!
  for (const c of hand) {
    const def = getCardDef(c.defId);
    if (def.lifecycle === 'SPECIAL' && def.specialRule === 'PASSIVE_IN_HAND' && def.passiveAura) {
      const a = def.passiveAura;
      if (a.damageMul) damageMul = safeMul(damageMul, a.damageMul);
      if (a.critChanceAdd) critChance += a.critChanceAdd;
      if (a.moveSpeedMul) moveSpeedMul *= a.moveSpeedMul;
      if (a.btGainMul) btGainMul *= a.btGainMul;
    }
  }

  for (const m of player.activeMods) {
    const sp = m.spec;
    if (sp.bonusProjectiles) bonusProjectiles += sp.bonusProjectiles;
    if (sp.bounceAdd) bounceAdd += sp.bounceAdd;
    if (sp.pierceAdd) pierceAdd += sp.pierceAdd;
    if (sp.splitAdd) splitAdd += sp.splitAdd;
    if (sp.critChanceAdd) critChance += sp.critChanceAdd;
    if (sp.critMulAdd) critMul += sp.critMulAdd;
    if (sp.damageMul) damageMul = safeMul(damageMul, sp.damageMul);
  }

  for (const b of player.activeBuffs) {
    const sp = b.spec;
    if (sp.fireRateMul) fireRateMul *= sp.fireRateMul;
    if (sp.moveSpeedMul) moveSpeedMul *= sp.moveSpeedMul;
    if (sp.critChanceAdd) critChance += sp.critChanceAdd;
    if (sp.critMulAdd) critMul += sp.critMulAdd;
    if (sp.damageMul) damageMul = safeMul(damageMul, sp.damageMul);
    if (sp.btDrainMul) btDrainMul *= sp.btDrainMul;
    if (sp.btGainMul) btGainMul *= sp.btGainMul;
    if (sp.lifesteal) lifesteal += sp.lifesteal;
    if (sp.exhaustToDamage) exhaustToDamage = safeAdd(exhaustToDamage, sp.exhaustToDamage);
    if (sp.autoChainNext) autoChainNext = true;
    if (sp.rearCritGuaranteed) rearCritGuaranteed = true;
    if (sp.rearCritMulAdd) rearCritMulAdd = safeAdd(rearCritMulAdd, sp.rearCritMulAdd);
    if (sp.nextRearVolleyMul && sp.nextRearVolleyMul > 1) {
      nextRearVolleyMul = safeMul(nextRearVolleyMul, sp.nextRearVolleyMul);
    }
    if (sp.soulLinkPerEchoMul) {
      soulLinkPerEchoMul = safeAdd(soulLinkPerEchoMul, sp.soulLinkPerEchoMul);
    }
    if (sp.onHitGenerate) {
      onHitGenerateSpecs.push({
        cardId: sp.onHitGenerate.cardId,
        chance: Math.max(0, Math.min(1, safeNum(sp.onHitGenerate.chance ?? 1, 1))),
        count: Math.max(1, Math.min(2, Math.floor(safeNum(sp.onHitGenerate.count ?? 1, 1)))),
        cooldownSec: Math.max(0, safeNum(sp.onHitGenerate.cooldownSec ?? 0, 0))
      });
    }
    if (sp.volatileOverdrawDamageMul) {
      volatileOverdrawDamageMul = safeAdd(
        volatileOverdrawDamageMul,
        safeNum(sp.volatileOverdrawDamageMul, 0)
      );
    }
  }

  if (critChance > 1) {
    const overflow = critChance - 1;
    critMul += overflow * 1.25;
    critChance = 1;
  }

  const target: ComputedPlayerStats = out ?? {
    damageMul: 1,
    critChance: 0,
    critMul: 1.75,
    bonusProjectiles: 0,
    bounceAdd: 0,
    pierceAdd: 0,
    splitAdd: 0,
    summonCap: 5,
    fireRateMul: 1,
    moveSpeedMul: 1,
    btDrainMul: 1,
    btGainMul: 1,
    energyRegenMul: 1,
    lifesteal: 0,
    exhaustToDamage: 0,
    genCardBonus: 0,
    chainTriggerBonus: 0,
    verdictMultBonus: 0,
    autoChainNext: false,
    rearCritGuaranteed: false,
    rearCritMulAdd: 0,
    nextRearVolleyMul: 1,
    soulLinkPerEchoMul: 0,
    onHitGenerateSpecs,
    volatileOverdrawDamageMul: 0
  };
  target.damageMul = safeNum(damageMul, 1);
  target.critChance = Math.max(0, Math.min(1, critChance));
  target.critMul = safeNum(critMul, 1.75);
  target.bonusProjectiles = Math.min(48, bonusProjectiles);
  target.bounceAdd = Math.min(12, bounceAdd);
  target.pierceAdd = Math.min(20, pierceAdd);
  target.splitAdd = Math.min(8, splitAdd);
  target.summonCap = Math.min(36, summonCap);
  target.fireRateMul = Math.min(4.5, Math.max(0.4, fireRateMul));
  target.moveSpeedMul = Math.min(2.2, Math.max(0.5, moveSpeedMul));
  target.btDrainMul = Math.max(0.2, Math.min(2, btDrainMul));
  target.btGainMul = btGainMul;
  target.energyRegenMul = Math.min(5, energyRegenMul);
  target.lifesteal = Math.min(0.45, lifesteal);
  target.exhaustToDamage = exhaustToDamage;
  target.genCardBonus = Math.min(6, genCardBonus);
  target.chainTriggerBonus = Math.min(6, chainTriggerBonus);
  target.verdictMultBonus = verdictMultBonus;
  target.autoChainNext = autoChainNext;
  target.rearCritGuaranteed = rearCritGuaranteed;
  target.rearCritMulAdd = safeNum(rearCritMulAdd, 0);
  target.nextRearVolleyMul = Math.max(1, safeNum(nextRearVolleyMul, 1));
  target.soulLinkPerEchoMul = safeNum(soulLinkPerEchoMul, 0);
  target.onHitGenerateSpecs = onHitGenerateSpecs;
  target.volatileOverdrawDamageMul = Math.min(8, Math.max(0, safeNum(volatileOverdrawDamageMul, 0)));
  return target;
}

let enemyUidSeq = 1;

export function spawnEnemyEntity(
  defId: string,
  x: number,
  y: number,
  hpScale: number,
  damageScale: number,
  speedScale: number,
  affixes: EndlessAffixDef['id'][],
  rng: SeededRng,
  splitGeneration = 0
): EnemyEntity {
  const def = getEnemyDef(defId);
  let hpMul = hpScale;
  let dmgMul = damageScale;
  for (const afId of affixes) {
    const af = AFFIX_MAP.get(afId);
    if (!af) continue;
    hpMul = safeMul(hpMul, af.hpMul);
    dmgMul = safeMul(dmgMul, af.damageMul);
  }
  if (splitGeneration > 0) {
    hpMul = safeMul(hpMul, 0.35);
    dmgMul = safeMul(dmgMul, 0.7);
  }

  const maxHp = Math.max(12, Math.round(safeMul(def.hp, hpMul)));
  const hasShield =
    def.role === 'boss' ||
    def.id === 'shield_warden' ||
    affixes.includes('shield_regen');
  const maxShield = hasShield ? Math.round(safeMul(maxHp, 0.28)) : 0;

  return {
    id: `en_${enemyUidSeq++}`,
    defId: def.id,
    name: def.name,
    role: def.role,
    x: Math.max(WALL_PAD + 36, Math.min(ARENA_W - WALL_PAD - 36, x)),
    y: Math.max(WALL_PAD + 36, Math.min(ARENA_H - WALL_PAD - 36, y)),
    vx: 0,
    vy: 0,
    radius: splitGeneration > 0 ? Math.max(9, def.radius * 0.68) : def.radius,
    hp: maxHp,
    maxHp,
    shield: maxShield,
    maxShield,
    speed: def.speed * speedScale,
    contactDamage: Math.max(3, safeMul(def.contactDamage, dmgMul)),
    fireInterval: Math.max(0.45, def.fireInterval / Math.min(1.6, speedScale)),
    fireCooldown: rng.range(0.55, def.fireInterval),
    projectileSpeed: def.projectileSpeed * Math.min(1.45, speedScale),
    projectileDamage: Math.max(3, safeMul(def.projectileDamage, dmgMul)),
    pattern: def.pattern,
    spriteId: def.spriteId,
    goldValue: def.goldValue,
    hitFlashSec: 0,
    phase: 1,
    phaseTimer: 0,
    telegraphSec: 0,
    telegraphAngle: 0,
    facingAngle: Math.PI,
    shieldAngle: def.pattern === 'boss_arbiter' ? Math.PI : undefined,
    invulnSec: 0,
    vulnerableSec: 0,
    vulnerableMul: 1,
    slowSec: 0,
    slowMul: 1,
    burnSec: 0,
    burnDps: 0,
    affixes: [...affixes],
    splitGeneration
  };
}

export function clampToArena(
  x: number,
  y: number,
  radius: number,
  out?: ArenaPoint
): ArenaPoint {
  const cx = Math.max(WALL_PAD + radius, Math.min(ARENA_W - WALL_PAD - radius, x));
  const cy = Math.max(WALL_PAD + radius, Math.min(ARENA_H - WALL_PAD - radius, y));
  if (out) {
    out.x = cx;
    out.y = cy;
    return out;
  }
  return { x: cx, y: cy };
}
