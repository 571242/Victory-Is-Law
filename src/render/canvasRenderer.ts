import type { GameEngine } from '../core/engine.ts';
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

export class CanvasRenderer {
  public readonly registry: RenderRegistry;
  public reducedMotion = false;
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

  public render(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const t = engine.stats.elapsedSec;
    ctx.save();

    // Base dark neon backdrop (#0B0E17)
    ctx.fillStyle = '#0B0E17';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Camera micro-shake (capped for anti-nausea)
    if (!this.reducedMotion && engine.shakeIntensity > 0.2) {
      const mag = Math.min(10, engine.shakeIntensity);
      const sx = (Math.sin(t * 73) * 0.6 + Math.cos(t * 119) * 0.4) * mag;
      const sy = (Math.cos(t * 89) * 0.6 + Math.sin(t * 131) * 0.4) * mag;
      ctx.translate(sx, sy);
    }

    this.drawArenaGrid(ctx, engine);
    this.drawBossArenaSigil(ctx, engine, t);
    this.drawDoors(ctx, engine);
    this.drawHazards(ctx, engine, t);
    this.drawDangerZones(ctx, engine, t);
    this.drawBursts(ctx, engine);
    this.drawOverflowShockwaves(ctx, engine);
    this.drawAfterimages(ctx, engine);
    this.drawSummons(ctx, engine, t);
    this.drawEnemies(ctx, engine, t);
    this.drawPlayer(ctx, engine, t);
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

    if (boss.pattern === 'boss_fate') {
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
            : h.type === 'law_zone'
              ? engine.playerInLawZone
                ? 1
                : 0
              : 0
      });
      if (h.type === 'destructible_cover' && h.hp < h.maxHp) {
        const ratio = Math.max(0, h.hp / h.maxHp);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(h.x - 24, h.y - h.h / 2 - 8, 48, 4);
        ctx.fillStyle = '#38bdf8';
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
    ctx.save();
    ctx.textAlign = 'center';
    for (const d of engine.damageNumbers.activeItems) {
      if (!d.active) continue;
      const alpha = Math.max(0, 1 - d.age / d.maxAge);
      ctx.globalAlpha = alpha;
      if (d.tier === 'overlimit') {
        ctx.font = '900 22px system-ui, sans-serif';
        ctx.fillStyle = '#fde047';
        ctx.shadowColor = '#f43f5e';
        ctx.shadowBlur = 10;
      } else if (d.tier === 'crit') {
        ctx.font = '800 16px system-ui, sans-serif';
        ctx.fillStyle = '#fbbf24';
        ctx.shadowColor = '#f59e0b';
        ctx.shadowBlur = 6;
      } else {
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.fillStyle = '#e2e8f0';
        ctx.shadowBlur = 0;
      }
      ctx.fillText(d.text, d.x, d.y);
    }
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
    const boss = engine.enemies.find((e) => e.role === 'boss');
    if (!boss) return;
    const w = 520;
    const x = (ARENA_W - w) * 0.5;
    const y = 12;
    ctx.save();
    ctx.fillStyle = 'rgba(11,14,23,0.88)';
    ctx.fillRect(x, y, w, 24);
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(x, y, w, 24);

    const ratio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
    ctx.fillStyle = '#e11d48';
    ctx.fillRect(x + 2, y + 2, (w - 4) * ratio, 20);

    // Verdict Boss execute threshold highlight
    let execSuffix = '';
    if (engine.player.archetype === 'verdict' && engine.player.verdictStacks > 0) {
      const st = engine.getStats();
      const estDmg = estimateVerdictSlashDamage(
        engine.player.baseDamage,
        engine.player.verdictStacks,
        engine.player.verdictMult,
        st.verdictMultBonus,
        st.damageMul,
        st.critMul
      );
      const { canExecute, thresholdRatio } = computeBossExecuteRatio(
        boss.hp,
        boss.maxHp,
        boss.shield,
        estDmg
      );
      if (thresholdRatio > 0) {
        const markX = x + 2 + (w - 4) * thresholdRatio;
        ctx.fillStyle = canExecute ? 'rgba(250,204,21,0.42)' : 'rgba(250,204,21,0.2)';
        ctx.fillRect(x + 2, y + 2, (w - 4) * Math.min(ratio, thresholdRatio), 20);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(markX, y - 2);
        ctx.lineTo(markX, y + 26);
        ctx.stroke();
        if (canExecute) {
          execSuffix = ' · ⚡可斩杀!';
        }
      }
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${boss.name} [P${boss.phase}] · ${formatBigNumber(boss.hp)} / ${formatBigNumber(boss.maxHp)}${execSuffix}`,
      ARENA_W * 0.5,
      y + 16
    );
    ctx.restore();
  }

  private drawBanner(ctx: CanvasRenderingContext2D, engine: GameEngine): void {
    const alpha = Math.min(1, engine.bannerTimer);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(11,14,23,0.82)';
    ctx.fillRect(ARENA_W * 0.5 - 270, 56, 540, 38);
    ctx.strokeStyle = engine.chapter.accentColor;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ARENA_W * 0.5 - 270, 56, 540, 38);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(engine.bannerText, ARENA_W * 0.5, 80);
    ctx.restore();
  }
}
