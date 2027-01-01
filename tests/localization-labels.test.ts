import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/core/engine.ts';
import {
  ARCHETYPE_LABELS,
  CARD_CATEGORY_LABELS,
  SPECIAL_RULE_LABELS
} from '../src/core/labels.ts';
import type { ArchetypeId } from '../src/core/types.ts';
import { ARCHETYPES, CARDS, RELICS } from '../src/data/index.ts';
import { CARD_CATEGORY_LABELS as HUD_CARD_CATEGORY_LABELS } from '../src/ui/hud.ts';

const RAW_ENUM_TOKEN_RE = /\b(?:ATTACK_MOD|DIRECT_STRIKE|STAT_SURVIVE|BUFF_LAW|SUMMON|GENERATOR|TACTICAL|CURSE_DEBUFF|AUTO_ON_DRAW|PASSIVE_IN_HAND|BLOOD_PACT|ECHO_REPEAT|ONLY_IN_BULLET_TIME|CHARGE_ON_KILL|SHIELD_BREAK_AUTO|AUTO_ON_SHIELD_BREAK|SHATTER_ON_DEPLETE|TRIGGER_ON_EXPIRE|COPY_LAST_PLAYED|STREAK_FREE|LAST_SHOT_AMPLIFY|HAND_DUMP|barrage|cascade|swarm|verdict)\b/;
const CJK_RE = /[\u4e00-\u9fff]/;

describe('centralized Chinese enum label maps', () => {
  it('maps every card category and specialRule in cards.json to a non-empty Chinese label', () => {
    expect(CARDS.length).toBeGreaterThan(0);

    for (const card of CARDS) {
      const categoryLabel = CARD_CATEGORY_LABELS[card.category];
      expect(categoryLabel, `missing category label for ${card.id}`).toBeTruthy();
      expect(CJK_RE.test(categoryLabel), `category label for ${card.id} must be Chinese`).toBe(true);
      expect(RAW_ENUM_TOKEN_RE.test(categoryLabel)).toBe(false);

      if (card.specialRule) {
        const ruleLabel = SPECIAL_RULE_LABELS[card.specialRule];
        expect(ruleLabel, `missing specialRule label for ${card.id} (${card.specialRule})`).toBeTruthy();
        expect(CJK_RE.test(ruleLabel), `specialRule label for ${card.id} must be Chinese`).toBe(true);
        expect(ruleLabel).not.toBe('特殊规则');
        expect(RAW_ENUM_TOKEN_RE.test(ruleLabel)).toBe(false);
      }
    }

    expect(SPECIAL_RULE_LABELS.AUTO_ON_SHIELD_BREAK).toBe(SPECIAL_RULE_LABELS.SHIELD_BREAK_AUTO);
    expect(SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE).toBe('耗尽碎裂');
    expect(SPECIAL_RULE_LABELS.TRIGGER_ON_EXPIRE).toBe('消散触发');
  });

  it('maps every archetype and hybrid relic archetype in relics.json to the authoritative Chinese name', () => {
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    for (const arch of archetypes) {
      expect(ARCHETYPE_LABELS[arch]).toBe(ARCHETYPES[arch].name);
      expect(CJK_RE.test(ARCHETYPE_LABELS[arch])).toBe(true);
    }

    let hybridCount = 0;
    for (const relic of RELICS) {
      if (!relic.hybridArchetypes) continue;
      hybridCount += 1;
      for (const arch of relic.hybridArchetypes) {
        const label = ARCHETYPE_LABELS[arch];
        expect(label, `missing archetype label for ${relic.id} (${arch})`).toBeTruthy();
        expect(label).toBe(ARCHETYPES[arch].name);
        expect(RAW_ENUM_TOKEN_RE.test(label)).toBe(false);
      }
    }
    expect(hybridCount).toBeGreaterThan(0);
  });

  it('preserves CARD_CATEGORY_LABELS re-export from src/ui/hud.ts', () => {
    expect(HUD_CARD_CATEGORY_LABELS).toBe(CARD_CATEGORY_LABELS);
  });

  it('produces zero raw English enum keys in card and relic reward subtitles across archetypes', () => {
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    let sawSpecialCardSubtitle = false;
    let sawHybridRelicSubtitle = false;

    for (const arch of archetypes) {
      const engine = new GameEngine(2026);
      engine.startRun('campaign', arch, 2026);

      for (let i = 0; i < 40; i++) {
        engine.openRewardChoice('card');
        expect(engine.rewards.length).toBeGreaterThan(0);
        for (const opt of engine.rewards) {
          expect(opt.subtitle).toBeTruthy();
          expect(CJK_RE.test(opt.subtitle)).toBe(true);
          expect(
            RAW_ENUM_TOKEN_RE.test(opt.subtitle),
            `raw enum leaked in card reward subtitle: "${opt.subtitle}" (${opt.refId})`
          ).toBe(false);
          if (opt.subtitle.startsWith('特殊 · ')) {
            sawSpecialCardSubtitle = true;
            expect(opt.subtitle).not.toContain('特殊规则');
          }
        }
      }

      for (let i = 0; i < 40; i++) {
        engine.openRewardChoice('relic');
        expect(engine.rewards.length).toBeGreaterThan(0);
        for (const opt of engine.rewards) {
          expect(opt.subtitle).toBeTruthy();
          expect(CJK_RE.test(opt.subtitle)).toBe(true);
          expect(
            RAW_ENUM_TOKEN_RE.test(opt.subtitle),
            `raw enum leaked in relic reward subtitle: "${opt.subtitle}" (${opt.refId})`
          ).toBe(false);
          if (opt.subtitle.includes(' × ')) {
            sawHybridRelicSubtitle = true;
          }
        }
      }
    }

    expect(sawSpecialCardSubtitle).toBe(true);
    expect(sawHybridRelicSubtitle).toBe(true);
  });
});
