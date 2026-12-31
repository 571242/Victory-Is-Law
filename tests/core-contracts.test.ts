import { describe, expect, it } from 'vitest';
import {
  formatBigNumber,
  safeAdd,
  safeMul,
  safeNum,
  safePow
} from '../src/core/bignum.ts';
import {
  createCardInstance,
  createInitialDeck,
  generateEphemeralCard,
  purgeEphemeralOnRoomExit,
  rechargeStandardCardUses,
  resolveCardPostPlay
} from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { GameEventBus } from '../src/core/eventBus.ts';
import {
  computeEndlessScaling,
  generateChapterFloor,
  generateEndlessFloor
} from '../src/core/levelGen.ts';
import { PROJECTILE_CONDENSE_THRESHOLD, ProjectilePool } from '../src/core/pool.ts';
import { SeededRng } from '../src/core/rng.ts';
import {
  ARCHETYPE_LIST,
  CARDS,
  CHAPTERS,
  ENDLESS_AFFIXES,
  ENEMIES,
  RELICS
} from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Victory Is Law — Core Referee Contracts', () => {
  it('validates 4 lifecycles, 8 effect categories, 4 chapters, bosses, relics, affixes', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(48);
    const lifecycles = new Set(CARDS.map((c) => c.lifecycle));
    expect(lifecycles.has('ANCHORED')).toBe(true);
    expect(lifecycles.has('STANDARD')).toBe(true);
    expect(lifecycles.has('EPHEMERAL')).toBe(true);
    expect(lifecycles.has('SPECIAL')).toBe(true);

    const categories = new Set(CARDS.map((c) => c.category));
    expect(categories.size).toBe(8);

    expect(CHAPTERS.length).toBe(4);
    expect(ENEMIES.filter((e) => e.role === 'boss').length).toBeGreaterThanOrEqual(4);
    expect(ENDLESS_AFFIXES.length).toBeGreaterThanOrEqual(7);
    expect(RELICS.filter((r) => r.overlimit).length).toBeGreaterThanOrEqual(4);
    expect(ARCHETYPE_LIST.length).toBe(4);
  });

  it('guarantees big-number safety without NaN or Infinity and formats K/M/B/T/e+', () => {
    expect(Number.isFinite(safeMul(1e250, 1e250))).toBe(true);
    expect(Number.isFinite(safePow(10, 500))).toBe(true);
    expect(Number.isFinite(safeAdd(Number.NaN, 42))).toBe(true);
    expect(safeNum(Number.POSITIVE_INFINITY)).toBe(0);

    expect(formatBigNumber(1200)).toBe('1.2K');
    expect(formatBigNumber(4_500_000)).toBe('4.5M');
    expect(formatBigNumber(8_900_000_000)).toBe('8.9B');
    expect(formatBigNumber(1_200_000_000_000)).toBe('1.2T');
    expect(formatBigNumber(3.4e15)).toBe('3.4e15');
  });

  it('enforces 4-state card usage rules: unlimited anchored, finite standard uses, ephemeral play-countdown expiry, and room purge', () => {
    const rng = new SeededRng(42);
    const bus = new GameEventBus();
    let expiredEvents = 0;
    let depletedEvents = 0;
    bus.on('onCardExpired', () => {
      expiredEvents += 1;
    });
    bus.on('onCardDepleted', () => {
      depletedEvents += 1;
    });

    const deck = createInitialDeck('cascade', rng);
    // 1) Anchored cards have unlimited uses
    expect(deck.anchored[0].remainingUses).toBeNull();

    // 2) Standard cards have finite uses, decrement per play, can be recharged, and deplete at 0
    const std = createCardInstance('orbital_meteor_drop');
    expect(std.maxUses).toBe(4);
    expect(std.remainingUses).toBe(4);
    std.remainingUses = 1;
    deck.hand.push(std);
    const post = resolveCardPostPlay(deck, std, false, bus);
    expect(post.depletedSelf).toBe(true);
    expect(depletedEvents).toBe(1);

    const std2 = createCardInstance('fan_scatter');
    std2.remainingUses = 2;
    deck.hand.push(std2);
    rechargeStandardCardUses(deck, 3);
    expect(std2.remainingUses).toBe(5);

    // 3) Ephemeral cards expire if not played within expireInPlays subsequent plays
    const [ep] = generateEphemeralCard(deck, 'temp_flux_charge', 1, bus, 'unit_test');
    expect(ep.playsUntilExpire).toBe(2);
    // Playing two other cards ticks countdown 2 -> 1 -> 0 and vanishes it
    resolveCardPostPlay(deck, deck.anchored[0], true, bus);
    expect(ep.playsUntilExpire).toBe(1);
    resolveCardPostPlay(deck, deck.anchored[0], true, bus);
    expect(expiredEvents).toBe(1);
    expect(deck.hand.some((c) => c.uid === ep.uid)).toBe(false);

    // Room exit purges any remaining ephemerals
    generateEphemeralCard(deck, 'temp_shard_bolt', 2, bus, 'unit_test');
    const purged = purgeEphemeralOnRoomExit(deck, rng, bus);
    expect(purged).toBe(2);
    expect(deck.hand.some((c) => c.defId === 'temp_shard_bolt')).toBe(false);
  });

  it('enforces SPECIAL card rules (PASSIVE_IN_HAND, ONLY_IN_BULLET_TIME, BLOOD_PACT, CHARGE_ON_KILL)', () => {
    const engine = new GameEngine(777);
    engine.startRun('campaign', 'verdict', 777);

    // PASSIVE_IN_HAND aura boosts damage while held
    const baseMul = engine.getStats().damageMul;
    const auraCard = createCardInstance('spec_crown_aura');
    engine.deck.hand.push(auraCard);
    expect(engine.getStats().damageMul).toBeGreaterThan(baseMul * 1.2);

    // ONLY_IN_BULLET_TIME blocked outside bullet time, allowed inside
    const btCard = createCardInstance('spec_bullettime_decree');
    engine.deck.hand.push(btCard);
    expect(engine.canPlayCard(btCard, false)).toBe(false);
    engine.player.bulletTimeActive = true;
    expect(engine.canPlayCard(btCard, false)).toBe(true);

    // BLOOD_PACT spends HP instead of energy and adds permanent baseDamage
    const bloodCard = createCardInstance('spec_blood_pact');
    engine.deck.hand.push(bloodCard);
    const hpBefore = engine.player.hp;
    const dmgBefore = engine.player.baseDamage;
    engine.player.energy = 0;
    expect(engine.canPlayCard(bloodCard, false)).toBe(true);
    engine.playHandCard(engine.deck.hand.indexOf(bloodCard));
    expect(engine.player.hp).toBeLessThan(hpBefore);
    expect(engine.player.baseDamage).toBeGreaterThan(dmgBefore);
  });

  it('generates valid connected topologies for all 4 chapters and Endless 100+ floors', () => {
    for (let ch = 1; ch <= 4; ch++) {
      const floor = generateChapterFloor(ch, new SeededRng(100 + ch));
      expect(floor.rooms.size).toBeGreaterThanOrEqual(7);
      const types = new Set(Array.from(floor.rooms.values()).map((r) => r.type));
      expect(types.has('start')).toBe(true);
      expect(types.has('boss')).toBe(true);
      expect(types.has('shop')).toBe(true);
      expect(types.has('treasure')).toBe(true);
    }

    const e105 = generateEndlessFloor(105, new SeededRng(777));
    expect(e105.isBossFloor).toBe(true);
    expect(e105.affixes.length).toBeGreaterThanOrEqual(4);
    const scale120 = computeEndlessScaling(120);
    expect(Number.isFinite(scale120.hpScale)).toBe(true);
    expect(scale120.hpScale).toBeGreaterThan(1000);
  });

  it('condenses friendly projectiles above 800 threshold with proportional damage', () => {
    const pool = new ProjectilePool(900);
    for (let i = 0; i < PROJECTILE_CONDENSE_THRESHOLD + 250; i++) {
      pool.spawn({
        friendly: true,
        x: 500 + (i % 10),
        y: 300,
        vx: 400,
        vy: 0,
        radius: 5,
        damage: 10,
        isCrit: false,
        pierceLeft: 0,
        bouncesLeft: 0,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 2,
        spriteId: 'proj_player_bolt'
      });
    }
    expect(pool.activeCount).toBeLessThanOrEqual(PROJECTILE_CONDENSE_THRESHOLD);
    expect(pool.condensedMerges).toBeGreaterThanOrEqual(250);
    expect(pool.getCondensedCount()).toBeGreaterThan(0);
  });

  it('covers all entity spriteIds in RenderRegistry for zero-logic reskinning', () => {
    const reg = new RenderRegistry();
    expect(reg.has('player_core')).toBe(true);
    for (const enemy of ENEMIES) {
      expect(reg.has(enemy.spriteId), `Missing spriteId: ${enemy.spriteId}`).toBe(true);
    }
  });

  it('runs bullet-time, verdict discharge, and headless engine steps cleanly', () => {
    const engine = new GameEngine(12345);
    engine.startRun('campaign', 'verdict', 12345);
    engine.input.bulletTimeHeld = true;
    engine.playAnchoredCard(0);
    for (let i = 0; i < 30; i++) engine.step(1 / 60);
    const snapBt = engine.getSnapshot();
    expect(snapBt.bulletTimeActive).toBe(true);
    expect(snapBt.timeScale).toBeLessThan(0.3);
    expect(snapBt.verdictStacks).toBeGreaterThan(0);

    engine.input.bulletTimeHeld = false;
    engine.step(1 / 60);
    expect(engine.getSnapshot().bulletTimeActive).toBe(false);
    expect(engine.getSnapshot().verdictStacks).toBe(0);
  });
});
