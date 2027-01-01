import { afterEach, describe, expect, it } from 'vitest';
import {
  clampToArena,
  computePlayerStats,
  type ArenaPoint,
  type ComputedPlayerStats
} from '../src/core/combat.ts';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { ARENA_H, ARENA_W, WALL_PAD } from '../src/core/levelGen.ts';
import { PROJECTILE_CONDENSE_THRESHOLD, ProjectilePool } from '../src/core/pool.ts';
import { CanvasRenderer } from '../src/render/canvasRenderer.ts';
import { RenderRegistry, type DrawParams } from '../src/render/renderRegistry.ts';

interface MockCanvasMetrics {
  saveCount: number;
  restoreCount: number;
  drawImageCount: number;
  fillStyleSets: number;
  shadowBlurPositiveSets: number;
  translateCount: number;
  rotateCount: number;
  lastDrawImageArgs: unknown[];
}

function createMockContext(): {
  ctx: CanvasRenderingContext2D;
  metrics: MockCanvasMetrics;
} {
  const metrics: MockCanvasMetrics = {
    saveCount: 0,
    restoreCount: 0,
    drawImageCount: 0,
    fillStyleSets: 0,
    shadowBlurPositiveSets: 0,
    translateCount: 0,
    rotateCount: 0,
    lastDrawImageArgs: []
  };

  let _fillStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let _strokeStyle: string | CanvasGradient | CanvasPattern = '#000000';
  let _shadowBlur = 0;
  let _shadowColor = 'transparent';
  let _globalAlpha = 1;
  let _lineWidth = 1;
  let _font = '12px sans-serif';
  let _textAlign: CanvasTextAlign = 'start';

  const ctxObj = {
    get fillStyle() {
      return _fillStyle;
    },
    set fillStyle(v: string | CanvasGradient | CanvasPattern) {
      _fillStyle = v;
      metrics.fillStyleSets += 1;
    },
    get strokeStyle() {
      return _strokeStyle;
    },
    set strokeStyle(v: string | CanvasGradient | CanvasPattern) {
      _strokeStyle = v;
    },
    get shadowBlur() {
      return _shadowBlur;
    },
    set shadowBlur(v: number) {
      _shadowBlur = v;
      if (v > 0) metrics.shadowBlurPositiveSets += 1;
    },
    get shadowColor() {
      return _shadowColor;
    },
    set shadowColor(v: string) {
      _shadowColor = v;
    },
    get globalAlpha() {
      return _globalAlpha;
    },
    set globalAlpha(v: number) {
      _globalAlpha = v;
    },
    get lineWidth() {
      return _lineWidth;
    },
    set lineWidth(v: number) {
      _lineWidth = v;
    },
    get font() {
      return _font;
    },
    set font(v: string) {
      _font = v;
    },
    get textAlign() {
      return _textAlign;
    },
    set textAlign(v: CanvasTextAlign) {
      _textAlign = v;
    },
    save() {
      metrics.saveCount += 1;
    },
    restore() {
      metrics.restoreCount += 1;
    },
    translate() {
      metrics.translateCount += 1;
    },
    rotate() {
      metrics.rotateCount += 1;
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    setLineDash() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    drawImage(...args: unknown[]) {
      metrics.drawImageCount += 1;
      metrics.lastDrawImageArgs = args;
    }
  };

  return {
    ctx: ctxObj as unknown as CanvasRenderingContext2D,
    metrics
  };
}

describe('Loop 4 — Projectile condensation, GC scratch reuse, and batched rendering', () => {
  const originalDocument = (globalThis as { document?: unknown }).document;

  afterEach(() => {
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  });

  it('preserves splitCount, homing, pierceLeft, bouncesLeft, and isCrit in primary condensation (>800)', () => {
    const pool = new ProjectilePool(900);
    for (let i = 0; i < PROJECTILE_CONDENSE_THRESHOLD; i++) {
      pool.spawn({
        friendly: true,
        x: 420 + (i % 8),
        y: 300,
        vx: 500,
        vy: 0,
        radius: 5,
        damage: 10,
        isCrit: false,
        pierceLeft: 1,
        bouncesLeft: 1,
        splitCount: 1,
        homing: 2,
        age: 0,
        maxAge: 2,
        spriteId: 'proj_player_bolt'
      });
    }

    const merged = pool.spawn({
      friendly: true,
      x: 420,
      y: 300,
      vx: 500,
      vy: 0,
      radius: 5,
      damage: 25,
      isCrit: true,
      pierceLeft: 4,
      bouncesLeft: 3,
      splitCount: 5,
      homing: 7,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });

    expect(pool.activeCount).toBe(PROJECTILE_CONDENSE_THRESHOLD);
    expect(pool.condensedMerges).toBe(1);
    expect(merged.condensedCount).toBe(2);
    expect(merged.damage).toBe(35);
    expect(merged.pierceLeft).toBe(4);
    expect(merged.bouncesLeft).toBe(3);
    expect(merged.splitCount).toBe(5);
    expect(merged.homing).toBe(7);
    expect(merged.isCrit).toBe(true);

    // Merging a lower-trait projectile must not downgrade existing traits
    const mergedAgain = pool.spawn({
      friendly: true,
      x: merged.x,
      y: merged.y,
      vx: merged.vx,
      vy: merged.vy,
      radius: 5,
      damage: 15,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });

    expect(mergedAgain.splitCount).toBeGreaterThanOrEqual(1);
    expect(mergedAgain.homing).toBeGreaterThanOrEqual(2);
  });

  it('preserves all traits in the overflow fallback condensation path at max pool capacity (1400)', () => {
    const pool = new ProjectilePool(1400);

    // Fill with 1399 enemy projectiles + 1 orbital friendly projectile (skipped by findNearestFriendly)
    // so the 1401st friendly spawn reaches the overflow fallback condensation branch.
    const orbital = pool.spawn({
      friendly: true,
      x: 500,
      y: 320,
      vx: 0,
      vy: 0,
      radius: 6,
      damage: 20,
      isCrit: false,
      pierceLeft: 1,
      bouncesLeft: 0,
      splitCount: 1,
      homing: 1,
      age: 0,
      maxAge: 4,
      orbitAngle: 0,
      orbitRadius: 64,
      spriteId: 'proj_orbit'
    });

    for (let i = 0; i < 1399; i++) {
      pool.spawn({
        friendly: false,
        x: 100 + (i % 50),
        y: 100,
        vx: 100,
        vy: 0,
        radius: 5,
        damage: 5,
        isCrit: false,
        pierceLeft: 0,
        bouncesLeft: 0,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 4,
        spriteId: 'proj_enemy_orb'
      });
    }

    expect(pool.items.length).toBe(1400);
    expect(pool.activeCount).toBe(1400);

    const fallback = pool.spawn({
      friendly: true,
      x: 500,
      y: 320,
      vx: 400,
      vy: 0,
      radius: 5,
      damage: 30,
      isCrit: true,
      pierceLeft: 5,
      bouncesLeft: 4,
      splitCount: 6,
      homing: 8,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });

    expect(fallback).toBe(orbital);
    expect(fallback.condensedCount).toBe(2);
    expect(fallback.damage).toBe(50);
    expect(fallback.pierceLeft).toBe(5);
    expect(fallback.bouncesLeft).toBe(4);
    expect(fallback.splitCount).toBe(6);
    expect(fallback.homing).toBe(8);
    expect(fallback.isCrit).toBe(true);
    expect(pool.condensedMerges).toBe(1);
  });

  it('reuses scratch objects in computePlayerStats, clampToArena, and GameEngine.getStats without breaking default callers', () => {
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'barrage', 4242);

    const freshStats = computePlayerStats(engine.player, engine.deck.hand, 0.05, 1);
    const outStats: ComputedPlayerStats = {
      damageMul: 0,
      critChance: 0,
      critMul: 0,
      bonusProjectiles: 0,
      bounceAdd: 0,
      pierceAdd: 0,
      splitAdd: 0,
      summonCap: 0,
      fireRateMul: 0,
      moveSpeedMul: 0,
      btDrainMul: 0,
      btGainMul: 0,
      energyRegenMul: 0,
      lifesteal: 0,
      exhaustToDamage: 0,
      genCardBonus: 0,
      chainTriggerBonus: 0,
      verdictMultBonus: 0,
      autoChainNext: false
    };
    const reusedStats = computePlayerStats(engine.player, engine.deck.hand, 0.05, 1, outStats);
    expect(reusedStats).toBe(outStats);
    expect(reusedStats).toEqual(freshStats);

    const freshPoint = clampToArena(-500, 9999, 14);
    const outPoint: ArenaPoint = { x: 0, y: 0 };
    const reusedPoint = clampToArena(-500, 9999, 14, outPoint);
    expect(reusedPoint).toBe(outPoint);
    expect(reusedPoint).toEqual(freshPoint);
    expect(reusedPoint.x).toBe(WALL_PAD + 14);
    expect(reusedPoint.y).toBe(ARENA_H - WALL_PAD - 14);

    // GameEngine.getStats() reuses the same scratch object across calls and updates values
    const s1 = engine.getStats();
    const baseMul = s1.damageMul;
    engine.deck.hand.push(createCardInstance('spec_crown_aura'));
    const s2 = engine.getStats();
    expect(s2).toBe(s1);
    expect(s2.damageMul).toBeGreaterThan(baseMul * 1.2);

    // Verify blink_slash nested clampToArena (via applyDamageToEnemy knockback) does not corrupt destination burst coordinates
    const slashCard = createCardInstance('phase_blink_slash');
    engine.deck.hand.push(slashCard);
    engine.player.energy = 10;
    engine.player.x = ARENA_W * 0.4;
    engine.player.y = ARENA_H * 0.5;
    engine.player.aimX = ARENA_W * 0.6;
    engine.player.aimY = ARENA_H * 0.5;
    // Place an enemy at the midpoint so applyDamageToEnemy triggers nested clampToArena
    engine.enemies.push({
      id: 'test_enemy_1',
      defId: 'grunt',
      name: 'Test Grunt',
      role: 'rusher',
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.5,
      vx: 0,
      vy: 0,
      radius: 14,
      hp: 1000,
      maxHp: 1000,
      shield: 0,
      maxShield: 0,
      speed: 80,
      contactDamage: 5,
      fireInterval: 2,
      fireCooldown: 2,
      projectileSpeed: 200,
      projectileDamage: 5,
      pattern: 'single',
      spriteId: 'enemy_grunt',
      goldValue: 1,
      hitFlashSec: 0,
      phase: 1,
      phaseTimer: 0,
      telegraphSec: 0,
      telegraphAngle: 0,
      invulnSec: 0,
      vulnerableSec: 0,
      vulnerableMul: 1,
      slowSec: 0,
      slowMul: 1,
      burnSec: 0,
      burnDps: 0,
      affixes: [],
      splitGeneration: 0
    });
    const beforeBurstCount = engine.bursts.length;
    engine.playHandCard(engine.deck.hand.indexOf(slashCard));
    expect(engine.bursts.length).toBeGreaterThan(beforeBurstCount);
    const lastBurst = engine.bursts[engine.bursts.length - 1];
    expect(lastBurst.x).toBeCloseTo(engine.player.x, 4);
    expect(lastBurst.y).toBeCloseTo(engine.player.y, 4);
  });

  it('batches drawParticles state switches and falls back to non-blurred vector draws when document is absent', () => {
    delete (globalThis as { document?: unknown }).document;
    const engine = new GameEngine(9001);
    engine.startRun('campaign', 'barrage', 9001);

    // Spawn 20 particles in two color runs
    engine.particles.reset();
    for (let i = 0; i < 10; i++) {
      engine.particles.spawn(200 + i * 5, 200, 10, 0, 3, '#22d3ee', 0.5);
    }
    for (let i = 0; i < 10; i++) {
      engine.particles.spawn(300 + i * 5, 220, -10, 0, 3, '#ff2a6d', 0.5);
    }

    const renderer = new CanvasRenderer();
    const particleMock = createMockContext();
    (renderer as unknown as { drawParticles: (c: CanvasRenderingContext2D, e: GameEngine) => void })
      .drawParticles(particleMock.ctx, engine);

    expect(particleMock.metrics.saveCount).toBe(1);
    expect(particleMock.metrics.restoreCount).toBe(1);
    expect(particleMock.metrics.fillStyleSets).toBe(2);

    // Headless projectile fallback should avoid per-projectile shadowBlur
    engine.projectiles.reset();
    for (let i = 0; i < 15; i++) {
      engine.projectiles.spawn({
        friendly: i % 2 === 0,
        x: 300 + i * 8,
        y: 300,
        vx: 400,
        vy: 20,
        radius: 5,
        damage: 10,
        isCrit: false,
        pierceLeft: 0,
        bouncesLeft: 0,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 2,
        spriteId: i % 2 === 0 ? 'proj_player_bolt' : 'proj_enemy_orb'
      });
    }

    const projMock = createMockContext();
    (renderer as unknown as { drawProjectiles: (c: CanvasRenderingContext2D, e: GameEngine, t: number) => void })
      .drawProjectiles(projMock.ctx, engine, 1.5);

    expect(projMock.metrics.shadowBlurPositiveSets).toBe(0);
  });

  it('caches offscreen glow stamps when document exists, draws without shadowBlur or save/restore, and preserves registerImage precedence', () => {
    const createdCanvases: Array<{ width: number; height: number; tag: string }> = [];
    (globalThis as { document?: unknown }).document = {
      createElement(tag: string) {
        const mockCanvas = {
          width: 0,
          height: 0,
          tag,
          getContext() {
            return createMockContext().ctx;
          }
        };
        createdCanvases.push(mockCanvas);
        return mockCanvas;
      }
    };

    const registry = new RenderRegistry();
    expect(createdCanvases.length).toBeGreaterThanOrEqual(10);

    const { ctx, metrics } = createMockContext();
    const baseParams: DrawParams = {
      x: 400,
      y: 300,
      radius: 6,
      angle: 0.5,
      time: 1.2,
      condensedCount: 1
    };

    // Normal player bolt, condensed player bolt, laser, orbit, enemy orb all draw via drawImage with zero save/restore/shadowBlur
    registry.draw(ctx, 'proj_player_bolt', baseParams);
    registry.draw(ctx, 'proj_player_bolt', { ...baseParams, condensedCount: 5 });
    registry.draw(ctx, 'proj_laser', baseParams);
    registry.draw(ctx, 'proj_orbit', baseParams);
    registry.draw(ctx, 'proj_enemy_orb', baseParams);

    expect(metrics.drawImageCount).toBe(5);
    expect(metrics.saveCount).toBe(0);
    expect(metrics.restoreCount).toBe(0);
    expect(metrics.shadowBlurPositiveSets).toBe(0);

    // Custom registerImage takes precedence over cached projectile stamp and uses lightweight transform path
    const customImg = { id: 'custom-bolt-sprite' } as unknown as CanvasImageSource;
    registry.registerImage('proj_player_bolt', { image: customImg, scale: 1.2 });
    registry.draw(ctx, 'proj_player_bolt', baseParams);
    expect(metrics.drawImageCount).toBe(6);
    expect(metrics.lastDrawImageArgs[0]).toBe(customImg);
    expect(metrics.saveCount).toBe(0);
    expect(metrics.restoreCount).toBe(0);

    // unregisterImage restores cached projectile stamp
    registry.unregisterImage('proj_player_bolt');
    registry.draw(ctx, 'proj_player_bolt', baseParams);
    expect(metrics.drawImageCount).toBe(7);
    expect(metrics.lastDrawImageArgs[0]).not.toBe(customImg);

    // registerVector overrides cached stamp cleanly
    let customVectorCalled = false;
    registry.registerVector('proj_player_bolt', () => {
      customVectorCalled = true;
    });
    registry.draw(ctx, 'proj_player_bolt', baseParams);
    expect(customVectorCalled).toBe(true);
    expect(metrics.saveCount).toBe(1);
    expect(metrics.restoreCount).toBe(1);
  });
});
