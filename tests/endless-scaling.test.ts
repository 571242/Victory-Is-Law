import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/engine.ts';
import {
  computeEndlessScaling,
  generateEndlessFloor
} from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import { RELICS } from '../src/data/index.ts';
import {
  CanvasRenderer,
  MAX_CAMERA_LOOKAHEAD_PX,
  computeCameraLookaheadOffset
} from '../src/render/canvasRenderer.ts';

function createDamageMockContext(): {
  ctx: CanvasRenderingContext2D;
  shadowBlurSets: number[];
  fillTextCalls: Array<{ text: string; font: string; fillStyle: string; shadowBlur: number }>;
  translateCalls: Array<{ x: number; y: number }>;
} {
  const shadowBlurSets: number[] = [];
  const fillTextCalls: Array<{
    text: string;
    font: string;
    fillStyle: string;
    shadowBlur: number;
  }> = [];
  const translateCalls: Array<{ x: number; y: number }> = [];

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
      shadowBlurSets.push(v);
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
    save() {},
    restore() {},
    translate(x: number, y: number) {
      translateCalls.push({ x, y });
    },
    rotate() {},
    scale() {},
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
    clearRect() {},
    setLineDash() {},
    drawImage() {},
    createRadialGradient() {
      return { addColorStop() {} };
    },
    createLinearGradient() {
      return { addColorStop() {} };
    },
    fillText(text: string) {
      fillTextCalls.push({
        text,
        font: _font,
        fillStyle: String(_fillStyle),
        shadowBlur: _shadowBlur
      });
    },
    strokeText() {},
    measureText(text: string) {
      return { width: text.length * 8 };
    }
  };

  return {
    ctx: ctxObj as unknown as CanvasRenderingContext2D,
    shadowBlurSets,
    fillTextCalls,
    translateCalls
  };
}

describe('Endless 100F/250F/500F Scaling, Stability & Batched Rendering', () => {
  const TARGET_FLOORS = [100, 250, 500] as const;

  it('keeps computeEndlessScaling and generateEndlessFloor finite, monotonic, and valid at 100F, 250F, and 500F', () => {
    const scales = TARGET_FLOORS.map((floor) => ({
      floor,
      scaling: computeEndlessScaling(floor),
      spec: generateEndlessFloor(floor, new SeededRng(202700 + floor))
    }));

    for (const { floor, scaling, spec } of scales) {
      expect(Number.isFinite(scaling.hpScale)).toBe(true);
      expect(scaling.hpScale).toBeGreaterThan(0);
      expect(Number.isFinite(scaling.damageScale)).toBe(true);
      expect(scaling.damageScale).toBeGreaterThan(0);
      expect(Number.isFinite(scaling.speedScale)).toBe(true);
      expect(scaling.speedScale).toBeGreaterThan(1);
      expect(scaling.speedScale).toBeLessThanOrEqual(1.85);
      expect(scaling.affixCount).toBe(5);

      expect(spec.floor).toBe(floor);
      expect(spec.affixes.length).toBeGreaterThanOrEqual(4);
      expect(spec.room.id).toBe(`endless_${floor}`);
      expect(spec.room.doors.length).toBeGreaterThan(0);
    }

    // Monotonic scaling across 100F -> 250F -> 500F
    expect(scales[1].scaling.hpScale).toBeGreaterThan(scales[0].scaling.hpScale);
    expect(scales[2].scaling.hpScale).toBeGreaterThan(scales[1].scaling.hpScale);
    expect(scales[1].scaling.damageScale).toBeGreaterThan(scales[0].scaling.damageScale);
    expect(scales[2].scaling.damageScale).toBeGreaterThan(scales[1].scaling.damageScale);

    // Boss floors adjacent to 100F/250F/500F (102F, 252F, 501F) spawn valid bosses
    for (const bossFloor of [102, 252, 501]) {
      const bossSpec = generateEndlessFloor(bossFloor, new SeededRng(9000 + bossFloor));
      expect(bossSpec.isBossFloor).toBe(true);
      expect(bossSpec.room.type).toBe('boss');
      expect(bossSpec.room.enemyWaveIds.length).toBeGreaterThan(0);
    }
  });

  it('runs headless combat ticks at 100F, 250F, and 500F with overlimit law stacking, finite values, and zero deadlocks', () => {
    const overlimitRelics = RELICS.filter((r) => r.overlimit);
    expect(overlimitRelics.length).toBeGreaterThanOrEqual(4);

    for (const floor of TARGET_FLOORS) {
      const engine = new GameEngine(5000 + floor);
      engine.startRun('endless', 'barrage', 5000 + floor);

      // Stack overlimit laws heavily to stress big-number multiplication paths
      for (const relic of overlimitRelics) {
        engine.player.relics.push({ id: relic.id, stacks: 12 });
      }

      engine.loadEndlessFloor(floor);
      expect(engine.endlessFloor).toBe(floor);

      // Verify spawned enemies have finite positive stats
      for (const enemy of engine.enemies) {
        expect(Number.isFinite(enemy.hp) && enemy.hp > 0).toBe(true);
        expect(Number.isFinite(enemy.maxHp) && enemy.maxHp > 0).toBe(true);
        expect(Number.isFinite(enemy.speed) && enemy.speed > 0).toBe(true);
        expect(Number.isFinite(enemy.contactDamage) && enemy.contactDamage >= 0).toBe(true);
        expect(Number.isFinite(enemy.projectileDamage) && enemy.projectileDamage >= 0).toBe(true);
      }

      // Simulate active combat: fire + play cards + step 120 frames (2.0s)
      engine.input.fireHeld = true;
      engine.input.aimX = engine.enemies[0]?.x ?? 720;
      engine.input.aimY = engine.enemies[0]?.y ?? 330;
      engine.playAnchoredCard(0);
      if (engine.deck.hand.length > 0) {
        engine.playHandCard(0);
      }

      const elapsedBefore = engine.stats.elapsedSec;
      for (let tick = 0; tick < 120; tick++) {
        // Keep player alive during stress test so combat continues full 120 ticks
        engine.player.hp = engine.player.maxHp;
        engine.step(1 / 60);
      }

      expect(engine.stats.elapsedSec).toBeGreaterThan(elapsedBefore);

      const computed = engine.getStats();
      expect(Number.isFinite(computed.damageMul)).toBe(true);
      expect(Number.isFinite(computed.critMul)).toBe(true);
      expect(Number.isFinite(engine.player.hp)).toBe(true);
      expect(Number.isFinite(engine.stats.maxSingleHit)).toBe(true);

      for (const enemy of engine.enemies) {
        expect(Number.isFinite(enemy.hp)).toBe(true);
        expect(Number.isFinite(enemy.x)).toBe(true);
        expect(Number.isFinite(enemy.y)).toBe(true);
      }
      for (const proj of engine.projectiles.activeItems) {
        if (!proj.active) continue;
        expect(Number.isFinite(proj.damage)).toBe(true);
        expect(Number.isFinite(proj.x)).toBe(true);
        expect(Number.isFinite(proj.y)).toBe(true);
      }
    }
  });

  it('batches drawDamageNumbers by tier with zero per-item ctx.shadowBlur mutations', () => {
    const engine = new GameEngine(777);
    engine.startRun('endless', 'verdict', 777);

    // Spawn 30 interleaved damage numbers across all 3 tiers
    const tiers: Array<'normal' | 'crit' | 'overlimit'> = ['normal', 'crit', 'overlimit'];
    for (let i = 0; i < 30; i++) {
      const tier = tiers[i % 3];
      engine.damageNumbers.spawn(
        200 + i * 12,
        260 + (i % 4) * 14,
        tier === 'overlimit' ? 5000 : tier === 'crit' ? 250 : 42,
        `${tier}_${i}`,
        tier
      );
    }

    const renderer = new CanvasRenderer();
    const { ctx, shadowBlurSets, fillTextCalls } = createDamageMockContext();

    // Invoke drawDamageNumbers directly to isolate its canvas state mutations
    (
      renderer as unknown as {
        drawDamageNumbers: (c: CanvasRenderingContext2D, e: GameEngine) => void;
      }
    ).drawDamageNumbers(ctx, engine);

    // All 30 active numbers rendered
    expect(fillTextCalls.length).toBe(30);
    // At most 1 shadowBlur set per tier (normal=0, crit=6, overlimit=10) -> 3 total, NOT 30
    expect(shadowBlurSets).toEqual([0, 6, 10]);

    // Verify visual tiers are preserved in batched order
    const normalCalls = fillTextCalls.filter((c) => c.text.startsWith('normal_'));
    const critCalls = fillTextCalls.filter((c) => c.text.startsWith('crit_'));
    const overlimitCalls = fillTextCalls.filter((c) => c.text.startsWith('overlimit_'));

    expect(normalCalls.length).toBe(10);
    expect(critCalls.length).toBe(10);
    expect(overlimitCalls.length).toBe(10);
    expect(normalCalls.every((c) => c.shadowBlur === 0 && c.fillStyle === '#e2e8f0')).toBe(true);
    expect(critCalls.every((c) => c.shadowBlur === 6 && c.fillStyle === '#fbbf24')).toBe(true);
    expect(overlimitCalls.every((c) => c.shadowBlur === 10 && c.fillStyle === '#fde047')).toBe(true);
  });

  it('respects reducedMotion for camera lookahead offset in computeCameraLookaheadOffset and CanvasRenderer.render', () => {
    // Pure helper checks
    const reduced = computeCameraLookaheadOffset(500, 300, 950, 500, true);
    expect(reduced).toEqual({ x: 0, y: 0 });

    const active = computeCameraLookaheadOffset(500, 300, 950, 300, false);
    expect(active.x).toBeGreaterThan(0);
    expect(active.x).toBeLessThanOrEqual(MAX_CAMERA_LOOKAHEAD_PX);
    expect(active.y).toBeCloseTo(0, 5);

    // Renderer integration checks
    const engine = new GameEngine(2027);
    engine.startRun('campaign', 'barrage', 2027);
    engine.player.x = 400;
    engine.player.y = 300;
    engine.player.aimX = 980;
    engine.player.aimY = 300;
    engine.shakeIntensity = 8;

    const renderer = new CanvasRenderer();
    renderer.reducedMotion = true;
    const reducedMock = createDamageMockContext();
    renderer.render(reducedMock.ctx, engine);
    expect(renderer.getCameraLookahead()).toEqual({ x: 0, y: 0 });

    // With reducedMotion = false, camera lookahead moves smoothly toward aim within bounds
    renderer.reducedMotion = false;
    const activeMock = createDamageMockContext();
    renderer.render(activeMock.ctx, engine);
    const look = renderer.getCameraLookahead();
    expect(look.x).toBeGreaterThan(0);
    expect(look.x).toBeLessThanOrEqual(MAX_CAMERA_LOOKAHEAD_PX);
    expect(Math.abs(look.y)).toBeLessThanOrEqual(MAX_CAMERA_LOOKAHEAD_PX);

    // Re-enabling reducedMotion immediately zeros camera lookahead
    renderer.reducedMotion = true;
    renderer.render(reducedMock.ctx, engine);
    expect(renderer.getCameraLookahead()).toEqual({ x: 0, y: 0 });
  });
});
