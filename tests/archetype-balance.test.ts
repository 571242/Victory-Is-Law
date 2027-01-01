import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  applyBarrageResonance,
  computeSwarmSynergyMul,
  estimateVerdictSlashDamage
} from '../src/core/archetypeMechanics.ts';
import {
  createCardInstance,
  createInitialDeck,
  generateEphemeralCard,
  resolveCardPostPlay
} from '../src/core/cards.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { GameEventBus } from '../src/core/eventBus.ts';
import { ARENA_W, WALL_PAD } from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import type { SummonEntity } from '../src/core/types.ts';

describe('Archetype Balance & Shop Economy Calibration', () => {
  it('resets player.verdictMult on dischargeVerdictSlash and avoids double-applying verdictMultBonus', () => {
    const engine = new GameEngine(5101);
    engine.startRun('campaign', 'verdict', 5101);
    engine.grantRelic('relic_execution_gavel');

    const st = engine.getStats();
    expect(st.verdictMultBonus).toBeGreaterThan(0);

    // Play a high-multiplier verdict charge card (law_of_execution: multPerStack = 1.1)
    const chargeCard = createCardInstance('law_of_execution');
    engine.deck.hand.push(chargeCard);
    engine.player.energy = 10;
    const played = engine.playHandCard(engine.deck.hand.indexOf(chargeCard));
    expect(played).toBe(true);

    // verdictMult should equal the card's multPerStack (1.1), NOT 1.1 + st.verdictMultBonus
    expect(engine.player.verdictMult).toBeCloseTo(1.1, 4);
    expect(engine.player.verdictStacks).toBeGreaterThan(0);

    // Discharging resets both verdictStacks and verdictMult cleanly
    engine.dischargeVerdictSlash(1.85, 260);
    expect(engine.player.verdictStacks).toBe(0);
    expect(engine.player.verdictMult).toBeCloseTo(0.65, 4);

    // Big-number safety at extreme Endless magnitudes
    const extremeDmg = estimateVerdictSlashDamage(1e200, 35, 1.5, 2.0, 1e120, 5.0);
    expect(Number.isFinite(extremeDmg)).toBe(true);
    expect(extremeDmg).toBeGreaterThan(0);
  });

  it('separates passive ephemeral expiry from active exhaust', () => {
    const rng = new SeededRng(5102);
    const bus = new GameEventBus();
    let expiredEvents = 0;
    let exhaustedEvents = 0;
    bus.on('onCardExpired', () => {
      expiredEvents += 1;
    });
    bus.on('onCardExhausted', () => {
      exhaustedEvents += 1;
    });

    const deck = createInitialDeck('cascade', rng);
    const [ep] = generateEphemeralCard(deck, 'temp_flux_charge', 1, bus, 'balance_test');
    expect(ep.playsUntilExpire).toBe(2);

    // Play two anchored cards to let the ephemeral passively expire
    resolveCardPostPlay(deck, deck.anchored[0], true, bus);
    resolveCardPostPlay(deck, deck.anchored[0], true, bus);

    expect(expiredEvents).toBe(1);
    expect(exhaustedEvents).toBe(0);
    expect(deck.hand.some((c) => c.uid === ep.uid)).toBe(false);

    // Actively playing an ephemeral card emits onCardExhausted (and NOT onCardExpired)
    const [activeEp] = generateEphemeralCard(deck, 'temp_shard_bolt', 1, bus, 'balance_test');
    resolveCardPostPlay(deck, activeEp, false, bus);
    expect(exhaustedEvents).toBe(1);
    expect(expiredEvents).toBe(1);
  });

  it('directs Swarm turret/mirror_clone toward aim in DEPLOY_COMMAND and applies bounded summon synergy', () => {
    const engine = new GameEngine(5103);
    engine.startRun('campaign', 'swarm', 5103);
    expect(engine.player.playMode).toBe('DEPLOY_COMMAND');

    // Verify bounded synergy multiplier scaling via safeMul/safeAdd
    expect(computeSwarmSynergyMul(1)).toBeCloseTo(1, 4);
    expect(computeSwarmSynergyMul(4)).toBeGreaterThan(1);
    expect(computeSwarmSynergyMul(50)).toBeCloseTo(
      1 +
        ARCHETYPE_MECHANICS_CONFIG.swarm.summonSynergyMaxBonusStacks *
          ARCHETYPE_MECHANICS_CONFIG.swarm.summonSynergyPerUnit,
      4
    );

    // Place a turret near enemyNear (left), but aim at enemyAim (right) outside bullet time
    const enemyNear = spawnEnemyEntity('vector_grunt', 220, 300, 10, 1, 1, [], new SeededRng(1));
    const enemyAim = spawnEnemyEntity('vector_grunt', 760, 300, 10, 1, 1, [], new SeededRng(2));
    engine.enemies.push(enemyNear, enemyAim);

    engine.input.aimX = enemyAim.x;
    engine.input.aimY = enemyAim.y;
    engine.player.aimX = enemyAim.x;
    engine.player.aimY = enemyAim.y;
    engine.input.bulletTimeHeld = false;

    const turret: SummonEntity = {
      id: 'sum_focus_turret',
      summonType: 'turret',
      x: 260,
      y: 300,
      vx: 0,
      vy: 0,
      radius: 14,
      hp: 100,
      maxHp: 100,
      damageMul: 1,
      fireInterval: 1.0,
      fireCooldown: 0.01,
      ttl: 12,
      maxTtl: 12,
      inheritMods: false,
      spriteId: 'summon_turret',
      orbitAngle: 0
    };
    engine.summons.push(turret);

    engine.step(0.03);

    const summonProjs = engine.projectiles.activeItems.filter(
      (p) => p.active && p.friendly && p.spriteId === 'proj_summon'
    );
    expect(summonProjs.length).toBeGreaterThanOrEqual(1);
    // Fired rightwards toward enemyAim (x=760), not leftwards toward enemyNear (x=220)
    expect(summonProjs[0].vx).toBeGreaterThan(0);
  });

  it('scales Barrage projectiles on wall bounce with finite caps', () => {
    const engine = new GameEngine(5104);
    engine.startRun('campaign', 'barrage', 5104);

    const proj = engine.projectiles.spawn({
      friendly: true,
      x: ARENA_W - WALL_PAD - 6,
      y: 320,
      vx: 680,
      vy: 0,
      radius: 5,
      damage: 25,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 3,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 3,
      spriteId: 'proj_player_bolt'
    });

    const dmgBefore = proj.damage;
    const radBefore = proj.radius;
    engine.step(0.03);

    expect(proj.resonanceCount).toBe(1);
    expect(proj.damage).toBeGreaterThan(dmgBefore);
    expect(proj.radius).toBeGreaterThan(radBefore);

    for (let i = 0; i < 15; i++) {
      applyBarrageResonance(proj, 'barrage', 1.75, () => 0.99);
    }
    expect(proj.resonanceCount).toBe(ARCHETYPE_MECHANICS_CONFIG.barrage.maxResonance);
    expect(proj.radius).toBeLessThanOrEqual(ARCHETYPE_MECHANICS_CONFIG.barrage.maxResonantRadius);
    expect(Number.isFinite(proj.damage)).toBe(true);
  });

  it('scales shop prices across chapters, keeps Chapter 1 item 0 affordable, and offers late-chapter gold sinks', () => {
    const engine = new GameEngine(5105);
    engine.startRun('campaign', 'barrage', 5105);

    const chapterHealCosts: number[] = [];
    for (let ch = 1; ch <= 4; ch++) {
      engine.loadChapter(ch);
      const shopRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'shop');
      expect(shopRoom).toBeDefined();
      engine.enterRoom(shopRoom!.id, null);

      expect(engine.shopItems.length).toBeGreaterThanOrEqual(5);
      const firstCost = engine.shopItems[0].costGold ?? 0;
      chapterHealCosts.push(firstCost);

      if (ch === 1) {
        expect(firstCost).toBeLessThanOrEqual(25);
      } else {
        // Chapters 2-4 include high-cost Relic and Master Forge gold sinks
        const relicOffer = engine.shopItems.find((item) => item.kind === 'relic');
        const forgeOffer = engine.shopItems.find((item) => item.kind === 'forge_upgrade');
        expect(relicOffer).toBeDefined();
        expect(forgeOffer).toBeDefined();
        expect(relicOffer!.costGold ?? 0).toBeGreaterThan(firstCost);
        expect(forgeOffer!.costGold ?? 0).toBeGreaterThan(firstCost);
      }
    }

    // Monotonic chapter price scaling
    expect(chapterHealCosts[1]).toBeGreaterThan(chapterHealCosts[0]);
    expect(chapterHealCosts[2]).toBeGreaterThan(chapterHealCosts[1]);
    expect(chapterHealCosts[3]).toBeGreaterThan(chapterHealCosts[2]);

    // Purchasing a late-chapter relic offer works cleanly
    engine.player.gold = 2000;
    expect(engine.openShop()).toBe(true);
    const relicIdx = engine.shopItems.findIndex((item) => item.kind === 'relic');
    expect(relicIdx).toBeGreaterThanOrEqual(0);
    const relicsBefore = engine.player.relics.length;
    const goldBefore = engine.player.gold;
    expect(engine.buyShopItem(relicIdx)).toBe(true);
    expect(engine.player.relics.length).toBeGreaterThanOrEqual(relicsBefore);
    expect(engine.player.gold).toBeLessThan(goldBefore);
    engine.closeShop();
  });
});
