import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  MAX_DURATION_SCALE,
  MAX_FUSION_POWER_MUL,
  MAX_FUSION_TIER,
  MAX_SCALED_DURATION_SEC,
  computeFusionPowerScale,
  computeScaledDuration,
  findSynthesisPairsInHand,
  resolveSynthesisMatch
} from '../src/core/synthesis.ts';
import {
  ARCHETYPE_LIST,
  CARDS,
  CARD_MAP,
  SYNTHESIS_RECIPES,
  TAG_SYNTHESIS_RULES
} from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Dual-Mode Card Synthesis Engine', () => {
  it('preserves all 86 original cards, adds 14 synthesis cards (4 catalysts, 4 materials, 6 forged), and covers all new spriteIds', () => {
    expect(ARCHETYPE_LIST.length).toBe(4);
    expect(CARDS.length).toBeGreaterThanOrEqual(98);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);

    const catalysts = CARDS.filter((c) => c.tags.includes('catalyst'));
    const materials = CARDS.filter((c) => c.tags.includes('material'));
    const forged = CARDS.filter((c) => c.tags.includes('forged'));
    expect(catalysts.length).toBeGreaterThanOrEqual(4);
    expect(materials.length).toBeGreaterThanOrEqual(4);
    expect(forged.length).toBeGreaterThanOrEqual(6);

    // Verify all recipe and tag-rule resultCardIds exist
    expect(SYNTHESIS_RECIPES.length).toBeGreaterThanOrEqual(6);
    expect(TAG_SYNTHESIS_RULES.length).toBeGreaterThanOrEqual(6);
    for (const r of SYNTHESIS_RECIPES) {
      expect(CARD_MAP.has(r.inputs[0]), `Missing recipe input: ${r.inputs[0]}`).toBe(true);
      expect(CARD_MAP.has(r.inputs[1]), `Missing recipe input: ${r.inputs[1]}`).toBe(true);
      expect(CARD_MAP.has(r.resultCardId), `Missing recipe result: ${r.resultCardId}`).toBe(true);
    }
    for (const rule of TAG_SYNTHESIS_RULES) {
      expect(CARD_MAP.has(rule.resultCardId), `Missing tag rule result: ${rule.resultCardId}`).toBe(true);
    }

    // Verify RenderRegistry covers every projectile & summon spriteId used by synthesis cards
    const reg = new RenderRegistry();
    for (const card of CARDS) {
      if (card.effects.fireProjectile) {
        expect(
          reg.has(card.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${card.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (card.effects.spawnSummon) {
        expect(
          reg.has(card.effects.spawnSummon.spriteId),
          `Missing summon spriteId: ${card.effects.spawnSummon.spriteId}`
        ).toBe(true);
      }
    }
  });

  it('keeps src/core/synthesis.ts strictly DOM-free', () => {
    const src = fs.readFileSync(
      path.resolve('src', 'core', 'synthesis.ts'),
      'utf8'
    );
    expect(src).not.toMatch(/\b(window|document|CanvasRenderingContext2D|AudioContext)\b/);
  });

  it('resolves explicit named recipes deterministically (order-independent) and falls back to tag-pair rules', () => {
    const cat = createCardInstance('synth_cat_prism_core', 1);
    const mat = createCardInstance('synth_mat_refract_lens', 2);

    const forward = resolveSynthesisMatch(cat, mat);
    const reverse = resolveSynthesisMatch(mat, cat);
    expect(forward).not.toBeNull();
    expect(reverse).not.toBeNull();
    expect(forward!.mode).toBe('recipe');
    expect(forward!.resultCardId).toBe('forged_prism_lattice');
    expect(reverse!.resultCardId).toBe('forged_prism_lattice');
    expect(forward!.inheritedUpgradeLevel).toBe(3); // max(1, 2) + 1
    expect(forward!.fusionTier).toBe(1);
    expect(forward!.durationScale).toBeGreaterThan(1.5);

    // Tag-pair fallback when no explicit recipe matches
    const ember = createCardInstance('synth_mat_ember_shard', 1);
    const lens = createCardInstance('synth_mat_refract_lens', 0);
    const fallback = resolveSynthesisMatch(ember, lens);
    expect(fallback).not.toBeNull();
    expect(fallback!.mode).toBe('tag_pair');
    expect(fallback!.resultCardId).toBe('forged_inferno_lance');
    expect(fallback!.inheritedUpgradeLevel).toBe(2);

    // Curse / interference cards cannot participate in synthesis
    const curse = createCardInstance('synth_mat_ember_shard', 0, true);
    expect(resolveSynthesisMatch(cat, curse)).toBeNull();
  });

  it('supports manual hand-pair fusion and quick-fuse with event bus emission and snapshot preview', () => {
    const engine = new GameEngine(2027);
    engine.startRun('campaign', 'barrage', 2027);

    const synthEvents: Array<{ trigger: string; resultCardId: string; durationScale: number }> = [];
    engine.bus.on('onCardSynthesized', (ev) => {
      synthEvents.push({
        trigger: ev.trigger,
        resultCardId: ev.resultCardId,
        durationScale: ev.durationScale
      });
    });

    const cat = createCardInstance('synth_cat_flux_resonator', 2);
    const mat = createCardInstance('synth_mat_ember_shard', 1);
    engine.deck.hand = [cat, mat];

    const pairs = findSynthesisPairsInHand(engine.deck.hand);
    expect(pairs.length).toBe(1);
    expect(pairs[0].match.resultCardId).toBe('forged_supernova_volley');

    const snapBefore = engine.getSnapshot();
    expect(snapBefore.synthesis.availablePairCount).toBe(1);
    expect(snapBefore.synthesis.topPair?.match.resultCardId).toBe('forged_supernova_volley');

    const forged = engine.fuseHandCards(0, 1);
    expect(forged).not.toBeNull();
    expect(forged!.defId).toBe('forged_supernova_volley');
    expect(forged!.upgradeLevel).toBe(3);
    expect(forged!.fusionTier).toBe(1);
    expect(forged!.durationScale).toBeGreaterThan(1.3);
    expect(engine.deck.hand.length).toBe(1);
    expect(engine.deck.hand[0].uid).toBe(forged!.uid);
    expect(synthEvents.length).toBe(1);
    expect(synthEvents[0].trigger).toBe('manual');
    expect(engine.getSnapshot().synthesis.totalSynthesized).toBe(1);
  });

  it('triggers played-sequence auto-synthesis during playHandCard without recursive loops', () => {
    const engine = new GameEngine(3030);
    engine.startRun('campaign', 'swarm', 3030);
    engine.player.energy = 10;

    let sequenceSynthCount = 0;
    engine.bus.on('onCardSynthesized', (ev) => {
      if (ev.trigger === 'sequence') sequenceSynthCount += 1;
    });

    const c1 = createCardInstance('synth_cat_hive_matrix', 1);
    const c2 = createCardInstance('synth_mat_drone_chassis', 1);
    engine.deck.hand = [c1, c2];

    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.pendingSequenceCard?.defId).toBe('synth_cat_hive_matrix');
    expect(sequenceSynthCount).toBe(0);

    expect(engine.playHandCard(0)).toBe(true);
    expect(sequenceSynthCount).toBe(1);
    expect(engine.pendingSequenceCard).toBeNull();

    const forgedInHand = engine.deck.hand.find((c) => c.defId === 'forged_aegis_nexus');
    expect(forgedInHand).toBeDefined();
    expect(forgedInHand!.fusionTier).toBe(1);

    // Playing the forged card must NOT trigger another recursive auto-synthesis
    const forgedIdx = engine.deck.hand.indexOf(forgedInHand!);
    expect(engine.playHandCard(forgedIdx)).toBe(true);
    expect(sequenceSynthCount).toBe(1);
  });

  it('scales durations in applyCardEffectBundle for addAttackMod, addBuffLaw, debuffEnemies, and spawnSummon', () => {
    const engine = new GameEngine(4040);
    engine.startRun('campaign', 'barrage', 4040);
    engine.player.energy = 10;

    // Spawn a test enemy near aim point for debuffEnemies verification
    engine.enemies.push({
      id: 'test_enemy_1',
      defId: 'grunt_drone',
      name: 'Test Drone',
      role: 'grunt',
      x: engine.player.aimX,
      y: engine.player.aimY,
      vx: 0,
      vy: 0,
      radius: 16,
      hp: 5000,
      maxHp: 5000,
      shield: 0,
      maxShield: 0,
      speed: 0,
      contactDamage: 5,
      fireInterval: 2,
      fireCooldown: 2,
      projectileSpeed: 200,
      projectileDamage: 5,
      pattern: 'single',
      spriteId: 'enemy_grunt',
      goldValue: 5,
      hitFlashSec: 0,
      phase: 1,
      phaseTimer: 0,
      telegraphSec: 0,
      telegraphAngle: 0,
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

    // 1. addAttackMod + debuffEnemies (forged_inferno_lance: base 5.5s, scale 2.0 -> 11s)
    const lance = createCardInstance('forged_inferno_lance', 1);
    lance.fusionTier = 2;
    lance.durationScale = 2.0;
    engine.deck.hand = [lance];
    engine.playHandCard(0);

    expect(engine.player.activeMods.some((m) => m.remaining >= 10.5)).toBe(true);
    expect(engine.enemies[0].burnSec).toBeGreaterThanOrEqual(10.5);
    expect(engine.enemies[0].vulnerableSec).toBeGreaterThanOrEqual(10.5);

    // 2. addBuffLaw (forged_chrono_bastion: base 6.5s, scale 2.0 -> 13s)
    const bastion = createCardInstance('forged_chrono_bastion', 1);
    bastion.fusionTier = 2;
    bastion.durationScale = 2.0;
    engine.deck.hand = [bastion];
    engine.playHandCard(0);
    expect(engine.player.activeBuffs.some((b) => b.remaining >= 12.5)).toBe(true);

    // 3. spawnSummon (forged_aegis_nexus: base 14s, scale 2.0 -> 28s)
    const nexus = createCardInstance('forged_aegis_nexus', 1);
    nexus.fusionTier = 2;
    nexus.durationScale = 2.0;
    engine.deck.hand = [nexus];
    engine.playHandCard(0);
    expect(engine.summons.some((s) => s.ttl >= 27 && s.spriteId === 'summon_forged_nexus')).toBe(true);
  });

  it('enforces big-number safety and upper caps against NaN, Infinity, and extreme scaling', () => {
    expect(Number.isFinite(computeScaledDuration(Number.NaN, 2))).toBe(true);
    expect(Number.isFinite(computeScaledDuration(10, Number.POSITIVE_INFINITY))).toBe(true);
    expect(computeScaledDuration(100, 999)).toBeLessThanOrEqual(MAX_SCALED_DURATION_SEC);
    expect(computeScaledDuration(10, -5)).toBeGreaterThanOrEqual(0.25);

    expect(Number.isFinite(computeFusionPowerScale(Number.NaN))).toBe(true);
    expect(computeFusionPowerScale(999)).toBeLessThanOrEqual(MAX_FUSION_POWER_MUL);

    const extremeA = createCardInstance('synth_cat_prism_core', 999);
    extremeA.fusionTier = 99;
    extremeA.durationScale = 999;
    extremeA.overlimitStacks = 999;
    const extremeB = createCardInstance('synth_mat_refract_lens', 999);
    extremeB.fusionTier = 99;
    extremeB.durationScale = Number.POSITIVE_INFINITY;
    extremeB.overlimitStacks = 999;

    const match = resolveSynthesisMatch(extremeA, extremeB);
    expect(match).not.toBeNull();
    expect(match!.fusionTier).toBeLessThanOrEqual(MAX_FUSION_TIER);
    expect(match!.durationScale).toBeLessThanOrEqual(MAX_DURATION_SCALE);
    expect(match!.estimatedPowerMul).toBeLessThanOrEqual(MAX_FUSION_POWER_MUL);
    expect(Number.isFinite(match!.durationScale)).toBe(true);
    expect(Number.isFinite(match!.estimatedPowerMul)).toBe(true);
  });
});
