import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { growCardInstance } from '../src/core/subArchetypeMechanics.ts';
import { recordFallenSummon } from '../src/core/weaponBackstabRevive.ts';

describe('Combat HUD Sub-Archetype Telemetry Snapshot', () => {
  it('exposes serializable finite default values for all five sub-archetype mechanics', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'barrage', 20270101);
    const snap = engine.getSnapshot();

    expect(snap.weaponStance).toBeNull();
    expect(snap.summonGraveyardCount).toBe(0);
    expect(snap.rearCritGuaranteed).toBe(false);
    expect(snap.maxGrowthStacks).toBe(0);
    expect(snap.totalGrowthStacks).toBe(0);
    expect(snap.spendPointsReady).toBe(0);

    // Must be cleanly JSON-serializable without NaN/Infinity
    const roundTrip = JSON.parse(JSON.stringify(snap));
    expect(roundTrip.weaponStance).toBeNull();
    expect(Number.isFinite(roundTrip.summonGraveyardCount)).toBe(true);
    expect(typeof roundTrip.rearCritGuaranteed).toBe('boolean');
    expect(Number.isFinite(roundTrip.maxGrowthStacks)).toBe(true);
    expect(Number.isFinite(roundTrip.totalGrowthStacks)).toBe(true);
    expect(Number.isFinite(roundTrip.spendPointsReady)).toBe(true);
  });

  it('tracks active weaponStance id, name, and sustainedShots in getSnapshot()', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'barrage', 20270102);

    const stanceCard = createCardInstance('weapon_gatling_stance');
    engine.deck.hand.push(stanceCard);
    engine.player.energy = engine.player.maxEnergy;
    expect(engine.playHandCard(engine.deck.hand.indexOf(stanceCard))).toBe(true);

    let snap = engine.getSnapshot();
    expect(snap.weaponStance).not.toBeNull();
    expect(snap.weaponStance?.stanceId).toBe('gatling');
    expect(snap.weaponStance?.name).toBeTruthy();
    expect(snap.weaponStance?.sustainedShots).toBe(0);

    // Fire continuously to build sustainedShots
    engine.input.fireHeld = true;
    for (let i = 0; i < 40; i++) {
      engine.step(1 / 60);
    }
    snap = engine.getSnapshot();
    expect(snap.weaponStance?.stanceId).toBe('gatling');
    expect(snap.weaponStance?.sustainedShots).toBeGreaterThan(0);
    expect(Number.isFinite(snap.weaponStance!.sustainedShots)).toBe(true);
  });

  it('tracks summonGraveyardCount and rearCritGuaranteed accurately', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'swarm', 20270103);

    expect(engine.getSnapshot().summonGraveyardCount).toBe(0);
    expect(engine.getSnapshot().rearCritGuaranteed).toBe(false);

    // Record fallen summons into graveyard
    recordFallenSummon(
      engine.summonGraveyard,
      {
        id: 'summon_test_1',
        summonType: 'drone',
        x: 100,
        y: 100,
        vx: 0,
        vy: 0,
        radius: 12,
        hp: 40,
        maxHp: 40,
        damageMul: 1,
        fireCooldown: 0,
        fireInterval: 0.5,
        ttl: 0,
        maxTtl: 5,
        inheritMods: true,
        orbitAngle: 0,
        spriteId: 'summon_drone'
      },
      1.0,
      'expired'
    );
    recordFallenSummon(
      engine.summonGraveyard,
      {
        id: 'summon_test_2',
        summonType: 'turret',
        x: 120,
        y: 100,
        vx: 0,
        vy: 0,
        radius: 14,
        hp: 50,
        maxHp: 50,
        damageMul: 1.2,
        fireCooldown: 0,
        fireInterval: 0.6,
        ttl: 0,
        maxTtl: 6,
        inheritMods: true,
        orbitAngle: 0,
        spriteId: 'summon_turret'
      },
      2.0,
      'detonated'
    );

    expect(engine.getSnapshot().summonGraveyardCount).toBe(2);

    // Activate rear-crit guarantee law card
    const rearCritCard = createCardInstance('flank_rear_crit_law');
    engine.deck.hand.push(rearCritCard);
    engine.player.energy = engine.player.maxEnergy;
    expect(engine.playHandCard(engine.deck.hand.indexOf(rearCritCard))).toBe(true);

    expect(engine.getSnapshot().rearCritGuaranteed).toBe(true);
  });

  it('aggregates maxGrowthStacks and totalGrowthStacks across deck zones', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'cascade', 20270104);

    const cardA = createCardInstance('growth_ember_seed');
    const cardB = createCardInstance('growth_iron_bark');
    growCardInstance(cardA, 4);
    growCardInstance(cardB, 7);
    engine.deck.hand.push(cardA);
    engine.deck.drawPile.push(cardB);

    const snap = engine.getSnapshot();
    expect(snap.maxGrowthStacks).toBe(7);
    expect(snap.totalGrowthStacks).toBe(11);
  });

  it('computes spendPointsReady from verdictStacks across hand and anchored slots', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'verdict', 20270105);

    const surge = createCardInstance('point_overcharge_surge');
    const aegis = createCardInstance('point_aegis_convert');
    engine.deck.hand.push(surge);
    engine.deck.anchored.push(aegis);

    // With 0 verdictStacks, neither card meets minSpend
    engine.player.verdictStacks = 0;
    expect(engine.getSnapshot().spendPointsReady).toBe(0);

    // With 4 verdictStacks, both hand and anchored spendPoints cards are ready
    engine.player.verdictStacks = 4;
    expect(engine.getSnapshot().spendPointsReady).toBe(2);

    // Playing the hand spendPoints card consumes points and updates spendPointsReady
    engine.player.energy = engine.player.maxEnergy;
    expect(engine.playHandCard(engine.deck.hand.indexOf(surge))).toBe(true);
    expect(engine.player.verdictStacks).toBe(0);
    expect(engine.getSnapshot().spendPointsReady).toBe(0);
  });
});
