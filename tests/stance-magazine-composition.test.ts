import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { MAGAZINE_CONFIG, computeHeatSoftPenalties } from '../src/core/magazine.ts';
import { SeededRng } from '../src/core/rng.ts';
import {
  composeChamberVolleyWithStance,
  resolvePrimaryVolleyFromStance
} from '../src/core/weaponBackstabRevive.ts';
import { CARD_MAP, getCardDef } from '../src/data/index.ts';

const ALL_STANCE_CARD_IDS = [
  'weapon_shotgun_stance',
  'weapon_railgun_stance',
  'weapon_gatling_stance',
  'weapon_sniper_stance',
  'weapon_plasma_cannon_stance',
  'weapon_blade_gun_stance',
  'weapon_ricochet_carbine_stance',
  'weapon_mortar_stance'
] as const;

function playCardById(engine: GameEngine, cardId: string): boolean {
  const inst = createCardInstance(cardId);
  engine.deck.hand.push(inst);
  engine.player.energy = engine.player.maxEnergy;
  const idx = engine.deck.hand.indexOf(inst);
  return engine.playHandCard(idx);
}

describe('Weapon Stance + Barrage Magazine Ballistics Composition', () => {
  it('composes all 8 weapon stances with chambered Barrage mag_* cards, rotating hand and building barrelHeat', () => {
    for (const stanceCardId of ALL_STANCE_CARD_IDS) {
      const engine = new GameEngine(7001);
      engine.startRun('campaign', 'barrage', 7001);
      engine.enemies = [];
      engine.player.x = 480;
      engine.player.y = 300;
      engine.input.aimX = 760;
      engine.input.aimY = 300;

      // Activate stance
      expect(playCardById(engine, stanceCardId)).toBe(true);
      const expectedSpec = CARD_MAP.get(stanceCardId)!.effects.setWeaponStance!;
      expect(engine.player.weaponStance?.spec.stanceId).toBe(expectedSpec.stanceId);

      // Load chambered Barrage ballistic cards into hand (isolate single chamber fire from RAPID_WEAVE)
      engine.player.playMode = 'DEPLOY_COMMAND';
      engine.deck.anchored = [];
      engine.deck.hand = [
        createCardInstance('mag_tracer_primer'),
        createCardInstance('mag_overdrive_accel'),
        createCardInstance('mag_rail_finisher')
      ];
      engine.player.energy = engine.player.maxEnergy;
      engine.player.fireCooldown = 0;
      engine.player.magazine.barrelHeat = 0;
      engine.projectiles.reset();

      const cardsPlayedBefore = engine.getSnapshot().stats.cardsPlayed;
      const xBefore = engine.player.x;
      engine.input.fireHeld = true;
      engine.step(1 / 60);
      engine.input.fireHeld = false;

      // Chamber card executed, hand rotated, and barrelHeat incremented
      expect(engine.getSnapshot().stats.cardsPlayed).toBe(cardsPlayedBefore + 1);
      expect(engine.deck.hand[0].defId).toBe('mag_overdrive_accel');
      expect(engine.player.magazine.barrelHeat).toBeGreaterThan(0);
      expect(engine.player.magazine.lastBulletRole).toBe('primer');

      // Stance geometry, spriteId, recoil, and sustainedShots preserved
      expect(engine.projectiles.activeCount).toBeGreaterThanOrEqual(
        expectedSpec.projectileCount
      );
      expect(engine.projectiles.activeItems[0].spriteId).toBe(expectedSpec.spriteId);
      expect(engine.player.weaponStance!.sustainedShots).toBe(1);
      if (expectedSpec.recoilImpulse > 0) {
        expect(engine.player.x).toBeLessThan(xBefore);
      }
      if ((expectedSpec.bounces ?? 0) > 0) {
        expect(engine.projectiles.activeItems[0].bouncesLeft).toBeGreaterThanOrEqual(
          expectedSpec.bounces!
        );
      }
      if ((expectedSpec.pierce ?? 0) > 0) {
        expect(engine.projectiles.activeItems[0].pierceLeft).toBeGreaterThanOrEqual(
          expectedSpec.pierce!
        );
      }
    }
  });

  it('advances primer -> accelerator -> finisher combos with bounded multipliers and honors gyro recoil cancel while stance is active', () => {
    const engine = new GameEngine(7002);
    engine.startRun('campaign', 'barrage', 7002);
    engine.enemies = [];
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 760;
    engine.input.aimY = 300;

    expect(playCardById(engine, 'weapon_shotgun_stance')).toBe(true);
    engine.deck.hand = [
      createCardInstance('mag_tracer_primer'),
      createCardInstance('mag_overdrive_accel'),
      createCardInstance('mag_rail_finisher')
    ];
    engine.player.energy = 6;

    // Shot 1: primer -> comboTier 1
    engine.player.fireCooldown = 0;
    engine.projectiles.reset();
    engine.input.fireHeld = true;
    engine.step(1 / 60);
    expect(engine.player.magazine.comboTier).toBe(1);
    expect(engine.player.magazine.lastBulletRole).toBe('primer');
    expect(engine.projectiles.activeCount).toBeGreaterThanOrEqual(6);
    expect(engine.projectiles.activeItems[0].spriteId).toBe('proj_buckshot');

    // Shot 2: accelerator -> comboTier 2
    engine.player.fireCooldown = 0;
    engine.projectiles.reset();
    engine.step(1 / 60);
    expect(engine.player.magazine.comboTier).toBe(2);
    expect(engine.player.magazine.lastBulletRole).toBe('accelerator');

    // Shot 3: finisher -> climax discharge with bounded comboDamageMul, then resets comboTier to 0
    engine.player.fireCooldown = 0;
    engine.projectiles.reset();
    engine.step(1 / 60);
    engine.input.fireHeld = false;
    expect(engine.player.magazine.lastBulletRole).toBe('finisher');
    expect(engine.player.magazine.comboDamageMul).toBeGreaterThan(1.5);
    expect(engine.player.magazine.comboDamageMul).toBeLessThanOrEqual(
      MAGAZINE_CONFIG.maxComboDamageMul
    );
    expect(engine.player.magazine.comboTier).toBe(0);
    expect(engine.player.magazine.barrelHeat).toBeGreaterThan(0);

    // Gyro dampener cancels recoil on the next composed stance shot
    engine.deck.hand = [
      createCardInstance('mag_gyro_dampener'),
      createCardInstance('mag_nova_finisher')
    ];
    engine.player.energy = 6;
    engine.player.fireCooldown = 0;
    engine.input.fireHeld = true;
    engine.step(1 / 60);
    expect(engine.player.magazine.nextRoundRecoilCancel).toBe(true);

    engine.player.x = 480;
    engine.player.y = 300;
    engine.player.magazine.recoilVelX = 0;
    engine.player.magazine.recoilVelY = 0;
    engine.player.fireCooldown = 0;
    engine.step(1 / 60);
    engine.input.fireHeld = false;
    expect(engine.player.x).toBe(480);
  });

  it('keeps Blade Gun hybrid slash active during composed chamber firing', () => {
    const engine = new GameEngine(7003);
    engine.startRun('campaign', 'barrage', 7003);
    const rng = new SeededRng(7003);
    const target = spawnEnemyEntity('dash_striker', 540, 300, 10, 1, 1, [], rng);
    engine.enemies = [target];
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 560;
    engine.input.aimY = 300;

    expect(playCardById(engine, 'weapon_blade_gun_stance')).toBe(true);
    engine.deck.hand = [createCardInstance('mag_tracer_primer')];
    engine.player.fireCooldown = 0;
    const hpBefore = target.hp;

    engine.input.fireHeld = true;
    engine.step(1 / 60);
    engine.input.fireHeld = false;

    expect(target.hp).toBeLessThan(hpBefore);
    expect(engine.player.magazine.barrelHeat).toBeGreaterThan(0);
    expect(engine.bursts.some((b) => b.kind === 'slash')).toBe(true);
  });

  it('keeps chamber cycling active when RAPID_WEAVE auto-plays a common stance card and does not toggle it off', () => {
    const engine = new GameEngine(7004);
    engine.startRun('campaign', 'barrage', 7004);
    engine.enemies = [];
    engine.player.playMode = 'RAPID_WEAVE';
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 760;
    engine.input.aimY = 300;
    engine.deck.anchored = [];
    engine.deck.hand = [
      createCardInstance('mag_tracer_primer'),
      createCardInstance('weapon_gatling_stance'),
      createCardInstance('mag_overdrive_accel'),
      createCardInstance('mag_rail_finisher')
    ];
    engine.player.energy = 6;
    engine.player.fireCooldown = 0;

    engine.input.fireHeld = true;
    for (let i = 0; i < 45; i++) {
      engine.step(1 / 60);
    }
    engine.input.fireHeld = false;

    expect(engine.player.weaponStance?.spec.stanceId).toBe('gatling');
    expect(engine.player.magazine.barrelHeat).toBeGreaterThan(0);
    expect(engine.getSnapshot().stats.cardsPlayed).toBeGreaterThanOrEqual(4);

    // Put another copy of the same active stance card in hand; RAPID_WEAVE must not toggle it off
    engine.deck.hand = [createCardInstance('weapon_gatling_stance')];
    engine.player.energy = 6;
    engine.player.fireCooldown = 0;
    engine.input.fireHeld = true;
    for (let i = 0; i < 40; i++) {
      engine.step(1 / 60);
    }
    engine.input.fireHeld = false;
    expect(engine.player.weaponStance?.spec.stanceId).toBe('gatling');
  });

  it('scales fallback stance fire intervals with computeHeatSoftPenalties when no chambered ballistic card is playable', () => {
    const engine = new GameEngine(7005);
    engine.startRun('campaign', 'barrage', 7005);
    engine.enemies = [];
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 760;
    engine.input.aimY = 300;

    expect(playCardById(engine, 'weapon_gatling_stance')).toBe(true);
    // Empty hand so fallback stance fire runs
    engine.deck.hand = [];
    engine.deck.drawPile = [];
    engine.deck.discardPile = [];

    // Cool barrel shot
    engine.player.magazine.barrelHeat = 0;
    engine.player.fireCooldown = 0;
    engine.input.fireHeld = true;
    engine.step(1 / 60);
    const coolCooldown = engine.player.fireCooldown;

    // Hot barrel shot
    engine.player.magazine.barrelHeat = MAGAZINE_CONFIG.maxHeat;
    const expectedPen = computeHeatSoftPenalties(engine.player.magazine);
    expect(expectedPen.cadenceScale).toBeGreaterThan(1.3);
    engine.player.fireCooldown = 0;
    engine.step(1 / 60);
    engine.input.fireHeld = false;
    const hotCooldown = engine.player.fireCooldown;

    expect(hotCooldown).toBeGreaterThan(coolCooldown * 1.25);
  });

  it('clears weaponStance back to null via re-playing the same stance card or calling clearWeaponStance()', () => {
    const engine = new GameEngine(7006);
    engine.startRun('campaign', 'barrage', 7006);
    engine.enemies = [];
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 760;
    engine.input.aimY = 300;

    // Activate shotgun stance
    expect(playCardById(engine, 'weapon_shotgun_stance')).toBe(true);
    expect(engine.player.weaponStance?.spec.stanceId).toBe('shotgun');

    // Switching to a different stance still replaces cleanly
    expect(playCardById(engine, 'weapon_gatling_stance')).toBe(true);
    expect(engine.player.weaponStance?.spec.stanceId).toBe('gatling');

    // Re-playing the same active stance card toggles weaponStance back to null
    expect(playCardById(engine, 'weapon_gatling_stance')).toBe(true);
    expect(engine.player.weaponStance).toBeNull();

    // Primary fire returns to standard chamber firing (card's own spriteId)
    engine.deck.hand = [createCardInstance('mag_tracer_primer')];
    engine.player.fireCooldown = 0;
    engine.projectiles.reset();
    engine.input.fireHeld = true;
    engine.step(1 / 60);
    engine.input.fireHeld = false;
    expect(engine.projectiles.activeItems[0].spriteId).toBe('proj_mag_tracer');

    // Explicit clearWeaponStance() returns true when active, false when already null
    expect(playCardById(engine, 'weapon_shotgun_stance')).toBe(true);
    expect(engine.player.weaponStance?.spec.stanceId).toBe('shotgun');
    expect(engine.clearWeaponStance()).toBe(true);
    expect(engine.player.weaponStance).toBeNull();
    expect(engine.clearWeaponStance()).toBe(false);
  });

  it('keeps composeChamberVolleyWithStance finite and bounded under extreme Endless 100+ values', () => {
    const shotgunSpec = getCardDef('weapon_shotgun_stance').effects.setWeaponStance!;
    const stanceRes = resolvePrimaryVolleyFromStance(
      { spec: shotgunSpec, sustainedShots: 16, idleTimer: 0 },
      50,
      10,
      10,
      10
    );
    const finisherSpec = getCardDef('mag_rail_finisher').effects.fireProjectile!;

    const extreme = composeChamberVolleyWithStance(
      finisherSpec,
      stanceRes,
      1e280,
      100,
      5,
      5,
      5
    );
    expect(Number.isFinite(extreme.damageMul)).toBe(true);
    expect(Number.isNaN(extreme.damageMul)).toBe(false);
    expect(extreme.count).toBeLessThanOrEqual(40);
    expect(extreme.spreadDeg).toBeLessThanOrEqual(95);

    const nanSafe = composeChamberVolleyWithStance(
      { ...finisherSpec, damageMul: Number.NaN },
      stanceRes,
      Number.POSITIVE_INFINITY
    );
    expect(Number.isFinite(nanSafe.damageMul)).toBe(true);
    expect(nanSafe.damageMul).toBeGreaterThanOrEqual(0.1);
  });
});
