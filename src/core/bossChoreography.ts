import { clampToArena, spawnEnemyEntity } from './combat.ts';
import { generateEphemeralCard } from './cards.ts';
import type { GameEventBus } from './eventBus.ts';
import type { DangerZonePool, ProjectilePool } from './pool.ts';
import type { SeededRng } from './rng.ts';
import type {
  AudioEvent,
  BattlefieldLawSpec,
  DeckState,
  EnemyEntity,
  PlayerState
} from './types.ts';

export const DESTINED_FATE_PHASE_LAWS: Record<2 | 3, BattlefieldLawSpec> = {
  2: {
    id: 'fate_phase2_accel',
    name: '既定命运 · 律法改写（疾速裁决）',
    description: '暴击率 +14%、造牌 +1，全场敌我弹幕速度 ×1.28。',
    critBonus: 0.14,
    cardGenBonus: 1,
    projectileSpeedMul: 1.28
  },
  3: {
    id: 'fate_phase3_collapse',
    name: '既定命运 · 终焉超律（极速崩坏）',
    description: '暴击率 +22%、造牌 +2、伤害 ×1.15，全场敌我弹幕速度 ×1.42。',
    critBonus: 0.22,
    cardGenBonus: 2,
    damageMul: 1.15,
    projectileSpeedMul: 1.42
  }
};

export interface BossChoreographyContext {
  player: PlayerState;
  deck: DeckState;
  bus: GameEventBus;
  rng: SeededRng;
  enemies: EnemyEntity[];
  projectiles: ProjectilePool;
  dangerZones: DangerZonePool;
  currentHpScale: number;
  currentDamageScale: number;
  currentSpeedScale: number;
  showBanner: (text: string, durationSec: number) => void;
  pushAudio: (event: AudioEvent) => void;
  addShake: (amount: number) => void;
  emitBurst: (x: number, y: number, radius: number, color: string, maxAge: number) => void;
  spawnExplosionParticles: (x: number, y: number, count: number, color: string) => void;
  setActiveLawMod: (law: BattlefieldLawSpec) => void;
}

/**
 * Pattern-specific telegraph timers:
 * Regular enemies use 0.35s; bosses use distinct 0.55s–0.75s telegraphs
 * so players can read heavy attacks before detonation.
 */
export function getTelegraphDuration(e: EnemyEntity): number {
  switch (e.pattern) {
    case 'boss_arbiter':
      return 0.6;
    case 'boss_architect':
      return 0.66;
    case 'boss_paradox':
      return 0.58;
    case 'boss_fate':
      return 0.72;
    case 'sniper':
    case 'cross_laser':
    case 'laser_sweep':
      return 0.48;
    case 'mortar_arc':
      return 0.52;
    default:
      return 0.35;
  }
}

export function findTwinSibling(
  e: EnemyEntity,
  enemies: readonly EnemyEntity[]
): EnemyEntity | undefined {
  if (!e.sharedHpGroupId) return undefined;
  return enemies.find(
    (other) => other.id !== e.id && other.sharedHpGroupId === e.sharedHpGroupId
  );
}

/**
 * Updates per-frame boss mechanics (shield tracking, Twin Paradox alternating
 * invulnerability windows, and phase transitions).
 */
export function updateBossFrame(
  e: EnemyEntity,
  eDt: number,
  toPlayerAngle: number,
  ctx: BossChoreographyContext
): void {
  e.phaseTimer += eDt;
  const hpRatio = e.hp / Math.max(1, e.maxHp);
  const targetPhase = hpRatio < 0.35 ? 3 : hpRatio < 0.7 ? 2 : 1;

  if (targetPhase > e.phase) {
    e.phase = targetPhase;
    // Sync phase across shared-HP Twin Paradox cores so transition fires once cleanly
    const sibling = findTwinSibling(e, ctx.enemies);
    if (sibling && sibling.phase < targetPhase) {
      sibling.phase = targetPhase;
    }
    executeBossPhaseTransition(e, toPlayerAngle, ctx);
  }

  if (e.pattern === 'boss_arbiter') {
    e.shieldAngle = toPlayerAngle;
  } else if (e.pattern === 'boss_paradox') {
    const sibling = findTwinSibling(e, ctx.enemies);
    if (sibling) {
      // Dual-core alternating invulnerability: 5.5s cycle, one core shielded for 2.2s
      // while the other core is guaranteed vulnerable so player always has a target.
      const cycleIndex = Math.floor(e.phaseTimer / 5.5);
      const activeShieldCore: 0 | 1 = cycleIndex % 2 === 0 ? 0 : 1;
      const inShieldWindow = e.phaseTimer % 5.5 < 2.2;
      if (e.twinCoreIndex === activeShieldCore && inShieldWindow) {
        if (e.invulnSec <= 0) {
          e.invulnSec = 2.2 - (e.phaseTimer % 5.5);
          sibling.invulnSec = 0;
          if (e.phaseTimer > 1) {
            generateEphemeralCard(ctx.deck, 'temp_void_static', 1, ctx.bus, 'boss_paradox');
          }
        }
      } else if (e.twinCoreIndex !== activeShieldCore) {
        e.invulnSec = 0;
      }
    } else {
      // Single-entity fallback (e.g., standalone unit test spawn)
      if (Math.floor(e.phaseTimer) % 7 === 0 && e.invulnSec <= 0 && e.phaseTimer > 1) {
        e.invulnSec = 1.1;
        generateEphemeralCard(ctx.deck, 'temp_void_static', 1, ctx.bus, 'boss_paradox');
      }
    }
  }
}

export function executeBossPhaseTransition(
  e: EnemyEntity,
  toPlayerAngle: number,
  ctx: BossChoreographyContext
): void {
  // 1. Clear enemy projectiles on phase transition (full clear for Destined Fate,
  //    radial shockwave clear for all other bosses).
  const clearRadius = e.pattern === 'boss_fate' ? Number.POSITIVE_INFINITY : 220;
  for (let pi = ctx.projectiles.activeItems.length - 1; pi >= 0; pi--) {
    const p = ctx.projectiles.activeItems[pi];
    if (!p.active || p.friendly) continue;
    if (clearRadius === Number.POSITIVE_INFINITY || Math.hypot(p.x - e.x, p.y - e.y) <= clearRadius) {
      ctx.projectiles.release(p);
    }
  }

  // 2. Shockwave visual burst, screen shake, and layered boss_phase audio
  const burstColor = e.phase >= 3 ? '#f43f5e' : '#fb923c';
  ctx.emitBurst(e.x, e.y, 260 + e.phase * 35, burstColor, 0.52);
  ctx.spawnExplosionParticles(e.x, e.y, 20, burstColor);
  ctx.pushAudio({ type: 'boss_phase', phase: e.phase, intensity: e.phase });
  ctx.addShake(10);

  // 3. Boss-specific choreography and danger zones
  const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
  if (e.pattern === 'boss_arbiter') {
    ctx.showBanner(`秩序仲裁者 · 阶段 ${e.phase}：律令清场冲击！`, 2.0);
    const lineOffsets = e.phase >= 3 ? [-0.26, 0, 0.26] : [-0.18, 0.18];
    for (const off of lineOffsets) {
      ctx.dangerZones.spawn({
        shape: 'line',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle + off,
        length: 520,
        width: 34,
        radius: 0,
        arcAngle: 0,
        warnDuration: 0.64,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#fb923c'
      });
    }
    ctx.dangerZones.spawn({
      shape: 'cone',
      x: e.x,
      y: e.y,
      angle: toPlayerAngle,
      length: 240,
      width: 0,
      radius: 240,
      arcAngle: 0.44,
      warnDuration: 0.68,
      activeDuration: 0.14,
      damage: zoneDmg,
      color: '#f43f5e'
    });
  } else if (e.pattern === 'boss_architect') {
    ctx.showBanner(`发条构筑师 · 阶段 ${e.phase}：机械矩阵重构！`, 2.0);
    const count = e.phase >= 3 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const a = toPlayerAngle + (i - (count - 1) / 2) * 0.85;
      const pos = clampToArena(
        ctx.player.x + Math.cos(a) * 85,
        ctx.player.y + Math.sin(a) * 85,
        86
      );
      ctx.dangerZones.spawn({
        shape: 'circle',
        x: pos.x,
        y: pos.y,
        angle: 0,
        length: 0,
        width: 0,
        radius: 86,
        arcAngle: 0,
        warnDuration: 0.66,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#fb923c'
      });
    }
    ctx.dangerZones.spawn({
      shape: 'line',
      x: e.x,
      y: e.y,
      angle: toPlayerAngle,
      length: 480,
      width: 32,
      radius: 0,
      arcAngle: 0,
      warnDuration: 0.62,
      activeDuration: 0.14,
      damage: zoneDmg,
      color: '#f43f5e'
    });
  } else if (e.pattern === 'boss_paradox') {
    ctx.showBanner(`双生悖论 · 阶段 ${e.phase}：双核交叉激光阵！`, 2.0);
    const sibling = findTwinSibling(e, ctx.enemies);
    if (sibling) {
      // Cross-laser tether directly along the vector linking the two cores
      const tetherAngle = Math.atan2(sibling.y - e.y, sibling.x - e.x);
      const tetherDist = Math.max(120, Math.hypot(sibling.x - e.x, sibling.y - e.y));
      ctx.dangerZones.spawn({
        shape: 'line',
        x: e.x,
        y: e.y,
        angle: tetherAngle,
        length: tetherDist,
        width: 30,
        radius: 0,
        arcAngle: 0,
        warnDuration: 0.66,
        activeDuration: 0.16,
        damage: zoneDmg,
        color: '#f43f5e'
      });
    }
    const crossOffsets = e.phase >= 3 ? [-0.45, 0, 0.45] : [-0.35, 0.35];
    for (const off of crossOffsets) {
      ctx.dangerZones.spawn({
        shape: 'line',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle + off,
        length: 520,
        width: 32,
        radius: 0,
        arcAngle: 0,
        warnDuration: 0.64,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#f43f5e'
      });
    }
    ctx.dangerZones.spawn({
      shape: 'cone',
      x: e.x,
      y: e.y,
      angle: toPlayerAngle,
      length: 265,
      width: 0,
      radius: 265,
      arcAngle: 0.4,
      warnDuration: 0.68,
      activeDuration: 0.14,
      damage: zoneDmg,
      color: '#fb923c'
    });
  } else {
    // boss_fate: Mutate runtime activeLawMod (without touching immutable CHAPTERS data)
    const phaseKey: 2 | 3 = e.phase >= 3 ? 3 : 2;
    const newLaw = DESTINED_FATE_PHASE_LAWS[phaseKey];
    ctx.setActiveLawMod(newLaw);
    ctx.showBanner(`${newLaw.name}：${newLaw.description}`, 2.4);

    const cPos = clampToArena(ctx.player.x, ctx.player.y, 92);
    ctx.dangerZones.spawn({
      shape: 'circle',
      x: cPos.x,
      y: cPos.y,
      angle: 0,
      length: 0,
      width: 0,
      radius: 92,
      arcAngle: 0,
      warnDuration: 0.68,
      activeDuration: 0.14,
      damage: zoneDmg,
      color: '#f43f5e'
    });
    const beams = e.phase >= 3 ? 4 : 2;
    for (let i = 0; i < beams; i++) {
      ctx.dangerZones.spawn({
        shape: 'line',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle + (Math.PI * i) / beams,
        length: 540,
        width: 34,
        radius: 0,
        arcAngle: 0,
        warnDuration: 0.7,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#fb923c'
      });
    }
  }
}

export function fireBossPattern(
  e: EnemyEntity,
  angle: number,
  spd: number,
  voidExtra: number,
  shoot: (a: number, speed?: number, radius?: number) => void,
  ctx: BossChoreographyContext
): void {
  switch (e.pattern) {
    case 'boss_arbiter': {
      const ringCount = 8 + e.phase * 3 + voidExtra;
      for (let i = 0; i < ringCount; i++) {
        shoot((Math.PI * 2 * i) / ringCount + e.phaseTimer, spd * 0.95, 7);
      }
      for (let k = -1; k <= 1; k++) {
        shoot(angle + k * 0.2, spd * 1.15, 7);
      }
      if (e.phase >= 2 && ctx.dangerZones.activeItems.length < 4 && Math.floor(e.phaseTimer) % 2 === 0) {
        ctx.dangerZones.spawn({
          shape: 'line',
          x: e.x,
          y: e.y,
          angle,
          length: 480,
          width: 30,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.72,
          activeDuration: 0.14,
          damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
          color: '#fb923c'
        });
      }
      break;
    }
    case 'boss_architect': {
      for (let i = 0; i < 6 + e.phase * 2; i++) {
        shoot((Math.PI * 2 * i) / (6 + e.phase * 2) + e.phaseTimer * 1.2, spd, 7);
      }
      if (e.phase >= 2 && ctx.dangerZones.activeItems.length < 4 && Math.floor(e.phaseTimer) % 2 === 0) {
        const target = clampToArena(
          ctx.player.x + Math.cos(angle + 0.4) * 55,
          ctx.player.y + Math.sin(angle + 0.4) * 55,
          72
        );
        ctx.dangerZones.spawn({
          shape: 'circle',
          x: target.x,
          y: target.y,
          angle: 0,
          length: 0,
          width: 0,
          radius: 74,
          arcAngle: 0,
          warnDuration: 0.75,
          activeDuration: 0.14,
          damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
          color: '#fb923c'
        });
      }
      if (ctx.enemies.length < 6) {
        ctx.enemies.push(
          spawnEnemyEntity(
            'prism_turret',
            e.x + ctx.rng.range(-120, 120),
            e.y + ctx.rng.range(-80, 80),
            ctx.currentHpScale * 0.55,
            ctx.currentDamageScale * 0.8,
            ctx.currentSpeedScale,
            [],
            ctx.rng,
            1
          )
        );
      }
      break;
    }
    case 'boss_paradox': {
      const sibling = findTwinSibling(e, ctx.enemies);
      // Scale spread per core when dual cores are both alive so density stays fair
      const count = (sibling ? 3 : 5) + e.phase * 2 + voidExtra;
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * 0.19;
        shoot(angle + offset, spd * 1.08, 7);
      }
      if (
        e.phase >= 2 &&
        e.invulnSec <= 0 &&
        ctx.dangerZones.activeItems.length < 4 &&
        Math.floor(e.phaseTimer) % 2 === 0
      ) {
        if (sibling) {
          const tetherAngle = Math.atan2(sibling.y - e.y, sibling.x - e.x);
          const tetherDist = Math.max(120, Math.hypot(sibling.x - e.x, sibling.y - e.y));
          ctx.dangerZones.spawn({
            shape: 'line',
            x: e.x,
            y: e.y,
            angle: tetherAngle,
            length: tetherDist,
            width: 26,
            radius: 0,
            arcAngle: 0,
            warnDuration: 0.7,
            activeDuration: 0.14,
            damage: Math.max(8, Math.round(e.projectileDamage * 1.05)),
            color: '#f43f5e'
          });
        } else {
          ctx.dangerZones.spawn({
            shape: 'cone',
            x: e.x,
            y: e.y,
            angle,
            length: 250,
            width: 0,
            radius: 250,
            arcAngle: 0.36,
            warnDuration: 0.7,
            activeDuration: 0.14,
            damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
            color: '#f43f5e'
          });
        }
      }
      break;
    }
    case 'boss_fate': {
      const arms = 10 + e.phase * 4 + voidExtra;
      for (let i = 0; i < arms; i++) {
        shoot((Math.PI * 2 * i) / arms + e.phaseTimer * 1.4, spd * 1.05, 7);
      }
      for (let k = -2; k <= 2; k++) {
        shoot(angle + k * 0.16, spd * 1.25, 8);
      }
      if (e.phase >= 2 && ctx.dangerZones.activeItems.length < 5 && Math.floor(e.phaseTimer) % 2 === 0) {
        ctx.dangerZones.spawn({
          shape: 'line',
          x: e.x,
          y: e.y,
          angle,
          length: 520,
          width: 34,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.68,
          activeDuration: 0.14,
          damage: Math.max(9, Math.round(e.projectileDamage * 1.15)),
          color: '#f43f5e'
        });
      }
      break;
    }
  }
}
