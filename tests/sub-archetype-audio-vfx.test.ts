import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { TactileFeedbackController } from '../src/core/tactileFeedback.ts';
import type { AudioEvent, WeaponStanceId } from '../src/core/types.ts';
import { ProceduralAudio } from '../src/render/audio.ts';
import { CanvasRenderer } from '../src/render/canvasRenderer.ts';

function createMockAudioContext() {
  const createdOscillators: Array<{ type: string; started: boolean; stopped: boolean }> = [];
  const ctx = {
    state: 'running',
    currentTime: 1.0,
    destination: {},
    createBiquadFilter() {
      return {
        type: 'lowpass',
        frequency: { value: 18000, setTargetAtTime() {} },
        connect() {}
      };
    },
    createGain() {
      return {
        gain: {
          value: 0.22,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
          setTargetAtTime() {}
        },
        connect() {}
      };
    },
    createOscillator() {
      const rec = { type: 'sine', started: false, stopped: false };
      createdOscillators.push(rec);
      return {
        get type() {
          return rec.type;
        },
        set type(v: string) {
          rec.type = v;
        },
        frequency: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {}
        },
        connect() {},
        start() {
          rec.started = true;
        },
        stop() {
          rec.stopped = true;
        }
      };
    }
  };
  return { ctx, createdOscillators };
}

function createMockCanvas2D() {
  const calls: string[] = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(
    {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
      font: '12px sans-serif',
      textAlign: 'left',
      shadowColor: '#000',
      shadowBlur: 0,
      createRadialGradient: () => gradient,
      createLinearGradient: () => gradient,
      measureText: () => ({ width: 40 })
    },
    {
      get(target, prop: string) {
        if (prop in target) {
          return (target as Record<string, unknown>)[prop];
        }
        return (..._args: unknown[]) => {
          calls.push(prop);
        };
      }
    }
  ) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

describe('Sub-archetype procedural audio and pooled canvas VFX pack', () => {
  it('keeps src/core/tactileFeedback.ts DOM-free and SeededRng-free', () => {
    const src = fs.readFileSync(
      path.resolve('src/core/tactileFeedback.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/\bwindow\b/);
    expect(src).not.toMatch(/\bdocument\b/);
    expect(src).not.toMatch(/CanvasRenderingContext2D/);
    expect(src).not.toMatch(/AudioContext/);
    expect(src).not.toMatch(/import.*SeededRng|new SeededRng/);
  });

  it('plays all 24 existing and 6 new AudioEvent types via ProceduralAudio', () => {
    const audio = new ProceduralAudio();
    const { ctx, createdOscillators } = createMockAudioContext();
    (audio as unknown as { ctx: unknown }).ctx = ctx;
    (audio as unknown as { filter: unknown }).filter = ctx.createBiquadFilter();

    const allEvents: AudioEvent[] = [
      { type: 'shoot', archetype: 'barrage', caliberWeight: 1.4, heatRatio: 0.6, comboTier: 2 },
      { type: 'shoot', archetype: 'cascade' },
      { type: 'shoot', archetype: 'swarm' },
      { type: 'shoot', archetype: 'verdict' },
      { type: 'hit' },
      { type: 'crit' },
      { type: 'kill', combo: 3 },
      { type: 'card_play', combo: 2 },
      { type: 'card_gen', combo: 1 },
      { type: 'card_synth' },
      { type: 'bt_enter' },
      { type: 'bt_exit' },
      { type: 'bt_heartbeat' },
      { type: 'dodge' },
      { type: 'verdict_boom' },
      { type: 'boss_warn' },
      { type: 'boss_phase', phase: 2 },
      { type: 'danger_detonate' },
      { type: 'room_clear' },
      { type: 'hurt' },
      { type: 'chamber_click', intensity: 0.8 },
      { type: 'recoil_heavy', intensity: 1.2 },
      { type: 'last_bullet_ping' },
      { type: 'reload_snap' },
      { type: 'combo_arpeggio', combo: 4 },
      { type: 'overflow_boom', intensity: 1.3 },
      { type: 'synth_fuse' },
      // 6 new sub-archetype audio events
      { type: 'stance_swap', stanceId: 'railgun', intensity: 1 },
      { type: 'backstab_crit', intensity: 1.1 },
      { type: 'summon_revive', intensity: 1.2 },
      { type: 'card_growth', combo: 2, intensity: 1.0 },
      { type: 'point_spend', intensity: 1.4 },
      { type: 'card_discard', combo: 1, intensity: 0.85 }
    ];

    audio.playEvents(allEvents);
    expect(createdOscillators.length).toBeGreaterThanOrEqual(allEvents.length);
    expect(createdOscillators.every((o) => o.started && o.stopped)).toBe(true);

    // Specifically verify each of the 6 new types schedules oscillators
    const newTypes: AudioEvent[] = [
      { type: 'stance_swap', stanceId: 'shotgun' },
      { type: 'backstab_crit', intensity: 1 },
      { type: 'summon_revive', intensity: 1 },
      { type: 'card_growth', intensity: 1 },
      { type: 'point_spend', intensity: 1 },
      { type: 'card_discard', intensity: 0.85 }
    ];
    for (const ev of newTypes) {
      const before = createdOscillators.length;
      audio.playEvents([ev]);
      expect(createdOscillators.length).toBeGreaterThan(before);
    }
  });

  it('recycles fixed-size sub-archetype tactile pools deterministically and clears on reset', () => {
    const ctrl = new TactileFeedbackController();
    const stances: WeaponStanceId[] = [
      'shotgun',
      'railgun',
      'gatling',
      'sniper',
      'plasma_cannon',
      'blade_gun',
      'ricochet_carbine',
      'mortar'
    ];

    for (let i = 0; i < 20; i++) {
      ctrl.recordStanceSwap(100 + i, 200, stances[i % stances.length]);
      ctrl.recordBackstabCrit(250 + i, 220, i * 0.3, 48);
      ctrl.recordSummonRevive(100, 200, 180 + i, 240, 2);
      ctrl.recordCardGrowth(100, 200, 2);
      ctrl.recordPointSpend(100, 200, 4);
      ctrl.recordCardDiscard(100, 200);
    }

    // Pool sizes stay strictly bounded (no dynamic allocation growth)
    expect(ctrl.stancePulses.length).toBe(6);
    expect(ctrl.ambushSlashes.length).toBe(10);
    expect(ctrl.reviveBeams.length).toBe(12);
    expect(ctrl.growthPulses.length).toBe(8);
    expect(ctrl.pointDischarges.length).toBe(8);

    expect(ctrl.stancePulses.every((p) => p.active)).toBe(true);
    expect(ctrl.ambushSlashes.every((s) => s.active)).toBe(true);
    expect(ctrl.reviveBeams.every((b) => b.active)).toBe(true);
    expect(ctrl.growthPulses.every((g) => g.active)).toBe(true);
    expect(ctrl.pointDischarges.every((d) => d.active)).toBe(true);

    // Stepping past maxAge deactivates all pooled slots
    for (let i = 0; i < 30; i++) {
      ctrl.step(0.05);
    }
    expect(ctrl.stancePulses.some((p) => p.active)).toBe(false);
    expect(ctrl.ambushSlashes.some((s) => s.active)).toBe(false);
    expect(ctrl.reviveBeams.some((b) => b.active)).toBe(false);
    expect(ctrl.growthPulses.some((g) => g.active)).toBe(false);
    expect(ctrl.pointDischarges.some((d) => d.active)).toBe(false);

    // Reset clears active slots and scalar timers immediately
    ctrl.recordStanceSwap(100, 200, 'sniper');
    ctrl.recordBackstabCrit(200, 200, 0);
    ctrl.recordSummonRevive(100, 200, 150, 210);
    ctrl.recordCardGrowth(100, 200, 1);
    ctrl.recordPointSpend(100, 200, 3);
    expect(ctrl.stanceSwapFlashSec).toBeGreaterThan(0);
    expect(ctrl.growthPulseTimer).toBeGreaterThan(0);
    expect(ctrl.pointDischargeTimer).toBeGreaterThan(0);
    expect(ctrl.backstabFlashSec).toBeGreaterThan(0);

    ctrl.reset();
    expect(ctrl.stanceSwapFlashSec).toBe(0);
    expect(ctrl.growthPulseTimer).toBe(0);
    expect(ctrl.pointDischargeTimer).toBe(0);
    expect(ctrl.backstabFlashSec).toBe(0);
    expect(ctrl.stancePulses.some((p) => p.active)).toBe(false);
    expect(ctrl.ambushSlashes.some((s) => s.active)).toBe(false);
    expect(ctrl.reviveBeams.some((b) => b.active)).toBe(false);
    expect(ctrl.growthPulses.some((g) => g.active)).toBe(false);
    expect(ctrl.pointDischarges.some((d) => d.active)).toBe(false);
  });

  it('emits dedicated audio and pooled tactile cues from GameEngine sub-archetype triggers', () => {
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'barrage');
    engine.player.energy = engine.player.maxEnergy;

    // 1. setWeaponStance -> stance_swap + stancePulses
    engine.drainAudioEvents();
    engine.deck.hand = [createCardInstance('weapon_railgun_stance')];
    expect(engine.playHandCard(0)).toBe(true);
    let audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'stance_swap' && e.stanceId === 'railgun')).toBe(true);
    expect(engine.tactile.stancePulses.some((p) => p.active && p.stanceId === 'railgun')).toBe(true);

    // 2. backstab action + triggeredBackstab -> backstab_crit + ambushSlashes
    engine.drainAudioEvents();
    engine.player.energy = engine.player.maxEnergy;
    engine.enemies.push({
      id: 'backstab_dummy',
      defId: 'sentry',
      name: 'Backstab Dummy',
      role: 'ranged',
      x: engine.player.x + 120,
      y: engine.player.y,
      vx: 60,
      vy: 0,
      radius: 18,
      hp: 500,
      maxHp: 500,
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
      facingAngle: 0,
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
    const target = engine.enemies[engine.enemies.length - 1];
    engine.player.aimX = target.x;
    engine.player.aimY = target.y;
    engine.deck.hand = [createCardInstance('flank_blink_behind')];
    expect(engine.playHandCard(0)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'backstab_crit')).toBe(true);
    expect(engine.tactile.ambushSlashes.some((s) => s.active)).toBe(true);

    // 3. resolveReviveSummon -> summon_revive + reviveBeams
    engine.drainAudioEvents();
    engine.player.energy = engine.player.maxEnergy;
    engine.summonGraveyard.push({
      summonType: 'drone',
      spriteId: 'summon_drone',
      damageMul: 1,
      fireInterval: 0.6,
      maxHp: 40,
      maxTtl: 10,
      inheritMods: true,
      x: 320,
      y: 260,
      fallenAtSec: 1,
      reason: 'expired'
    });
    engine.deck.hand = [createCardInstance('revive_necro_rebuild')];
    expect(engine.playHandCard(0)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'summon_revive')).toBe(true);
    expect(engine.tactile.reviveBeams.some((b) => b.active)).toBe(true);

    // 4. fx.cardGrowth -> card_growth + growthPulses
    engine.drainAudioEvents();
    engine.player.energy = engine.player.maxEnergy;
    engine.deck.hand = [createCardInstance('growth_ember_seed')];
    expect(engine.playHandCard(0)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'card_growth')).toBe(true);
    expect(engine.tactile.growthPulses.some((g) => g.active)).toBe(true);

    // 5. growHandCardsOnKill -> card_growth + growthPulses
    engine.tactile.reset();
    engine.drainAudioEvents();
    engine.deck.hand = [createCardInstance('growth_kill_bloom')];
    engine.bus.emit('onKill', {
      enemyId: 'test_enemy',
      defId: 'sentry',
      x: 300,
      y: 250,
      isBoss: false
    });
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'card_growth')).toBe(true);
    expect(engine.tactile.growthPulses.some((g) => g.active)).toBe(true);

    // 6. fx.spendPoints -> point_spend + pointDischarges
    engine.tactile.reset();
    engine.drainAudioEvents();
    engine.player.energy = engine.player.maxEnergy;
    engine.player.verdictStacks = 5;
    engine.deck.hand = [createCardInstance('point_overcharge_surge')];
    expect(engine.playHandCard(0)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'point_spend')).toBe(true);
    expect(engine.tactile.pointDischarges.some((d) => d.active)).toBe(true);

    // 7. discardHandCard -> card_discard (not card_play)
    engine.drainAudioEvents();
    engine.deck.hand = [createCardInstance('fan_scatter'), createCardInstance('growth_ember_seed')];
    expect(engine.discardHandCard(0)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'card_discard')).toBe(true);
    expect(audio.some((e) => e.type === 'card_play')).toBe(false);

    // 8. swapHandSlots -> chamber_click
    engine.drainAudioEvents();
    engine.deck.hand = [createCardInstance('fan_scatter'), createCardInstance('growth_ember_seed')];
    expect(engine.swapHandSlots(0, 1)).toBe(true);
    audio = engine.drainAudioEvents();
    expect(audio.some((e) => e.type === 'chamber_click')).toBe(true);
  });

  it('renders stance reticle, graveyard wisps, and pooled sub-archetype cues with and without reducedMotion', () => {
    const engine = new GameEngine(777);
    engine.startRun('campaign', 'swarm');
    engine.player.energy = engine.player.maxEnergy;

    // Populate all sub-archetype visual states
    engine.summonGraveyard.push(
      {
        summonType: 'drone',
        spriteId: 'summon_drone',
        damageMul: 1,
        fireInterval: 0.6,
        maxHp: 40,
        maxTtl: 10,
        inheritMods: true,
        x: 300,
        y: 240,
        fallenAtSec: 1,
        reason: 'expired'
      },
      {
        summonType: 'turret',
        spriteId: 'summon_turret',
        damageMul: 1,
        fireInterval: 0.7,
        maxHp: 50,
        maxTtl: 10,
        inheritMods: true,
        x: 360,
        y: 280,
        fallenAtSec: 2,
        reason: 'destroyed'
      }
    );
    engine.deck.hand = [createCardInstance('weapon_shotgun_stance')];
    engine.playHandCard(0);
    engine.tactile.recordSummonRevive(engine.player.x, engine.player.y, engine.player.x + 60, engine.player.y - 30, 2);
    engine.tactile.recordCardGrowth(engine.player.x, engine.player.y, 2);
    engine.tactile.recordPointSpend(engine.player.x, engine.player.y, 4);
    engine.tactile.recordBackstabCrit(engine.player.x + 80, engine.player.y, 0.4, 48);

    const renderer = new CanvasRenderer();
    const normal = createMockCanvas2D();
    renderer.reducedMotion = false;
    expect(() => renderer.render(normal.ctx, engine)).not.toThrow();
    expect(normal.calls.length).toBeGreaterThan(20);

    const reduced = createMockCanvas2D();
    renderer.reducedMotion = true;
    expect(() => renderer.render(reduced.ctx, engine)).not.toThrow();
    expect(reduced.calls.length).toBeGreaterThan(20);
  });
});
