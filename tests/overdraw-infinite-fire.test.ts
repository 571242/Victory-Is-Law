import { describe, expect, it } from 'vitest';
import {
  createCardInstance,
  createInitialDeck,
  drawCards,
  generateEphemeralCard
} from '../src/core/cards.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { GameEventBus } from '../src/core/eventBus.ts';
import { SeededRng } from '../src/core/rng.ts';
import { CORE_RELIC_TRIGGER_EVENTS } from '../src/core/triggers.ts';
import { CARDS } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const NEW_OVERDRAW_CARD_IDS = [
  'temp_volatile_ember',
  'overdraw_spark_conduit',
  'overdraw_arc_capacitor',
  'overdraw_shrapnel_shell',
  'overdraw_magazine_surge',
  'overdraw_hex_canister',
  'overdraw_volatile_payload',
  'overdraw_rapid_feeder',
  'overdraw_chain_detonator',
  'overdraw_storm_core',
  'spec_overdraw_singularity',
  'law_infinite_overdrive'
] as const;

describe('Overdraw Pipeline, On-Hit Generation, and Volatile Payload Cards', () => {
  it('registers onCardOverdraw in CORE_RELIC_TRIGGER_EVENTS and emits it from drawCards and generateEphemeralCard at hand cap 7', () => {
    expect(CORE_RELIC_TRIGGER_EVENTS).toContain('onCardOverdraw');

    const rng = new SeededRng(101);
    const bus = new GameEventBus();
    const events: Array<{ cardId: string; source: string; count: number }> = [];
    bus.on('onCardOverdraw', (payload) => {
      events.push({ cardId: payload.cardId, source: payload.source, count: payload.count });
    });

    const deck = createInitialDeck('cascade', rng);
    // Fill hand to maxHandSize (7) with standard cards
    while (deck.hand.length < deck.maxHandSize) {
      deck.hand.push(createCardInstance('fan_scatter'));
    }
    expect(deck.hand.length).toBe(7);

    // 1) drawCards overflow emits onCardOverdraw and records overdrawCount
    deck.drawPile.push(createCardInstance('overdraw_storm_core'));
    const drawn = drawCards(deck, 1, rng, bus);
    expect(drawn.length).toBe(0);
    expect(deck.overdrawCount).toBe(1);
    expect(events.length).toBe(1);
    expect(events[0]).toEqual({
      cardId: 'overdraw_storm_core',
      source: 'draw',
      count: 1
    });

    // 2) generateEphemeralCard overflow emits onCardOverdraw even when all 7 hand slots are non-ephemeral
    generateEphemeralCard(deck, 'temp_volatile_ember', 2, bus, 'unit_overflow');
    expect(deck.overdrawCount).toBe(3);
    expect(events.length).toBe(3);
    expect(events[1].cardId).toBe('temp_volatile_ember');
    expect(events[1].source).toBe('unit_overflow');
    expect(events[2].count).toBe(3);
  });

  it('triggers onHitGenerate on friendly projectile hits and enforces 2/frame and 6/sec hard caps', () => {
    const engine = new GameEngine(2027);
    engine.startRun('campaign', 'cascade', 2027);

    // Activate a 100%-chance onHitGenerate buff with 0 cooldown so we can test raw rate caps
    engine.player.activeBuffs.push({
      spec: {
        durationSec: 10,
        onHitGenerate: {
          cardId: 'temp_volatile_ember',
          chance: 1,
          count: 1,
          cooldownSec: 0
        }
      },
      remaining: 10
    });

    let generatedEvents = 0;
    engine.bus.on('onCardGenerated', ({ source }) => {
      if (source === 'on_hit_generate') generatedEvents += 1;
    });

    // Emit 10 friendly hits in a single frame -> hard cap is 2 per frame
    for (let i = 0; i < 10; i++) {
      engine.bus.emit('onProjectileHit', {
        enemyId: 'e_dummy',
        damage: 10,
        isCrit: false,
        friendly: true,
        x: 600,
        y: 330,
        fromOverdraw: false
      });
    }
    expect(generatedEvents).toBe(2);

    // Overdraw-tagged hits must NEVER trigger onHitGenerate
    engine.step(1 / 60);
    engine.bus.emit('onProjectileHit', {
      enemyId: 'e_dummy',
      damage: 10,
      isCrit: false,
      friendly: true,
      x: 600,
      y: 330,
      fromOverdraw: true
    });
    expect(generatedEvents).toBe(2);

    // Across 5 more frames inside the same 1-second window, total must not exceed 6/sec
    for (let f = 0; f < 5; f++) {
      engine.step(1 / 60);
      for (let i = 0; i < 4; i++) {
        engine.bus.emit('onProjectileHit', {
          enemyId: 'e_dummy',
          damage: 10,
          isCrit: false,
          friendly: true,
          x: 600,
          y: 330,
          fromOverdraw: false
        });
      }
    }
    expect(generatedEvents).toBe(6);
  });

  it('executes custom onOverdrawEffects and damages active enemies with finite damage', () => {
    const engine = new GameEngine(3033);
    engine.startRun('campaign', 'cascade', 3033);

    const enemy = spawnEnemyEntity(
      'vector_grunt',
      engine.player.x + 120,
      engine.player.y,
      4,
      1,
      1,
      [],
      new SeededRng(33)
    );
    engine.enemies.push(enemy);
    const hpBefore = enemy.hp;

    // Fill hand to 7
    while (engine.deck.hand.length < engine.deck.maxHandSize) {
      engine.deck.hand.push(createCardInstance('fan_scatter'));
    }

    // Place volatile chain-lightning payload on top of drawPile and draw to force overdraw
    engine.deck.drawPile.push(createCardInstance('overdraw_arc_capacitor'));
    drawCards(engine.deck, 1, engine.rng, engine.bus);

    expect(engine.stats.cardsOverdrawn).toBe(1);
    expect(enemy.hp).toBeLessThan(hpBefore);
    expect(Number.isFinite(enemy.hp)).toBe(true);
    expect(Number.isNaN(enemy.hp)).toBe(false);

    const snap = engine.getSnapshot();
    expect(snap.cardsOverdrawn).toBe(1);
    expect(snap.overdrawFlashActive).toBe(true);
  });

  it('triggers default volatile homing explosion fallback when volatileOverdrawDamageMul > 0', () => {
    const engine = new GameEngine(4044);
    engine.startRun('campaign', 'barrage', 4044);

    const enemy = spawnEnemyEntity(
      'vector_grunt',
      engine.player.x + 160,
      engine.player.y,
      6,
      1,
      1,
      [],
      new SeededRng(44)
    );
    engine.enemies.push(enemy);
    const hpBefore = enemy.hp;

    engine.player.activeBuffs.push({
      spec: {
        durationSec: 8,
        volatileOverdrawDamageMul: 1.5
      },
      remaining: 8
    });

    while (engine.deck.hand.length < engine.deck.maxHandSize) {
      engine.deck.hand.push(createCardInstance('fan_scatter'));
    }

    // Overdraw a card WITHOUT custom onOverdrawEffects -> should spawn default homing volatile projectile
    const projBefore = engine.projectiles.activeCount;
    generateEphemeralCard(engine.deck, 'temp_shard_bolt', 1, engine.bus, 'fallback_test');
    expect(engine.stats.cardsOverdrawn).toBe(1);
    expect(engine.projectiles.activeCount).toBeGreaterThan(projBefore);

    const spawned = engine.projectiles.activeItems.find(
      (p) => p.active && p.spriteId === 'proj_overdraw_blast'
    );
    expect(spawned).toBeDefined();
    expect(spawned?.fromOverdraw).toBe(true);
    expect(Number.isFinite(spawned?.damage)).toBe(true);

    // Step simulation so the homing projectile hits the enemy
    for (let i = 0; i < 30; i++) {
      engine.step(1 / 60);
    }
    expect(enemy.hp).toBeLessThan(hpBefore);
    expect(Number.isFinite(enemy.hp)).toBe(true);
  });

  it('enforces overdraw detonation caps (2/frame, 8/sec) and prevents infinite recursion', () => {
    const engine = new GameEngine(5055);
    engine.startRun('campaign', 'cascade', 5055);

    const enemy = spawnEnemyEntity(
      'vector_grunt',
      engine.player.x + 180,
      engine.player.y,
      50,
      1,
      1,
      [],
      new SeededRng(55)
    );
    engine.enemies.push(enemy);

    engine.player.activeBuffs.push({
      spec: {
        durationSec: 10,
        volatileOverdrawDamageMul: 1.2,
        onHitGenerate: {
          cardId: 'temp_volatile_ember',
          chance: 1,
          count: 1,
          cooldownSec: 0
        }
      },
      remaining: 10
    });

    while (engine.deck.hand.length < engine.deck.maxHandSize) {
      engine.deck.hand.push(createCardInstance('fan_scatter'));
    }

    // Burst 10 overdraws in 1 frame -> at most 2 detonations (each temp_volatile_ember fires 2 proj => max 4 proj)
    generateEphemeralCard(engine.deck, 'temp_volatile_ember', 10, engine.bus, 'burst_cap_test');
    const overdrawProjsFrame1 = engine.projectiles.activeItems.filter(
      (p) => p.active && p.fromOverdraw
    ).length;
    expect(overdrawProjsFrame1).toBeLessThanOrEqual(4);

    // Burst across 6 more frames inside 1 second -> total detonations capped at 8/sec (<= 16 projs)
    for (let f = 0; f < 6; f++) {
      engine.step(1 / 60);
      generateEphemeralCard(engine.deck, 'temp_volatile_ember', 5, engine.bus, 'burst_cap_test');
    }
    const totalOverdrawProjs = engine.projectiles.activeItems.filter(
      (p) => p.active && p.fromOverdraw
    ).length;
    expect(totalOverdrawProjs).toBeLessThanOrEqual(16);
    expect(Number.isFinite(enemy.hp)).toBe(true);
    expect(Number.isFinite(engine.player.hp)).toBe(true);
  });

  it('preserves all existing cards plus 12 new synergy cards and registers every new spriteId in RenderRegistry', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(98);

    const reg = new RenderRegistry();
    expect(reg.has('proj_overdraw_blast')).toBe(true);
    expect(reg.has('proj_overdraw_shrapnel')).toBe(true);

    for (const id of NEW_OVERDRAW_CARD_IDS) {
      const def = CARDS.find((c) => c.id === id);
      expect(def, `Missing new card: ${id}`).toBeDefined();
      expect(reg.has(def!.spriteId), `Missing card spriteId in RenderRegistry: ${def!.spriteId}`).toBe(
        true
      );
      if (def!.effects.fireProjectile) {
        expect(
          reg.has(def!.effects.fireProjectile.spriteId),
          `Missing effect projectile spriteId: ${def!.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (def!.onOverdrawEffects?.fireProjectile) {
        expect(
          reg.has(def!.onOverdrawEffects.fireProjectile.spriteId),
          `Missing overdraw projectile spriteId: ${def!.onOverdrawEffects.fireProjectile.spriteId}`
        ).toBe(true);
      }
    }
  });
});
