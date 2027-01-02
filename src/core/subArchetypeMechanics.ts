import { CARD_MAP, RELIC_MAP } from '../data/index.ts';
import { safeAdd, safeMul, safeNum } from './bignum.ts';
import type { GameEventBus } from './eventBus.ts';
import type { SeededRng } from './rng.ts';
import type {
  CardDef,
  CardGrowthEffectSpec,
  CardInstance,
  DeckState,
  SpendPointEffectSpec,
  SubArchetypeId
} from './types.ts';

export const SUB_ARCHETYPE_IDS: readonly SubArchetypeId[] = [
  'discard',
  'swap',
  'growth',
  'point_stack',
  'resurrect',
  'weapon',
  'backstab',
  'chain',
  'magazine',
  'synthesis',
  'overdraw',
  'last_shot'
];

export const MAX_CARD_GROWTH_STACKS = 30;
export const GROWTH_SCALE_PER_STACK = 0.12;
export const MAX_GROWTH_DAMAGE_MUL = 4.6;

export interface GrowthMutationResult {
  prevStacks: number;
  newStacks: number;
  gained: number;
}

/**
 * Permanently increases a CardInstance's bounded `growthStacks` through bignum.ts.
 */
export function growCardInstance(
  card: CardInstance,
  delta: number,
  maxStacks = MAX_CARD_GROWTH_STACKS
): GrowthMutationResult {
  const cap = Math.max(1, Math.min(MAX_CARD_GROWTH_STACKS, Math.floor(safeNum(maxStacks, MAX_CARD_GROWTH_STACKS))));
  const prevStacks = Math.max(0, Math.min(cap, Math.floor(safeNum(card.growthStacks ?? 0, 0))));
  const add = Math.max(0, Math.floor(safeNum(delta, 0)));
  const nextRaw = safeAdd(prevStacks, add);
  const newStacks = Math.max(prevStacks, Math.min(cap, Math.floor(safeNum(nextRaw, prevStacks))));
  card.growthStacks = newStacks;
  return {
    prevStacks,
    newStacks,
    gained: newStacks - prevStacks
  };
}

/**
 * Computes the bounded big-number-safe power multiplier contributed by `growthStacks`.
 */
export function computeGrowthScale(
  growthStacks: number | undefined,
  perStack = GROWTH_SCALE_PER_STACK
): number {
  const stacks = Math.max(
    0,
    Math.min(MAX_CARD_GROWTH_STACKS, Math.floor(safeNum(growthStacks ?? 0, 0)))
  );
  if (stacks <= 0) return 1;
  const bonus = safeMul(stacks, Math.max(0, safeNum(perStack, GROWTH_SCALE_PER_STACK)));
  return Math.min(MAX_GROWTH_DAMAGE_MUL, Math.max(1, safeAdd(1, bonus)));
}

/**
 * Applies a declarative `CardGrowthEffectSpec` to the targeted cards in deck/hand,
 * emitting `onCardGrowth` for each card that actually gained stacks.
 */
export function applyCardGrowthTargets(
  deck: DeckState,
  playedCard: CardInstance,
  spec: CardGrowthEffectSpec,
  rng: SeededRng,
  bus: GameEventBus,
  source: string
): CardInstance[] {
  const maxStacks = spec.maxStacks ?? MAX_CARD_GROWTH_STACKS;
  const targets: CardInstance[] = [];

  if (spec.target === 'self') {
    targets.push(playedCard);
  } else if (spec.target === 'hand_all') {
    for (const c of deck.hand) {
      if (!c.isInterference) targets.push(c);
    }
    if (!targets.some((c) => c.uid === playedCard.uid)) {
      targets.push(playedCard);
    }
  } else if (spec.target === 'hand_random') {
    const pool = deck.hand.filter((c) => !c.isInterference);
    if (pool.length > 0) {
      targets.push(pool[rng.int(0, pool.length - 1)]);
    } else {
      targets.push(playedCard);
    }
  } else if (spec.target === 'deck_random') {
    const pool = [...deck.hand, ...deck.drawPile, ...deck.discardPile].filter(
      (c) => !c.isInterference && CARD_MAP.get(c.defId)?.lifecycle !== 'EPHEMERAL'
    );
    if (pool.length > 0) {
      targets.push(pool[rng.int(0, pool.length - 1)]);
    } else {
      targets.push(playedCard);
    }
  } else if (spec.target === 'growth_tagged') {
    const all = [...deck.hand, ...deck.drawPile, ...deck.discardPile];
    for (const c of all) {
      const def = CARD_MAP.get(c.defId);
      if (def?.subArchetype === 'growth' || def?.tags.includes('growth')) {
        targets.push(c);
      }
    }
    if (targets.length === 0) targets.push(playedCard);
  }

  const grown: CardInstance[] = [];
  for (const target of targets) {
    const res = growCardInstance(target, spec.stacks, maxStacks);
    if (res.gained > 0) {
      grown.push(target);
      bus.emit('onCardGrowth', {
        cardId: target.defId,
        uid: target.uid,
        prevStacks: res.prevStacks,
        newStacks: res.newStacks,
        gained: res.gained,
        source
      });
    }
  }
  return grown;
}

/**
 * Grows any cards currently in hand that carry `effects.cardGrowth.growOnKill`.
 */
export function growHandCardsOnKill(
  deck: DeckState,
  isBoss: boolean,
  bus: GameEventBus
): number {
  let totalGained = 0;
  for (const c of deck.hand) {
    const def = CARD_MAP.get(c.defId);
    const onKillDelta = def?.effects.cardGrowth?.growOnKill;
    if (!onKillDelta || onKillDelta <= 0) continue;
    const delta = isBoss ? onKillDelta * 2 : onKillDelta;
    const res = growCardInstance(
      c,
      delta,
      def.effects.cardGrowth?.maxStacks ?? MAX_CARD_GROWTH_STACKS
    );
    if (res.gained > 0) {
      totalGained = safeAdd(totalGained, res.gained);
      bus.emit('onCardGrowth', {
        cardId: c.defId,
        uid: c.uid,
        prevStacks: res.prevStacks,
        newStacks: res.newStacks,
        gained: res.gained,
        source: isBoss ? 'boss_kill' : 'enemy_kill'
      });
    }
  }
  return totalGained;
}

export interface SpendPointsOutcome {
  spent: number;
  remaining: number;
  damageMul: number;
  shieldGain: number;
  energyGain: number;
  drawCount: number;
  growthStacksToInfuse: number;
}

/**
 * Pure, big-number-safe computation for spendable point-stacking cards.
 * Consumes from the player's existing `verdictStacks` pool without duplicating resources.
 */
export function computeSpendPointsOutcome(
  availablePoints: number,
  spec: SpendPointEffectSpec
): SpendPointsOutcome {
  const safeAvail = Math.max(0, Math.floor(safeNum(availablePoints, 0)));
  const minSpend = Math.max(1, Math.floor(safeNum(spec.minSpend ?? 1, 1)));
  const maxSpend = Math.max(1, Math.min(20, Math.floor(safeNum(spec.maxSpend, 1))));

  if (safeAvail < minSpend) {
    return {
      spent: 0,
      remaining: safeAvail,
      damageMul: 1,
      shieldGain: 0,
      energyGain: 0,
      drawCount: 0,
      growthStacksToInfuse: 0
    };
  }

  const spent = Math.min(safeAvail, maxSpend);
  const remaining = Math.max(0, safeAvail - spent);
  const dmgBonus = spec.damageMulPerPoint
    ? Math.min(4.0, safeMul(spent, Math.max(0, safeNum(spec.damageMulPerPoint, 0))))
    : 0;
  const damageMul = Math.max(1, safeAdd(1, dmgBonus));
  const shieldGain = spec.shieldPerPoint
    ? Math.min(180, Math.round(safeMul(spent, Math.max(0, safeNum(spec.shieldPerPoint, 0)))))
    : 0;
  const energyGain = spec.energyPerPoint
    ? Math.min(5, safeMul(spent, Math.max(0, safeNum(spec.energyPerPoint, 0))))
    : 0;
  const drawCount =
    spec.drawPerPoints && spec.drawPerPoints > 0
      ? Math.min(3, Math.floor(spent / Math.max(1, Math.floor(spec.drawPerPoints))))
      : 0;
  const growthStacksToInfuse = spec.growthPerPoint
    ? Math.min(10, Math.floor(safeMul(spent, Math.max(0, safeNum(spec.growthPerPoint, 0)))))
    : 0;

  return {
    spent,
    remaining,
    damageMul,
    shieldGain,
    energyGain,
    drawCount,
    growthStacksToInfuse
  };
}

/**
 * Counts how many cards and relics in the player's current build belong to each SubArchetypeId,
 * returning the dominant sub-archetype if the player has committed (>= 2 matching cards/relics).
 */
export function getDominantSubArchetype(
  deck: DeckState,
  relics: ReadonlyArray<{ id: string; stacks: number }>
): SubArchetypeId | null {
  const counts = new Map<SubArchetypeId, number>();
  const allCards = [...deck.anchored, ...deck.hand, ...deck.drawPile, ...deck.discardPile];
  for (const c of allCards) {
    const sub = CARD_MAP.get(c.defId)?.subArchetype;
    if (sub) counts.set(sub, (counts.get(sub) ?? 0) + 1);
  }
  for (const r of relics) {
    const sub = RELIC_MAP.get(r.id)?.subArchetype;
    if (sub) counts.set(sub, (counts.get(sub) ?? 0) + 2);
  }

  let best: SubArchetypeId | null = null;
  let bestCount = 0;
  for (const [sub, cnt] of counts) {
    if (cnt > bestCount) {
      best = sub;
      bestCount = cnt;
    }
  }
  return bestCount >= 2 ? best : null;
}

/**
 * Orders candidate reward cards with optional gentle affinity toward the player's dominant
 * sub-archetype (reserving at most 1 of 3 slots so starter archetype balance stays intact).
 */
export function selectAffinityRewardCards(
  candidates: readonly CardDef[],
  dominantSub: SubArchetypeId | null,
  count: number,
  rng: SeededRng
): CardDef[] {
  const copy = [...candidates];
  rng.shuffle(copy);
  if (!dominantSub || count <= 1) {
    return copy.slice(0, count);
  }
  const affinityIdx = copy.findIndex((c) => c.subArchetype === dominantSub);
  if (affinityIdx <= 0) {
    return copy.slice(0, count);
  }
  // Surface 1 matching sub-archetype card into slot 0, keeping the other slots unskewed
  const [matched] = copy.splice(affinityIdx, 1);
  copy.unshift(matched);
  return copy.slice(0, count);
}
