import { describe, expect, it } from 'vitest';
import { getQualitativeBallisticsCues, resolveBallisticsForCard } from '../src/core/magazine.ts';
import type { CardDef } from '../src/core/types.ts';
import { CARDS, getCardDef } from '../src/data/index.ts';
import { resolveCardTooltipDescription } from '../src/ui/hud.ts';

describe('Barrage Hand Tooltip Description Resolution', () => {
  it('preserves verbatim def.description for Barrage cards without explicit def.ballistics', () => {
    const sampleIds = ['arc_pulse_bolt', 'fan_scatter', 'pierce_railbeam', 'ricochet_prism'];
    for (const id of sampleIds) {
      const def = getCardDef(id);
      expect(def.ballistics).toBeUndefined();

      const fallbackBallistics = resolveBallisticsForCard(def);
      expect(fallbackBallistics).not.toBeNull();

      const resolved = resolveCardTooltipDescription(def, fallbackBallistics);
      expect(resolved).toBe(def.description);
      expect(resolved.trim().length).toBeGreaterThan(0);
    }
  });

  it('preserves verbatim def.description across all Barrage and universal cards in cards.json', () => {
    const candidates = CARDS.filter((c) => c.archetype === 'barrage' || c.archetype === 'universal');
    expect(candidates.length).toBeGreaterThan(0);

    for (const def of candidates) {
      const ballistics = resolveBallisticsForCard(def);
      const resolved = resolveCardTooltipDescription(def, ballistics);
      expect(resolved).toBe(def.description);
    }
  });

  it('preserves verbatim def.description for cards with explicit def.ballistics', () => {
    const explicitCards = CARDS.filter((c) => Boolean(c.ballistics));
    expect(explicitCards.length).toBeGreaterThan(0);

    for (const def of explicitCards) {
      const ballistics = resolveBallisticsForCard(def);
      expect(ballistics).toEqual(def.ballistics);
      expect(resolveCardTooltipDescription(def, ballistics)).toBe(def.description);
    }
  });

  it('falls back to synthesized qualitative ballistics summary only when def.description is empty', () => {
    const base = getCardDef('fan_scatter');
    const blankDef: CardDef = {
      ...base,
      id: 'synthetic_blank_desc_card',
      description: '   '
    };
    const fallbackBallistics = resolveBallisticsForCard(blankDef);
    expect(fallbackBallistics).not.toBeNull();

    const cues = getQualitativeBallisticsCues(fallbackBallistics!);
    const resolved = resolveCardTooltipDescription(blankDef, fallbackBallistics);
    expect(resolved).toContain(cues.caliberLabel);
    expect(resolved).toContain(cues.recoilLabel);
    expect(resolved).toContain(cues.heatLabel);
    expect(resolved).toContain('扇形多弹道齐射');

    // Without ballistics, a blank description resolves to empty string
    expect(resolveCardTooltipDescription(blankDef, null)).toBe('');
  });
});
