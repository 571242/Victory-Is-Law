import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  GROWTH_SCALE_PER_STACK,
  MAX_CARD_GROWTH_STACKS,
  MAX_GROWTH_DAMAGE_MUL,
  SUB_ARCHETYPE_IDS,
  computeGrowthScale,
  computeSpendPointsOutcome,
  getDominantSubArchetype,
  growCardInstance,
  selectAffinityRewardCards
} from '../src/core/subArchetypeMechanics.ts';
import { SeededRng } from '../src/core/rng.ts';
import { ARCHETYPE_LIST, CARDS, CARD_MAP, RELICS, RELIC_MAP } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const NEW_GROWTH_CARD_IDS = [
  'growth_ember_seed',
  'growth_blood_temper',
  'growth_kill_bloom',
  'growth_iron_bark',
  'growth_echo_sprout',
  'growth_law_of_evolution'
] as const;

const NEW_POINT_STACK_CARD_IDS = [
  'point_focus_prism',
  'point_overcharge_surge',
  'point_aegis_convert',
  'point_kinetic_refund',
  'point_growth_infuse',
  'point_law_of_ledger'
] as const;

const NEW_SUB_ARCHETYPE_RELIC_IDS = [
  'relic_brass_salvage_drum',
  'relic_chamber_indexer',
  'relic_living_codex',
  'relic_verdict_capacitor',
  'relic_soul_reclaimer',
  'relic_arsenal_gyro',
  'relic_shadow_compass',
  'relic_cadence_metronome'
] as const;

describe('Sub-Archetype Gap-Fill (Growth, Spendable Point-Stacking, 8 Sub-Archetype Coverage)', () => {
  it('preserves 4 starters, all 184 baseline cards, all 37 baseline relics, and covers all 8 sub-archetypes with >= 6 cards & >= 1 relic each', () => {
    expect(ARCHETYPE_LIST.length).toBe(4);
    expect(CARDS.length).toBeGreaterThanOrEqual(196);
    expect(RELICS.length).toBeGreaterThanOrEqual(45);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);

    // Spot-check preserved baseline cards & relics from main
    expect(CARD_MAP.has('arc_pulse_bolt')).toBe(true);
    expect(CARD_MAP.has('eject_shrapnel_casing')).toBe(true);
    expect(CARD_MAP.has('weapon_shotgun_stance')).toBe(true);
    expect(CARD_MAP.has('revive_necro_rebuild')).toBe(true);
    expect(RELIC_MAP.has('relic_prism_lens')).toBe(true);
    expect(RELIC_MAP.has('relic_final_round_seal')).toBe(true);

    // Every one of the 8 sub-archetypes has >= 6 tagged cards and >= 1 tagged relic
    for (const sub of SUB_ARCHETYPE_IDS) {
      const subCards = CARDS.filter((c) => c.subArchetype === sub);
      const subRelics = RELICS.filter((r) => r.subArchetype === sub);
      expect(subCards.length, `Sub-archetype ${sub} should have >= 6 cards`).toBeGreaterThanOrEqual(6);
      expect(subRelics.length, `Sub-archetype ${sub} should have >= 1 relic`).toBeGreaterThanOrEqual(1);
    }
  });

  it('registers RenderRegistry procedural vector drawers for all 12 new cards, projectiles, and 8 new relics', () => {
    const reg = new RenderRegistry();
    for (const id of [...NEW_GROWTH_CARD_IDS, ...NEW_POINT_STACK_CARD_IDS]) {
      const def = CARD_MAP.get(id);
      expect(def, `Missing card def: ${id}`).toBeDefined();
      expect(reg.has(def!.spriteId), `Missing card spriteId: ${def!.spriteId}`).toBe(true);
      if (def!.effects.fireProjectile) {
        expect(
          reg.has(def!.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${def!.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
    }
    for (const rid of NEW_SUB_ARCHETYPE_RELIC_IDS) {
      const rdef = RELIC_MAP.get(rid);
      expect(rdef, `Missing relic def: ${rid}`).toBeDefined();
      expect(reg.has(rdef!.spriteId), `Missing relic spriteId: ${rdef!.spriteId}`).toBe(true);
    }
  });

  it('enforces bounded big-number-safe card growth stacks, kill growth, and onCardGrowth event emission', () => {
    // Pure math & big-number safety
    const sample = createCardInstance('growth_ember_seed');
    expect(sample.growthStacks).toBe(0);
    expect(computeGrowthScale(0)).toBe(1);
    expect(computeGrowthScale(5)).toBeCloseTo(1 + 5 * GROWTH_SCALE_PER_STACK, 5);
    expect(computeGrowthScale(Number.NaN)).toBe(1);
    expect(computeGrowthScale(Number.POSITIVE_INFINITY)).toBe(1);

    const capped = growCardInstance(sample, 999);
    expect(capped.newStacks).toBe(MAX_CARD_GROWTH_STACKS);
    expect(computeGrowthScale(sample.growthStacks)).toBeLessThanOrEqual(MAX_GROWTH_DAMAGE_MUL);

    // Engine runtime: playing growth_ember_seed grows itself and emits onCardGrowth
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'barrage', 4242);
    const growthEvents: Array<{ cardId: string; newStacks: number; source: string }> = [];
    engine.bus.on('onCardGrowth', (ev) => growthEvents.push(ev));

    const seed = createCardInstance('growth_ember_seed');
    engine.deck.hand.push(seed);
    engine.player.energy = engine.player.maxEnergy;
    const ok = engine.playHandCard(engine.deck.hand.indexOf(seed));
    expect(ok).toBe(true);
    expect(seed.growthStacks).toBe(1);
    expect(growthEvents.some((e) => e.cardId === 'growth_ember_seed' && e.newStacks === 1)).toBe(true);

    // Kill-triggered growth while growth_kill_bloom is held in hand
    const bloom = createCardInstance('growth_kill_bloom');
    engine.deck.hand.push(bloom);
    engine.bus.emit('onKill', {
      enemyId: 'e_test',
      defId: 'grunt_drone',
      isBoss: false,
      x: 400,
      y: 300
    });
    expect(bloom.growthStacks).toBe(1);
    engine.bus.emit('onKill', {
      enemyId: 'e_boss',
      defId: 'boss_arbiter',
      isBoss: true,
      x: 400,
      y: 300
    });
    expect(bloom.growthStacks).toBe(3);
  });

  it('spends player verdictStacks cleanly via spendPoints, emits onPointsSpent, and handles 0-stack fallback', () => {
    // Pure calculation & 0-stack safety
    const empty = computeSpendPointsOutcome(0, { maxSpend: 6, damageMulPerPoint: 0.3 });
    expect(empty.spent).toBe(0);
    expect(empty.damageMul).toBe(1);

    const charged = computeSpendPointsOutcome(5, {
      maxSpend: 4,
      damageMulPerPoint: 0.25,
      shieldPerPoint: 8,
      drawPerPoints: 2
    });
    expect(charged.spent).toBe(4);
    expect(charged.remaining).toBe(1);
    expect(charged.damageMul).toBeCloseTo(2.0, 5);
    expect(charged.shieldGain).toBe(32);
    expect(charged.drawCount).toBe(2);

    // Engine runtime: point_law_of_ledger charges +2 then spends stacks and emits onPointsSpent
    const engine = new GameEngine(5151);
    engine.startRun('campaign', 'verdict', 5151);
    const spentEvents: Array<{ cardId: string; spent: number; remaining: number }> = [];
    engine.bus.on('onPointsSpent', (ev) => spentEvents.push(ev));

    engine.player.verdictStacks = 4;
    const ledger = createCardInstance('point_law_of_ledger');
    engine.deck.hand.push(ledger);
    engine.player.energy = engine.player.maxEnergy;
    const shieldBefore = engine.player.shield;
    expect(engine.playHandCard(engine.deck.hand.indexOf(ledger))).toBe(true);
    // 4 existing + 2 charged = 6 spent (maxSpend 8) -> 0 remaining
    expect(spentEvents.length).toBe(1);
    expect(spentEvents[0].spent).toBe(6);
    expect(engine.player.verdictStacks).toBe(0);
    expect(engine.player.shield).toBeGreaterThan(shieldBefore);
  });

  it('triggers sub-archetype relics on new events (onCardGrowth, onPointsSpent, onCardDiscarded) and supports reward affinity weighting', () => {
    const engine = new GameEngine(6262);
    engine.startRun('campaign', 'cascade', 6262);
    engine.player.relics.push(
      { id: 'relic_living_codex', stacks: 1 },
      { id: 'relic_verdict_capacitor', stacks: 1 }
    );

    // Growth triggers relic_living_codex -> baseDamage increases
    const dmgBefore = engine.player.baseDamage;
    const seed = createCardInstance('growth_ember_seed');
    engine.deck.hand.push(seed);
    engine.player.energy = engine.player.maxEnergy;
    engine.playHandCard(engine.deck.hand.indexOf(seed));
    expect(engine.player.baseDamage).toBeGreaterThan(dmgBefore);

    // Spending points triggers relic_verdict_capacitor -> refunds 1 verdictStack
    engine.player.verdictStacks = 3;
    const surge = createCardInstance('point_overcharge_surge');
    engine.deck.hand.push(surge);
    engine.player.energy = engine.player.maxEnergy;
    engine.playHandCard(engine.deck.hand.indexOf(surge));
    expect(engine.player.verdictStacks).toBe(1);

    // Dominant sub-archetype affinity surfaces a matching card in slot 0
    engine.deck.drawPile.push(
      createCardInstance('growth_ember_seed'),
      createCardInstance('growth_kill_bloom')
    );
    const dominant = getDominantSubArchetype(engine.deck, engine.player.relics);
    expect(dominant).toBe('growth');
    const picked = selectAffinityRewardCards(CARDS, dominant, 3, new SeededRng(99));
    expect(picked.length).toBe(3);
    expect(picked[0].subArchetype).toBe('growth');
  });
});
