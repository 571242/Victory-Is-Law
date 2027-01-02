import { describe, expect, it } from 'vitest';
import {
  SUB_ARCHETYPE_PROFILES,
  deriveDeterministicSeed,
  runExtendedSimulation,
  scoreRewardOption
} from '../scripts/sim-extended.ts';
import { SUB_ARCHETYPE_IDS } from '../src/core/subArchetypeMechanics.ts';
import type { RewardOption } from '../src/core/types.ts';
import { ARCHETYPE_LIST, CARDS, RELICS } from '../src/data/index.ts';

describe('Extended Sub-Archetype & Live Endless Simulator Contract', () => {
  it('defines declarative profiles covering all 12 SUB_ARCHETYPE_IDS with valid base archetypes', () => {
    const validArchIds = new Set(ARCHETYPE_LIST.map((a) => a.id));
    const profileSubs = SUB_ARCHETYPE_PROFILES.map((p) => p.subArchetype);

    expect(profileSubs).toHaveLength(SUB_ARCHETYPE_IDS.length);
    expect(new Set(profileSubs)).toEqual(new Set(SUB_ARCHETYPE_IDS));
    for (const profile of SUB_ARCHETYPE_PROFILES) {
      expect(validArchIds.has(profile.baseArchetype)).toBe(true);
      expect(profile.preferredTags.length).toBeGreaterThan(0);
    }
  });

  it('derives deterministic and distinct seeds per key and run index', () => {
    const a0 = deriveDeterministicSeed('discard', 0);
    const a0Repeat = deriveDeterministicSeed('discard', 0);
    const a1 = deriveDeterministicSeed('discard', 1);
    const b0 = deriveDeterministicSeed('synthesis', 0);

    expect(a0).toBe(a0Repeat);
    expect(a0).not.toBe(a1);
    expect(a0).not.toBe(b0);
    expect(Number.isInteger(a0) && a0 > 0).toBe(true);
  });

  it('scores sub-archetype matching rewards above higher-rarity off-pillar rewards', () => {
    const discardProfile = SUB_ARCHETYPE_PROFILES.find((p) => p.subArchetype === 'discard')!;
    const matchingCard = CARDS.find((c) => c.subArchetype === 'discard')!;
    const offCard = CARDS.find((c) => c.subArchetype && c.subArchetype !== 'discard')!;
    const matchingRelic = RELICS.find((r) => r.subArchetype === 'discard')!;
    const offRelic = RELICS.find((r) => r.subArchetype && r.subArchetype !== 'discard')!;

    const matchCardOpt: RewardOption = {
      id: 'opt_match_card',
      kind: 'card',
      title: matchingCard.name,
      subtitle: '',
      description: matchingCard.description,
      rarity: 'common',
      refId: matchingCard.id
    };
    const offCardOpt: RewardOption = {
      id: 'opt_off_card',
      kind: 'card',
      title: offCard.name,
      subtitle: '',
      description: offCard.description,
      rarity: 'law',
      refId: offCard.id
    };

    const matchRelicOpt: RewardOption = {
      id: 'opt_match_relic',
      kind: 'relic',
      title: matchingRelic.name,
      subtitle: '',
      description: matchingRelic.description,
      rarity: 'epic',
      refId: matchingRelic.id
    };
    const offRelicOpt: RewardOption = {
      id: 'opt_off_relic',
      kind: 'relic',
      title: offRelic.name,
      subtitle: '',
      description: offRelic.description,
      rarity: 'law',
      refId: offRelic.id
    };

    expect(scoreRewardOption(matchCardOpt, discardProfile, 1)).toBeGreaterThan(
      scoreRewardOption(offCardOpt, discardProfile, 1)
    );
    expect(scoreRewardOption(matchRelicOpt, discardProfile, 1)).toBeGreaterThan(
      scoreRewardOption(offRelicOpt, discardProfile, 1)
    );
  });

  it('executes a fast deterministic extended smoke pass with 0 NaNs, 0 deadlocks, altar resolution, and live Endless progression', () => {
    const report = runExtendedSimulation({
      runsPerSubArchetype: 1,
      endlessRunsPerArchetype: 1,
      endlessMaxFloor: 4,
      strict: false,
      outPath: null
    });

    expect(report.subArchetypeReports).toHaveLength(SUB_ARCHETYPE_IDS.length);
    expect(report.totals.nanRuns).toBe(0);
    expect(report.totals.deadlocks).toBe(0);
    expect(report.totals.specialRooms.forgeAltar).toBeGreaterThan(0);
    expect(report.totals.specialRooms.lawSwitch).toBeGreaterThan(0);
    expect(report.totals.events.onCardPlay).toBeGreaterThan(0);
    expect(report.totals.events.onCardDiscarded).toBeGreaterThan(0);
    expect(report.totals.events.onChamberSwapped).toBeGreaterThan(0);
    expect(report.totals.events.onChamberRotated).toBeGreaterThan(0);

    expect(report.endlessReports).toHaveLength(ARCHETYPE_LIST.length);
    for (const er of report.endlessReports) {
      expect(er.nanCount).toBe(0);
      expect(er.deadlocks).toBe(0);
      expect(er.peakFloor).toBeGreaterThan(1);
    }

    expect(report.coverage.rewardEligibleDraftedCount).toBeGreaterThan(0);
    expect(report.coverage.uniqueDraftedRelicsCount).toBeGreaterThan(0);
  });
});
