import type { GameEngine } from '../core/engine.ts';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  computeBossExecuteRatio,
  estimateVerdictSlashDamage
} from '../core/archetypeMechanics.ts';
import { formatBigNumber } from '../core/bignum.ts';
import { ARENA_H, ARENA_W, WALL_PAD } from '../core/levelGen.ts';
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
    this.drawDoors(ctx, engine);
    this.drawHazards(ctx, engine, t);
    this.drawBursts(ctx, engine);
    this.drawAfterimages(ctx, engine);
    this.drawSummons(ctx, engine, t);
    this.drawEnemies(ctx, engine, t);
    this.drawPlayer(ctx, engine, t);
    this.drawProjectiles(ctx, engine, t);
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
        progress: h.type === 'pulse_floor' ? (h.timer % 3.5) / 3.5 : 0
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
      // Danger telegraph (bright orange pulse)
      if (e.telegraphSec > 0) {
        ctx.save();
        ctx.strokeStyle = '#fb923c';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.75;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius + 8 + (0.35 - e.telegraphSec) * 18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.lineTo(
          e.x + Math.cos(e.telegraphAngle) * (e.radius + 36),
          e.y + Math.sin(e.telegraphAngle) * (e.radius + 36)
        );
        ctx.stroke();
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

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const p = engine.player;
    const angle = Math.atan2(p.aimY - p.y, p.aimX - p.x);
    const accent = ARCHETYPES[p.archetype].accentColor;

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

    this.registry.draw(ctx, 'player_core', {
      x: p.x,
      y: p.y,
      radius: p.radius,
      angle,
      time: t,
      hitFlash: p.hitFlashSec > 0,
      accent
    });
  }

  private drawProjectiles(
    ctx: CanvasRenderingContext2D,
    engine: GameEngine,
    t: number
  ): void {
    const items = engine.projectiles.activeItems;
    if (items.length === 0) return;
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
    ctx.save();
    ctx.strokeStyle = engine.player.bulletTimeActive ? '#fde047' : '#22d3ee';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.moveTo(x - 15, y);
    ctx.lineTo(x - 6, y);
    ctx.moveTo(x + 6, y);
    ctx.lineTo(x + 15, y);
    ctx.moveTo(x, y - 15);
    ctx.lineTo(x, y - 6);
    ctx.moveTo(x, y + 6);
    ctx.lineTo(x, y + 15);
    ctx.stroke();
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
