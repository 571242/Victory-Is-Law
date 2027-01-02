import { ARCHETYPES, getCardDef } from '../data/index.ts';
import { safeAdd } from './bignum.ts';
import type { GameEventBus } from './eventBus.ts';
import type { SeededRng } from './rng.ts';
import type { ArchetypeId, CardInstance, DeckState } from './types.ts';

let uidSeq = 1;

export function createCardInstance(
  defId: string,
  upgradeLevel = 0,
  isInterference = false
): CardInstance {
  const def = getCardDef(defId);
  let maxUses: number | null = null;
  let remainingUses: number | null = null;
  let playsUntilExpire: number | null = null;

  if (def.lifecycle === 'STANDARD') {
    maxUses = def.maxUses ?? 6;
    remainingUses = maxUses;
  } else if (def.lifecycle === 'EPHEMERAL') {
    playsUntilExpire = def.expireInPlays ?? 3;
  } else if (def.lifecycle === 'SPECIAL') {
    if (def.maxUses !== undefined) {
      maxUses = def.maxUses;
      remainingUses = def.maxUses;
    }
    if (def.expireInPlays !== undefined) {
      playsUntilExpire = def.expireInPlays;
    }
  }

  return {
    uid: `c_${uidSeq++}`,
    defId,
    upgradeLevel,
    overlimitStacks: 0,
    cooldownRemaining: 0,
    remainingUses,
    maxUses,
    playsUntilExpire,
    killCharge: 0,
    growthStacks: 0,
    isInterference
  };
}

export function createInitialDeck(
  archetype: ArchetypeId,
  rng: SeededRng
): DeckState {
  const starter = ARCHETYPES[archetype];
  const anchored = starter.anchoredIds.map((id) => createCardInstance(id));
  const drawPile = starter.starterDeckIds.map((id) => createCardInstance(id));
  rng.shuffle(drawPile);

  const deck: DeckState = {
    anchored,
    drawPile,
    hand: [],
    discardPile: [],
    exhaustCount: 0,
    expiredCount: 0,
    depletedCount: 0,
    generatedCount: 0,
    playedCount: 0,
    discardCount: 0,
    roomDiscardCount: 0,
    overdrawCount: 0,
    maxHandSize: 7
  };

  drawCards(deck, 4, rng);
  return deck;
}

export function drawCards(
  deck: DeckState,
  count: number,
  rng: SeededRng,
  bus?: GameEventBus
): CardInstance[] {
  const drawn: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    if (deck.drawPile.length === 0) {
      if (deck.discardPile.length === 0) break;
      deck.drawPile.push(...deck.discardPile);
      deck.discardPile.length = 0;
      rng.shuffle(deck.drawPile);
    }
    const next = deck.drawPile.pop();
    if (!next) break;
    if (deck.hand.length >= deck.maxHandSize) {
      deck.discardPile.push(next);
      deck.overdrawCount += 1;
      bus?.emit('onCardOverdraw', {
        cardId: next.defId,
        source: 'draw',
        count: deck.overdrawCount
      });
      continue;
    }
    deck.hand.push(next);
    drawn.push(next);
  }
  return drawn;
}

export function generateEphemeralCard(
  deck: DeckState,
  defId: string,
  count: number,
  bus: GameEventBus,
  source: string,
  upgradeBonus = 0
): CardInstance[] {
  const created: CardInstance[] = [];
  const def = getCardDef(defId);
  const isInterference = def.rarity === 'curse';
  for (let i = 0; i < count; i++) {
    const inst = createCardInstance(defId, upgradeBonus, isInterference);
    if (deck.hand.length < deck.maxHandSize) {
      deck.hand.push(inst);
      deck.generatedCount += 1;
      created.push(inst);
      bus.emit('onCardGenerated', { cardId: defId, source });
    } else if (def.lifecycle === 'EPHEMERAL') {
      const replaceIdx = deck.hand.findIndex(
        (c) => getCardDef(c.defId).lifecycle === 'EPHEMERAL' && !c.isInterference
      );
      deck.overdrawCount += 1;
      let replacedCardId: string | undefined;
      if (replaceIdx >= 0) {
        replacedCardId = deck.hand[replaceIdx].defId;
        deck.hand.splice(replaceIdx, 1);
        deck.hand.push(inst);
        deck.generatedCount += 1;
        created.push(inst);
        bus.emit('onCardGenerated', { cardId: defId, source });
      }
      bus.emit('onCardOverdraw', {
        cardId: defId,
        source,
        count: deck.overdrawCount,
        replacedCardId
      });
    } else {
      deck.drawPile.push(inst);
      deck.generatedCount += 1;
      deck.overdrawCount += 1;
      created.push(inst);
      bus.emit('onCardGenerated', { cardId: defId, source });
      bus.emit('onCardOverdraw', {
        cardId: defId,
        source,
        count: deck.overdrawCount
      });
    }
  }
  return created;
}

/**
 * Decrement playsUntilExpire on all OTHER ephemeral cards currently in hand.
 * Any ephemeral card whose countdown hits 0 expires and vanishes immediately!
 */
export function tickEphemeralPlayCountdowns(
  deck: DeckState,
  playedCardUid: string,
  bus: GameEventBus
): number {
  let expired = 0;
  for (let i = deck.hand.length - 1; i >= 0; i--) {
    const c = deck.hand[i];
    if (c.uid === playedCardUid) continue;
    if (c.playsUntilExpire === null) continue;
    c.playsUntilExpire -= 1;
    if (c.playsUntilExpire <= 0) {
      deck.hand.splice(i, 1);
      const expiredDef = getCardDef(c.defId);
      if (expiredDef.lifecycle === 'SPECIAL' && expiredDef.specialRule === 'TRIGGER_ON_EXPIRE') {
        c.playsUntilExpire = expiredDef.expireInPlays ?? 2;
        deck.discardPile.push(c);
      }
      deck.expiredCount += 1;
      expired += 1;
      bus.emit('onCardExpired', { cardId: c.defId, count: deck.expiredCount });
    }
  }
  return expired;
}

export function resolveCardPostPlay(
  deck: DeckState,
  card: CardInstance,
  fromAnchored: boolean,
  bus: GameEventBus
): { expiredOthers: number; depletedSelf: boolean } {
  const def = getCardDef(card.defId);
  deck.playedCount += 1;
  let depletedSelf = false;

  // Tick countdown on OTHER ephemeral cards in hand before removing played card
  const expiredOthers = tickEphemeralPlayCountdowns(deck, card.uid, bus);

  if (fromAnchored || def.lifecycle === 'ANCHORED') {
    // Anchored cards: unlimited uses, cooldown-based
    card.cooldownRemaining = Math.max(0.25, def.cooldownSec ?? 1.4);
  } else {
    const idx = deck.hand.findIndex((c) => c.uid === card.uid);
    if (idx >= 0) {
      deck.hand.splice(idx, 1);
    }
    if (def.lifecycle === 'EPHEMERAL') {
      deck.exhaustCount += 1;
      bus.emit('onCardExhausted', { cardId: card.defId, count: deck.exhaustCount });
    } else if (def.lifecycle === 'STANDARD') {
      // Standard cards consume 1 use; depleted cards shatter out of deck!
      if (card.remainingUses !== null) {
        card.remainingUses = Math.max(0, card.remainingUses - 1);
      }
      if (card.remainingUses !== null && card.remainingUses <= 0) {
        depletedSelf = true;
        deck.depletedCount += 1;
        deck.exhaustCount += 1;
        bus.emit('onCardDepleted', { cardId: card.defId, count: deck.depletedCount });
        bus.emit('onCardExhausted', { cardId: card.defId, count: deck.exhaustCount });
      } else {
        deck.discardPile.push(card);
      }
    } else {
      // SPECIAL card post-play behavior
      if (def.specialRule === 'CHARGE_ON_KILL') {
        card.killCharge = 0;
      }
      if (card.remainingUses !== null) {
        card.remainingUses = Math.max(0, card.remainingUses - 1);
        if (card.remainingUses <= 0) {
          depletedSelf = true;
          deck.depletedCount += 1;
          deck.exhaustCount += 1;
          bus.emit('onCardDepleted', { cardId: card.defId, count: deck.depletedCount });
          bus.emit('onCardExhausted', { cardId: card.defId, count: deck.exhaustCount });
        } else {
          deck.discardPile.push(card);
        }
      } else {
        deck.discardPile.push(card);
      }
    }
  }

  bus.emit('onCardPlay', {
    cardId: card.defId,
    lifecycle: def.lifecycle,
    category: def.category,
    cost: def.cost,
    handSizeAfter: deck.hand.length
  });

  return { expiredOthers, depletedSelf };
}

export function tickAnchoredCooldowns(deck: DeckState, dt: number): void {
  for (const c of deck.anchored) {
    if (c.cooldownRemaining > 0) {
      c.cooldownRemaining = Math.max(0, c.cooldownRemaining - dt);
    }
  }
}

export function chargeKillSpecialCards(deck: DeckState, amount = 1): void {
  const all = [...deck.hand, ...deck.drawPile, ...deck.discardPile];
  for (const c of all) {
    const def = getCardDef(c.defId);
    if (def.lifecycle === 'SPECIAL' && def.specialRule === 'CHARGE_ON_KILL') {
      const req = def.killChargeRequired ?? 4;
      c.killCharge = Math.min(req, c.killCharge + amount);
    }
  }
}

export function findShieldBreakAutoCards(deck: DeckState): CardInstance[] {
  return deck.hand.filter((c) => {
    const def = getCardDef(c.defId);
    return (
      def.lifecycle === 'SPECIAL' &&
      // AUTO_ON_SHIELD_BREAK is kept as a deprecated compatibility alias for SHIELD_BREAK_AUTO
      (def.specialRule === 'SHIELD_BREAK_AUTO' || def.specialRule === 'AUTO_ON_SHIELD_BREAK')
    );
  });
}

export function rechargeStandardCardUses(deck: DeckState, amount: number): number {
  let recharged = 0;
  const all = [...deck.hand, ...deck.drawPile, ...deck.discardPile];
  for (const c of all) {
    if (c.maxUses !== null && c.remainingUses !== null && c.remainingUses < c.maxUses) {
      c.remainingUses = Math.min(c.maxUses, c.remainingUses + amount);
      recharged += 1;
    }
  }
  return recharged;
}

export function purgeEphemeralOnRoomExit(
  deck: DeckState,
  rng: SeededRng,
  bus: GameEventBus
): number {
  let removed = 0;
  const keepHand: CardInstance[] = [];
  for (const c of deck.hand) {
    if (getCardDef(c.defId).lifecycle === 'EPHEMERAL') {
      removed += 1;
    } else {
      keepHand.push(c);
    }
  }
  deck.hand = keepHand;
  deck.drawPile = deck.drawPile.filter(
    (c) => getCardDef(c.defId).lifecycle !== 'EPHEMERAL'
  );
  deck.discardPile = deck.discardPile.filter(
    (c) => getCardDef(c.defId).lifecycle !== 'EPHEMERAL'
  );
  for (const c of deck.anchored) {
    c.cooldownRemaining = 0;
  }
  if (deck.hand.length < 4) {
    drawCards(deck, 4 - deck.hand.length, rng);
  }
  if (removed > 0) {
    deck.exhaustCount += removed;
    bus.emit('onCardExhausted', { cardId: 'room_purge', count: removed });
  }
  return removed;
}

export function addCardToDeck(deck: DeckState, defId: string): CardInstance {
  const def = getCardDef(defId);
  const inst = createCardInstance(defId);
  if (def.lifecycle === 'ANCHORED') {
    if (deck.anchored.length < 3) {
      deck.anchored.push(inst);
    } else {
      deck.anchored[0].upgradeLevel += 1;
      return deck.anchored[0];
    }
  } else {
    deck.discardPile.push(inst);
  }
  return inst;
}

export function upgradeRandomCards(
  deck: DeckState,
  count: number,
  rng: SeededRng,
  overlimit = false
): CardInstance[] {
  const pool = [...deck.anchored, ...deck.hand, ...deck.drawPile, ...deck.discardPile];
  if (pool.length === 0) return [];
  rng.shuffle(pool);
  const upgraded: CardInstance[] = [];
  for (let i = 0; i < Math.min(count, pool.length); i++) {
    if (overlimit) {
      pool[i].overlimitStacks += 1;
    } else {
      pool[i].upgradeLevel += 1;
      if (pool[i].maxUses !== null && pool[i].remainingUses !== null) {
        pool[i].maxUses = (pool[i].maxUses ?? 6) + 2;
        pool[i].remainingUses = Math.min(pool[i].maxUses!, (pool[i].remainingUses ?? 0) + 2);
      }
    }
    upgraded.push(pool[i]);
  }
  return upgraded;
}

/**
 * Manually discard/eject a card from the magazine hand at `slotIndex`.
 * Ephemeral cards exhaust instead of entering the discard pile.
 */
export function discardCard(
  deck: DeckState,
  slotIndex: number,
  bus: GameEventBus
): CardInstance | null {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= deck.hand.length) {
    return null;
  }
  const [removed] = deck.hand.splice(slotIndex, 1);
  if (!removed) return null;

  const def = getCardDef(removed.defId);
  if (def.lifecycle === 'EPHEMERAL') {
    deck.exhaustCount = safeAdd(deck.exhaustCount, 1);
    bus.emit('onCardExhausted', { cardId: removed.defId, count: deck.exhaustCount });
  } else {
    deck.discardPile.push(removed);
  }

  deck.discardCount = safeAdd(deck.discardCount ?? 0, 1);
  deck.roomDiscardCount = safeAdd(deck.roomDiscardCount ?? 0, 1);

  bus.emit('onCardDiscarded', {
    cardId: removed.defId,
    slotIndex,
    lifecycle: def.lifecycle,
    count: deck.discardCount,
    roomCount: deck.roomDiscardCount
  });

  return removed;
}

/**
 * Swap two magazine slots in place and emit `onChamberSwapped`.
 */
export function swapMagazineSlots(
  deck: DeckState,
  indexA: number,
  indexB: number,
  bus: GameEventBus
): boolean {
  if (
    !Number.isInteger(indexA) ||
    !Number.isInteger(indexB) ||
    indexA < 0 ||
    indexB < 0 ||
    indexA >= deck.hand.length ||
    indexB >= deck.hand.length ||
    indexA === indexB
  ) {
    return false;
  }

  const cardA = deck.hand[indexA];
  const cardB = deck.hand[indexB];
  deck.hand[indexA] = cardB;
  deck.hand[indexB] = cardA;

  bus.emit('onChamberSwapped', {
    indexA,
    indexB,
    cardAId: cardA.defId,
    cardBId: cardB.defId
  });

  return true;
}

/**
 * Rotate the magazine hand left or right by one slot and emit `onChamberRotated`.
 */
export function rotateMagazine(
  deck: DeckState,
  direction: 'left' | 'right',
  bus: GameEventBus
): boolean {
  if (deck.hand.length < 2) return false;

  if (direction === 'left') {
    const first = deck.hand.shift()!;
    deck.hand.push(first);
  } else {
    const last = deck.hand.pop()!;
    deck.hand.unshift(last);
  }

  bus.emit('onChamberRotated', {
    direction,
    newSlot0CardId: deck.hand[0].defId,
    handSize: deck.hand.length
  });

  return true;
}
