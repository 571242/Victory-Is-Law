import { CARDS, CARD_MAP, ENEMIES, ENEMY_MAP, RELICS, RELIC_MAP } from '../data/index.ts';
import type { ArchetypeId, GameMode, RunStats } from './types.ts';

export const META_PROFILE_VERSION = 1;

export const ARCHETYPE_IDS: readonly ArchetypeId[] = [
  'barrage',
  'cascade',
  'swarm',
  'verdict'
];

export interface CodexCollection {
  cards: string[];
  relics: string[];
  enemies: string[];
}

export interface MetaProfile {
  version: number;
  totalRuns: number;
  totalVictories: number;
  totalKills: number;
  totalRoomsCleared: number;
  totalCardsPlayed: number;
  highestEndlessFloor: number;
  highestSingleHit: number;
  archetypeClears: Record<ArchetypeId, number>;
  codex: CodexCollection;
  updatedAt: number;
}

export interface CodexDiscoveryInput {
  cards?: Iterable<string>;
  relics?: Iterable<string>;
  enemies?: Iterable<string>;
}

export interface RunOutcomeInput {
  mode: GameMode;
  archetype: ArchetypeId;
  won: boolean;
  stats: Pick<
    RunStats,
    'kills' | 'roomsCleared' | 'cardsPlayed' | 'maxSingleHit' | 'endlessFloor'
  >;
  endlessFloor?: number;
  discovered?: CodexDiscoveryInput;
  timestamp?: number;
}

export interface CodexProgressSummary {
  cardsDiscovered: number;
  cardsTotal: number;
  relicsDiscovered: number;
  relicsTotal: number;
  enemiesDiscovered: number;
  enemiesTotal: number;
  bossesDiscovered: number;
  bossesTotal: number;
  overallDiscovered: number;
  overallTotal: number;
  overallPercent: number;
}

function createEmptyArchetypeClears(): Record<ArchetypeId, number> {
  return {
    barrage: 0,
    cascade: 0,
    swarm: 0,
    verdict: 0
  };
}

function toSafeNonNegInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return Math.floor(value);
}

function toSafeNonNegNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function sanitizeIdList(
  raw: unknown,
  validMap: ReadonlyMap<string, unknown>
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && validMap.has(item)) {
      seen.add(item);
    }
  }
  return Array.from(seen).sort();
}

function mergeValidIds(
  existing: readonly string[],
  incoming: Iterable<string> | undefined,
  validMap: ReadonlyMap<string, unknown>
): string[] {
  const seen = new Set<string>();
  for (const id of existing) {
    if (validMap.has(id)) seen.add(id);
  }
  if (incoming) {
    for (const id of incoming) {
      if (typeof id === 'string' && validMap.has(id)) {
        seen.add(id);
      }
    }
  }
  return Array.from(seen).sort();
}

export function createDefaultMetaProfile(timestamp = 0): MetaProfile {
  return {
    version: META_PROFILE_VERSION,
    totalRuns: 0,
    totalVictories: 0,
    totalKills: 0,
    totalRoomsCleared: 0,
    totalCardsPlayed: 0,
    highestEndlessFloor: 0,
    highestSingleHit: 0,
    archetypeClears: createEmptyArchetypeClears(),
    codex: {
      cards: [],
      relics: [],
      enemies: []
    },
    updatedAt: toSafeNonNegInt(timestamp)
  };
}

/**
 * Validates and migrates an untrusted payload (e.g. parsed from localStorage)
 * into a guaranteed well-formed MetaProfile. Never throws.
 */
export function sanitizeMetaProfile(raw: unknown): MetaProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createDefaultMetaProfile();
  }

  const obj = raw as Record<string, unknown>;
  const rawVersion = obj.version;
  // Unsupported future or non-numeric schema versions fall back cleanly
  if (
    typeof rawVersion !== 'number' ||
    !Number.isFinite(rawVersion) ||
    rawVersion < 1 ||
    rawVersion > META_PROFILE_VERSION
  ) {
    return createDefaultMetaProfile();
  }

  const rawClears =
    obj.archetypeClears &&
    typeof obj.archetypeClears === 'object' &&
    !Array.isArray(obj.archetypeClears)
      ? (obj.archetypeClears as Record<string, unknown>)
      : {};

  const archetypeClears = createEmptyArchetypeClears();
  for (const archId of ARCHETYPE_IDS) {
    archetypeClears[archId] = toSafeNonNegInt(rawClears[archId]);
  }

  const rawCodex =
    obj.codex && typeof obj.codex === 'object' && !Array.isArray(obj.codex)
      ? (obj.codex as Record<string, unknown>)
      : {};

  return {
    version: META_PROFILE_VERSION,
    totalRuns: toSafeNonNegInt(obj.totalRuns),
    totalVictories: toSafeNonNegInt(obj.totalVictories),
    totalKills: toSafeNonNegInt(obj.totalKills),
    totalRoomsCleared: toSafeNonNegInt(obj.totalRoomsCleared),
    totalCardsPlayed: toSafeNonNegInt(obj.totalCardsPlayed),
    highestEndlessFloor: toSafeNonNegInt(obj.highestEndlessFloor),
    highestSingleHit: toSafeNonNegNumber(obj.highestSingleHit),
    archetypeClears,
    codex: {
      cards: sanitizeIdList(rawCodex.cards, CARD_MAP),
      relics: sanitizeIdList(rawCodex.relics, RELIC_MAP),
      enemies: sanitizeIdList(rawCodex.enemies, ENEMY_MAP)
    },
    updatedAt: toSafeNonNegInt(obj.updatedAt)
  };
}

export function mergeCodexDiscoveries(
  profile: MetaProfile,
  discoveries: CodexDiscoveryInput
): MetaProfile {
  return {
    ...profile,
    archetypeClears: { ...profile.archetypeClears },
    codex: {
      cards: mergeValidIds(profile.codex.cards, discoveries.cards, CARD_MAP),
      relics: mergeValidIds(profile.codex.relics, discoveries.relics, RELIC_MAP),
      enemies: mergeValidIds(profile.codex.enemies, discoveries.enemies, ENEMY_MAP)
    }
  };
}

export function recordRunOutcome(
  profile: MetaProfile,
  outcome: RunOutcomeInput
): MetaProfile {
  const base = sanitizeMetaProfile(profile);
  const endlessFloor = Math.max(
    toSafeNonNegInt(outcome.endlessFloor),
    toSafeNonNegInt(outcome.stats.endlessFloor)
  );
  const archetypeClears: Record<ArchetypeId, number> = {
    ...base.archetypeClears
  };
  if (outcome.won && ARCHETYPE_IDS.includes(outcome.archetype)) {
    archetypeClears[outcome.archetype] =
      (archetypeClears[outcome.archetype] ?? 0) + 1;
  }

  const mergedCodex = outcome.discovered
    ? mergeCodexDiscoveries(base, outcome.discovered).codex
    : {
        cards: [...base.codex.cards],
        relics: [...base.codex.relics],
        enemies: [...base.codex.enemies]
      };

  return {
    version: META_PROFILE_VERSION,
    totalRuns: base.totalRuns + 1,
    totalVictories: base.totalVictories + (outcome.won ? 1 : 0),
    totalKills: base.totalKills + toSafeNonNegInt(outcome.stats.kills),
    totalRoomsCleared:
      base.totalRoomsCleared + toSafeNonNegInt(outcome.stats.roomsCleared),
    totalCardsPlayed:
      base.totalCardsPlayed + toSafeNonNegInt(outcome.stats.cardsPlayed),
    highestEndlessFloor:
      outcome.mode === 'endless'
        ? Math.max(base.highestEndlessFloor, endlessFloor)
        : Math.max(base.highestEndlessFloor, toSafeNonNegInt(outcome.stats.endlessFloor)),
    highestSingleHit: Math.max(
      base.highestSingleHit,
      toSafeNonNegNumber(outcome.stats.maxSingleHit)
    ),
    archetypeClears,
    codex: mergedCodex,
    updatedAt: toSafeNonNegInt(outcome.timestamp ?? Date.now())
  };
}

export function computeCodexProgress(profile: MetaProfile): CodexProgressSummary {
  const cardSet = new Set(profile.codex.cards);
  const relicSet = new Set(profile.codex.relics);
  const enemySet = new Set(profile.codex.enemies);

  let cardsDiscovered = 0;
  for (const c of CARDS) {
    if (cardSet.has(c.id)) cardsDiscovered += 1;
  }

  let relicsDiscovered = 0;
  for (const r of RELICS) {
    if (relicSet.has(r.id)) relicsDiscovered += 1;
  }

  let enemiesDiscovered = 0;
  let bossesDiscovered = 0;
  let bossesTotal = 0;
  for (const e of ENEMIES) {
    const seen = enemySet.has(e.id);
    if (seen) enemiesDiscovered += 1;
    if (e.role === 'boss') {
      bossesTotal += 1;
      if (seen) bossesDiscovered += 1;
    }
  }

  const cardsTotal = CARDS.length;
  const relicsTotal = RELICS.length;
  const enemiesTotal = ENEMIES.length;
  const overallDiscovered =
    cardsDiscovered + relicsDiscovered + enemiesDiscovered;
  const overallTotal = cardsTotal + relicsTotal + enemiesTotal;
  const overallPercent =
    overallTotal > 0 ? Math.round((overallDiscovered / overallTotal) * 100) : 0;

  return {
    cardsDiscovered,
    cardsTotal,
    relicsDiscovered,
    relicsTotal,
    enemiesDiscovered,
    enemiesTotal,
    bossesDiscovered,
    bossesTotal,
    overallDiscovered,
    overallTotal,
    overallPercent
  };
}
