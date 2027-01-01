import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  MAGAZINE_CONFIG,
  applyShotBallistics,
  computeHeatSoftPenalties,
  createInitialMagazineState,
  getQualitativeBallisticsCues,
  reorderHandCard,
  rotateBackToChamberFront,
  swapHandCards,
  tickMagazineState
} from '../src/core/magazine.ts';
import { CARDS, getCardDef } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

const NEW_BULLET_CARD_IDS = [
  'mag_tracer_primer',
  'mag_hollow_primer',
  'mag_magnetic_primer',
  'mag_overdrive_accel',
  'mag_twin_feeder',
  'mag_ricochet_accel',
  'mag_rail_finisher',
  'mag_shrapnel_finisher',
  'mag_nova_finisher',
  'mag_cryo_vent',
  'mag_gyro_dampener',
  'mag_quick_rechamber'
] as const;

describe('Magazine Chamber, Recoil Engine, and 12 Bullet Cards', () => {
  it('adds all 12 bullet cards with qualitative non-numeric descriptions while preserving all 86 existing cards', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(98);
    const idSet = new Set(CARDS.map((c) => c.id));
    expect(idSet.size).toBe(CARDS.length);

    const reg = new RenderRegistry();
    for (const id of NEW_BULLET_CARD_IDS) {
      const def = getCardDef(id);
      expect(def.archetype).toBe('barrage');
      expect(def.ballistics).toBeDefined();
      // Zero raw numeric digits in qualitative descriptions
      expect(/\d/.test(def.description), `Card ${id} description contains digits: ${def.description}`).toBe(false);
      // Qualitative cues also contain zero raw digits
      const cues = getQualitativeBallisticsCues(def.ballistics!);
      expect(/\d/.test(cues.roleLabel)).toBe(false);
      expect(/\d/.test(cues.caliberLabel)).toBe(false);
      expect(/\d/.test(cues.recoilLabel)).toBe(false);
      expect(/\d/.test(cues.heatLabel)).toBe(false);
      expect(/\d/.test(cues.cadenceLabel)).toBe(false);
      // Every new card and projectile spriteId resolves in RenderRegistry
      expect(reg.has(def.spriteId), `Missing card spriteId: ${def.spriteId}`).toBe(true);
      if (def.effects.fireProjectile) {
        expect(
          reg.has(def.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${def.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
    }
  });

  it('computes bounded sequential combo multipliers (primer -> accelerator -> finisher) and preserves chain on stabilizers', () => {
    const mag = createInitialMagazineState();
    const primer = getCardDef('mag_tracer_primer').ballistics!;
    const accel = getCardDef('mag_overdrive_accel').ballistics!;
    const cryo = getCardDef('mag_cryo_vent').ballistics!;
    const finisher = getCardDef('mag_rail_finisher').ballistics!;

    const out1 = applyShotBallistics(mag, primer, 0);
    expect(out1.comboTier).toBe(1);
    expect(mag.comboTier).toBe(1);

    const out2 = applyShotBallistics(mag, accel, 0);
    expect(out2.comboTier).toBe(2);
    expect(mag.comboTier).toBe(2);

    // Raise heat artificially, then fire Cryo Vent stabilizer — heat drops & combo chain stays alive
    mag.barrelHeat = 80;
    mag.spreadBloomDeg = 18;
    const outCryo = applyShotBallistics(mag, cryo, 0);
    expect(mag.barrelHeat).toBeLessThan(80);
    expect(mag.spreadBloomDeg).toBeLessThan(18);
    expect(mag.comboTier).toBe(2);
    expect(outCryo.comboTier).toBe(2);

    // Finisher at end of chain gets full bounded multiplier
    const out3 = applyShotBallistics(mag, finisher, 0);
    expect(out3.comboTier).toBe(3);
    expect(out3.damageMul).toBeGreaterThan(1.5);
    expect(out3.damageMul).toBeLessThanOrEqual(MAGAZINE_CONFIG.maxComboDamageMul);
    expect(Number.isFinite(out3.damageMul)).toBe(true);
    // Chain resets cleanly after climax discharge
    expect(mag.comboTier).toBe(0);
  });

  it('applies recoil kickback, barrel heat, spread bloom clamping, heat decay, and gyro recoil cancel', () => {
    const mag = createInitialMagazineState();
    const heavy = getCardDef('mag_nova_finisher').ballistics!;
    const gyro = getCardDef('mag_gyro_dampener').ballistics!;

    // Repeated heavy shots clamp heat and bloom without NaN/Infinity
    for (let i = 0; i < 8; i++) {
      const out = applyShotBallistics(mag, heavy, 0);
      expect(out.recoilKickX).toBeLessThan(0);
      expect(Number.isFinite(out.damageMul)).toBe(true);
      expect(Number.isFinite(out.recoveryDelaySec)).toBe(true);
    }
    expect(mag.barrelHeat).toBeLessThanOrEqual(MAGAZINE_CONFIG.maxHeat);
    expect(mag.spreadBloomDeg).toBeLessThanOrEqual(MAGAZINE_CONFIG.maxBloomDeg);

    // Soft penalties soften cadence & bloom but stay finite and bounded
    const pen = computeHeatSoftPenalties(mag);
    expect(pen.heatRatio).toBeGreaterThan(0.9);
    expect(pen.cadenceScale).toBeGreaterThan(1);
    expect(pen.cadenceScale).toBeLessThanOrEqual(1 + MAGAZINE_CONFIG.heatSoftCadenceMaxAdd + 0.001);

    // Gyro dampener cancels next heavy round's recoil kickback
    applyShotBallistics(mag, gyro, 0);
    expect(mag.nextRoundRecoilCancel).toBe(true);
    const damped = applyShotBallistics(mag, heavy, 0);
    expect(damped.recoilCancelled).toBe(true);
    expect(damped.recoilKickX).toBe(0);
    expect(damped.recoilKickY).toBe(0);

    // Tick decays heat, bloom, and recoil impulse smoothly
    const heatBefore = mag.barrelHeat;
    const bloomBefore = mag.spreadBloomDeg;
    tickMagazineState(mag, 0.25);
    expect(mag.barrelHeat).toBeLessThan(heatBefore);
    expect(mag.spreadBloomDeg).toBeLessThan(bloomBefore);
  });

  it('reorders, swaps, and rotates magazine hand slots cleanly', () => {
    const hand = [
      createCardInstance('mag_tracer_primer'),
      createCardInstance('mag_overdrive_accel'),
      createCardInstance('mag_rail_finisher'),
      createCardInstance('mag_cryo_vent')
    ];

    expect(reorderHandCard(hand, 2, 0)).toBe(true);
    expect(hand.map((c) => c.defId)).toEqual([
      'mag_rail_finisher',
      'mag_tracer_primer',
      'mag_overdrive_accel',
      'mag_cryo_vent'
    ]);

    expect(swapHandCards(hand, 0, 1)).toBe(true);
    expect(hand[0].defId).toBe('mag_tracer_primer');
    expect(hand[1].defId).toBe('mag_rail_finisher');

    expect(rotateBackToChamberFront(hand)).toBe(true);
    expect(hand[0].defId).toBe('mag_cryo_vent');

    // Out-of-bounds indices fail safely without mutating
    expect(reorderHandCard(hand, -1, 2)).toBe(false);
    expect(swapHandCards(hand, 0, 99)).toBe(false);
  });

  it('fires chambered bullet cards in hand order when holding primary fire in barrage and supports quick rechamber rotation', () => {
    const engine = new GameEngine(202705);
    engine.startRun('campaign', 'barrage', 202705);
    engine.deck.hand = [
      createCardInstance('mag_tracer_primer'),
      createCardInstance('mag_overdrive_accel'),
      createCardInstance('mag_rail_finisher')
    ];
    engine.player.energy = 5;
    engine.input.aimX = engine.player.x + 260;
    engine.input.aimY = engine.player.y;
    engine.input.fireHeld = true;

    // Step until all 3 chambered rounds discharge in order
    const startX = engine.player.x;
    for (let i = 0; i < 45; i++) {
      engine.step(1 / 60);
    }

    const snap = engine.getSnapshot();
    expect(snap.stats.cardsPlayed).toBeGreaterThanOrEqual(3);
    expect(snap.barrelHeat).toBeGreaterThan(0);
    // Heavy finisher kicked player back slightly opposite to +X aim
    expect(engine.player.x).toBeLessThan(startX);

    // Quick rechamber rotates the back card into chamber front
    engine.input.fireHeld = false;
    engine.deck.hand = [
      createCardInstance('mag_quick_rechamber'),
      createCardInstance('mag_tracer_primer'),
      createCardInstance('mag_nova_finisher')
    ];
    expect(engine.playHandCard(0)).toBe(true);
    expect(engine.deck.hand[0].defId).toBe('mag_nova_finisher');
  });
});
