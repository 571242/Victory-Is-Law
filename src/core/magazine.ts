import { safeAdd, safeMul, safeNum } from './bignum.ts';
import type {
  BulletRole,
  CardBallistics,
  CardDef,
  CardInstance,
  MagazineState
} from './types.ts';

/**
 * Pure, DOM-free magazine chambering, sequential bullet combo, and shooter recoil/heat/bloom engine.
 * All damage/combo arithmetic routes through src/core/bignum.ts for endless floor 100+ safety.
 */
export const MAGAZINE_CONFIG = {
  maxHeat: 100,
  heatDecayPerSec: 22,
  heatSoftCadenceMaxAdd: 0.45, // Up to +45% interval at max heat (soft limit, never hard-locks)
  heatSoftBloomMaxDeg: 10,
  maxBloomDeg: 28,
  bloomDecayPerSec: 18,
  recoilImpulseDecayPerSec: 4.2,
  recoilVelDecayRate: 11.5,
  maxRecoilVel: 340,
  comboTimeoutSec: 3.6,
  maxComboDamageMul: 2.4,
  primerNextDamageMul: 1.15,
  accelSoloDamageMul: 1.14,
  accelChainDamageMul: 1.28,
  finisherFromPrimerMul: 1.24,
  finisherFullChainMul: 1.52,
  reboundStackDamageStep: 0.08,
  maxReboundStacks: 5
} as const;

export interface HeatSoftPenalties {
  heatRatio: number;
  cadenceScale: number;
  bloomAddDeg: number;
}

export interface ShotBallisticsOutcome {
  damageMul: number;
  speedMul: number;
  bloomDeg: number;
  recoilKickX: number;
  recoilKickY: number;
  recoveryDelaySec: number;
  homingBonus: number;
  comboTier: number;
  caliberWeight: number;
  heatRatio: number;
  bulletRole: BulletRole;
  recoilCancelled: boolean;
  shouldRotateBackToFront: boolean;
}

export interface QualitativeBallisticsCues {
  roleLabel: string;
  caliberLabel: string;
  recoilLabel: string;
  heatLabel: string;
  cadenceLabel: string;
}

export function createInitialMagazineState(): MagazineState {
  return {
    barrelHeat: 0,
    maxHeat: MAGAZINE_CONFIG.maxHeat,
    spreadBloomDeg: 0,
    recoilImpulse: 0,
    recoilVelX: 0,
    recoilVelY: 0,
    chamberDelayRemaining: 0,
    lastBulletRole: null,
    comboTier: 0,
    comboTimer: 0,
    comboDamageMul: 1,
    nextRoundSpeedMul: 1,
    nextRoundDamageMul: 1,
    nextRoundHomingBonus: 0,
    nextRoundRecoveryScale: 1,
    nextRoundRecoilCancel: false,
    reboundStack: 0
  };
}

export function computeHeatSoftPenalties(mag: MagazineState): HeatSoftPenalties {
  const maxH = Math.max(1, safeNum(mag.maxHeat, MAGAZINE_CONFIG.maxHeat));
  const heatRatio = Math.max(0, Math.min(1, safeNum(mag.barrelHeat, 0) / maxH));
  const overThreshold = Math.max(0, (heatRatio - 0.35) / 0.65);
  return {
    heatRatio,
    cadenceScale: 1 + overThreshold * MAGAZINE_CONFIG.heatSoftCadenceMaxAdd,
    bloomAddDeg: overThreshold * MAGAZINE_CONFIG.heatSoftBloomMaxDeg
  };
}

export function tickMagazineState(mag: MagazineState, dt: number): void {
  const safeDt = Math.max(0, Math.min(0.25, safeNum(dt, 0)));
  if (safeDt <= 0) return;

  if (mag.barrelHeat > 0) {
    mag.barrelHeat = Math.max(
      0,
      safeNum(mag.barrelHeat, 0) - MAGAZINE_CONFIG.heatDecayPerSec * safeDt
    );
  }

  if (mag.spreadBloomDeg > 0) {
    mag.spreadBloomDeg = Math.max(
      0,
      safeNum(mag.spreadBloomDeg, 0) - MAGAZINE_CONFIG.bloomDecayPerSec * safeDt
    );
  }

  if (mag.recoilImpulse > 0) {
    mag.recoilImpulse = Math.max(
      0,
      safeNum(mag.recoilImpulse, 0) - MAGAZINE_CONFIG.recoilImpulseDecayPerSec * safeDt
    );
  }

  if (mag.recoilVelX !== 0 || mag.recoilVelY !== 0) {
    const decay = Math.exp(-MAGAZINE_CONFIG.recoilVelDecayRate * safeDt);
    mag.recoilVelX = Math.abs(mag.recoilVelX * decay) < 1 ? 0 : mag.recoilVelX * decay;
    mag.recoilVelY = Math.abs(mag.recoilVelY * decay) < 1 ? 0 : mag.recoilVelY * decay;
  }

  if (mag.chamberDelayRemaining > 0) {
    mag.chamberDelayRemaining = Math.max(0, mag.chamberDelayRemaining - safeDt);
  }

  if (mag.comboTimer > 0) {
    mag.comboTimer = Math.max(0, mag.comboTimer - safeDt);
    if (mag.comboTimer === 0) {
      mag.comboTier = 0;
      mag.lastBulletRole = null;
      mag.comboDamageMul = 1;
      mag.nextRoundDamageMul = 1;
      mag.nextRoundSpeedMul = 1;
      mag.nextRoundHomingBonus = 0;
      mag.nextRoundRecoveryScale = 1;
      mag.reboundStack = 0;
    }
  }
}

/**
 * Resolves explicit CardBallistics or derives balanced defaults for existing projectile cards
 * when fired through the Barrage magazine chamber.
 */
export function resolveBallisticsForCard(def: CardDef): CardBallistics | null {
  if (def.ballistics) return def.ballistics;
  if (!def.effects.fireProjectile) return null;

  const proj = def.effects.fireProjectile;
  const heavy = proj.damageMul >= 1.5 || proj.isLaser || (proj.delayDetonateSec ?? 0) > 0;
  if (heavy) {
    return {
      bulletRole: 'finisher',
      caliberWeight: 1.55,
      recoilKick: 120,
      heatLoad: 22,
      bloomDeg: 6.5,
      recoveryDelaySec: 0.24
    };
  }
  if ((proj.bounces ?? 0) > 0 || (proj.splitCount ?? 0) > 0) {
    return {
      bulletRole: 'accelerator',
      caliberWeight: 1.0,
      recoilKick: 55,
      heatLoad: 12,
      bloomDeg: 3.5,
      recoveryDelaySec: 0.14
    };
  }
  return {
    bulletRole: 'primer',
    caliberWeight: 0.78,
    recoilKick: 32,
    heatLoad: 8,
    bloomDeg: 2.2,
    recoveryDelaySec: 0.1
  };
}

/**
 * Applies sequential magazine combo logic (`primer -> accelerator -> finisher`, plus `stabilizer`
 * and `reorder`), barrel heat, spread bloom, recoil kickback, and soft chamber recovery delay.
 */
export function applyShotBallistics(
  mag: MagazineState,
  ballistics: CardBallistics,
  aimAngle: number
): ShotBallisticsOutcome {
  const role = ballistics.bulletRole;
  const caliberWeight = Math.max(0.4, Math.min(2.5, safeNum(ballistics.caliberWeight, 1)));

  // Snapshot incoming buffs from previous chambered round
  const incomingDamageMul = Math.max(1, safeNum(mag.nextRoundDamageMul, 1));
  const incomingSpeedMul = Math.max(0.75, Math.min(2.0, safeNum(mag.nextRoundSpeedMul, 1)));
  const incomingHoming = Math.max(0, safeNum(mag.nextRoundHomingBonus, 0));
  const incomingRecoveryScale = Math.max(
    0.45,
    Math.min(1.5, safeNum(mag.nextRoundRecoveryScale, 1))
  );
  const recoilCancelled = mag.nextRoundRecoilCancel && ballistics.recoilKick > 0;

  let shotDamageMul = incomingDamageMul;
  let nextDamageMul = 1;
  let nextSpeedMul = 1;
  let nextHomingBonus = 0;
  let nextRecoveryScale = 1;
  let nextComboTier = mag.comboTier;

  if (role === 'primer') {
    nextComboTier = 1;
    nextDamageMul = MAGAZINE_CONFIG.primerNextDamageMul;
    nextHomingBonus = safeNum(ballistics.nextHomingBonus ?? 0, 0);
    nextSpeedMul = safeNum(ballistics.nextSpeedMul ?? 1.04, 1.04);
    nextRecoveryScale = safeNum(ballistics.nextRecoveryScale ?? 0.94, 0.94);
    mag.lastBulletRole = 'primer';
    mag.comboTimer = MAGAZINE_CONFIG.comboTimeoutSec;
  } else if (role === 'accelerator') {
    const chainedFromPrimer = mag.comboTier >= 1;
    nextComboTier = chainedFromPrimer ? 2 : 1;
    nextDamageMul = chainedFromPrimer
      ? MAGAZINE_CONFIG.accelChainDamageMul
      : MAGAZINE_CONFIG.accelSoloDamageMul;
    nextSpeedMul = Math.max(1.08, safeNum(ballistics.nextSpeedMul ?? 1.22, 1.22));
    nextRecoveryScale = Math.min(0.85, safeNum(ballistics.nextRecoveryScale ?? 0.72, 0.72));
    if (ballistics.reboundStackBonus) {
      mag.reboundStack = Math.min(
        MAGAZINE_CONFIG.maxReboundStacks,
        mag.reboundStack + Math.max(1, Math.floor(ballistics.reboundStackBonus))
      );
    }
    mag.lastBulletRole = 'accelerator';
    mag.comboTimer = MAGAZINE_CONFIG.comboTimeoutSec;
  } else if (role === 'finisher') {
    let finisherBonus = 1;
    if (mag.comboTier >= 2) {
      finisherBonus = MAGAZINE_CONFIG.finisherFullChainMul;
      nextComboTier = 3;
    } else if (mag.comboTier === 1) {
      finisherBonus = MAGAZINE_CONFIG.finisherFromPrimerMul;
      nextComboTier = 2;
    } else {
      nextComboTier = 0;
    }
    if (mag.reboundStack > 0) {
      const reboundMul = safeAdd(
        1,
        safeMul(mag.reboundStack, MAGAZINE_CONFIG.reboundStackDamageStep)
      );
      finisherBonus = safeMul(finisherBonus, reboundMul);
      mag.reboundStack = 0;
    }
    shotDamageMul = Math.min(
      MAGAZINE_CONFIG.maxComboDamageMul,
      safeMul(shotDamageMul, finisherBonus)
    );
    // Reset chain after climax discharge while preserving visual feedback tier for this shot
    mag.lastBulletRole = 'finisher';
    mag.comboTimer = 1.1;
  } else if (role === 'stabilizer') {
    // Stabilizer vents heat & tightens bloom while PRESERVING active primer/accelerator chain!
    nextDamageMul = mag.nextRoundDamageMul;
    nextSpeedMul = mag.nextRoundSpeedMul;
    nextHomingBonus = mag.nextRoundHomingBonus;
    nextRecoveryScale = mag.nextRoundRecoveryScale;
    if (mag.comboTier > 0) {
      mag.comboTimer = MAGAZINE_CONFIG.comboTimeoutSec;
    }
  } else if (role === 'reorder') {
    // Reorder round preserves chain and trims recovery so the newly chambered card snaps in
    nextDamageMul = mag.nextRoundDamageMul;
    nextSpeedMul = Math.max(1.05, mag.nextRoundSpeedMul);
    nextHomingBonus = mag.nextRoundHomingBonus;
    nextRecoveryScale = Math.min(0.8, safeNum(ballistics.nextRecoveryScale ?? 0.78, 0.78));
    if (mag.comboTier > 0) {
      mag.comboTimer = MAGAZINE_CONFIG.comboTimeoutSec;
    }
  }

  // Clamp and commit combo state
  shotDamageMul = Math.max(
    1,
    Math.min(MAGAZINE_CONFIG.maxComboDamageMul, safeNum(shotDamageMul, 1))
  );
  mag.comboTier = role === 'finisher' ? 0 : nextComboTier;
  mag.comboDamageMul = shotDamageMul;
  mag.nextRoundDamageMul = nextDamageMul;
  mag.nextRoundSpeedMul = nextSpeedMul;
  mag.nextRoundHomingBonus = nextHomingBonus;
  mag.nextRoundRecoveryScale = nextRecoveryScale;
  mag.nextRoundRecoilCancel = Boolean(ballistics.cancelNextRecoil);

  // Heat venting & accumulation
  const heatVent = Math.max(0, safeNum(ballistics.heatVent ?? 0, 0));
  const heatLoad = Math.max(0, safeNum(ballistics.heatLoad, 0));
  mag.barrelHeat = Math.max(
    0,
    Math.min(mag.maxHeat, safeNum(mag.barrelHeat, 0) - heatVent + heatLoad)
  );

  // Bloom tightening & accumulation
  const bloomTighten = Math.max(0, safeNum(ballistics.bloomTightenDeg ?? 0, 0));
  const bloomAdd = Math.max(0, safeNum(ballistics.bloomDeg, 0));
  const softPen = computeHeatSoftPenalties(mag);
  const currentShotBloom = Math.max(
    0,
    Math.min(
      MAGAZINE_CONFIG.maxBloomDeg,
      safeNum(mag.spreadBloomDeg, 0) - bloomTighten + softPen.bloomAddDeg
    )
  );
  mag.spreadBloomDeg = Math.max(
    0,
    Math.min(MAGAZINE_CONFIG.maxBloomDeg, currentShotBloom + bloomAdd)
  );

  // Recoil kickback (opposite to aim direction; cancelled cleanly if gyro dampener active)
  const rawKick = recoilCancelled ? 0 : Math.max(0, safeNum(ballistics.recoilKick, 0));
  const kickX = rawKick > 0 ? -Math.cos(aimAngle) * rawKick : 0;
  const kickY = rawKick > 0 ? -Math.sin(aimAngle) * rawKick : 0;
  if (rawKick > 0) {
    const nextVx = mag.recoilVelX + kickX;
    const nextVy = mag.recoilVelY + kickY;
    const magLen = Math.hypot(nextVx, nextVy);
    if (magLen > MAGAZINE_CONFIG.maxRecoilVel) {
      const s = MAGAZINE_CONFIG.maxRecoilVel / magLen;
      mag.recoilVelX = nextVx * s;
      mag.recoilVelY = nextVy * s;
    } else {
      mag.recoilVelX = nextVx;
      mag.recoilVelY = nextVy;
    }
    mag.recoilImpulse = Math.min(1, mag.recoilImpulse + Math.min(0.85, rawKick / 180));
  }

  // Soft chamber recovery beat (never hard-locks trigger)
  const baseRecovery = Math.max(0.04, safeNum(ballistics.recoveryDelaySec, 0.12));
  const recoveryDelaySec = Math.min(
    0.55,
    baseRecovery * incomingRecoveryScale * softPen.cadenceScale
  );
  mag.chamberDelayRemaining = Math.max(mag.chamberDelayRemaining, recoveryDelaySec);

  return {
    damageMul: shotDamageMul,
    speedMul: incomingSpeedMul,
    bloomDeg: currentShotBloom,
    recoilKickX: kickX,
    recoilKickY: kickY,
    recoveryDelaySec,
    homingBonus: incomingHoming,
    comboTier: nextComboTier,
    caliberWeight,
    heatRatio: softPen.heatRatio,
    bulletRole: role,
    recoilCancelled,
    shouldRotateBackToFront: Boolean(ballistics.rotateBackToFront)
  };
}

/**
 * Moves a card from `fromIndex` to `toIndex` inside the magazine (`deck.hand`).
 */
export function reorderHandCard(
  hand: CardInstance[],
  fromIndex: number,
  toIndex: number
): boolean {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= hand.length ||
    toIndex >= hand.length
  ) {
    return false;
  }
  const [moved] = hand.splice(fromIndex, 1);
  if (!moved) return false;
  hand.splice(toIndex, 0, moved);
  return true;
}

/**
 * Swaps two slots inside the magazine (`deck.hand`).
 */
export function swapHandCards(
  hand: CardInstance[],
  idxA: number,
  idxB: number
): boolean {
  if (
    idxA === idxB ||
    idxA < 0 ||
    idxB < 0 ||
    idxA >= hand.length ||
    idxB >= hand.length
  ) {
    return false;
  }
  const tmp = hand[idxA];
  hand[idxA] = hand[idxB];
  hand[idxB] = tmp;
  return true;
}

/**
 * Rotates the back card of the magazine into chamber slot 1 (index 0).
 */
export function rotateBackToChamberFront(hand: CardInstance[]): boolean {
  if (hand.length < 2) return false;
  const back = hand.pop();
  if (!back) return false;
  hand.unshift(back);
  return true;
}

/**
 * Rotates chamber slot 1 (index 0) to the back of the magazine.
 */
export function rotateChamberFrontToBack(hand: CardInstance[]): boolean {
  if (hand.length < 2) return false;
  const front = hand.shift();
  if (!front) return false;
  hand.push(front);
  return true;
}

const ROLE_LABELS: Record<BulletRole, string> = {
  primer: '引信弹 · 起手定标',
  accelerator: '加速弹 · 串联增压',
  finisher: '终结弹 · 重炮收尾',
  stabilizer: '稳压弹 · 泄热收束',
  reorder: '换膛弹 · 调序快切'
};

/**
 * Produces strictly qualitative shooter cues (zero raw digits) for HUD tooltips.
 */
export function getQualitativeBallisticsCues(
  ballistics: CardBallistics
): QualitativeBallisticsCues {
  const caliberLabel =
    ballistics.caliberWeight >= 1.45
      ? '重型口径'
      : ballistics.caliberWeight >= 0.95
        ? '中型口径'
        : '轻型口径';

  const recoilLabel =
    ballistics.recoilKick >= 120
      ? '猛烈后座'
      : ballistics.recoilKick >= 55
        ? '明显后座'
        : '微弱后座';

  const heatLabel =
    (ballistics.heatVent ?? 0) > 0
      ? '强效泄热'
      : ballistics.heatLoad >= 20
        ? '高热负载'
        : ballistics.heatLoad >= 10
          ? '温和积热'
          : '低温顺滑';

  const cadenceLabel =
    ballistics.recoveryDelaySec >= 0.24
      ? '沉重回膛'
      : ballistics.recoveryDelaySec >= 0.14
        ? '稳健节拍'
        : '极速连发';

  return {
    roleLabel: ROLE_LABELS[ballistics.bulletRole],
    caliberLabel,
    recoilLabel,
    heatLabel,
    cadenceLabel
  };
}
