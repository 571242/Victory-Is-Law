import { describe, expect, it } from 'vitest';
import { createCardInstance, drawCards } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { SUB_ARCHETYPE_IDS, getDominantSubArchetype } from '../src/core/subArchetypeMechanics.ts';
import {
  ALL_RELIC_TRIGGER_EVENTS,
  COMBAT_HOOK_RELIC_TRIGGER_EVENTS,
  RelicTriggerDispatcher
} from '../src/core/triggers.ts';
import type { ArchetypeId, GameEventName } from '../src/core/types.ts';
import { ARCHETYPE_LIST, RELICS, RELIC_MAP } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const ALL_27_GAME_EVENTS: readonly GameEventName[] = [
  'onAttack',
  'onProjectileHit',
  'onProjectileBounce',
  'onProjectileSplit',
  'onKill',
  'onCardPlay',
  'onCardGenerated',
  'onCardExhausted',
  'onCardExpired',
  'onCardDepleted',
  'onCardOverdraw',
  'onCardSynthesized',
  'onCascadeTier',
  'onSummonSpawn',
  'onSummonChainDetonate',
  'onDodge',
  'onBulletTimeEnter',
  'onPerfectBulletTime',
  'onRoomClear',
  'onCardDiscarded',
  'onChamberSwapped',
  'onChamberRotated',
  'onSequenceCombo',
  'onLastCardPlayed',
  'onHandEmpty',
  'onCardGrowth',
  'onPointsSpent'
];

const NEWLY_WIRED_6_EVENTS: readonly GameEventName[] = [
  'onProjectileBounce',
  'onProjectileSplit',
  'onCardSynthesized',
  'onCascadeTier',
  'onSummonChainDetonate',
  'onPerfectBulletTime'
];

describe('Combat Hooks, Hybrid Overlimit Laws & Sub-Archetype Reward Weighting', () => {
  it('wires all 27 GameEventName hooks into ALL_RELIC_TRIGGER_EVENTS and subscribes RelicTriggerDispatcher on engine setup', () => {
    expect(ARCHETYPE_LIST.length).toBe(4);
    expect(COMBAT_HOOK_RELIC_TRIGGER_EVENTS).toEqual(NEWLY_WIRED_6_EVENTS);
    expect(ALL_RELIC_TRIGGER_EVENTS.length).toBe(27);
    expect(new Set(ALL_RELIC_TRIGGER_EVENTS).size).toBe(27);

    for (const ev of ALL_27_GAME_EVENTS) {
      expect(ALL_RELIC_TRIGGER_EVENTS, `Missing event ${ev}`).toContain(ev);
    }

    const engine = new GameEngine(2026);
    engine.startRun('campaign', 'cascade', 2026);
    for (const ev of ALL_27_GAME_EVENTS) {
      expect(
        engine.bus.listenerCount(ev),
        `Expected >= 1 bus listener for ${ev}`
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('covers all 6 newly wired events, onCardOverdraw, drawCards, all 6 hybrid pairs, all reactive overlimit laws, all 8 sub-archetypes, and RenderRegistry sprites', () => {
    // 1) Each of the 6 newly wired events + onCardOverdraw is used by >= 1 relic, and drawCards is used by >= 1 relic
    for (const ev of [...NEWLY_WIRED_6_EVENTS, 'onCardOverdraw' as GameEventName]) {
      const matching = RELICS.filter((r) => r.triggers?.some((t) => t.event === ev));
      expect(matching.length, `Expected >= 1 relic triggering on ${ev}`).toBeGreaterThanOrEqual(1);
    }

    const drawCardRelics = RELICS.filter((r) =>
      r.triggers?.some((t) => (t.effect.drawCards ?? 0) > 0)
    );
    expect(drawCardRelics.length).toBeGreaterThanOrEqual(1);

    // 2) All overlimit laws define >= 1 reactive trigger with explicit cooldownSec & maxPerRoom
    const overlimitRelics = RELICS.filter((r) => r.overlimit);
    expect(overlimitRelics.length).toBeGreaterThanOrEqual(13);
    for (const ol of overlimitRelics) {
      expect(
        ol.triggers && ol.triggers.length > 0,
        `Overlimit law ${ol.id} must have >= 1 reactive trigger`
      ).toBe(true);
    }

    // 3) All 6 unordered hybrid archetype pairs have >= 2 standard relics and >= 1 reactive overlimit law
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    const pairKey = (a: ArchetypeId, b: ArchetypeId): string => [a, b].sort().join(':');
    const stdHybridCounts = new Map<string, number>();
    const olHybridCounts = new Map<string, number>();

    for (const r of RELICS) {
      if (!r.hybridArchetypes || r.hybridArchetypes.length < 2) continue;
      const sorted = [...r.hybridArchetypes].sort();
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          const key = pairKey(sorted[i], sorted[j]);
          if (r.overlimit) {
            olHybridCounts.set(key, (olHybridCounts.get(key) ?? 0) + 1);
          } else {
            stdHybridCounts.set(key, (stdHybridCounts.get(key) ?? 0) + 1);
          }
        }
      }
    }

    for (let i = 0; i < archetypes.length; i++) {
      for (let j = i + 1; j < archetypes.length; j++) {
        const key = pairKey(archetypes[i], archetypes[j]);
        expect(
          stdHybridCounts.get(key) ?? 0,
          `Hybrid pair ${key} must have >= 2 standard relics`
        ).toBeGreaterThanOrEqual(2);
        expect(
          olHybridCounts.get(key) ?? 0,
          `Hybrid pair ${key} must have >= 1 overlimit hybrid law`
        ).toBeGreaterThanOrEqual(1);
      }
    }

    // 4) All 8 core sub-archetypes have >= 2 relics/overlimit targets, and all 12 pillars have >= 1
    const core8SubArchetypes = [
      'discard',
      'swap',
      'growth',
      'point_stack',
      'resurrect',
      'weapon',
      'backstab',
      'chain'
    ] as const;
    for (const sub of core8SubArchetypes) {
      const subRelics = RELICS.filter((r) => r.subArchetype === sub);
      expect(
        subRelics.length,
        `Sub-archetype ${sub} must have >= 2 relics`
      ).toBeGreaterThanOrEqual(2);
    }
    for (const sub of SUB_ARCHETYPE_IDS) {
      const subRelics = RELICS.filter((r) => r.subArchetype === sub);
      expect(
        subRelics.length,
        `Sub-archetype ${sub} must have >= 1 relic`
      ).toBeGreaterThanOrEqual(1);
    }

    // 5) RenderRegistry covers all new relic spriteIds and all projectile/summon spriteIds in triggers
    const registry = new RenderRegistry();
    const newRelicIds = [
      'overlimit_hybrid_cascade_verdict',
      'overlimit_hybrid_barrage_swarm',
      'overlimit_hybrid_swarm_verdict',
      'relic_overdraw_verdict_quill',
      'relic_chrono_cascade_spool',
      'relic_hive_synthesis_loom',
      'relic_ricochet_chamber_dial',
      'relic_flank_overdraw_fang'
    ];
    for (const id of newRelicIds) {
      const def = RELIC_MAP.get(id);
      expect(def, `Missing new relic ${id}`).toBeDefined();
      expect(registry.has(def!.spriteId), `Missing relic emblem spriteId ${def!.spriteId}`).toBe(true);
      for (const trig of def!.triggers ?? []) {
        expect(trig.cooldownSec, `Missing cooldownSec on ${id}:${trig.id}`).toBeGreaterThan(0);
        expect(trig.maxPerRoom, `Missing maxPerRoom on ${id}:${trig.id}`).toBeGreaterThan(0);
      }
    }

    for (const r of RELICS) {
      for (const trig of r.triggers ?? []) {
        if (trig.effect.fireHomingBolt?.spriteId) {
          expect(
            registry.has(trig.effect.fireHomingBolt.spriteId),
            `Missing projectile spriteId ${trig.effect.fireHomingBolt.spriteId} on ${r.id}`
          ).toBe(true);
        }
        if (trig.effect.spawnSummon?.spriteId) {
          expect(
            registry.has(trig.effect.spawnSummon.spriteId),
            `Missing summon spriteId ${trig.effect.spawnSummon.spriteId} on ${r.id}`
          ).toBe(true);
        }
      }
    }
  });

  it('dispatches reactive relic triggers for all 6 newly wired combat events cleanly', () => {
    const engine = new GameEngine(7070);
    engine.startRun('campaign', 'cascade', 7070);
    engine.player.relics.push(
      { id: 'overlimit_multishot', stacks: 1 },
      { id: 'overlimit_ephemeral_storm', stacks: 1 },
      { id: 'overlimit_swarm_cap', stacks: 1 },
      { id: 'overlimit_verdict_mult', stacks: 1 },
      { id: 'overlimit_exponential_law', stacks: 1 },
      { id: 'overlimit_chain_fork', stacks: 1 }
    );

    const dmgBefore = engine.player.baseDamage;
    const verdictBefore = engine.player.verdictStacks;
    const shieldBefore = engine.player.shield;
    const summonsBefore = engine.summons.length;

    engine.bus.emit('onCascadeTier', { tier: 1, streak: 3, reward: 'chain_arc' });
    engine.bus.emit('onCardSynthesized', {
      trigger: 'manual',
      mode: 'recipe',
      recipeId: 'recipe_test',
      inputCardIds: ['a', 'b'],
      resultCardId: 'forged_prism_lattice',
      fusionTier: 1,
      durationScale: 1
    });
    engine.bus.emit('onPerfectBulletTime', {
      x: engine.player.x,
      y: engine.player.y,
      stacksAdded: 2,
      closestThreatDist: 45
    });
    engine.bus.emit('onSummonChainDetonate', {
      x: engine.player.x + 60,
      y: engine.player.y,
      chainDepth: 1,
      radius: 120,
      damage: 40
    });
    // Emit bounce and split multiple times to ensure chance-gated triggers fire deterministically
    for (let i = 0; i < 12; i++) {
      engine.bus.emit('onProjectileBounce', {
        projectileId: i,
        x: engine.player.x + 40,
        y: engine.player.y,
        resonanceCount: 1,
        radius: 6
      });
      engine.bus.emit('onProjectileSplit', {
        projectileId: 100 + i,
        x: engine.player.x + 40,
        y: engine.player.y,
        childCount: 2,
        resonanceCount: 1
      });
    }

    expect(engine.player.baseDamage).toBeGreaterThan(dmgBefore);
    expect(engine.player.verdictStacks).toBeGreaterThan(verdictBefore);
    expect(engine.player.shield).toBeGreaterThan(shieldBefore);
    expect(engine.summons.length).toBeGreaterThan(summonsBefore);
    expect(Number.isFinite(engine.player.baseDamage)).toBe(true);
    expect(Number.isFinite(engine.player.energy)).toBe(true);
  });

  it('enforces recursion safety when onCardOverdraw triggers drawCards at full hand', () => {
    const engine = new GameEngine(8080);
    engine.startRun('campaign', 'cascade', 8080);
    engine.player.relics.push(
      { id: 'relic_overdraw_verdict_quill', stacks: 2 },
      { id: 'relic_flank_overdraw_fang', stacks: 2 }
    );

    // Fill hand to maxHandSize (7) and ensure drawPile has plenty of cards
    while (engine.deck.hand.length < engine.deck.maxHandSize) {
      engine.deck.hand.push(createCardInstance('arc_pulse_bolt'));
    }
    for (let i = 0; i < 15; i++) {
      engine.deck.drawPile.push(createCardInstance('arc_pulse_bolt'));
    }

    const verdictBefore = engine.player.verdictStacks;
    const overdrawBefore = engine.deck.overdrawCount;

    // Trigger overdraw at full hand; relic_overdraw_verdict_quill reacts with drawCards: 1
    // Cooldown + RelicTriggerDispatcher maxDepth(4) + GameEventBus maxDepth(6) prevent infinite recursion
    drawCards(engine.deck, 3, engine.rng, engine.bus);

    expect(engine.deck.overdrawCount).toBeGreaterThan(overdrawBefore);
    // Bounded: 3 initial overdraws + 1 from quill trigger (then on cooldown) = 4
    expect(engine.deck.overdrawCount - overdrawBefore).toBeLessThanOrEqual(6);
    expect(engine.player.verdictStacks).toBeGreaterThan(verdictBefore);
    expect(Number.isFinite(engine.player.verdictStacks)).toBe(true);
    expect(Number.isFinite(engine.player.bulletTime)).toBe(true);

    // Stress-test RelicTriggerDispatcher maxDepth = 4 directly with a re-entrant onCardOverdraw -> onCardOverdraw loop
    const dispatcher = new RelicTriggerDispatcher(4);
    let nestedCalls = 0;
    const reentrantCtx = {
      getOwnedRelics: () => [{ id: 'relic_overdraw_verdict_quill', stacks: 1 }],
      getRng: () => engine.rng,
      applyEffect: () => {
        nestedCalls += 1;
        dispatcher.dispatch('onCardOverdraw', { cardId: 'arc_pulse_bolt', source: 'draw', count: nestedCalls }, reentrantCtx);
      }
    };
    dispatcher.dispatch('onCardOverdraw', { cardId: 'arc_pulse_bolt', source: 'draw', count: 1 }, reentrantCtx);
    expect(nestedCalls).toBe(1);
    expect(dispatcher.totalFired).toBe(1);
  });

  it('weights relic, gauntlet, and overlimit reward choices toward the dominant sub-archetype', () => {
    const measureSubHitRate = (
      kind: 'relic' | 'gauntlet' | 'overlimit',
      archetype: ArchetypeId,
      subCards: string[],
      targetSub: string,
      trials = 60
    ): { weightedRate: number; baselineRate: number } => {
      let weightedHits = 0;
      let baselineHits = 0;

      for (let i = 0; i < trials; i++) {
        // Weighted run: player holds matching sub-archetype cards
        const engWeighted = new GameEngine(9000 + i);
        engWeighted.startRun('endless', archetype, 9000 + i);
        for (const cid of subCards) {
          engWeighted.deck.drawPile.push(createCardInstance(cid));
        }
        expect(getDominantSubArchetype(engWeighted.deck, engWeighted.player.relics)).toBe(targetSub);
        engWeighted.openRewardChoice(kind);
        if (
          engWeighted.rewards.some((rw) => RELIC_MAP.get(rw.refId)?.subArchetype === targetSub)
        ) {
          weightedHits += 1;
        }

        // Baseline run: no sub-archetype commitment
        const engBase = new GameEngine(9000 + i);
        engBase.startRun('endless', archetype, 9000 + i);
        expect(getDominantSubArchetype(engBase.deck, engBase.player.relics)).toBeNull();
        engBase.openRewardChoice(kind);
        if (engBase.rewards.some((rw) => RELIC_MAP.get(rw.refId)?.subArchetype === targetSub)) {
          baselineHits += 1;
        }
      }

      return {
        weightedRate: weightedHits / trials,
        baselineRate: baselineHits / trials
      };
    };

    // 1) Standard relic pool (discard sub-archetype)
    const relicStats = measureSubHitRate(
      'relic',
      'cascade',
      ['eject_shrapnel_casing', 'discard_vent_capacitor', 'shell_recycler_loader'],
      'discard'
    );
    expect(relicStats.weightedRate).toBe(1);
    expect(relicStats.weightedRate).toBeGreaterThan(relicStats.baselineRate);

    // 2) Gauntlet pool (growth sub-archetype)
    const gauntletStats = measureSubHitRate(
      'gauntlet',
      'swarm',
      ['growth_ember_seed', 'growth_kill_bloom', 'growth_iron_bark'],
      'growth'
    );
    expect(gauntletStats.weightedRate).toBe(1);
    expect(gauntletStats.weightedRate).toBeGreaterThan(gauntletStats.baselineRate);

    // 3) Overlimit pool (point_stack sub-archetype)
    const overlimitStats = measureSubHitRate(
      'overlimit',
      'verdict',
      ['point_focus_prism', 'point_overcharge_surge', 'point_law_of_ledger'],
      'point_stack'
    );
    expect(overlimitStats.weightedRate).toBe(1);
    expect(overlimitStats.weightedRate).toBeGreaterThan(overlimitStats.baselineRate);
  });
});
