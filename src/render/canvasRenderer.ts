import type { GameEngine } from '../core/engine.ts';
import type { DamageNumber } from '../core/types.ts';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  computeBossExecuteRatio,
  estimateVerdictSlashDamage
} from '../core/archetypeMechanics.ts';
import { formatBigNumber } from '../core/bignum.ts';
import { getTelegraphDuration } from '../core/bossChoreography.ts';
import { ARENA_H, ARENA_W, WALL_PAD } from '../core/levelGen.ts';
import {
  computeEnemyFacingAngle,
  isPlayerInRearArc
} from '../core/tactileFeedback.ts';
import { ARCHETYPES } from '../data/index.ts';
import { RenderRegistry, type DrawParams } from './renderRegistry.ts';

export const MAX_CAMERA_LOOKAHEAD_PX = 18;

export function computeCameraLookaheadOffset(
  playerX: number,
  playerY: number,
  aimX: number,
  aimY: number,
  reducedMotion: boolean,
  maxOffset = MAX_CAMERA_LOOKAHEAD_PX
): { x: number; y: number } {
  if (reducedMotion || maxOffset <= 0) {
    return { x: 0, y: 0 };
  }
  const dx = aimX - playerX;
  const dy = aimY - playerY;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    return { x: 0, y: 0 };
  }
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-3) {
    return { x: 0, y: 0 };
  }
  const scaled = Math.min(maxOffset, dist * 0.055);
  return {
    x: (dx / dist) * scaled,
    y: (dy / dist) * scaled
  };
}

export class CanvasRenderer {
  public readonly registry: RenderRegistry;
  public reducedMotion = false;
  private lookaheadX = 0;
  private lookaheadY = 0;
  private readonly dmgNormalBatch: DamageNumber[] = [];
  private readonly dmgCritBatch: DamageNumber[] = [];
  private readonly dmgOverlimitBatch: DamageNumber[] = [];
  private readonly projDrawParams: DrawParams = {
    x: 0,
    y: 0,
    radius: 5,
    angle: 0,
    time: 0,
    condensedCount: 1,
    resonanceCount: 0
  };

  constructor(registry = new RenderRegistry()) {
    this.registry = registry;
  }

  public getCameraLookahead(): { x: number; y: number } {
    return { x: this.lookaheadX, y: this.lookaheadY };
  }

  public render(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const t = engine.stats.elapsedSec;
    ctx.save();

    // Base dark neon backdrop (#0B0E17)
    ctx.fillStyle = '#0B0E17';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Subtle reducedMotion-aware camera lookahead toward aim + micro-shake (capped for anti-nausea)
    if (this.reducedMotion || engine.phase !== 'playing') {
      this.lookaheadX = 0;
      this.lookaheadY = 0;
    } else {
      const target = computeCameraLookaheadOffset(
        engine.player.x,
        engine.player.y,
        engine.player.aimX,
        engine.player.aimY,
        false
      );
      this.lookaheadX += (target.x - this.lookaheadX) * 0.25;
      this.lookaheadY += (target.y - this.lookaheadY) * 0.25;
    }

    let camX = -this.lookaheadX;
    let camY = -this.lookaheadY;
    if (!this.reducedMotion && engine.shakeIntensity > 0.2) {
      const mag = Math.min(10, engine.shakeIntensity);
      camX += (Math.sin(t * 73) * 0.6 + Math.cos(t * 119) * 0.4) * mag;
      camY += (Math.cos(t * 89) * 0.6 + Math.sin(t * 131) * 0.4) * mag;
    }
    if (Math.abs(camX) > 0.01 || Math.abs(camY) > 0.01) {
      ctx.translate(camX, camY);
    }

    this.drawArenaGrid(ctx, engine);
    this.drawBossArenaSigil(ctx, engine, t);
    this.drawDoors(ctx, engine);
    this.drawHazards(ctx, engine, t);
    this.drawDangerZones(ctx, engine, t);
    this.drawBursts(ctx, engine);
    this.drawOverflowShockwaves(ctx, engine);
    this.drawSubArchetypeVfx(ctx, engine, t);
    this.drawAfterimages(ctx, engine);
    this.drawSummons(ctx, engine, t);
    this.drawEnemies(ctx, engine, t);
    this.drawPlayer(ctx, engine, t);
    this.drawAmbushSlashes(ctx, engine);
    this.drawProjectiles(ctx, engine, t);
    this.drawCasings(ctx, engine);
    this.drawParticles(ctx, engine);
    this.drawDamageNumbers(ctx, engine);
    this.drawAimReticle(ctx, engine);

    ctx.restore();

    // Screen-space overlays (bullet time vignette, boss bar, chapter banner)
    if (engine.player.bulletTimeActive) {
      this.drawBulletTimeOverlay(ctx, engine);
    }
    this.drawBossBar(ctx, engine);
    if (engine.bannerTimer > 0 && engine.bannerText) {
      this.drawBanner(ctx, engine);
    }
  }

  private drawArenaGrid(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    ctx.fillStyle = '#101524';
    ctx.fillRect(
      WALL_PAD,
      WALL_PAD,
      ARENA_W - WALL_PAD * 2,
      ARENA_H - WALL_PAD * 2
    );

    ctx.strokeStyle = engine.chapter.gridTint;
    ctx.lineWidth = 1;
    const step = 48;
    ctx.beginPath();
    for (let x = WALL_PAD; x <= ARENA_W - WALL_PAD; x += step) {
      ctx.moveTo(x, WALL_PAD);
      ctx.lineTo(x, ARENA_H - WALL_PAD);
    }
    for (let y = WALL_PAD; y <= ARENA_H - WALL_PAD; y += step) {
      ctx.moveTo(WALL_PAD, y);
      ctx.lineTo(ARENA_W - WALL_PAD, y);
    }
    ctx.stroke();

    // Outer neon border
    ctx.strokeStyle = engine.currentRoom.cleared
      ? engine.chapter.accentColor
      : '#f43f5e';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(
      WALL_PAD,
      WALL_PAD,
      ARENA_W - WALL_PAD * 2,
      ARENA_H - WALL_PAD * 2
    );
  }

  private drawBossArenaSigil(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const boss = engine.enemies.find((e) => e.role === 'boss');
    if (!boss) return;

    if (
      boss.pattern === 'boss_fate' ||
      boss.pattern === 'boss_sovereign' ||
      boss.pattern === 'boss_apex_singularity' ||
      boss.pattern === 'boss_apex_overlord'
    ) {
      const cx = ARENA_W * 0.5;
      const cy = ARENA_H * 0.5;
      const hasShiftedLaw = Boolean(engine.activeLawMod);
      const rot = this.reducedMotion ? 0 : t * (0.25 + boss.phase * 0.16);
      const r = 180 + boss.phase * 22;
      const sides = boss.phase >= 3 ? 8 : boss.phase === 2 ? 6 : 4;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle =
        boss.phase >= 3
          ? 'rgba(244,63,94,0.34)'
          : hasShiftedLaw
            ? 'rgba(251,146,60,0.3)'
            : 'rgba(251,146,60,0.22)';
      ctx.lineWidth = hasShiftedLaw ? 2.2 : 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i < sides; i++) {
        const a = (Math.PI * 2 * i) / sides;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      if (hasShiftedLaw) {
        ctx.rotate(-rot * 1.8);
        ctx.setLineDash([10, 6]);
        ctx.strokeStyle = boss.phase >= 3 ? 'rgba(250,204,21,0.32)' : 'rgba(244,63,94,0.28)';
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    } else if (boss.pattern === 'boss_paradox') {
      const twins = engine.enemies.filter((e) => e.pattern === 'boss_paradox');
      ctx.save();
      if (twins.length >= 2) {
        const [a, b] = twins;
        const anyInvuln = a.invulnSec > 0 || b.invulnSec > 0;
        ctx.strokeStyle = anyInvuln ? 'rgba(244,63,94,0.72)' : 'rgba(192,132,252,0.55)';
        ctx.lineWidth = anyInvuln ? 3.2 : 2.2;
        ctx.setLineDash(anyInvuln ? [10, 5] : [6, 5]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const core of twins) {
          if (core.invulnSec > 0) {
            ctx.strokeStyle = 'rgba(244,63,94,0.85)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(core.x, core.y, core.radius + 11, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else {
        // Fallback holographic echo when only a single Twin Paradox entity is present
        const orbitA = this.reducedMotion ? 0 : t * (1.2 + boss.phase * 0.35);
        const offset = 52;
        const ex = boss.x + Math.cos(orbitA) * offset;
        const ey = boss.y + Math.sin(orbitA) * offset;
        ctx.strokeStyle = boss.invulnSec > 0 ? 'rgba(244,63,94,0.65)' : 'rgba(192,132,252,0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(boss.x, boss.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(192,132,252,0.18)';
        ctx.beginPath();
        ctx.arc(ex, ey, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawDangerZones(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const zones = engine.dangerZones.activeItems;
    if (zones.length === 0) return;

    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      if (!z.active) continue;
      const warnDur = Math.max(0.05, z.warnDuration);
      const progress = Math.min(1, z.age / warnDur);
      const detonating = z.triggered;
      const pulse = this.reducedMotion ? 0.85 : 0.72 + Math.sin(t * 28) * 0.22;
      const strokeCol = detonating || progress > 0.78 ? '#f43f5e' : '#fb923c';
      const fillAlpha = detonating ? 0.52 : 0.12 + progress * 0.24;

      ctx.save();
      ctx.strokeStyle = strokeCol;
      ctx.fillStyle = detonating
        ? `rgba(244,63,94,${fillAlpha})`
        : progress > 0.78
          ? `rgba(244,63,94,${fillAlpha})`
          : `rgba(251,146,60,${fillAlpha})`;
      ctx.lineWidth = detonating ? 3 : 2;
      if (!this.reducedMotion && detonating) {
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 14;
      }

      if (z.shape === 'circle') {
        ctx.globalAlpha = pulse;
        ctx.setLineDash(detonating ? [] : [8, 5]);
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.radius * (detonating ? 1 : progress), 0, Math.PI * 2);
        ctx.fill();
      } else if (z.shape === 'line') {
        ctx.translate(z.x, z.y);
        ctx.rotate(z.angle);
        const halfW = z.width * 0.5;
        ctx.globalAlpha = pulse;
        ctx.setLineDash(detonating ? [] : [10, 6]);
        ctx.strokeRect(0, -halfW, z.length, z.width);
        ctx.setLineDash([]);

        ctx.globalAlpha = 1;
        const fillHalfW = halfW * (detonating ? 1 : Math.max(0.12, progress));
        ctx.fillRect(0, -fillHalfW, z.length, fillHalfW * 2);

        if (detonating) {
          ctx.fillStyle = '#fff7ed';
          ctx.fillRect(0, -3, z.length, 6);
        }
      } else if (z.shape === 'cone') {
        const startA = z.angle - z.arcAngle;
        const endA = z.angle + z.arcAngle;
        ctx.globalAlpha = pulse;
        ctx.setLineDash(detonating ? [] : [8, 5]);
        ctx.beginPath();
        ctx.moveTo(z.x, z.y);
        ctx.arc(z.x, z.y, z.radius, startA, endA);
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(z.x, z.y);
        ctx.arc(z.x, z.y, z.radius * (detonating ? 1 : progress), startA, endA);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawDoors(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const open = engine.currentRoom.cleared;
    const col = open ? '#34d399' : '#ef4444';
    for (const d of engine.currentRoom.doors) {
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = open ? 14 : 6;
      ctx.fillStyle = open ? 'rgba(52,211,153,0.35)' : 'rgba(239,68,68,0.28)';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;

      if (d === 'N') {
        ctx.fillRect(ARENA_W * 0.5 - 38, WALL_PAD - 12, 76, 16);
        ctx.strokeRect(ARENA_W * 0.5 - 38, WALL_PAD - 12, 76, 16);
      } else if (d === 'S') {
        ctx.fillRect(ARENA_W * 0.5 - 38, ARENA_H - WALL_PAD - 4, 76, 16);
        ctx.strokeRect(ARENA_W * 0.5 - 38, ARENA_H - WALL_PAD - 4, 76, 16);
      } else if (d === 'W') {
        ctx.fillRect(WALL_PAD - 12, ARENA_H * 0.5 - 38, 16, 76);
        ctx.strokeRect(WALL_PAD - 12, ARENA_H * 0.5 - 38, 16, 76);
      } else if (d === 'E') {
        ctx.fillRect(ARENA_W - WALL_PAD - 4, ARENA_H * 0.5 - 38, 16, 76);
        ctx.strokeRect(ARENA_W - WALL_PAD - 4, ARENA_H * 0.5 - 38, 16, 76);
      }
      ctx.restore();
    }
  }

  private drawHazards(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    for (const h of engine.currentRoom.hazards) {
      if (!h.active) continue;
      this.registry.draw(ctx, h.spriteId, {
        x: h.x,
        y: h.y,
        radius: h.radius,
        w: h.w,
        h: h.h,
        time: t,
        progress:
          h.type === 'pulse_floor'
            ? (h.timer % 3.5) / 3.5
            : h.type === 'sanction_pillar'
              ? (h.timer % 3.2) / 3.2
              : h.type === 'law_zone'
                ? engine.playerInLawZone
                  ? 1
                  : 0
                : h.type === 'chrono_rift'
                  ? engine.playerInChronoRift
                    ? 1
                    : 0
                  : h.type === 'gauntlet_sigil'
                    ? engine.playerInGauntletSigil
                      ? 1
                      : 0
                    : 0
      });
      if (
        (h.type === 'destructible_cover' || h.type === 'sanction_pillar') &&
        h.hp < h.maxHp
      ) {
        const ratio = Math.max(0, h.hp / h.maxHp);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(h.x - 24, h.y - h.h / 2 - 8, 48, 4);
        ctx.fillStyle = h.type === 'sanction_pillar' ? '#facc15' : '#38bdf8';
        ctx.fillRect(h.x - 24, h.y - h.h / 2 - 8, 48 * ratio, 4);
      }
    }
  }

  private drawBursts(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    for (const b of engine.bursts) {
      const p = b.age / b.maxAge;
      const alpha = Math.max(0, 1 - p);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.kind === 'slash' ? 6 * alpha + 2 : 3;
      if (b.kind === 'slash') {
        const a = b.angle ?? 0;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * (0.4 + p * 0.7), a - 0.8, a + 0.8);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * (b.kind === 'blackhole' ? 1 - p * 0.5 : 0.25 + p * 0.8), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawAfterimages(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    for (const img of engine.player.afterimages) {
      ctx.save();
      ctx.globalAlpha = img.alpha * 0.45;
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(img.x, img.y, engine.player.radius * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSummons(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    // Swarm turret-drone synergy laser links
    if (engine.swarmLinks.length > 0) {
      ctx.save();
      for (const link of engine.swarmLinks) {
        ctx.strokeStyle = 'rgba(251,191,36,0.45)';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(link.x1, link.y1);
        ctx.lineTo(link.x2, link.y2);
        ctx.stroke();

        ctx.strokeStyle = '#67e8f9';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(link.x1, link.y1);
        ctx.lineTo(link.x2, link.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Swarm tactical focus marker during bullet time
    if (engine.player.archetype === 'swarm' && engine.player.swarmFocusActive) {
      this.registry.draw(ctx, 'swarm_focus_marker', {
        x: engine.player.swarmFocusX,
        y: engine.player.swarmFocusY,
        radius: 26,
        time: t
      });
    }

    for (const s of engine.summons) {
      this.registry.draw(ctx, s.spriteId, {
        x: s.x,
        y: s.y,
        radius: s.radius,
        time: t
      });
    }
  }

  private drawEnemies(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    for (const e of engine.enemies) {
      // Pattern-specific danger telegraph locked to bright orange (#fb923c) & crimson (#f43f5e)
      if (e.telegraphSec > 0) {
        this.drawEnemyTelegraph(ctx, e);
      }

      // Subtle tactical rear-arc backstab indicator (cool cyan/violet, distinct from enemy telegraphs)
      if (isPlayerInRearArc(engine.player, e)) {
        const rearAngle = computeEnemyFacingAngle(e) + Math.PI;
        const arcR = e.radius + 9;
        const pulse = this.reducedMotion ? 0.72 : 0.56 + Math.sin(t * 14) * 0.22;
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(e.x, e.y, arcR, rearAngle - 0.55, rearAngle + 0.55);
        ctx.stroke();
        // Crisp rear chevron pip
        const tipX = e.x + Math.cos(rearAngle) * (arcR + 6);
        const tipY = e.y + Math.sin(rearAngle) * (arcR + 6);
        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(
          e.x + Math.cos(rearAngle - 0.22) * (arcR + 1),
          e.y + Math.sin(rearAngle - 0.22) * (arcR + 1)
        );
        ctx.lineTo(
          e.x + Math.cos(rearAngle + 0.22) * (arcR + 1),
          e.y + Math.sin(rearAngle + 0.22) * (arcR + 1)
        );
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      this.registry.draw(ctx, e.spriteId, {
        x: e.x,
        y: e.y,
        radius: e.radius,
        time: t,
        hitFlash: e.hitFlashSec > 0,
        phase: e.phase,
        shieldAngle: e.shieldAngle,
        bulletTimeActive: engine.player.bulletTimeActive
      });

      // Invulnerability ring (Twin Paradox)
      if (e.invulnSec > 0) {
        ctx.save();
        ctx.strokeStyle = '#e879f9';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Enemy HP/shield bar (non-boss)
      if (e.role !== 'boss') {
        const bw = Math.max(28, e.radius * 2);
        const bx = e.x - bw / 2;
        const by = e.y - e.radius - 11;
        ctx.fillStyle = 'rgba(15,23,42,0.85)';
        ctx.fillRect(bx, by, bw, 5);
        ctx.fillStyle = '#f43f5e';
        ctx.fillRect(bx, by, bw * Math.max(0, e.hp / Math.max(1, e.maxHp)), 5);
        if (e.shield > 0 && e.maxShield > 0) {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(bx, by - 3, bw * Math.min(1, e.shield / e.maxShield), 2.5);
        }
      }
    }
  }

  private drawEnemyTelegraph(
    ctx: CanvasRenderingContext2D,
    e: GameEngine['enemies'][number]
  ): void {
    const dur = Math.max(0.1, getTelegraphDuration(e));
    const progress = Math.max(0, Math.min(1, 1 - e.telegraphSec / dur));
    const urgent = progress > 0.72;
    const strokeCol = urgent ? '#f43f5e' : '#fb923c';
    const a = e.telegraphAngle;

    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = urgent ? 'rgba(244,63,94,0.2)' : 'rgba(251,146,60,0.16)';
    ctx.lineWidth = urgent ? 2.4 : 1.8;
    ctx.globalAlpha = this.reducedMotion ? 0.85 : 0.65 + progress * 0.3;

    if (e.pattern === 'sniper' || e.pattern === 'single') {
      const len = e.pattern === 'sniper' ? 260 : 92;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + Math.cos(a) * len, e.y + Math.sin(a) * len);
      ctx.stroke();
      ctx.setLineDash([]);
      if (e.pattern === 'sniper') {
        const tx = e.x + Math.cos(a) * len;
        const ty = e.y + Math.sin(a) * len;
        ctx.beginPath();
        ctx.moveTo(tx, ty - 7);
        ctx.lineTo(tx + 7, ty);
        ctx.lineTo(tx, ty + 7);
        ctx.lineTo(tx - 7, ty);
        ctx.closePath();
        ctx.stroke();
      }
    } else if (e.pattern === 'fan3' || e.pattern === 'burst' || e.pattern === 'dash_burst' || e.pattern === 'split_orb' || e.pattern === 'blink_shot') {
      const len = e.radius + 78;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.arc(e.x, e.y, len * (0.45 + progress * 0.55), a - 0.28, a + 0.28);
      ctx.closePath();
      ctx.fill();
      for (let k = -1; k <= 1; k++) {
        const ra = a + k * 0.24;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + Math.cos(ra) * len, e.y + Math.sin(ra) * len);
        ctx.stroke();
      }
    } else if (e.pattern === 'ring8' || e.pattern === 'bomber' || e.pattern === 'spiral4' || e.pattern === 'cross4' || e.pattern === 'spiral_burst') {
      const rOuter = e.radius + 14 + progress * 24;
      ctx.beginPath();
      ctx.arc(e.x, e.y, rOuter, 0, Math.PI * 2);
      ctx.stroke();
      const spokes = e.pattern === 'spiral4' || e.pattern === 'cross4' ? 4 : e.pattern === 'spiral_burst' ? 6 : 8;
      for (let i = 0; i < spokes; i++) {
        const sa = (Math.PI * 2 * i) / spokes + e.phaseTimer * 0.5;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(sa) * (e.radius + 4), e.y + Math.sin(sa) * (e.radius + 4));
        ctx.lineTo(e.x + Math.cos(sa) * (rOuter + 14), e.y + Math.sin(sa) * (rOuter + 14));
        ctx.stroke();
      }
    } else if (e.pattern === 'laser_sweep' || e.pattern === 'cross_laser' || e.pattern === 'mortar_arc') {
      const len = 170;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.arc(e.x, e.y, len, a - 0.3, a + 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.setLineDash([8, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (e.pattern === 'summoner') {
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.radius + 10 + progress * 14, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const off of [-0.2, 0.2]) {
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(e.x + Math.cos(a + off) * 70, e.y + Math.sin(a + off) * 70);
        ctx.stroke();
      }
    } else {
      // Boss telegraphs: distinct multi-ray + outer warning ring
      const spokes = e.pattern === 'boss_fate' ? 10 : e.pattern === 'boss_architect' ? 8 : 6;
      const rRing = e.radius + 14 + progress * 18;
      ctx.beginPath();
      ctx.arc(e.x, e.y, rRing, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < spokes; i++) {
        const sa = (Math.PI * 2 * i) / spokes + e.phaseTimer * 0.8;
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(sa) * (e.radius + 6), e.y + Math.sin(sa) * (e.radius + 6));
        ctx.lineTo(e.x + Math.cos(sa) * (rRing + 20), e.y + Math.sin(sa) * (rRing + 20));
        ctx.stroke();
      }
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.arc(e.x, e.y, e.radius + 115, a - 0.34, a + 0.34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const p = engine.player;
    const angle = Math.atan2(p.aimY - p.y, p.aimX - p.x);
    const accent = ARCHETYPES[p.archetype].accentColor;

    // Active Chapter 4 law_zone aura around player
    if (engine.playerInLawZone) {
      ctx.save();
      ctx.strokeStyle = 'rgba(244,63,94,0.85)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Shield aura
    if (p.shield > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56,189,248,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Cascade ephemeral streak arc around player
    if (p.archetype === 'cascade' && p.cascadeStreak > 0) {
      ctx.save();
      ctx.strokeStyle = p.cascadeStreak >= 6 ? '#fde047' : '#34d399';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(
        p.x,
        p.y,
        p.radius + 11,
        -Math.PI / 2,
        -Math.PI / 2 +
          Math.min(1, p.cascadeStreak / ARCHETYPE_MECHANICS_CONFIG.cascade.tier3Threshold) *
            Math.PI *
            2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Verdict perfect bullet-time golden aura
    if (p.archetype === 'verdict' && p.perfectBulletTimeTimer > 0) {
      ctx.save();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = Math.min(1, p.perfectBulletTimeTimer);
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, ARCHETYPE_MECHANICS_CONFIG.verdict.nearMissRingRadius * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Verdict charge ring
    if (p.verdictStacks > 0) {
      ctx.save();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(
        p.x,
        p.y,
        p.radius + 12,
        -Math.PI / 2,
        -Math.PI / 2 + Math.min(1, p.verdictStacks / 10) * Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }

    // Active weapon stance aura around player (cyan & gold semantic lock)
    if (p.weaponStance) {
      this.drawPlayerStanceAura(ctx, p.x, p.y, p.radius, p.weaponStance.spec.stanceId, t, engine.tactile.stanceSwapFlashSec);
    }

    // Fallen summon graveyard wisps around player (emerald semantic lock)
    if (engine.summonGraveyard.length > 0) {
      this.drawGraveyardWisps(ctx, p.x, p.y, p.radius, engine.summonGraveyard.length, t);
    }

    const kickMag = this.reducedMotion ? 0 : engine.tactile.recoilKickPx;
    const drawX = p.x - Math.cos(engine.tactile.recoilAngle) * kickMag;
    const drawY = p.y - Math.sin(engine.tactile.recoilAngle) * kickMag;

    // Directional muzzle flash (brighter starburst cone on heavy cards)
    const mf = engine.tactile.muzzleFlash;
    if (mf.timer > 0) {
      const mfAlpha = Math.max(0, Math.min(1, mf.timer / Math.max(0.01, mf.maxTimer)));
      const barrelDist = p.radius + 7;
      const mx = drawX + Math.cos(mf.angle) * barrelDist;
      const my = drawY + Math.sin(mf.angle) * barrelDist;
      const flashLen = (mf.heavy ? 32 : 16) * (0.65 + mfAlpha * 0.35);
      const flashSpread = mf.heavy ? 0.42 : 0.24;

      ctx.save();
      ctx.globalAlpha = mfAlpha * (mf.heavy ? 0.92 : 0.72);
      ctx.fillStyle = mf.color;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(
        mx + Math.cos(mf.angle - flashSpread) * flashLen * 0.65,
        my + Math.sin(mf.angle - flashSpread) * flashLen * 0.65
      );
      ctx.lineTo(
        mx + Math.cos(mf.angle) * flashLen,
        my + Math.sin(mf.angle) * flashLen
      );
      ctx.lineTo(
        mx + Math.cos(mf.angle + flashSpread) * flashLen * 0.65,
        my + Math.sin(mf.angle + flashSpread) * flashLen * 0.65
      );
      ctx.closePath();
      ctx.fill();

      if (mf.heavy) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(mx + Math.cos(mf.angle) * 5, my + Math.sin(mf.angle) * 5, 5.5 * mfAlpha, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    this.registry.draw(ctx, 'player_core', {
      x: drawX,
      y: drawY,
      radius: p.radius,
      angle,
      time: t,
      hitFlash: p.hitFlashSec > 0,
      accent
    });
  }

  private drawOverflowShockwaves(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    const waves = engine.tactile.shockwaves;
    for (let i = 0; i < waves.length; i++) {
      const sw = waves[i];
      if (!sw.active) continue;
      const p = Math.min(1, sw.age / Math.max(0.01, sw.maxAge));
      const eased = 1 - Math.pow(1 - p, 3);
      const alpha = Math.max(0, 1 - p);
      const outerR = Math.max(8, sw.maxRadius * eased);
      const innerR = outerR * 0.72;

      ctx.save();
      ctx.globalAlpha = alpha * 0.82;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4.5 * alpha + 1.2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.52;
      ctx.strokeStyle = sw.accentColor;
      ctx.lineWidth = 2.2 * alpha + 0.8;
      ctx.setLineDash([10, 6]);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, innerR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  private drawPlayerStanceAura(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    playerRadius: number,
    stanceId: NonNullable<GameEngine['player']['weaponStance']>['spec']['stanceId'],
    t: number,
    swapFlashSec: number
  ): void {
    const isGold = stanceId === 'railgun' || stanceId === 'sniper' || stanceId === 'mortar';
    const primary = isGold ? '#fde047' : '#22d3ee';
    const secondary = isGold ? '#38bdf8' : '#fde047';
    const auraR = playerRadius + 16;
    const pulse = this.reducedMotion ? 0.72 : 0.62 + Math.sin(t * 6) * 0.14;
    const flashBoost = swapFlashSec > 0 ? Math.min(0.28, swapFlashSec * 0.75) : 0;

    ctx.save();
    ctx.globalAlpha = Math.min(0.95, pulse + flashBoost);
    ctx.strokeStyle = primary;
    ctx.lineWidth = swapFlashSec > 0 ? 2.4 : 1.7;

    if (stanceId === 'shotgun' || stanceId === 'gatling') {
      // Twin wide ballistic arcs
      const rot = this.reducedMotion ? 0 : t * (stanceId === 'gatling' ? 2.2 : 0.6);
      for (let i = 0; i < 2; i++) {
        const a0 = rot + i * Math.PI - 0.55;
        ctx.beginPath();
        ctx.arc(px, py, auraR, a0, a0 + 1.1);
        ctx.stroke();
      }
    } else if (stanceId === 'railgun' || stanceId === 'sniper') {
      // Precision cardinal lock-on ticks
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.arc(px, py, auraR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = secondary;
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI * 0.5) * i;
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(a) * (auraR - 3), py + Math.sin(a) * (auraR - 3));
        ctx.lineTo(px + Math.cos(a) * (auraR + 5), py + Math.sin(a) * (auraR + 5));
        ctx.stroke();
      }
    } else if (stanceId === 'blade_gun' || stanceId === 'ricochet_carbine') {
      // Angled 45-degree corner chevrons
      const rot = this.reducedMotion ? Math.PI * 0.25 : Math.PI * 0.25 + t * 0.5;
      for (let i = 0; i < 4; i++) {
        const a = rot + i * (Math.PI * 0.5);
        ctx.beginPath();
        ctx.arc(px, py, auraR, a - 0.24, a + 0.24);
        ctx.stroke();
      }
    } else {
      // plasma_cannon / mortar: dashed outer charge ring
      ctx.setLineDash([7, 4]);
      ctx.beginPath();
      ctx.arc(px, py, auraR + 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  private drawGraveyardWisps(
    ctx: CanvasRenderingContext2D,
    px: number,
    py: number,
    playerRadius: number,
    graveyardCount: number,
    t: number
  ): void {
    const count = Math.min(6, graveyardCount);
    const orbitR = playerRadius + 24;
    const baseAngle = this.reducedMotion ? -Math.PI * 0.5 : t * 1.35;

    ctx.save();
    for (let i = 0; i < count; i++) {
      const a = baseAngle + (Math.PI * 2 * i) / count;
      const wx = px + Math.cos(a) * orbitR;
      const wy = py + Math.sin(a) * orbitR;
      const glowAlpha = this.reducedMotion ? 0.72 : 0.58 + Math.sin(t * 5 + i * 1.3) * 0.22;

      ctx.globalAlpha = glowAlpha * 0.42;
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(wx, wy, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = glowAlpha;
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(wx, wy, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawSubArchetypeVfx(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    // 1. Pooled weapon stance swap lock-in pulses (cyan & gold)
    const stancePulses = engine.tactile.stancePulses;
    for (let i = 0; i < stancePulses.length; i++) {
      const sp = stancePulses[i];
      if (!sp.active) continue;
      const p = Math.min(1, sp.age / Math.max(0.01, sp.maxAge));
      const eased = 1 - Math.pow(1 - p, 3);
      const alpha = Math.max(0, 1 - p);
      const r = 20 + eased * 44;

      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = 2.6 * alpha + 1;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.65;
      ctx.strokeStyle = sp.accentColor;
      ctx.lineWidth = 1.6;
      const sides = 6;
      const rot = this.reducedMotion ? 0 : p * 0.6;
      ctx.beginPath();
      for (let k = 0; k < sides; k++) {
        const a = rot + (Math.PI * 2 * k) / sides;
        const hx = sp.x + Math.cos(a) * (r * 0.78);
        const hy = sp.y + Math.sin(a) * (r * 0.78);
        if (k === 0) ctx.moveTo(hx, hy);
        else ctx.lineTo(hx, hy);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Pooled summon revive beams (emerald & violet)
    const beams = engine.tactile.reviveBeams;
    for (let i = 0; i < beams.length; i++) {
      const rb = beams[i];
      if (!rb.active) continue;
      const p = Math.min(1, rb.age / Math.max(0.01, rb.maxAge));
      const alpha = Math.max(0, 1 - p);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = alpha * 0.48;
      ctx.strokeStyle = rb.accentColor;
      ctx.lineWidth = 6 * alpha + 1.5;
      ctx.beginPath();
      ctx.moveTo(rb.fromX, rb.fromY);
      ctx.lineTo(rb.toX, rb.toY);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = rb.color;
      ctx.lineWidth = 2.4 * alpha + 0.8;
      ctx.beginPath();
      ctx.moveTo(rb.fromX, rb.fromY);
      ctx.lineTo(rb.toX, rb.toY);
      ctx.stroke();

      // Arrival resurrection ring at revived summon position
      const ringR = 10 + (1 - Math.pow(1 - p, 2)) * 28;
      ctx.globalAlpha = alpha * 0.8;
      ctx.strokeStyle = rb.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rb.toX, rb.toY, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Pooled card growth pulses (emerald upward-chevron + dual ring)
    const growths = engine.tactile.growthPulses;
    for (let i = 0; i < growths.length; i++) {
      const gp = growths[i];
      if (!gp.active) continue;
      const p = Math.min(1, gp.age / Math.max(0.01, gp.maxAge));
      const eased = 1 - Math.pow(1 - p, 2);
      const alpha = Math.max(0, 1 - p);
      const r = 18 + eased * (36 + Math.min(20, gp.stacks * 4));

      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = gp.color;
      ctx.lineWidth = 2.4 * alpha + 1;
      ctx.beginPath();
      ctx.arc(gp.x, gp.y, r, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle rising emerald chevron above player (static offset under reducedMotion)
      const lift = this.reducedMotion ? 22 : 18 + eased * 18;
      const cy = gp.y - lift;
      ctx.strokeStyle = gp.accentColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(gp.x - 7, cy + 4);
      ctx.lineTo(gp.x, cy - 3);
      ctx.lineTo(gp.x + 7, cy + 4);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Pooled point-stack discharge waves (resonant violet)
    const discharges = engine.tactile.pointDischarges;
    for (let i = 0; i < discharges.length; i++) {
      const pd = discharges[i];
      if (!pd.active) continue;
      const p = Math.min(1, pd.age / Math.max(0.01, pd.maxAge));
      const eased = 1 - Math.pow(1 - p, 3);
      const alpha = Math.max(0, 1 - p);
      const outerR = Math.max(14, pd.maxRadius * eased);
      const innerR = outerR * 0.68;

      ctx.save();
      ctx.globalAlpha = alpha * 0.86;
      ctx.strokeStyle = pd.color;
      ctx.lineWidth = 4 * alpha + 1.2;
      ctx.beginPath();
      ctx.arc(pd.x, pd.y, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.62;
      ctx.strokeStyle = pd.accentColor;
      ctx.lineWidth = 2 * alpha + 0.8;
      ctx.setLineDash([8, 5]);
      const arcStart = this.reducedMotion ? 0 : t * 2.4;
      ctx.beginPath();
      ctx.arc(pd.x, pd.y, innerR, arcStart, arcStart + Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  private drawAmbushSlashes(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    const slashes = engine.tactile.ambushSlashes;
    for (let i = 0; i < slashes.length; i++) {
      const sl = slashes[i];
      if (!sl.active) continue;
      const p = Math.min(1, sl.age / Math.max(0.01, sl.maxAge));
      const alpha = Math.max(0, 1 - p);
      const r = sl.radius * (0.72 + p * 0.35);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = sl.color;
      ctx.lineWidth = 4.2 * alpha + 1.2;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, r, sl.angle - 0.72, sl.angle + 0.72);
      ctx.stroke();

      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = sl.accentColor;
      ctx.lineWidth = 2.2 * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, r * 0.82, sl.angle - 0.52, sl.angle + 0.52);
      ctx.stroke();

      // Directional ambush apex glint in gold
      const tipX = sl.x + Math.cos(sl.angle) * (r + 4);
      const tipY = sl.y + Math.sin(sl.angle) * (r + 4);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3 * alpha + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawCasings(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    if (this.reducedMotion) return;
    const casings = engine.tactile.casings;
    ctx.save();
    for (let i = 0; i < casings.length; i++) {
      const c = casings[i];
      if (!c.active) continue;
      const alpha = Math.max(0, 1 - c.age / Math.max(0.01, c.maxAge));
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.length * 0.5, -c.width * 0.5, c.length, c.width);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(c.length * 0.15, -c.width * 0.35, c.length * 0.25, c.width * 0.7);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const items = engine.projectiles.activeItems;
    if (items.length === 0) return;

    const drawTrails = !this.reducedMotion && engine.projectiles.activeCount <= 400;
    if (drawTrails) {
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        if (!p.active || p.orbitRadius) continue;
        const speed = Math.hypot(p.vx, p.vy);
        if (speed < 40) continue;
        const trailDt = Math.min(p.age, p.isLaser ? 0.05 : 0.032);
        if (trailDt <= 0.002) continue;
        const maxLen = p.isLaser ? 64 : 40;
        const len = Math.min(maxLen, speed * trailDt);
        const nx = p.vx / speed;
        const ny = p.vy / speed;
        const tx = p.x - nx * len;
        const ty = p.y - ny * len;

        if (!p.friendly) {
          ctx.strokeStyle = 'rgba(255,42,109,0.42)';
        } else if (p.condensedCount > 1) {
          ctx.strokeStyle = 'rgba(253,224,71,0.58)';
        } else if (p.spriteId === 'proj_verdict') {
          ctx.strokeStyle = 'rgba(192,132,252,0.5)';
        } else if (p.spriteId === 'proj_shard') {
          ctx.strokeStyle = 'rgba(52,211,153,0.48)';
        } else if (p.spriteId === 'proj_nova' || p.spriteId === 'proj_summon') {
          ctx.strokeStyle = 'rgba(251,191,36,0.48)';
        } else {
          ctx.strokeStyle = 'rgba(56,189,248,0.48)';
        }

        ctx.lineWidth = Math.max(2, p.radius * (p.condensedCount > 1 ? 1.15 : 0.85));
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    const params = this.projDrawParams;
    params.time = t;
    ctx.save();
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      if (!p.active) continue;
      params.x = p.x;
      params.y = p.y;
      params.radius = p.radius;
      params.angle = Math.atan2(p.vy, p.vx);
      params.condensedCount = p.condensedCount;
      params.resonanceCount = p.resonanceCount;
      this.registry.draw(ctx, p.spriteId, params);
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const items = engine.particles.activeItems;
    if (items.length === 0) return;
    ctx.save();
    let lastColor = '';
    for (let i = 0; i < items.length; i++) {
      const pt = items[i];
      if (!pt.active) continue;
      if (pt.color !== lastColor) {
        ctx.fillStyle = pt.color;
        lastColor = pt.color;
      }
      ctx.globalAlpha = pt.alpha;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawDamageNumbers(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    const items = engine.damageNumbers.activeItems;
    if (items.length === 0) return;

    const normalBatch = this.dmgNormalBatch;
    const critBatch = this.dmgCritBatch;
    const overlimitBatch = this.dmgOverlimitBatch;
    normalBatch.length = 0;
    critBatch.length = 0;
    overlimitBatch.length = 0;

    for (let i = 0; i < items.length; i++) {
      const d = items[i];
      if (!d.active) continue;
      if (d.tier === 'overlimit') {
        overlimitBatch.push(d);
      } else if (d.tier === 'crit') {
        critBatch.push(d);
      } else {
        normalBatch.push(d);
      }
    }

    if (
      normalBatch.length === 0 &&
      critBatch.length === 0 &&
      overlimitBatch.length === 0
    ) {
      return;
    }

    ctx.save();
    ctx.textAlign = 'center';

    if (normalBatch.length > 0) {
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.shadowBlur = 0;
      for (let i = 0; i < normalBatch.length; i++) {
        const d = normalBatch[i];
        ctx.globalAlpha = Math.max(0, 1 - d.age / d.maxAge);
        ctx.fillText(d.text, d.x, d.y);
      }
    }

    if (critBatch.length > 0) {
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.fillStyle = '#fbbf24';
      ctx.shadowColor = '#f59e0b';
      ctx.shadowBlur = 6;
      for (let i = 0; i < critBatch.length; i++) {
        const d = critBatch[i];
        ctx.globalAlpha = Math.max(0, 1 - d.age / d.maxAge);
        ctx.fillText(d.text, d.x, d.y);
      }
    }

    if (overlimitBatch.length > 0) {
      ctx.font = '900 22px system-ui, sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 10;
      for (let i = 0; i < overlimitBatch.length; i++) {
        const d = overlimitBatch[i];
        ctx.globalAlpha = Math.max(0, 1 - d.age / d.maxAge);
        ctx.fillText(d.text, d.x, d.y);
      }
    }

    normalBatch.length = 0;
    critBatch.length = 0;
    overlimitBatch.length = 0;
    ctx.restore();
  }

  private drawAimReticle(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    if (engine.phase !== 'playing') return;
    const x = engine.player.aimX;
    const y = engine.player.aimY;
    const mag = engine.player.magazine;
    const heatRatio = Math.max(
      0,
      Math.min(1, mag.barrelHeat / Math.max(1, mag.maxHeat))
    );
    const bloomRadius = Math.min(18, mag.spreadBloomDeg * 0.65);
    const tactileRecoil = this.reducedMotion ? 0 : engine.tactile.recoilLevel;
    const kickOffset = this.reducedMotion ? 0 : mag.recoilImpulse * 8;
    const ringRadius = 10 + Math.max(tactileRecoil * 12, bloomRadius + kickOffset);
    const gap = Math.max(4, ringRadius - 4);
    const tickLen = 6 + tactileRecoil * 4;
    const reticleColor = engine.player.bulletTimeActive
      ? '#fde047'
      : heatRatio >= 0.72
        ? '#fb7185'
        : heatRatio >= 0.4 || tactileRecoil >= 0.72
          ? '#fb923c'
          : '#22d3ee';

    ctx.save();
    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = heatRatio >= 0.72 || tactileRecoil >= 0.72 ? 2.1 : 1.6;
    ctx.beginPath();
    ctx.arc(x, y, ringRadius, 0, Math.PI * 2);
    ctx.moveTo(x - (gap + tickLen), y);
    ctx.lineTo(x - gap, y);
    ctx.moveTo(x + gap, y);
    ctx.lineTo(x + (gap + tickLen), y);
    ctx.moveTo(x, y - (gap + tickLen));
    ctx.lineTo(x, y - gap);
    ctx.moveTo(x, y + gap);
    ctx.lineTo(x, y + (gap + tickLen));
    ctx.stroke();

    if (heatRatio > 0.05) {
      ctx.strokeStyle = heatRatio >= 0.72 ? '#f43f5e' : '#fb923c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(
        x,
        y,
        ringRadius + 3.5,
        -Math.PI * 0.5,
        -Math.PI * 0.5 + Math.PI * 2 * heatRatio
      );
      ctx.stroke();
    }

    // Weapon stance-specific reticle geometry markers (cyan & gold semantic lock)
    const stanceId = engine.player.weaponStance?.spec.stanceId;
    if (stanceId) {
      const markerColor = engine.player.bulletTimeActive
        ? '#fde047'
        : stanceId === 'railgun' || stanceId === 'sniper' || stanceId === 'mortar'
          ? '#fde047'
          : '#38bdf8';
      const mr = ringRadius + 7;
      ctx.strokeStyle = markerColor;
      ctx.lineWidth = 1.6;
      if (stanceId === 'shotgun') {
        // Wide twin spread brackets
        ctx.beginPath();
        ctx.arc(x, y, mr + 2, -0.65, 0.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, mr + 2, Math.PI - 0.65, Math.PI + 0.65);
        ctx.stroke();
      } else if (stanceId === 'railgun') {
        // Elongated horizontal rail guides + inner diamond
        ctx.beginPath();
        ctx.moveTo(x - mr - 9, y);
        ctx.lineTo(x - mr - 1, y);
        ctx.moveTo(x + mr + 1, y);
        ctx.lineTo(x + mr + 9, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x + 5, y);
        ctx.lineTo(x, y + 5);
        ctx.lineTo(x - 5, y);
        ctx.closePath();
        ctx.stroke();
      } else if (stanceId === 'gatling') {
        // Four-point rotary pips
        ctx.fillStyle = markerColor;
        const rot = this.reducedMotion ? 0 : engine.stats.elapsedSec * 4.5;
        for (let i = 0; i < 4; i++) {
          const a = rot + i * (Math.PI * 0.5) + Math.PI * 0.25;
          ctx.beginPath();
          ctx.arc(x + Math.cos(a) * mr, y + Math.sin(a) * mr, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (stanceId === 'sniper') {
        // Extended precision crosshairs + rangefinder ring
        ctx.beginPath();
        ctx.moveTo(x - mr - 11, y);
        ctx.lineTo(x - mr - 2, y);
        ctx.moveTo(x + mr + 2, y);
        ctx.lineTo(x + mr + 11, y);
        ctx.moveTo(x, y - mr - 11);
        ctx.lineTo(x, y - mr - 2);
        ctx.moveTo(x, y + mr + 2);
        ctx.lineTo(x, y + mr + 11);
        ctx.stroke();
      } else if (stanceId === 'plasma_cannon') {
        // Concentric charge arcs
        ctx.beginPath();
        ctx.arc(x, y, mr + 1, -Math.PI * 0.75, -Math.PI * 0.25);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, mr + 1, Math.PI * 0.25, Math.PI * 0.75);
        ctx.stroke();
      } else if (stanceId === 'blade_gun') {
        // Diagonal 45-degree slash ticks
        const d0 = ringRadius * 0.72;
        const d1 = mr + 3;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = Math.PI * 0.25 + i * (Math.PI * 0.5);
          ctx.moveTo(x + Math.cos(a) * d0, y + Math.sin(a) * d0);
          ctx.lineTo(x + Math.cos(a) * d1, y + Math.sin(a) * d1);
        }
        ctx.stroke();
      } else if (stanceId === 'ricochet_carbine') {
        // Corner ricochet angle brackets
        const c = mr * 0.76;
        const len = 4.5;
        ctx.beginPath();
        ctx.moveTo(x - c, y - c + len);
        ctx.lineTo(x - c, y - c);
        ctx.lineTo(x - c + len, y - c);
        ctx.moveTo(x + c - len, y - c);
        ctx.lineTo(x + c, y - c);
        ctx.lineTo(x + c, y - c + len);
        ctx.moveTo(x - c, y + c - len);
        ctx.lineTo(x - c, y + c);
        ctx.lineTo(x - c + len, y + c);
        ctx.moveTo(x + c - len, y + c);
        ctx.lineTo(x + c, y + c);
        ctx.lineTo(x + c, y + c - len);
        ctx.stroke();
      } else if (stanceId === 'mortar') {
        // Dashed drop-zone outer ring
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(x, y, mr + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Subtle center precision dot
    ctx.fillStyle = reticleColor;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawBulletTimeOverlay(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine
  ): void {
    const grad = ctx.createRadialGradient(
      ARENA_W * 0.5,
      ARENA_H * 0.5,
      ARENA_H * 0.25,
      ARENA_W * 0.5,
      ARENA_H * 0.5,
      ARENA_W * 0.62
    );
    grad.addColorStop(0, 'rgba(34,211,238,0)');
    grad.addColorStop(1, 'rgba(6,182,212,0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    ctx.save();
    ctx.font = '700 13px system-ui, sans-serif';
    const isPerfect = engine.player.perfectBulletTimeTimer > 0;
    ctx.fillStyle = isPerfect ? '#fde047' : '#67e8f9';
    ctx.fillText(
      isPerfect
        ? `PERFECT BULLET TIME · +3 裁决印 (${Math.round(engine.timeScale * 100)}% SPEED)`
        : `BULLET TIME · ${Math.round(engine.timeScale * 100)}% SPEED`,
      WALL_PAD + 14,
      WALL_PAD + 24
    );
    ctx.restore();
  }

  private drawBossBar(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const bosses: typeof engine.enemies = [];
    const seenSharedGroups = new Set<string>();
    for (const e of engine.enemies) {
      if (e.role !== 'boss') continue;
      if (e.sharedHpGroupId) {
        if (seenSharedGroups.has(e.sharedHpGroupId)) continue;
        seenSharedGroups.add(e.sharedHpGroupId);
      }
      bosses.push(e);
    }
    if (bosses.length === 0) return;

    const stacked = bosses.length > 1;
    const w = 520;
    const h = stacked ? 21 : 24;
    const gap = 5;
    const x = (ARENA_W - w) * 0.5;

    let estVerdictDmg = 0;
    const showVerdictPreview =
      engine.player.archetype === 'verdict' && engine.player.verdictStacks > 0;
    if (showVerdictPreview) {
      const st = engine.getStats();
      estVerdictDmg = estimateVerdictSlashDamage(
        engine.player.baseDamage,
        engine.player.verdictStacks,
        engine.player.verdictMult,
        st.verdictMultBonus,
        st.damageMul,
        st.critMul
      );
    }

    ctx.save();
    for (let i = 0; i < bosses.length; i++) {
      const boss = bosses[i];
      const y = 12 + i * (h + gap);
      const isApex =
        boss.pattern === 'boss_apex_singularity' || boss.pattern === 'boss_apex_overlord';

      ctx.fillStyle = 'rgba(11,14,23,0.88)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = isApex ? '#fb923c' : '#f43f5e';
      ctx.lineWidth = isApex ? 2.1 : 1.8;
      ctx.strokeRect(x, y, w, h);

      const ratio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
      ctx.fillStyle = isApex ? '#be123c' : '#e11d48';
      ctx.fillRect(x + 2, y + 2, (w - 4) * ratio, h - 4);

      // Verdict Boss execute threshold highlight
      let execSuffix = '';
      if (showVerdictPreview) {
        const { canExecute, thresholdRatio } = computeBossExecuteRatio(
          boss.hp,
          boss.maxHp,
          boss.shield,
          estVerdictDmg
        );
        if (thresholdRatio > 0) {
          const markX = x + 2 + (w - 4) * thresholdRatio;
          ctx.fillStyle = canExecute ? 'rgba(250,204,21,0.42)' : 'rgba(250,204,21,0.2)';
          ctx.fillRect(x + 2, y + 2, (w - 4) * Math.min(ratio, thresholdRatio), h - 4);
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(markX, y - 2);
          ctx.lineTo(markX, y + h + 2);
          ctx.stroke();
          if (canExecute) {
            execSuffix = ' · ⚡可斩杀!';
          }
        }
      }

      ctx.fillStyle = '#f8fafc';
      ctx.font = stacked ? '700 11px system-ui, sans-serif' : '700 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${boss.name} [P${boss.phase}] · ${formatBigNumber(boss.hp)} / ${formatBigNumber(boss.maxHp)}${execSuffix}`,
        ARENA_W * 0.5,
        y + (stacked ? 14 : 16)
      );
    }
    ctx.restore();
  }

  private drawBanner(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const seenShared = new Set<string>();
    let independentBossCount = 0;
    for (const e of engine.enemies) {
      if (e.role !== 'boss') continue;
      if (e.sharedHpGroupId) {
        if (seenShared.has(e.sharedHpGroupId)) continue;
        seenShared.add(e.sharedHpGroupId);
      }
      independentBossCount++;
    }
    const bannerY = independentBossCount > 1 ? 12 + independentBossCount * 26 + 6 : 56;
    const alpha = Math.min(1, engine.bannerTimer);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(11,14,23,0.82)';
    ctx.fillRect(ARENA_W * 0.5 - 270, bannerY, 540, 38);
    ctx.strokeStyle = engine.chapter.accentColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ARENA_W * 0.5 - 270, bannerY, 540, 38);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(engine.bannerText, ARENA_W * 0.5, bannerY + 24);
    ctx.restore();
  }
}
