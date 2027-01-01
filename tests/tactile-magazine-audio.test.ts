import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  TactileFeedbackController,
  computeEnemyFacingAngle,
  detectComboPairLinks,
  isHeavyCard,
  isPlayerInRearArc,
  isSequenceComboPair
} from '../src/core/tactileFeedback.ts';
import type { AudioEvent, EnemyEntity } from '../src/core/types.ts';
import { getCardDef } from '../src/data/index.ts';
import { ProceduralAudio } from '../src/render/audio.ts';

function makeEnemy(partial: Partial<EnemyEntity>): EnemyEntity {
  return {
    id: 'e_test',
    defId: 'sentry',
    name: 'Test Sentry',
    role: 'ranged',
    x: 400,
    y: 300,
    vx: 0,
    vy: 0,
    radius: 18,
    hp: 100,
    maxHp: 100,
    shield: 0,
    maxShield: 0,
    speed: 80,
    contactDamage: 10,
    fireInterval: 1.5,
    fireCooldown: 1,
    projectileSpeed: 280,
    projectileDamage: 10,
    pattern: 'single',
    spriteId: 'enemy_sentry',
    goldValue: 5,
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
    splitGeneration: 0,
    ...partial
  };
}

describe('Tactile Magazine HUD, Recoil Juice & Procedural Audio Suite', () => {
  it('keeps src/core/tactileFeedback.ts strictly DOM-free', () => {
    const src = fs.readFileSync(
      path.resolve('src/core/tactileFeedback.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/\bwindow\b/);
    expect(src).not.toMatch(/\bdocument\b/);
    expect(src).not.toMatch(/CanvasRenderingContext2D/);
    expect(src).not.toMatch(/AudioContext/);
  });

  it('detects adjacent sequence combo pairs and heavy cards accurately', () => {
    const modCard = createCardInstance('fan_scatter');
    const strikeCard = createCardInstance('orbital_meteor_drop');
    const eph1 = createCardInstance('temp_shard_bolt');
    const eph2 = createCardInstance('temp_flux_charge');

    expect(isHeavyCard(getCardDef(strikeCard.defId))).toBe(true);
    expect(isHeavyCard(getCardDef(eph1.defId))).toBe(false);
    expect(isSequenceComboPair(getCardDef(modCard.defId), getCardDef(strikeCard.defId))).toBe(true);

    const links = detectComboPairLinks([modCard, strikeCard, eph1, eph2], getCardDef);
    expect(links.some((l) => l.fromIndex === 0 && l.toIndex === 1 && l.tier === 'synergy')).toBe(true);
    expect(links.some((l) => l.fromIndex === 2 && l.toIndex === 3 && l.tier === 'chain')).toBe(true);
  });

  it('tracks recoil kickback, recovery, reload progress, casings, and shockwaves deterministically', () => {
    const ctrl = new TactileFeedbackController();
    ctrl.recordShot(200, 200, 0, true, '#22d3ee');
    expect(ctrl.recoilLevel).toBeGreaterThan(0.3);
    expect(ctrl.recoilKickPx).toBeGreaterThan(8);
    expect(ctrl.muzzleFlash.heavy).toBe(true);
    expect(ctrl.muzzleFlash.timer).toBeGreaterThan(0);
    expect(ctrl.casings.filter((c) => c.active).length).toBeGreaterThanOrEqual(2);

    // Bounded casing pool under heavy spam
    for (let i = 0; i < 80; i++) {
      ctrl.recordShot(200, 200, i * 0.2, false);
    }
    expect(ctrl.casings.length).toBe(48);

    // Reload completes smoothly and signals reload_snap
    ctrl.startReload(0.2);
    expect(ctrl.reloadActive).toBe(true);
    expect(ctrl.reloadProgress).toBe(0);
    let completed = false;
    for (let i = 0; i < 20; i++) {
      if (ctrl.step(0.02).reloadCompleted) completed = true;
    }
    expect(completed).toBe(true);
    expect(ctrl.reloadActive).toBe(false);
    expect(ctrl.reloadProgress).toBe(1);
    expect(ctrl.recoilLevel).toBeLessThan(0.9);
  });

  it('detects rear-arc backstab geometry from enemy facing', () => {
    // Enemy facing right (angle 0)
    const enemy = makeEnemy({ x: 400, y: 300, vx: 100, vy: 0, telegraphAngle: 0 });
    expect(computeEnemyFacingAngle(enemy)).toBeCloseTo(0, 3);
    // Player directly behind (left of enemy) -> in rear arc
    expect(isPlayerInRearArc({ x: 320, y: 300 }, enemy)).toBe(true);
    // Player directly in front (right of enemy) -> not in rear arc
    expect(isPlayerInRearArc({ x: 480, y: 300 }, enemy)).toBe(false);
  });

  it('emits magazine, recoil, last-bullet, reload, combo, overflow, and synthesis audio events from GameEngine', () => {
    const engine = new GameEngine(20270101);
    engine.startRun('campaign', 'barrage', 20270101);
    engine.drainAudioEvents();

    // Setup controlled 2-card sequence combo ending in last bullet
    engine.player.energy = 10;
    engine.deck.hand = [
      createCardInstance('fan_scatter'),
      createCardInstance('orbital_meteor_drop')
    ];

    engine.playHandCard(0); // ATTACK_MOD
    engine.playHandCard(0); // DIRECT_STRIKE (heavy + sequence combo + last bullet!)

    const afterCards = engine.drainAudioEvents().map((e) => e.type);
    expect(afterCards).toContain('recoil_heavy');
    expect(afterCards).toContain('combo_arpeggio');
    expect(afterCards).toContain('last_bullet_ping');

    // Step until empty-hand auto reload finishes and emits reload_snap
    const reloadEvents: AudioEvent['type'][] = [];
    for (let i = 0; i < 40; i++) {
      engine.step(1 / 60);
      reloadEvents.push(...engine.drainAudioEvents().map((e) => e.type));
    }
    expect(reloadEvents).toContain('reload_snap');

    // Additive hooks for overflow & synthesis fusion
    engine.notifyOverflowBurst(engine.player.x, engine.player.y, 180);
    engine.notifySynthesisFuse();
    const specialEvents = engine.drainAudioEvents().map((e) => e.type);
    expect(specialEvents).toContain('overflow_boom');
    expect(specialEvents).toContain('synth_fuse');
  });

  it('synthesizes all 7 new ProceduralAudio cues and respects mute & bullet-time filter', () => {
    const audio = new ProceduralAudio();
    let oscCount = 0;
    let lastFilterTarget = 18000;

    const fakeCtx = {
      state: 'running',
      currentTime: 1.0,
      destination: {},
      createOscillator: () => {
        oscCount += 1;
        return {
          type: 'sine',
          frequency: {
            setValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {}
          },
          connect: () => {},
          start: () => {},
          stop: () => {}
        };
      },
      createGain: () => ({
        gain: {
          value: 0.22,
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
          setTargetAtTime: () => {}
        },
        connect: () => {}
      })
    };
    const fakeFilter = {
      frequency: {
        value: 18000,
        setTargetAtTime: (val: number) => {
          lastFilterTarget = val;
        }
      }
    };
    const fakeMaster = {
      gain: {
        value: 0.22,
        setTargetAtTime: () => {}
      }
    };

    const internal = audio as unknown as {
      ctx: unknown;
      filter: unknown;
      masterGain: unknown;
    };
    internal.ctx = fakeCtx;
    internal.filter = fakeFilter;
    internal.masterGain = fakeMaster;

    const newEvents: AudioEvent[] = [
      { type: 'chamber_click', intensity: 0.7 },
      { type: 'recoil_heavy', intensity: 1.2 },
      { type: 'last_bullet_ping' },
      { type: 'reload_snap' },
      { type: 'combo_arpeggio', combo: 3 },
      { type: 'overflow_boom', intensity: 1.3 },
      { type: 'synth_fuse' }
    ];

    audio.setBulletTimeFilter(true);
    expect(lastFilterTarget).toBe(680);
    audio.playEvents(newEvents);
    expect(oscCount).toBeGreaterThanOrEqual(18);

    const beforeMuted = oscCount;
    audio.setMuted(true);
    audio.playEvents(newEvents);
    expect(oscCount).toBe(beforeMuted);

    audio.setBulletTimeFilter(false);
    expect(lastFilterTarget).toBe(18000);
  });
});
