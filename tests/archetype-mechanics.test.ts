import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  advanceCascadeStreak,
  applyBarrageResonance,
  computeBossExecuteRatio,
  computeDronePosition,
  computeTurretDroneLinks,
  detectNearMissThreat,
  estimateVerdictSlashDamage,
  findChainKamikazeTargets,
  pointToSegmentDistance,
  selectSwarmTarget
} from '../src/core/archetypeMechanics.ts';
import { generateEphemeralCard } from '../src/core/cards.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { ARENA_W, WALL_PAD } from '../src/core/levelGen.ts';
import { ProjectilePool } from '../src/core/pool.ts';
import { SeededRng } from '../src/core/rng.ts';
import type { SummonEntity, SwarmLaserLink } from '../src/core/types.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Archetype Signature Mechanics (Loop 1)', () => {
  it('Barrage: increments resonanceCount on wall bounce and split, caps radius, scales crit, and emits events', () => {
    const engine = new GameEngine(1001);
    engine.startRun('campaign', 'barrage', 1001);

    const bounceEvents: Array<{ resonanceCount: number; radius: number }> = [];
    const splitEvents: Array<{ childCount: number; resonanceCount: number }> = [];
    engine.bus.on('onProjectileBounce', (ev) => {
      bounceEvents.push({ resonanceCount: ev.resonanceCount, radius: ev.radius });
    });
    engine.bus.on('onProjectileSplit', (ev) => {
      splitEvents.push({ childCount: ev.childCount, resonanceCount: ev.resonanceCount });
    });

    // Spawn a friendly projectile heading straight into the right wall with bounces & split
    const proj = engine.projectiles.spawn({
      friendly: true,
      x: ARENA_W - WALL_PAD - 8,
      y: 300,
      vx: 700,
      vy: 0,
      radius: 5,
      damage: 20,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 3,
      splitCount: 2,
      homing: 0,
      age: 0,
      maxAge: 3,
      spriteId: 'proj_player_bolt'
    });

    engine.step(0.03);
    expect(bounceEvents.length).toBe(1);
    expect(proj.resonanceCount).toBe(1);
    expect(proj.radius).toBeGreaterThan(5);
    expect(engine.getSnapshot().maxProjectileResonance).toBeGreaterThanOrEqual(1);

    // Put an enemy in its bounced path to trigger split
    const enemy = spawnEnemyEntity(
      'vector_grunt',
      proj.x - 14,
      proj.y,
      10,
      1,
      1,
      [],
      new SeededRng(5)
    );
    engine.enemies.push(enemy);
    engine.step(0.03);

    expect(splitEvents.length).toBe(1);
    expect(splitEvents[0].childCount).toBe(2);
    expect(splitEvents[0].resonanceCount).toBe(2);
    const resonantChildren = engine.projectiles.activeItems.filter(
      (p) => p.active && p.friendly && p.resonanceCount >= 2
    );
    expect(resonantChildren.length).toBeGreaterThanOrEqual(1);

    // Hard cap and NaN/Infinity safety at extreme values
    const pool = new ProjectilePool(8);
    const p = pool.spawn({
      friendly: true,
      x: 100,
      y: 100,
      vx: 100,
      vy: 0,
      radius: 5,
      damage: 1e295,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });
    for (let i = 0; i < 20; i++) {
      applyBarrageResonance(p, 'barrage', 2.0, () => 0.01);
    }
    expect(p.resonanceCount).toBe(ARCHETYPE_MECHANICS_CONFIG.barrage.maxResonance);
    expect(p.radius).toBeLessThanOrEqual(ARCHETYPE_MECHANICS_CONFIG.barrage.maxResonantRadius);
    expect(p.isCrit).toBe(true);
    expect(Number.isFinite(p.damage)).toBe(true);

    // Pool release resets resonanceCount
    pool.release(p);
    expect(p.resonanceCount).toBe(0);
  });

  it('Cascade: ephemeral plays advance streak through 3/6/10 tiers and cycle cleanly', () => {
    // Pure helper progression check
    let streak = 0;
    const hitTiers: Array<{ tier: number; reward: string | null }> = [];
    for (let i = 0; i < 10; i++) {
      const res = advanceCascadeStreak(streak);
      streak = res.nextStreak;
      if (res.tier > 0) hitTiers.push({ tier: res.tier, reward: res.reward });
    }
    expect(hitTiers).toEqual([
      { tier: 1, reward: 'chain_arc' },
      { tier: 2, reward: 'free_draw' },
      { tier: 3, reward: 'hand_upgrade' }
    ]);
    expect(streak).toBe(0);

    // Live engine integration
    const engine = new GameEngine(2002);
    engine.startRun('campaign', 'cascade', 2002);
    const tierEvents: Array<{ tier: number; reward: string }> = [];
    engine.bus.on('onCascadeTier', (ev) => {
      tierEvents.push({ tier: ev.tier, reward: ev.reward });
    });

    // Spawn a high-HP target so tier 1 chain arc damages it
    const enemy = spawnEnemyEntity(
      'vector_grunt',
      engine.player.x + 90,
      engine.player.y,
      20,
      1,
      1,
      [],
      new SeededRng(9)
    );
    engine.enemies.push(enemy);
    const hpBefore = enemy.hp;

    // Play 10 ephemeral cards one by one (leave one extra in hand at 10th to verify upgrade)
    for (let i = 0; i < 10; i++) {
      engine.deck.hand = [];
      const [ep] = generateEphemeralCard(engine.deck, 'temp_shard_bolt', 1, engine.bus, 'test');
      if (i === 9) {
        generateEphemeralCard(engine.deck, 'temp_shard_bolt', 1, engine.bus, 'test_upgrade_target');
      }
      const idx = engine.deck.hand.indexOf(ep);
      expect(engine.playHandCard(idx)).toBe(true);
    }

    expect(tierEvents).toEqual([
      { tier: 1, reward: 'chain_arc' },
      { tier: 2, reward: 'free_draw' },
      { tier: 3, reward: 'hand_upgrade' }
    ]);
    expect(enemy.hp).toBeLessThan(hpBefore);
    expect(engine.player.cascadeStreak).toBe(0);
    expect(engine.player.cascadeTier).toBe(3);
    // Remaining ephemeral in hand was upgraded by tier 3
    expect(engine.deck.hand.some((c) => c.upgradeLevel >= 1)).toBe(true);
  });

  it('Swarm: bullet time sets focus point, repositions drones, links turret-drone lasers, and chain-detonates kamikazes', () => {
    const engine = new GameEngine(3003);
    engine.startRun('campaign', 'swarm', 3003);

    const chainEvents: Array<{ chainDepth: number; damage: number }> = [];
    engine.bus.on('onSummonChainDetonate', (ev) => {
      chainEvents.push({ chainDepth: ev.chainDepth, damage: ev.damage });
    });

    // Place two enemies: one far from focus, one right at focus
    const farEnemy = spawnEnemyEntity('vector_grunt', 180, 180, 10, 1, 1, [], new SeededRng(1));
    const focusEnemy = spawnEnemyEntity('vector_grunt', 780, 420, 10, 1, 1, [], new SeededRng(2));
    engine.enemies.push(farEnemy, focusEnemy);

    const chosen = selectSwarmTarget(engine.enemies, 200, 200, true, 780, 420);
    expect(chosen?.id).toBe(focusEnemy.id);

    // Activate bullet time with aim at (780, 420)
    engine.input.aimX = 780;
    engine.input.aimY = 420;
    engine.input.bulletTimeHeld = true;

    const turret: SummonEntity = {
      id: 'sum_t1',
      summonType: 'turret',
      x: 700,
      y: 420,
      vx: 0,
      vy: 0,
      radius: 14,
      hp: 100,
      maxHp: 100,
      damageMul: 1,
      fireInterval: 10,
      fireCooldown: 10,
      ttl: 12,
      maxTtl: 12,
      inheritMods: false,
      spriteId: 'summon_turret',
      orbitAngle: 0
    };
    const drone: SummonEntity = {
      id: 'sum_d1',
      summonType: 'drone',
      x: 200,
      y: 200,
      vx: 0,
      vy: 0,
      radius: 12,
      hp: 100,
      maxHp: 100,
      damageMul: 1,
      fireInterval: 10,
      fireCooldown: 10,
      ttl: 12,
      maxTtl: 12,
      inheritMods: false,
      spriteId: 'summon_drone',
      orbitAngle: 0
    };
    engine.summons.push(turret, drone);

    // Place enemy directly on the line between turret (700, 420) and focus drone (~826, 420)
    focusEnemy.x = 760;
    focusEnemy.y = 420;
    const focusHpBefore = focusEnemy.hp;

    // Step enough worldDt (during bullet time worldDt = dt * 0.2) to trigger laser link tick
    for (let i = 0; i < 35; i++) {
      engine.step(0.05);
    }

    const snap = engine.getSnapshot();
    expect(snap.swarmFocusActive).toBe(true);
    expect(snap.swarmLinkCount).toBe(1);
    expect(Math.hypot(drone.x - 780, drone.y - 420)).toBeLessThanOrEqual(
      ARCHETYPE_MECHANICS_CONFIG.swarm.droneFocusOrbitRadius + 2
    );
    expect(focusEnemy.hp).toBeLessThan(focusHpBefore);

    // Test pure drone/link/geometry helpers
    const links: SwarmLaserLink[] = [];
    computeTurretDroneLinks([turret, drone], links);
    expect(links.length).toBe(1);
    expect(pointToSegmentDistance(760, 420, 700, 420, 820, 420)).toBeCloseTo(0, 4);
    const normalPos = computeDronePosition(300, 300, false, 780, 420, 0, 12);
    expect(Math.hypot(normalPos.x - 300, normalPos.y - 300)).toBeCloseTo(
      ARCHETYPE_MECHANICS_CONFIG.swarm.droneNormalOrbitRadius,
      1
    );

    // Test kamikaze chain detonation
    engine.input.bulletTimeHeld = false;
    const k1: SummonEntity = {
      ...turret,
      id: 'sum_k1',
      summonType: 'kamikaze',
      x: focusEnemy.x - 10,
      y: focusEnemy.y,
      radius: 10,
      spriteId: 'summon_beetle'
    };
    const k2: SummonEntity = {
      ...k1,
      id: 'sum_k2',
      x: focusEnemy.x + 55,
      y: focusEnemy.y
    };
    engine.summons.push(k1, k2);
    expect(findChainKamikazeTargets(engine.summons, k1.x, k1.y, new Set(['sum_k1'])).length).toBe(
      1
    );

    engine.step(0.03);
    expect(chainEvents.length).toBe(2);
    expect(chainEvents[0].chainDepth).toBe(0);
    expect(chainEvents[1].chainDepth).toBe(1);
    expect(engine.summons.some((s) => s.id === 'sum_k1' || s.id === 'sum_k2')).toBe(false);
  });

  it('Verdict: near-miss bullet-time entry triggers perfect bullet time (+3 stacks, safety window, Boss execute preview)', () => {
    const engine = new GameEngine(4004);
    engine.startRun('campaign', 'verdict', 4004);

    const perfectEvents: Array<{ stacksAdded: number; closestThreatDist: number }> = [];
    engine.bus.on('onPerfectBulletTime', (ev) => {
      perfectEvents.push({
        stacksAdded: ev.stacksAdded,
        closestThreatDist: ev.closestThreatDist
      });
    });

    // Spawn an enemy projectile right inside the near-miss ring
    engine.projectiles.spawn({
      friendly: false,
      x: engine.player.x + 48,
      y: engine.player.y,
      vx: -200,
      vy: 0,
      radius: 6,
      damage: 12,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 3,
      spriteId: 'proj_enemy_orb'
    });

    const threat = detectNearMissThreat(
      engine.player.x,
      engine.player.y,
      engine.player.radius,
      engine.projectiles.activeItems
    );
    expect(threat).not.toBeNull();

    const stacksBefore = engine.player.verdictStacks;
    engine.input.bulletTimeHeld = true;
    engine.step(1 / 60);

    expect(perfectEvents.length).toBe(1);
    expect(perfectEvents[0].stacksAdded).toBe(3);
    // +1 from baseline onBulletTimeEnter + 3 from perfect bullet time = at least +4
    expect(engine.player.verdictStacks).toBeGreaterThanOrEqual(stacksBefore + 4);
    expect(engine.player.invulnTimer).toBeGreaterThanOrEqual(
      ARCHETYPE_MECHANICS_CONFIG.verdict.perfectSafetySec - 0.02
    );
    expect(engine.getSnapshot().perfectBulletTimeActive).toBe(true);
    expect(engine.getSnapshot().verdictExecutePreview).toBeGreaterThan(0);

    // Cooldown prevents spamming perfect bullet time on immediate re-entry
    engine.input.bulletTimeHeld = false;
    engine.step(1 / 60);
    engine.input.bulletTimeHeld = true;
    engine.step(1 / 60);
    expect(perfectEvents.length).toBe(1);

    // Boss execute threshold calculation
    const est = estimateVerdictSlashDamage(22, 6, 0.65, 0, 1.5, 1.75);
    const execLow = computeBossExecuteRatio(est * 0.8, est * 2, 0, est);
    expect(execLow.canExecute).toBe(true);
    expect(execLow.thresholdRatio).toBeCloseTo(0.5, 2);

    const execHigh = computeBossExecuteRatio(est * 1.5, est * 2, 0, est);
    expect(execHigh.canExecute).toBe(false);
  });

  it('registers swarm_focus_marker in RenderRegistry', () => {
    const reg = new RenderRegistry();
    expect(reg.has('swarm_focus_marker')).toBe(true);
  });
});
