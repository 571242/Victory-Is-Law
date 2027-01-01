import { safeAdd, safeMul, safeNum } from './bignum.ts';
import type {
  ActiveWeaponStance,
  EnemyEntity,
  FallenSummonRecord,
  ProjectileEffectSpec,
  SummonEntity
} from './types.ts';

export const REAR_ARC_CONE_DEG = 120;
export const REAR_ARC_HALF_RAD = ((REAR_ARC_CONE_DEG * Math.PI) / 180) * 0.5;
export const BASE_BACKSTAB_DAMAGE_MUL = 1.35;
export const MAX_SUMMON_GRAVEYARD = 24;

export interface StanceVolleyResolution {
  projectileSpec: ProjectileEffectSpec;
  fireIntervalMul: number;
  recoilImpulse: number;
  critChanceAdd: number;
  critMulAdd: number;
  hybridSlashRadius: number;
  hybridSlashDamageMul: number;
}

/**
 * Resolves primary volley parameters from an active weapon stance combined with
 * player combat stats, applying progressive spread for sustained fire stances
 * such as Vulcan Gatling.
 */
export function resolvePrimaryVolleyFromStance(
  stance: ActiveWeaponStance,
  bonusProjectiles: number,
  pierceAdd: number,
  bounceAdd: number,
  splitAdd: number
): StanceVolleyResolution {
  const sp = stance.spec;
  const totalCount = Math.min(24, Math.max(1, sp.projectileCount + bonusProjectiles));
  const progressiveSpread = sp.progressiveSpreadDeg
    ? Math.min(
        sp.maxProgressiveSpreadDeg ?? 36,
        stance.sustainedShots * sp.progressiveSpreadDeg
      )
    : 0;
  const bonusSpread =
    sp.spreadDeg === 0 && bonusProjectiles > 0
      ? Math.min(18, bonusProjectiles * 3.5)
      : 0;
  const spreadDeg = Math.min(95, sp.spreadDeg + progressiveSpread + bonusSpread);

  return {
    projectileSpec: {
      count: totalCount,
      damageMul: safeNum(sp.damageMul, 1),
      speed: sp.speed,
      spreadDeg,
      radius: sp.radius,
      pierce: (sp.pierce ?? 0) + pierceAdd,
      bounces: (sp.bounces ?? 0) + bounceAdd,
      splitCount: (sp.splitCount ?? 0) + splitAdd,
      homing: sp.homing ?? 0,
      maxAge: sp.maxAge,
      delayDetonateSec: sp.delayDetonateSec,
      aoeRadius: sp.aoeRadius,
      isLaser: sp.isLaser,
      spriteId: sp.spriteId
    },
    fireIntervalMul: Math.max(0.25, Math.min(4.0, sp.fireIntervalMul)),
    recoilImpulse: Math.max(0, Math.min(64, sp.recoilImpulse)),
    critChanceAdd: sp.critChanceAdd ?? 0,
    critMulAdd: sp.critMulAdd ?? 0,
    hybridSlashRadius: sp.hybridSlashRadius ?? 0,
    hybridSlashDamageMul: sp.hybridSlashDamageMul ?? 0
  };
}

/**
 * Composes a chambered ballistic card's projectile volley with an active weapon
 * stance's volley geometry, preserving stance projectile count, spread (including
 * progressive spread), pierce, bounces, spriteId, and bounded damage scaling via
 * bignum.ts.
 */
export function composeChamberVolleyWithStance(
  cardSpec: ProjectileEffectSpec,
  stanceResolution: StanceVolleyResolution,
  effectiveScale: number,
  cardBonusProjectiles = 0,
  pierceAdd = 0,
  bounceAdd = 0,
  splitAdd = 0,
  seqPierceAdd = 0,
  seqBounceAdd = 0,
  seqSplitAdd = 0
): ProjectileEffectSpec {
  const sp = stanceResolution.projectileSpec;
  const cardTotalCount = Math.max(1, cardSpec.count + cardBonusProjectiles);
  const count = Math.min(40, Math.max(sp.count, cardTotalCount));

  // Bound card damage weight so multi-pellet stances and heavy finishers stay balanced and finite
  const cardWeight = Math.max(0.65, Math.min(1.6, safeNum(cardSpec.damageMul, 1)));
  const composedDamageMul = Math.max(
    0.1,
    safeMul(safeMul(safeNum(sp.damageMul, 1), cardWeight), safeNum(effectiveScale, 1))
  );

  const spreadDeg = Math.min(
    95,
    sp.spreadDeg > 0
      ? sp.spreadDeg
      : count > 1
        ? Math.max(sp.spreadDeg, cardSpec.spreadDeg || 0)
        : 0
  );

  const pierce =
    Math.max(sp.pierce ?? 0, (cardSpec.pierce ?? 0) + pierceAdd) + seqPierceAdd;
  const bounces =
    Math.max(sp.bounces ?? 0, (cardSpec.bounces ?? 0) + bounceAdd) + seqBounceAdd;
  const splitCount =
    Math.max(sp.splitCount ?? 0, (cardSpec.splitCount ?? 0) + splitAdd) + seqSplitAdd;

  const aoeRadius = Math.max(sp.aoeRadius ?? 0, cardSpec.aoeRadius ?? 0);

  return {
    ...cardSpec,
    count,
    damageMul: composedDamageMul,
    speed: sp.speed,
    spreadDeg,
    radius: Math.max(sp.radius, cardSpec.radius),
    pierce,
    bounces,
    splitCount,
    homing: Math.max(sp.homing ?? 0, cardSpec.homing ?? 0),
    maxAge: sp.maxAge ?? cardSpec.maxAge,
    delayDetonateSec: sp.delayDetonateSec ?? cardSpec.delayDetonateSec,
    aoeRadius: aoeRadius > 0 ? aoeRadius : undefined,
    isLaser: Boolean(sp.isLaser || cardSpec.isLaser) || undefined,
    spriteId: sp.spriteId
  };
}

/**
 * Computes recoil displacement opposite the aim direction.
 */
export function computeRecoilOffset(
  playerX: number,
  playerY: number,
  aimX: number,
  aimY: number,
  recoilImpulse: number
): { dx: number; dy: number } {
  if (recoilImpulse <= 0) return { dx: 0, dy: 0 };
  const angle = Math.atan2(aimY - playerY, aimX - playerX);
  return {
    dx: -Math.cos(angle) * recoilImpulse,
    dy: -Math.sin(angle) * recoilImpulse
  };
}

/**
 * Evaluates whether an attack originating from (originX, originY) strikes
 * within the enemy's rear arc cone (default 120 degrees, i.e., +-60 deg around
 * enemy.facingAngle + Math.PI).
 */
export function isRearArcHit(
  originX: number,
  originY: number,
  enemyX: number,
  enemyY: number,
  enemyFacingAngle: number,
  coneDeg = REAR_ARC_CONE_DEG
): boolean {
  const dx = originX - enemyX;
  const dy = originY - enemyY;
  if (dx === 0 && dy === 0) return false;
  const hitFromAngle = Math.atan2(dy, dx);
  const rearAngle = enemyFacingAngle + Math.PI;
  const diff = Math.abs(
    Math.atan2(Math.sin(hitFromAngle - rearAngle), Math.cos(hitFromAngle - rearAngle))
  );
  const halfConeRad = ((coneDeg * Math.PI) / 180) * 0.5;
  return diff <= halfConeRad + 1e-6;
}

/**
 * Computes a steering point behind an enemy's rear arc for curving flanking bolts.
 */
export function computeFlankTargetPoint(
  enemy: Pick<EnemyEntity, 'x' | 'y' | 'facingAngle' | 'radius'>,
  projX: number,
  projY: number
): { x: number; y: number } {
  const facing = enemy.facingAngle ?? Math.PI;
  const rearAngle = facing + Math.PI;
  const distToEnemy = Math.hypot(enemy.x - projX, enemy.y - projY);
  // Once close enough or already in the rear arc, home directly into the enemy
  if (
    distToEnemy <= enemy.radius + 46 ||
    isRearArcHit(projX, projY, enemy.x, enemy.y, facing)
  ) {
    return { x: enemy.x, y: enemy.y };
  }
  const offset = enemy.radius + 54;
  return {
    x: enemy.x + Math.cos(rearAngle) * offset,
    y: enemy.y + Math.sin(rearAngle) * offset
  };
}

export interface BackstabDamageResult {
  damage: number;
  isCrit: boolean;
  triggeredBackstab: boolean;
}

/**
 * Applies backstab multiplier, guaranteed rear crit law, and next-rear-volley
 * bonuses safely through bignum.ts helpers.
 */
export function computeBackstabDamage(
  baseDamage: number,
  alreadyCrit: boolean,
  isRearHit: boolean,
  critMul: number,
  rearCritGuaranteed: boolean,
  rearCritMulAdd: number,
  nextRearVolleyMul: number
): BackstabDamageResult {
  const safeBase = Math.max(1, safeNum(baseDamage, 1));
  if (!isRearHit) {
    return {
      damage: safeBase,
      isCrit: alreadyCrit,
      triggeredBackstab: false
    };
  }

  let dmg = safeMul(safeBase, BASE_BACKSTAB_DAMAGE_MUL);
  let isCrit = alreadyCrit;

  if (rearCritGuaranteed && !isCrit) {
    isCrit = true;
    dmg = safeMul(dmg, safeAdd(safeNum(critMul, 1.75), safeNum(rearCritMulAdd, 0)));
  } else if (isCrit && rearCritMulAdd > 0) {
    const safeCrit = Math.max(1, safeNum(critMul, 1.75));
    const boostedRatio = safeAdd(safeCrit, safeNum(rearCritMulAdd, 0)) / safeCrit;
    dmg = safeMul(dmg, safeNum(boostedRatio, 1));
  }

  if (nextRearVolleyMul > 1) {
    dmg = safeMul(dmg, safeNum(nextRearVolleyMul, 1));
  }

  return {
    damage: Math.max(1, safeNum(dmg, 1)),
    isCrit,
    triggeredBackstab: true
  };
}

/**
 * Appends a fallen summon to the bounded graveyard queue (FIFO eviction at cap).
 */
export function recordFallenSummon(
  graveyard: FallenSummonRecord[],
  summon: SummonEntity,
  elapsedSec: number,
  reason: FallenSummonRecord['reason'],
  maxSize = MAX_SUMMON_GRAVEYARD
): FallenSummonRecord {
  const rec: FallenSummonRecord = {
    summonType: summon.summonType,
    maxHp: Math.max(10, safeNum(summon.maxHp, 50)),
    damageMul: Math.max(0.25, safeNum(summon.damageMul, 0.8)),
    fireInterval: Math.max(0.2, safeNum(summon.fireInterval, 0.55)),
    maxTtl: Math.max(4, safeNum(summon.maxTtl, 12)),
    inheritMods: summon.inheritMods,
    spriteId: summon.spriteId,
    x: summon.x,
    y: summon.y,
    fallenAtSec: elapsedSec,
    reason
  };
  graveyard.push(rec);
  while (graveyard.length > maxSize) {
    graveyard.shift();
  }
  return rec;
}

/**
 * Pops up to `count` most-recent fallen summon entries matching an optional predicate.
 */
export function popFallenSummons(
  graveyard: FallenSummonRecord[],
  count: number,
  predicate?: (record: FallenSummonRecord) => boolean
): FallenSummonRecord[] {
  const out: FallenSummonRecord[] = [];
  if (count <= 0 || graveyard.length === 0) return out;
  for (let i = graveyard.length - 1; i >= 0 && out.length < count; i--) {
    if (!predicate || predicate(graveyard[i])) {
      out.push(graveyard[i]);
      graveyard.splice(i, 1);
    }
  }
  return out;
}

/**
 * Computes summon damage multiplier from Soul Link Conduit using graveyard count
 * safely through bignum.ts.
 */
export function computeSoulLinkDamageMul(
  graveyardCount: number,
  perEchoMul: number
): number {
  if (graveyardCount <= 0 || perEchoMul <= 0) return 1;
  const bonus = safeMul(graveyardCount, safeNum(perEchoMul, 0));
  return Math.max(1, safeAdd(1, Math.min(8, safeNum(bonus, 0))));
}
