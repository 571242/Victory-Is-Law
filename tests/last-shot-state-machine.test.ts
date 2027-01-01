import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { LAST_SHOT_CONFIG, LastShotController } from '../src/core/lastShot.ts';
import { LAST_SHOT_RELIC_TRIGGER_EVENTS } from '../src/core/triggers.ts';
import { CARDS, CARD_MAP, RELICS, RELIC_MAP } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const NEW_12_CARD_IDS = [
  'quick_mag_dump',
  'fan_the_hammer',
  'cascade_vent_purge',
  'verdict_empty_sheath',
  'empty_chamber_protocol',
  'phantom_cylinder_loop',
  'hive_final_feeder',
  'barrage_last_breech',
  'temp_last_bullet',
  'temp_echo_final_round',
  'temp_swarm_final_sting',
  'spec_final_verdict_round'
] as const;

const NEW_3_RELIC_IDS = [
  'relic_last_chamber_drum',
  'relic_empty_mag_capacitor',
  'relic_final_round_seal'
] as const;

describe('Victory Is Law — Last-Shot State Machine, Event Hooks & 12 Loop Cards', () => {
  it('emits onCardPlay(handSizeAfter=0), onLastCardPlayed, and onHandEmpty BEFORE fallback 3-card refill runs', () => {
    const engine = new GameEngine(2027);
    engine.startRun('campaign', 'barrage', 2027);

    // Leave exactly 1 normal card in hand with no loop generator active
    const loneCard = createCardInstance('fan_scatter');
    engine.deck.hand = [loneCard];
    engine.player.energy = 5;

    const timeline: string[] = [];
    let observedHandSizeAfter = -1;
    let lastCardStreak = 0;

    engine.bus.on('onCardPlay', (p) => {
      observedHandSizeAfter = p.handSizeAfter;
      timeline.push(`onCardPlay:${p.cardId}:hand=${p.handSizeAfter}`);
    });
    engine.bus.on('onLastCardPlayed', (p) => {
      lastCardStreak = p.streak;
      timeline.push(`onLastCardPlayed:${p.cardId}:streak=${p.streak}:hand=${engine.deck.hand.length}`);
    });
    engine.bus.on('onHandEmpty', (p) => {
      timeline.push(`onHandEmpty:${p.lastCardId}:streak=${p.streak}:hand=${engine.deck.hand.length}`);
    });

    expect(engine.playHandCard(0)).toBe(true);
    expect(observedHandSizeAfter).toBe(0);
    expect(lastCardStreak).toBe(1);
    expect(engine.deck.hand.length).toBe(0);
    expect(engine.getSnapshot().lastShotStreak).toBe(1);

    expect(timeline).toEqual([
      'onCardPlay:fan_scatter:hand=0',
      'onLastCardPlayed:fan_scatter:streak=1:hand=0',
      'onHandEmpty:fan_scatter:streak=1:hand=0'
    ]);

    // Inside bounded grace window (0.35s): 1 frame does NOT refill yet
    engine.step(0.016);
    expect(engine.deck.hand.length).toBe(0);
    expect(engine.lastShot.emptyHandGraceActive).toBe(true);

    // Once grace window expires, fallback draws 3 cards and resets streak
    for (let i = 0; i < 25; i++) {
      engine.step(0.016);
    }
    expect(engine.deck.hand.length).toBe(3);
    expect(engine.lastShot.emptyHandGraceActive).toBe(false);
    expect(engine.getSnapshot().lastShotStreak).toBe(0);
  });

  it('chains at least 3 escalating final-round temporary cards, stops at room cap, and falls back to 3-card refill', () => {
    const engine = new GameEngine(8080);
    engine.startRun('campaign', 'barrage', 8080);
    engine.player.energy = 5;

    // Seed hand with a single self-looping temporary final bullet (keep deck cards in discard for refill)
    engine.deck.discardPile.push(...engine.deck.hand);
    engine.deck.hand = [createCardInstance('temp_last_bullet')];

    const shotMultipliers: number[] = [];
    engine.bus.on('onLastCardPlayed', (p) => {
      shotMultipliers.push(p.multiplier);
    });

    // Chain 4 consecutive final-round shots and verify damage/multiplier escalates
    for (let i = 0; i < 4; i++) {
      expect(engine.deck.hand.length).toBe(1);
      expect(engine.deck.hand[0].defId).toBe('temp_last_bullet');
      expect(engine.playHandCard(0)).toBe(true);
      expect(engine.getSnapshot().lastShotStreak).toBe(i + 1);
    }

    expect(shotMultipliers.length).toBe(4);
    expect(shotMultipliers[1]).toBeGreaterThan(shotMultipliers[0]);
    expect(shotMultipliers[2]).toBeGreaterThan(shotMultipliers[1]);
    expect(shotMultipliers[3]).toBeGreaterThan(shotMultipliers[2]);
    expect(Number.isFinite(shotMultipliers[3])).toBe(true);

    // Continue chaining until the per-room loop cap (12) stops loop generation cleanly
    let guard = 0;
    while (engine.deck.hand.length > 0 && guard < 30) {
      expect(engine.playHandCard(0)).toBe(true);
      guard++;
    }
    expect(engine.lastShot.roomLoopCount).toBe(LAST_SHOT_CONFIG.maxLoopsPerRoom);
    expect(engine.deck.hand.length).toBe(0);
    expect(engine.lastShot.emptyHandGraceActive).toBe(true);

    // Advance past the grace window -> fallback 3-card refill prevents soft-lock
    for (let i = 0; i < 25; i++) {
      engine.step(0.016);
    }
    expect(engine.deck.hand.length).toBe(3);
    expect(engine.getSnapshot().lastShotStreak).toBe(0);
  });

  it('executes HAND_DUMP (discard & auto_cast), empty-hand buff generators, and room exit reset cleanly', () => {
    const engine = new GameEngine(9090);
    engine.startRun('campaign', 'cascade', 9090);
    engine.player.energy = 5;

    // 1) Activate empty-hand generator buff (empty_chamber_protocol)
    const proto = createCardInstance('empty_chamber_protocol');
    engine.deck.hand = [proto];
    expect(engine.playHandCard(0)).toBe(true);
    // Playing proto emptied the hand AND activated the empty-hand buff -> generates temp_last_bullet
    expect(engine.deck.hand.length).toBe(1);
    expect(engine.deck.hand[0].defId).toBe('temp_last_bullet');

    // 2) HAND_DUMP discard mode empties remaining hand cards into discard/exhaust and triggers empty-hand loop
    const dumpCard = createCardInstance('quick_mag_dump');
    const filler1 = createCardInstance('fan_scatter');
    const filler2 = createCardInstance('ricochet_prism');
    engine.deck.hand = [dumpCard, filler1, filler2];
    const btBefore = engine.player.bulletTime;
    engine.player.bulletTime = 40;
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.player.bulletTime).toBeGreaterThan(40);
    expect(btBefore).toBeGreaterThan(0);
    // Empty hand triggered the active empty_chamber_protocol generator
    expect(engine.deck.hand.length).toBe(1);
    expect(engine.deck.hand[0].defId).toBe('temp_last_bullet');

    // 3) HAND_DUMP auto_cast mode casts other cards in hand without infinite recursion
    const fanHammer = createCardInstance('fan_the_hammer');
    const autoTarget = createCardInstance('fan_scatter');
    engine.deck.hand = [fanHammer, autoTarget];
    const playedBefore = engine.stats.cardsPlayed;
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.stats.cardsPlayed).toBeGreaterThanOrEqual(playedBefore + 2);
    expect(engine.lastShot.frameRecursionDepth).toBe(0);

    // 4) Entering another room resets LastShotController room state
    expect(engine.lastShot.roomLoopCount).toBeGreaterThan(0);
    const otherRoom = Array.from(engine.rooms.values()).find(
      (r) => r.id !== engine.currentRoom.id
    )!;
    engine.enterRoom(otherRoom.id, null);
    expect(engine.lastShot.lastShotStreak).toBe(0);
    expect(engine.lastShot.roomLoopCount).toBe(0);
    expect(engine.lastShot.emptyHandGraceActive).toBe(false);
  });

  it('wires onLastCardPlayed and onHandEmpty into declarative RelicTriggerDispatcher with cooldown & room caps', () => {
    const engine = new GameEngine(5555);
    engine.startRun('campaign', 'verdict', 5555);

    for (const ev of LAST_SHOT_RELIC_TRIGGER_EVENTS) {
      expect(engine.bus.listenerCount(ev)).toBeGreaterThanOrEqual(1);
    }

    engine.grantRelic('relic_last_chamber_drum');
    engine.grantRelic('relic_final_round_seal');
    engine.player.energy = 5;
    engine.player.shield = 0;

    // Play a lone card -> relic_final_round_seal triggers on onLastCardPlayed (+shield, +verdict),
    // relic_last_chamber_drum triggers on onHandEmpty (generates temp_last_bullet)
    engine.deck.hand = [createCardInstance('fan_scatter')];
    expect(engine.playHandCard(0)).toBe(true);

    expect(engine.player.shield).toBeGreaterThanOrEqual(8);
    expect(engine.deck.hand.some((c) => c.defId === 'temp_last_bullet')).toBe(true);
    expect(
      engine.relicTriggerDispatcher.getRoomTriggerCount(
        'relic_last_chamber_drum',
        'empty_hand_gen_last_bullet'
      )
    ).toBe(1);
    expect(
      engine.relicTriggerDispatcher.getRoomTriggerCount(
        'relic_final_round_seal',
        'last_card_verdict_shield'
      )
    ).toBe(1);
  });

  it('loads all 12 new cards and 3 new relics cleanly, keeps all 86 originals intact, and covers RenderRegistry', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(98);
    expect(RELICS.length).toBeGreaterThanOrEqual(37);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);

    const registry = new RenderRegistry();

    for (const id of NEW_12_CARD_IDS) {
      const def = CARD_MAP.get(id);
      expect(def, `Missing new card: ${id}`).toBeDefined();
      expect(
        registry.has(def!.spriteId),
        `Missing RenderRegistry entry for card spriteId: ${def!.spriteId}`
      ).toBe(true);
      if (def!.effects.fireProjectile) {
        expect(
          registry.has(def!.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${def!.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (def!.effects.spawnSummon) {
        expect(
          registry.has(def!.effects.spawnSummon.spriteId),
          `Missing summon spriteId: ${def!.effects.spawnSummon.spriteId}`
        ).toBe(true);
      }
    }

    for (const id of NEW_3_RELIC_IDS) {
      const def = RELIC_MAP.get(id);
      expect(def, `Missing new relic: ${id}`).toBeDefined();
      expect(
        registry.has(def!.spriteId),
        `Missing RenderRegistry entry for relic spriteId: ${def!.spriteId}`
      ).toBe(true);
      for (const trig of def!.triggers ?? []) {
        if (trig.effect.fireHomingBolt?.spriteId) {
          expect(registry.has(trig.effect.fireHomingBolt.spriteId)).toBe(true);
        }
      }
    }

    // Pure LastShotController bignum safety check
    const ctrl = new LastShotController(12, 12, 4);
    for (let i = 0; i < 50; i++) {
      const res = ctrl.recordLastCardPlayed();
      expect(Number.isFinite(res.multiplier)).toBe(true);
    }
    expect(ctrl.lastShotStreak).toBe(12);
    expect(Number.isFinite(ctrl.computeLastShotAmplifyMul(1.6, 0.28, 4.2))).toBe(true);
  });
});
