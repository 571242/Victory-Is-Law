import { describe, expect, it } from 'vitest';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { SeededRng } from '../src/core/rng.ts';
import type { ArchetypeId } from '../src/core/types.ts';
import { ENEMIES } from '../src/data/index.ts';

describe('Loop 3 — Boss Choreography, Danger Zones & Layered Cues', () => {
  const bossDefs = ENEMIES.filter((e) => e.role === 'boss');

  it('triggers bullet-clearing shockwaves, banners, boss_phase audio, and danger zones at 70% and 35% HP for all 4 chapter bosses', () => {
    expect(bossDefs.length).toBeGreaterThanOrEqual(4);
    for (const bossDef of bossDefs) {
      const bossId = bossDef.id;
      const engine = new GameEngine(20270301);
      engine.startRun('campaign', 'barrage', 20270301);
      engine.enemies = [];
      engine.currentRoom.cleared = false;

      const boss = spawnEnemyEntity(
        bossId,
        560,
        240,
        1,
        1,
        1,
        [],
        new SeededRng(99)
      );
      engine.enemies.push(boss);

      // Spawn nearby enemy projectiles that must be cleared by the phase shockwave
      for (let i = 0; i < 6; i++) {
        engine.projectiles.spawn({
          friendly: false,
          x: boss.x + 60 + i * 15,
          y: boss.y + 20,
          vx: 100,
          vy: 0,
          radius: 6,
          damage: 10,
          isCrit: false,
          pierceLeft: 0,
          bouncesLeft: 0,
          splitCount: 0,
          homing: 0,
          age: 0,
          maxAge: 4,
          spriteId: 'proj_enemy_orb'
        });
      }
      engine.drainAudioEvents();
      engine.bursts = [];
      engine.bannerText = '';

      // Drop boss below 70% HP -> Phase 2
      boss.hp = boss.maxHp * 0.65;
      engine.step(1 / 60);

      expect(boss.phase, `${bossId} should enter phase 2`).toBe(2);
      const enemyBulletsAfterP2 = engine.projectiles.activeItems.filter(
        (p) => p.active && !p.friendly
      );
      expect(enemyBulletsAfterP2.length, `${bossId} P2 should clear nearby enemy bullets`).toBe(0);
      expect(engine.bursts.length, `${bossId} P2 should emit shockwave burst`).toBeGreaterThan(0);
      expect(engine.bannerText.length, `${bossId} P2 should display phase banner`).toBeGreaterThan(0);
      expect(
        engine.dangerZones.activeItems.length,
        `${bossId} P2 should spawn danger zones`
      ).toBeGreaterThan(0);
      const p2Audio = engine.drainAudioEvents();
      expect(
        p2Audio.some((ev) => ev.type === 'boss_phase' && ev.phase === 2),
        `${bossId} P2 should emit boss_phase audio`
      ).toBe(true);

      // Advance past hitstop, then drop boss below 35% HP -> Phase 3
      for (let k = 0; k < 5; k++) engine.step(1 / 60);
      engine.dangerZones.reset();
      engine.drainAudioEvents();
      boss.hp = boss.maxHp * 0.3;
      engine.step(1 / 60);

      expect(boss.phase, `${bossId} should enter phase 3`).toBe(3);
      expect(
        engine.dangerZones.activeItems.length,
        `${bossId} P3 should spawn danger zones`
      ).toBeGreaterThan(0);
      const p3Audio = engine.drainAudioEvents();
      expect(
        p3Audio.some((ev) => ev.type === 'boss_phase' && ev.phase === 3),
        `${bossId} P3 should emit boss_phase audio`
      ).toBe(true);
    }
  });

  it('handles DangerZone circle, line, and cone geometry, detonation damage, and cleanup cleanly', () => {
    const engine = new GameEngine(4242);
    engine.startRun('campaign', 'barrage', 4242);
    engine.player.x = 560;
    engine.player.y = 330;
    engine.player.invulnTimer = 0;
    const hpStart = engine.player.hp;

    // 1. Circle zone directly on player
    engine.dangerZones.spawn({
      shape: 'circle',
      x: 560,
      y: 330,
      angle: 0,
      length: 0,
      width: 0,
      radius: 70,
      arcAngle: 0,
      warnDuration: 0.6,
      activeDuration: 0.12,
      damage: 12,
      color: '#fb923c'
    });

    // Should NOT damage before warnDuration
    for (let i = 0; i < 20; i++) engine.step(1 / 60);
    expect(engine.player.hp).toBe(hpStart);
    expect(engine.dangerZones.activeItems.length).toBe(1);

    // Step past warnDuration -> detonates and damages player
    for (let i = 0; i < 22; i++) engine.step(1 / 60);
    expect(engine.player.hp).toBeLessThan(hpStart);

    // Step past activeDuration -> cleaned up
    for (let i = 0; i < 15; i++) engine.step(1 / 60);
    expect(engine.dangerZones.activeItems.length).toBe(0);

    // 2. Line and cone zones placed away from player should deal zero damage and still clean up
    engine.player.invulnTimer = 0;
    const hpSafe = engine.player.hp;
    engine.dangerZones.spawn({
      shape: 'line',
      x: 120,
      y: 120,
      angle: 0,
      length: 200,
      width: 28,
      radius: 0,
      arcAngle: 0,
      warnDuration: 0.3,
      activeDuration: 0.1,
      damage: 15,
      color: '#fb923c'
    });
    engine.dangerZones.spawn({
      shape: 'cone',
      x: 900,
      y: 520,
      angle: 0,
      length: 140,
      width: 0,
      radius: 140,
      arcAngle: 0.35,
      warnDuration: 0.3,
      activeDuration: 0.1,
      damage: 15,
      color: '#f43f5e'
    });

    for (let i = 0; i < 35; i++) engine.step(1 / 60);
    expect(engine.player.hp).toBe(hpSafe);
    expect(engine.dangerZones.activeItems.length).toBe(0);

    // 3. Reset on room transition
    engine.dangerZones.spawn({
      shape: 'circle',
      x: 560,
      y: 330,
      angle: 0,
      length: 0,
      width: 0,
      radius: 80,
      arcAngle: 0,
      warnDuration: 0.7,
      activeDuration: 0.12,
      damage: 10,
      color: '#fb923c'
    });
    expect(engine.dangerZones.activeItems.length).toBe(1);
    engine.enterRoom(engine.currentRoom.id, null);
    expect(engine.dangerZones.activeItems.length).toBe(0);
  });

  it('emits archetype-tagged shoot cues, bullet-time heartbeats, and accurate Verdict damage previews', () => {
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    for (const arch of archetypes) {
      const engine = new GameEngine(7001);
      engine.startRun('campaign', arch, 7001);
      engine.drainAudioEvents();
      engine.input.fireHeld = true;
      engine.step(1 / 60);
      const events = engine.drainAudioEvents();
      expect(
        events.some((ev) => ev.type === 'shoot' && ev.archetype === arch),
        `Expected shoot audio tagged with archetype=${arch}`
      ).toBe(true);
    }

    const verdictEngine = new GameEngine(7002);
    verdictEngine.startRun('campaign', 'verdict', 7002);
    const dmg0 = verdictEngine.estimateVerdictSlashDamage();
    verdictEngine.player.verdictStacks = 6;
    const dmg6 = verdictEngine.estimateVerdictSlashDamage();
    expect(Number.isFinite(dmg0)).toBe(true);
    expect(dmg6).toBeGreaterThan(dmg0);

    verdictEngine.drainAudioEvents();
    verdictEngine.input.bulletTimeHeld = true;
    for (let i = 0; i < 45; i++) verdictEngine.step(1 / 60);
    const btEvents = verdictEngine.drainAudioEvents();
    expect(btEvents.some((ev) => ev.type === 'bt_heartbeat')).toBe(true);
  });

  it('preserves headless GameEngine determinism across identical seeded runs', () => {
    const runSeeded = () => {
      const e = new GameEngine(987654);
      e.startRun('campaign', 'cascade', 987654);
      e.input.fireHeld = true;
      e.input.bulletTimeHeld = true;
      e.playAnchoredCard(0);
      e.playHandCard(0);
      const audioTypes: string[] = [];
      for (let i = 0; i < 40; i++) {
        e.step(1 / 60);
        for (const ev of e.drainAudioEvents()) {
          audioTypes.push(`${ev.type}:${ev.archetype ?? ''}:${ev.phase ?? ''}`);
        }
      }
      return {
        snap: e.getSnapshot(),
        audioTypes
      };
    };

    const runA = runSeeded();
    const runB = runSeeded();
    expect(runA.snap).toEqual(runB.snap);
    expect(runA.audioTypes).toEqual(runB.audioTypes);
  });
});
