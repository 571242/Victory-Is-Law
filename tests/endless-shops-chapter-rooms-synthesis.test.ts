import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { generateChapterFloor, generateEndlessFloor } from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import {
  buildForgeAltarOptions,
  buildHazardAltarOptions,
  buildSynthesisBenchOptions,
  buildVaultOptions
} from '../src/core/roomEvents.ts';
import { resolveSynthesisMatch } from '../src/core/synthesis.ts';
import type { RoomType, SubArchetypeId } from '../src/core/types.ts';
import {
  CARDS,
  CARD_MAP,
  SYNTHESIS_RECIPES,
  TAG_SYNTHESIS_RULES,
  getCardDef
} from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const ALL_12_SUB_ARCHETYPES: readonly SubArchetypeId[] = [
  'discard',
  'swap',
  'chain',
  'weapon',
  'backstab',
  'resurrect',
  'magazine',
  'overdraw',
  'last_shot',
  'synthesis',
  'growth',
  'point_stack'
];

describe('Endless Shops, Chapter Room Mechanics, and Synthesis Expansion', () => {
  it('rotates Endless floors 1..21 across boss, shop, treasure, and all 5 existing non-boss room types with cleared shop/treasure', () => {
    const rng = new SeededRng(202701);
    const counts = new Map<RoomType, number>();

    for (let f = 1; f <= 21; f++) {
      const spec = generateEndlessFloor(f, rng);
      counts.set(spec.room.type, (counts.get(spec.room.type) ?? 0) + 1);
      if (f % 3 === 0) {
        expect(spec.isBossFloor).toBe(true);
        expect(spec.room.type).toBe('boss');
      } else {
        expect(spec.isBossFloor).toBe(false);
        expect(spec.room.type).not.toBe('boss');
      }
      if (spec.room.type === 'shop' || spec.room.type === 'treasure') {
        expect(spec.room.cleared).toBe(true);
      }
    }

    const expected: RoomType[] = [
      'boss',
      'combat',
      'hazard',
      'gauntlet',
      'forge_altar',
      'law_switch',
      'shop',
      'treasure'
    ];
    for (const rt of expected) {
      expect(counts.get(rt) ?? 0, `Expected Endless room type ${rt} in floors 1..21`).toBeGreaterThanOrEqual(2);
    }
  });

  it('prepares finite floor-scaled Endless shop inventory through floor 250+, deducts gold on buyShopItem, and advances via north door', () => {
    const engine = new GameEngine(31337);
    engine.startRun('endless', 'barrage', 31337);

    // Floor 8 is the first Endless shop floor (non-boss index 5)
    engine.loadEndlessFloor(8);
    expect(engine.currentRoom.type).toBe('shop');
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.shopItems.length).toBeGreaterThanOrEqual(6);
    expect(engine.shopItems.some((i) => i.refId === 'endless_overlimit_upgrade')).toBe(true);
    expect(engine.shopItems.some((i) => i.kind === 'overlimit')).toBe(true);
    expect(
      engine.shopItems.some((i) => {
        if (i.kind !== 'card') return false;
        const def = getCardDef(i.refId);
        return def.tags.includes('catalyst') || def.tags.includes('material');
      })
    ).toBe(true);

    const floor8HealCost = engine.shopItems.find((i) => i.id === 'shop_heal')!.costGold!;
    expect(engine.openShop()).toBe(true);
    expect(engine.phase).toBe('shop');

    engine.player.gold = 5000;
    const goldBefore = engine.player.gold;
    const overlimitIdx = engine.shopItems.findIndex((i) => i.kind === 'overlimit');
    const expectedCost = engine.shopItems[overlimitIdx].costGold!;
    expect(engine.buyShopItem(overlimitIdx)).toBe(true);
    expect(engine.player.gold).toBe(goldBefore - expectedCost);

    engine.closeShop();
    expect(engine.phase).toBe('playing');
    expect(engine.moveThroughDoor('N')).toBe(true);
    expect(engine.endlessFloor).toBe(9);

    // High-floor (250+) price finiteness and boundedness
    engine.loadEndlessFloor(250);
    // Find next shop floor >= 250
    let highShopFloor = 250;
    while (generateEndlessFloor(highShopFloor, new SeededRng(1)).room.type !== 'shop') {
      highShopFloor++;
    }
    engine.loadEndlessFloor(highShopFloor);
    expect(engine.currentRoom.type).toBe('shop');
    for (const item of engine.shopItems) {
      expect(Number.isFinite(item.costGold)).toBe(true);
      expect(item.costGold!).toBeGreaterThan(0);
    }
    const highHealCost = engine.shopItems.find((i) => i.id === 'shop_heal')!.costGold!;
    expect(highHealCost).toBeGreaterThan(floor8HealCost);
    expect(highHealCost).toBeLessThanOrEqual(600);
  });

  it('spawns synthesis_bench and vault alongside all existing Campaign rooms inside 5x5 bounds with working props and sprites', () => {
    const registry = new RenderRegistry();
    expect(registry.has('prop_synthesis_bench')).toBe(true);
    expect(registry.has('prop_vault')).toBe(true);

    const requiredTypes: RoomType[] = [
      'start',
      'boss',
      'gauntlet',
      'elite',
      'hazard',
      'law_switch',
      'forge_altar',
      'synthesis_bench',
      'vault',
      'shop',
      'treasure',
      'combat'
    ];

    for (let ch = 1; ch <= 4; ch++) {
      const floor = generateChapterFloor(ch, new SeededRng(900 + ch));
      const types = new Set(Array.from(floor.rooms.values()).map((r) => r.type));
      for (const rt of requiredTypes) {
        expect(types.has(rt), `Chapter ${ch} missing room type ${rt}`).toBe(true);
      }

      const xs = Array.from(floor.rooms.values()).map((r) => r.gx);
      const ys = Array.from(floor.rooms.values()).map((r) => r.gy);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(5);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(5);

      const bench = Array.from(floor.rooms.values()).find((r) => r.type === 'synthesis_bench')!;
      const vault = Array.from(floor.rooms.values()).find((r) => r.type === 'vault')!;
      expect(bench.cleared).toBe(true);
      expect(vault.cleared).toBe(true);
      expect(bench.hazards.some((h) => h.type === 'synthesis_bench_prop')).toBe(true);
      expect(vault.hazards.some((h) => h.type === 'vault_prop')).toBe(true);
    }

    // Exercise runtime prop interactions for synthesis_bench_prop and vault_prop
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'swarm', 4242);
    const benchRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'synthesis_bench')!;
    engine.enterRoom(benchRoom.id, 'S');
    const benchProp = engine.currentRoom.hazards.find((h) => h.type === 'synthesis_bench_prop')!;
    engine.player.x = benchProp.x;
    engine.player.y = benchProp.y;
    engine.step(1 / 60);
    expect(benchProp.used).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.rewards.length).toBe(3);
    expect(buildSynthesisBenchOptions(1).map((o) => o.kind)).toEqual([
      'bench_fuse',
      'bench_catalyst',
      'bench_empower'
    ]);
    const synthBefore = engine.stats.cardsSynthesized;
    expect(engine.pickReward(0)).toBe(true);
    expect(engine.stats.cardsSynthesized).toBe(synthBefore + 1);
    expect(engine.phase).toBe('playing');

    const vaultRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'vault')!;
    engine.enterRoom(vaultRoom.id, 'S');
    const vaultProp = engine.currentRoom.hazards.find((h) => h.type === 'vault_prop')!;
    engine.player.x = vaultProp.x;
    engine.player.y = vaultProp.y;
    engine.step(1 / 60);
    expect(vaultProp.used).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(buildVaultOptions(1).map((o) => o.kind)).toEqual([
      'vault_relic_wager',
      'vault_forged_wager',
      'vault_safe_cache'
    ]);
    const goldBeforeVault = engine.player.gold;
    expect(engine.pickReward(2)).toBe(true);
    expect(engine.player.gold).toBe(goldBeforeVault + 25);
    expect(engine.phase).toBe('playing');
  });

  it('produces distinct mechanical outcomes in pickReward for buildForgeAltarOptions and buildHazardAltarOptions across Chapters 1..4', () => {
    const forgeRefIds = new Set<string>();
    const forgeRechargeOutcomes: string[] = [];
    const hazardForgeGolds: number[] = [];
    const hazardTrialGolds: number[] = [];

    for (let ch = 1; ch <= 4; ch++) {
      const fOpts = buildForgeAltarOptions(ch);
      const hOpts = buildHazardAltarOptions(ch);
      for (const o of fOpts) forgeRefIds.add(o.refId);
      expect(hOpts[0].refId).toBe(`altar_ch${ch}_blood_forge`);
      expect(hOpts[2].refId).toBe(`altar_ch${ch}_elite_trial`);

      // Test forge recharge (slot 2) mechanical delta per chapter
      const eForge = new GameEngine(5000 + ch);
      eForge.startRun('campaign', 'barrage', 5000 + ch);
      eForge.loadChapter(ch);
      const before = {
        dmg: eForge.player.baseDamage,
        speed: eForge.player.moveSpeed,
        gold: eForge.player.gold,
        maxHp: eForge.player.maxHp,
        shield: eForge.player.shield
      };
      eForge.openForgeAltarChoice();
      expect(eForge.pickReward(2)).toBe(true);
      forgeRechargeOutcomes.push(
        JSON.stringify({
          dDmg: eForge.player.baseDamage - before.dmg,
          dSpeed: eForge.player.moveSpeed - before.speed,
          dGold: eForge.player.gold - before.gold,
          dMaxHp: eForge.player.maxHp - before.maxHp,
          dShield: eForge.player.shield - before.shield
        })
      );

      // Test hazard altar blood forge (slot 0) and elite trial (slot 2) gold/mechanical deltas per chapter
      const eHaz0 = new GameEngine(6000 + ch);
      eHaz0.startRun('campaign', 'cascade', 6000 + ch);
      eHaz0.loadChapter(ch);
      const g0 = eHaz0.player.gold;
      eHaz0.openHazardAltarChoice();
      expect(eHaz0.pickReward(0)).toBe(true);
      hazardForgeGolds.push(eHaz0.player.gold - g0);

      const eHaz2 = new GameEngine(7000 + ch);
      eHaz2.startRun('campaign', 'verdict', 7000 + ch);
      eHaz2.loadChapter(ch);
      const g2 = eHaz2.player.gold;
      eHaz2.openHazardAltarChoice();
      expect(eHaz2.pickReward(2)).toBe(true);
      hazardTrialGolds.push(eHaz2.player.gold - g2);
    }

    expect(forgeRefIds.size).toBe(12);
    expect(new Set(forgeRechargeOutcomes).size).toBe(4);
    expect(new Set(hazardForgeGolds).size).toBe(4);
    expect(new Set(hazardTrialGolds).size).toBe(4);
  });

  it('covers all 12 sub-archetypes with fixed recipes and tag rules, and brings swarm >= 26, growth >= 10, point_stack >= 10', () => {
    expect(SYNTHESIS_RECIPES.length).toBeGreaterThanOrEqual(21);
    expect(TAG_SYNTHESIS_RULES.length).toBeGreaterThanOrEqual(23);

    // Every single one of the 12 sub-archetypes has a fixed recipe output in cards.json
    const coveredByFixed = new Set<SubArchetypeId>();
    for (const r of SYNTHESIS_RECIPES) {
      const out = CARD_MAP.get(r.resultCardId);
      expect(out, `Recipe ${r.id} missing output card ${r.resultCardId}`).toBeDefined();
      if (out?.subArchetype) coveredByFixed.add(out.subArchetype);
    }
    for (const sub of ALL_12_SUB_ARCHETYPES) {
      expect(coveredByFixed.has(sub), `Sub-archetype ${sub} missing fixed synthesis recipe output`).toBe(true);
    }

    // Verify new magazine, overdraw, and last_shot fixed recipes and tag rules resolve cleanly
    const magMatch = resolveSynthesisMatch(
      createCardInstance('mag_twin_feeder'),
      createCardInstance('mag_nova_finisher')
    );
    expect(magMatch?.mode).toBe('recipe');
    expect(magMatch?.resultCardId).toBe('forged_rotary_salvo');

    const magTagMatch = resolveSynthesisMatch(
      createCardInstance('mag_hollow_primer'),
      createCardInstance('mag_shrapnel_finisher')
    );
    expect(magTagMatch?.mode).toBe('tag_pair');
    expect(magTagMatch?.resultCardId).toBe('forged_rotary_salvo');

    const overdrawMatch = resolveSynthesisMatch(
      createCardInstance('overdraw_spark_conduit'),
      createCardInstance('overdraw_chain_detonator')
    );
    expect(overdrawMatch?.mode).toBe('recipe');
    expect(overdrawMatch?.resultCardId).toBe('forged_overdraw_tempest');

    const lastShotMatch = resolveSynthesisMatch(
      createCardInstance('quick_mag_dump'),
      createCardInstance('empty_chamber_protocol')
    );
    expect(lastShotMatch?.mode).toBe('recipe');
    expect(lastShotMatch?.resultCardId).toBe('forged_final_reckoning');

    // Pool size parity checks
    const rewardEligibleSwarm = CARDS.filter(
      (c) =>
        c.archetype === 'swarm' &&
        (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') &&
        !c.tags.includes('forged')
    );
    const growthCards = CARDS.filter((c) => c.subArchetype === 'growth');
    const pointStackCards = CARDS.filter((c) => c.subArchetype === 'point_stack');

    expect(rewardEligibleSwarm.length).toBeGreaterThanOrEqual(26);
    expect(growthCards.length).toBeGreaterThanOrEqual(10);
    expect(pointStackCards.length).toBeGreaterThanOrEqual(10);
  });
});
