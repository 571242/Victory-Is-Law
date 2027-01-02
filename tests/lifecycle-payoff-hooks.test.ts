import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { SPECIAL_RULE_LABELS, getCardLifecyclePayoffTags } from '../src/core/labels.ts';
import type { ArchetypeId, SpecialCardRule } from '../src/core/types.ts';
import { CARDS, CARD_MAP, getCardDef } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';
import {
  formatCardTelemetryBadges,
  formatCardTooltipStatusLine,
  formatHandCardBadge
} from '../src/ui/hud.ts';

const RAW_ENUM_RE =
  /\b(?:SHATTER_ON_DEPLETE|TRIGGER_ON_EXPIRE|SHIELD_BREAK_AUTO|AUTO_ON_SHIELD_BREAK|PASSIVE_IN_HAND|BLOOD_PACT|ONLY_IN_BULLET_TIME|CHARGE_ON_KILL|STANDARD|EPHEMERAL|SPECIAL|ANCHORED)\b/;

describe('Declarative Lifecycle Payoff Hooks & Targeted Card Expansion', () => {
  it('triggers onDepleteEffects on STANDARD cards without specialRule when final use is played', () => {
    // 1) swarm_shatter_pod: onDepleteEffects grants +14 shield and spawns 2 beetles
    const swarmEngine = new GameEngine(4101);
    swarmEngine.startRun('campaign', 'swarm', 4101);
    const podDef = getCardDef('swarm_shatter_pod');
    expect(podDef.lifecycle).toBe('STANDARD');
    expect(podDef.specialRule).toBeUndefined();
    expect(podDef.onDepleteEffects).toBeDefined();

    const podCard = createCardInstance('swarm_shatter_pod');
    podCard.remainingUses = 1;
    swarmEngine.deck.hand.push(podCard);
    swarmEngine.player.energy = 5;
    swarmEngine.player.shield = 0;
    const summonsBefore = swarmEngine.summons.length;

    expect(swarmEngine.playHandCard(swarmEngine.deck.hand.indexOf(podCard))).toBe(true);
    expect(swarmEngine.player.shield).toBeGreaterThanOrEqual(14);
    expect(swarmEngine.summons.length).toBeGreaterThanOrEqual(summonsBefore + 2);
    expect(swarmEngine.stats.standardDepleted).toBeGreaterThanOrEqual(1);

    // 2) verdict_shatter_gavel: onDepleteEffects adds +2 verdictStacks & +14 bulletTime (on top of normal +1 stack)
    const verdictEngine = new GameEngine(4102);
    verdictEngine.startRun('campaign', 'verdict', 4102);
    const gavelDef = getCardDef('verdict_shatter_gavel');
    expect(gavelDef.lifecycle).toBe('STANDARD');
    expect(gavelDef.specialRule).toBeUndefined();

    const gavelCard = createCardInstance('verdict_shatter_gavel');
    gavelCard.remainingUses = 1;
    verdictEngine.deck.hand.push(gavelCard);
    verdictEngine.player.energy = 5;
    verdictEngine.player.verdictStacks = 0;
    verdictEngine.player.bulletTime = 20;

    expect(verdictEngine.playHandCard(verdictEngine.deck.hand.indexOf(gavelCard))).toBe(true);
    expect(verdictEngine.player.verdictStacks).toBeGreaterThanOrEqual(3);
    expect(verdictEngine.player.bulletTime).toBeGreaterThanOrEqual(34);

    // 3) cascade_shatter_prism: onDepleteEffects refunds +1.5 energy
    const cascadeEngine = new GameEngine(4103);
    cascadeEngine.startRun('campaign', 'cascade', 4103);
    const prismCard = createCardInstance('cascade_shatter_prism');
    prismCard.remainingUses = 1;
    cascadeEngine.deck.hand.push(prismCard);
    cascadeEngine.player.energy = 1;

    expect(cascadeEngine.playHandCard(cascadeEngine.deck.hand.indexOf(prismCard))).toBe(true);
    expect(cascadeEngine.player.energy).toBeGreaterThanOrEqual(1.4);

    // 4) barrage_shatter_magazine: onDepleteEffects adds splitAdd attack mod
    const barrageEngine = new GameEngine(4104);
    barrageEngine.startRun('campaign', 'barrage', 4104);
    const magCard = createCardInstance('barrage_shatter_magazine');
    magCard.remainingUses = 1;
    barrageEngine.deck.hand.push(magCard);
    barrageEngine.player.energy = 5;

    expect(barrageEngine.playHandCard(barrageEngine.deck.hand.indexOf(magCard))).toBe(true);
    expect(barrageEngine.player.activeMods.some((m) => (m.spec.splitAdd ?? 0) >= 1)).toBe(true);
  });

  it('triggers onExpireEffects on EPHEMERAL cards without specialRule when play countdown hits 0', () => {
    const engine = new GameEngine(4201);
    engine.startRun('campaign', 'barrage', 4201);

    const flakDef = getCardDef('temp_expire_flak_shell');
    expect(flakDef.lifecycle).toBe('EPHEMERAL');
    expect(flakDef.specialRule).toBeUndefined();
    expect(flakDef.onExpireEffects).toBeDefined();

    const flak = createCardInstance('temp_expire_flak_shell');
    engine.deck.hand.push(flak);
    engine.player.shield = 0;

    // Tick 2 -> 1 -> 0 using anchored card
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(flak.playsUntilExpire).toBe(1);
    expect(engine.player.shield).toBe(0);

    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(engine.deck.hand.some((c) => c.uid === flak.uid)).toBe(false);
    expect(engine.deck.discardPile.some((c) => c.uid === flak.uid)).toBe(false);
    expect(engine.player.shield).toBeGreaterThanOrEqual(6);

    // Also verify temp_expire_oath_brand adds +2 verdictStacks on expiry
    const oath = createCardInstance('temp_expire_oath_brand');
    engine.deck.hand.push(oath);
    const stacksBefore = engine.player.verdictStacks;
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(engine.player.verdictStacks).toBeGreaterThanOrEqual(stacksBefore + 2);

    // Preserve SPECIAL TRIGGER_ON_EXPIRE recycle-to-discardPile rule
    const aegis = createCardInstance('spec_expire_aegis_ward');
    engine.deck.hand.push(aegis);
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    engine.deck.anchored[0].cooldownRemaining = 0;
    engine.playAnchoredCard(0);
    expect(engine.deck.discardPile.some((c) => c.uid === aegis.uid)).toBe(true);
  });

  it('guards against recursive lifecycle effect re-entry via resolvingLifecycleEffect', () => {
    const engine = new GameEngine(4301);
    engine.startRun('campaign', 'swarm', 4301);

    let reentrantTriggered = false;
    // onSummonSpawn fires inside applyCardEffectBundle while resolvingLifecycleEffect === true
    engine.bus.on('onSummonSpawn', ({ summonType }) => {
      if (summonType === 'beetle' && !reentrantTriggered) {
        reentrantTriggered = true;
        // Attempt nested expiry while depletion effect is actively resolving
        engine.bus.emit('onCardExpired', { cardId: 'temp_expire_flak_shell', count: 99 });
      }
    });

    const pod = createCardInstance('swarm_shatter_pod');
    pod.remainingUses = 1;
    engine.deck.hand.push(pod);
    engine.player.energy = 5;
    engine.player.shield = 0;

    // Must complete cleanly without stack overflow and without executing nested expiry shield (+8)
    expect(engine.playHandCard(engine.deck.hand.indexOf(pod))).toBe(true);
    expect(reentrantTriggered).toBe(true);
    expect(engine.player.shield).toBe(14);
  });

  it('migrates spec_shield_break_verdict to SHIELD_BREAK_AUTO and expands all 4 single-card special rules', () => {
    const verdictBreak = CARD_MAP.get('spec_shield_break_verdict');
    expect(verdictBreak).toBeDefined();
    expect(verdictBreak!.specialRule).toBe('SHIELD_BREAK_AUTO');

    const deprecatedAliasCards = CARDS.filter((c) => c.specialRule === 'AUTO_ON_SHIELD_BREAK');
    expect(deprecatedAliasCards.length).toBe(0);

    const requiredRules: SpecialCardRule[] = [
      'PASSIVE_IN_HAND',
      'BLOOD_PACT',
      'ONLY_IN_BULLET_TIME',
      'CHARGE_ON_KILL'
    ];
    for (const rule of requiredRules) {
      const matching = CARDS.filter((c) => c.specialRule === rule);
      expect(matching.length, `expected >= 2 cards for ${rule}`).toBeGreaterThanOrEqual(2);
    }

    // Verify all 4 new EPHEMERAL expiry cards are wired into at least one generator card
    const newEphemerals = [
      'temp_expire_flak_shell',
      'temp_expire_arc_spark',
      'temp_expire_wasp_beacon',
      'temp_expire_oath_brand'
    ];
    for (const ephId of newEphemerals) {
      const def = CARD_MAP.get(ephId);
      expect(def).toBeDefined();
      expect(def!.lifecycle).toBe('EPHEMERAL');
      expect(def!.specialRule).toBeUndefined();
      expect(def!.onExpireEffects).toBeDefined();
      const generatedBy = CARDS.filter(
        (c) =>
          c.effects.generateCard?.cardId === ephId ||
          c.onDepleteEffects?.generateCard?.cardId === ephId ||
          c.onExpireEffects?.generateCard?.cardId === ephId
      );
      expect(generatedBy.length, `${ephId} should be generated by at least one card`).toBeGreaterThanOrEqual(1);
    }

    // Verify all projectile/summon spriteIds on new cards exist in RenderRegistry
    const reg = new RenderRegistry();
    const newCardIds = [
      'barrage_shatter_magazine',
      'cascade_shatter_prism',
      'swarm_shatter_pod',
      'verdict_shatter_gavel',
      'temp_expire_flak_shell',
      'temp_expire_arc_spark',
      'temp_expire_wasp_beacon',
      'temp_expire_oath_brand',
      'spec_chrono_banner',
      'spec_crimson_hive_tithe',
      'spec_stasis_overclock',
      'spec_verdict_reaper_seal'
    ];
    for (const id of newCardIds) {
      const def = getCardDef(id);
      const bundles = [def.effects, def.onDepleteEffects, def.onExpireEffects].filter(Boolean);
      for (const b of bundles) {
        if (b!.fireProjectile?.spriteId) {
          expect(reg.has(b!.fireProjectile.spriteId), `missing proj spriteId ${b!.fireProjectile.spriteId}`).toBe(true);
        }
        if (b!.spawnSummon?.spriteId) {
          expect(reg.has(b!.spawnSummon.spriteId), `missing summon spriteId ${b!.spawnSummon.spriteId}`).toBe(true);
        }
      }
    }
  });

  it('renders 耗尽碎裂 and 消散触发 in HUD tooltips, hand badges, telemetry badges, and reward subtitles', () => {
    // 1) STANDARD shatter card
    const shatterDef = getCardDef('barrage_shatter_magazine');
    const shatterInst = createCardInstance('barrage_shatter_magazine');
    shatterInst.remainingUses = 1;

    expect(getCardLifecyclePayoffTags(shatterDef)).toEqual([SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE]);
    const shatterTooltip = formatCardTooltipStatusLine(shatterInst, shatterDef, false);
    expect(shatterTooltip).toContain('剩余耐久 1/4 次');
    expect(shatterTooltip).toContain('耗尽碎裂');
    expect(RAW_ENUM_RE.test(shatterTooltip)).toBe(false);

    const shatterHand = formatHandCardBadge(shatterInst, shatterDef);
    expect(shatterHand.badge).toContain('耗尽碎裂');
    expect(RAW_ENUM_RE.test(shatterHand.badge)).toBe(false);

    const shatterTelemetry = formatCardTelemetryBadges(shatterInst, shatterDef, 0);
    expect(shatterTelemetry).toContain('badge-shatter is-ready');
    expect(shatterTelemetry).toContain('耗尽碎裂');

    // 2) EPHEMERAL expiry card without specialRule + existing temp_expire_echo_pulse
    for (const ephId of ['temp_expire_flak_shell', 'temp_expire_echo_pulse']) {
      const ephDef = getCardDef(ephId);
      const ephInst = createCardInstance(ephId);
      ephInst.playsUntilExpire = 1;

      const tooltip = formatCardTooltipStatusLine(ephInst, ephDef, false);
      expect(tooltip).toContain('临时倒计时');
      expect(tooltip).toContain('消散触发');
      expect(RAW_ENUM_RE.test(tooltip)).toBe(false);

      const hand = formatHandCardBadge(ephInst, ephDef);
      expect(hand.badge).toContain('消散触发');
      expect(RAW_ENUM_RE.test(hand.badge)).toBe(false);

      const telemetry = formatCardTelemetryBadges(ephInst, ephDef, 0);
      expect(telemetry).toContain('badge-expire is-ready');
      expect(telemetry).toContain('消散触发');
    }

    // 3) Card reward subtitles surface 耗尽碎裂 on STANDARD shatter cards with zero raw enum keys
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    let sawStandardShatterSubtitle = false;
    for (const arch of archetypes) {
      const engine = new GameEngine(4500 + arch.charCodeAt(0));
      engine.startRun('campaign', arch, 4500 + arch.charCodeAt(0));
      for (let i = 0; i < 60; i++) {
        engine.openRewardChoice('card');
        for (const opt of engine.rewards) {
          expect(RAW_ENUM_RE.test(opt.subtitle), `raw enum in subtitle: ${opt.subtitle}`).toBe(false);
          const def = CARD_MAP.get(opt.refId);
          if (def?.lifecycle === 'STANDARD' && def.onDepleteEffects) {
            expect(opt.subtitle).toContain('耗尽碎裂');
            sawStandardShatterSubtitle = true;
          }
        }
      }
    }
    expect(sawStandardShatterSubtitle).toBe(true);
  });
});
