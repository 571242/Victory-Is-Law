import { describe, expect, it } from 'vitest';
import {
  createCardInstance,
  createInitialDeck,
  discardCard,
  generateEphemeralCard,
  rotateMagazine,
  swapMagazineSlots
} from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { GameEventBus } from '../src/core/eventBus.ts';
import { SeededRng } from '../src/core/rng.ts';
import { SequenceComboEngine } from '../src/core/sequenceCombo.ts';
import { CARDS, getCardDef } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const NEW_DISCARD_CARD_IDS = [
  'eject_shrapnel_casing',
  'discard_vent_capacitor',
  'shell_recycler_loader',
  'scrap_salvo_primer',
  'hot_brass_overload',
  'ejection_magnet_coil',
  'jettison_rail_slug',
  'law_of_spent_brass'
] as const;

const NEW_SWAP_CARD_IDS = [
  'tactical_slide_swap',
  'chamber_index_pulse',
  'parity_flip_barrel',
  'kinetic_rack_shift',
  'twin_chamber_sync',
  'revolver_spin_gambit',
  'breach_order_breaker',
  'law_of_chamber_order'
] as const;

const NEW_CHAIN_CARD_IDS = [
  'seq_spark_relay',
  'cadence_link_bolt',
  'triad_resonance_arc',
  'odd_chamber_amplifier',
  'even_chamber_stabilizer',
  'domino_tracer_round',
  'crescendo_rail_finale',
  'law_of_unbroken_cadence'
] as const;

describe('Victory Is Law — Sequence Combo Engine, Chamber Controls & 24 Synergy Cards', () => {
  it('preserves all 86 original cards and adds all 24 named discard, swap, and chain cards (110 total) with full RenderRegistry coverage', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(110);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);

    const allNewIds = [
      ...NEW_DISCARD_CARD_IDS,
      ...NEW_SWAP_CARD_IDS,
      ...NEW_CHAIN_CARD_IDS
    ];
    expect(allNewIds.length).toBe(24);

    const registry = new RenderRegistry();
    for (const id of allNewIds) {
      const def = getCardDef(id);
      expect(def.id).toBe(id);
      expect(def.recoilWeight).toBeGreaterThan(0);
      expect(
        registry.has(def.spriteId),
        `Missing card spriteId in RenderRegistry: ${def.spriteId}`
      ).toBe(true);
      if (def.effects.fireProjectile) {
        expect(
          registry.has(def.effects.fireProjectile.spriteId),
          `Missing projectile spriteId in RenderRegistry: ${def.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
    }

    const discardCards = CARDS.filter((c) => c.tags.includes('discard'));
    const swapCards = CARDS.filter((c) => c.tags.includes('swap'));
    const chainCards = CARDS.filter(
      (c) =>
        c.tags.includes('chain') ||
        c.tags.includes('sequence') ||
        c.id.includes('chain') ||
        c.effects.addBuffLaw?.autoChainNext === true ||
        c.effects.directStrike?.kind === 'chain_lightning'
    );

    expect(discardCards.length).toBeGreaterThanOrEqual(8);
    expect(swapCards.length).toBeGreaterThanOrEqual(8);
    expect(chainCards.length).toBeGreaterThanOrEqual(15);
  });

  it('implements discardCard, swapMagazineSlots, and rotateMagazine in cards.ts with typed GameEventBus events', () => {
    const rng = new SeededRng(101);
    const bus = new GameEventBus();
    const deck = createInitialDeck('barrage', rng);

    const discardEvents: Array<{ cardId: string; slotIndex: number; count: number; roomCount: number }> = [];
    const swapEvents: Array<{ indexA: number; indexB: number; cardAId: string; cardBId: string }> = [];
    const rotateEvents: Array<{ direction: 'left' | 'right'; newSlot0CardId: string }> = [];

    bus.on('onCardDiscarded', (p) => discardEvents.push(p));
    bus.on('onChamberSwapped', (p) => swapEvents.push(p));
    bus.on('onChamberRotated', (p) => rotateEvents.push(p));

    // Swap slots 0 and 1
    const orig0 = deck.hand[0].uid;
    const orig1 = deck.hand[1].uid;
    expect(swapMagazineSlots(deck, 0, 1, bus)).toBe(true);
    expect(deck.hand[0].uid).toBe(orig1);
    expect(deck.hand[1].uid).toBe(orig0);
    expect(swapEvents.length).toBe(1);
    // Out-of-bounds or same-index swap returns false
    expect(swapMagazineSlots(deck, 0, 0, bus)).toBe(false);
    expect(swapMagazineSlots(deck, -1, 1, bus)).toBe(false);
    expect(swapMagazineSlots(deck, 0, 99, bus)).toBe(false);

    // Rotate left and right
    const beforeRot = deck.hand.map((c) => c.uid);
    expect(rotateMagazine(deck, 'left', bus)).toBe(true);
    expect(deck.hand[0].uid).toBe(beforeRot[1]);
    expect(deck.hand[deck.hand.length - 1].uid).toBe(beforeRot[0]);
    expect(rotateMagazine(deck, 'right', bus)).toBe(true);
    expect(deck.hand.map((c) => c.uid)).toEqual(beforeRot);
    expect(rotateEvents.length).toBe(2);

    // Discard a standard card -> routes to discardPile and increments counters
    const discardedStd = discardCard(deck, 0, bus);
    expect(discardedStd).not.toBeNull();
    expect(deck.discardPile.some((c) => c.uid === discardedStd!.uid)).toBe(true);
    expect(deck.discardCount).toBe(1);
    expect(deck.roomDiscardCount).toBe(1);
    expect(discardEvents.length).toBe(1);

    // Discard an ephemeral card -> exhausts instead of entering discardPile
    const [ep] = generateEphemeralCard(deck, 'temp_shard_bolt', 1, bus, 'unit_test');
    const epIdx = deck.hand.findIndex((c) => c.uid === ep.uid);
    const exhaustBefore = deck.exhaustCount;
    const discardedEp = discardCard(deck, epIdx, bus);
    expect(discardedEp?.uid).toBe(ep.uid);
    expect(deck.exhaustCount).toBe(exhaustBefore + 1);
    expect(deck.discardPile.some((c) => c.uid === ep.uid)).toBe(false);
    expect(deck.discardCount).toBe(2);
    expect(deck.roomDiscardCount).toBe(2);
  });

  it('evaluates adjacent pairs, triplets (matching & distinct), next-bullet empowerment, and slot 0 / odd / even position bonuses', () => {
    const seq = new SequenceComboEngine(8);
    const attackCard = getCardDef('fan_scatter'); // ATTACK_MOD
    const strikeCard = getCardDef('triad_resonance_arc'); // DIRECT_STRIKE
    const tacticalCard = getCardDef('tactical_slide_swap'); // TACTICAL

    // Slot 0 first-bullet + even parity
    const r1 = seq.evaluateCardPlay(attackCard, 0, false);
    expect(r1.firstBulletTriggered).toBe(true);
    expect(r1.slotParity).toBe('even');
    expect(r1.pairTriggered).toBe(false);
    expect(r1.damageMul).toBeGreaterThan(1.0);
    expect(r1.critChanceAdd).toBeGreaterThan(0);

    // Adjacent pair: ATTACK_MOD -> DIRECT_STRIKE at odd slot 1
    const r2 = seq.evaluateCardPlay(strikeCard, 1, false);
    expect(r2.pairTriggered).toBe(true);
    expect(r2.slotParity).toBe('odd');
    expect(r2.tripletTriggered).toBe(false);
    expect(r2.comboLength).toBe(2);

    // Distinct-category triplet: ATTACK_MOD -> DIRECT_STRIKE -> TACTICAL
    const r3 = seq.evaluateCardPlay(tacticalCard, 2, false);
    expect(r3.tripletTriggered).toBe(true);
    expect(r3.tripletKind).toBe('distinct');
    expect(r3.comboLength).toBeGreaterThanOrEqual(4);

    // Next-bullet empowerment consumption (2 charges)
    seq.empowerNextBullet({ damageMul: 1.5, pierceAdd: 2, critChanceAdd: 0.2 }, 2);
    expect(seq.hasPendingEmpowerment()).toBe(true);
    const r4 = seq.evaluateCardPlay(attackCard, 0, false);
    expect(r4.empoweredConsumed).toBe(true);
    expect(r4.pierceAdd).toBeGreaterThanOrEqual(2);
    expect(seq.hasPendingEmpowerment()).toBe(true); // 1 charge remaining
    const r5 = seq.evaluateCardPlay(attackCard, 0, false);
    expect(r5.empoweredConsumed).toBe(true);
    expect(seq.hasPendingEmpowerment()).toBe(false); // exhausted

    // Matching-category triplet: 3 ATTACK_MOD in a row
    const r6 = seq.evaluateCardPlay(attackCard, 1, false);
    expect(r6.tripletTriggered).toBe(true);
    expect(r6.tripletKind).toBe('matching');

    // Bounded history buffer never exceeds maxHistory
    for (let i = 0; i < 20; i++) {
      seq.evaluateCardPlay(attackCard, 0, false);
    }
    expect(seq.getHistory().length).toBeLessThanOrEqual(8);
  });

  it('maintains big-number safety without NaN or Infinity under extreme combo lengths and discard counts', () => {
    const seq = new SequenceComboEngine(8);
    expect(Number.isFinite(seq.computeCascadeScaling(1e305))).toBe(true);
    expect(Number.isFinite(seq.computeCascadeScaling(Number.NaN))).toBe(true);
    expect(Number.isFinite(seq.computeCascadeScaling(Number.POSITIVE_INFINITY))).toBe(true);

    seq.empowerNextBullet({ damageMul: 1e300, critChanceAdd: Number.POSITIVE_INFINITY }, 1);
    const res = seq.evaluateCardPlay(getCardDef('crescendo_rail_finale'), 0, false);
    expect(Number.isFinite(res.damageMul)).toBe(true);
    expect(Number.isFinite(res.critChanceAdd)).toBe(true);
    expect(Number.isFinite(res.cascadeDamageMul)).toBe(true);
  });

  it('executes discard, swap, and chain synergy card hooks inside GameEngine while preserving COPY_LAST_PLAYED', () => {
    const engine = new GameEngine(202705);
    engine.startRun('campaign', 'cascade', 202705);
    engine.player.energy = 5;

    // 1) Discard synergy: jettison_rail_slug discarded from slot 0 fires piercing railbeam
    engine.deck.hand = [
      createCardInstance('jettison_rail_slug'),
      createCardInstance('discard_vent_capacitor'),
      createCardInstance('eject_shrapnel_casing'),
      createCardInstance('tactical_slide_swap')
    ];
    const projBefore = engine.projectiles.activeCount;
    expect(engine.discardHandCard(0)).toBe(true);
    expect(engine.projectiles.activeCount).toBeGreaterThan(projBefore);
    expect(engine.sequenceCombo.hasPendingEmpowerment()).toBe(true);

    // 2) Discard synergy: discard_vent_capacitor grants energy & bullet time
    engine.player.energy = 1;
    engine.player.bulletTime = 40;
    expect(engine.discardHandCard(0)).toBe(true);
    expect(engine.player.energy).toBeGreaterThan(1);
    expect(engine.player.bulletTime).toBeGreaterThan(40);

    // 3) Swap synergy: swapping breach_order_breaker into slot 0 sets 2s swap window
    engine.deck.hand = [
      createCardInstance('fan_scatter'),
      createCardInstance('breach_order_breaker'),
      createCardInstance('cadence_link_bolt')
    ];
    expect(engine.swapHandSlots(0, 1)).toBe(true);
    expect(engine.deck.hand[0].defId).toBe('breach_order_breaker');
    expect(engine.sequenceCombo.slot0SwappedTimer).toBeGreaterThan(0);

    // 4) Law of Spent Brass: every 3rd discard triggers free triplet cascade + empowers next 2 bullets
    engine.sequenceCombo.reset();
    engine.player.energy = 5;
    engine.deck.hand = [
      createCardInstance('law_of_spent_brass'),
      createCardInstance('fan_scatter'),
      createCardInstance('fan_scatter'),
      createCardInstance('fan_scatter')
    ];
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.sequenceCombo.lawOfSpentBrassTimer).toBeGreaterThan(0);
    const projBefore3rd = engine.projectiles.activeCount;
    engine.discardHandCard(0);
    engine.discardHandCard(0);
    engine.discardHandCard(0);
    expect(engine.projectiles.activeCount).toBeGreaterThan(projBefore3rd);
    expect(engine.sequenceCombo.getPendingEmpowerment().charges).toBeGreaterThanOrEqual(2);

    // 5) COPY_LAST_PLAYED compatibility preserved
    engine.player.energy = 5;
    const baseCard = createCardInstance('even_chamber_stabilizer');
    const copyCard = createCardInstance('spec_verdict_mirror_slash');
    engine.deck.hand = [baseCard, copyCard];
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.lastPlayedCardDefId).toBe('even_chamber_stabilizer');
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.lastPlayedCardDefId).toBe('even_chamber_stabilizer');
  });
});
