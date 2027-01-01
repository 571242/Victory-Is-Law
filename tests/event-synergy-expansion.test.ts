import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { CORE_RELIC_TRIGGER_EVENTS } from '../src/core/triggers.ts';
import type { ArchetypeId } from '../src/core/types.ts';
import { ARCHETYPE_LIST, CARDS, RELICS } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const ORIGINAL_18_RELIC_IDS = [
  'relic_prism_lens',
  'relic_splitter_core',
  'relic_perpetual_printer',
  'relic_chain_reactor',
  'relic_hive_crown',
  'relic_sync_link',
  'relic_chrono_heart',
  'relic_execution_gavel',
  'relic_aegis_frame',
  'relic_kinetic_capacitor',
  'relic_crit_prism',
  'relic_void_battery',
  'overlimit_multishot',
  'overlimit_ephemeral_storm',
  'overlimit_swarm_cap',
  'overlimit_verdict_mult',
  'overlimit_exponential_law',
  'overlimit_chain_fork'
];

describe('Victory Is Law — Event-Driven Relic & Card Synergy System', () => {
  it('expands cards.json to >=84 valid cards while keeping ARCHETYPE_LIST at 4 and covering RenderRegistry', () => {
    expect(ARCHETYPE_LIST.length).toBe(4);
    expect(CARDS.length).toBeGreaterThanOrEqual(84);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);

    const categories = new Set(CARDS.map((c) => c.category));
    expect(categories.size).toBe(8);
    expect(CARDS.filter((c) => c.category === 'CURSE_DEBUFF').length).toBeGreaterThanOrEqual(6);
    expect(CARDS.filter((c) => c.category === 'STAT_SURVIVE').length).toBeGreaterThanOrEqual(9);
    expect(CARDS.filter((c) => c.archetype === 'verdict').length).toBeGreaterThanOrEqual(18);

    const registry = new RenderRegistry();
    for (const c of CARDS) {
      const bundles = [c.effects, c.onDepleteEffects, c.onExpireEffects];
      for (const fx of bundles) {
        if (!fx) continue;
        if (fx.fireProjectile) {
          expect(
            registry.has(fx.fireProjectile.spriteId),
            `Missing projectile spriteId: ${fx.fireProjectile.spriteId} on card ${c.id}`
          ).toBe(true);
        }
        if (fx.spawnSummon) {
          expect(
            registry.has(fx.spawnSummon.spriteId),
            `Missing summon spriteId: ${fx.spawnSummon.spriteId} on card ${c.id}`
          ).toBe(true);
        }
      }
    }
  });

  it('expands relics.json to >=32 valid relics preserving all 18 originals and covering all 6 cross-archetype pairs', () => {
    expect(RELICS.length).toBeGreaterThanOrEqual(32);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);

    const relicIds = new Set(RELICS.map((r) => r.id));
    for (const origId of ORIGINAL_18_RELIC_IDS) {
      expect(relicIds.has(origId), `Missing original relic: ${origId}`).toBe(true);
    }

    const hybridRelics = RELICS.filter(
      (r) =>
        r.triggers &&
        r.triggers.length > 0 &&
        r.hybridArchetypes &&
        r.hybridArchetypes.length >= 2
    );
    expect(hybridRelics.length).toBeGreaterThanOrEqual(10);

    // Verify all 6 unordered archetype pairs are represented in non-overlimit hybrid relics
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    const coveredPairs = new Set<string>();
    for (const r of hybridRelics) {
      if (r.overlimit || !r.hybridArchetypes) continue;
      const sorted = [...r.hybridArchetypes].sort();
      for (let i = 0; i < sorted.length; i++) {
        for (let j = i + 1; j < sorted.length; j++) {
          coveredPairs.add(`${sorted[i]}:${sorted[j]}`);
        }
      }
    }
    for (let i = 0; i < archetypes.length; i++) {
      for (let j = i + 1; j < archetypes.length; j++) {
        const pair = [archetypes[i], archetypes[j]].sort().join(':');
        expect(coveredPairs.has(pair), `Missing cross-archetype hybrid pair: ${pair}`).toBe(true);
      }
    }

    const registry = new RenderRegistry();
    for (const r of RELICS) {
      for (const t of r.triggers ?? []) {
        if (t.effect.fireHomingBolt?.spriteId) {
          expect(registry.has(t.effect.fireHomingBolt.spriteId)).toBe(true);
        }
        if (t.effect.spawnSummon) {
          expect(registry.has(t.effect.spawnSummon.spriteId)).toBe(true);
        }
      }
    }
  });

  it('registers active listeners on all 12 core GameEventBus hooks with per-room caps and cooldown enforcement', () => {
    const engine = new GameEngine(31415);
    engine.startRun('campaign', 'swarm', 31415);

    expect(CORE_RELIC_TRIGGER_EVENTS.length).toBeGreaterThanOrEqual(12);
    for (const ev of CORE_RELIC_TRIGGER_EVENTS) {
      expect(
        engine.bus.listenerCount(ev),
        `Expected active listener on GameEventBus hook ${ev}`
      ).toBeGreaterThanOrEqual(1);
    }

    // Verify per-room cap enforcement on relic_chrono_swarm (maxPerRoom: 8, cooldownSec: 3.0)
    engine.grantRelic('relic_chrono_swarm');
    for (let i = 0; i < 12; i++) {
      engine.bus.emit('onBulletTimeEnter', { remaining: 80 });
      // Advance cooldown past 3.0s
      engine.relicTriggerDispatcher.tickCooldowns(3.5);
    }
    expect(
      engine.relicTriggerDispatcher.getRoomTriggerCount('relic_chrono_swarm', 'bt_spawn_chrono_drone')
    ).toBe(8);

    // Entering a new room resets per-room trigger caps
    const otherRoom = Array.from(engine.rooms.values()).find(
      (r) => r.id !== engine.currentRoom.id
    )!;
    engine.enterRoom(otherRoom.id, null);
    expect(
      engine.relicTriggerDispatcher.getRoomTriggerCount('relic_chrono_swarm', 'bt_spawn_chrono_drone')
    ).toBe(0);
    engine.bus.emit('onBulletTimeEnter', { remaining: 80 });
    expect(
      engine.relicTriggerDispatcher.getRoomTriggerCount('relic_chrono_swarm', 'bt_spawn_chrono_drone')
    ).toBe(1);
  });

  it('executes SHATTER_ON_DEPLETE, TRIGGER_ON_EXPIRE, AUTO_ON_SHIELD_BREAK, and COPY_LAST_PLAYED cleanly', () => {
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'verdict', 4242);

    // 1) SHATTER_ON_DEPLETE: depleting final use triggers shatter onDepleteEffects
    const shatterCard = createCardInstance('spec_shatter_verdict_seal');
    shatterCard.remainingUses = 1;
    engine.deck.hand.push(shatterCard);
    engine.player.energy = 5;
    engine.player.verdictStacks = 0;
    const playedShatter = engine.playHandCard(engine.deck.hand.indexOf(shatterCard));
    expect(playedShatter).toBe(true);
    // +1 from base play + 2 from onDepleteEffects shatter = 3 stacks
    expect(engine.player.verdictStacks).toBeGreaterThanOrEqual(3);
    expect(engine.stats.standardDepleted).toBeGreaterThanOrEqual(1);

    // 2) TRIGGER_ON_EXPIRE (EPHEMERAL): expires after 2 other card plays and triggers onExpireEffects
    const expireEph = createCardInstance('temp_expire_echo_pulse');
    engine.deck.hand.push(expireEph);
    engine.player.energy = 1;
    const energyBeforeExpire = engine.player.energy;
    // Play two anchored/free cycles to tick countdown 2 -> 1 -> 0
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(engine.deck.hand.some((c) => c.uid === expireEph.uid)).toBe(false);
    expect(engine.player.energy).toBeGreaterThan(energyBeforeExpire);

    // 2b) TRIGGER_ON_EXPIRE (SPECIAL): expires -> triggers fallback shield & recycles to discardPile
    const expireSpec = createCardInstance('spec_expire_aegis_ward');
    engine.deck.hand.push(expireSpec);
    engine.player.shield = 0;
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(engine.player.shield).toBeGreaterThanOrEqual(16);
    expect(engine.deck.discardPile.some((c) => c.uid === expireSpec.uid)).toBe(true);

    // 3) AUTO_ON_SHIELD_BREAK: auto-casts inside damagePlayer when shield drops to 0
    const shieldBreakCard = createCardInstance('spec_shield_break_verdict');
    engine.deck.hand.push(shieldBreakCard);
    engine.player.energy = 0;
    engine.player.shield = 8;
    engine.player.invulnTimer = 0;
    const stacksBeforeBreak = engine.player.verdictStacks;
    engine.damagePlayer(12, true);
    expect(engine.deck.hand.includes(shieldBreakCard)).toBe(false);
    expect(engine.player.shield).toBeGreaterThan(0);
    expect(engine.player.verdictStacks).toBeGreaterThanOrEqual(stacksBeforeBreak + 2);

    // 4) COPY_LAST_PLAYED: copies previous non-copy card without overwriting lastPlayedCardDefId
    const baseBuff = createCardInstance('kinetic_rebound_field');
    engine.deck.hand.push(baseBuff);
    engine.player.energy = 5;
    engine.playHandCard(engine.deck.hand.indexOf(baseBuff));
    expect(engine.lastPlayedCardDefId).toBe('kinetic_rebound_field');

    const shieldBeforeCopy = engine.player.shield;
    const hexCopy = createCardInstance('spec_curse_mirror_echo');
    engine.deck.hand.push(hexCopy);
    expect(engine.playHandCard(engine.deck.hand.indexOf(hexCopy))).toBe(true);
    expect(engine.player.shield).toBeGreaterThan(shieldBeforeCopy);
    expect(engine.lastPlayedCardDefId).toBe('kinetic_rebound_field');
  });

  it('offers cross-archetype hybrid relics matching hybridArchetypes in openRewardChoice', () => {
    const engine = new GameEngine(7070);
    engine.startRun('campaign', 'cascade', 7070);

    // Over repeated reward rolls, a cascade player should be offered cross-archetype hybrids
    // whose primary archetype is NOT cascade (e.g. relic_hive_printer, relic_ash_verdict, relic_prism_catalyst)
    const offeredIds = new Set<string>();
    for (let i = 0; i < 40; i++) {
      engine.openRewardChoice('relic');
      for (const opt of engine.rewards) {
        offeredIds.add(opt.refId);
      }
    }

    const crossArchetypeOffered = [
      'relic_hive_printer',
      'relic_ash_verdict',
      'relic_prism_catalyst'
    ].filter((id) => offeredIds.has(id));
    expect(crossArchetypeOffered.length).toBeGreaterThanOrEqual(1);
  });
});
