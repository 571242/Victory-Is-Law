import { describe, expect, it } from 'vitest';
import {
  META_PROFILE_VERSION,
  computeCodexProgress,
  createDefaultMetaProfile,
  mergeCodexDiscoveries,
  recordRunOutcome,
  sanitizeMetaProfile
} from '../src/core/metaProfile.ts';
import { CARDS, ENEMIES, RELICS } from '../src/data/index.ts';
import {
  META_PROFILE_STORAGE_KEY,
  loadMetaProfile,
  saveMetaProfile,
  type StorageLike
} from '../src/ui/profileStorage.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    }
  };
}

describe('Meta Progression & Codex Persistence', () => {
  it('merges completed run stats, archetype clear badges, and highest Endless floor immutably', () => {
    const base = createDefaultMetaProfile(1000);
    expect(base.version).toBe(META_PROFILE_VERSION);
    expect(base.totalRuns).toBe(0);
    expect(base.highestEndlessFloor).toBe(0);

    const afterCampaignWin = recordRunOutcome(base, {
      mode: 'campaign',
      archetype: 'verdict',
      won: true,
      stats: {
        kills: 64,
        roomsCleared: 28,
        cardsPlayed: 142,
        maxSingleHit: 4850,
        endlessFloor: 0
      },
      discovered: {
        cards: [CARDS[0].id, CARDS[1].id, CARDS[0].id],
        relics: [RELICS[0].id],
        enemies: [ENEMIES[0].id]
      },
      timestamp: 2000
    });

    // Base profile remains untouched
    expect(base.totalRuns).toBe(0);
    expect(afterCampaignWin.totalRuns).toBe(1);
    expect(afterCampaignWin.totalVictories).toBe(1);
    expect(afterCampaignWin.totalKills).toBe(64);
    expect(afterCampaignWin.totalRoomsCleared).toBe(28);
    expect(afterCampaignWin.totalCardsPlayed).toBe(142);
    expect(afterCampaignWin.highestSingleHit).toBe(4850);
    expect(afterCampaignWin.archetypeClears.verdict).toBe(1);
    expect(afterCampaignWin.archetypeClears.barrage).toBe(0);
    expect(afterCampaignWin.codex.cards).toEqual([CARDS[0].id, CARDS[1].id].sort());

    const afterEndlessLoss = recordRunOutcome(afterCampaignWin, {
      mode: 'endless',
      archetype: 'barrage',
      won: false,
      endlessFloor: 135,
      stats: {
        kills: 420,
        roomsCleared: 135,
        cardsPlayed: 980,
        maxSingleHit: 2_400_000,
        endlessFloor: 135
      },
      discovered: {
        cards: [CARDS[1].id, CARDS[2].id],
        relics: [RELICS[0].id, RELICS[1].id],
        enemies: [ENEMIES[0].id, ENEMIES[1].id]
      },
      timestamp: 3000
    });

    expect(afterEndlessLoss.totalRuns).toBe(2);
    expect(afterEndlessLoss.totalVictories).toBe(1);
    expect(afterEndlessLoss.totalKills).toBe(484);
    expect(afterEndlessLoss.highestEndlessFloor).toBe(135);
    expect(afterEndlessLoss.highestSingleHit).toBe(2_400_000);
    expect(afterEndlessLoss.archetypeClears.barrage).toBe(0);
    expect(afterEndlessLoss.archetypeClears.verdict).toBe(1);
    expect(afterEndlessLoss.codex.cards.length).toBe(3);
    expect(afterEndlessLoss.codex.relics.length).toBe(2);
    expect(afterEndlessLoss.codex.enemies.length).toBe(2);

    // Lower Endless floor does not overwrite higher record
    const afterLowerEndless = recordRunOutcome(afterEndlessLoss, {
      mode: 'endless',
      archetype: 'swarm',
      won: false,
      endlessFloor: 42,
      stats: {
        kills: 30,
        roomsCleared: 42,
        cardsPlayed: 110,
        maxSingleHit: 900,
        endlessFloor: 42
      },
      timestamp: 4000
    });
    expect(afterLowerEndless.highestEndlessFloor).toBe(135);
    expect(afterLowerEndless.highestSingleHit).toBe(2_400_000);
  });

  it('deduplicates codex discoveries, ignores unknown IDs, and reports exact catalog totals', () => {
    const expectedCardsTotal = CARDS.length;
    const expectedRelicsTotal = RELICS.length;
    const expectedEnemiesTotal = ENEMIES.length;
    const expectedBossesTotal = ENEMIES.filter((e) => e.role === 'boss').length;
    const expectedOverallTotal =
      expectedCardsTotal + expectedRelicsTotal + expectedEnemiesTotal;

    const empty = createDefaultMetaProfile();
    const emptyProgress = computeCodexProgress(empty);
    expect(emptyProgress.cardsTotal).toBe(expectedCardsTotal);
    expect(emptyProgress.relicsTotal).toBe(expectedRelicsTotal);
    expect(emptyProgress.enemiesTotal).toBe(expectedEnemiesTotal);
    expect(emptyProgress.bossesTotal).toBe(expectedBossesTotal);
    expect(emptyProgress.cardsTotal).toBeGreaterThanOrEqual(216);
    expect(emptyProgress.relicsTotal).toBeGreaterThanOrEqual(56);
    expect(emptyProgress.enemiesTotal).toBeGreaterThanOrEqual(34);
    expect(emptyProgress.bossesTotal).toBeGreaterThanOrEqual(10);
    expect(emptyProgress.overallDiscovered).toBe(0);
    expect(emptyProgress.overallTotal).toBe(expectedOverallTotal);

    const full = mergeCodexDiscoveries(empty, {
      cards: [...CARDS.map((c) => c.id), ...CARDS.slice(0, 10).map((c) => c.id), 'nonexistent_card_xyz'],
      relics: [...RELICS.map((r) => r.id), RELICS[0].id, 'nonexistent_relic_xyz'],
      enemies: [...ENEMIES.map((e) => e.id), ENEMIES[0].id, 'nonexistent_enemy_xyz']
    });

    const fullProgress = computeCodexProgress(full);
    expect(fullProgress.cardsDiscovered).toBe(expectedCardsTotal);
    expect(fullProgress.relicsDiscovered).toBe(expectedRelicsTotal);
    expect(fullProgress.enemiesDiscovered).toBe(expectedEnemiesTotal);
    expect(fullProgress.bossesDiscovered).toBe(expectedBossesTotal);
    expect(fullProgress.overallPercent).toBe(100);
    expect(full.codex.cards).not.toContain('nonexistent_card_xyz');
    expect(full.codex.relics).not.toContain('nonexistent_relic_xyz');
    expect(full.codex.enemies).not.toContain('nonexistent_enemy_xyz');
  });

  it('handles version mismatch, malformed fields, and non-finite numbers via clean fallback', () => {
    // Future unsupported version -> clean default fallback
    const future = sanitizeMetaProfile({
      version: 999,
      totalRuns: 50,
      highestEndlessFloor: 300
    });
    expect(future).toEqual(createDefaultMetaProfile());

    // Missing or invalid version -> clean default fallback
    expect(sanitizeMetaProfile(null)).toEqual(createDefaultMetaProfile());
    expect(sanitizeMetaProfile('corrupt-string')).toEqual(createDefaultMetaProfile());
    expect(sanitizeMetaProfile([])).toEqual(createDefaultMetaProfile());
    expect(sanitizeMetaProfile({ version: 0, totalRuns: 10 })).toEqual(createDefaultMetaProfile());

    // Valid version with noisy/negative/NaN fields -> sanitizes in place while preserving valid data
    const noisy = sanitizeMetaProfile({
      version: META_PROFILE_VERSION,
      totalRuns: 7.9,
      totalVictories: -3,
      totalKills: Number.NaN,
      highestEndlessFloor: 88,
      highestSingleHit: Number.POSITIVE_INFINITY,
      archetypeClears: {
        barrage: 2,
        cascade: 'bad',
        swarm: -1,
        verdict: 1
      },
      codex: {
        cards: [CARDS[0].id, 123, 'bogus', CARDS[0].id],
        relics: 'not-an-array',
        enemies: [ENEMIES[0].id]
      }
    });

    expect(noisy.totalRuns).toBe(7);
    expect(noisy.totalVictories).toBe(0);
    expect(noisy.totalKills).toBe(0);
    expect(noisy.highestEndlessFloor).toBe(88);
    expect(noisy.highestSingleHit).toBe(0);
    expect(noisy.archetypeClears).toEqual({
      barrage: 2,
      cascade: 0,
      swarm: 0,
      verdict: 1
    });
    expect(noisy.codex.cards).toEqual([CARDS[0].id]);
    expect(noisy.codex.relics).toEqual([]);
    expect(noisy.codex.enemies).toEqual([ENEMIES[0].id]);
  });

  it('recovers cleanly from corrupt JSON, missing storage, and throwing storage while round-tripping valid profiles', () => {
    // Missing storage
    expect(loadMetaProfile(null)).toEqual(createDefaultMetaProfile());
    expect(saveMetaProfile(createDefaultMetaProfile(), null)).toBe(false);

    // Corrupt JSON in localStorage
    const corruptStorage = createMemoryStorage({
      [META_PROFILE_STORAGE_KEY]: '{not valid json!!!'
    });
    expect(() => loadMetaProfile(corruptStorage)).not.toThrow();
    expect(loadMetaProfile(corruptStorage)).toEqual(createDefaultMetaProfile());

    // Throwing storage (e.g. quota exceeded / private mode)
    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      }
    };
    expect(() => loadMetaProfile(throwingStorage)).not.toThrow();
    expect(loadMetaProfile(throwingStorage)).toEqual(createDefaultMetaProfile());
    expect(saveMetaProfile(createDefaultMetaProfile(), throwingStorage)).toBe(false);

    // Round-trip persistence
    const storage = createMemoryStorage();
    const saved = recordRunOutcome(createDefaultMetaProfile(), {
      mode: 'endless',
      archetype: 'cascade',
      won: true,
      endlessFloor: 112,
      stats: {
        kills: 210,
        roomsCleared: 112,
        cardsPlayed: 640,
        maxSingleHit: 75000,
        endlessFloor: 112
      },
      discovered: {
        cards: [CARDS[0].id, CARDS[5].id],
        relics: [RELICS[2].id],
        enemies: [ENEMIES[3].id]
      },
      timestamp: 5000
    });

    expect(saveMetaProfile(saved, storage)).toBe(true);
    const reloaded = loadMetaProfile(storage);
    expect(reloaded).toEqual(saved);
  });
});
