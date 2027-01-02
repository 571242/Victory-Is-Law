import { describe, expect, it } from 'vitest';
import { createCardInstance, purgeEphemeralOnRoomExit } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  createForgedCardInstance,
  resolveSynthesisMatch
} from '../src/core/synthesis.ts';
import type { ArchetypeId, SubArchetypeId } from '../src/core/types.ts';
import {
  CARDS,
  CARD_MAP,
  SYNTHESIS_RECIPES,
  TAG_SYNTHESIS_RULES,
  getCardDef
} from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const EXPECTED_FORGED_BY_SUB = {
  discard: 'forged_brass_tempest',
  swap: 'forged_chamber_vortex',
  chain: 'forged_cadence_overture',
  weapon: 'forged_arsenal_protocol',
  backstab: 'forged_phantom_backstab',
  resurrect: 'forged_necropolis_reliquary',
  growth: 'forged_worldtree_bloom',
  point_stack: 'forged_sovereign_ledger'
} as const satisfies Partial<Record<SubArchetypeId, string>>;

type SynthesisSubArchetypeId = keyof typeof EXPECTED_FORGED_BY_SUB;
const SUB_ARCHETYPES = Object.keys(EXPECTED_FORGED_BY_SUB) as SynthesisSubArchetypeId[];

describe('Sub-Archetype Synthesis & Persistent Forged Cards', () => {
  it('matches 198 of 198 intra-sub-archetype pairs across all 60 sub-archetype cards to their bespoke forged card', () => {
    let totalCards = 0;
    let totalPairs = 0;
    let matchedPairs = 0;

    for (const sub of SUB_ARCHETYPES) {
      const expectedForgedId = EXPECTED_FORGED_BY_SUB[sub];
      const forgedDef = CARD_MAP.get(expectedForgedId);
      expect(forgedDef, `Missing forged card ${expectedForgedId}`).toBeDefined();
      expect(forgedDef!.tags).toContain('forged');
      expect(forgedDef!.tags).toContain('synthesis');
      expect(forgedDef!.subArchetype).toBe(sub);

      const subCards = CARDS.filter(
        (c) => c.subArchetype === sub && !c.tags.includes('forged')
      );
      totalCards += subCards.length;

      for (let i = 0; i < subCards.length; i++) {
        for (let j = i + 1; j < subCards.length; j++) {
          totalPairs += 1;
          const instA = createCardInstance(subCards[i].id);
          const instB = createCardInstance(subCards[j].id);
          const match = resolveSynthesisMatch(instA, instB);
          expect(
            match,
            `Expected match for ${sub} pair (${subCards[i].id}, ${subCards[j].id})`
          ).not.toBeNull();
          expect(
            match!.resultCardId,
            `Expected ${sub} pair (${subCards[i].id}, ${subCards[j].id}) -> ${expectedForgedId}, got ${match!.resultCardId}`
          ).toBe(expectedForgedId);
          matchedPairs += 1;
        }
      }
    }

    expect(totalCards).toBe(60);
    expect(totalPairs).toBe(198);
    expect(matchedPairs).toBe(198);
  });

  it('defines 8 explicit named sub-archetype recipes and 8 high-priority tag rules that resolve deterministically', () => {
    const subRecipes = SYNTHESIS_RECIPES.filter((r) => r.id.startsWith('recipe_sub_'));
    const subTagRules = TAG_SYNTHESIS_RULES.filter((r) => r.id.startsWith('tag_sub_'));
    expect(subRecipes.length).toBe(8);
    expect(subTagRules.length).toBe(8);

    for (const recipe of subRecipes) {
      const a = createCardInstance(recipe.inputs[0]);
      const b = createCardInstance(recipe.inputs[1]);
      const forward = resolveSynthesisMatch(a, b);
      const reverse = resolveSynthesisMatch(b, a);
      expect(forward?.mode).toBe('recipe');
      expect(forward?.recipeId).toBe(recipe.id);
      expect(forward?.resultCardId).toBe(recipe.resultCardId);
      expect(reverse?.mode).toBe('recipe');
      expect(reverse?.resultCardId).toBe(recipe.resultCardId);
    }
  });

  it('gives at least 4 sub-archetype forged cards STANDARD lifecycle, scales maxUses by fusionTier, and survives purgeEphemeralOnRoomExit', () => {
    const newForgedDefs = Object.values(EXPECTED_FORGED_BY_SUB).map((id) => getCardDef(id));
    const standardForged = newForgedDefs.filter((c) => c.lifecycle === 'STANDARD');
    const ephemeralForged = newForgedDefs.filter((c) => c.lifecycle === 'EPHEMERAL');

    expect(standardForged.length).toBeGreaterThanOrEqual(4);
    expect(ephemeralForged.length).toBeGreaterThanOrEqual(1);

    for (const def of standardForged) {
      expect(def.maxUses).toBeGreaterThanOrEqual(3);
      expect(def.maxUses).toBeLessThanOrEqual(5);
    }

    // Exercise createForgedCardInstance durability inheritance for fusionTier 1 and 3
    const seed = createCardInstance('growth_ember_seed', 1);
    const bloom = createCardInstance('growth_kill_bloom', 2);
    const matchTier1 = resolveSynthesisMatch(seed, bloom)!;
    expect(matchTier1.resultCardId).toBe('forged_worldtree_bloom');
    expect(matchTier1.fusionTier).toBe(1);

    const baseMaxUses = getCardDef('forged_worldtree_bloom').maxUses!;
    const forgedTier1 = createForgedCardInstance(seed, bloom, matchTier1);
    expect(forgedTier1.maxUses).toBe(baseMaxUses + 1);
    expect(forgedTier1.remainingUses).toBe(baseMaxUses + 1);

    // Higher fusionTier grants proportionally more bonus uses (capped at +4)
    seed.fusionTier = 2;
    const matchTier3 = resolveSynthesisMatch(seed, bloom)!;
    expect(matchTier3.fusionTier).toBe(3);
    const forgedTier3 = createForgedCardInstance(seed, bloom, matchTier3);
    expect(forgedTier3.maxUses).toBe(baseMaxUses + 3);
    expect(forgedTier3.remainingUses).toBe(baseMaxUses + 3);

    // STANDARD forged card survives purgeEphemeralOnRoomExit while EPHEMERAL forged card is purged
    const engine = new GameEngine(7171);
    engine.startRun('campaign', 'barrage', 7171);
    const persistentForged = createForgedCardInstance(seed, bloom, matchTier1);
    const w1 = createCardInstance('weapon_shotgun_stance');
    const w2 = createCardInstance('weapon_railgun_stance');
    const ephemeralMatch = resolveSynthesisMatch(w1, w2)!;
    const ephemeralForgedInst = createForgedCardInstance(w1, w2, ephemeralMatch);

    engine.deck.hand = [persistentForged, ephemeralForgedInst];
    engine.deck.drawPile = [];
    engine.deck.discardPile = [];

    const purged = purgeEphemeralOnRoomExit(engine.deck, engine.rng, engine.bus);
    expect(purged).toBe(1);
    expect(engine.deck.hand.some((c) => c.uid === persistentForged.uid)).toBe(true);
    expect(engine.deck.hand.some((c) => c.uid === ephemeralForgedInst.uid)).toBe(false);
  });

  it('never leaks forged-tagged cards into openRewardChoice, transformOneCardAtForge, or prepareShopInventory', () => {
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];

    for (const arch of archetypes) {
      const engine = new GameEngine(8080);
      engine.startRun('campaign', arch, 8080);

      // Seed dominant sub-archetype cards so affinity reward weighting is also exercised
      engine.deck.drawPile.push(
        createCardInstance('growth_ember_seed'),
        createCardInstance('growth_kill_bloom'),
        createCardInstance('seq_spark_relay'),
        createCardInstance('cadence_link_bolt')
      );

      // 1) openRewardChoice('card') across 40 rolls
      for (let i = 0; i < 40; i++) {
        engine.openRewardChoice('card');
        expect(engine.rewards.length).toBeGreaterThan(0);
        for (const opt of engine.rewards) {
          const def = getCardDef(opt.refId);
          expect(
            def.tags.includes('forged'),
            `Forged card ${def.id} leaked into openRewardChoice for ${arch}`
          ).toBe(false);
        }
      }

      // 2) transformOneCardAtForge across 30 altar transforms
      for (let i = 0; i < 30; i++) {
        engine.player.hp = engine.player.maxHp;
        engine.openForgeAltarChoice();
        const transformIdx = engine.rewards.findIndex((r) => r.kind === 'forge_transform');
        expect(transformIdx).toBeGreaterThanOrEqual(0);
        expect(engine.pickReward(transformIdx)).toBe(true);

        const allDeckCards = [
          ...engine.deck.hand,
          ...engine.deck.drawPile,
          ...engine.deck.discardPile
        ];
        for (const inst of allDeckCards) {
          const def = getCardDef(inst.defId);
          expect(
            def.tags.includes('forged'),
            `Forged card ${def.id} leaked into transformOneCardAtForge for ${arch}`
          ).toBe(false);
        }
      }

      // 3) prepareShopInventory across 20 shop entries
      const shopRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'shop');
      expect(shopRoom).toBeDefined();
      for (let i = 0; i < 20; i++) {
        engine.enterRoom(shopRoom!.id, null);
        const cardItems = engine.shopItems.filter((item) => item.kind === 'card');
        expect(cardItems.length).toBeGreaterThan(0);
        for (const item of cardItems) {
          const def = getCardDef(item.refId);
          expect(
            def.tags.includes('forged'),
            `Forged card ${def.id} leaked into prepareShopInventory for ${arch}`
          ).toBe(false);
        }
      }
    }
  });

  it('increments stats.ephemeralGenerated in placeForgedCardInHand only for EPHEMERAL forged cards', () => {
    const engine = new GameEngine(9090);
    engine.startRun('campaign', 'cascade', 9090);

    // Synthesize a STANDARD forged card (forged_worldtree_bloom)
    engine.deck.hand = [
      createCardInstance('growth_ember_seed'),
      createCardInstance('growth_kill_bloom')
    ];
    const ephBeforeStd = engine.stats.ephemeralGenerated;
    const stdForged = engine.fuseHandCards(0, 1);
    expect(stdForged).not.toBeNull();
    expect(getCardDef(stdForged!.defId).lifecycle).toBe('STANDARD');
    expect(engine.stats.ephemeralGenerated).toBe(ephBeforeStd);
    expect(engine.stats.cardsSynthesized).toBe(1);

    // Synthesize an EPHEMERAL forged card (forged_arsenal_protocol)
    engine.deck.hand = [
      createCardInstance('weapon_shotgun_stance'),
      createCardInstance('weapon_railgun_stance')
    ];
    const ephForged = engine.fuseHandCards(0, 1);
    expect(ephForged).not.toBeNull();
    expect(getCardDef(ephForged!.defId).lifecycle).toBe('EPHEMERAL');
    expect(engine.stats.ephemeralGenerated).toBe(ephBeforeStd + 1);
    expect(engine.stats.cardsSynthesized).toBe(2);
  });

  it('registers RenderRegistry drawers for every projectile and summon spriteId in cards.json and executes all 8 forged cards safely', () => {
    const reg = new RenderRegistry();
    for (const card of CARDS) {
      if (card.effects.fireProjectile) {
        expect(
          reg.has(card.effects.fireProjectile.spriteId),
          `Missing RenderRegistry projectile drawer: ${card.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (card.effects.spawnSummon) {
        expect(
          reg.has(card.effects.spawnSummon.spriteId),
          `Missing RenderRegistry summon drawer: ${card.effects.spawnSummon.spriteId}`
        ).toBe(true);
      }
    }

    const engine = new GameEngine(9191);
    engine.startRun('campaign', 'verdict', 9191);
    engine.player.energy = 10;
    engine.player.verdictStacks = 4;

    for (const forgedId of Object.values(EXPECTED_FORGED_BY_SUB)) {
      const inst = createCardInstance(forgedId, 1);
      inst.fusionTier = 2;
      inst.durationScale = 1.6;
      engine.deck.hand = [inst];
      expect(engine.playHandCard(0), `Failed to play ${forgedId}`).toBe(true);
    }

    engine.step(1 / 60);
    expect(Number.isFinite(engine.player.hp)).toBe(true);
    expect(Number.isFinite(engine.player.shield)).toBe(true);
  });
});
