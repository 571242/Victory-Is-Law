import {
  CARD_MAP,
  SYNTHESIS_RECIPES,
  TAG_SYNTHESIS_RULES,
  getCardDef
} from '../data/index.ts';
import { safeMul, safeNum } from './bignum.ts';
import { createCardInstance } from './cards.ts';
import type {
  CardInstance,
  SynthesisMatchResult,
  SynthesisPreviewPair,
  SynthesisRecipeDef,
  TagSynthesisRuleDef
} from './types.ts';

export const MAX_FUSION_TIER = 4;
export const MAX_DURATION_SCALE = 3.0;
export const MAX_SCALED_DURATION_SEC = 45;
export const MAX_FUSION_POWER_MUL = 4.0;
export const MAX_INHERITED_UPGRADE_LEVEL = 12;
export const MAX_INHERITED_OVERLIMIT_STACKS = 20;

export function clampDurationScale(scale: number): number {
  const safe = safeNum(scale, 1);
  if (safe < 1) return 1;
  if (safe > MAX_DURATION_SCALE) return MAX_DURATION_SCALE;
  return Number(safe.toFixed(3));
}

export function computeScaledDuration(
  baseDurationSec: number,
  durationScale = 1
): number {
  const base = Math.max(0.25, safeNum(baseDurationSec, 1));
  const clampedScale = clampDurationScale(durationScale);
  const scaled = safeMul(base, clampedScale);
  return Math.max(0.25, Math.min(MAX_SCALED_DURATION_SEC, scaled));
}

export function computeFusionPowerScale(fusionTier = 0): number {
  const tier = Math.max(0, Math.min(MAX_FUSION_TIER, Math.floor(safeNum(fusionTier, 0))));
  const raw = safeNum(1 + tier * 0.25, 1);
  return Math.max(1, Math.min(MAX_FUSION_POWER_MUL, raw));
}

export function canCardParticipateInSynthesis(card: CardInstance): boolean {
  if (card.isInterference) return false;
  const def = CARD_MAP.get(card.defId);
  if (!def) return false;
  if (def.rarity === 'curse') return false;
  if (def.lifecycle === 'ANCHORED') return false;
  return true;
}

function buildMatchResult(
  mode: 'recipe' | 'tag_pair',
  recipeId: string,
  recipeName: string,
  resultCardId: string,
  baseDurationScale: number,
  powerBonus: number,
  cardA: CardInstance,
  cardB: CardInstance
): SynthesisMatchResult {
  const tierA = Math.max(0, Math.floor(safeNum(cardA.fusionTier ?? 0, 0)));
  const tierB = Math.max(0, Math.floor(safeNum(cardB.fusionTier ?? 0, 0)));
  const fusionTier = Math.min(MAX_FUSION_TIER, Math.max(tierA, tierB) + 1);

  const inheritedUpgradeLevel = Math.min(
    MAX_INHERITED_UPGRADE_LEVEL,
    Math.max(
      Math.max(0, Math.floor(safeNum(cardA.upgradeLevel, 0))),
      Math.max(0, Math.floor(safeNum(cardB.upgradeLevel, 0)))
    ) + 1
  );

  const inheritedOverlimitStacks = Math.min(
    MAX_INHERITED_OVERLIMIT_STACKS,
    Math.max(0, Math.floor(safeNum(cardA.overlimitStacks, 0))) +
      Math.max(0, Math.floor(safeNum(cardB.overlimitStacks, 0)))
  );

  const prevDurScale = Math.max(
    clampDurationScale(cardA.durationScale ?? 1),
    clampDurationScale(cardB.durationScale ?? 1)
  );
  const tierDurationBoost = 1 + (fusionTier - 1) * 0.12;
  const rawDurationScale = safeMul(
    Math.max(baseDurationScale, prevDurScale),
    tierDurationBoost
  );
  const durationScale = clampDurationScale(rawDurationScale);

  const fusionPower = computeFusionPowerScale(fusionTier);
  const bonusMul = 1 + Math.max(0, safeNum(powerBonus, 0));
  const rawEstimatedPower = safeMul(fusionPower, bonusMul);
  const estimatedPowerMul = Number(
    Math.max(1, Math.min(MAX_FUSION_POWER_MUL, rawEstimatedPower)).toFixed(2)
  );

  return {
    mode,
    recipeId,
    recipeName,
    resultCardId,
    fusionTier,
    durationScale,
    inheritedUpgradeLevel,
    inheritedOverlimitStacks,
    estimatedPowerMul
  };
}

/**
 * Two-tier deterministic card synthesis resolver (DOM-free):
 * 1) Explicit card ID pairs from recipes.json (order-independent)
 * 2) Priority-ordered tag-pair fallback rules so compatible hands never brick
 */
export function resolveSynthesisMatch(
  cardA: CardInstance,
  cardB: CardInstance,
  recipes: readonly SynthesisRecipeDef[] = SYNTHESIS_RECIPES,
  tagRules: readonly TagSynthesisRuleDef[] = TAG_SYNTHESIS_RULES
): SynthesisMatchResult | null {
  if (!cardA || !cardB || cardA.uid === cardB.uid) return null;
  if (!canCardParticipateInSynthesis(cardA) || !canCardParticipateInSynthesis(cardB)) {
    return null;
  }

  const defA = getCardDef(cardA.defId);
  const defB = getCardDef(cardB.defId);

  // Tier 1: Explicit named card ID pair match (order-independent)
  for (const recipe of recipes) {
    const [in0, in1] = recipe.inputs;
    const matched =
      (defA.id === in0 && defB.id === in1) ||
      (defA.id === in1 && defB.id === in0);
    if (matched && CARD_MAP.has(recipe.resultCardId)) {
      return buildMatchResult(
        'recipe',
        recipe.id,
        recipe.name,
        recipe.resultCardId,
        recipe.durationScale,
        recipe.powerBonus ?? 0,
        cardA,
        cardB
      );
    }
  }

  // Tier 2: Tag-pair fallback rules (sorted by priority descending)
  const tagsA = new Set(defA.tags);
  const tagsB = new Set(defB.tags);
  let bestRule: TagSynthesisRuleDef | null = null;
  let bestPriority = -Infinity;

  for (const rule of tagRules) {
    if (!CARD_MAP.has(rule.resultCardId)) continue;
    const [t0, t1] = rule.tags;
    const matched =
      (tagsA.has(t0) && tagsB.has(t1)) ||
      (tagsA.has(t1) && tagsB.has(t0));
    if (!matched) continue;
    const prio = rule.priority ?? 0;
    if (prio > bestPriority) {
      bestPriority = prio;
      bestRule = rule;
    }
  }

  if (bestRule) {
    return buildMatchResult(
      'tag_pair',
      bestRule.id,
      bestRule.name,
      bestRule.resultCardId,
      bestRule.durationScale,
      bestRule.powerBonus ?? 0,
      cardA,
      cardB
    );
  }

  return null;
}

export function findSynthesisPairsInHand(
  hand: readonly CardInstance[],
  recipes: readonly SynthesisRecipeDef[] = SYNTHESIS_RECIPES,
  tagRules: readonly TagSynthesisRuleDef[] = TAG_SYNTHESIS_RULES
): SynthesisPreviewPair[] {
  const pairs: SynthesisPreviewPair[] = [];
  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      const match = resolveSynthesisMatch(hand[i], hand[j], recipes, tagRules);
      if (match) {
        pairs.push({
          indexA: i,
          indexB: j,
          uidA: hand[i].uid,
          uidB: hand[j].uid,
          match
        });
      }
    }
  }

  pairs.sort((a, b) => {
    // Explicit named recipes always rank ahead of tag-pair fallbacks
    if (a.match.mode !== b.match.mode) {
      return a.match.mode === 'recipe' ? -1 : 1;
    }
    if (b.match.estimatedPowerMul !== a.match.estimatedPowerMul) {
      return b.match.estimatedPowerMul - a.match.estimatedPowerMul;
    }
    return b.match.durationScale - a.match.durationScale;
  });

  return pairs;
}

export function createForgedCardInstance(
  cardA: CardInstance,
  cardB: CardInstance,
  match: SynthesisMatchResult
): CardInstance {
  const forged = createCardInstance(
    match.resultCardId,
    match.inheritedUpgradeLevel,
    false
  );
  forged.overlimitStacks = match.inheritedOverlimitStacks;
  forged.fusionTier = match.fusionTier;
  forged.durationScale = match.durationScale;
  // Ensure forged cards inherit at least the highest non-null remaining uses if STANDARD
  if (forged.maxUses !== null && forged.remainingUses !== null) {
    const bonusUses = Math.min(4, match.fusionTier);
    forged.maxUses += bonusUses;
    forged.remainingUses = forged.maxUses;
  }
  void cardA;
  void cardB;
  return forged;
}

/**
 * Determines whether playing `nextCard` after `prevCard` should trigger
 * automatic played-sequence synthesis.
 * Guards against forged->forged infinite recursion and excessive ephemeral spam.
 */
export function shouldSequenceAutoSynthesize(
  prevCard: CardInstance,
  nextCard: CardInstance
): boolean {
  if (!canCardParticipateInSynthesis(prevCard) || !canCardParticipateInSynthesis(nextCard)) {
    return false;
  }
  const defPrev = getCardDef(prevCard.defId);
  const defNext = getCardDef(nextCard.defId);

  // Never chain auto-synthesis from already-forged outputs
  if (defPrev.tags.includes('forged') || defNext.tags.includes('forged')) {
    return false;
  }

  // Always allow if either card is a catalyst or material
  const hasSynthRole =
    defPrev.tags.includes('catalyst') ||
    defNext.tags.includes('catalyst') ||
    (defPrev.tags.includes('material') && defNext.tags.includes('material'));
  if (hasSynthRole) {
    return true;
  }

  // Allow explicit named recipes or non-ephemeral pair combos
  if (defPrev.lifecycle !== 'EPHEMERAL' && defNext.lifecycle !== 'EPHEMERAL') {
    return true;
  }

  return false;
}
