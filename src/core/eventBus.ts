import type { GameEventName } from './types.ts';

export interface GameEventPayloads {
  onAttack: { damage: number; projectileCount: number; source: 'player' | 'summon' };
  onProjectileHit: {
    enemyId: string;
    damage: number;
    isCrit: boolean;
    friendly: boolean;
    x: number;
    y: number;
    fromOverdraw?: boolean;
  };
  onProjectileBounce: {
    projectileId: number;
    x: number;
    y: number;
    resonanceCount: number;
    radius: number;
  };
  onProjectileSplit: {
    projectileId: number;
    x: number;
    y: number;
    childCount: number;
    resonanceCount: number;
  };
  onKill: { enemyId: string; defId: string; isBoss: boolean; x: number; y: number };
  onCardPlay: {
    cardId: string;
    lifecycle: string;
    category: string;
    cost: number;
    handSizeAfter: number;
  };
  onCardGenerated: { cardId: string; source: string };
  onCardExhausted: { cardId: string; count: number };
  onCardExpired: { cardId: string; count: number };
  onCardDepleted: { cardId: string; count: number };
  onCardOverdraw: {
    cardId: string;
    source: string;
    count: number;
    replacedCardId?: string;
  };
  onCardSynthesized: {
    trigger: 'manual' | 'sequence';
    mode: 'recipe' | 'tag_pair';
    recipeId: string;
    inputCardIds: [string, string];
    resultCardId: string;
    fusionTier: number;
    durationScale: number;
  };
  onCascadeTier: {
    tier: 1 | 2 | 3;
    streak: number;
    reward: 'chain_arc' | 'free_draw' | 'hand_upgrade';
  };
  onSummonSpawn: { summonId: string; summonType: string };
  onSummonChainDetonate: {
    x: number;
    y: number;
    chainDepth: number;
    radius: number;
    damage: number;
  };
  onDodge: { x: number; y: number };
  onBulletTimeEnter: { remaining: number };
  onPerfectBulletTime: {
    x: number;
    y: number;
    stacksAdded: number;
    closestThreatDist: number;
  };
  onRoomClear: { roomId: string; roomType: string; chapterIndex: number; endlessFloor: number };
  onCardDiscarded: {
    cardId: string;
    slotIndex: number;
    lifecycle: string;
    count: number;
    roomCount: number;
  };
  onChamberSwapped: {
    indexA: number;
    indexB: number;
    cardAId: string;
    cardBId: string;
  };
  onChamberRotated: {
    direction: 'left' | 'right';
    newSlot0CardId: string;
    handSize: number;
  };
  onSequenceCombo: {
    cardId: string;
    slotIndex: number;
    comboLength: number;
    pairTriggered: boolean;
    tripletTriggered: boolean;
    tripletKind: 'matching' | 'distinct' | null;
    empowered: boolean;
    damageMul: number;
  };
  onLastCardPlayed: {
    cardId: string;
    lifecycle: string;
    category: string;
    streak: number;
    multiplier: number;
  };
  onHandEmpty: {
    lastCardId: string;
    streak: number;
    roomLoopCount: number;
    maxLoopsPerRoom: number;
  };
  onCardGrowth: {
    cardId: string;
    uid: string;
    prevStacks: number;
    newStacks: number;
    gained: number;
    source: string;
  };
  onPointsSpent: {
    cardId: string;
    spent: number;
    remaining: number;
    damageMul: number;
  };
}

export type EventHandler<K extends GameEventName> = (
  payload: GameEventPayloads[K]
) => void;

export class GameEventBus {
  private listeners = new Map<GameEventName, Set<(payload: unknown) => void>>();
  private depth = 0;
  private readonly maxDepth = 6;
  public totalEmitted = 0;

  on<K extends GameEventName>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set<(payload: unknown) => void>();
      this.listeners.set(event, set);
    }
    const wrapped = handler as (payload: unknown) => void;
    set.add(wrapped);
    return () => {
      set?.delete(wrapped);
    };
  }

  emit<K extends GameEventName>(event: K, payload: GameEventPayloads[K]): void {
    if (this.depth >= this.maxDepth) return;
    const set = this.listeners.get(event);
    this.totalEmitted += 1;
    if (!set || set.size === 0) return;
    this.depth += 1;
    try {
      for (const fn of Array.from(set)) {
        fn(payload);
      }
    } finally {
      this.depth -= 1;
    }
  }

  listenerCount(event: GameEventName): number {
    return this.listeners.get(event)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
    this.depth = 0;
  }
}
