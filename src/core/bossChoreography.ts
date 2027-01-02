import { clampToArena, spawnEnemyEntity } from './combat.ts';
import { generateEphemeralCard } from './cards.ts';
import type { GameEventBus } from './eventBus.ts';
import type { DangerZonePool, ProjectilePool } from './pool.ts';
import type { SeededRng } from './rng.ts';
import type {
  AudioEvent,
  BattlefieldLawSpec,
  BossPatternId,
  DangerZone,
  DeckState,
  EnemyDef,
  EnemyEntity,
  PlayerState
} from './types.ts';

export const MAX_BOSS_DANGER_ZONES = 5;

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

export const SOVEREIGN_PHASE_LAWS: Record<2 | 3, BattlefieldLawSpec> = {
  2: {
    id: 'sovereign_phase2_decree',
    name: '公理君王 · 律令重铸（高能裁定）',
    description: '暴击率 +12%、伤害 ×1.10，全场敌我弹幕速度 ×1.22。',
    critBonus: 0.12,
    damageMul: 1.1,
    projectileSpeedMul: 1.22
  },
  3: {
    id: 'sovereign_phase3_absolute',
    name: '公理君王 · 绝对公理（终审超频）',
    description: '暴击率 +18%、造牌 +1、伤害 ×1.18，全场敌我弹幕速度 ×1.34。',
    critBonus: 0.18,
    cardGenBonus: 1,
    damageMul: 1.18,
    projectileSpeedMul: 1.34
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

export interface BossPatternHandler {
  telegraphDuration: number;
  fullClearOnPhaseTransition?: boolean;
  onFrame?: (
    e: EnemyEntity,
    eDt: number,
    toPlayerAngle: number,
    ctx: BossChoreographyContext
  ) => void;
  onPhaseTransition: (
    e: EnemyEntity,
    toPlayerAngle: number,
    ctx: BossChoreographyContext
  ) => void;
  onFire: (
    e: EnemyEntity,
    angle: number,
    spd: number,
    voidExtra: number,
    shoot: (a: number, speed?: number, radius?: number) => void,
    ctx: BossChoreographyContext
  ) => void;
}

type DangerZoneSpec = Omit<DangerZone, 'id' | 'active' | 'age' | 'triggered'>;

function spawnCappedDangerZone(
  ctx: BossChoreographyContext,
  spec: DangerZoneSpec,
  cap = MAX_BOSS_DANGER_ZONES
): boolean {
  const effectiveCap = Math.min(cap, MAX_BOSS_DANGER_ZONES);
  if (ctx.dangerZones.activeItems.length >= effectiveCap) return false;
  ctx.dangerZones.spawn(spec);
  return true;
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

export const BOSS_PATTERN_HANDLERS: Record<BossPatternId, BossPatternHandler> = {
  boss_arbiter: {
    telegraphDuration: 0.6,
    onFrame: (e, _eDt, toPlayerAngle) => {
      e.shieldAngle = toPlayerAngle;
    },
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      ctx.showBanner(`秩序仲裁者 · 阶段 ${e.phase}：律令清场冲击！`, 2.0);
      const lineOffsets = e.phase >= 3 ? [-0.26, 0, 0.26] : [-0.18, 0.18];
      for (const off of lineOffsets) {
        spawnCappedDangerZone(ctx, {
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
      spawnCappedDangerZone(ctx, {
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
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const ringCount = 8 + e.phase * 3 + voidExtra;
      for (let i = 0; i < ringCount; i++) {
        shoot((Math.PI * 2 * i) / ringCount + e.phaseTimer, spd * 0.95, 7);
      }
      for (let k = -1; k <= 1; k++) {
        shoot(angle + k * 0.2, spd * 1.15, 7);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        spawnCappedDangerZone(
          ctx,
          {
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
          },
          4
        );
      }
    }
  },

  boss_architect: {
    telegraphDuration: 0.66,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      ctx.showBanner(`发条构筑师 · 阶段 ${e.phase}：机械矩阵重构！`, 2.0);
      const count = e.phase >= 3 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const a = toPlayerAngle + (i - (count - 1) / 2) * 0.85;
        const pos = clampToArena(
          ctx.player.x + Math.cos(a) * 85,
          ctx.player.y + Math.sin(a) * 85,
          86
        );
        spawnCappedDangerZone(ctx, {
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
      spawnCappedDangerZone(ctx, {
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
    },
    onFire: (e, angle, spd, _voidExtra, shoot, ctx) => {
      for (let i = 0; i < 6 + e.phase * 2; i++) {
        shoot((Math.PI * 2 * i) / (6 + e.phase * 2) + e.phaseTimer * 1.2, spd, 7);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        const target = clampToArena(
          ctx.player.x + Math.cos(angle + 0.4) * 55,
          ctx.player.y + Math.sin(angle + 0.4) * 55,
          72
        );
        spawnCappedDangerZone(
          ctx,
          {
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
          },
          4
        );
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
    }
  },

  boss_paradox: {
    telegraphDuration: 0.58,
    onFrame: (e, _eDt, _toPlayerAngle, ctx) => {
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
    },
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      ctx.showBanner(`双生悖论 · 阶段 ${e.phase}：双核交叉激光阵！`, 2.0);
      const sibling = findTwinSibling(e, ctx.enemies);
      if (sibling) {
        // Cross-laser tether directly along the vector linking the two cores
        const tetherAngle = Math.atan2(sibling.y - e.y, sibling.x - e.x);
        const tetherDist = Math.max(120, Math.hypot(sibling.x - e.x, sibling.y - e.y));
        spawnCappedDangerZone(ctx, {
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
        spawnCappedDangerZone(ctx, {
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
      spawnCappedDangerZone(ctx, {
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
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const sibling = findTwinSibling(e, ctx.enemies);
      // Scale spread per core when dual cores are both alive so density stays fair
      const count = (sibling ? 3 : 5) + e.phase * 2 + voidExtra;
      for (let i = 0; i < count; i++) {
        const offset = (i - (count - 1) / 2) * 0.19;
        shoot(angle + offset, spd * 1.08, 7);
      }
      if (e.phase >= 2 && e.invulnSec <= 0 && Math.floor(e.phaseTimer) % 2 === 0) {
        if (sibling) {
          const tetherAngle = Math.atan2(sibling.y - e.y, sibling.x - e.x);
          const tetherDist = Math.max(120, Math.hypot(sibling.x - e.x, sibling.y - e.y));
          spawnCappedDangerZone(
            ctx,
            {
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
            },
            4
          );
        } else {
          spawnCappedDangerZone(
            ctx,
            {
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
            },
            4
          );
        }
      }
    }
  },

  boss_fate: {
    telegraphDuration: 0.72,
    fullClearOnPhaseTransition: true,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      // Mutate runtime activeLawMod (without touching immutable CHAPTERS data)
      const phaseKey: 2 | 3 = e.phase >= 3 ? 3 : 2;
      const newLaw = DESTINED_FATE_PHASE_LAWS[phaseKey];
      ctx.setActiveLawMod(newLaw);
      ctx.showBanner(`${newLaw.name}：${newLaw.description}`, 2.4);

      const cPos = clampToArena(ctx.player.x, ctx.player.y, 92);
      spawnCappedDangerZone(ctx, {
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
        spawnCappedDangerZone(ctx, {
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
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const arms = 10 + e.phase * 4 + voidExtra;
      for (let i = 0; i < arms; i++) {
        shoot((Math.PI * 2 * i) / arms + e.phaseTimer * 1.4, spd * 1.05, 7);
      }
      for (let k = -2; k <= 2; k++) {
        shoot(angle + k * 0.16, spd * 1.25, 8);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        spawnCappedDangerZone(ctx, {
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
    }
  },

  // --- 4 New Chapter Bosses ---

  boss_prism: {
    telegraphDuration: 0.62,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.3));
      ctx.showBanner(`棱镜监督者 · 阶段 ${e.phase}：折光棱镜阵展开！`, 2.0);
      const beamCount = e.phase >= 3 ? 4 : 3;
      for (let i = 0; i < beamCount; i++) {
        const off = (i - (beamCount - 1) / 2) * 0.42;
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle: toPlayerAngle + off,
          length: 500,
          width: 30,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.62,
          activeDuration: 0.14,
          damage: zoneDmg,
          color: '#fb923c'
        });
      }
      spawnCappedDangerZone(ctx, {
        shape: 'cone',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle,
        length: 230,
        width: 0,
        radius: 230,
        arcAngle: 0.38,
        warnDuration: 0.66,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#f43f5e'
      });
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      // Twin counter-rotating prism spirals + aimed refracted trio
      const spokes = 6 + e.phase * 2 + voidExtra;
      const dir = Math.floor(e.phaseTimer) % 2 === 0 ? 1 : -1;
      for (let i = 0; i < spokes; i++) {
        shoot((Math.PI * 2 * i) / spokes + dir * e.phaseTimer * 1.15, spd * 0.96, 6.5);
      }
      for (let k = -1; k <= 1; k++) {
        shoot(angle + k * 0.16, spd * 1.12, 7);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        spawnCappedDangerZone(
          ctx,
          {
            shape: 'line',
            x: e.x,
            y: e.y,
            angle: angle + (e.phase >= 3 ? 0.12 * dir : 0),
            length: 490,
            width: 28,
            radius: 0,
            arcAngle: 0,
            warnDuration: 0.64,
            activeDuration: 0.14,
            damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
            color: '#fb923c'
          },
          4
        );
      }
    }
  },

  boss_furnace: {
    telegraphDuration: 0.68,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      ctx.showBanner(`熔炉暴君 · 阶段 ${e.phase}：过载熔渣轰炸！`, 2.0);
      const blastCount = e.phase >= 3 ? 4 : 3;
      for (let i = 0; i < blastCount; i++) {
        const a = toPlayerAngle + (i - (blastCount - 1) / 2) * 0.72;
        const dist = 70 + (i % 2) * 55;
        const pos = clampToArena(
          ctx.player.x + Math.cos(a) * dist,
          ctx.player.y + Math.sin(a) * dist,
          82
        );
        spawnCappedDangerZone(ctx, {
          shape: 'circle',
          x: pos.x,
          y: pos.y,
          angle: 0,
          length: 0,
          width: 0,
          radius: 82,
          arcAngle: 0,
          warnDuration: 0.68,
          activeDuration: 0.15,
          damage: zoneDmg,
          color: '#fb923c'
        });
      }
      spawnCappedDangerZone(ctx, {
        shape: 'cone',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle,
        length: 250,
        width: 0,
        radius: 250,
        arcAngle: 0.48,
        warnDuration: 0.7,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#f43f5e'
      });
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const ring = 7 + e.phase * 2 + voidExtra;
      for (let i = 0; i < ring; i++) {
        shoot((Math.PI * 2 * i) / ring + e.phaseTimer * 0.85, spd * 0.92, 7.5);
      }
      for (let k = -1; k <= 1; k++) {
        shoot(angle + k * 0.24, spd * 1.1, 7.5);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        const target = clampToArena(
          ctx.player.x + Math.cos(angle) * 40,
          ctx.player.y + Math.sin(angle) * 40,
          76
        );
        spawnCappedDangerZone(
          ctx,
          {
            shape: 'circle',
            x: target.x,
            y: target.y,
            angle: 0,
            length: 0,
            width: 0,
            radius: 76,
            arcAngle: 0,
            warnDuration: 0.72,
            activeDuration: 0.14,
            damage: Math.max(8, Math.round(e.projectileDamage * 1.12)),
            color: '#fb923c'
          },
          4
        );
      }
      if (e.phase >= 2 && ctx.enemies.length < 5) {
        ctx.enemies.push(
          spawnEnemyEntity(
            'gear_bomber',
            e.x + ctx.rng.range(-110, 110),
            e.y + ctx.rng.range(-75, 75),
            ctx.currentHpScale * 0.5,
            ctx.currentDamageScale * 0.8,
            ctx.currentSpeedScale,
            [],
            ctx.rng,
            1
          )
        );
      }
    }
  },

  boss_chrono: {
    telegraphDuration: 0.6,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      ctx.showBanner(`时序编织者 · 阶段 ${e.phase}：时钟指针裂隙！`, 2.0);
      const hands = e.phase >= 3 ? 4 : 2;
      for (let i = 0; i < hands; i++) {
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle: toPlayerAngle + (Math.PI * i) / hands,
          length: 520,
          width: 30,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.62,
          activeDuration: 0.14,
          damage: zoneDmg,
          color: '#f43f5e'
        });
      }
      const riftPos = clampToArena(ctx.player.x, ctx.player.y, 84);
      spawnCappedDangerZone(ctx, {
        shape: 'circle',
        x: riftPos.x,
        y: riftPos.y,
        angle: 0,
        length: 0,
        width: 0,
        radius: 84,
        arcAngle: 0,
        warnDuration: 0.68,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#fb923c'
      });
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const arms = 6 + e.phase * 2 + voidExtra;
      for (let i = 0; i < arms; i++) {
        const baseA = (Math.PI * 2 * i) / arms;
        shoot(baseA + e.phaseTimer * 1.35, spd * 0.98, 6.5);
        if (e.phase >= 3 && i % 2 === 0) {
          shoot(baseA - e.phaseTimer * 1.1, spd * 0.88, 6.5);
        }
      }
      for (let k = -2; k <= 2; k++) {
        if (e.phase === 1 && Math.abs(k) === 2) continue;
        shoot(angle + k * 0.15, spd * 1.14, 7);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        const useCircle = Math.floor(e.phaseTimer / 2) % 2 === 0;
        if (useCircle) {
          const target = clampToArena(ctx.player.x, ctx.player.y, 76);
          spawnCappedDangerZone(
            ctx,
            {
              shape: 'circle',
              x: target.x,
              y: target.y,
              angle: 0,
              length: 0,
              width: 0,
              radius: 76,
              arcAngle: 0,
              warnDuration: 0.66,
              activeDuration: 0.14,
              damage: Math.max(8, Math.round(e.projectileDamage * 1.08)),
              color: '#fb923c'
            },
            4
          );
        } else {
          spawnCappedDangerZone(
            ctx,
            {
              shape: 'line',
              x: e.x,
              y: e.y,
              angle,
              length: 500,
              width: 28,
              radius: 0,
              arcAngle: 0,
              warnDuration: 0.64,
              activeDuration: 0.14,
              damage: Math.max(8, Math.round(e.projectileDamage * 1.1)),
              color: '#f43f5e'
            },
            4
          );
        }
      }
    }
  },

  boss_sovereign: {
    telegraphDuration: 0.7,
    fullClearOnPhaseTransition: true,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(10, Math.round(e.projectileDamage * 1.35));
      const phaseKey: 2 | 3 = e.phase >= 3 ? 3 : 2;
      const newLaw = SOVEREIGN_PHASE_LAWS[phaseKey];
      ctx.setActiveLawMod(newLaw);
      ctx.showBanner(`${newLaw.name}：${newLaw.description}`, 2.4);

      const lineCount = e.phase >= 3 ? 4 : 3;
      for (let i = 0; i < lineCount; i++) {
        const off = (i - (lineCount - 1) / 2) * 0.36;
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle: toPlayerAngle + off,
          length: 540,
          width: 32,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.7,
          activeDuration: 0.14,
          damage: zoneDmg,
          color: '#f43f5e'
        });
      }
      spawnCappedDangerZone(ctx, {
        shape: 'cone',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle,
        length: 260,
        width: 0,
        radius: 260,
        arcAngle: 0.42,
        warnDuration: 0.72,
        activeDuration: 0.14,
        damage: zoneDmg,
        color: '#fb923c'
      });
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const arms = 9 + e.phase * 3 + voidExtra;
      for (let i = 0; i < arms; i++) {
        shoot((Math.PI * 2 * i) / arms + e.phaseTimer * 1.25, spd * 1.02, 7);
      }
      for (let k = -2; k <= 2; k++) {
        shoot(angle + k * 0.15, spd * 1.2, 7.5);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        spawnCappedDangerZone(ctx, {
          shape: 'cone',
          x: e.x,
          y: e.y,
          angle,
          length: 270,
          width: 0,
          radius: 270,
          arcAngle: 0.38,
          warnDuration: 0.68,
          activeDuration: 0.14,
          damage: Math.max(9, Math.round(e.projectileDamage * 1.12)),
          color: '#f43f5e'
        });
      }
    }
  },

  // --- 2 Endless-Exclusive Apex Bosses ---

  boss_apex_singularity: {
    telegraphDuration: 0.74,
    fullClearOnPhaseTransition: true,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(12, Math.round(e.projectileDamage * 1.4));
      ctx.showBanner(`奇点融合体 · APEX 阶段 ${e.phase}：视界坍缩律令！`, 2.4);
      const cPos = clampToArena(ctx.player.x, ctx.player.y, 94);
      spawnCappedDangerZone(ctx, {
        shape: 'circle',
        x: cPos.x,
        y: cPos.y,
        angle: 0,
        length: 0,
        width: 0,
        radius: 94,
        arcAngle: 0,
        warnDuration: 0.72,
        activeDuration: 0.16,
        damage: zoneDmg,
        color: '#f43f5e'
      });
      const horizonLines = e.phase >= 3 ? 4 : 3;
      for (let i = 0; i < horizonLines; i++) {
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle: toPlayerAngle + (Math.PI * i) / horizonLines,
          length: 560,
          width: 34,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.74,
          activeDuration: 0.15,
          damage: zoneDmg,
          color: '#fb923c'
        });
      }
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const vortex = 10 + e.phase * 4 + voidExtra;
      for (let i = 0; i < vortex; i++) {
        shoot((Math.PI * 2 * i) / vortex + e.phaseTimer * 1.55, spd * 1.04, 7.5);
      }
      for (let k = -2; k <= 2; k++) {
        shoot(angle + k * 0.14, spd * 1.24, 8);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        const useCollapse = Math.floor(e.phaseTimer / 2) % 2 === 0;
        if (useCollapse) {
          const pos = clampToArena(ctx.player.x, ctx.player.y, 86);
          spawnCappedDangerZone(ctx, {
            shape: 'circle',
            x: pos.x,
            y: pos.y,
            angle: 0,
            length: 0,
            width: 0,
            radius: 86,
            arcAngle: 0,
            warnDuration: 0.74,
            activeDuration: 0.15,
            damage: Math.max(10, Math.round(e.projectileDamage * 1.18)),
            color: '#f43f5e'
          });
        } else {
          spawnCappedDangerZone(ctx, {
            shape: 'line',
            x: e.x,
            y: e.y,
            angle,
            length: 540,
            width: 34,
            radius: 0,
            arcAngle: 0,
            warnDuration: 0.7,
            activeDuration: 0.15,
            damage: Math.max(10, Math.round(e.projectileDamage * 1.15)),
            color: '#fb923c'
          });
        }
      }
    }
  },

  boss_apex_overlord: {
    telegraphDuration: 0.75,
    fullClearOnPhaseTransition: true,
    onPhaseTransition: (e, toPlayerAngle, ctx) => {
      const zoneDmg = Math.max(12, Math.round(e.projectileDamage * 1.4));
      ctx.showBanner(`超限裁决者 · APEX 阶段 ${e.phase}：终极交叉制裁！`, 2.4);
      const offsets = e.phase >= 3 ? [-0.42, -0.14, 0.14, 0.42] : [-0.32, 0, 0.32];
      for (const off of offsets) {
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle: toPlayerAngle + off,
          length: 560,
          width: 34,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.72,
          activeDuration: 0.15,
          damage: zoneDmg,
          color: '#f43f5e'
        });
      }
      spawnCappedDangerZone(ctx, {
        shape: 'cone',
        x: e.x,
        y: e.y,
        angle: toPlayerAngle,
        length: 280,
        width: 0,
        radius: 280,
        arcAngle: 0.46,
        warnDuration: 0.75,
        activeDuration: 0.15,
        damage: zoneDmg,
        color: '#fb923c'
      });
    },
    onFire: (e, angle, spd, voidExtra, shoot, ctx) => {
      const ring = 12 + e.phase * 3 + voidExtra;
      for (let i = 0; i < ring; i++) {
        shoot((Math.PI * 2 * i) / ring - e.phaseTimer * 1.35, spd * 1.06, 7.5);
      }
      for (let k = -2; k <= 2; k++) {
        shoot(angle + k * 0.17, spd * 1.26, 8);
      }
      if (e.phase >= 2 && Math.floor(e.phaseTimer) % 2 === 0) {
        spawnCappedDangerZone(ctx, {
          shape: 'line',
          x: e.x,
          y: e.y,
          angle,
          length: 540,
          width: 34,
          radius: 0,
          arcAngle: 0,
          warnDuration: 0.72,
          activeDuration: 0.14,
          damage: Math.max(10, Math.round(e.projectileDamage * 1.18)),
          color: '#f43f5e'
        });
      }
    }
  }
};

export function isBossPattern(pattern: EnemyDef['pattern']): pattern is BossPatternId {
  return Object.prototype.hasOwnProperty.call(BOSS_PATTERN_HANDLERS, pattern);
}

/**
 * Pattern-specific telegraph timers:
 * Regular enemies use 0.35s; bosses use distinct 0.55s–0.75s telegraphs
 * so players can read heavy attacks before detonation.
 */
export function getTelegraphDuration(e: EnemyEntity): number {
  if (isBossPattern(e.pattern)) {
    return BOSS_PATTERN_HANDLERS[e.pattern].telegraphDuration;
  }
  switch (e.pattern) {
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

  if (isBossPattern(e.pattern)) {
    BOSS_PATTERN_HANDLERS[e.pattern].onFrame?.(e, eDt, toPlayerAngle, ctx);
  }
}

export function executeBossPhaseTransition(
  e: EnemyEntity,
  toPlayerAngle: number,
  ctx: BossChoreographyContext
): void {
  const handler = isBossPattern(e.pattern) ? BOSS_PATTERN_HANDLERS[e.pattern] : undefined;

  // 1. Clear enemy projectiles on phase transition (full clear for law/Apex bosses,
  //    radial shockwave clear for all other bosses).
  const clearRadius = handler?.fullClearOnPhaseTransition
    ? Number.POSITIVE_INFINITY
    : 220;
  for (let pi = ctx.projectiles.activeItems.length - 1; pi >= 0; pi--) {
    const p = ctx.projectiles.activeItems[pi];
    if (!p.active || p.friendly) continue;
    if (
      clearRadius === Number.POSITIVE_INFINITY ||
      Math.hypot(p.x - e.x, p.y - e.y) <= clearRadius
    ) {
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
  handler?.onPhaseTransition(e, toPlayerAngle, ctx);
}

export function fireBossPattern(
  e: EnemyEntity,
  angle: number,
  spd: number,
  voidExtra: number,
  shoot: (a: number, speed?: number, radius?: number) => void,
  ctx: BossChoreographyContext
): void {
  if (!isBossPattern(e.pattern)) return;
  BOSS_PATTERN_HANDLERS[e.pattern].onFire(e, angle, spd, voidExtra, shoot, ctx);
}
