import { describe, expect, it } from 'vitest';
import { getTelegraphDuration } from '../src/core/bossChoreography.ts';
import { GameEngine } from '../src/core/engine.ts';
import { generateChapterFloor } from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import { CHAPTERS, ENDLESS_AFFIXES, ENEMIES } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Victory Is Law — Encounter Roster, Boss Choreography & Event Choice System', () => {
  it('expands enemy roster to >=18 non-bosses, >=10 endless affixes, and registers every spriteId in RenderRegistry', () => {
    const nonBosses = ENEMIES.filter((e) => e.role !== 'boss');
    expect(nonBosses.length).toBeGreaterThanOrEqual(18);
    expect(ENDLESS_AFFIXES.length).toBeGreaterThanOrEqual(10);

    const registry = new RenderRegistry();
    for (const enemy of ENEMIES) {
      expect(
        registry.has(enemy.spriteId),
        `Missing enemy spriteId in RenderRegistry: ${enemy.spriteId}`
      ).toBe(true);
    }

    for (let ch = 1; ch <= 4; ch++) {
      const floor = generateChapterFloor(ch, new SeededRng(400 + ch));
      for (const room of floor.rooms.values()) {
        for (const h of room.hazards) {
          expect(
            registry.has(h.spriteId),
            `Missing hazard spriteId in RenderRegistry: ${h.spriteId}`
          ).toBe(true);
        }
      }
    }
  });

  it('activates Chapter 4 law_zone with measurable getStats() and projectile velocity changes', () => {
    const engine = new GameEngine(202704);
    engine.startRun('campaign', 'barrage', 202704);
    engine.loadChapter(4);

    const lawRoom = Array.from(engine.rooms.values()).find((r) =>
      r.hazards.some((h) => h.type === 'law_zone')
    );
    expect(lawRoom).toBeDefined();
    engine.enterRoom(lawRoom!.id, null);
    engine.enemies = [];
    engine.currentRoom.cleared = true;

    const zone = engine.currentRoom.hazards.find((h) => h.type === 'law_zone')!;
    expect(zone).toBeDefined();

    // Stand outside law_zone
    engine.player.x = 80;
    engine.player.y = 80;
    engine.step(1 / 60);
    expect(engine.playerInLawZone).toBe(false);
    const statsOutside = { ...engine.getStats() };
    const speedMulOutside = engine.getEffectiveLawProjectileSpeedMul(false);
    const friendlySpeedMulOutside = engine.getEffectiveLawProjectileSpeedMul(true);

    // Move inside law_zone
    engine.player.x = zone.x;
    engine.player.y = zone.y;
    engine.step(1 / 60);
    expect(engine.playerInLawZone).toBe(true);
    const statsInside = { ...engine.getStats() };
    const speedMulInside = engine.getEffectiveLawProjectileSpeedMul(false);
    const friendlySpeedMulInside = engine.getEffectiveLawProjectileSpeedMul(true);

    expect(statsInside.critChance).toBeGreaterThan(statsOutside.critChance);
    expect(statsInside.genCardBonus).toBeGreaterThan(statsOutside.genCardBonus);
    expect(speedMulInside).toBeGreaterThan(speedMulOutside);
    expect(friendlySpeedMulInside).toBeGreaterThan(friendlySpeedMulOutside);

    // Leaving clears aura cleanly
    engine.player.x = 80;
    engine.player.y = 80;
    engine.step(1 / 60);
    expect(engine.playerInLawZone).toBe(false);
    expect(engine.getStats().genCardBonus).toBe(statsOutside.genCardBonus);
  });

  it('opens a 3-choice risk-reward dialog when triggering a hazard room altar and resolves all 3 choices cleanly', () => {
    // Test all 3 choices: 0 (blood forge), 1 (law pact), 2 (elite trial)
    for (let choiceIdx = 0; choiceIdx < 3; choiceIdx++) {
      const engine = new GameEngine(7100 + choiceIdx);
      engine.startRun('campaign', 'cascade', 7100 + choiceIdx);
      const hazardRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'hazard');
      expect(hazardRoom).toBeDefined();
      engine.enterRoom(hazardRoom!.id, null);

      const altar = engine.currentRoom.hazards.find((h) => h.type === 'sacrifice_altar');
      expect(altar, 'Every hazard room should contain an interactive sacrifice_altar').toBeDefined();
      expect(altar!.used).toBe(false);

      // Step onto altar -> enters reward phase with 3 distinct options
      engine.player.x = altar!.x;
      engine.player.y = altar!.y;
      engine.step(1 / 60);
      expect(altar!.used).toBe(true);
      expect(engine.phase).toBe('reward');
      expect(engine.rewards.length).toBe(3);

      const goldBefore = engine.player.gold;
      const enemiesBefore = engine.enemies.length;
      const ok = engine.pickReward(choiceIdx);
      expect(ok).toBe(true);
      expect(engine.phase).toBe('playing');

      if (choiceIdx === 0) {
        expect(engine.player.gold).toBeGreaterThan(goldBefore);
      } else if (choiceIdx === 1) {
        expect(engine.activeLawMod).not.toBeNull();
        expect(engine.getEffectiveLawProjectileSpeedMul(false)).toBeGreaterThan(1);
      } else {
        expect(engine.player.gold).toBeGreaterThan(goldBefore);
        expect(engine.enemies.length).toBeGreaterThan(enemiesBefore);
        expect(engine.currentRoom.hazardAltarTrial).toBe(true);
      }

      // Standing on the used altar must NOT re-trigger modal (zero deadlock)
      engine.step(1 / 60);
      expect(engine.phase).toBe('playing');
    }
  });

  it('spawns dual-core boss_twin_paradox with synchronized HP, alternating invulnSec, and clean room clear on defeat', () => {
    const engine = new GameEngine(30303);
    engine.startRun('campaign', 'verdict', 30303);
    engine.loadChapter(3);

    const bossRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'boss')!;
    expect(bossRoom).toBeDefined();
    engine.enterRoom(bossRoom.id, null);

    const twins = engine.enemies.filter((e) => e.defId === 'boss_twin_paradox');
    expect(twins.length).toBe(2);
    expect(twins[0].sharedHpGroupId).toBeDefined();
    expect(twins[0].sharedHpGroupId).toBe(twins[1].sharedHpGroupId);
    expect(twins[0].twinCoreIndex).toBe(0);
    expect(twins[1].twinCoreIndex).toBe(1);
    expect(getTelegraphDuration(twins[0])).toBeGreaterThanOrEqual(0.55);

    // Step forward to observe alternating invulnerability windows
    let sawCore0Shielded = false;
    let sawCore1Shielded = false;
    for (let i = 0; i < 420; i++) {
      engine.player.invulnTimer = 1; // keep player alive during choreography check
      engine.step(1 / 60);
      if (twins[0].invulnSec > 0 && twins[1].invulnSec === 0) sawCore0Shielded = true;
      if (twins[1].invulnSec > 0 && twins[0].invulnSec === 0) sawCore1Shielded = true;
    }
    expect(sawCore0Shielded).toBe(true);
    expect(sawCore1Shielded).toBe(true);

    // Damage the vulnerable core -> HP stays synchronized across both cores
    const vulnerable = twins.find((t) => t.invulnSec === 0)!;
    const other = twins.find((t) => t !== vulnerable)!;
    vulnerable.shield = 0;
    const hpBefore = vulnerable.hp;
    engine.projectiles.spawn({
      friendly: true,
      x: vulnerable.x,
      y: vulnerable.y,
      vx: 10,
      vy: 0,
      radius: 12,
      damage: 500,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 1,
      spriteId: 'proj_player_bolt'
    });
    engine.step(1 / 60);
    expect(vulnerable.hp).toBeLessThan(hpBefore);
    expect(other.hp).toBe(vulnerable.hp);

    // Lethal hit on vulnerable core removes BOTH cores and clears the boss room cleanly
    vulnerable.shield = 0;
    engine.projectiles.spawn({
      friendly: true,
      x: vulnerable.x,
      y: vulnerable.y,
      vx: 10,
      vy: 0,
      radius: 12,
      damage: vulnerable.hp + 9999,
      isCrit: true,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 1,
      spriteId: 'proj_player_bolt'
    });
    engine.step(1 / 60);
    expect(engine.enemies.length).toBe(0);
    expect(engine.currentRoom.cleared).toBe(true);
  });

  it('mutates runtime activeLawMod on boss_destined_fate Phases 2 and 3 without mutating immutable CHAPTERS data', () => {
    const originalCh4Law = JSON.stringify(CHAPTERS[3].lawMod);
    const engine = new GameEngine(40404);
    engine.startRun('campaign', 'swarm', 40404);
    engine.loadChapter(4);

    const bossRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'boss')!;
    engine.enterRoom(bossRoom.id, null);
    const boss = engine.enemies.find((e) => e.defId === 'boss_destined_fate')!;
    expect(boss).toBeDefined();
    expect(getTelegraphDuration(boss)).toBeGreaterThanOrEqual(0.55);
    expect(engine.activeLawMod).toBeNull();

    const statsP1 = { ...engine.getStats() };
    const speedP1 = engine.getEffectiveLawProjectileSpeedMul(false);

    // Spawn enemy bullets across arena to verify bullet-clearing on phase transition
    for (let i = 0; i < 5; i++) {
      engine.projectiles.spawn({
        friendly: false,
        x: 200 + i * 140,
        y: 300,
        vx: 120,
        vy: 0,
        radius: 6,
        damage: 10,
        isCrit: false,
        pierceLeft: 0,
        bouncesLeft: 0,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 3,
        spriteId: 'proj_enemy_orb'
      });
    }

    // Trigger Phase 2
    boss.hp = boss.maxHp * 0.6;
    engine.step(1 / 60);
    expect(boss.phase).toBe(2);
    expect(engine.activeLawMod?.id).toBe('fate_phase2_accel');
    expect(engine.projectiles.activeItems.filter((p) => p.active && !p.friendly).length).toBe(0);
    expect(engine.getStats().critChance).toBeGreaterThan(statsP1.critChance);
    expect(engine.getEffectiveLawProjectileSpeedMul(false)).toBeGreaterThan(speedP1);

    // Trigger Phase 3
    for (let k = 0; k < 5; k++) engine.step(1 / 60);
    boss.hp = boss.maxHp * 0.25;
    engine.step(1 / 60);
    expect(boss.phase).toBe(3);
    expect(engine.activeLawMod?.id).toBe('fate_phase3_collapse');
    expect(engine.getEffectiveLawProjectileSpeedMul(false)).toBeGreaterThan(speedP1 * 1.25);

    // Immutable CHAPTERS data remains completely untouched
    expect(JSON.stringify(CHAPTERS[3].lawMod)).toBe(originalCh4Law);
  });
});
