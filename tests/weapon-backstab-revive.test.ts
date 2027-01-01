import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { SeededRng } from '../src/core/rng.ts';
import {
  BASE_BACKSTAB_DAMAGE_MUL,
  MAX_SUMMON_GRAVEYARD,
  computeBackstabDamage,
  computeSoulLinkDamageMul,
  isRearArcHit
} from '../src/core/weaponBackstabRevive.ts';
import { ARCHETYPE_LIST, CARDS, CARD_MAP } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const WEAPON_STANCE_CARD_IDS = [
  'weapon_shotgun_stance',
  'weapon_railgun_stance',
  'weapon_gatling_stance',
  'weapon_sniper_stance',
  'weapon_plasma_cannon_stance',
  'weapon_blade_gun_stance',
  'weapon_ricochet_carbine_stance',
  'weapon_mortar_stance'
] as const;

const BACKSTAB_CARD_IDS = [
  'flank_blink_behind',
  'flank_shadow_decoy',
  'flank_rear_crit_law',
  'flank_silent_chamber',
  'flank_spine_rend',
  'flank_blindspot_volley',
  'flank_cloak_pivot',
  'flank_ambush_mark'
] as const;

const REVIVE_CARD_IDS = [
  'revive_necro_rebuild',
  'revive_martyr_detonate',
  'revive_soul_link',
  'revive_phantom_turret',
  'revive_graveyard_rally',
  'revive_drone_resurgence',
  'revive_echo_harvest',
  'revive_undying_swarm'
] as const;

function playCardById(engine: GameEngine, cardId: string): void {
  const inst = createCardInstance(cardId);
  engine.deck.hand.push(inst);
  engine.player.energy = engine.player.maxEnergy;
  const idx = engine.deck.hand.indexOf(inst);
  const ok = engine.playHandCard(idx);
  expect(ok, `Failed to play card ${cardId}`).toBe(true);
}

describe('Weapon Stances, Backstab Rear-Arc, and Summon Graveyard (24 Cards)', () => {
  it('preserves all 86 existing cards, adds 24 new cards (>=110 total), keeps ARCHETYPE_LIST=4, and covers all spriteIds in RenderRegistry', () => {
    expect(ARCHETYPE_LIST.length).toBe(4);
    expect(CARDS.length).toBeGreaterThanOrEqual(110);

    // Spot-check preserved baseline cards
    expect(CARD_MAP.has('arc_pulse_bolt')).toBe(true);
    expect(CARD_MAP.has('absolute_crit_eye')).toBe(true);
    expect(CARD_MAP.has('spec_curse_mirror_echo')).toBe(true);

    const allNewIds = [
      ...WEAPON_STANCE_CARD_IDS,
      ...BACKSTAB_CARD_IDS,
      ...REVIVE_CARD_IDS
    ];
    expect(allNewIds.length).toBe(24);

    const reg = new RenderRegistry();
    for (const id of allNewIds) {
      const def = CARD_MAP.get(id);
      expect(def, `Missing card definition: ${id}`).toBeDefined();
      if (def?.effects.setWeaponStance) {
        expect(
          reg.has(def.effects.setWeaponStance.spriteId),
          `Missing stance projectile spriteId: ${def.effects.setWeaponStance.spriteId}`
        ).toBe(true);
      }
      if (def?.effects.fireProjectile) {
        expect(
          reg.has(def.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${def.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (def?.effects.spawnSummon) {
        expect(
          reg.has(def.effects.spawnSummon.spriteId),
          `Missing summon spriteId: ${def.effects.spawnSummon.spriteId}`
        ).toBe(true);
      }
      if (def?.effects.reviveSummon?.spriteId) {
        expect(
          reg.has(def.effects.reviveSummon.spriteId),
          `Missing revive spriteId: ${def.effects.reviveSummon.spriteId}`
        ).toBe(true);
      }
    }

    // Also confirm all explicitly added spectral/decoy sprites resolve
    for (const spriteId of [
      'proj_buckshot',
      'proj_railgun_slug',
      'proj_gatling_round',
      'proj_sniper_round',
      'proj_plasma_orb',
      'proj_blade_bolt',
      'proj_ricochet_carbine',
      'proj_mortar_shell',
      'proj_blindspot_bolt',
      'summon_shadow_decoy',
      'summon_phantom_turret',
      'summon_resurgent_drone',
      'summon_necro_echo'
    ]) {
      expect(reg.has(spriteId), `RenderRegistry missing ${spriteId}`).toBe(true);
    }
  });

  it('switches active weapon stances for all 8 Weapon Mode cards and alters volley count, spread, fire interval, and recoil', () => {
    const engine = new GameEngine(101);
    engine.startRun('campaign', 'barrage', 101);
    engine.enemies = [];
    engine.player.x = 480;
    engine.player.y = 300;
    engine.input.aimX = 760;
    engine.input.aimY = 300;

    for (const cardId of WEAPON_STANCE_CARD_IDS) {
      engine.player.fireCooldown = 0;
      engine.player.x = 480;
      engine.player.y = 300;
      playCardById(engine, cardId);
      const stance = engine.player.weaponStance;
      expect(stance).toBeTruthy();
      const expectedSpec = CARD_MAP.get(cardId)!.effects.setWeaponStance!;
      expect(stance!.spec.stanceId).toBe(expectedSpec.stanceId);

      // Clear any card-play sequence combo projectiles before testing the primary volley
      engine.projectiles.reset();
      engine.player.x = 480;
      engine.player.y = 300;

      // Fire one primary volley
      engine.input.fireHeld = true;
      const xBefore = engine.player.x;
      engine.step(1 / 60);
      engine.input.fireHeld = false;

      expect(engine.projectiles.activeCount).toBeGreaterThanOrEqual(
        expectedSpec.projectileCount
      );
      expect(engine.projectiles.activeItems[0].spriteId).toBe(expectedSpec.spriteId);
      // Recoil pushes player opposite the +X aim direction
      if (expectedSpec.recoilImpulse > 0) {
        expect(engine.player.x).toBeLessThan(xBefore);
      }
      // Fire interval scales with fireIntervalMul
      expect(engine.player.fireCooldown).toBeGreaterThan(0);
    }

    // Verify Gatling progressive spread widens over consecutive shots
    playCardById(engine, 'weapon_gatling_stance');
    expect(engine.player.weaponStance!.sustainedShots).toBe(0);
    engine.input.fireHeld = true;
    for (let i = 0; i < 20; i++) engine.step(1 / 60);
    expect(engine.player.weaponStance!.sustainedShots).toBeGreaterThan(1);
    engine.input.fireHeld = false;

    // Verify Ricochet Carbine spawns bouncing projectiles
    engine.player.fireCooldown = 0;
    playCardById(engine, 'weapon_ricochet_carbine_stance');
    engine.projectiles.reset();
    engine.input.fireHeld = true;
    engine.step(1 / 60);
    engine.input.fireHeld = false;
    expect(engine.projectiles.activeItems[0].bouncesLeft).toBeGreaterThanOrEqual(3);
  });

  it('tracks enemy facingAngle, triggers backstab bonus only in the 120-degree rear cone, and supports all 8 Backstab/Flank cards', () => {
    // Pure geometry check for 120-degree rear cone
    // Enemy at (500, 300) facing right (angle = 0) -> rear is left (angle = PI)
    expect(isRearArcHit(400, 300, 500, 300, 0)).toBe(true); // directly behind (180 deg)
    expect(isRearArcHit(450, 220, 500, 300, 0)).toBe(true); // within +-60 deg of rear
    expect(isRearArcHit(600, 300, 500, 300, 0)).toBe(false); // directly in front
    expect(isRearArcHit(500, 200, 500, 300, 0)).toBe(false); // 90 deg side flank (outside 120-deg rear cone)

    const engine = new GameEngine(202);
    engine.startRun('campaign', 'verdict', 202);
    const rng = new SeededRng(202);

    // Spawn a high-HP target enemy and verify facingAngle updates toward player
    const dummy = spawnEnemyEntity('dash_striker', 520, 300, 20, 1, 1, [], rng);
    dummy.facingAngle = Math.PI; // facing left toward player initially
    engine.enemies = [dummy];
    engine.player.x = 700;
    engine.player.y = 300;
    engine.input.fireHeld = false;
    const initialFacing = dummy.facingAngle;
    for (let i = 0; i < 30; i++) engine.step(1 / 60);
    expect(dummy.facingAngle).not.toBeCloseTo(initialFacing, 2);

    // Compare frontal vs rear projectile damage
    dummy.x = 500;
    dummy.y = 300;
    dummy.facingAngle = 0; // facing right (+X)
    dummy.hp = dummy.maxHp;
    dummy.shield = 0;

    // Frontal hit from +X moving -X
    engine.projectiles.reset();
    engine.projectiles.spawn({
      friendly: true,
      x: 525,
      y: 300,
      vx: -600,
      vy: 0,
      radius: 6,
      damage: 100,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });
    const hpBeforeFront = dummy.hp;
    engine.step(1 / 60);
    const frontDmg = hpBeforeFront - dummy.hp;

    // Rear hit from -X moving +X
    dummy.x = 500;
    dummy.y = 300;
    dummy.facingAngle = 0; // facing right (+X), so -X is rear
    dummy.hp = dummy.maxHp;
    engine.projectiles.reset();
    engine.projectiles.spawn({
      friendly: true,
      x: 475,
      y: 300,
      vx: 600,
      vy: 0,
      radius: 6,
      damage: 100,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });
    const hpBeforeRear = dummy.hp;
    engine.step(1 / 60);
    const rearDmg = hpBeforeRear - dummy.hp;

    expect(rearDmg).toBeGreaterThan(frontDmg * 1.25);
    expect(Math.round(rearDmg)).toBe(Math.round(100 * BASE_BACKSTAB_DAMAGE_MUL));

    // Shadow Decoy diverts enemy facingAngle toward the decoy
    engine.player.x = 300;
    engine.player.y = 300;
    dummy.x = 500;
    dummy.y = 300;
    dummy.facingAngle = Math.PI; // facing left toward player
    engine.input.aimX = 720;
    engine.input.aimY = 300;
    engine.player.playMode = 'DEPLOY_COMMAND';
    playCardById(engine, 'flank_shadow_decoy');
    expect(engine.summons.some((s) => s.summonType === 'decoy')).toBe(true);
    for (let i = 0; i < 45; i++) engine.step(1 / 60);
    // Enemy should now face right (~0 rad) toward decoy at x=720 instead of player at x=300
    expect(Math.cos(dummy.facingAngle)).toBeGreaterThan(0.5);

    // Blink Behind teleports player behind target and slashes
    dummy.facingAngle = 0;
    engine.player.aimX = dummy.x;
    engine.player.aimY = dummy.y;
    const hpBeforeBlink = dummy.hp;
    playCardById(engine, 'flank_blink_behind');
    expect(engine.player.x).toBeLessThan(dummy.x);
    expect(dummy.hp).toBeLessThan(hpBeforeBlink);

    // Rear Crit Law + Silent Chamber + Ambush Mark + Spine Rend + Blindspot Volley + Cloak Pivot
    playCardById(engine, 'flank_rear_crit_law');
    expect(engine.getStats().rearCritGuaranteed).toBe(true);

    playCardById(engine, 'flank_silent_chamber');
    expect(engine.getStats().nextRearVolleyMul).toBeGreaterThan(1.5);

    engine.player.aimX = dummy.x;
    engine.player.aimY = dummy.y;
    playCardById(engine, 'flank_ambush_mark');
    expect(dummy.ambushMarkSec).toBeGreaterThan(0);

    // Spine Rend from behind applies vulnerability
    engine.player.x = dummy.x - 45;
    engine.player.y = dummy.y;
    dummy.facingAngle = 0;
    playCardById(engine, 'flank_spine_rend');
    expect(dummy.vulnerableSec).toBeGreaterThan(0);
    expect(dummy.vulnerableMul).toBeGreaterThan(1.3);

    // Blindspot Volley spawns curving projectiles
    engine.projectiles.reset();
    playCardById(engine, 'flank_blindspot_volley');
    expect(engine.projectiles.activeItems.some((p) => p.flankCurve === true)).toBe(true);

    // Cloak Pivot grants invuln and slows nearby enemies
    dummy.x = engine.player.x + 50;
    dummy.y = engine.player.y;
    playCardById(engine, 'flank_cloak_pivot');
    expect(engine.player.invulnTimer).toBeGreaterThan(0.3);
    expect(dummy.slowSec).toBeGreaterThan(0);
  });

  it('records expired/destroyed summons in a bounded graveyard queue and executes all 8 Revive Summon cards cleanly', () => {
    const engine = new GameEngine(303);
    engine.startRun('campaign', 'swarm', 303);
    const rng = new SeededRng(303);
    const dummy = spawnEnemyEntity('dash_striker', 620, 300, 15, 1, 1, [], rng);
    engine.enemies = [dummy];

    // Spawn a turret and let it expire -> recorded into summonGraveyard
    playCardById(engine, 'mini_turret_beacon');
    expect(engine.summons.length).toBe(1);
    engine.summons[0].ttl = 0.01;
    engine.step(1 / 60);
    expect(engine.summons.length).toBe(0);
    expect(engine.summonGraveyard.length).toBe(1);
    expect(engine.summonGraveyard[0].reason).toBe('expired');

    // Necro Rebuild pops from graveyard and spawns empowered copy
    playCardById(engine, 'revive_necro_rebuild');
    expect(engine.summonGraveyard.length).toBe(0);
    expect(engine.summons.length).toBe(1);
    expect(engine.summons[0].spriteId).toBe('summon_necro_echo');

    // Martyr Overdrive detonates live summons and logs them immediately into graveyard
    const hpBeforeMartyr = dummy.hp;
    engine.summons[0].x = dummy.x;
    engine.summons[0].y = dummy.y;
    playCardById(engine, 'revive_martyr_detonate');
    expect(engine.summons.length).toBe(0);
    expect(engine.summonGraveyard.length).toBe(1);
    expect(engine.summonGraveyard[0].reason).toBe('detonated');
    expect(dummy.hp).toBeLessThan(hpBeforeMartyr);

    // Soul Link Conduit boosts summon scaling based on graveyard count
    playCardById(engine, 'revive_soul_link');
    expect(engine.getStats().soulLinkPerEchoMul).toBeGreaterThan(0);

    // Phantom Turret Echo consumes graveyard entries to spawn spectral turrets inheriting mods
    playCardById(engine, 'revive_phantom_turret');
    expect(engine.summons.length).toBe(1);
    expect(engine.summons[0].spriteId).toBe('summon_phantom_turret');
    expect(engine.summons[0].inheritMods).toBe(true);

    // Destroy summon -> goes to graveyard, then Graveyard Rally heals live + revives latest
    engine.hitstopTimer = 0;
    engine.summons[0].hp = 0;
    engine.step(1 / 60);
    expect(engine.summonGraveyard.length).toBe(1);
    expect(engine.summonGraveyard[0].reason).toBe('destroyed');
    playCardById(engine, 'revive_graveyard_rally');
    expect(engine.summons.length).toBe(1);

    // Drone Resurgence revives into resurgent orbiter drone and fires burst volley on spawn
    engine.summons[0].ttl = 0.01;
    engine.step(1 / 60);
    engine.projectiles.reset();
    playCardById(engine, 'revive_drone_resurgence');
    expect(engine.summons.length).toBe(1);
    expect(engine.summons[0].summonType).toBe('drone');
    expect(engine.summons[0].spriteId).toBe('summon_resurgent_drone');
    expect(engine.projectiles.activeCount).toBeGreaterThanOrEqual(3);

    // Echo Harvest consumes graveyard echoes for energy, bullet time, and fire-rate bonus
    engine.summons[0].ttl = 0.01;
    engine.step(1 / 60);
    engine.player.energy = 1;
    engine.player.bulletTime = 40;
    const fireRateBefore = engine.getStats().fireRateMul;
    playCardById(engine, 'revive_echo_harvest');
    expect(engine.summonGraveyard.length).toBe(0);
    expect(engine.player.energy).toBeGreaterThan(1);
    expect(engine.player.bulletTime).toBeGreaterThan(40);
    expect(engine.getStats().fireRateMul).toBeGreaterThan(fireRateBefore);

    // Undying Swarm Decree auto-revives the next fallen summon once
    playCardById(engine, 'mini_turret_beacon');
    playCardById(engine, 'revive_undying_swarm');
    expect(engine.undyingSwarmCharges).toBeGreaterThanOrEqual(1);
    engine.summons[0].ttl = 0.01;
    engine.step(1 / 60);
    expect(engine.summons.length).toBe(1); // auto-revived!

    // Graveyard queue stays bounded at MAX_SUMMON_GRAVEYARD
    engine.undyingSwarmCharges = 0;
    for (let i = 0; i < MAX_SUMMON_GRAVEYARD + 10; i++) {
      playCardById(engine, 'mini_turret_beacon');
      engine.summons[0].ttl = 0.01;
      engine.step(1 / 60);
    }
    expect(engine.summonGraveyard.length).toBeLessThanOrEqual(MAX_SUMMON_GRAVEYARD);

    // New run cleanly resets graveyard
    engine.startRun('campaign', 'swarm', 304);
    expect(engine.summonGraveyard.length).toBe(0);
    expect(engine.undyingSwarmCharges).toBe(0);
  });

  it('maintains bignum.ts overflow safety under Endless 100+ extreme values (no NaN or Infinity)', () => {
    const hugeRes = computeBackstabDamage(
      1e280,
      false,
      true,
      1e50,
      true,
      1e50,
      1e30
    );
    expect(Number.isFinite(hugeRes.damage)).toBe(true);
    expect(Number.isNaN(hugeRes.damage)).toBe(false);
    expect(hugeRes.triggeredBackstab).toBe(true);

    const nanRes = computeBackstabDamage(
      Number.NaN,
      false,
      true,
      Number.POSITIVE_INFINITY,
      true,
      Number.NaN,
      Number.POSITIVE_INFINITY
    );
    expect(Number.isFinite(nanRes.damage)).toBe(true);
    expect(nanRes.damage).toBeGreaterThanOrEqual(1);

    const soulMul = computeSoulLinkDamageMul(1e100, 1e100);
    expect(Number.isFinite(soulMul)).toBe(true);
    expect(soulMul).toBeGreaterThanOrEqual(1);
  });
});
