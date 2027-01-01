import { safeAdd, safeMul, safeNum } from './bignum.ts';

/**
 * Pure, DOM-free configuration for the Last-Shot empty-hand state machine.
 */
export const LAST_SHOT_CONFIG = {
  /** Bounded grace window (seconds) before fallback 3-card refill fires on an empty hand. */
  emptyHandGraceSec: 0.35,
  /** Hard per-room cap on temporary final-round loop generations to prevent endless hangs. */
  maxLoopsPerRoom: 12,
  /** Hard cap on streak stacks contributing to damage scaling. */
  maxStreakCap: 12,
  /** Hard per-frame recursion guard for HAND_DUMP / auto-cast chains. */
  maxFrameRecursion: 4,
  /** Default bonus multiplier per consecutive last-shot streak stack. */
  damageBonusPerStreak: 0.22
} as const;

export interface LastShotRecordResult {
  streak: number;
  multiplier: number;
  capped: boolean;
}

/**
 * Pure, DOM-free state machine managing empty-hand grace windows,
 * escalating last-shot streaks, per-room loop caps, and frame recursion bounds.
 */
export class LastShotController {
  public emptyHandGraceTimer = 0;
  public emptyHandGraceActive = false;
  public lastShotStreak = 0;
  public roomLoopCount = 0;
  public readonly maxLoopsPerRoom: number;
  public readonly maxStreakCap: number;
  public readonly maxFrameRecursion: number;
  public frameRecursionDepth = 0;

  constructor(
    maxLoopsPerRoom: number = LAST_SHOT_CONFIG.maxLoopsPerRoom,
    maxStreakCap: number = LAST_SHOT_CONFIG.maxStreakCap,
    maxFrameRecursion: number = LAST_SHOT_CONFIG.maxFrameRecursion
  ) {
    this.maxLoopsPerRoom = Math.max(1, Math.floor(maxLoopsPerRoom));
    this.maxStreakCap = Math.max(1, Math.floor(maxStreakCap));
    this.maxFrameRecursion = Math.max(1, Math.floor(maxFrameRecursion));
  }

  public resetRoom(): void {
    this.emptyHandGraceTimer = 0;
    this.emptyHandGraceActive = false;
    this.lastShotStreak = 0;
    this.roomLoopCount = 0;
    this.frameRecursionDepth = 0;
  }

  public resetRun(): void {
    this.resetRoom();
  }

  public beginEmptyHandGrace(graceSec: number = LAST_SHOT_CONFIG.emptyHandGraceSec): void {
    this.emptyHandGraceTimer = Math.max(0.05, safeNum(graceSec, LAST_SHOT_CONFIG.emptyHandGraceSec));
    this.emptyHandGraceActive = true;
  }

  public cancelEmptyHandGrace(): void {
    this.emptyHandGraceTimer = 0;
    this.emptyHandGraceActive = false;
  }

  /**
   * Advances the empty-hand grace timer.
   * Returns `true` when the engine should run the fallback 3-card refill.
   */
  public tickGrace(dt: number, handSize: number): boolean {
    if (handSize > 0) {
      this.cancelEmptyHandGrace();
      return false;
    }
    if (!this.emptyHandGraceActive) {
      return true;
    }
    const stepDt = Math.max(0, safeNum(dt, 0));
    this.emptyHandGraceTimer = Math.max(0, this.emptyHandGraceTimer - stepDt);
    if (this.emptyHandGraceTimer <= 0) {
      this.emptyHandGraceActive = false;
      this.lastShotStreak = 0;
      return true;
    }
    return false;
  }

  /**
   * Records a card play that emptied the hand, advancing streak up to `maxStreakCap`
   * and computing a bignum-safe escalating multiplier.
   */
  public recordLastCardPlayed(): LastShotRecordResult {
    const nextStreak = Math.min(this.maxStreakCap, this.lastShotStreak + 1);
    const capped = this.lastShotStreak >= this.maxStreakCap;
    this.lastShotStreak = nextStreak;
    const bonus = safeMul(nextStreak, LAST_SHOT_CONFIG.damageBonusPerStreak);
    const multiplier = safeAdd(1, bonus);
    return {
      streak: this.lastShotStreak,
      multiplier,
      capped
    };
  }

  public canTriggerLoopGeneration(): boolean {
    return this.roomLoopCount < this.maxLoopsPerRoom;
  }

  public recordLoopGeneration(): number {
    this.roomLoopCount = Math.min(this.maxLoopsPerRoom, this.roomLoopCount + 1);
    return this.roomLoopCount;
  }

  /**
   * Computes a bignum-safe multiplier for LAST_SHOT_AMPLIFY cards played as the sole card in hand.
   */
  public computeLastShotAmplifyMul(
    baseMul = 1.35,
    perStreakBonus: number = LAST_SHOT_CONFIG.damageBonusPerStreak,
    maxStreakMul = 4.0
  ): number {
    const safeBase = Math.max(1, safeNum(baseMul, 1.35));
    const safePerStreak = Math.max(0, safeNum(perStreakBonus, LAST_SHOT_CONFIG.damageBonusPerStreak));
    const safeCap = Math.max(safeBase, safeNum(maxStreakMul, 4.0));
    const effectiveStreak = Math.min(this.maxStreakCap, Math.max(0, this.lastShotStreak));
    const streakScale = safeAdd(1, safeMul(effectiveStreak, safePerStreak));
    return Math.min(safeCap, safeMul(safeBase, streakScale));
  }

  public enterFrameRecursion(): boolean {
    if (this.frameRecursionDepth >= this.maxFrameRecursion) {
      return false;
    }
    this.frameRecursionDepth += 1;
    return true;
  }

  public exitFrameRecursion(): void {
    this.frameRecursionDepth = Math.max(0, this.frameRecursionDepth - 1);
  }
}
