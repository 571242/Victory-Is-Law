import { safeAdd, safeMul, safeNum } from './bignum.ts';
import type { CardCategory, CardDef, CardLifecycle } from './types.ts';

export interface FiredCardRecord {
  defId: string;
  category: CardCategory;
  lifecycle: CardLifecycle;
  tags: readonly string[];
  slotIndex: number;
  fromAnchored: boolean;
}

export interface NextBulletEmpowerment {
  damageMul: number;
  critChanceAdd: number;
  bounceAdd: number;
  pierceAdd: number;
  splitAdd: number;
  bonusProjectiles: number;
  recoilMul: number;
  burnDps: number;
  chainLightning: boolean;
  vulnerableMul: number;
  charges: number;
}

export interface SequenceEvalResult {
  comboLength: number;
  pairTriggered: boolean;
  pairReason: string | null;
  tripletTriggered: boolean;
  tripletKind: 'matching' | 'distinct' | null;
  firstBulletTriggered: boolean;
  slotParity: 'odd' | 'even' | 'anchored';
  empoweredConsumed: boolean;
  damageMul: number;
  critChanceAdd: number;
  bounceAdd: number;
  pierceAdd: number;
  splitAdd: number;
  bonusProjectiles: number;
  recoilMul: number;
  burnDps: number;
  chainLightning: boolean;
  vulnerableMul: number;
  cascadeChainBonus: number;
  cascadeDamageMul: number;
}

export interface DiscardReactionResult {
  triggerTripletCascade: boolean;
  roomDiscardCount: number;
  totalDiscardCount: number;
}

const ADJACENT_PAIR_TRANSITIONS: ReadonlyArray<readonly [CardCategory, CardCategory]> = [
  ['ATTACK_MOD', 'DIRECT_STRIKE'],
  ['GENERATOR', 'ATTACK_MOD'],
  ['GENERATOR', 'DIRECT_STRIKE'],
  ['TACTICAL', 'DIRECT_STRIKE'],
  ['TACTICAL', 'ATTACK_MOD'],
  ['BUFF_LAW', 'ATTACK_MOD'],
  ['BUFF_LAW', 'DIRECT_STRIKE'],
  ['SUMMON', 'BUFF_LAW']
];

const PAIR_SYNERGY_TAGS = new Set<string>([
  'chain',
  'sequence',
  'discard',
  'swap',
  'cascade'
]);

function createNeutralEmpowerment(): NextBulletEmpowerment {
  return {
    damageMul: 1,
    critChanceAdd: 0,
    bounceAdd: 0,
    pierceAdd: 0,
    splitAdd: 0,
    bonusProjectiles: 0,
    recoilMul: 1,
    burnDps: 0,
    chainLightning: false,
    vulnerableMul: 0,
    charges: 0
  };
}

/**
 * Pure, DOM-free Sequence Combo Engine.
 * Tracks bounded firing history, evaluates adjacent pairs, triplets,
 * next-bullet empowerment, chamber position bonuses (slot 0 / odd / even),
 * and big-number-safe chain cascade scaling.
 */
export class SequenceComboEngine {
  public readonly maxHistory: number;
  private history: FiredCardRecord[] = [];
  private pending: NextBulletEmpowerment = createNeutralEmpowerment();

  public comboLength = 0;
  public comboDecayTimer = 0;
  public roomDiscardCount = 0;
  public totalDiscardCount = 0;
  public swapRotateStacks = 0;
  public slot0SwappedTimer = 0;
  public parityFlipTimer = 0;
  public oddSlotDamageBonus = 0;
  public guaranteedPairNext = false;
  public forceFirstBulletNext = false;

  // Capstone law timers
  public lawOfSpentBrassTimer = 0;
  public lawOfChamberOrderTimer = 0;
  public lawOfUnbrokenCadenceTimer = 0;

  // UI/inspection feedback fields
  public lastTriggerLabel = '';
  public lastEvalDamageMul = 1;

  constructor(maxHistory = 8) {
    this.maxHistory = Math.max(3, maxHistory);
  }

  public reset(): void {
    this.history = [];
    this.pending = createNeutralEmpowerment();
    this.comboLength = 0;
    this.comboDecayTimer = 0;
    this.roomDiscardCount = 0;
    this.totalDiscardCount = 0;
    this.swapRotateStacks = 0;
    this.slot0SwappedTimer = 0;
    this.parityFlipTimer = 0;
    this.oddSlotDamageBonus = 0;
    this.guaranteedPairNext = false;
    this.forceFirstBulletNext = false;
    this.lawOfSpentBrassTimer = 0;
    this.lawOfChamberOrderTimer = 0;
    this.lawOfUnbrokenCadenceTimer = 0;
    this.lastTriggerLabel = '';
    this.lastEvalDamageMul = 1;
  }

  public resetRoom(): void {
    this.roomDiscardCount = 0;
    this.swapRotateStacks = 0;
    this.slot0SwappedTimer = 0;
    this.oddSlotDamageBonus = 0;
    this.guaranteedPairNext = false;
    this.forceFirstBulletNext = false;
  }

  public tick(dt: number): void {
    const step = Math.max(0, safeNum(dt, 0));
    if (this.comboDecayTimer > 0) {
      this.comboDecayTimer = Math.max(0, this.comboDecayTimer - step);
      if (this.comboDecayTimer === 0 && this.lawOfUnbrokenCadenceTimer <= 0) {
        this.comboLength = 0;
      }
    }
    if (this.slot0SwappedTimer > 0) {
      this.slot0SwappedTimer = Math.max(0, this.slot0SwappedTimer - step);
    }
    if (this.parityFlipTimer > 0) {
      this.parityFlipTimer = Math.max(0, this.parityFlipTimer - step);
    }
    if (this.lawOfSpentBrassTimer > 0) {
      this.lawOfSpentBrassTimer = Math.max(0, this.lawOfSpentBrassTimer - step);
    }
    if (this.lawOfChamberOrderTimer > 0) {
      this.lawOfChamberOrderTimer = Math.max(0, this.lawOfChamberOrderTimer - step);
    }
    if (this.lawOfUnbrokenCadenceTimer > 0) {
      this.lawOfUnbrokenCadenceTimer = Math.max(0, this.lawOfUnbrokenCadenceTimer - step);
    }
  }

  public getHistory(): readonly FiredCardRecord[] {
    return this.history;
  }

  public getPendingEmpowerment(): Readonly<NextBulletEmpowerment> {
    return this.pending;
  }

  public hasPendingEmpowerment(): boolean {
    return this.pending.charges > 0;
  }

  public empowerNextBullet(
    mod: Partial<Omit<NextBulletEmpowerment, 'charges'>>,
    charges = 1
  ): void {
    const addCharges = Math.max(1, Math.floor(safeNum(charges, 1)));
    this.pending.charges = Math.min(6, Math.max(this.pending.charges, addCharges));
    if (mod.damageMul !== undefined && mod.damageMul > 0) {
      this.pending.damageMul = Math.min(
        4.0,
        safeMul(this.pending.damageMul, safeNum(mod.damageMul, 1))
      );
    }
    if (mod.critChanceAdd !== undefined) {
      this.pending.critChanceAdd = Math.min(
        1.0,
        safeAdd(this.pending.critChanceAdd, safeNum(mod.critChanceAdd, 0))
      );
    }
    if (mod.bounceAdd !== undefined) {
      this.pending.bounceAdd = Math.min(
        8,
        Math.round(safeAdd(this.pending.bounceAdd, safeNum(mod.bounceAdd, 0)))
      );
    }
    if (mod.pierceAdd !== undefined) {
      this.pending.pierceAdd = Math.min(
        8,
        Math.round(safeAdd(this.pending.pierceAdd, safeNum(mod.pierceAdd, 0)))
      );
    }
    if (mod.splitAdd !== undefined) {
      this.pending.splitAdd = Math.min(
        6,
        Math.round(safeAdd(this.pending.splitAdd, safeNum(mod.splitAdd, 0)))
      );
    }
    if (mod.bonusProjectiles !== undefined) {
      this.pending.bonusProjectiles = Math.min(
        8,
        Math.round(safeAdd(this.pending.bonusProjectiles, safeNum(mod.bonusProjectiles, 0)))
      );
    }
    if (mod.recoilMul !== undefined && mod.recoilMul > 0) {
      this.pending.recoilMul = Math.max(
        0.25,
        safeMul(this.pending.recoilMul, safeNum(mod.recoilMul, 1))
      );
    }
    if (mod.burnDps !== undefined) {
      this.pending.burnDps = safeAdd(this.pending.burnDps, safeNum(mod.burnDps, 0));
    }
    if (mod.chainLightning) {
      this.pending.chainLightning = true;
    }
    if (mod.vulnerableMul !== undefined && mod.vulnerableMul > 1) {
      this.pending.vulnerableMul = Math.max(
        this.pending.vulnerableMul,
        safeNum(mod.vulnerableMul, 1)
      );
    }
  }

  public recordDiscard(): DiscardReactionResult {
    this.roomDiscardCount = safeAdd(this.roomDiscardCount, 1);
    this.totalDiscardCount = safeAdd(this.totalDiscardCount, 1);

    let triggerTripletCascade = false;
    if (this.lawOfSpentBrassTimer > 0 && this.totalDiscardCount % 3 === 0) {
      triggerTripletCascade = true;
      this.empowerNextBullet({ damageMul: 1.25, critChanceAdd: 0.15 }, 2);
      this.lastTriggerLabel = '余壳律法·三重倾泻';
    }

    return {
      triggerTripletCascade,
      roomDiscardCount: this.roomDiscardCount,
      totalDiscardCount: this.totalDiscardCount
    };
  }

  public recordSwapOrRotate(movedIntoSlot0: boolean): void {
    this.swapRotateStacks = Math.min(4, safeAdd(this.swapRotateStacks, 1));
    if (movedIntoSlot0) {
      this.slot0SwappedTimer = 2.0;
    }
    if (this.lawOfChamberOrderTimer > 0) {
      this.empowerNextBullet({ damageMul: 1.3, bounceAdd: 1 }, 1);
      this.lastTriggerLabel = '弹膛秩序·首弹增幅';
    }
  }

  public consumeSwapRotateStacks(): number {
    const stacks = this.swapRotateStacks;
    this.swapRotateStacks = 0;
    return stacks;
  }

  /**
   * Computes big-number-safe chain cascade damage multiplier from sequence combo length.
   */
  public computeCascadeScaling(comboLen: number): number {
    const safeLen = Math.max(0, safeNum(comboLen, 0));
    const bonus = safeMul(safeLen, 0.06);
    // Keep normal combat balanced while safely supporting huge synthetic combo numbers
    const cappedBonus = Math.min(1.8, bonus);
    return safeAdd(1, cappedBonus);
  }

  public evaluateCardPlay(
    def: CardDef,
    slotIndex: number,
    fromAnchored: boolean
  ): SequenceEvalResult {
    const prev1 = this.history.length >= 1 ? this.history[this.history.length - 1] : null;
    const prev2 = this.history.length >= 2 ? this.history[this.history.length - 2] : null;

    let damageMul = 1;
    let critChanceAdd = 0;
    let bounceAdd = 0;
    let pierceAdd = 0;
    let splitAdd = 0;
    let bonusProjectiles = 0;
    let recoilMul = 1;
    let burnDps = 0;
    let chainLightning = false;
    let vulnerableMul = 0;

    // 1) Adjacent Pair evaluation
    let pairTriggered = false;
    let pairReason: string | null = null;

    if (this.guaranteedPairNext) {
      pairTriggered = true;
      pairReason = 'twin_sync';
      this.guaranteedPairNext = false;
    } else if (prev1) {
      if (prev1.category === def.category) {
        pairTriggered = true;
        pairReason = `same_cat:${def.category}`;
      } else if (
        ADJACENT_PAIR_TRANSITIONS.some(
          ([fromCat, toCat]) => prev1.category === fromCat && def.category === toCat
        )
      ) {
        pairTriggered = true;
        pairReason = `transition:${prev1.category}->${def.category}`;
      } else {
        const sharedTag = def.tags.find(
          (t) => PAIR_SYNERGY_TAGS.has(t) && prev1.tags.includes(t)
        );
        if (sharedTag) {
          pairTriggered = true;
          pairReason = `tag:${sharedTag}`;
        }
      }
    }

    if (pairTriggered) {
      damageMul = safeMul(damageMul, 1.1);
      if (def.category === 'ATTACK_MOD' || def.tags.includes('projectile')) {
        bounceAdd = safeAdd(bounceAdd, 1);
      } else {
        critChanceAdd = safeAdd(critChanceAdd, 0.08);
      }
    }

    // 2) Triplet evaluation (matching 3 categories OR 3 distinct categories)
    let tripletTriggered = false;
    let tripletKind: 'matching' | 'distinct' | null = null;
    if (prev1 && prev2) {
      if (prev2.category === prev1.category && prev1.category === def.category) {
        tripletTriggered = true;
        tripletKind = 'matching';
      } else if (
        prev2.category !== prev1.category &&
        prev1.category !== def.category &&
        prev2.category !== def.category
      ) {
        tripletTriggered = true;
        tripletKind = 'distinct';
      }
    }

    if (tripletTriggered) {
      damageMul = safeMul(damageMul, tripletKind === 'matching' ? 1.16 : 1.14);
      critChanceAdd = safeAdd(critChanceAdd, 0.1);
    }

    // Update sequence combo length
    if (pairTriggered || tripletTriggered || this.lawOfUnbrokenCadenceTimer > 0) {
      this.comboLength = safeAdd(this.comboLength, tripletTriggered ? 2 : 1);
    } else {
      this.comboLength = 1;
    }
    this.comboDecayTimer = this.lawOfUnbrokenCadenceTimer > 0 ? 8.0 : 5.0;

    // 3) Next-Bullet Empowerment consumption
    let empoweredConsumed = false;
    if (this.pending.charges > 0) {
      empoweredConsumed = true;
      damageMul = safeMul(damageMul, this.pending.damageMul);
      critChanceAdd = safeAdd(critChanceAdd, this.pending.critChanceAdd);
      bounceAdd = safeAdd(bounceAdd, this.pending.bounceAdd);
      pierceAdd = safeAdd(pierceAdd, this.pending.pierceAdd);
      splitAdd = safeAdd(splitAdd, this.pending.splitAdd);
      bonusProjectiles = safeAdd(bonusProjectiles, this.pending.bonusProjectiles);
      recoilMul = safeMul(recoilMul, this.pending.recoilMul);
      burnDps = safeAdd(burnDps, this.pending.burnDps);
      chainLightning = this.pending.chainLightning;
      vulnerableMul = this.pending.vulnerableMul;

      this.pending.charges -= 1;
      if (this.pending.charges <= 0) {
        this.pending = createNeutralEmpowerment();
      }
    }

    // 4) Chamber Position Bonuses (first-bullet slot 0, odd-index, even-index)
    const parityMultiplier = this.parityFlipTimer > 0 ? 2 : 1;
    let firstBulletTriggered = false;
    let slotParity: 'odd' | 'even' | 'anchored' = 'anchored';

    if (!fromAnchored && slotIndex >= 0) {
      if (slotIndex === 0 || this.forceFirstBulletNext) {
        firstBulletTriggered = true;
        this.forceFirstBulletNext = false;
        const firstBonus = safeMul(0.08, parityMultiplier);
        damageMul = safeMul(damageMul, safeAdd(1, firstBonus));
      }

      if (slotIndex % 2 === 1) {
        slotParity = 'odd';
        const oddBase = safeAdd(0.06, this.oddSlotDamageBonus);
        const oddBonus = safeMul(oddBase, parityMultiplier);
        damageMul = safeMul(damageMul, safeAdd(1, oddBonus));
      } else {
        slotParity = 'even';
        critChanceAdd = safeAdd(critChanceAdd, safeMul(0.05, parityMultiplier));
        recoilMul = safeMul(recoilMul, parityMultiplier > 1 ? 0.8 : 0.9);
      }
    }

    // 5) Chain Cascade scaling
    const cascadeDamageMul = this.computeCascadeScaling(this.comboLength);
    const cascadeChainBonus = this.comboLength >= 6 ? 2 : this.comboLength >= 3 ? 1 : 0;

    // Record into bounded firing history buffer
    this.history.push({
      defId: def.id,
      category: def.category,
      lifecycle: def.lifecycle,
      tags: def.tags,
      slotIndex,
      fromAnchored
    });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    // Update UI feedback label
    if (tripletTriggered) {
      this.lastTriggerLabel =
        tripletKind === 'matching' ? '三重同调连锁!' : '三重异构爆发!';
    } else if (pairTriggered) {
      this.lastTriggerLabel = '邻位连携!';
    } else if (empoweredConsumed) {
      this.lastTriggerLabel = '充能弹药释放!';
    } else if (firstBulletTriggered) {
      this.lastTriggerLabel = '首弹增幅';
    } else {
      this.lastTriggerLabel = '';
    }
    this.lastEvalDamageMul = safeNum(damageMul, 1);

    return {
      comboLength: this.comboLength,
      pairTriggered,
      pairReason,
      tripletTriggered,
      tripletKind,
      firstBulletTriggered,
      slotParity,
      empoweredConsumed,
      damageMul: safeNum(damageMul, 1),
      critChanceAdd: safeNum(critChanceAdd, 0),
      bounceAdd: Math.round(safeNum(bounceAdd, 0)),
      pierceAdd: Math.round(safeNum(pierceAdd, 0)),
      splitAdd: Math.round(safeNum(splitAdd, 0)),
      bonusProjectiles: Math.round(safeNum(bonusProjectiles, 0)),
      recoilMul: Math.max(0.2, safeNum(recoilMul, 1)),
      burnDps: safeNum(burnDps, 0),
      chainLightning,
      vulnerableMul: safeNum(vulnerableMul, 0),
      cascadeChainBonus,
      cascadeDamageMul
    };
  }
}
