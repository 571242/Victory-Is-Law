import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/engine.ts';
import { generateEndlessFloor } from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import {
  buildForgeAltarOptions,
  buildHazardAltarOptions,
  buildLawSwitchOptions
} from '../src/core/roomEvents.ts';
import type { HazardType, RoomType } from '../src/core/types.ts';
import { CHAPTERS } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Victory Is Law — 12 Chapter Hazards, Themed Room Events & Endless Rotation', () => {
  it('assigns 12 unique functional hazards across 4 chapters (3 per chapter, zero reuse) and registers all 4 new spriteIds', () => {
    expect(CHAPTERS.length).toBe(4);
    const allHazards: HazardType[] = [];
    for (const ch of CHAPTERS) {
      expect(ch.hazards.length).toBe(3);
      expect(new Set(ch.hazards).size).toBe(3);
      allHazards.push(...ch.hazards);
    }
    const uniqueHazards = new Set(allHazards);
    expect(uniqueHazards.size).toBe(12);
    expect(uniqueHazards.has('cryo_field')).toBe(true);
    expect(uniqueHazards.has('gravity_well')).toBe(true);
    expect(uniqueHazards.has('sanction_pillar')).toBe(true);
    expect(uniqueHazards.has('chrono_rift')).toBe(true);

    const registry = new RenderRegistry();
    const newSpriteIds = [
      'hazard_cryo_field',
      'hazard_gravity_well',
      'hazard_sanction_pillar',
      'hazard_chrono_rift'
    ];
    for (const id of newSpriteIds) {
      expect(registry.has(id), `Missing RenderRegistry vector for ${id}`).toBe(true);
    }

    // Preserve registerImage reskinning contract
    const fakeImg = {} as HTMLImageElement;
    registry.registerImage('hazard_cryo_field', { image: fakeImg });
    expect(registry.has('hazard_cryo_field')).toBe(true);
  });

  it('returns chapter-distinct forge altar, law switch, and hazard altar options for chapters 1 through 4', () => {
    const forgeTitles = new Set<string>();
    const lawIds = new Set<string>();
    const hazardAltarTitles = new Set<string>();
    const altarPactIds = new Set<string>();

    for (let ch = 1; ch <= 4; ch++) {
      const forge = buildForgeAltarOptions(ch);
      const law = buildLawSwitchOptions(ch);
      const altar = buildHazardAltarOptions(ch);
      expect(forge.length).toBe(3);
      expect(law.length).toBe(3);
      expect(altar.length).toBe(3);

      for (const opt of forge) forgeTitles.add(opt.title);
      for (const opt of law) lawIds.add(opt.refId);
      for (const opt of altar) hazardAltarTitles.add(opt.title);
      altarPactIds.add(altar[1].refId);
    }

    expect(forgeTitles.size).toBe(12);
    expect(lawIds.size).toBe(12);
    expect(hazardAltarTitles.size).toBe(12);
    expect(altarPactIds.size).toBe(4);
  });

  it('executes runtime mechanics for cryo_field, gravity_well, sanction_pillar, and chrono_rift with finite math', () => {
    // 1) cryo_field slows enemies and enemy projectiles
    const e1 = new GameEngine(1101);
    e1.startRun('campaign', 'barrage', 1101);
    const ch1Hazard = Array.from(e1.rooms.values()).find((r) => r.type === 'hazard')!;
    e1.enterRoom(ch1Hazard.id, 'S');
    const cryo = e1.currentRoom.hazards.find((h) => h.type === 'cryo_field')!;
    expect(cryo).toBeDefined();
    const enemy = e1.enemies[0];
    enemy.x = cryo.x;
    enemy.y = cryo.y;
    const ep = e1.projectiles.spawn({
      friendly: false,
      x: cryo.x,
      y: cryo.y,
      vx: 200,
      vy: 0,
      radius: 6,
      damage: 5,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 3,
      spriteId: 'proj_enemy_orb'
    });
    const epXBefore = ep.x;
    e1.step(0.1);
    expect(enemy.slowSec).toBeGreaterThan(0);
    expect(enemy.slowMul).toBeLessThan(1);
    expect(ep.x - epXBefore).toBeLessThan(16); // slowed from 20px (200 * 0.1) to ~11px

    // 2) gravity_well pulls enemies inward and bends friendly projectiles for bonus damage
    const e3 = new GameEngine(3303);
    e3.startRun('campaign', 'cascade', 3303);
    e3.loadChapter(3);
    const ch3Hazard = Array.from(e3.rooms.values()).find((r) => r.type === 'hazard')!;
    e3.enterRoom(ch3Hazard.id, 'S');
    const well = e3.currentRoom.hazards.find((h) => h.type === 'gravity_well')!;
    expect(well).toBeDefined();
    const pulledEnemy = e3.enemies[0];
    pulledEnemy.x = well.x + 110;
    pulledEnemy.y = well.y;
    pulledEnemy.speed = 0;
    const distBefore = Math.hypot(pulledEnemy.x - well.x, pulledEnemy.y - well.y);
    const fp = e3.projectiles.spawn({
      friendly: true,
      x: well.x - 40,
      y: well.y - 30,
      vx: 0,
      vy: 300,
      radius: 6,
      damage: 100,
      isCrit: false,
      pierceLeft: 2,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });
    e3.step(0.05);
    const distAfter = Math.hypot(pulledEnemy.x - well.x, pulledEnemy.y - well.y);
    expect(distAfter).toBeLessThan(distBefore);
    expect(fp.damage).toBeCloseTo(118, 0);
    expect(Math.abs(fp.vx)).toBeGreaterThan(0);

    // 3) sanction_pillar fires radial judgment pulse & overloads when shot; 4) chrono_rift boosts BT & verdict stacks
    const e4 = new GameEngine(4404);
    e4.startRun('campaign', 'verdict', 4404);
    e4.loadChapter(4);
    const ch4Hazard = Array.from(e4.rooms.values()).find((r) => r.type === 'hazard')!;
    e4.enterRoom(ch4Hazard.id, 'S');
    const pillar = e4.currentRoom.hazards.find((h) => h.type === 'sanction_pillar')!;
    const rift = e4.currentRoom.hazards.find((h) => h.type === 'chrono_rift')!;
    expect(pillar).toBeDefined();
    expect(rift).toBeDefined();

    // Chrono rift accelerates BT gain and builds verdict stacks
    e4.player.x = 80;
    e4.player.y = 80;
    e4.step(1 / 60);
    const btGainOutside = e4.getStats().btGainMul;
    e4.player.x = rift.x;
    e4.player.y = rift.y;
    e4.player.invulnTimer = 5;
    e4.player.verdictStacks = 0;
    for (let i = 0; i < 65; i++) e4.step(1 / 60);
    expect(e4.playerInChronoRift).toBe(true);
    expect(e4.getStats().btGainMul).toBeGreaterThan(btGainOutside);
    expect(e4.player.verdictStacks).toBeGreaterThanOrEqual(1);

    // Sanction pillar radial pulse
    pillar.timer = 2.58;
    const enemyProjBefore = e4.projectiles.activeItems.filter((p) => p.active && !p.friendly).length;
    e4.step(0.05);
    const enemyProjAfter = e4.projectiles.activeItems.filter((p) => p.active && !p.friendly).length;
    expect(enemyProjAfter).toBeGreaterThan(enemyProjBefore);

    // Sanction pillar overload when shot by friendly projectile
    const nearEnemy = e4.enemies[0];
    nearEnemy.x = pillar.x + 60;
    nearEnemy.y = pillar.y;
    const hpBeforeOverload = nearEnemy.hp;
    e4.projectiles.spawn({
      friendly: true,
      x: pillar.x,
      y: pillar.y,
      vx: 10,
      vy: 0,
      radius: 10,
      damage: pillar.hp + 50,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 1,
      spriteId: 'proj_player_bolt'
    });
    e4.step(1 / 60);
    expect(pillar.active).toBe(false);
    expect(nearEnemy.hp).toBeLessThan(hpBeforeOverload);
    expect(Number.isFinite(nearEnemy.hp)).toBe(true);
  });

  it('triggers forge_altar_prop and law_switch_prop on proximity (once) and activates gauntlet_sigil combat aura', () => {
    const engine = new GameEngine(5505);
    engine.startRun('campaign', 'barrage', 5505);
    engine.loadChapter(2);
    const rooms = Array.from(engine.rooms.values());

    // Forge altar entered via door does NOT auto-open modal
    const forgeRoom = rooms.find((r) => r.type === 'forge_altar')!;
    engine.enterRoom(forgeRoom.id, 'S');
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('playing');
    const forgeProp = engine.currentRoom.hazards.find((h) => h.type === 'forge_altar_prop')!;
    expect(forgeProp.used).toBe(false);

    // Walking onto forge_altar_prop opens chapter 2 themed forge modal once
    engine.player.x = forgeProp.x;
    engine.player.y = forgeProp.y;
    engine.step(1 / 60);
    expect(forgeProp.used).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.rewards[0].title).toContain('工坊熔炉');
    engine.pickReward(2);
    expect(engine.phase).toBe('playing');
    // Stepping again does not re-open
    engine.step(1 / 60);
    expect(engine.phase).toBe('playing');

    // Law switch entered via door does NOT auto-open modal
    const lawRoom = rooms.find((r) => r.type === 'law_switch')!;
    engine.enterRoom(lawRoom.id, 'S');
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('playing');
    const lawProp = engine.currentRoom.hazards.find((h) => h.type === 'law_switch_prop')!;
    expect(lawProp.used).toBe(false);

    engine.player.x = lawProp.x;
    engine.player.y = lawProp.y;
    engine.step(1 / 60);
    expect(lawProp.used).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.rewards[0].refId).toBe('law_foundry_piston');
    engine.pickReward(0);
    expect(engine.phase).toBe('playing');
    expect(engine.activeBattlefieldLaw?.id).toBe('law_foundry_piston');

    // Gauntlet sigil boosts attack speed & BT gain during active gauntlet combat
    const gauntletRoom = rooms.find((r) => r.type === 'gauntlet')!;
    engine.enterRoom(gauntletRoom.id, 'S');
    expect(engine.currentRoom.cleared).toBe(false);
    expect(engine.enemies.length).toBeGreaterThan(0);
    const sigil = engine.currentRoom.hazards.find((h) => h.type === 'gauntlet_sigil')!;
    expect(sigil).toBeDefined();

    engine.player.x = 80;
    engine.player.y = 80;
    engine.step(1 / 60);
    expect(engine.playerInGauntletSigil).toBe(false);
    const statsOut = { ...engine.getStats() };

    engine.player.x = sigil.x;
    engine.player.y = sigil.y;
    engine.step(1 / 60);
    expect(engine.playerInGauntletSigil).toBe(true);
    const statsIn = { ...engine.getStats() };
    expect(statsIn.fireRateMul).toBeGreaterThan(statsOut.fireRateMul);
    expect(statsIn.btGainMul).toBeGreaterThan(statsOut.btGainMul);
  });

  it('rotates Endless Tower across all 6 room types over 15 floors, keeps boss cadence, and guards floor advancement', () => {
    const rng = new SeededRng(7777);
    const seenTypes = new Set<RoomType>();

    for (let f = 1; f <= 15; f++) {
      const spec = generateEndlessFloor(f, rng);
      seenTypes.add(spec.room.type);
      if (f % 3 === 0) {
        expect(spec.isBossFloor).toBe(true);
        expect(spec.room.type).toBe('boss');
      } else {
        expect(spec.isBossFloor).toBe(false);
        expect(spec.room.type).not.toBe('boss');
      }
      // Invariant: never spawn cleared === false with zero enemies
      if (!spec.room.cleared) {
        expect(spec.room.enemyWaveIds.length).toBeGreaterThan(0);
      }
    }

    expect(seenTypes).toEqual(
      new Set<RoomType>([
        'boss',
        'combat',
        'hazard',
        'gauntlet',
        'forge_altar',
        'law_switch',
        'shop',
        'treasure'
      ])
    );
    expect(generateEndlessFloor(105, new SeededRng(105)).isBossFloor).toBe(true);
    expect(generateEndlessFloor(105, new SeededRng(105)).room.type).toBe('boss');

    // Mid-combat sacrifice_altar in Endless hazard floor (floor 2) must NOT skip floor
    const engine = new GameEngine(8808);
    engine.startRun('endless', 'barrage', 8808);
    engine.loadEndlessFloor(2);
    expect(engine.currentRoom.type).toBe('hazard');
    const altar = engine.currentRoom.hazards.find((h) => h.type === 'sacrifice_altar')!;
    expect(altar).toBeDefined();
    engine.player.x = altar.x;
    engine.player.y = altar.y;
    engine.step(1 / 60);
    expect(engine.phase).toBe('reward');
    engine.pickReward(0);
    expect(engine.phase).toBe('playing');
    expect(engine.endlessFloor).toBe(2); // stayed on floor 2!

    // Non-combat forge_altar Endless floor (floor 5) advances on pickReward, and law_switch (floor 7) advances on north door or skipReward
    engine.loadEndlessFloor(5);
    expect(engine.currentRoom.type).toBe('forge_altar');
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('playing');
    const forgeProp = engine.currentRoom.hazards.find((h) => h.type === 'forge_altar_prop')!;
    engine.player.x = forgeProp.x;
    engine.player.y = forgeProp.y;
    engine.step(1 / 60);
    expect(engine.phase).toBe('reward');
    engine.pickReward(2);
    expect(engine.endlessFloor).toBe(6);

    engine.loadEndlessFloor(7);
    expect(engine.currentRoom.type).toBe('law_switch');
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.moveThroughDoor('N')).toBe(true);
    expect(engine.endlessFloor).toBe(8);
  });
});
