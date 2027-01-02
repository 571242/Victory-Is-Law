import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GameEngine } from '../src/core/engine.ts';
import { ARENA_H, ARENA_W } from '../src/core/levelGen.ts';
import { SUB_ARCHETYPE_IDS } from '../src/core/subArchetypeMechanics.ts';
import type {
  ArchetypeId,
  CardDef,
  RewardOption,
  RoomNode,
  SubArchetypeId
} from '../src/core/types.ts';
import { ARCHETYPE_LIST, CARD_MAP, CARDS, RELIC_MAP, RELICS } from '../src/data/index.ts';

export type ManualActionKey =
  | 'discardHandCard'
  | 'swapHandSlots'
  | 'rotateHand'
  | 'rotateMagazine'
  | 'fuseHandCards'
  | 'quickFuseTopPair'
  | 'clearWeaponStance';

export interface SubArchetypeBotProfile {
  subArchetype: SubArchetypeId;
  baseArchetype: ArchetypeId;
  preferredTags: readonly string[];
  manualActions: {
    discard: boolean;
    swap: boolean;
    rotateHand: boolean;
    rotateMagazine: boolean;
    fuse: boolean;
    clearWeaponStance: boolean;
  };
  /** Prefer holding bullet time to accumulate verdictStacks / points */
  preferBulletTimePoints?: boolean;
  /** Prefer emptying hand to trigger last_shot / onHandEmpty */
  preferLastShotDrain?: boolean;
  /** Prefer closer flanking orbit for backstab positioning */
  preferFlankOrbit?: boolean;
}

export const SUB_ARCHETYPE_PROFILES: readonly SubArchetypeBotProfile[] = [
  {
    subArchetype: 'discard',
    baseArchetype: 'cascade',
    preferredTags: ['discard', 'cycle', 'ephemeral', 'draw'],
    manualActions: {
      discard: true,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'swap',
    baseArchetype: 'barrage',
    preferredTags: ['swap', 'chamber', 'magazine', 'sequence'],
    manualActions: {
      discard: false,
      swap: true,
      rotateHand: true,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'growth',
    baseArchetype: 'swarm',
    preferredTags: ['growth', 'scaling', 'summon', 'upgrade'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'point_stack',
    baseArchetype: 'verdict',
    preferredTags: ['point_stack', 'verdict', 'bullet_time', 'burst'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    },
    preferBulletTimePoints: true
  },
  {
    subArchetype: 'resurrect',
    baseArchetype: 'swarm',
    preferredTags: ['resurrect', 'summon', 'graveyard', 'detonate'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'weapon',
    baseArchetype: 'barrage',
    preferredTags: ['weapon', 'stance', 'ballistic', 'barrage'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: true
    }
  },
  {
    subArchetype: 'backstab',
    baseArchetype: 'verdict',
    preferredTags: ['backstab', 'flank', 'crit', 'dodge'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    },
    preferFlankOrbit: true
  },
  {
    subArchetype: 'chain',
    baseArchetype: 'cascade',
    preferredTags: ['chain', 'lightning', 'arc', 'cascade'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'magazine',
    baseArchetype: 'barrage',
    preferredTags: ['magazine', 'primer', 'accel', 'finisher', 'chamber'],
    manualActions: {
      discard: false,
      swap: true,
      rotateHand: true,
      rotateMagazine: true,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'synthesis',
    baseArchetype: 'cascade',
    preferredTags: ['synthesis', 'forged', 'recipe', 'ephemeral'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: true,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'overdraw',
    baseArchetype: 'cascade',
    preferredTags: ['overdraw', 'draw', 'ephemeral', 'cascade'],
    manualActions: {
      discard: false,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    }
  },
  {
    subArchetype: 'last_shot',
    baseArchetype: 'verdict',
    preferredTags: ['last_shot', 'hand_empty', 'finisher', 'burst'],
    manualActions: {
      discard: true,
      swap: false,
      rotateHand: false,
      rotateMagazine: false,
      fuse: false,
      clearWeaponStance: false
    },
    preferLastShotDrain: true
  }
];

export interface EventTelemetryCounts {
  onCardPlay: number;
  onCardDiscarded: number;
  onChamberSwapped: number;
  onChamberRotated: number;
  onCardSynthesizedManual: number;
  onCardSynthesizedSequence: number;
  onCardGrowth: number;
  onPointsSpent: number;
  onLastCardPlayed: number;
  onHandEmpty: number;
  onCardOverdraw: number;
}

export interface ManualActionCounts {
  discardHandCard: number;
  swapHandSlots: number;
  rotateHand: number;
  rotateMagazine: number;
  fuseHandCards: number;
  quickFuseTopPair: number;
  clearWeaponStance: number;
}

export interface SpecialRoomCounts {
  forgeAltar: number;
  lawSwitch: number;
  hazardAltar: number;
}

export interface SubArchetypeReport {
  subArchetype: SubArchetypeId;
  baseArchetype: ArchetypeId;
  runs: number;
  wins: number;
  winRatePct: number;
  avgChaptersCleared: number;
  avgKills: number;
  avgCardsPlayed: number;
  nanDetected: boolean;
  deadlocks: number;
  specialRooms: SpecialRoomCounts;
  manualActions: ManualActionCounts;
  events: EventTelemetryCounts;
  deathLocations: Record<string, number>;
}

export interface EndlessArchetypeReport {
  archetype: ArchetypeId;
  runs: number;
  meanFloor: number;
  peakFloor: number;
  cappedRuns: number;
  deathFloorDistribution: Record<string, number>;
  nanCount: number;
  deadlocks: number;
}

export interface CoverageReport {
  totalCards: number;
  rewardEligibleCardCount: number;
  uniqueDraftedCardsCount: number;
  rewardEligibleDraftedCount: number;
  rewardEligibleDraftCoveragePct: number;
  uniquePlayedCardsCount: number;
  totalRelics: number;
  uniqueDraftedRelicsCount: number;
  relicDraftCoveragePct: number;
  unpickedRewardEligibleCards: string[];
  unpickedRelics: string[];
}

export interface ExtendedSimReport {
  generatedAt: string;
  mode: 'advisory' | 'strict';
  elapsedMs: number;
  config: {
    runsPerSubArchetype: number;
    endlessRunsPerArchetype: number;
    endlessMaxFloor: number;
  };
  subArchetypeReports: SubArchetypeReport[];
  totals: {
    campaignRuns: number;
    campaignWins: number;
    campaignWinRatePct: number;
    specialRooms: SpecialRoomCounts;
    manualActions: ManualActionCounts;
    events: EventTelemetryCounts;
    deathLocations: Record<string, number>;
    nanRuns: number;
    deadlocks: number;
  };
  coverage: CoverageReport;
  endlessReports: EndlessArchetypeReport[];
  gateChecks: {
    passed: boolean;
    failures: string[];
  };
}

export interface ExtendedSimOptions {
  runsPerSubArchetype: number;
  endlessRunsPerArchetype: number;
  endlessMaxFloor: number;
  strict: boolean;
  outPath: string | null;
}

const SIM_DT = 1 / 25;
const MAX_CAMPAIGN_SIM_SECONDS = 340;
const MAX_CAMPAIGN_LOOP_GUARD = 16000;
const MAX_ENDLESS_FLOOR_STALL_SECONDS = 90;
const MAX_ENDLESS_SIM_SECONDS = 480;
const MAX_ENDLESS_LOOP_GUARD = 24000;

function emptyEvents(): EventTelemetryCounts {
  return {
    onCardPlay: 0,
    onCardDiscarded: 0,
    onChamberSwapped: 0,
    onChamberRotated: 0,
    onCardSynthesizedManual: 0,
    onCardSynthesizedSequence: 0,
    onCardGrowth: 0,
    onPointsSpent: 0,
    onLastCardPlayed: 0,
    onHandEmpty: 0,
    onCardOverdraw: 0
  };
}

function emptyManualActions(): ManualActionCounts {
  return {
    discardHandCard: 0,
    swapHandSlots: 0,
    rotateHand: 0,
    rotateMagazine: 0,
    fuseHandCards: 0,
    quickFuseTopPair: 0,
    clearWeaponStance: 0
  };
}

function emptySpecialRooms(): SpecialRoomCounts {
  return {
    forgeAltar: 0,
    lawSwitch: 0,
    hazardAltar: 0
  };
}

function addEvents(target: EventTelemetryCounts, delta: EventTelemetryCounts): void {
  target.onCardPlay += delta.onCardPlay;
  target.onCardDiscarded += delta.onCardDiscarded;
  target.onChamberSwapped += delta.onChamberSwapped;
  target.onChamberRotated += delta.onChamberRotated;
  target.onCardSynthesizedManual += delta.onCardSynthesizedManual;
  target.onCardSynthesizedSequence += delta.onCardSynthesizedSequence;
  target.onCardGrowth += delta.onCardGrowth;
  target.onPointsSpent += delta.onPointsSpent;
  target.onLastCardPlayed += delta.onLastCardPlayed;
  target.onHandEmpty += delta.onHandEmpty;
  target.onCardOverdraw += delta.onCardOverdraw;
}

function addManualActions(target: ManualActionCounts, delta: ManualActionCounts): void {
  target.discardHandCard += delta.discardHandCard;
  target.swapHandSlots += delta.swapHandSlots;
  target.rotateHand += delta.rotateHand;
  target.rotateMagazine += delta.rotateMagazine;
  target.fuseHandCards += delta.fuseHandCards;
  target.quickFuseTopPair += delta.quickFuseTopPair;
  target.clearWeaponStance += delta.clearWeaponStance;
}

function addSpecialRooms(target: SpecialRoomCounts, delta: SpecialRoomCounts): void {
  target.forgeAltar += delta.forgeAltar;
  target.lawSwitch += delta.lawSwitch;
  target.hazardAltar += delta.hazardAltar;
}

/**
 * Deterministic 32-bit FNV-1a-derived seed from identifier + run index.
 */
export function deriveDeterministicSeed(key: string, runIndex: number, salt = 0x51a7c3): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= (runIndex + 1) * 2654435761;
  h = Math.imul(h, 16777619) >>> 0;
  return (h % 0x7fffffff) + 1;
}

/**
 * Scores a single RewardOption for a given SubArchetypeBotProfile, prioritizing
 * matching subArchetype and tags alongside rarity and altar/HP safety.
 */
export function scoreRewardOption(
  option: RewardOption,
  profile: SubArchetypeBotProfile | null,
  playerHpRatio: number,
  ownedRelicIds?: ReadonlySet<string>
): number {
  let score = 1;
  if (option.rarity === 'law') score += 5;
  else if (option.rarity === 'epic') score += 3;
  else if (option.rarity === 'rare') score += 2;

  if (option.kind === 'relic' || option.kind === 'overlimit') {
    score += 3;
    const relic = RELIC_MAP.get(option.refId);
    if (relic) {
      if (ownedRelicIds && !ownedRelicIds.has(relic.id)) {
        score += 1.5;
      }
      if (profile) {
        if (relic.subArchetype === profile.subArchetype) score += 16;
        if (relic.archetype === profile.baseArchetype) score += 3;
        else if (relic.hybridArchetypes?.includes(profile.baseArchetype)) score += 2.5;
      }
    }
  } else if (option.kind === 'card') {
    const card = CARD_MAP.get(option.refId);
    if (card && profile) {
      if (card.subArchetype === profile.subArchetype) score += 16;
      let tagHits = 0;
      for (const tag of card.tags) {
        if (profile.preferredTags.includes(tag)) tagHits++;
      }
      score += Math.min(8, tagHits * 3);
      if (card.archetype === profile.baseArchetype) score += 2.5;
      if (profile.subArchetype === 'weapon' && card.effects.setWeaponStance) score += 6;
    }
  } else if (option.kind === 'upgrade') {
    score += 4;
  } else if (option.kind === 'forge_upgrade') {
    score += playerHpRatio > 0.45 ? 8 : 2;
  } else if (option.kind === 'forge_recharge') {
    score += playerHpRatio <= 0.45 ? 9 : 6;
  } else if (option.kind === 'forge_transform') {
    score += playerHpRatio > 0.55 ? 5 : 1;
  } else if (option.kind === 'law_switch') {
    score += 7;
  } else if (option.kind === 'altar_blood_forge') {
    score += playerHpRatio > 0.55 ? 8 : 3;
  } else if (option.kind === 'altar_law_pact') {
    score += 7;
  } else if (option.kind === 'altar_elite_trial') {
    score += playerHpRatio > 0.65 ? 9 : 2;
  }

  return score;
}

export function pickAffinityRewardIndex(
  engine: GameEngine,
  profile: SubArchetypeBotProfile | null
): number {
  const hpRatio = engine.player.maxHp > 0 ? engine.player.hp / engine.player.maxHp : 1;
  const ownedRelics = new Set(engine.player.relics.map((r) => r.id));
  let bestIdx = 0;
  let bestScore = -Infinity;
  engine.rewards.forEach((rw, idx) => {
    const score = scoreRewardOption(rw, profile, hpRatio, ownedRelics);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function findNextDoorTowardTarget(engine: GameEngine): 'N' | 'S' | 'E' | 'W' | null {
  const cur = engine.currentRoom;
  if (cur.doors.length === 0) return null;

  const targetFilter = (r: RoomNode) => !r.visited && r.type !== 'boss';
  const fallbackFilter = (r: RoomNode) => !r.visited;

  const bfs = (predicate: (r: RoomNode) => boolean): 'N' | 'S' | 'E' | 'W' | null => {
    const queue: Array<{ room: RoomNode; firstDir: 'N' | 'S' | 'E' | 'W' | null }> = [
      { room: cur, firstDir: null }
    ];
    const seen = new Set<string>([cur.id]);
    while (queue.length > 0) {
      const node = queue.shift()!;
      if (node.room.id !== cur.id && predicate(node.room)) {
        return node.firstDir;
      }
      for (const dir of node.room.doors) {
        const dx = dir === 'E' ? 1 : dir === 'W' ? -1 : 0;
        const dy = dir === 'S' ? 1 : dir === 'N' ? -1 : 0;
        const nid = `${node.room.gx + dx},${node.room.gy + dy}`;
        if (seen.has(nid)) continue;
        const nextRoom = engine.rooms.get(nid);
        if (!nextRoom) continue;
        seen.add(nid);
        queue.push({ room: nextRoom, firstDir: node.firstDir ?? dir });
      }
    }
    return null;
  };

  return bfs(targetFilter) ?? bfs(fallbackFilter) ?? cur.doors[0];
}

function tryResolveSpecialRoomBeforeExit(
  engine: GameEngine,
  specialRooms: SpecialRoomCounts
): boolean {
  const room = engine.currentRoom;
  if (room.type === 'forge_altar' && !room.specialResolved) {
    room.specialResolved = true;
    for (const h of room.hazards) {
      if (h.type === 'forge_altar_prop') h.used = true;
    }
    engine.openForgeAltarChoice();
    specialRooms.forgeAltar += 1;
    return true;
  }

  if (room.type === 'law_switch' && !room.specialResolved) {
    room.specialResolved = true;
    for (const h of room.hazards) {
      if (h.type === 'law_switch_prop') h.used = true;
    }
    engine.openLawSwitchChoice();
    specialRooms.lawSwitch += 1;
    return true;
  }

  if (room.type === 'hazard') {
    const altar = room.hazards.find((h) => h.type === 'sacrifice_altar' && !h.used);
    if (altar) {
      altar.used = true;
      engine.openHazardAltarChoice();
      specialRooms.hazardAltar += 1;
      return true;
    }
  }

  return false;
}

function subscribeTelemetry(
  engine: GameEngine,
  events: EventTelemetryCounts,
  playedCards: Set<string>
): void {
  engine.bus.on('onCardPlay', (p) => {
    events.onCardPlay += 1;
    playedCards.add(p.cardId);
  });
  engine.bus.on('onCardDiscarded', () => {
    events.onCardDiscarded += 1;
  });
  engine.bus.on('onChamberSwapped', () => {
    events.onChamberSwapped += 1;
  });
  engine.bus.on('onChamberRotated', () => {
    events.onChamberRotated += 1;
  });
  engine.bus.on('onCardSynthesized', (p) => {
    if (p.trigger === 'manual') {
      events.onCardSynthesizedManual += 1;
    } else {
      events.onCardSynthesizedSequence += 1;
    }
  });
  engine.bus.on('onCardGrowth', () => {
    events.onCardGrowth += 1;
  });
  engine.bus.on('onPointsSpent', () => {
    events.onPointsSpent += 1;
  });
  engine.bus.on('onLastCardPlayed', () => {
    events.onLastCardPlayed += 1;
  });
  engine.bus.on('onHandEmpty', () => {
    events.onHandEmpty += 1;
  });
  engine.bus.on('onCardOverdraw', () => {
    events.onCardOverdraw += 1;
  });
}

function pickCardIndexToPlay(
  engine: GameEngine,
  profile: SubArchetypeBotProfile | null
): number {
  let bestIdx = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < engine.deck.hand.length; i++) {
    const inst = engine.deck.hand[i];
    if (inst.isInterference || !engine.canPlayCard(inst, false)) continue;
    const def: CardDef | undefined = CARD_MAP.get(inst.defId);
    let score = 10 - i * 0.25;
    if (def && profile) {
      if (def.subArchetype === profile.subArchetype) score += 12;
      if (def.tags.includes('forged')) score += 8;
      if (profile.subArchetype === 'weapon' && def.effects.setWeaponStance) {
        score += engine.player.weaponStance ? 2 : 15;
      }
      if (profile.subArchetype === 'point_stack' && def.effects.spendPoints) {
        score += engine.player.verdictStacks >= 2 ? 14 : -4;
      }
      if (profile.subArchetype === 'growth' && def.effects.cardGrowth) {
        score += 10;
      }
      if (profile.preferLastShotDrain && def.cost === 0) {
        score += 4;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

interface ManualPolicyState {
  manualActionCooldown: number;
  fuseToggle: boolean;
  chamberActionStep: number;
  stanceHeldTime: number;
}

function runProfileManualActions(
  engine: GameEngine,
  profile: SubArchetypeBotProfile,
  state: ManualPolicyState,
  counts: ManualActionCounts,
  dt: number
): void {
  if (engine.player.weaponStance) {
    state.stanceHeldTime += dt;
  } else {
    state.stanceHeldTime = 0;
  }

  state.manualActionCooldown -= dt;
  if (state.manualActionCooldown > 0) return;

  const hand = engine.deck.hand;
  const actions = profile.manualActions;

  // 1. Manual synthesis: fuseHandCards & quickFuseTopPair
  if (actions.fuse && hand.length >= 2) {
    const pairs = engine.getSynthesisPairs();
    if (pairs.length > 0) {
      const fused = state.fuseToggle
        ? engine.quickFuseTopPair()
        : engine.fuseHandCards(pairs[0].indexA, pairs[0].indexB);
      if (fused) {
        if (state.fuseToggle) counts.quickFuseTopPair += 1;
        else counts.fuseHandCards += 1;
        state.fuseToggle = !state.fuseToggle;
        state.manualActionCooldown = 1.1;
        return;
      }
    }
  }

  // 2. Clear weapon stance periodically after firing in stance
  if (actions.clearWeaponStance && engine.player.weaponStance && state.stanceHeldTime >= 2.6) {
    if (engine.clearWeaponStance()) {
      counts.clearWeaponStance += 1;
      state.stanceHeldTime = 0;
      state.manualActionCooldown = 2.0;
      return;
    }
  }

  // 3. Discard hand card (interference or lowest-priority / discard-tagged card)
  if (actions.discard && hand.length >= 2) {
    let discardIdx = hand.findIndex((c) => c.isInterference);
    if (discardIdx < 0) {
      discardIdx = hand.findIndex((c) => {
        const def = CARD_MAP.get(c.defId);
        return def?.subArchetype === 'discard' || def?.tags.includes('discard');
      });
    }
    if (discardIdx < 0 && hand.length >= 3) {
      discardIdx = hand.length - 1;
    }
    if (discardIdx >= 0 && engine.discardHandCard(discardIdx)) {
      counts.discardHandCard += 1;
      state.manualActionCooldown = 1.4;
      return;
    }
  }

  // 4 & 5. Swap / Rotate hand / Rotate magazine (round-robin enabled chamber actions so none starve)
  if ((actions.swap || actions.rotateHand || actions.rotateMagazine) && hand.length >= 2) {
    const enabled: Array<'swap' | 'rotateHand' | 'rotateMagazine'> = [];
    if (actions.swap) enabled.push('swap');
    if (actions.rotateHand) enabled.push('rotateHand');
    if (actions.rotateMagazine) enabled.push('rotateMagazine');

    const chosen = enabled[state.chamberActionStep % enabled.length];
    state.chamberActionStep += 1;

    if (chosen === 'swap') {
      const targetIdx = hand.findIndex((c, idx) => {
        if (idx === 0) return false;
        const def = CARD_MAP.get(c.defId);
        return def?.subArchetype === profile.subArchetype || def?.subArchetype === 'swap';
      });
      const idxB = targetIdx > 0 ? targetIdx : 1;
      if (engine.swapHandSlots(0, idxB)) {
        counts.swapHandSlots += 1;
        state.manualActionCooldown = 1.4;
        return;
      }
    } else if (chosen === 'rotateHand') {
      if (engine.rotateHand(state.chamberActionStep % 2 === 0 ? 'right' : 'left')) {
        counts.rotateHand += 1;
        state.manualActionCooldown = 1.4;
        return;
      }
    } else if (chosen === 'rotateMagazine') {
      if (engine.rotateMagazine(state.chamberActionStep % 2 === 0 ? 1 : -1)) {
        counts.rotateMagazine += 1;
        state.manualActionCooldown = 1.4;
        return;
      }
    }
  }
}

function stepCombatAi(
  engine: GameEngine,
  archetype: ArchetypeId,
  profile: SubArchetypeBotProfile | null,
  state: {
    strafeSign: number;
    strafeTimer: number;
    cardThinkTimer: number;
    btPulseTimer: number;
    manual: ManualPolicyState;
  },
  manualCounts: ManualActionCounts
): void {
  state.strafeTimer += SIM_DT;
  if (state.strafeTimer > 1.4) {
    state.strafeTimer = 0;
    state.strafeSign = -state.strafeSign;
  }

  let target = engine.enemies[0];
  let targetDist = Infinity;
  for (const e of engine.enemies) {
    const d = Math.hypot(e.x - engine.player.x, e.y - engine.player.y);
    if (d < targetDist) {
      targetDist = d;
      target = e;
    }
  }

  let evadeX = 0;
  let evadeY = 0;
  let dangerNear = false;
  for (let pi = 0; pi < engine.projectiles.activeItems.length; pi++) {
    const p = engine.projectiles.activeItems[pi];
    if (p.friendly) continue;
    const dx = engine.player.x - p.x;
    const dy = engine.player.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 92 && d > 0.1) {
      evadeX += (dx / d) * (1 - d / 92) * 2.2;
      evadeY += (dy / d) * (1 - d / 92) * 2.2;
      if (d < 46) dangerNear = true;
    }
  }

  if (target) {
    engine.input.aimX = target.x;
    engine.input.aimY = target.y;
    engine.input.fireHeld = true;

    const dx = target.x - engine.player.x;
    const dy = target.y - engine.player.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d;
    const ny = dy / d;
    const flankBoost = profile?.preferFlankOrbit ? 1.35 : 1.0;
    let moveX = -ny * state.strafeSign * flankBoost + evadeX;
    let moveY = nx * state.strafeSign * flankBoost + evadeY;
    const minDist = profile?.preferFlankOrbit ? 130 : 175;
    if (d < minDist) {
      moveX -= nx * 0.9;
      moveY -= ny * 0.9;
    } else if (d > 330) {
      moveX += nx * 0.65;
      moveY += ny * 0.65;
    }
    if (engine.player.x < 120) moveX += 0.9;
    if (engine.player.x > ARENA_W - 120) moveX -= 0.9;
    if (engine.player.y < 110) moveY += 0.9;
    if (engine.player.y > ARENA_H - 110) moveY -= 0.9;

    engine.input.right = moveX > 0.18;
    engine.input.left = moveX < -0.18;
    engine.input.down = moveY > 0.18;
    engine.input.up = moveY < -0.18;

    if (dangerNear && engine.player.dodgeCooldown <= 0 && engine.rng.next() < 0.42) {
      engine.triggerDodge();
    }
  } else {
    engine.input.fireHeld = false;
  }

  state.btPulseTimer += SIM_DT;
  if (archetype === 'verdict' || profile?.preferBulletTimePoints) {
    if (engine.player.bulletTime > 38 && engine.player.verdictStacks < 5) {
      engine.input.bulletTimeHeld = true;
    } else if (engine.player.verdictStacks >= 5 || engine.player.bulletTime < 15) {
      engine.input.bulletTimeHeld = false;
    }
  } else {
    engine.input.bulletTimeHeld =
      dangerNear && engine.player.bulletTime > 30 && state.btPulseTimer % 2.5 < 0.7;
  }

  if (profile) {
    runProfileManualActions(engine, profile, state.manual, manualCounts, SIM_DT);
  }

  state.cardThinkTimer += SIM_DT;
  const cadence = profile?.preferLastShotDrain ? 0.24 : 0.34;
  if (state.cardThinkTimer >= cadence) {
    state.cardThinkTimer = 0;
    if (engine.deck.anchored[0] && engine.deck.anchored[0].cooldownRemaining <= 0) {
      engine.playAnchoredCard(0);
    }
    if (engine.deck.anchored[1] && engine.deck.anchored[1].cooldownRemaining <= 0) {
      if (archetype !== 'verdict' || engine.player.verdictStacks >= 4) {
        engine.playAnchoredCard(1);
      }
    }
    const idx = pickCardIndexToPlay(engine, profile);
    if (idx >= 0) {
      engine.playHandCard(idx);
    }
  }
}

export interface SingleCampaignRunResult {
  won: boolean;
  chaptersCleared: number;
  kills: number;
  cardsPlayed: number;
  nanDetected: boolean;
  deadlocked: boolean;
  deathLocation: string | null;
  specialRooms: SpecialRoomCounts;
  manualActions: ManualActionCounts;
  events: EventTelemetryCounts;
  draftedCards: Set<string>;
  playedCards: Set<string>;
  draftedRelics: Set<string>;
}

export function simulateSubArchetypeCampaignRun(
  profile: SubArchetypeBotProfile,
  seed: number
): SingleCampaignRunResult {
  const engine = new GameEngine(seed);
  const events = emptyEvents();
  const manualActions = emptyManualActions();
  const specialRooms = emptySpecialRooms();
  const draftedCards = new Set<string>();
  const playedCards = new Set<string>();
  const draftedRelics = new Set<string>();

  engine.startRun('campaign', profile.baseArchetype, seed);
  subscribeTelemetry(engine, events, playedCards);

  const aiState = {
    strafeSign: seed % 2 === 0 ? 1 : -1,
    strafeTimer: 0,
    cardThinkTimer: 0,
    btPulseTimer: 0,
    manual: {
      manualActionCooldown: 0.6,
      fuseToggle: false,
      chamberActionStep: 0,
      stanceHeldTime: 0
    }
  };

  let simTime = 0;
  let loopGuard = 0;
  let nanDetected = false;
  let lastShopVisitedId: string | null = null;

  while (
    engine.phase !== 'victory' &&
    engine.phase !== 'gameover' &&
    simTime < MAX_CAMPAIGN_SIM_SECONDS &&
    loopGuard < MAX_CAMPAIGN_LOOP_GUARD
  ) {
    loopGuard++;

    if (engine.phase === 'reward') {
      const idx = pickAffinityRewardIndex(engine, profile);
      const chosen = engine.rewards[idx];
      if (chosen) {
        if (chosen.kind === 'card') draftedCards.add(chosen.refId);
        else if (chosen.kind === 'relic' || chosen.kind === 'overlimit') {
          draftedRelics.add(chosen.refId);
        }
      }
      engine.pickReward(idx);
      continue;
    }

    if (engine.phase === 'shop') {
      if (engine.shopItems.length > 0) {
        let bestShopIdx = -1;
        let bestShopScore = -Infinity;
        const hpRatio = engine.player.maxHp > 0 ? engine.player.hp / engine.player.maxHp : 1;
        const ownedRelics = new Set(engine.player.relics.map((r) => r.id));
        engine.shopItems.forEach((item, i) => {
          if (engine.player.gold >= (item.costGold ?? 999)) {
            const s = scoreRewardOption(item, profile, hpRatio, ownedRelics);
            if (s > bestShopScore) {
              bestShopScore = s;
              bestShopIdx = i;
            }
          }
        });
        if (bestShopIdx >= 0) {
          const item = engine.shopItems[bestShopIdx];
          if (item.kind === 'card') draftedCards.add(item.refId);
          else if (item.kind === 'relic' || item.kind === 'overlimit') {
            draftedRelics.add(item.refId);
          }
          engine.buyShopItem(bestShopIdx);
        }
      }
      engine.closeShop();
      continue;
    }

    if (
      engine.currentRoom.type === 'shop' &&
      lastShopVisitedId !== engine.currentRoom.id &&
      engine.shopItems.some((item) => engine.player.gold >= (item.costGold ?? 999))
    ) {
      lastShopVisitedId = engine.currentRoom.id;
      engine.openShop();
      continue;
    }

    if (engine.currentRoom.cleared) {
      if (tryResolveSpecialRoomBeforeExit(engine, specialRooms)) {
        continue;
      }
      const dir = findNextDoorTowardTarget(engine);
      if (dir) {
        engine.moveThroughDoor(dir);
      } else {
        break;
      }
      continue;
    }

    stepCombatAi(engine, profile.baseArchetype, profile, aiState, manualActions);
    engine.step(SIM_DT);
    simTime += SIM_DT;

    if (
      !Number.isFinite(engine.player.hp) ||
      !Number.isFinite(engine.player.x) ||
      !Number.isFinite(engine.player.y) ||
      !Number.isFinite(engine.stats.maxSingleHit)
    ) {
      nanDetected = true;
      break;
    }
  }

  const deathLocation =
    engine.phase === 'gameover'
      ? `Ch${engine.chapterIndex}:${engine.currentRoom.type}`
      : null;

  return {
    won: engine.phase === 'victory',
    chaptersCleared: engine.stats.chaptersCleared,
    kills: engine.stats.kills,
    cardsPlayed: engine.stats.cardsPlayed,
    nanDetected,
    deadlocked: engine.phase !== 'victory' && engine.phase !== 'gameover',
    deathLocation,
    specialRooms,
    manualActions,
    events,
    draftedCards,
    playedCards,
    draftedRelics
  };
}

export interface SingleEndlessRunResult {
  floorReached: number;
  capped: boolean;
  diedOnFloor: number | null;
  nanDetected: boolean;
  deadlocked: boolean;
  draftedCards: Set<string>;
  draftedRelics: Set<string>;
}

export function simulateLiveEndlessRun(
  archetype: ArchetypeId,
  seed: number,
  maxFloor: number
): SingleEndlessRunResult {
  const engine = new GameEngine(seed);
  engine.startRun('endless', archetype, seed);

  const manualCounts = emptyManualActions();
  const specialRooms = emptySpecialRooms();
  const draftedCards = new Set<string>();
  const draftedRelics = new Set<string>();
  const aiState = {
    strafeSign: seed % 2 === 0 ? 1 : -1,
    strafeTimer: 0,
    cardThinkTimer: 0,
    btPulseTimer: 0,
    manual: {
      manualActionCooldown: 1.0,
      fuseToggle: false,
      chamberActionStep: 0,
      stanceHeldTime: 0
    }
  };

  let simTime = 0;
  let floorStallTime = 0;
  let lastFloor = engine.endlessFloor;
  let loopGuard = 0;
  let nanDetected = false;
  let capped = false;
  let deadlocked = false;

  while (
    engine.phase !== 'gameover' &&
    simTime < MAX_ENDLESS_SIM_SECONDS &&
    loopGuard < MAX_ENDLESS_LOOP_GUARD
  ) {
    loopGuard++;

    if (engine.endlessFloor > lastFloor) {
      lastFloor = engine.endlessFloor;
      floorStallTime = 0;
    }

    if (engine.endlessFloor >= maxFloor && engine.currentRoom.cleared) {
      capped = true;
      break;
    }

    if (engine.phase === 'reward') {
      const idx = pickAffinityRewardIndex(engine, null);
      const chosen = engine.rewards[idx];
      if (chosen) {
        if (chosen.kind === 'card') draftedCards.add(chosen.refId);
        else if (chosen.kind === 'relic' || chosen.kind === 'overlimit') {
          draftedRelics.add(chosen.refId);
        }
      }
      engine.pickReward(idx);
      if (engine.endlessFloor > maxFloor) {
        capped = true;
        break;
      }
      continue;
    }

    if (engine.currentRoom.cleared && engine.phase === 'playing') {
      if (tryResolveSpecialRoomBeforeExit(engine, specialRooms)) {
        continue;
      }
      floorStallTime += SIM_DT;
      if (floorStallTime > MAX_ENDLESS_FLOOR_STALL_SECONDS) {
        deadlocked = true;
        break;
      }
    }

    stepCombatAi(engine, archetype, null, aiState, manualCounts);
    engine.step(SIM_DT);
    simTime += SIM_DT;
    floorStallTime += SIM_DT;

    if (
      !Number.isFinite(engine.player.hp) ||
      !Number.isFinite(engine.player.x) ||
      !Number.isFinite(engine.player.y) ||
      !Number.isFinite(engine.stats.maxSingleHit)
    ) {
      nanDetected = true;
      break;
    }

    if (floorStallTime > MAX_ENDLESS_FLOOR_STALL_SECONDS) {
      deadlocked = true;
      break;
    }
  }

  if (!nanDetected && !capped && engine.phase !== 'gameover') {
    deadlocked = true;
  }

  return {
    floorReached: engine.stats.endlessFloor,
    capped,
    diedOnFloor: engine.phase === 'gameover' ? engine.endlessFloor : null,
    nanDetected,
    deadlocked,
    draftedCards,
    draftedRelics
  };
}

export function runExtendedSimulation(options: ExtendedSimOptions): ExtendedSimReport {
  const t0 = Date.now();
  const subReports: SubArchetypeReport[] = [];
  const totalSpecialRooms = emptySpecialRooms();
  const totalManualActions = emptyManualActions();
  const totalEvents = emptyEvents();
  const totalDeaths: Record<string, number> = {};
  const allDraftedCards = new Set<string>();
  const allPlayedCards = new Set<string>();
  const allDraftedRelics = new Set<string>();

  let totalCampaignRuns = 0;
  let totalCampaignWins = 0;
  let totalNanRuns = 0;
  let totalDeadlocks = 0;

  for (const profile of SUB_ARCHETYPE_PROFILES) {
    let wins = 0;
    let sumChapters = 0;
    let sumKills = 0;
    let sumCards = 0;
    let nanDetected = false;
    let deadlocks = 0;
    const specialRooms = emptySpecialRooms();
    const manualActions = emptyManualActions();
    const events = emptyEvents();
    const deathLocations: Record<string, number> = {};

    for (let i = 0; i < options.runsPerSubArchetype; i++) {
      const seed = deriveDeterministicSeed(profile.subArchetype, i, 0x13579b);
      const res = simulateSubArchetypeCampaignRun(profile, seed);
      totalCampaignRuns++;
      if (res.won) {
        wins++;
        totalCampaignWins++;
      }
      sumChapters += res.chaptersCleared;
      sumKills += res.kills;
      sumCards += res.cardsPlayed;
      if (res.nanDetected) {
        nanDetected = true;
        totalNanRuns++;
      }
      if (res.deadlocked) {
        deadlocks++;
        totalDeadlocks++;
      }
      if (res.deathLocation) {
        deathLocations[res.deathLocation] = (deathLocations[res.deathLocation] ?? 0) + 1;
        totalDeaths[res.deathLocation] = (totalDeaths[res.deathLocation] ?? 0) + 1;
      }
      addSpecialRooms(specialRooms, res.specialRooms);
      addManualActions(manualActions, res.manualActions);
      addEvents(events, res.events);
      for (const c of res.draftedCards) allDraftedCards.add(c);
      for (const c of res.playedCards) allPlayedCards.add(c);
      for (const r of res.draftedRelics) allDraftedRelics.add(r);
    }

    addSpecialRooms(totalSpecialRooms, specialRooms);
    addManualActions(totalManualActions, manualActions);
    addEvents(totalEvents, events);

    const winRatePct =
      options.runsPerSubArchetype > 0
        ? Number(((wins / options.runsPerSubArchetype) * 100).toFixed(1))
        : 0;

    subReports.push({
      subArchetype: profile.subArchetype,
      baseArchetype: profile.baseArchetype,
      runs: options.runsPerSubArchetype,
      wins,
      winRatePct,
      avgChaptersCleared:
        options.runsPerSubArchetype > 0
          ? Number((sumChapters / options.runsPerSubArchetype).toFixed(2))
          : 0,
      avgKills:
        options.runsPerSubArchetype > 0
          ? Number((sumKills / options.runsPerSubArchetype).toFixed(1))
          : 0,
      avgCardsPlayed:
        options.runsPerSubArchetype > 0
          ? Number((sumCards / options.runsPerSubArchetype).toFixed(1))
          : 0,
      nanDetected,
      deadlocks,
      specialRooms,
      manualActions,
      events,
      deathLocations
    });
  }

  // Live Endless combat runs per base archetype
  const endlessReports: EndlessArchetypeReport[] = [];
  for (const arch of ARCHETYPE_LIST) {
    let sumFloor = 0;
    let peakFloor = 0;
    let cappedRuns = 0;
    let nanCount = 0;
    let deadlocks = 0;
    const deathFloorDistribution: Record<string, number> = {};

    for (let i = 0; i < options.endlessRunsPerArchetype; i++) {
      const seed = deriveDeterministicSeed(`endless_${arch.id}`, i, 0x2468ac);
      const res = simulateLiveEndlessRun(arch.id, seed, options.endlessMaxFloor);
      sumFloor += res.floorReached;
      if (res.floorReached > peakFloor) peakFloor = res.floorReached;
      if (res.capped) cappedRuns++;
      if (res.nanDetected) nanCount++;
      if (res.deadlocked) deadlocks++;
      if (res.diedOnFloor !== null) {
        const key = `F${res.diedOnFloor}`;
        deathFloorDistribution[key] = (deathFloorDistribution[key] ?? 0) + 1;
      }
      for (const c of res.draftedCards) allDraftedCards.add(c);
      for (const r of res.draftedRelics) allDraftedRelics.add(r);
    }

    endlessReports.push({
      archetype: arch.id,
      runs: options.endlessRunsPerArchetype,
      meanFloor:
        options.endlessRunsPerArchetype > 0
          ? Number((sumFloor / options.endlessRunsPerArchetype).toFixed(2))
          : 0,
      peakFloor,
      cappedRuns,
      deathFloorDistribution,
      nanCount,
      deadlocks
    });
  }

  // Coverage computation (matching src/core/engine.ts reward-eligible filter)
  const rewardEligibleCards = CARDS.filter(
    (c) => (c.lifecycle === 'STANDARD' || c.lifecycle === 'SPECIAL') && !c.tags.includes('forged')
  );
  const rewardEligibleDrafted = rewardEligibleCards.filter((c) => allDraftedCards.has(c.id));
  const unpickedRewardEligibleCards = rewardEligibleCards
    .filter((c) => !allDraftedCards.has(c.id))
    .map((c) => c.id);
  const unpickedRelics = RELICS.filter((r) => !allDraftedRelics.has(r.id)).map((r) => r.id);

  const coverage: CoverageReport = {
    totalCards: CARDS.length,
    rewardEligibleCardCount: rewardEligibleCards.length,
    uniqueDraftedCardsCount: allDraftedCards.size,
    rewardEligibleDraftedCount: rewardEligibleDrafted.length,
    rewardEligibleDraftCoveragePct:
      rewardEligibleCards.length > 0
        ? Number(((rewardEligibleDrafted.length / rewardEligibleCards.length) * 100).toFixed(1))
        : 0,
    uniquePlayedCardsCount: allPlayedCards.size,
    totalRelics: RELICS.length,
    uniqueDraftedRelicsCount: allDraftedRelics.size,
    relicDraftCoveragePct:
      RELICS.length > 0 ? Number(((allDraftedRelics.size / RELICS.length) * 100).toFixed(1)) : 0,
    unpickedRewardEligibleCards,
    unpickedRelics
  };

  // Strict gate checks
  const failures: string[] = [];
  if (subReports.length !== SUB_ARCHETYPE_IDS.length) {
    failures.push(`Expected ${SUB_ARCHETYPE_IDS.length} sub-archetypes, got ${subReports.length}`);
  }
  if (totalNanRuns > 0) failures.push(`Campaign NaN runs detected: ${totalNanRuns}`);
  if (totalDeadlocks > 0) failures.push(`Campaign deadlocks detected: ${totalDeadlocks}`);
  if (totalSpecialRooms.forgeAltar <= 0) failures.push('forge_altar resolution count is 0');
  if (totalSpecialRooms.lawSwitch <= 0) failures.push('law_switch resolution count is 0');
  if (totalSpecialRooms.hazardAltar <= 0) failures.push('hazard_altar resolution count is 0');
  if (totalEvents.onCardDiscarded <= 0) failures.push('onCardDiscarded count is 0');
  if (totalEvents.onChamberSwapped <= 0) failures.push('onChamberSwapped count is 0');
  if (totalEvents.onChamberRotated <= 0) failures.push('onChamberRotated count is 0');
  if (totalEvents.onCardSynthesizedManual <= 0) {
    failures.push('Manual onCardSynthesized count is 0');
  }

  for (const key of Object.keys(totalManualActions) as ManualActionKey[]) {
    if (totalManualActions[key] <= 0) {
      failures.push(`Manual action ${key} was never invoked`);
    }
  }

  for (const er of endlessReports) {
    if (er.nanCount > 0) failures.push(`Endless ${er.archetype} NaN count: ${er.nanCount}`);
    if (er.deadlocks > 0) failures.push(`Endless ${er.archetype} deadlocks: ${er.deadlocks}`);
    if (er.runs > 0 && er.peakFloor <= 1) {
      failures.push(`Endless ${er.archetype} did not advance past floor 1`);
    }
  }

  const elapsedMs = Date.now() - t0;

  return {
    generatedAt: new Date().toISOString(),
    mode: options.strict ? 'strict' : 'advisory',
    elapsedMs,
    config: {
      runsPerSubArchetype: options.runsPerSubArchetype,
      endlessRunsPerArchetype: options.endlessRunsPerArchetype,
      endlessMaxFloor: options.endlessMaxFloor
    },
    subArchetypeReports: subReports,
    totals: {
      campaignRuns: totalCampaignRuns,
      campaignWins: totalCampaignWins,
      campaignWinRatePct:
        totalCampaignRuns > 0
          ? Number(((totalCampaignWins / totalCampaignRuns) * 100).toFixed(1))
          : 0,
      specialRooms: totalSpecialRooms,
      manualActions: totalManualActions,
      events: totalEvents,
      deathLocations: totalDeaths,
      nanRuns: totalNanRuns,
      deadlocks: totalDeadlocks
    },
    coverage,
    endlessReports,
    gateChecks: {
      passed: failures.length === 0,
      failures
    }
  };
}

function parseCliOptions(argv: string[]): ExtendedSimOptions {
  let runsPerSubArchetype = Number(process.env.SIM_EXTENDED_RUNS_PER_SUB ?? 15);
  let endlessRunsPerArchetype = Number(process.env.SIM_EXTENDED_ENDLESS_RUNS ?? 10);
  let endlessMaxFloor = Number(process.env.SIM_EXTENDED_ENDLESS_MAX_FLOOR ?? 15);
  let strict = process.env.SIM_EXTENDED_STRICT === '1' || process.env.SIM_EXTENDED_STRICT === 'true';
  let outPath: string | null =
    process.env.SIM_EXTENDED_REPORT ?? 'test-results/sim-extended-report.json';

  for (const arg of argv) {
    if (arg === '--strict') {
      strict = true;
    } else if (arg === '--advisory') {
      strict = false;
    } else if (arg === '--no-json') {
      outPath = null;
    } else if (arg.startsWith('--runs-per-sub=')) {
      runsPerSubArchetype = Number(arg.slice('--runs-per-sub='.length));
    } else if (arg.startsWith('--endless-runs=')) {
      endlessRunsPerArchetype = Number(arg.slice('--endless-runs='.length));
    } else if (arg.startsWith('--endless-max-floor=')) {
      endlessMaxFloor = Number(arg.slice('--endless-max-floor='.length));
    } else if (arg.startsWith('--out=')) {
      outPath = arg.slice('--out='.length);
    }
  }

  return {
    runsPerSubArchetype: Math.max(1, Math.floor(runsPerSubArchetype || 15)),
    endlessRunsPerArchetype: Math.max(1, Math.floor(endlessRunsPerArchetype || 10)),
    endlessMaxFloor: Math.max(2, Math.floor(endlessMaxFloor || 15)),
    strict,
    outPath
  };
}

function printReport(report: ExtendedSimReport): void {
  console.log(
    `\n=== VICTORY IS LAW Extended Simulator [${report.mode.toUpperCase()}] (${report.totals.campaignRuns} campaign + ${report.endlessReports.reduce((a, b) => a + b.runs, 0)} live endless runs in ${report.elapsedMs}ms) ===`
  );

  console.log('\n--- 12 Sub-Archetype Campaign Matrix ---');
  for (const r of report.subArchetypeReports) {
    const status = !r.nanDetected && r.deadlocks === 0 ? 'OK  ' : 'WARN';
    console.log(
      `[${status}] ${r.subArchetype.padEnd(11)} (${r.baseArchetype.padEnd(7)}) | win=${String(r.winRatePct).padStart(5)}% (${String(r.wins).padStart(2)}/${r.runs}) | ch=${r.avgChaptersCleared.toFixed(2)} | kills=${String(r.avgKills).padStart(5)} | cards=${String(r.avgCardsPlayed).padStart(5)} | altars=F${r.specialRooms.forgeAltar}/L${r.specialRooms.lawSwitch}/H${r.specialRooms.hazardAltar} | deadlocks=${r.deadlocks}`
    );
  }

  const m = report.totals.manualActions;
  const e = report.totals.events;
  const sr = report.totals.specialRooms;
  console.log('\n--- Special Rooms, Manual Actions & EventBus Telemetry ---');
  console.log(
    `Special Rooms Resolved : forge_altar=${sr.forgeAltar} | law_switch=${sr.lawSwitch} | hazard_altar=${sr.hazardAltar}`
  );
  console.log(
    `Manual Actions Invoked : discard=${m.discardHandCard} | swap=${m.swapHandSlots} | rotateHand=${m.rotateHand} | rotateMag=${m.rotateMagazine} | fuse=${m.fuseHandCards} | quickFuse=${m.quickFuseTopPair} | clearStance=${m.clearWeaponStance}`
  );
  console.log(
    `EventBus Telemetry     : play=${e.onCardPlay} | discard=${e.onCardDiscarded} | swap=${e.onChamberSwapped} | rotate=${e.onChamberRotated} | synthManual=${e.onCardSynthesizedManual} | synthSeq=${e.onCardSynthesizedSequence}`
  );
  console.log(
    `                         growth=${e.onCardGrowth} | pointsSpent=${e.onPointsSpent} | lastCard=${e.onLastCardPlayed} | handEmpty=${e.onHandEmpty} | overdraw=${e.onCardOverdraw}`
  );

  console.log('\n--- Live Endless Combat Runs ---');
  for (const er of report.endlessReports) {
    const distEntries = Object.entries(er.deathFloorDistribution)
      .sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)))
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');
    console.log(
      `[${er.nanCount === 0 && er.deadlocks === 0 && er.peakFloor > 1 ? 'OK  ' : 'WARN'}] ${er.archetype.padEnd(8)} | meanFloor=${String(er.meanFloor).padStart(5)} | peakFloor=${String(er.peakFloor).padStart(2)} | capped=${er.cappedRuns}/${er.runs} | nan=${er.nanCount} | deadlocks=${er.deadlocks} | deaths={${distEntries || 'none'}}`
    );
  }

  const cov = report.coverage;
  console.log('\n--- Card & Relic Coverage ---');
  console.log(
    `Reward-Eligible Cards Drafted: ${cov.rewardEligibleDraftedCount}/${cov.rewardEligibleCardCount} (${cov.rewardEligibleDraftCoveragePct}%) | Total Unique Drafted: ${cov.uniqueDraftedCardsCount}/${cov.totalCards} | Unique Played: ${cov.uniquePlayedCardsCount}/${cov.totalCards}`
  );
  console.log(
    `Relics Drafted               : ${cov.uniqueDraftedRelicsCount}/${cov.totalRelics} (${cov.relicDraftCoveragePct}%)`
  );
  if (cov.unpickedRewardEligibleCards.length > 0) {
    console.log(
      `Unpicked Reward-Eligible Cards (${cov.unpickedRewardEligibleCards.length}): ${cov.unpickedRewardEligibleCards.join(', ')}`
    );
  } else {
    console.log('Unpicked Reward-Eligible Cards (0): none');
  }
  if (cov.unpickedRelics.length > 0) {
    console.log(`Unpicked Relics (${cov.unpickedRelics.length}): ${cov.unpickedRelics.join(', ')}`);
  } else {
    console.log('Unpicked Relics (0): none');
  }

  const deathSummary = Object.entries(report.totals.deathLocations)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  console.log(`\n--- Death Breakdown ---\n${deathSummary || 'No deaths recorded'}`);

  if (!report.gateChecks.passed) {
    console.log(`\n[${report.mode === 'strict' ? 'FAIL' : 'ADVISORY'}] Gate check findings:`);
    for (const f of report.gateChecks.failures) {
      console.log(`  - ${f}`);
    }
  } else {
    console.log('\n[PASS] All extended simulator coverage and stability checks passed!');
  }
}

function main(): void {
  const options = parseCliOptions(process.argv.slice(2));
  const report = runExtendedSimulation(options);
  printReport(report);

  if (options.outPath) {
    const resolved = path.resolve(options.outPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`\nJSON report written to ${options.outPath}`);
  }

  if (options.strict && !report.gateChecks.passed) {
    console.error('\nEXTENDED SIMULATION STRICT GATE FAILED!');
    process.exit(1);
  }
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
