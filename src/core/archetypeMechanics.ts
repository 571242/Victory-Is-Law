import { safeAdd, safeMul, safeNum } from './bignum.ts';
import { clampToArena } from './combat.ts';
import type {
  ArchetypeId,
  EnemyEntity,
  Projectile,
  SummonEntity,
  SwarmLaserLink
} from './types.ts';

/**
 * Data-driven tuning table for all four archetype signature mechanics.
 * Pure, DOM-free module so headless 500-run simulation and unit tests run at native speed.
 */
export const ARCHETYPE_MECHANICS_CONFIG = {
  barrage: {
    maxResonance: 6,
    radiusPerResonance: 1.15,
    maxResonantRadius: 16,
    critChancePerResonance: 0.05,
    damageMulPerResonance: 1.04
  },
  cascade: {
    tier1Threshold: 3,
    tier2Threshold: 6,
    tier3Threshold: 10,
    chainArcDamageMul: 0.85,
    chainArcTargets: 3,
    chainArcRadius: 340,
    freeDrawCount: 1,
    handUpgradeCount: 2
  },
  swarm: {
    focusRadius: 270,
    droneNormalOrbitRadius: 62,
    droneFocusOrbitRadius: 46,
    laserLinkMaxDist: 235,
    laserLinkMaxCount: 6,
    laserLinkWidth: 16,
    laserLinkTickInterval: 0.25,
    laserLinkDamageMul: 0.45,
    kamikazeBlastRadius: 95,
    kamikazeChainRadius: 125,
    kamikazeMaxChainDepth: 4,
    kamikazeChainDamageMul: 1.15,
    summonSynergyPerUnit: 0.04,
    summonSynergyMaxBonusStacks: 5
  },
  verdict: {
    nearMissRingRadius: 88,
    perfectStacksBonus: 3,
    perfectMaxStacks: 35,
    perfectSafetySec: 0.45,
    perfectHighlightSec: 1.6,
    perfectCooldownSec: 3.2,
    defaultExitSlashPower: 1.85
  }
} as const;

export interface BarrageResonanceResult {
  resonanceCount: number;
  radius: number;
  bonusCritChance: number;
  becameCrit: boolean;
}

/**
 * Increments a Barrage projectile's resonance counter on wall bounce or split,
 * scaling radius up to a hard cap and granting bonus crit chance + bounded damage growth.
 */
export function applyBarrageResonance(
  proj: Projectile,
  archetype: ArchetypeId,
  critMul: number,
  rngNext: () => number
): BarrageResonanceResult {
  const cfg = ARCHETYPE_MECHANICS_CONFIG.barrage;
  if (archetype !== 'barrage') {
    return {
      resonanceCount: proj.resonanceCount,
      radius: proj.radius,
      bonusCritChance: 0,
      becameCrit: false
    };
  }

  const nextRes = Math.min(cfg.maxResonance, Math.max(0, proj.resonanceCount) + 1);
  proj.resonanceCount = nextRes;
  proj.radius = Math.min(
    cfg.maxResonantRadius,
    Math.max(proj.radius, safeNum(proj.radius + cfg.radiusPerResonance, proj.radius))
  );
  proj.damage = Math.max(1, safeMul(proj.damage, cfg.damageMulPerResonance));

  const bonusCritChance = Math.min(1, nextRes * cfg.critChancePerResonance);
  let becameCrit = false;
  if (!proj.isCrit && rngNext() < bonusCritChance) {
    proj.isCrit = true;
    proj.damage = Math.max(1, safeMul(proj.damage, Math.max(1, safeNum(critMul, 1.75))));
    becameCrit = true;
  }

  return {
    resonanceCount: proj.resonanceCount,
    radius: proj.radius,
    bonusCritChance,
    becameCrit
  };
}

export function computeSplitChildResonance(
  parentResonance: number,
  archetype: ArchetypeId
): number {
  const cfg = ARCHETYPE_MECHANICS_CONFIG.barrage;
  if (archetype !== 'barrage') return Math.max(0, parentResonance);
  return Math.min(cfg.maxResonance, Math.max(0, parentResonance) + 1);
}

export interface CascadeStreakResult {
  nextStreak: number;
  tier: 0 | 1 | 2 | 3;
  reward: 'chain_arc' | 'free_draw' | 'hand_upgrade' | null;
}

/**
 * Advances Cascade's ephemeral streak gauge through milestones 3 -> 6 -> 10 (cycles to 0).
 */
export function advanceCascadeStreak(currentStreak: number): CascadeStreakResult {
  const cfg = ARCHETYPE_MECHANICS_CONFIG.cascade;
  const next = Math.max(0, Math.floor(safeNum(currentStreak, 0))) + 1;

  if (next >= cfg.tier3Threshold) {
    return {
      nextStreak: 0,
      tier: 3,
      reward: 'hand_upgrade'
    };
  }
  if (next === cfg.tier2Threshold) {
    return {
      nextStreak: next,
      tier: 2,
      reward: 'free_draw'
    };
  }
  if (next === cfg.tier1Threshold) {
    return {
      nextStreak: next,
      tier: 1,
      reward: 'chain_arc'
    };
  }
  return {
    nextStreak: next,
    tier: 0,
    reward: null
  };
}

/**
 * Selects a target enemy for a Swarm summon.
 * When tactical focus fire is active, prioritizes enemies near the focus point.
 */
export function selectSwarmTarget(
  enemies: readonly EnemyEntity[],
  summonX: number,
  summonY: number,
  focusActive: boolean,
  focusX: number,
  focusY: number
): EnemyEntity | null {
  if (enemies.length === 0) return null;

  if (focusActive) {
    const focusRadius = ARCHETYPE_MECHANICS_CONFIG.swarm.focusRadius;
    let bestInFocus: EnemyEntity | null = null;
    let bestInFocusDist = Infinity;
    let bestAnyToFocus: EnemyEntity | null = null;
    let bestAnyDist = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const d = Math.hypot(e.x - focusX, e.y - focusY);
      if (d < bestAnyDist) {
        bestAnyDist = d;
        bestAnyToFocus = e;
      }
      if (d <= focusRadius && d < bestInFocusDist) {
        bestInFocusDist = d;
        bestInFocus = e;
      }
    }
    return bestInFocus ?? bestAnyToFocus;
  }

  let best: EnemyEntity | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const d = Math.hypot(e.x - summonX, e.y - summonY);
    if (d < bestDist) {
      bestDist = d;
      best = e;
    }
  }
  return best;
}

/**
 * Computes drone orbit position: orbits the Swarm focus cursor during bullet time,
 * otherwise orbits the player.
 */
export function computeDronePosition(
  playerX: number,
  playerY: number,
  focusActive: boolean,
  focusX: number,
  focusY: number,
  orbitAngle: number,
  radius: number
): { x: number; y: number } {
  const cfg = ARCHETYPE_MECHANICS_CONFIG.swarm;
  const anchorX = focusActive ? focusX : playerX;
  const anchorY = focusActive ? focusY : playerY;
  const orbitR = focusActive ? cfg.droneFocusOrbitRadius : cfg.droneNormalOrbitRadius;
  return clampToArena(
    anchorX + Math.cos(orbitAngle) * orbitR,
    anchorY + Math.sin(orbitAngle) * orbitR,
    radius
  );
}

/**
 * Computes a bounded damage synergy multiplier based on active summon count.
 */
export function computeSwarmSynergyMul(activeSummonCount: number): number {
  const cfg = ARCHETYPE_MECHANICS_CONFIG.swarm;
  const extraUnits = Math.min(
    cfg.summonSynergyMaxBonusStacks,
    Math.max(0, Math.floor(safeNum(activeSummonCount, 0)) - 1)
  );
  return safeAdd(1, safeMul(extraUnits, cfg.summonSynergyPerUnit));
}

/**
 * Computes active turret-drone laser links into a caller-supplied array (zero allocation churn).
 */
export function computeTurretDroneLinks(
  summons: readonly SummonEntity[],
  outLinks: SwarmLaserLink[]
): SwarmLaserLink[] {
  outLinks.length = 0;
  const cfg = ARCHETYPE_MECHANICS_CONFIG.swarm;

  for (let i = 0; i < summons.length; i++) {
    const turret = summons[i];
    if (turret.summonType !== 'turret' || turret.hp <= 0) continue;

    let bestDrone: SummonEntity | null = null;
    let bestDist: number = cfg.laserLinkMaxDist;

    for (let j = 0; j < summons.length; j++) {
      const drone = summons[j];
      if (drone.summonType !== 'drone' || drone.hp <= 0) continue;
      const dist = Math.hypot(drone.x - turret.x, drone.y - turret.y);
      if (dist <= bestDist) {
        bestDist = dist;
        bestDrone = drone;
      }
    }

    if (bestDrone) {
      outLinks.push({
        turretId: turret.id,
        droneId: bestDrone.id,
        x1: turret.x,
        y1: turret.y,
        x2: bestDrone.x,
        y2: bestDrone.y
      });
      if (outLinks.length >= cfg.laserLinkMaxCount) break;
    }
  }

  return outLinks;
}

/**
 * Shortest distance from point (px, py) to segment (x1, y1)-(x2, y2).
 */
export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Finds adjacent kamikaze summons within chain detonation range that have not yet detonated.
 */
export function findChainKamikazeTargets(
  summons: readonly SummonEntity[],
  originX: number,
  originY: number,
  triggeredIds: ReadonlySet<string>
): SummonEntity[] {
  const maxDist = ARCHETYPE_MECHANICS_CONFIG.swarm.kamikazeChainRadius;
  const matches: SummonEntity[] = [];
  for (let i = 0; i < summons.length; i++) {
    const s = summons[i];
    if (s.summonType !== 'kamikaze' || s.hp <= 0 || triggeredIds.has(s.id)) continue;
    if (Math.hypot(s.x - originX, s.y - originY) <= maxDist) {
      matches.push(s);
    }
  }
  return matches;
}

/**
 * Checks whether any active enemy projectile lies inside Verdict's near-miss ring.
 * Returns the closest threat distance if triggered, otherwise null.
 */
export function detectNearMissThreat(
  playerX: number,
  playerY: number,
  playerRadius: number,
  activeProjectiles: readonly Projectile[]
): number | null {
  const ring = ARCHETYPE_MECHANICS_CONFIG.verdict.nearMissRingRadius;
  let closest = Infinity;
  for (let i = 0; i < activeProjectiles.length; i++) {
    const p = activeProjectiles[i];
    if (!p.active || p.friendly) continue;
    const dist = Math.hypot(p.x - playerX, p.y - playerY);
    if (dist <= ring + playerRadius + p.radius && dist < closest) {
      closest = dist;
    }
  }
  return Number.isFinite(closest) ? closest : null;
}

/**
 * Computes the expected Verdict slash damage using the exact bounded formula.
 */
export function estimateVerdictSlashDamage(
  baseDamage: number,
  verdictStacks: number,
  verdictMult: number,
  verdictMultBonus: number,
  damageMul: number,
  critMul: number,
  basePower: number = ARCHETYPE_MECHANICS_CONFIG.verdict.defaultExitSlashPower
): number {
  if (verdictStacks <= 0) return 0;
  const rawStacks = Math.max(1, verdictStacks);
  const effectiveStacks =
    rawStacks <= 10
      ? rawStacks
      : safeAdd(10, safeMul(rawStacks - 10, 0.6));
  const perStack = safeAdd(verdictMult, verdictMultBonus);
  const stackMult = Math.min(12.5, safeAdd(1, safeMul(safeMul(effectiveStacks, perStack), 0.72)));
  return safeMul(
    safeMul(safeMul(safeMul(baseDamage, basePower), stackMult), damageMul),
    critMul
  );
}

/**
 * Returns Boss execute threshold ratio (0..1 of maxHp) and whether the Boss is in execute range.
 */
export function computeBossExecuteRatio(
  bossHp: number,
  bossMaxHp: number,
  bossShield: number,
  estimatedDamage: number
): { canExecute: boolean; thresholdRatio: number } {
  const safeMaxHp = Math.max(1, safeNum(bossMaxHp, 1));
  const safeDmg = Math.max(0, safeNum(estimatedDamage, 0));
  const effectiveHp = Math.max(0, safeNum(bossHp, 0)) + Math.max(0, safeNum(bossShield, 0));
  const thresholdRatio = Math.max(0, Math.min(1, safeDmg / safeMaxHp));
  return {
    canExecute: safeDmg > 0 && safeDmg >= effectiveHp,
    thresholdRatio
  };
}

export const SYNERGY_DRAFT_TARGET_SHARE = 0.6;

/**
 * Weighted sampling without replacement that keeps synergy-aligned candidates
 * near `targetSynergyShare` (default 60%, staying within 55%-65% even as the
 * universal/other pool grows from 86 to 160+ cards).
 */
export function sampleSynergyWeighted<T>(
  candidates: readonly T[],
  isSynergy: (item: T) => boolean,
  count: number,
  rngNext: () => number,
  targetSynergyShare = SYNERGY_DRAFT_TARGET_SHARE
): T[] {
  const limit = Math.max(0, Math.min(count, candidates.length));
  if (limit === 0) return [];

  const pool = candidates.map((item) => ({ item, synergy: isSynergy(item) }));
  let synergyCount = 0;
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].synergy) synergyCount++;
  }
  const otherCount = pool.length - synergyCount;
  const clampedShare = Math.max(
    0,
    Math.min(1, safeNum(targetSynergyShare, SYNERGY_DRAFT_TARGET_SHARE))
  );

  const synergyWeight = synergyCount > 0 ? clampedShare / synergyCount : 0;
  const otherWeight = otherCount > 0 ? (1 - clampedShare) / otherCount : 0;

  const picked: T[] = [];
  for (let step = 0; step < limit && pool.length > 0; step++) {
    let totalWeight = 0;
    for (let i = 0; i < pool.length; i++) {
      totalWeight += pool[i].synergy ? synergyWeight : otherWeight;
    }

    let chosenIdx = pool.length - 1;
    if (totalWeight <= 0) {
      chosenIdx = Math.min(pool.length - 1, Math.floor(rngNext() * pool.length));
    } else {
      let roll = rngNext() * totalWeight;
      for (let i = 0; i < pool.length; i++) {
        roll -= pool[i].synergy ? synergyWeight : otherWeight;
        if (roll <= 0) {
          chosenIdx = i;
          break;
        }
      }
    }

    picked.push(pool[chosenIdx].item);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}
