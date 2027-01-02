import { RELIC_MAP } from '../data/index.ts';
import type { GameEventBus } from './eventBus.ts';
import type { SeededRng } from './rng.ts';
import type {
  GameEventName,
  RelicTriggerEffect,
  RelicTriggerFilter
} from './types.ts';

/**
 * The 12 core gameplay hooks wired to declarative relic triggers.
 */
export const CORE_RELIC_TRIGGER_EVENTS: readonly GameEventName[] = [
  'onAttack',
  'onProjectileHit',
  'onKill',
  'onCardPlay',
  'onCardGenerated',
  'onCardExhausted',
  'onCardExpired',
  'onCardDepleted',
  'onSummonSpawn',
  'onDodge',
  'onBulletTimeEnter',
  'onRoomClear'
];

export const LAST_SHOT_RELIC_TRIGGER_EVENTS: readonly GameEventName[] = [
  'onLastCardPlayed',
  'onHandEmpty'
];

export const COMBAT_HOOK_RELIC_TRIGGER_EVENTS: readonly GameEventName[] = [
  'onProjectileBounce',
  'onProjectileSplit',
  'onCardSynthesized',
  'onCascadeTier',
  'onSummonChainDetonate',
  'onPerfectBulletTime'
];

export const EXTENDED_RELIC_TRIGGER_EVENTS: readonly GameEventName[] = [
  'onCardOverdraw',
  'onCardDiscarded',
  'onChamberSwapped',
  'onChamberRotated',
  'onSequenceCombo',
  'onCardGrowth',
  'onPointsSpent',
  ...LAST_SHOT_RELIC_TRIGGER_EVENTS,
  ...COMBAT_HOOK_RELIC_TRIGGER_EVENTS
];

export const ALL_RELIC_TRIGGER_EVENTS: readonly GameEventName[] = [
  ...CORE_RELIC_TRIGGER_EVENTS,
  ...EXTENDED_RELIC_TRIGGER_EVENTS
];

export const DEFAULT_MAX_TRIGGERS_PER_ROOM = 24;

export interface OwnedRelicRef {
  id: string;
  stacks: number;
}

export interface RelicTriggerDispatchContext {
  getOwnedRelics: () => readonly OwnedRelicRef[];
  getRng: () => SeededRng;
  applyEffect: (relicId: string, effect: RelicTriggerEffect, stacks: number) => void;
}

export function matchesRelicFilter(
  filter: RelicTriggerFilter | undefined,
  payload: Record<string, unknown>
): boolean {
  if (!filter) return true;
  if (filter.source !== undefined && payload.source !== filter.source) return false;
  if (filter.lifecycle !== undefined && payload.lifecycle !== filter.lifecycle) return false;
  if (filter.category !== undefined && payload.category !== filter.category) return false;
  if (filter.isCrit !== undefined && payload.isCrit !== filter.isCrit) return false;
  if (filter.isBoss !== undefined && payload.isBoss !== filter.isBoss) return false;
  if (filter.roomType !== undefined && payload.roomType !== filter.roomType) return false;
  return true;
}

/**
 * Pure-logic declarative relic trigger dispatcher.
 * Enforces per-trigger internal cooldowns, per-room trigger caps, and recursion depth limits.
 */
export class RelicTriggerDispatcher {
  private cooldowns = new Map<string, number>();
  private roomCounts = new Map<string, number>();
  private depth = 0;
  private readonly maxDepth: number;
  public totalFired = 0;

  constructor(maxDepth = 4) {
    this.maxDepth = maxDepth;
  }

  public reset(): void {
    this.cooldowns.clear();
    this.roomCounts.clear();
    this.depth = 0;
    this.totalFired = 0;
  }

  public resetRoomCaps(): void {
    this.roomCounts.clear();
  }

  public tickCooldowns(dt: number): void {
    if (this.cooldowns.size === 0) return;
    for (const [key, rem] of this.cooldowns) {
      const next = rem - dt;
      if (next <= 0) this.cooldowns.delete(key);
      else this.cooldowns.set(key, next);
    }
  }

  public getRoomTriggerCount(relicId: string, triggerId: string): number {
    return this.roomCounts.get(`${relicId}:${triggerId}`) ?? 0;
  }

  public getCooldownRemaining(relicId: string, triggerId: string): number {
    return this.cooldowns.get(`${relicId}:${triggerId}`) ?? 0;
  }

  public registerOnBus(bus: GameEventBus, ctx: RelicTriggerDispatchContext): void {
    for (const ev of ALL_RELIC_TRIGGER_EVENTS) {
      bus.on(ev, (payload) => {
        this.dispatch(ev, payload as Record<string, unknown>, ctx);
      });
    }
  }

  public dispatch<K extends GameEventName>(
    event: K,
    payload: Record<string, unknown>,
    ctx: RelicTriggerDispatchContext
  ): void {
    if (this.depth >= this.maxDepth) return;
    const ownedRelics = ctx.getOwnedRelics();
    if (!ownedRelics || ownedRelics.length === 0) return;

    this.depth += 1;
    try {
      const rng = ctx.getRng();
      for (const owned of ownedRelics) {
        const def = RELIC_MAP.get(owned.id);
        if (!def?.triggers || def.triggers.length === 0) continue;
        for (const trig of def.triggers) {
          if (trig.event !== event) continue;
          const key = `${def.id}:${trig.id}`;

          if ((this.cooldowns.get(key) ?? 0) > 0) continue;

          const roomCap = trig.maxPerRoom ?? DEFAULT_MAX_TRIGGERS_PER_ROOM;
          const firedInRoom = this.roomCounts.get(key) ?? 0;
          if (roomCap > 0 && firedInRoom >= roomCap) continue;

          if (!matchesRelicFilter(trig.filter, payload)) continue;

          if (trig.chance !== undefined) {
            const effectiveChance = Math.min(1, trig.chance + (owned.stacks - 1) * 0.1);
            if (rng.next() >= effectiveChance) continue;
          }

          if (trig.cooldownSec && trig.cooldownSec > 0) {
            this.cooldowns.set(key, trig.cooldownSec);
          }
          this.roomCounts.set(key, firedInRoom + 1);
          this.totalFired += 1;
          ctx.applyEffect(def.id, trig.effect, owned.stacks);
        }
      }
    } finally {
      this.depth -= 1;
    }
  }
}
