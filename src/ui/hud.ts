import { formatBigNumber } from '../core/bignum.ts';
import type { GameEngine } from '../core/engine.ts';
import {
  CARD_CATEGORY_LABELS,
  SPECIAL_RULE_LABELS,
  getCardLifecyclePayoffTags
} from '../core/labels.ts';
import {
  getQualitativeBallisticsCues,
  resolveBallisticsForCard
} from '../core/magazine.ts';
import {
  MAX_CARD_GROWTH_STACKS,
  computeGrowthScale,
  computeSpendPointsOutcome
} from '../core/subArchetypeMechanics.ts';
import { detectComboPairLinks } from '../core/tactileFeedback.ts';
import type {
  ArchetypeId,
  CardBallistics,
  CardDef,
  CardInstance,
  GameMode,
  HudTelemetry,
  SynthesisPreviewPair
} from '../core/types.ts';
import {
  computeCodexProgress,
  mergeCodexDiscoveries,
  recordRunOutcome,
  type MetaProfile
} from '../core/metaProfile.ts';
import {
  ARCHETYPES,
  ARCHETYPE_LIST,
  CARDS,
  ENEMIES,
  RELICS,
  RELIC_MAP,
  getCardDef
} from '../data/index.ts';
import { loadMetaProfile, saveMetaProfile } from './profileStorage.ts';

export { CARD_CATEGORY_LABELS };

export function formatCardTooltipStatusLine(
  card: CardInstance,
  def: CardDef,
  fromAnchored: boolean
): string {
  const payoffTags = getCardLifecyclePayoffTags(def);
  if (fromAnchored) {
    return card.cooldownRemaining > 0
      ? `冷却中 ${card.cooldownRemaining.toFixed(1)}s / ${(def.cooldownSec ?? 3).toFixed(1)}s`
      : `冷却就绪（CD ${(def.cooldownSec ?? 3).toFixed(1)}s）`;
  }
  if (def.lifecycle === 'STANDARD') {
    const base = `剩余耐久 ${card.remainingUses ?? 0}/${card.maxUses ?? 6} 次`;
    return payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base;
  }
  if (def.lifecycle === 'EPHEMERAL') {
    const base = `临时倒计时：剩余 ${card.playsUntilExpire ?? 0} 次出牌后消散`;
    return payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base;
  }
  if (def.lifecycle === 'SPECIAL') {
    const ruleText = def.specialRule ? SPECIAL_RULE_LABELS[def.specialRule] : '特殊规则';
    const base =
      def.specialRule === 'CHARGE_ON_KILL'
        ? `${ruleText}（${card.killCharge}/${def.killChargeRequired ?? 4} 击杀）`
        : ruleText;
    const extraPayoffs = payoffTags.filter((tag) => tag !== ruleText);
    return extraPayoffs.length > 0 ? `${base} · ${extraPayoffs.join(' · ')}` : base;
  }
  return '';
}

export function formatHandCardBadge(card: CardInstance, def: CardDef): { tag: string; badge: string } {
  const isForged = (card.fusionTier ?? 0) > 0;
  const payoffTags = getCardLifecyclePayoffTags(def);
  if (isForged) {
    const base = `×${(card.durationScale ?? 1).toFixed(1)}时长 · 剩${card.playsUntilExpire ?? 0}次`;
    return {
      tag: `⚒锻造T${card.fusionTier}`,
      badge: payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base
    };
  }
  if (def.ballistics) {
    const cues = getQualitativeBallisticsCues(def.ballistics);
    const base = `${cues.caliberLabel}`;
    return {
      tag: cues.roleLabel.split(' · ')[0],
      badge: payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base
    };
  }
  if (def.lifecycle === 'STANDARD') {
    const base = `次 ${card.remainingUses ?? 0}/${card.maxUses ?? 6}`;
    return {
      tag: '普通',
      badge: payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base
    };
  }
  if (def.lifecycle === 'EPHEMERAL') {
    const base = `⏳剩${card.playsUntilExpire ?? 0}次`;
    return {
      tag: '临时',
      badge: payoffTags.length > 0 ? `${base} · ${payoffTags.join(' · ')}` : base
    };
  }
  if (def.lifecycle === 'SPECIAL') {
    const ruleText = def.specialRule ? SPECIAL_RULE_LABELS[def.specialRule] : '特殊规则';
    const base =
      def.specialRule === 'CHARGE_ON_KILL'
        ? `充能 ${card.killCharge}/${def.killChargeRequired ?? 4}`
        : ruleText;
    const extraPayoffs = payoffTags.filter((tag) => tag !== ruleText);
    return {
      tag: '✦特殊',
      badge: extraPayoffs.length > 0 ? `${base} · ${extraPayoffs.join(' · ')}` : base
    };
  }
  return { tag: '普通', badge: '' };
}

export function formatCardTelemetryBadges(
  card: CardInstance,
  def: CardDef,
  verdictStacks: number
): string {
  const badges: string[] = [];
  const hasDepletePayoff = Boolean(def.onDepleteEffects) || def.specialRule === 'SHATTER_ON_DEPLETE';
  const hasExpirePayoff = Boolean(def.onExpireEffects) || def.specialRule === 'TRIGGER_ON_EXPIRE';
  if (hasDepletePayoff) {
    const ready = card.remainingUses === 1;
    badges.push(
      `<span class="card-telemetry-badge badge-shatter${ready ? ' is-ready' : ''}">${SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE}</span>`
    );
  }
  if (hasExpirePayoff) {
    const ready = card.playsUntilExpire === 1;
    badges.push(
      `<span class="card-telemetry-badge badge-expire${ready ? ' is-ready' : ''}">${SPECIAL_RULE_LABELS.TRIGGER_ON_EXPIRE}</span>`
    );
  }
  const growthStacks = Math.max(0, Math.floor(card.growthStacks ?? 0));
  if (growthStacks > 0) {
    badges.push(`<span class="card-telemetry-badge badge-growth">成长+${growthStacks}</span>`);
  }
  if (def.effects.spendPoints) {
    const outcome = computeSpendPointsOutcome(verdictStacks, def.effects.spendPoints);
    if (outcome.spent > 0) {
      let primary = '';
      if (outcome.damageMul > 1) {
        primary = `×${outcome.damageMul.toFixed(2)}`;
      } else if (outcome.shieldGain > 0) {
        primary = `+${outcome.shieldGain}盾`;
      } else if (outcome.energyGain > 0) {
        primary = `+${Number(outcome.energyGain.toFixed(1))}能`;
      } else if (outcome.drawCount > 0) {
        primary = `抽${outcome.drawCount}`;
      } else if (outcome.growthStacksToInfuse > 0) {
        primary = `+${outcome.growthStacksToInfuse}成长`;
      }
      badges.push(
        `<span class="card-telemetry-badge badge-spend is-ready">耗${outcome.spent}点${primary ? ` ${primary}` : ''}</span>`
      );
    } else {
      const minSpend = Math.max(1, Math.floor(def.effects.spendPoints.minSpend ?? 1));
      badges.push(`<span class="card-telemetry-badge badge-spend">需${minSpend}点</span>`);
    }
  }
  if (badges.length === 0) return '';
  return `<div class="card-telemetry-badges">${badges.join('')}</div>`;
}

const LIFECYCLE_LABELS: Record<string, string> = {
  ANCHORED: '∞ 固定牌',
  STANDARD: '普通牌',
  EPHEMERAL: '⏳ 临时牌',
  SPECIAL: '✦ 特殊牌'
};

const ROOM_NAMES: Record<string, string> = {
  start: '起点房',
  combat: '战斗房',
  hazard: '机关房',
  treasure: '宝箱遗物房',
  shop: '商店/熔炉房',
  elite: '精英房',
  boss: '章末 BOSS 房',
  gauntlet: '双精英车轮战房',
  forge_altar: '卡牌锻造祭坛',
  law_switch: '动态法则切换房',
  synthesis_bench: '合成工作台',
  vault: '秘藏保险库'
};

const BALLISTICS_TRAIT_LABELS: Record<string, string> = {
  multishot: '扇形多弹道齐射',
  bounce: '墙壁折射弹跳',
  pierce: '贯穿穿甲',
  laser: '高速磁轨光束',
  orbit: '环绕护体光刃',
  split: '命中分裂扩散',
  aoe: '范围爆裂冲击',
  homing: '自动追踪制导',
  firerate: '高射速压制'
};

/**
 * Resolves the body description shown in `#card-tooltip`.
 * Preserves `def.description` verbatim whenever present, falling back to a
 * synthesized qualitative ballistics summary only when `def.description` is blank.
 */
export function resolveCardTooltipDescription(
  def: CardDef,
  ballistics: CardBallistics | null
): string {
  if ((def.description ?? '').trim().length > 0) {
    return def.description;
  }
  if (!ballistics) {
    return '';
  }
  const cues = getQualitativeBallisticsCues(ballistics);
  const traits = (def.tags ?? [])
    .map((t) => BALLISTICS_TRAIT_LABELS[t])
    .filter((v): v is string => Boolean(v));
  const traitPhrase =
    traits.length > 0 ? `并附带${traits.slice(0, 2).join('与')}特性` : '并融入弹夹连段节奏';
  return `以${cues.caliberLabel}规格击发，${cues.recoilLabel}、${cues.heatLabel}，${traitPhrase}。`;
}

interface AnchoredCardView {
  uid: string;
  btn: HTMLButtonElement;
  elCdOverlay: HTMLSpanElement;
  elKey: HTMLSpanElement;
  elCost: HTMLSpanElement;
  elName: HTMLDivElement;
  elMeta: HTMLDivElement;
  elTelemetryWrap: HTMLDivElement;
  elShatterBadge: HTMLSpanElement;
  elExpireBadge: HTMLSpanElement;
  elGrowthBadge: HTMLSpanElement;
  elSpendBadge: HTMLSpanElement;
  elProgressFill: HTMLDivElement;
  anchoredIndex: number;
  className: string;
  ariaDisabled: boolean;
  cdPct: number;
  keyText: string;
  costText: string;
  nameText: string;
  metaText: string;
  telemetryVisible: boolean;
  shatterVisible: boolean;
  shatterReady: boolean;
  expireVisible: boolean;
  expireReady: boolean;
  growthVisible: boolean;
  growthText: string;
  spendVisible: boolean;
  spendText: string;
  spendReady: boolean;
  progressPct: number;
  progressReady: boolean;
}

interface HandCardView {
  uid: string;
  btn: HTMLButtonElement;
  elOrderPip: HTMLSpanElement;
  elKeySuffix: Text;
  elCost: HTMLSpanElement;
  elNameText: Text;
  elChamberBadge: HTMLSpanElement;
  elMeta: HTMLDivElement;
  elTelemetryWrap: HTMLDivElement;
  elShatterBadge: HTMLSpanElement;
  elExpireBadge: HTMLSpanElement;
  elGrowthBadge: HTMLSpanElement;
  elSpendBadge: HTMLSpanElement;
  elProgressFill: HTMLDivElement;
  handIndex: number;
  magazineOrder: string;
  chambered: boolean;
  className: string;
  ariaDisabled: boolean;
  orderPipText: string;
  keySuffixText: string;
  costText: string;
  nameText: string;
  chamberBadgeVisible: boolean;
  chamberBadgeText: string;
  metaText: string;
  telemetryVisible: boolean;
  shatterVisible: boolean;
  shatterReady: boolean;
  expireVisible: boolean;
  expireReady: boolean;
  growthVisible: boolean;
  growthText: string;
  spendVisible: boolean;
  spendText: string;
  spendReady: boolean;
  progressPct: number;
  progressReady: boolean;
}

interface ConnectorView {
  el: HTMLSpanElement;
  elTag: HTMLSpanElement;
  className: string;
  title: string;
  label: string;
}

interface ArchetypeStripNodes {
  archetype: ArchetypeId;
  // Barrage
  elHeatStrong?: HTMLElement;
  elHeatFill?: HTMLSpanElement;
  elComboWrap?: HTMLSpanElement;
  elComboStrong?: HTMLElement;
  // Cascade
  elCascadeCombo?: HTMLElement;
  elCascadeEph?: HTMLElement;
  elCascadeGen?: HTMLElement;
  // Swarm
  elSwarmCapStrong?: HTMLElement;
  elSwarmCapFill?: HTMLSpanElement;
  elSwarmCombo?: HTMLElement;
  // Verdict
  elVerdictStacks?: HTMLElement;
  elVerdictPreviewWrap?: HTMLSpanElement;
  elVerdictPreviewStrong?: HTMLElement;
  elVerdictPreviewTail?: Text;
  elVerdictCombo?: HTMLElement;
  // Shared overdraw + contextual pills
  elOverdrawWrap: HTMLSpanElement;
  elOverdrawStrong: HTMLElement;
  elWeaponPill: HTMLSpanElement;
  elWeaponStrong: HTMLElement;
  elWeaponTail: Text;
  elGraveyardPill: HTMLSpanElement;
  elGraveyardStrong: HTMLElement;
  elRearCritPill: HTMLSpanElement;
  elGrowthPill: HTMLSpanElement;
  elGrowthStrong: HTMLElement;
  elGrowthTail: Text;
  elSpendPill: HTMLSpanElement;
  elSpendStrong: HTMLElement;
  elSpendTail: Text;
  // Last written primitive cache
  heatPct: number;
  heatHot: boolean;
  heatStatus: string;
  comboTier: number;
  comboLabel: string;
  comboCount: number;
  ephCount: number;
  ephemeralGenerated: number;
  swarmText: string;
  swarmPct: number;
  verdictStacks: number;
  verdictPreviewText: string;
  verdictReady: boolean;
  cardsOverdrawn: number;
  overdrawActive: boolean;
  weaponVisible: boolean;
  weaponName: string;
  weaponTail: string;
  graveyardVisible: boolean;
  graveyardCount: number;
  rearCritVisible: boolean;
  growthVisible: boolean;
  growthText: string;
  growthTail: string;
  spendVisible: boolean;
  spendText: string;
  spendTail: string;
}

interface ChamberStatusNodes {
  elComboStrong: HTMLElement;
  elTriggerBadge: HTMLSpanElement;
  elEmpoweredBadge: HTMLSpanElement;
  elDiscardWrap: HTMLSpanElement;
  elDiscardStrong: HTMLElement;
  elSwapWrap: HTMLSpanElement;
  elSwapStrong: HTMLElement;
  elParityBadge: HTMLSpanElement;
  comboLength: number;
  triggerLabel: string;
  empoweredCharges: number;
  roomDiscardCount: number;
  swapRotateStacks: number;
  parityActive: boolean;
}

interface SynthStripNodes {
  btnToggle: HTMLButtonElement;
  btnQuick: HTMLButtonElement;
  elPreview: HTMLDivElement;
  elPill: HTMLSpanElement;
  elLeadText: Text;
  elHighlightStrong: HTMLElement;
  elMidText: Text;
  elStats: HTMLSpanElement;
  active: boolean;
  flashing: boolean;
  toggleText: string;
  quickText: string;
  quickDisabled: boolean;
  previewKey: string;
}

interface TooltipNodes {
  elTitle: HTMLElement;
  elPill: HTMLSpanElement;
  elCost: HTMLSpanElement;
  elStatus: HTMLSpanElement;
  elReady: HTMLSpanElement;
  elForgeWrap: HTMLDivElement;
  elForgeText: HTMLSpanElement;
  elTelemetryWrap: HTMLDivElement;
  elGrowthRow: HTMLDivElement;
  elGrowthLead: Text;
  elGrowthStrong1: HTMLElement;
  elGrowthMid: Text;
  elGrowthStrong2: HTMLElement;
  elGrowthTail: Text;
  elSpendRow: HTMLDivElement;
  elSpendLead: Text;
  elSpendStrong1: HTMLElement;
  elSpendMid: Text;
  elSpendStrong2: HTMLElement;
  elSpendTail: Text;
  elBallisticsWrap: HTMLDivElement;
  elBallisticRole: HTMLSpanElement;
  elBallisticCaliber: HTMLSpanElement;
  elBallisticRecoil: HTMLSpanElement;
  elBallisticHeat: HTMLSpanElement;
  elBallisticCadence: HTMLSpanElement;
  elDesc: HTMLParagraphElement;
  // Last written primitive cache
  titleText: string;
  pillText: string;
  costText: string;
  statusText: string;
  ready: boolean;
  forgeVisible: boolean;
  forgeText: string;
  telemetryVisible: boolean;
  growthVisible: boolean;
  growthKey: string;
  spendVisible: boolean;
  spendReady: boolean;
  spendKey: string;
  ballisticsVisible: boolean;
  ballisticsKey: string;
  descText: string;
}

function reconcileChildren(container: HTMLElement, desired: readonly Element[]): void {
  let cursor = container.firstElementChild;
  for (let i = 0; i < desired.length; i++) {
    const node = desired[i];
    if (cursor === node) {
      cursor = cursor.nextElementSibling;
    } else {
      container.insertBefore(node, cursor);
    }
  }
  while (cursor) {
    const next = cursor.nextElementSibling;
    cursor.remove();
    cursor = next;
  }
}

export interface HudCallbacks {
  onStartRun: (mode: GameMode, archetype: ArchetypeId) => void;
  onPlayAnchored: (index: number) => void;
  onPlayHand: (index: number) => void;
  onReorderHand: (fromIndex: number, toIndex: number) => void;
  onDiscardHand: (index: number) => void;
  onSwapHand: (indexA: number, indexB: number) => void;
  onRotateHand: (direction: 'left' | 'right') => void;
  onFuseHandPair: (indexA: number, indexB: number) => boolean;
  onQuickFuse: () => boolean;
  onPickReward: (index: number) => void;
  onSkipReward: () => void;
  onOpenShop: () => void;
  onBuyShop: (index: number) => void;
  onCloseShop: () => void;
  onToggleBulletTime: () => void;
  onToggleMute: () => void;
}

export class GameHud {
  private selectedMode: GameMode = 'campaign';
  private selectedArchetype: ArchetypeId = 'barrage';
  private currentEngine: GameEngine | null = null;
  private lastMinimapSig = '';
  private lastPhase = '';
  private lastOverdrawCount = 0;
  private overdrawFlashUntil = 0;
  private activeTooltipUid: string | null = null;
  private activeTooltipBtn: HTMLButtonElement | null = null;
  private activeTooltipAnchored = false;
  private tooltipPositionedForUid: string | null = null;
  private dragSourceIdx: number | null = null;
  private cardDock = document.querySelector<HTMLElement>('.card-dock')!;
  private elArchetypeStrip!: HTMLElement;
  private elChamberBar!: HTMLElement;
  private elSynthStrip!: HTMLElement;
  private elSeqStatus!: HTMLElement;
  private elTooltip!: HTMLElement;
  private synthesisMode = false;
  private selectedSynthUid: string | null = null;
  private elMagBar!: HTMLElement;
  private elMagChamber!: HTMLElement;
  private elRecoilTrack!: HTMLElement;
  private elRecoilFill!: HTMLElement;
  private elRecoilLabel!: HTMLElement;
  private elReloadTrack!: HTMLElement;
  private elReloadFill!: HTMLElement;
  private elReloadLabel!: HTMLElement;

  private stripNodes: ArchetypeStripNodes | null = null;
  private chamberNodes!: ChamberStatusNodes;
  private synthNodes!: SynthStripNodes;
  private tooltipNodes!: TooltipNodes;

  private anchoredViews = new Map<string, AnchoredCardView>();
  private handViews = new Map<string, HandCardView>();
  private connectorViews = new Map<string, ConnectorView>();
  private lastAnchoredOrderSig = '';
  private lastHandStructSig = '';
  private lastSynthStructSig = '';
  private cachedPairUidSet = new Set<string>();

  private topCache = {
    modeText: '',
    archText: '',
    hpPct: -1,
    hpText: '',
    btPct: -1,
    btText: '',
    btPressed: '',
    energyText: '',
    goldText: '',
    verdictHidden: true,
    verdictText: '',
    archGaugeHidden: true,
    archGaugeText: '',
    archGaugeActive: false,
    lastShotHidden: true,
    lastShotText: '',
    shopHidden: true,
    roomLabel: '',
    perfText: '',
    summaryText: '',
    overdrawFlash: false,
    pileCountsText: ''
  };

  private magCache = {
    chamberText: '',
    finalRound: false,
    comboPulse: false,
    recoilPct: -1,
    recoilBand: '',
    reloadPct: -1,
    reloadActive: false,
    reloadSnapped: false,
    reloadLabel: ''
  };

  private elModeBadge = document.getElementById('hud-mode-badge')!;
  private elArchBadge = document.getElementById('hud-archetype-badge')!;
  private elHpTrack = document.getElementById('hp-bar-track')!;
  private elHpFill = document.getElementById('hp-bar-fill') as HTMLElement;
  private elHpText = document.getElementById('hp-text')!;
  private elBtTrack = document.getElementById('bt-bar-track')!;
  private elBtFill = document.getElementById('bt-bar-fill') as HTMLElement;
  private elBtText = document.getElementById('bt-text')!;
  private elEnergy = document.getElementById('energy-text')!;
  private elGold = document.getElementById('gold-text')!;
  private elVerdict = document.getElementById('verdict-badge') as HTMLElement;
  private elArchGauge: HTMLElement;
  private elLastShotBadge: HTMLElement;
  private elRoomLabel = document.getElementById('room-label')!;
  private elPerfBadge = document.getElementById('perf-badge')!;
  private elMinimap = document.getElementById('minimap-grid')!;
  private elRelicStrip = document.getElementById('relic-strip')!;
  private elAnchored = document.getElementById('anchored-slots')!;
  private elHand = document.getElementById('hand-slots')!;
  private elPileCounts = document.getElementById('pile-counts')!;
  private elSummary = document.getElementById('canvas-summary')!;
  private elLive = document.getElementById('game-status-live')!;

  private btnShop = document.getElementById('btn-shop') as HTMLButtonElement;
  private btnBt = document.getElementById('btn-bt-toggle') as HTMLButtonElement;
  private btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private btnMenu = document.getElementById('btn-menu') as HTMLButtonElement;

  private menuDialog = document.getElementById('menu-dialog') as HTMLDialogElement;
  private rewardDialog = document.getElementById('reward-dialog') as HTMLDialogElement;
  private shopDialog = document.getElementById('shop-dialog') as HTMLDialogElement;
  private endDialog = document.getElementById('end-dialog') as HTMLDialogElement;

  private metaProfile: MetaProfile;
  private careerTab: 'cards' | 'relics' | 'enemies' = 'cards';
  private runDiscoveredCards = new Set<string>();
  private runDiscoveredRelics = new Set<string>();
  private runDiscoveredEnemies = new Set<string>();
  private lastTrackedRunElapsed = -1;
  private btnCareer!: HTMLButtonElement;
  private btnEndCareer: HTMLButtonElement | null = null;
  private careerDialog!: HTMLDialogElement;
  private careerStatsEl!: HTMLElement;
  private careerBadgesEl!: HTMLElement;
  private careerCodexSummaryEl!: HTMLElement;
  private careerTabCardsBtn!: HTMLButtonElement;
  private careerTabRelicsBtn!: HTMLButtonElement;
  private careerTabEnemiesBtn!: HTMLButtonElement;
  private careerCodexGridEl!: HTMLElement;
  private btnCloseCareer!: HTMLButtonElement;

  private callbacks: HudCallbacks;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.metaProfile = loadMetaProfile();
    this.mountDynamicHudNodes();
    this.mountCareerCodexUi();
    this.elArchGauge = document.createElement('span');
    this.elArchGauge.id = 'archetype-gauge-badge';
    this.elArchGauge.className = 'pill pill-gauge';
    this.elArchGauge.hidden = true;
    this.elVerdict.insertAdjacentElement('afterend', this.elArchGauge);
    this.elLastShotBadge = document.createElement('span');
    this.elLastShotBadge.id = 'last-shot-badge';
    this.elLastShotBadge.className = 'pill pill-gauge is-active';
    this.elLastShotBadge.hidden = true;
    this.elArchGauge.insertAdjacentElement('afterend', this.elLastShotBadge);
    this.bindStaticEvents();
    this.renderArchetypeSelector();
  }

  private mountDynamicHudNodes(): void {
    this.elArchetypeStrip = document.createElement('div');
    this.elArchetypeStrip.id = 'archetype-status-strip';
    this.elArchetypeStrip.className = 'archetype-status-strip';
    this.elArchetypeStrip.setAttribute('aria-label', '流派实时状态');
    this.cardDock.prepend(this.elArchetypeStrip);

    this.elChamberBar = document.createElement('div');
    this.elChamberBar.id = 'chamber-control-bar';
    this.elChamberBar.className = 'chamber-control-bar';
    this.elChamberBar.setAttribute('aria-label', '弹夹序位操控');
    this.elChamberBar.innerHTML = `
      <div class="chamber-actions">
        <button type="button" class="chamber-btn" data-chamber-act="rot-left" title="滚轮上 / [">⟲ 左旋 [</button>
        <button type="button" class="chamber-btn" data-chamber-act="swap-01" title="R / Alt+1..7">⇄ 换位 R</button>
        <button type="button" class="chamber-btn chamber-btn-eject" data-chamber-act="eject-0" title="X / 中键卡牌">⏏ 退壳 X</button>
        <button type="button" class="chamber-btn" data-chamber-act="rot-right" title="滚轮下 / ]">右旋 ⟳ ]</button>
      </div>
      <div id="sequence-combo-status" class="sequence-combo-status"></div>
    `;
    this.elArchetypeStrip.insertAdjacentElement('afterend', this.elChamberBar);
    this.elSeqStatus = this.elChamberBar.querySelector<HTMLElement>('#sequence-combo-status')!;
    this.mountChamberStatusNodes();

    this.elSynthStrip = document.createElement('div');
    this.elSynthStrip.id = 'synthesis-preview-strip';
    this.elSynthStrip.className = 'synthesis-preview-strip';
    this.elSynthStrip.setAttribute('aria-label', '卡牌双模式合成预览');
    this.elChamberBar.insertAdjacentElement('afterend', this.elSynthStrip);
    this.mountSynthesisStripNodes();

    this.elChamberBar.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-chamber-act]');
      if (!target || this.isAnyModalOpen()) return;
      const act = target.dataset.chamberAct;
      if (act === 'rot-left') this.callbacks.onRotateHand('left');
      else if (act === 'rot-right') this.callbacks.onRotateHand('right');
      else if (act === 'swap-01') this.callbacks.onSwapHand(0, 1);
      else if (act === 'eject-0') this.callbacks.onDiscardHand(0);
    });

    this.elSynthStrip.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('button');
      if (!target || !this.currentEngine) return;
      if (target.id === 'btn-synth-toggle') {
        this.toggleSynthesisMode();
        this.syncCards(this.currentEngine);
      } else if (target.id === 'btn-synth-quick') {
        if (this.callbacks.onQuickFuse()) {
          this.synthesisMode = false;
          this.selectedSynthUid = null;
          this.lastSynthStructSig = '';
          this.syncCards(this.currentEngine);
          this.announce('快捷合成成功！锻造牌已加入手牌。');
        }
      }
    });

    this.elTooltip = document.createElement('div');
    this.elTooltip.id = 'card-tooltip';
    this.elTooltip.className = 'card-tooltip';
    this.elTooltip.setAttribute('role', 'tooltip');
    this.elTooltip.hidden = true;
    this.cardDock.appendChild(this.elTooltip);
    this.mountTooltipNodes();

    // Tactile Magazine Telemetry Strip (chamber status, recoil recovery gauge, reload bar)
    this.elMagBar = document.createElement('div');
    this.elMagBar.id = 'magazine-telemetry-bar';
    this.elMagBar.className = 'magazine-telemetry-bar';
    this.elMagBar.setAttribute('aria-label', '弹夹膛室、后座恢复与装填进度');
    this.elMagBar.innerHTML = `
      <span id="mag-chamber-pill" class="mag-chamber-pill">膛内 #1</span>
      <div class="mag-gauge" aria-label="后座恢复状态">
        <span class="mag-gauge-label">后座</span>
        <div id="mag-recoil-track" class="mag-bar-track" role="progressbar" aria-label="后座负荷" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div id="mag-recoil-fill" class="mag-recoil-fill" style="width:0%"></div>
        </div>
        <span id="mag-recoil-label" class="mag-gauge-state">稳定</span>
      </div>
      <div class="mag-gauge" aria-label="弹夹装填进度">
        <span class="mag-gauge-label">装填</span>
        <div id="mag-reload-track" class="mag-bar-track" role="progressbar" aria-label="装填进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
          <div id="mag-reload-fill" class="mag-reload-fill" style="width:100%"></div>
        </div>
        <span id="mag-reload-label" class="mag-gauge-state">就绪</span>
      </div>
    `;
    this.elHand.classList.add('magazine-strip');
    this.elHand.insertAdjacentElement('beforebegin', this.elMagBar);
    this.elMagChamber = this.elMagBar.querySelector('#mag-chamber-pill')!;
    this.elRecoilTrack = this.elMagBar.querySelector('#mag-recoil-track')!;
    this.elRecoilFill = this.elMagBar.querySelector('#mag-recoil-fill')!;
    this.elRecoilLabel = this.elMagBar.querySelector('#mag-recoil-label')!;
    this.elReloadTrack = this.elMagBar.querySelector('#mag-reload-track')!;
    this.elReloadFill = this.elMagBar.querySelector('#mag-reload-fill')!;
    this.elReloadLabel = this.elMagBar.querySelector('#mag-reload-label')!;

    this.bindDelegatedCardListeners();
  }

  private mountChamberStatusNodes(): void {
    const comboWrap = document.createElement('span');
    comboWrap.append('顺序连击 ');
    const elComboStrong = document.createElement('strong');
    elComboStrong.textContent = '0';
    comboWrap.appendChild(elComboStrong);

    const elTriggerBadge = document.createElement('span');
    elTriggerBadge.className = 'seq-badge';
    elTriggerBadge.hidden = true;

    const elEmpoweredBadge = document.createElement('span');
    elEmpoweredBadge.className = 'seq-badge seq-empowered';
    elEmpoweredBadge.hidden = true;

    const elDiscardWrap = document.createElement('span');
    elDiscardWrap.append('本房退壳 ');
    const elDiscardStrong = document.createElement('strong');
    elDiscardStrong.textContent = '0';
    elDiscardWrap.appendChild(elDiscardStrong);
    elDiscardWrap.hidden = true;

    const elSwapWrap = document.createElement('span');
    elSwapWrap.append('调膛蓄能 ');
    const elSwapStrong = document.createElement('strong');
    elSwapStrong.textContent = '0';
    elSwapWrap.appendChild(elSwapStrong);
    elSwapWrap.hidden = true;

    const elParityBadge = document.createElement('span');
    elParityBadge.className = 'seq-badge';
    elParityBadge.textContent = '奇偶翻倍';
    elParityBadge.hidden = true;

    this.elSeqStatus.append(
      comboWrap,
      elTriggerBadge,
      elEmpoweredBadge,
      elDiscardWrap,
      elSwapWrap,
      elParityBadge
    );

    this.chamberNodes = {
      elComboStrong,
      elTriggerBadge,
      elEmpoweredBadge,
      elDiscardWrap,
      elDiscardStrong,
      elSwapWrap,
      elSwapStrong,
      elParityBadge,
      comboLength: 0,
      triggerLabel: '',
      empoweredCharges: 0,
      roomDiscardCount: 0,
      swapRotateStacks: 0,
      parityActive: false
    };
  }

  private mountSynthesisStripNodes(): void {
    const controls = document.createElement('div');
    controls.className = 'synth-controls';

    const btnToggle = document.createElement('button');
    btnToggle.id = 'btn-synth-toggle';
    btnToggle.type = 'button';
    btnToggle.className = 'synth-btn';
    btnToggle.setAttribute('aria-pressed', 'false');
    btnToggle.textContent = '[C] 合成模式';

    const btnQuick = document.createElement('button');
    btnQuick.id = 'btn-synth-quick';
    btnQuick.type = 'button';
    btnQuick.className = 'synth-btn synth-btn-quick';
    btnQuick.disabled = true;
    btnQuick.textContent = '[V] 快捷合成';

    controls.append(btnToggle, btnQuick);

    const elPreview = document.createElement('div');
    elPreview.id = 'synth-preview-text';
    elPreview.className = 'synth-preview-text';

    const elPill = document.createElement('span');
    elPill.className = 'synth-mode-pill';
    elPill.hidden = true;

    const elLeadText = document.createTextNode('双模式合成：按 ');
    const elHighlightStrong = document.createElement('strong');
    elHighlightStrong.textContent = '[C]';
    const elMidText = document.createTextNode(' 选两张手牌锻造，或连续打出兼容牌触发自动合成');
    const elStats = document.createElement('span');
    elStats.className = 'synth-stats';
    elStats.hidden = true;

    elPreview.append(elPill, elLeadText, elHighlightStrong, elMidText, elStats);
    this.elSynthStrip.append(controls, elPreview);

    this.synthNodes = {
      btnToggle,
      btnQuick,
      elPreview,
      elPill,
      elLeadText,
      elHighlightStrong,
      elMidText,
      elStats,
      active: false,
      flashing: false,
      toggleText: '[C] 合成模式',
      quickText: '[V] 快捷合成',
      quickDisabled: true,
      previewKey: 'default'
    };
  }

  private mountTooltipNodes(): void {
    const head = document.createElement('div');
    head.className = 'tooltip-head';
    const elTitle = document.createElement('strong');
    elTitle.className = 'tooltip-title';
    const elPill = document.createElement('span');
    elPill.className = 'tooltip-pill';
    head.append(elTitle, elPill);

    const meta = document.createElement('div');
    meta.className = 'tooltip-meta';
    const elCost = document.createElement('span');
    const elStatus = document.createElement('span');
    const elReady = document.createElement('span');
    elReady.className = 'tooltip-ready';
    meta.append(elCost, elStatus, elReady);

    const elForgeWrap = document.createElement('div');
    elForgeWrap.className = 'tooltip-meta';
    elForgeWrap.hidden = true;
    const elForgeText = document.createElement('span');
    elForgeText.className = 'tooltip-ready';
    elForgeWrap.appendChild(elForgeText);

    const elTelemetryWrap = document.createElement('div');
    elTelemetryWrap.className = 'tooltip-telemetry';
    elTelemetryWrap.hidden = true;

    const elGrowthRow = document.createElement('div');
    elGrowthRow.className = 'tooltip-telemetry-row is-growth';
    elGrowthRow.hidden = true;
    const elGrowthLead = document.createTextNode('');
    const elGrowthStrong1 = document.createElement('strong');
    const elGrowthMid = document.createTextNode('');
    const elGrowthStrong2 = document.createElement('strong');
    const elGrowthTail = document.createTextNode('');
    elGrowthRow.append(elGrowthLead, elGrowthStrong1, elGrowthMid, elGrowthStrong2, elGrowthTail);

    const elSpendRow = document.createElement('div');
    elSpendRow.className = 'tooltip-telemetry-row is-spend';
    elSpendRow.hidden = true;
    const elSpendLead = document.createTextNode('');
    const elSpendStrong1 = document.createElement('strong');
    const elSpendMid = document.createTextNode('');
    const elSpendStrong2 = document.createElement('strong');
    const elSpendTail = document.createTextNode('');
    elSpendRow.append(elSpendLead, elSpendStrong1, elSpendMid, elSpendStrong2, elSpendTail);

    elTelemetryWrap.append(elGrowthRow, elSpendRow);

    const elBallisticsWrap = document.createElement('div');
    elBallisticsWrap.className = 'tooltip-ballistics';
    elBallisticsWrap.hidden = true;
    const elBallisticRole = document.createElement('span');
    elBallisticRole.className = 'ballistic-cue role';
    const elBallisticCaliber = document.createElement('span');
    elBallisticCaliber.className = 'ballistic-cue';
    const elBallisticRecoil = document.createElement('span');
    elBallisticRecoil.className = 'ballistic-cue';
    const elBallisticHeat = document.createElement('span');
    elBallisticHeat.className = 'ballistic-cue';
    const elBallisticCadence = document.createElement('span');
    elBallisticCadence.className = 'ballistic-cue';
    elBallisticsWrap.append(
      elBallisticRole,
      elBallisticCaliber,
      elBallisticRecoil,
      elBallisticHeat,
      elBallisticCadence
    );

    const elDesc = document.createElement('p');
    elDesc.className = 'tooltip-desc';

    this.elTooltip.append(head, meta, elForgeWrap, elTelemetryWrap, elBallisticsWrap, elDesc);

    this.tooltipNodes = {
      elTitle,
      elPill,
      elCost,
      elStatus,
      elReady,
      elForgeWrap,
      elForgeText,
      elTelemetryWrap,
      elGrowthRow,
      elGrowthLead,
      elGrowthStrong1,
      elGrowthMid,
      elGrowthStrong2,
      elGrowthTail,
      elSpendRow,
      elSpendLead,
      elSpendStrong1,
      elSpendMid,
      elSpendStrong2,
      elSpendTail,
      elBallisticsWrap,
      elBallisticRole,
      elBallisticCaliber,
      elBallisticRecoil,
      elBallisticHeat,
      elBallisticCadence,
      elDesc,
      titleText: '',
      pillText: '',
      costText: '',
      statusText: '',
      ready: true,
      forgeVisible: false,
      forgeText: '',
      telemetryVisible: false,
      growthVisible: false,
      growthKey: '',
      spendVisible: false,
      spendReady: false,
      spendKey: '',
      ballisticsVisible: false,
      ballisticsKey: '',
      descText: ''
    };
  }

  private bindDelegatedCardListeners(): void {
    const resolveCardForBtn = (
      btn: HTMLButtonElement,
      fromAnchored: boolean
    ): { engine: GameEngine; card: CardInstance; idx: number } | null => {
      const engine = this.currentEngine;
      if (!engine) return null;
      const uid = btn.dataset.cardUid;
      if (!uid) return null;
      const list = fromAnchored ? engine.deck.anchored : engine.deck.hand;
      const idx = list.findIndex((c) => c.uid === uid);
      if (idx < 0) return null;
      return { engine, card: list[idx], idx };
    };

    const bindTooltipDelegation = (container: HTMLElement, fromAnchored: boolean) => {
      container.addEventListener('mouseover', (ev) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
        if (!btn) return;
        if (this.activeTooltipBtn === btn && !this.elTooltip.hidden) return;
        const resolved = resolveCardForBtn(btn, fromAnchored);
        if (resolved) {
          this.showCardTooltip(btn, resolved.card, fromAnchored, resolved.engine);
        }
      });

      container.addEventListener('mouseout', (ev) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
        if (!btn) return;
        const related = (ev as MouseEvent).relatedTarget as Node | null;
        if (related && btn.contains(related)) return;
        if (document.activeElement !== btn) {
          this.hideCardTooltip();
        }
      });

      container.addEventListener('focusin', (ev) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
        if (!btn) return;
        const resolved = resolveCardForBtn(btn, fromAnchored);
        if (resolved) {
          this.showCardTooltip(btn, resolved.card, fromAnchored, resolved.engine);
        }
      });

      container.addEventListener('focusout', (ev) => {
        const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
        if (!btn) return;
        const related = (ev as FocusEvent).relatedTarget as Node | null;
        if (related && btn.contains(related)) return;
        this.hideCardTooltip();
      });

      container.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Escape') {
          this.hideCardTooltip();
        }
      });
    };

    // Anchored card slot delegation
    this.elAnchored.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      const resolved = resolveCardForBtn(btn, true);
      if (resolved && resolved.engine.canPlayCard(resolved.card, true)) {
        this.callbacks.onPlayAnchored(resolved.idx);
      }
    });
    bindTooltipDelegation(this.elAnchored, true);

    // Hand card slot delegation
    this.elHand.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      const resolved = resolveCardForBtn(btn, false);
      if (!resolved) return;
      if (this.synthesisMode) {
        this.handleSynthesisCardPick(resolved.engine, resolved.idx, resolved.card);
        this.syncCards(resolved.engine);
        return;
      }
      if (resolved.engine.canPlayCard(resolved.card, false)) {
        this.callbacks.onPlayHand(resolved.idx);
      }
    });

    this.elHand.addEventListener('dragstart', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      const idx = Number.parseInt(btn.dataset.handIndex ?? '', 10);
      if (!Number.isInteger(idx)) return;
      this.dragSourceIdx = idx;
      btn.classList.add('is-dragging');
      const dragEv = ev as DragEvent;
      if (dragEv.dataTransfer) {
        dragEv.dataTransfer.effectAllowed = 'move';
        dragEv.dataTransfer.setData('text/plain', String(idx));
      }
    });

    this.elHand.addEventListener('dragover', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      const idx = Number.parseInt(btn.dataset.handIndex ?? '', 10);
      if (this.dragSourceIdx === null || !Number.isInteger(idx) || this.dragSourceIdx === idx) return;
      ev.preventDefault();
      btn.classList.add('is-drop-target');
    });

    this.elHand.addEventListener('dragleave', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      const related = (ev as DragEvent).relatedTarget as Node | null;
      if (related && btn.contains(related)) return;
      btn.classList.remove('is-drop-target');
    });

    this.elHand.addEventListener('drop', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      ev.preventDefault();
      btn.classList.remove('is-drop-target');
      const idx = Number.parseInt(btn.dataset.handIndex ?? '', 10);
      const dragEv = ev as DragEvent;
      const fromIdx =
        this.dragSourceIdx ??
        Number.parseInt(dragEv.dataTransfer?.getData('text/plain') ?? '', 10);
      this.dragSourceIdx = null;
      if (Number.isInteger(fromIdx) && Number.isInteger(idx) && fromIdx !== idx) {
        this.callbacks.onReorderHand(fromIdx, idx);
      }
    });

    this.elHand.addEventListener('dragend', (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      this.dragSourceIdx = null;
      if (btn) {
        btn.classList.remove('is-dragging', 'is-drop-target');
      }
    });

    this.elHand.addEventListener('mousedown', (ev) => {
      if ((ev as MouseEvent).button !== 1) return;
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (btn) ev.preventDefault();
    });

    this.elHand.addEventListener('auxclick', (ev) => {
      if ((ev as MouseEvent).button !== 1) return;
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('.card-btn');
      if (!btn) return;
      ev.preventDefault();
      const resolved = resolveCardForBtn(btn, false);
      if (resolved && !this.isAnyModalOpen() && resolved.engine.phase === 'playing') {
        this.callbacks.onDiscardHand(resolved.idx);
      }
    });

    bindTooltipDelegation(this.elHand, false);

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', () => {
        this.tooltipPositionedForUid = null;
      });
    }
  }

  private bindStaticEvents(): void {
    this.btnShop.addEventListener('click', () => this.callbacks.onOpenShop());
    this.btnBt.addEventListener('click', () => this.callbacks.onToggleBulletTime());
    this.btnMute.addEventListener('click', () => this.callbacks.onToggleMute());
    this.btnMenu.addEventListener('click', () => this.openMenu());

    document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = btn.dataset.mode as GameMode;
        this.selectedMode = m;
        document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((b) => {
          const active = b.dataset.mode === m;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      });
    });

    document.getElementById('btn-start-run')!.addEventListener('click', () => {
      this.closeDialog(this.menuDialog);
      this.callbacks.onStartRun(this.selectedMode, this.selectedArchetype);
    });

    document.getElementById('btn-close-menu')!.addEventListener('click', () => {
      this.closeDialog(this.menuDialog);
    });

    document.getElementById('btn-skip-reward')!.addEventListener('click', () => {
      this.closeDialog(this.rewardDialog);
      this.callbacks.onSkipReward();
    });

    document.getElementById('btn-close-shop')!.addEventListener('click', () => {
      this.closeDialog(this.shopDialog);
      this.callbacks.onCloseShop();
    });

    document.getElementById('btn-end-endless')!.addEventListener('click', () => {
      this.closeDialog(this.endDialog);
      this.selectedMode = 'endless';
      this.callbacks.onStartRun('endless', this.selectedArchetype);
    });

    document.getElementById('btn-end-retry')!.addEventListener('click', () => {
      this.closeDialog(this.endDialog);
      this.callbacks.onStartRun(this.selectedMode, this.selectedArchetype);
    });

    document.getElementById('btn-end-menu')!.addEventListener('click', () => {
      this.closeDialog(this.endDialog);
      this.openMenu();
    });

    // Clear returnValue on dialog close per Modern Web Guidance
    for (const dlg of [
      this.menuDialog,
      this.rewardDialog,
      this.shopDialog,
      this.endDialog,
      this.careerDialog
    ]) {
      dlg.addEventListener('close', () => {
        dlg.returnValue = '';
      });
    }

    this.btnCareer.addEventListener('click', () => this.openCareerCodex());
    if (this.btnEndCareer) {
      this.btnEndCareer.addEventListener('click', () => this.openCareerCodex());
    }
    this.btnCloseCareer.addEventListener('click', () => this.closeCareerCodex());
    this.careerTabCardsBtn.addEventListener('click', () => {
      this.careerTab = 'cards';
      this.renderCareerCodex();
    });
    this.careerTabRelicsBtn.addEventListener('click', () => {
      this.careerTab = 'relics';
      this.renderCareerCodex();
    });
    this.careerTabEnemiesBtn.addEventListener('click', () => {
      this.careerTab = 'enemies';
      this.renderCareerCodex();
    });
  }

  private mountCareerCodexUi(): void {
    this.btnCareer = document.createElement('button');
    this.btnCareer.id = 'btn-career-codex';
    this.btnCareer.type = 'button';
    this.btnCareer.className = 'btn';
    this.btnCareer.textContent = '生涯 / 图鉴';
    this.btnMenu.insertAdjacentElement('beforebegin', this.btnCareer);

    const endFooter = this.endDialog.querySelector('.modal-footer');
    if (endFooter) {
      this.btnEndCareer = document.createElement('button');
      this.btnEndCareer.id = 'btn-end-career';
      this.btnEndCareer.type = 'button';
      this.btnEndCareer.className = 'btn';
      this.btnEndCareer.textContent = '生涯 / 图鉴';
      endFooter.appendChild(this.btnEndCareer);
    }

    this.careerDialog = document.createElement('dialog');
    this.careerDialog.id = 'career-codex-dialog';
    this.careerDialog.className = 'modal-dialog career-codex-dialog';
    this.careerDialog.setAttribute('aria-labelledby', 'career-codex-title');

    const body = document.createElement('div');
    body.className = 'modal-body';

    const title = document.createElement('h2');
    title.id = 'career-codex-title';
    title.textContent = '生涯档案 & 图鉴收集';
    body.appendChild(title);

    const lead = document.createElement('p');
    lead.className = 'modal-lead';
    lead.textContent = '自动保存最高永恒爬塔层数、流派通关徽章与全量卡牌/遗物/敌人图鉴进度。';
    body.appendChild(lead);

    this.careerStatsEl = document.createElement('dl');
    this.careerStatsEl.id = 'career-stats-grid';
    this.careerStatsEl.className = 'stats-grid career-stats-grid';
    body.appendChild(this.careerStatsEl);

    const badgesTitle = document.createElement('h3');
    badgesTitle.className = 'career-section-title';
    badgesTitle.textContent = '流派通关徽章';
    body.appendChild(badgesTitle);

    this.careerBadgesEl = document.createElement('div');
    this.careerBadgesEl.id = 'career-archetype-badges';
    this.careerBadgesEl.className = 'career-badges-grid';
    body.appendChild(this.careerBadgesEl);

    const codexHeader = document.createElement('div');
    codexHeader.className = 'career-codex-header';

    this.careerCodexSummaryEl = document.createElement('span');
    this.careerCodexSummaryEl.id = 'career-codex-summary';
    this.careerCodexSummaryEl.className = 'career-codex-summary';
    codexHeader.appendChild(this.careerCodexSummaryEl);

    const tabs = document.createElement('div');
    tabs.className = 'career-codex-tabs';
    tabs.setAttribute('role', 'tablist');

    this.careerTabCardsBtn = document.createElement('button');
    this.careerTabCardsBtn.id = 'career-tab-cards';
    this.careerTabCardsBtn.type = 'button';
    this.careerTabCardsBtn.className = 'btn career-tab-btn active';
    this.careerTabCardsBtn.setAttribute('role', 'tab');
    tabs.appendChild(this.careerTabCardsBtn);

    this.careerTabRelicsBtn = document.createElement('button');
    this.careerTabRelicsBtn.id = 'career-tab-relics';
    this.careerTabRelicsBtn.type = 'button';
    this.careerTabRelicsBtn.className = 'btn career-tab-btn';
    this.careerTabRelicsBtn.setAttribute('role', 'tab');
    tabs.appendChild(this.careerTabRelicsBtn);

    this.careerTabEnemiesBtn = document.createElement('button');
    this.careerTabEnemiesBtn.id = 'career-tab-enemies';
    this.careerTabEnemiesBtn.type = 'button';
    this.careerTabEnemiesBtn.className = 'btn career-tab-btn';
    this.careerTabEnemiesBtn.setAttribute('role', 'tab');
    tabs.appendChild(this.careerTabEnemiesBtn);

    codexHeader.appendChild(tabs);
    body.appendChild(codexHeader);

    this.careerCodexGridEl = document.createElement('div');
    this.careerCodexGridEl.id = 'career-codex-grid';
    this.careerCodexGridEl.className = 'career-codex-grid';
    body.appendChild(this.careerCodexGridEl);

    const footer = document.createElement('div');
    footer.className = 'modal-footer';
    this.btnCloseCareer = document.createElement('button');
    this.btnCloseCareer.id = 'btn-close-career';
    this.btnCloseCareer.type = 'button';
    this.btnCloseCareer.className = 'btn btn-primary';
    this.btnCloseCareer.textContent = '关闭档案';
    footer.appendChild(this.btnCloseCareer);
    body.appendChild(footer);

    this.careerDialog.appendChild(body);
    document.body.appendChild(this.careerDialog);
  }

  public getMetaProfile(): MetaProfile {
    return this.metaProfile;
  }

  public openCareerCodex(): void {
    this.renderCareerCodex();
    if (!this.careerDialog.open) {
      this.careerDialog.showModal();
    }
  }

  public closeCareerCodex(): void {
    this.closeDialog(this.careerDialog);
  }

  private collectRunDiscoveries(engine: GameEngine): void {
    if (engine.stats.elapsedSec < this.lastTrackedRunElapsed) {
      this.runDiscoveredCards.clear();
      this.runDiscoveredRelics.clear();
      this.runDiscoveredEnemies.clear();
    }
    this.lastTrackedRunElapsed = engine.stats.elapsedSec;

    const deck = engine.deck;
    if (deck) {
      for (let i = 0; i < deck.anchored.length; i++) {
        this.runDiscoveredCards.add(deck.anchored[i].defId);
      }
      for (let i = 0; i < deck.hand.length; i++) {
        this.runDiscoveredCards.add(deck.hand[i].defId);
      }
      for (let i = 0; i < deck.drawPile.length; i++) {
        this.runDiscoveredCards.add(deck.drawPile[i].defId);
      }
      for (let i = 0; i < deck.discardPile.length; i++) {
        this.runDiscoveredCards.add(deck.discardPile[i].defId);
      }
    }

    const relics = engine.player.relics;
    for (let i = 0; i < relics.length; i++) {
      this.runDiscoveredRelics.add(relics[i].id);
    }

    const enemies = engine.enemies;
    for (let i = 0; i < enemies.length; i++) {
      this.runDiscoveredEnemies.add(enemies[i].defId);
    }
  }

  private renderCareerCodex(): void {
    const viewProfile = mergeCodexDiscoveries(this.metaProfile, {
      cards: this.runDiscoveredCards,
      relics: this.runDiscoveredRelics,
      enemies: this.runDiscoveredEnemies
    });
    const progress = computeCodexProgress(viewProfile);

    this.careerStatsEl.innerHTML = `
      <div><dt>最高永恒层数</dt><dd>${viewProfile.highestEndlessFloor > 0 ? `${viewProfile.highestEndlessFloor}F` : '未挑战'}</dd></div>
      <div><dt>总出征 / 通关</dt><dd>${viewProfile.totalRuns} / ${viewProfile.totalVictories}</dd></div>
      <div><dt>累计击杀</dt><dd>${viewProfile.totalKills}</dd></div>
      <div><dt>最高单发伤害</dt><dd>${formatBigNumber(viewProfile.highestSingleHit)}</dd></div>
      <div><dt>累计清空房间</dt><dd>${viewProfile.totalRoomsCleared}</dd></div>
      <div><dt>图鉴总收集度</dt><dd>${progress.overallDiscovered}/${progress.overallTotal} (${progress.overallPercent}%)</dd></div>
    `;

    this.careerBadgesEl.innerHTML = ARCHETYPE_LIST.map((arch) => {
      const clears = viewProfile.archetypeClears[arch.id] ?? 0;
      const unlocked = clears > 0;
      return `
        <div class="career-badge-card${unlocked ? ' is-unlocked' : ''}">
          <strong>${arch.name}</strong>
          <span class="career-badge-status">${unlocked ? `✦ 已通关 ×${clears}` : '未通关'}</span>
        </div>
      `;
    }).join('');

    this.careerCodexSummaryEl.textContent = `图鉴进度：卡牌 ${progress.cardsDiscovered}/${progress.cardsTotal} · 遗物 ${progress.relicsDiscovered}/${progress.relicsTotal} · 敌人 ${progress.enemiesDiscovered}/${progress.enemiesTotal}（Boss ${progress.bossesDiscovered}/${progress.bossesTotal}）`;

    this.careerTabCardsBtn.textContent = `卡牌 (${progress.cardsDiscovered}/${progress.cardsTotal})`;
    this.careerTabRelicsBtn.textContent = `遗物 (${progress.relicsDiscovered}/${progress.relicsTotal})`;
    this.careerTabEnemiesBtn.textContent = `敌人 (${progress.enemiesDiscovered}/${progress.enemiesTotal})`;

    this.careerTabCardsBtn.classList.toggle('active', this.careerTab === 'cards');
    this.careerTabRelicsBtn.classList.toggle('active', this.careerTab === 'relics');
    this.careerTabEnemiesBtn.classList.toggle('active', this.careerTab === 'enemies');
    this.careerTabCardsBtn.setAttribute('aria-selected', String(this.careerTab === 'cards'));
    this.careerTabRelicsBtn.setAttribute('aria-selected', String(this.careerTab === 'relics'));
    this.careerTabEnemiesBtn.setAttribute('aria-selected', String(this.careerTab === 'enemies'));

    if (this.careerTab === 'cards') {
      const seen = new Set(viewProfile.codex.cards);
      this.careerCodexGridEl.innerHTML = CARDS.map((card) => {
        const discovered = seen.has(card.id);
        return `
          <div class="codex-entry${discovered ? ' is-discovered' : ' is-locked'}">
            <strong>${discovered ? card.name : '???'}</strong>
            <span class="codex-entry-meta">${CARD_CATEGORY_LABELS[card.category] ?? card.category} · ${card.rarity}</span>
            <span class="codex-entry-desc">${discovered ? card.description : '尚未在实战中获得或打出'}</span>
          </div>
        `;
      }).join('');
    } else if (this.careerTab === 'relics') {
      const seen = new Set(viewProfile.codex.relics);
      this.careerCodexGridEl.innerHTML = RELICS.map((relic) => {
        const discovered = seen.has(relic.id);
        const archLabel =
          relic.archetype === 'universal' ? '通用' : ARCHETYPES[relic.archetype].name;
        return `
          <div class="codex-entry${discovered ? ' is-discovered' : ' is-locked'}">
            <strong>${discovered ? relic.name : '???'}</strong>
            <span class="codex-entry-meta">${relic.overlimit ? '超限法则' : '遗物'} · ${archLabel}</span>
            <span class="codex-entry-desc">${discovered ? relic.description : '尚未在实战中收集'}</span>
          </div>
        `;
      }).join('');
    } else {
      const seen = new Set(viewProfile.codex.enemies);
      this.careerCodexGridEl.innerHTML = ENEMIES.map((enemy) => {
        const discovered = seen.has(enemy.id);
        const roleLabel =
          enemy.role === 'boss'
            ? 'BOSS'
            : enemy.role === 'elite'
              ? '精英'
              : '常规';
        return `
          <div class="codex-entry${discovered ? ' is-discovered' : ' is-locked'}">
            <strong>${discovered ? enemy.name : '???'}</strong>
            <span class="codex-entry-meta">${roleLabel} · 第 ${enemy.chapterMin} 章起</span>
            <span class="codex-entry-desc">${discovered ? `HP ${enemy.hp} · 速度 ${enemy.speed}` : '尚未遭遇该敌方单位'}</span>
          </div>
        `;
      }).join('');
    }
  }

  private renderArchetypeSelector(): void {
    const container = document.getElementById('archetype-grid')!;
    container.innerHTML = '';
    for (const arch of ARCHETYPE_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `arch-card${arch.id === this.selectedArchetype ? ' active' : ''}`;
      btn.dataset.arch = arch.id;
      btn.innerHTML = `
        <strong>${arch.name}</strong>
        <span class="arch-mode">${arch.playModeLabel}</span>
        <span class="arch-desc">${arch.summary}</span>
      `;
      btn.addEventListener('click', () => {
        this.selectedArchetype = arch.id;
        this.renderArchetypeSelector();
      });
      container.appendChild(btn);
    }
  }

  public openMenu(): void {
    if (!this.menuDialog.open) {
      this.menuDialog.showModal();
    }
  }

  public closeMenu(): void {
    this.closeDialog(this.menuDialog);
  }

  private closeDialog(dlg: HTMLDialogElement): void {
    if (dlg.open) dlg.close();
  }

  public isAnyModalOpen(): boolean {
    return (
      this.menuDialog.open ||
      this.rewardDialog.open ||
      this.shopDialog.open ||
      this.endDialog.open ||
      this.careerDialog.open
    );
  }

  public setMutedVisual(muted: boolean): void {
    this.btnMute.setAttribute('aria-pressed', String(muted));
    this.btnMute.textContent = muted ? '音效: 关' : '音效: 开';
  }

  public announce(msg: string): void {
    this.elLive.textContent = msg;
  }

  public sync(engine: GameEngine): void {
    this.currentEngine = engine;
    this.collectRunDiscoveries(engine);
    const p = engine.player;
    const arch = ARCHETYPES[p.archetype];
    const maxBt = engine.getMaxBulletTime();
    const tc = this.topCache;

    const activeLaw = engine.activeLawMod ?? engine.activeBattlefieldLaw;
    const modeText =
      engine.mode === 'endless'
        ? `永恒爬塔 · 第 ${engine.endlessFloor} 层`
        : activeLaw
          ? `${engine.chapter.name} · ${activeLaw.name}`
          : `${engine.chapter.name}`;
    if (modeText !== tc.modeText) {
      tc.modeText = modeText;
      this.elModeBadge.textContent = modeText;
    }

    const archText = `${arch.name}`;
    if (archText !== tc.archText) {
      tc.archText = archText;
      this.elArchBadge.textContent = archText;
    }

    const hpRound = Math.round(p.hp);
    const maxHpRound = Math.round(p.maxHp);
    const hpPct = Math.max(0, Math.min(100, Math.round((p.hp / Math.max(1, p.maxHp)) * 100)));
    if (hpPct !== tc.hpPct) {
      tc.hpPct = hpPct;
      this.elHpFill.style.width = `${hpPct}%`;
      this.elHpTrack.setAttribute('aria-valuenow', String(hpPct));
    }
    const hpText =
      p.shield > 0
        ? `${hpRound}/${maxHpRound} (+${Math.round(p.shield)})`
        : `${hpRound}/${maxHpRound}`;
    if (hpText !== tc.hpText) {
      tc.hpText = hpText;
      this.elHpText.textContent = hpText;
    }

    const btPct = Math.max(0, Math.min(100, Math.round((p.bulletTime / Math.max(1, maxBt)) * 100)));
    if (btPct !== tc.btPct) {
      tc.btPct = btPct;
      this.elBtFill.style.width = `${btPct}%`;
      this.elBtTrack.setAttribute('aria-valuenow', String(btPct));
    }
    const btText = `${Math.round(p.bulletTime)}`;
    if (btText !== tc.btText) {
      tc.btText = btText;
      this.elBtText.textContent = btText;
    }

    const btPressed = String(p.bulletTimeActive);
    if (btPressed !== tc.btPressed) {
      tc.btPressed = btPressed;
      this.btnBt.setAttribute('aria-pressed', btPressed);
    }

    const energyText = `能量 ${Math.floor(p.energy)}/${p.maxEnergy}`;
    if (energyText !== tc.energyText) {
      tc.energyText = energyText;
      this.elEnergy.textContent = energyText;
    }

    const goldText = `金币 ${p.gold}`;
    if (goldText !== tc.goldText) {
      tc.goldText = goldText;
      this.elGold.textContent = goldText;
    }

    const verdictHidden = p.verdictStacks <= 0;
    if (verdictHidden !== tc.verdictHidden) {
      tc.verdictHidden = verdictHidden;
      this.elVerdict.hidden = verdictHidden;
    }
    if (!verdictHidden) {
      const verdictText =
        p.perfectBulletTimeTimer > 0
          ? `⚡极限裁决 ${p.verdictStacks}层`
          : `裁决 ${p.verdictStacks}层`;
      if (verdictText !== tc.verdictText) {
        tc.verdictText = verdictText;
        this.elVerdict.textContent = verdictText;
      }
    }

    // Lean telemetry accessor: single getStats(), zero deck spreads, single projectile pass
    const telemetry = engine.getHudTelemetry();

    let archGaugeHidden = true;
    let archGaugeText = '';
    let archGaugeActive = false;
    if (p.archetype === 'barrage') {
      archGaugeHidden = false;
      archGaugeText =
        telemetry.maxProjectileResonance > 0
          ? `弹道共振 Lv.${telemetry.maxProjectileResonance}`
          : '弹道共振 就绪';
      archGaugeActive = telemetry.maxProjectileResonance > 0;
    } else if (p.archetype === 'cascade') {
      archGaugeHidden = false;
      archGaugeText = `衍生连击 ${telemetry.cascadeStreak}/10`;
      archGaugeActive = telemetry.cascadeStreak >= 3;
    } else if (p.archetype === 'swarm') {
      archGaugeHidden = false;
      const focusTag = telemetry.swarmFocusActive ? '集火锁定' : '蜂群待命';
      archGaugeText =
        telemetry.swarmLinkCount > 0
          ? `${focusTag} · 光束×${telemetry.swarmLinkCount}`
          : focusTag;
      archGaugeActive = telemetry.swarmFocusActive || telemetry.swarmLinkCount > 0;
    } else if (p.archetype === 'verdict') {
      archGaugeHidden = false;
      archGaugeText = telemetry.perfectBulletTimeActive
        ? '极限时停 触发!'
        : telemetry.verdictExecutePreview > 0
          ? `拔刀预估 ${formatBigNumber(telemetry.verdictExecutePreview)}`
          : '贴弹慢放 蓄印';
      archGaugeActive = telemetry.perfectBulletTimeActive;
    }
    if (archGaugeHidden !== tc.archGaugeHidden) {
      tc.archGaugeHidden = archGaugeHidden;
      this.elArchGauge.hidden = archGaugeHidden;
    }
    if (!archGaugeHidden) {
      if (archGaugeText !== tc.archGaugeText) {
        tc.archGaugeText = archGaugeText;
        this.elArchGauge.textContent = archGaugeText;
      }
      if (archGaugeActive !== tc.archGaugeActive) {
        tc.archGaugeActive = archGaugeActive;
        this.elArchGauge.classList.toggle('is-active', archGaugeActive);
      }
    }

    const lastShotHidden = telemetry.lastShotStreak <= 0;
    if (lastShotHidden !== tc.lastShotHidden) {
      tc.lastShotHidden = lastShotHidden;
      this.elLastShotBadge.hidden = lastShotHidden;
    }
    if (!lastShotHidden) {
      const lastShotText = `末发连击 ×${telemetry.lastShotStreak}`;
      if (lastShotText !== tc.lastShotText) {
        tc.lastShotText = lastShotText;
        this.elLastShotBadge.textContent = lastShotText;
      }
    }

    const shopHidden = engine.currentRoom.type !== 'shop' || engine.phase !== 'playing';
    if (shopHidden !== tc.shopHidden) {
      tc.shopHidden = shopHidden;
      this.btnShop.hidden = shopHidden;
    }

    const roomLabel = ROOM_NAMES[engine.currentRoom.type] ?? engine.currentRoom.type;
    if (roomLabel !== tc.roomLabel) {
      tc.roomLabel = roomLabel;
      this.elRoomLabel.textContent = roomLabel;
    }

    const condensed = telemetry.condensedProjectiles;
    const perfText =
      condensed > 0
        ? `弹幕 ${engine.projectiles.activeCount} (聚合 ${condensed})`
        : `弹幕 ${engine.projectiles.activeCount}`;
    if (perfText !== tc.perfText) {
      tc.perfText = perfText;
      this.elPerfBadge.textContent = perfText;
    }

    const summaryText = `${modeText}，${roomLabel}，剩余敌人 ${engine.enemies.length}，生命 ${hpRound}。`;
    if (summaryText !== tc.summaryText) {
      tc.summaryText = summaryText;
      this.elSummary.textContent = summaryText;
    }

    this.syncMinimap(engine);
    this.syncOverdrawFlash(telemetry.cardsOverdrawn, telemetry.overdrawFlashActive);
    this.syncArchetypeStrip(engine, telemetry);
    this.syncMagazineTelemetry(engine);
    this.syncChamberBar(engine);
    this.syncCards(engine);
    this.syncModals(engine);
    if (this.isAnyModalOpen() || engine.phase !== 'playing') {
      this.hideCardTooltip();
    }
  }

  public isSynthesisModeActive(): boolean {
    return this.synthesisMode;
  }

  public toggleSynthesisMode(): void {
    this.synthesisMode = !this.synthesisMode;
    this.selectedSynthUid = null;
    this.lastSynthStructSig = '';
  }

  public clearSynthesisMode(): void {
    if (!this.synthesisMode && !this.selectedSynthUid) return;
    this.synthesisMode = false;
    this.selectedSynthUid = null;
    this.lastSynthStructSig = '';
  }

  public handleSynthesisDigit(engine: GameEngine, idx: number): boolean {
    if (!this.synthesisMode) return false;
    const card = engine.deck.hand[idx];
    if (!card) return true;
    this.handleSynthesisCardPick(engine, idx, card);
    return true;
  }

  private handleSynthesisCardPick(
    engine: GameEngine,
    idx: number,
    card: CardInstance
  ): void {
    if (this.selectedSynthUid === card.uid) {
      this.selectedSynthUid = null;
      this.lastSynthStructSig = '';
      return;
    }
    if (this.selectedSynthUid) {
      const selIdx = engine.deck.hand.findIndex((c) => c.uid === this.selectedSynthUid);
      if (selIdx >= 0 && selIdx !== idx && engine.previewSynthesis(selIdx, idx)) {
        const ok = this.callbacks.onFuseHandPair(selIdx, idx);
        if (ok) {
          this.synthesisMode = false;
          this.selectedSynthUid = null;
          this.lastSynthStructSig = '';
          this.announce('手牌合成成功！锻造牌已加入手牌。');
        }
        return;
      }
    }
    this.selectedSynthUid = card.uid;
    this.lastSynthStructSig = '';
  }

  private syncOverdrawFlash(cardsOverdrawn: number, flashActive: boolean): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (cardsOverdrawn < this.lastOverdrawCount) {
      this.lastOverdrawCount = cardsOverdrawn;
      this.overdrawFlashUntil = 0;
    } else if (cardsOverdrawn > this.lastOverdrawCount) {
      this.lastOverdrawCount = cardsOverdrawn;
      this.overdrawFlashUntil = now + 450;
    }
    const showFlash = flashActive || now < this.overdrawFlashUntil;
    if (showFlash !== this.topCache.overdrawFlash) {
      this.topCache.overdrawFlash = showFlash;
      this.cardDock.classList.toggle('overdraw-flash', showFlash);
    }
  }

  private mountArchetypeStripFor(archetype: ArchetypeId): ArchetypeStripNodes {
    const arch = ARCHETYPES[archetype];
    while (this.elArchetypeStrip.firstChild) {
      this.elArchetypeStrip.firstChild.remove();
    }

    const title = document.createElement('span');
    title.className = 'strip-title';
    title.style.color = arch.accentColor;
    title.textContent =
      archetype === 'barrage'
        ? `${arch.name} · 弹夹膛位顺序`
        : `${arch.name} · ${arch.playModeLabel}`;
    this.elArchetypeStrip.appendChild(title);

    const nodes: Partial<ArchetypeStripNodes> = { archetype };

    if (archetype === 'barrage') {
      const heatWrap = document.createElement('span');
      heatWrap.className = 'strip-metric strip-bar-wrap';
      heatWrap.append('枪管热量 ');
      const elHeatStrong = document.createElement('strong');
      elHeatStrong.textContent = '枪管凉爽';
      const track = document.createElement('span');
      track.className = 'strip-bar-track';
      track.setAttribute('aria-hidden', 'true');
      const elHeatFill = document.createElement('span');
      elHeatFill.className = 'strip-bar-fill heat-bar-fill';
      elHeatFill.style.width = '0%';
      track.appendChild(elHeatFill);
      heatWrap.append(elHeatStrong, track);

      const elComboWrap = document.createElement('span');
      elComboWrap.className = 'strip-metric';
      elComboWrap.append('弹夹连段 ');
      const elComboStrong = document.createElement('strong');
      elComboStrong.textContent = '待起手';
      elComboWrap.appendChild(elComboStrong);

      const hint = document.createElement('span');
      hint.className = 'strip-metric';
      hint.append('拖拽手牌或按 ');
      const hintKey = document.createElement('strong');
      hintKey.textContent = 'Z / R';
      hint.append(hintKey, ' 调序');

      this.elArchetypeStrip.append(heatWrap, elComboWrap, hint);
      nodes.elHeatStrong = elHeatStrong;
      nodes.elHeatFill = elHeatFill;
      nodes.elComboWrap = elComboWrap;
      nodes.elComboStrong = elComboStrong;
    } else if (archetype === 'cascade') {
      const comboWrap = document.createElement('span');
      comboWrap.className = 'strip-metric';
      comboWrap.append('连击 ');
      const elCascadeCombo = document.createElement('strong');
      elCascadeCombo.textContent = '0';
      comboWrap.appendChild(elCascadeCombo);

      const ephWrap = document.createElement('span');
      ephWrap.className = 'strip-metric';
      ephWrap.append('手中临时牌 ');
      const elCascadeEph = document.createElement('strong');
      elCascadeEph.textContent = '0';
      ephWrap.append(elCascadeEph, ' 张');

      const genWrap = document.createElement('span');
      genWrap.className = 'strip-metric';
      genWrap.append('累计衍生 ');
      const elCascadeGen = document.createElement('strong');
      elCascadeGen.textContent = '0';
      genWrap.appendChild(elCascadeGen);

      this.elArchetypeStrip.append(comboWrap, ephWrap, genWrap);
      nodes.elCascadeCombo = elCascadeCombo;
      nodes.elCascadeEph = elCascadeEph;
      nodes.elCascadeGen = elCascadeGen;
    } else if (archetype === 'swarm') {
      const capWrap = document.createElement('span');
      capWrap.className = 'strip-metric strip-bar-wrap';
      capWrap.append('召唤上限 ');
      const elSwarmCapStrong = document.createElement('strong');
      elSwarmCapStrong.textContent = '0/1';
      const track = document.createElement('span');
      track.className = 'strip-bar-track';
      track.setAttribute('aria-hidden', 'true');
      const elSwarmCapFill = document.createElement('span');
      elSwarmCapFill.className = 'strip-bar-fill';
      elSwarmCapFill.style.width = '0%';
      track.appendChild(elSwarmCapFill);
      capWrap.append(elSwarmCapStrong, track);

      const comboWrap = document.createElement('span');
      comboWrap.className = 'strip-metric';
      comboWrap.append('连击 ');
      const elSwarmCombo = document.createElement('strong');
      elSwarmCombo.textContent = '0';
      comboWrap.appendChild(elSwarmCombo);

      this.elArchetypeStrip.append(capWrap, comboWrap);
      nodes.elSwarmCapStrong = elSwarmCapStrong;
      nodes.elSwarmCapFill = elSwarmCapFill;
      nodes.elSwarmCombo = elSwarmCombo;
    } else {
      const stacksWrap = document.createElement('span');
      stacksWrap.className = 'strip-metric';
      stacksWrap.append('裁决印 ');
      const elVerdictStacks = document.createElement('strong');
      elVerdictStacks.textContent = '0';
      stacksWrap.append(elVerdictStacks, ' 层');

      const elVerdictPreviewWrap = document.createElement('span');
      elVerdictPreviewWrap.className = 'strip-metric';
      elVerdictPreviewWrap.append('拔刀斩预估 ');
      const elVerdictPreviewStrong = document.createElement('strong');
      elVerdictPreviewStrong.textContent = '0';
      const elVerdictPreviewTail = document.createTextNode('');
      elVerdictPreviewWrap.append(elVerdictPreviewStrong, elVerdictPreviewTail);

      const comboWrap = document.createElement('span');
      comboWrap.className = 'strip-metric';
      comboWrap.append('连击 ');
      const elVerdictCombo = document.createElement('strong');
      elVerdictCombo.textContent = '0';
      comboWrap.appendChild(elVerdictCombo);

      this.elArchetypeStrip.append(stacksWrap, elVerdictPreviewWrap, comboWrap);
      nodes.elVerdictStacks = elVerdictStacks;
      nodes.elVerdictPreviewWrap = elVerdictPreviewWrap;
      nodes.elVerdictPreviewStrong = elVerdictPreviewStrong;
      nodes.elVerdictPreviewTail = elVerdictPreviewTail;
      nodes.elVerdictCombo = elVerdictCombo;
    }

    // Shared overdraw metric
    const elOverdrawWrap = document.createElement('span');
    elOverdrawWrap.id = 'hud-overdraw-metric';
    elOverdrawWrap.className = 'strip-metric strip-overdraw';
    elOverdrawWrap.append('爆牌 ');
    const elOverdrawStrong = document.createElement('strong');
    elOverdrawStrong.textContent = '0';
    elOverdrawWrap.appendChild(elOverdrawStrong);

    // Shared contextual telemetry pills (hidden until active)
    const elWeaponPill = document.createElement('span');
    elWeaponPill.id = 'hud-weapon-stance-pill';
    elWeaponPill.className = 'strip-metric strip-pill strip-pill-weapon';
    elWeaponPill.hidden = true;
    elWeaponPill.append('姿态 ');
    const elWeaponStrong = document.createElement('strong');
    const elWeaponTail = document.createTextNode('');
    elWeaponPill.append(elWeaponStrong, elWeaponTail);

    const elGraveyardPill = document.createElement('span');
    elGraveyardPill.id = 'hud-graveyard-pill';
    elGraveyardPill.className = 'strip-metric strip-pill strip-pill-graveyard';
    elGraveyardPill.hidden = true;
    elGraveyardPill.append('召唤墓地 ');
    const elGraveyardStrong = document.createElement('strong');
    elGraveyardPill.appendChild(elGraveyardStrong);

    const elRearCritPill = document.createElement('span');
    elRearCritPill.id = 'hud-rear-crit-pill';
    elRearCritPill.className = 'strip-metric strip-pill strip-pill-backstab';
    elRearCritPill.hidden = true;
    elRearCritPill.append('背刺必暴 ');
    const rearCritStrong = document.createElement('strong');
    rearCritStrong.textContent = '就绪';
    elRearCritPill.appendChild(rearCritStrong);

    const elGrowthPill = document.createElement('span');
    elGrowthPill.id = 'hud-growth-pill';
    elGrowthPill.className = 'strip-metric strip-pill strip-pill-growth';
    elGrowthPill.hidden = true;
    elGrowthPill.append('成长 ');
    const elGrowthStrong = document.createElement('strong');
    const elGrowthTail = document.createTextNode('');
    elGrowthPill.append(elGrowthStrong, elGrowthTail);

    const elSpendPill = document.createElement('span');
    elSpendPill.id = 'hud-spend-points-pill';
    elSpendPill.className = 'strip-metric strip-pill strip-pill-spend';
    elSpendPill.hidden = true;
    elSpendPill.append('耗点就绪 ');
    const elSpendStrong = document.createElement('strong');
    const elSpendTail = document.createTextNode('');
    elSpendPill.append(elSpendStrong, elSpendTail);

    this.elArchetypeStrip.append(
      elOverdrawWrap,
      elWeaponPill,
      elGraveyardPill,
      elRearCritPill,
      elGrowthPill,
      elSpendPill
    );

    const fullNodes: ArchetypeStripNodes = {
      ...(nodes as ArchetypeStripNodes),
      archetype,
      elOverdrawWrap,
      elOverdrawStrong,
      elWeaponPill,
      elWeaponStrong,
      elWeaponTail,
      elGraveyardPill,
      elGraveyardStrong,
      elRearCritPill,
      elGrowthPill,
      elGrowthStrong,
      elGrowthTail,
      elSpendPill,
      elSpendStrong,
      elSpendTail,
      heatPct: 0,
      heatHot: false,
      heatStatus: '枪管凉爽',
      comboTier: 0,
      comboLabel: '待起手',
      comboCount: 0,
      ephCount: 0,
      ephemeralGenerated: 0,
      swarmText: '0/1',
      swarmPct: 0,
      verdictStacks: 0,
      verdictPreviewText: '0',
      verdictReady: false,
      cardsOverdrawn: 0,
      overdrawActive: false,
      weaponVisible: false,
      weaponName: '',
      weaponTail: '',
      graveyardVisible: false,
      graveyardCount: 0,
      rearCritVisible: false,
      growthVisible: false,
      growthText: '',
      growthTail: '',
      spendVisible: false,
      spendText: '',
      spendTail: ''
    };
    this.stripNodes = fullNodes;
    return fullNodes;
  }

  private syncArchetypeStrip(
    engine: GameEngine,
    telemetry: HudTelemetry = engine.getHudTelemetry()
  ): void {
    const p = engine.player;
    const sn =
      this.stripNodes && this.stripNodes.archetype === p.archetype
        ? this.stripNodes
        : this.mountArchetypeStripFor(p.archetype);

    if (p.archetype === 'barrage') {
      const mag = p.magazine;
      const heatPct = Math.max(
        0,
        Math.min(100, Math.round((mag.barrelHeat / Math.max(1, mag.maxHeat)) * 100))
      );
      if (heatPct !== sn.heatPct) {
        sn.heatPct = heatPct;
        sn.elHeatFill!.style.width = `${heatPct}%`;
        const heatHot = heatPct >= 75;
        if (heatHot !== sn.heatHot) {
          sn.heatHot = heatHot;
          sn.elHeatFill!.classList.toggle('is-hot', heatHot);
        }
        const heatStatus =
          heatPct >= 75 ? '过热软限' : heatPct >= 40 ? '枪管升温' : '枪管凉爽';
        if (heatStatus !== sn.heatStatus) {
          sn.heatStatus = heatStatus;
          sn.elHeatStrong!.textContent = heatStatus;
        }
      }

      if (mag.comboTier !== sn.comboTier) {
        sn.comboTier = mag.comboTier;
        const comboLabel =
          mag.comboTier >= 2
            ? '引信+加速 就绪'
            : mag.comboTier === 1
              ? '引信已点燃'
              : '待起手';
        if (comboLabel !== sn.comboLabel) {
          sn.comboLabel = comboLabel;
          sn.elComboStrong!.textContent = comboLabel;
        }
        sn.elComboWrap!.classList.toggle('strip-highlight', mag.comboTier >= 2);
      }
    } else if (p.archetype === 'cascade') {
      if (p.comboCount !== sn.comboCount) {
        sn.comboCount = p.comboCount;
        sn.elCascadeCombo!.textContent = String(p.comboCount);
      }
      if (telemetry.ephemeralInHand !== sn.ephCount) {
        sn.ephCount = telemetry.ephemeralInHand;
        sn.elCascadeEph!.textContent = String(telemetry.ephemeralInHand);
      }
      if (engine.stats.ephemeralGenerated !== sn.ephemeralGenerated) {
        sn.ephemeralGenerated = engine.stats.ephemeralGenerated;
        sn.elCascadeGen!.textContent = String(engine.stats.ephemeralGenerated);
      }
    } else if (p.archetype === 'swarm') {
      const cap = Math.max(1, telemetry.summonCap);
      const count = engine.summons.length;
      const swarmText = `${count}/${cap}`;
      if (swarmText !== sn.swarmText) {
        sn.swarmText = swarmText;
        sn.elSwarmCapStrong!.textContent = swarmText;
      }
      const swarmPct = Math.min(100, Math.round((count / cap) * 100));
      if (swarmPct !== sn.swarmPct) {
        sn.swarmPct = swarmPct;
        sn.elSwarmCapFill!.style.width = `${swarmPct}%`;
      }
      if (p.comboCount !== sn.comboCount) {
        sn.comboCount = p.comboCount;
        sn.elSwarmCombo!.textContent = String(p.comboCount);
      }
    } else {
      if (p.verdictStacks !== sn.verdictStacks) {
        sn.verdictStacks = p.verdictStacks;
        sn.elVerdictStacks!.textContent = String(p.verdictStacks);
      }
      const readySlash = p.verdictStacks >= 2;
      const previewText = formatBigNumber(telemetry.verdictStripPreview);
      if (previewText !== sn.verdictPreviewText) {
        sn.verdictPreviewText = previewText;
        sn.elVerdictPreviewStrong!.textContent = previewText;
      }
      if (readySlash !== sn.verdictReady) {
        sn.verdictReady = readySlash;
        sn.elVerdictPreviewWrap!.classList.toggle('strip-highlight', readySlash);
        sn.elVerdictPreviewTail!.data = readySlash ? ' · 退出慢放即斩' : '';
      }
      if (p.comboCount !== sn.comboCount) {
        sn.comboCount = p.comboCount;
        sn.elVerdictCombo!.textContent = String(p.comboCount);
      }
    }

    // Shared overdraw metric
    const cardsOverdrawn = telemetry.cardsOverdrawn;
    if (cardsOverdrawn !== sn.cardsOverdrawn) {
      sn.cardsOverdrawn = cardsOverdrawn;
      sn.elOverdrawStrong.textContent = String(cardsOverdrawn);
    }
    const overdrawActive = cardsOverdrawn > 0;
    if (overdrawActive !== sn.overdrawActive) {
      sn.overdrawActive = overdrawActive;
      sn.elOverdrawWrap.classList.toggle('is-active', overdrawActive);
    }

    // Contextual pills
    const ws = telemetry.weaponStance;
    const weaponVisible = ws !== null;
    if (weaponVisible !== sn.weaponVisible) {
      sn.weaponVisible = weaponVisible;
      sn.elWeaponPill.hidden = !weaponVisible;
    }
    if (ws) {
      if (ws.name !== sn.weaponName) {
        sn.weaponName = ws.name;
        sn.elWeaponStrong.textContent = ws.name;
      }
      const tail = ws.sustainedShots > 0 ? ` · 连射 ${ws.sustainedShots}` : '';
      if (tail !== sn.weaponTail) {
        sn.weaponTail = tail;
        sn.elWeaponTail.data = tail;
      }
    }

    const graveyardVisible = telemetry.summonGraveyardCount > 0;
    if (graveyardVisible !== sn.graveyardVisible) {
      sn.graveyardVisible = graveyardVisible;
      sn.elGraveyardPill.hidden = !graveyardVisible;
    }
    if (graveyardVisible && telemetry.summonGraveyardCount !== sn.graveyardCount) {
      sn.graveyardCount = telemetry.summonGraveyardCount;
      sn.elGraveyardStrong.textContent = String(telemetry.summonGraveyardCount);
    }

    const rearCritVisible = telemetry.rearCritGuaranteed;
    if (rearCritVisible !== sn.rearCritVisible) {
      sn.rearCritVisible = rearCritVisible;
      sn.elRearCritPill.hidden = !rearCritVisible;
    }

    const growthVisible = telemetry.totalGrowthStacks > 0;
    if (growthVisible !== sn.growthVisible) {
      sn.growthVisible = growthVisible;
      sn.elGrowthPill.hidden = !growthVisible;
    }
    if (growthVisible) {
      const growthText = `${telemetry.totalGrowthStacks}层`;
      if (growthText !== sn.growthText) {
        sn.growthText = growthText;
        sn.elGrowthStrong.textContent = growthText;
      }
      const growthTail =
        telemetry.maxGrowthStacks > 0 ? ` (最高${telemetry.maxGrowthStacks})` : '';
      if (growthTail !== sn.growthTail) {
        sn.growthTail = growthTail;
        sn.elGrowthTail.data = growthTail;
      }
    }

    const spendVisible = telemetry.spendPointsReady > 0;
    if (spendVisible !== sn.spendVisible) {
      sn.spendVisible = spendVisible;
      sn.elSpendPill.hidden = !spendVisible;
    }
    if (spendVisible) {
      const spendText = `${telemetry.spendPointsReady}张`;
      if (spendText !== sn.spendText) {
        sn.spendText = spendText;
        sn.elSpendStrong.textContent = spendText;
      }
      const spendTail = ` (${telemetry.verdictStacks}点)`;
      if (spendTail !== sn.spendTail) {
        sn.spendTail = spendTail;
        sn.elSpendTail.data = spendTail;
      }
    }
  }

  private syncChamberBar(engine: GameEngine): void {
    const sc = engine.sequenceCombo;
    const cn = this.chamberNodes;
    const empoweredCharges = sc.hasPendingEmpowerment() ? sc.getPendingEmpowerment().charges : 0;
    const parityActive = sc.parityFlipTimer > 0;

    if (sc.comboLength !== cn.comboLength) {
      cn.comboLength = sc.comboLength;
      cn.elComboStrong.textContent = String(sc.comboLength);
    }

    if (sc.lastTriggerLabel !== cn.triggerLabel) {
      cn.triggerLabel = sc.lastTriggerLabel;
      cn.elTriggerBadge.hidden = !sc.lastTriggerLabel;
      if (sc.lastTriggerLabel) {
        cn.elTriggerBadge.textContent = sc.lastTriggerLabel;
      }
    }

    if (empoweredCharges !== cn.empoweredCharges) {
      cn.empoweredCharges = empoweredCharges;
      cn.elEmpoweredBadge.hidden = empoweredCharges <= 0;
      if (empoweredCharges > 0) {
        cn.elEmpoweredBadge.textContent = `下一发充能×${empoweredCharges}`;
      }
    }

    if (sc.roomDiscardCount !== cn.roomDiscardCount) {
      cn.roomDiscardCount = sc.roomDiscardCount;
      cn.elDiscardWrap.hidden = sc.roomDiscardCount <= 0;
      if (sc.roomDiscardCount > 0) {
        cn.elDiscardStrong.textContent = String(sc.roomDiscardCount);
      }
    }

    if (sc.swapRotateStacks !== cn.swapRotateStacks) {
      cn.swapRotateStacks = sc.swapRotateStacks;
      cn.elSwapWrap.hidden = sc.swapRotateStacks <= 0;
      if (sc.swapRotateStacks > 0) {
        cn.elSwapStrong.textContent = String(sc.swapRotateStacks);
      }
    }

    if (parityActive !== cn.parityActive) {
      cn.parityActive = parityActive;
      cn.elParityBadge.hidden = !parityActive;
    }
  }

  private patchTooltipContent(
    card: CardInstance,
    fromAnchored: boolean,
    engine: GameEngine
  ): void {
    const tn = this.tooltipNodes;
    const def = getCardDef(card.defId);
    const catLabel = CARD_CATEGORY_LABELS[def.category] ?? def.category;
    const lifeLabel = LIFECYCLE_LABELS[def.lifecycle] ?? def.lifecycle;
    const costLabel =
      def.lifecycle === 'SPECIAL' && def.specialRule === 'BLOOD_PACT'
        ? `消耗 ${def.bloodCost ?? 10} 生命`
        : `${def.cost} 能量`;

    const statusLine = formatCardTooltipStatusLine(card, def, fromAnchored);

    const ready = engine.canPlayCard(card, fromAnchored);
    const recoilLabel =
      def.recoilWeight !== undefined
        ? def.recoilWeight >= 0.4
          ? '重后座'
          : def.recoilWeight >= 0.22
            ? '中后座'
            : '轻后座'
        : '';

    const titleText = `${def.name}${card.upgradeLevel > 0 ? ` +${card.upgradeLevel}` : ''}`;
    if (titleText !== tn.titleText) {
      tn.titleText = titleText;
      tn.elTitle.textContent = titleText;
    }

    const pillText = `${lifeLabel} · ${catLabel}${recoilLabel ? ` · ${recoilLabel}` : ''}`;
    if (pillText !== tn.pillText) {
      tn.pillText = pillText;
      tn.elPill.textContent = pillText;
    }

    if (costLabel !== tn.costText) {
      tn.costText = costLabel;
      tn.elCost.textContent = costLabel;
    }

    if (statusLine !== tn.statusText) {
      tn.statusText = statusLine;
      tn.elStatus.textContent = statusLine;
    }

    if (ready !== tn.ready) {
      tn.ready = ready;
      tn.elReady.className = ready ? 'tooltip-ready' : 'tooltip-blocked';
      tn.elReady.textContent = ready ? '可打出' : '条件未满';
    } else if (tn.elReady.textContent === '') {
      tn.elReady.textContent = ready ? '可打出' : '条件未满';
    }

    const forgeVisible = Boolean(card.fusionTier && card.fusionTier > 0);
    if (forgeVisible !== tn.forgeVisible) {
      tn.forgeVisible = forgeVisible;
      tn.elForgeWrap.hidden = !forgeVisible;
    }
    if (forgeVisible) {
      const forgeText = `⚒ 锻造阶位 T${card.fusionTier} · 持续时长 ×${(card.durationScale ?? 1).toFixed(2)}`;
      if (forgeText !== tn.forgeText) {
        tn.forgeText = forgeText;
        tn.elForgeText.textContent = forgeText;
      }
    }

    // Telemetry rows (growth + spendPoints)
    const growthStacks = Math.max(0, Math.floor(card.growthStacks ?? 0));
    const growthVisible = growthStacks > 0 || Boolean(def.effects.cardGrowth);
    if (growthVisible !== tn.growthVisible) {
      tn.growthVisible = growthVisible;
      tn.elGrowthRow.hidden = !growthVisible;
    }
    if (growthVisible) {
      const maxG = def.effects.cardGrowth?.maxStacks ?? MAX_CARD_GROWTH_STACKS;
      const growthKey = `${growthStacks}|${maxG}`;
      if (growthKey !== tn.growthKey) {
        tn.growthKey = growthKey;
        if (growthStacks > 0) {
          const growthScale = computeGrowthScale(growthStacks);
          tn.elGrowthLead.data = '成长层数 ';
          tn.elGrowthStrong1.textContent = `+${growthStacks}`;
          tn.elGrowthMid.data = ' · 实时威力 ';
          tn.elGrowthStrong2.textContent = `×${growthScale.toFixed(2)}`;
          tn.elGrowthTail.data = '';
        } else {
          tn.elGrowthLead.data = '成长潜能：当前 ';
          tn.elGrowthStrong1.textContent = `0/${maxG}`;
          tn.elGrowthMid.data = ' 层（基础 ×1.00）';
          tn.elGrowthStrong2.textContent = '';
          tn.elGrowthTail.data = '';
        }
      }
    }

    const spendVisible = Boolean(def.effects.spendPoints);
    if (spendVisible !== tn.spendVisible) {
      tn.spendVisible = spendVisible;
      tn.elSpendRow.hidden = !spendVisible;
    }
    if (spendVisible && def.effects.spendPoints) {
      const verdictStacks = engine.player.verdictStacks;
      const spendKey = `${def.id}|${verdictStacks}`;
      if (spendKey !== tn.spendKey) {
        tn.spendKey = spendKey;
        const spend = computeSpendPointsOutcome(verdictStacks, def.effects.spendPoints);
        const spendReady = spend.spent > 0;
        if (spendReady !== tn.spendReady) {
          tn.spendReady = spendReady;
          tn.elSpendRow.classList.toggle('is-ready', spendReady);
        }
        if (spendReady) {
          const payouts: string[] = [];
          if (spend.damageMul > 1) payouts.push(`伤害 ×${spend.damageMul.toFixed(2)}`);
          if (spend.shieldGain > 0) payouts.push(`护盾 +${spend.shieldGain}`);
          if (spend.energyGain > 0) payouts.push(`能量 +${Number(spend.energyGain.toFixed(1))}`);
          if (spend.drawCount > 0) payouts.push(`抽牌 +${spend.drawCount}`);
          if (spend.growthStacksToInfuse > 0) {
            payouts.push(`成长注能 +${spend.growthStacksToInfuse}层`);
          }
          tn.elSpendLead.data = '耗点预估（消耗 ';
          tn.elSpendStrong1.textContent = String(spend.spent);
          tn.elSpendMid.data = `/${verdictStacks} 点，余 ${spend.remaining}）：`;
          tn.elSpendStrong2.textContent = payouts.join(' · ') || '已就绪';
          tn.elSpendTail.data = '';
        } else {
          const minSpend = Math.max(1, Math.floor(def.effects.spendPoints.minSpend ?? 1));
          tn.elSpendLead.data = '耗点预估：需至少 ';
          tn.elSpendStrong1.textContent = String(minSpend);
          tn.elSpendMid.data = ` 点（当前 ${verdictStacks} 点，暂按基础效果打出）`;
          tn.elSpendStrong2.textContent = '';
          tn.elSpendTail.data = '';
        }
      }
    }

    const telemetryVisible = growthVisible || spendVisible;
    if (telemetryVisible !== tn.telemetryVisible) {
      tn.telemetryVisible = telemetryVisible;
      tn.elTelemetryWrap.hidden = !telemetryVisible;
    }

    // Ballistics row + description
    const ballistics =
      !fromAnchored && (def.ballistics || engine.player.archetype === 'barrage')
        ? resolveBallisticsForCard(def)
        : null;
    const ballisticsVisible = ballistics !== null;
    if (ballisticsVisible !== tn.ballisticsVisible) {
      tn.ballisticsVisible = ballisticsVisible;
      tn.elBallisticsWrap.hidden = !ballisticsVisible;
    }

    const ballisticsKey = ballistics ? `${def.id}|${engine.player.archetype}` : '';
    if (ballistics && ballisticsKey !== tn.ballisticsKey) {
      tn.ballisticsKey = ballisticsKey;
      const cues = getQualitativeBallisticsCues(ballistics);
      tn.elBallisticRole.textContent = cues.roleLabel;
      tn.elBallisticCaliber.textContent = cues.caliberLabel;
      tn.elBallisticRecoil.textContent = cues.recoilLabel;
      tn.elBallisticHeat.textContent = cues.heatLabel;
      tn.elBallisticCadence.textContent = cues.cadenceLabel;
    }

    const displayDesc = resolveCardTooltipDescription(def, ballistics);
    if (displayDesc !== tn.descText) {
      tn.descText = displayDesc;
      tn.elDesc.textContent = displayDesc;
    }
  }

  private positionTooltipFor(btn: HTMLButtonElement, uid: string): void {
    const dockRect = this.cardDock.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const tipWidth = Math.min(340, Math.max(220, this.elTooltip.offsetWidth || 300));
    const centerX = btnRect.left - dockRect.left + btnRect.width * 0.5;
    const clampedLeft = Math.max(
      8,
      Math.min(dockRect.width - tipWidth - 8, centerX - tipWidth * 0.5)
    );
    this.elTooltip.style.left = `${Math.round(clampedLeft)}px`;
    this.tooltipPositionedForUid = uid;
  }

  private showCardTooltip(
    btn: HTMLButtonElement,
    card: CardInstance,
    fromAnchored: boolean,
    engine: GameEngine
  ): void {
    this.patchTooltipContent(card, fromAnchored, engine);
    const wasHidden = this.elTooltip.hidden;
    if (wasHidden) {
      this.elTooltip.hidden = false;
    }
    if (this.activeTooltipBtn && this.activeTooltipBtn !== btn) {
      this.activeTooltipBtn.removeAttribute('aria-describedby');
    }
    if (this.activeTooltipBtn !== btn) {
      btn.setAttribute('aria-describedby', 'card-tooltip');
    }
    this.activeTooltipUid = card.uid;
    this.activeTooltipBtn = btn;
    this.activeTooltipAnchored = fromAnchored;

    if (wasHidden || this.tooltipPositionedForUid !== card.uid) {
      this.positionTooltipFor(btn, card.uid);
    }
  }

  private hideCardTooltip(): void {
    if (!this.elTooltip.hidden) {
      this.elTooltip.hidden = true;
    }
    if (this.activeTooltipBtn) {
      this.activeTooltipBtn.removeAttribute('aria-describedby');
    }
    this.activeTooltipUid = null;
    this.activeTooltipBtn = null;
    this.tooltipPositionedForUid = null;
  }

  private syncMinimap(engine: GameEngine): void {
    const sig = `${engine.mode}|${engine.chapterIndex}|${engine.endlessFloor}|${engine.currentRoom.id}|${engine.currentRoom.cleared}|${engine.player.relics.map((r) => `${r.id}:${r.stacks}`).join(',')}`;
    if (sig === this.lastMinimapSig) return;
    this.lastMinimapSig = sig;

    this.elMinimap.innerHTML = '';
    const rooms = Array.from(engine.rooms.values());
    const minX = Math.min(...rooms.map((r) => r.gx));
    const minY = Math.min(...rooms.map((r) => r.gy));
    const cells = new Map(rooms.map((r) => [`${r.gx - minX},${r.gy - minY}`, r]));

    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const div = document.createElement('div');
        div.className = 'mm-cell';
        const r = cells.get(`${x},${y}`);
        if (r) {
          if (r.visited) div.classList.add('visited');
          if (r.id === engine.currentRoom.id) div.classList.add('current');
          if (r.type === 'boss') {
            div.classList.add('boss');
            div.textContent = 'B';
          } else if (r.type === 'shop') {
            div.classList.add('shop');
            div.textContent = '$';
          } else if (r.type === 'treasure') {
            div.classList.add('treasure');
            div.textContent = '★';
          } else if (r.type === 'gauntlet') {
            div.classList.add('gauntlet');
            div.textContent = 'G';
          } else if (r.type === 'forge_altar') {
            div.classList.add('forge');
            div.textContent = '⚒';
          } else if (r.type === 'law_switch') {
            div.classList.add('law');
            div.textContent = '⚖';
          } else if (r.type === 'synthesis_bench') {
            div.classList.add('synthesis');
            div.textContent = '⚗';
          } else if (r.type === 'vault') {
            div.classList.add('vault');
            div.textContent = '❖';
          } else if (r.type === 'elite') {
            div.textContent = 'E';
          } else if (r.cleared) {
            div.textContent = '·';
          }
        }
        this.elMinimap.appendChild(div);
      }
    }

    this.elRelicStrip.innerHTML = '';
    for (const r of engine.player.relics.slice(0, 8)) {
      const def = RELIC_MAP.get(r.id);
      if (!def) continue;
      const chip = document.createElement('span');
      const isHybrid = Boolean(def.triggers && def.triggers.length > 0);
      chip.className = isHybrid ? 'relic-chip hybrid' : 'relic-chip';
      chip.textContent = r.stacks > 1 ? `${def.name}×${r.stacks}` : def.name;
      const tooltip = `${def.name} (${def.nameEn})\n${def.description}${isHybrid ? '\n[事件驱动杂交遗物]' : ''}`;
      chip.title = tooltip;
      chip.setAttribute('aria-label', tooltip);
      this.elRelicStrip.appendChild(chip);
    }
  }

  private createAnchoredCardView(card: CardInstance): AnchoredCardView {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.cardUid = card.uid;

    const elCdOverlay = document.createElement('span');
    elCdOverlay.className = 'card-cd-overlay';
    elCdOverlay.style.height = '0%';
    elCdOverlay.setAttribute('aria-hidden', 'true');

    const head = document.createElement('div');
    head.className = 'card-head';
    const elKey = document.createElement('span');
    elKey.className = 'card-key';
    const elCost = document.createElement('span');
    elCost.className = 'card-cost';
    head.append(elKey, elCost);

    const elName = document.createElement('div');
    elName.className = 'card-name';

    const elMeta = document.createElement('div');
    elMeta.className = 'card-meta';

    const elTelemetryWrap = document.createElement('div');
    elTelemetryWrap.className = 'card-telemetry-badges';
    elTelemetryWrap.hidden = true;
    const elShatterBadge = document.createElement('span');
    elShatterBadge.className = 'card-telemetry-badge badge-shatter';
    elShatterBadge.textContent = SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE;
    elShatterBadge.hidden = true;
    const elExpireBadge = document.createElement('span');
    elExpireBadge.className = 'card-telemetry-badge badge-expire';
    elExpireBadge.textContent = SPECIAL_RULE_LABELS.TRIGGER_ON_EXPIRE;
    elExpireBadge.hidden = true;
    const elGrowthBadge = document.createElement('span');
    elGrowthBadge.className = 'card-telemetry-badge badge-growth';
    elGrowthBadge.hidden = true;
    const elSpendBadge = document.createElement('span');
    elSpendBadge.className = 'card-telemetry-badge badge-spend';
    elSpendBadge.hidden = true;
    elTelemetryWrap.append(elShatterBadge, elExpireBadge, elGrowthBadge, elSpendBadge);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'card-progress-track';
    progressTrack.setAttribute('aria-hidden', 'true');
    const elProgressFill = document.createElement('div');
    elProgressFill.className = 'card-progress-fill';
    elProgressFill.style.width = '0%';
    progressTrack.appendChild(elProgressFill);

    btn.append(elCdOverlay, head, elName, elMeta, elTelemetryWrap, progressTrack);

    return {
      uid: card.uid,
      btn,
      elCdOverlay,
      elKey,
      elCost,
      elName,
      elMeta,
      elTelemetryWrap,
      elShatterBadge,
      elExpireBadge,
      elGrowthBadge,
      elSpendBadge,
      elProgressFill,
      anchoredIndex: -1,
      className: '',
      ariaDisabled: false,
      cdPct: 0,
      keyText: '',
      costText: '',
      nameText: '',
      metaText: '',
      telemetryVisible: false,
      shatterVisible: false,
      shatterReady: false,
      expireVisible: false,
      expireReady: false,
      growthVisible: false,
      growthText: '',
      spendVisible: false,
      spendText: '',
      spendReady: false,
      progressPct: 0,
      progressReady: false
    };
  }

  private createHandCardView(card: CardInstance): HandCardView {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.draggable = true;
    btn.dataset.cardUid = card.uid;

    const head = document.createElement('div');
    head.className = 'card-head';
    const keySpan = document.createElement('span');
    keySpan.className = 'card-key';
    const elOrderPip = document.createElement('span');
    elOrderPip.className = 'card-order-pip';
    elOrderPip.setAttribute('aria-hidden', 'true');
    const elKeySuffix = document.createTextNode('');
    keySpan.append(elOrderPip, elKeySuffix);
    const elCost = document.createElement('span');
    elCost.className = 'card-cost';
    head.append(keySpan, elCost);

    const nameDiv = document.createElement('div');
    nameDiv.className = 'card-name';
    const elNameText = document.createTextNode('');
    const elChamberBadge = document.createElement('span');
    elChamberBadge.className = 'chamber-badge';
    elChamberBadge.hidden = true;
    nameDiv.append(elNameText, elChamberBadge);

    const elMeta = document.createElement('div');
    elMeta.className = 'card-meta';

    const elTelemetryWrap = document.createElement('div');
    elTelemetryWrap.className = 'card-telemetry-badges';
    elTelemetryWrap.hidden = true;
    const elShatterBadge = document.createElement('span');
    elShatterBadge.className = 'card-telemetry-badge badge-shatter';
    elShatterBadge.textContent = SPECIAL_RULE_LABELS.SHATTER_ON_DEPLETE;
    elShatterBadge.hidden = true;
    const elExpireBadge = document.createElement('span');
    elExpireBadge.className = 'card-telemetry-badge badge-expire';
    elExpireBadge.textContent = SPECIAL_RULE_LABELS.TRIGGER_ON_EXPIRE;
    elExpireBadge.hidden = true;
    const elGrowthBadge = document.createElement('span');
    elGrowthBadge.className = 'card-telemetry-badge badge-growth';
    elGrowthBadge.hidden = true;
    const elSpendBadge = document.createElement('span');
    elSpendBadge.className = 'card-telemetry-badge badge-spend';
    elSpendBadge.hidden = true;
    elTelemetryWrap.append(elShatterBadge, elExpireBadge, elGrowthBadge, elSpendBadge);

    const progressTrack = document.createElement('div');
    progressTrack.className = 'card-progress-track';
    progressTrack.setAttribute('aria-hidden', 'true');
    const elProgressFill = document.createElement('div');
    elProgressFill.className = 'card-progress-fill';
    elProgressFill.style.width = '0%';
    progressTrack.appendChild(elProgressFill);

    btn.append(head, nameDiv, elMeta, elTelemetryWrap, progressTrack);

    return {
      uid: card.uid,
      btn,
      elOrderPip,
      elKeySuffix,
      elCost,
      elNameText,
      elChamberBadge,
      elMeta,
      elTelemetryWrap,
      elShatterBadge,
      elExpireBadge,
      elGrowthBadge,
      elSpendBadge,
      elProgressFill,
      handIndex: -1,
      magazineOrder: '',
      chambered: false,
      className: '',
      ariaDisabled: false,
      orderPipText: '',
      keySuffixText: '',
      costText: '',
      nameText: '',
      chamberBadgeVisible: false,
      chamberBadgeText: '',
      metaText: '',
      telemetryVisible: false,
      shatterVisible: false,
      shatterReady: false,
      expireVisible: false,
      expireReady: false,
      growthVisible: false,
      growthText: '',
      spendVisible: false,
      spendText: '',
      spendReady: false,
      progressPct: 0,
      progressReady: false
    };
  }

  private createConnectorView(): ConnectorView {
    const el = document.createElement('span');
    el.setAttribute('aria-hidden', 'true');
    const line1 = document.createElement('span');
    line1.className = 'link-line';
    const elTag = document.createElement('span');
    elTag.className = 'link-tag';
    const line2 = document.createElement('span');
    line2.className = 'link-line';
    el.append(line1, elTag, line2);
    return { el, elTag, className: '', title: '', label: '' };
  }

  private patchCardTelemetryBadges(
    view: AnchoredCardView | HandCardView,
    card: CardInstance,
    def: CardDef,
    verdictStacks: number
  ): void {
    const shatterVisible = Boolean(def.onDepleteEffects) || def.specialRule === 'SHATTER_ON_DEPLETE';
    if (shatterVisible !== view.shatterVisible) {
      view.shatterVisible = shatterVisible;
      view.elShatterBadge.hidden = !shatterVisible;
    }
    if (shatterVisible) {
      const shatterReady = card.remainingUses === 1;
      if (shatterReady !== view.shatterReady) {
        view.shatterReady = shatterReady;
        view.elShatterBadge.classList.toggle('is-ready', shatterReady);
      }
    }

    const expireVisible = Boolean(def.onExpireEffects) || def.specialRule === 'TRIGGER_ON_EXPIRE';
    if (expireVisible !== view.expireVisible) {
      view.expireVisible = expireVisible;
      view.elExpireBadge.hidden = !expireVisible;
    }
    if (expireVisible) {
      const expireReady = card.playsUntilExpire === 1;
      if (expireReady !== view.expireReady) {
        view.expireReady = expireReady;
        view.elExpireBadge.classList.toggle('is-ready', expireReady);
      }
    }

    const growthStacks = Math.max(0, Math.floor(card.growthStacks ?? 0));
    const growthVisible = growthStacks > 0;
    if (growthVisible !== view.growthVisible) {
      view.growthVisible = growthVisible;
      view.elGrowthBadge.hidden = !growthVisible;
    }
    if (growthVisible) {
      const growthText = `成长+${growthStacks}`;
      if (growthText !== view.growthText) {
        view.growthText = growthText;
        view.elGrowthBadge.textContent = growthText;
      }
    }

    const spendSpec = def.effects.spendPoints;
    const spendVisible = Boolean(spendSpec);
    if (spendVisible !== view.spendVisible) {
      view.spendVisible = spendVisible;
      view.elSpendBadge.hidden = !spendVisible;
    }
    if (spendSpec) {
      const outcome = computeSpendPointsOutcome(verdictStacks, spendSpec);
      const spendReady = outcome.spent > 0;
      let spendText: string;
      if (spendReady) {
        let primary = '';
        if (outcome.damageMul > 1) {
          primary = `×${outcome.damageMul.toFixed(2)}`;
        } else if (outcome.shieldGain > 0) {
          primary = `+${outcome.shieldGain}盾`;
        } else if (outcome.energyGain > 0) {
          primary = `+${Number(outcome.energyGain.toFixed(1))}能`;
        } else if (outcome.drawCount > 0) {
          primary = `抽${outcome.drawCount}`;
        } else if (outcome.growthStacksToInfuse > 0) {
          primary = `+${outcome.growthStacksToInfuse}成长`;
        }
        spendText = `耗${outcome.spent}点${primary ? ` ${primary}` : ''}`;
      } else {
        const minSpend = Math.max(1, Math.floor(spendSpec.minSpend ?? 1));
        spendText = `需${minSpend}点`;
      }
      if (spendReady !== view.spendReady) {
        view.spendReady = spendReady;
        view.elSpendBadge.classList.toggle('is-ready', spendReady);
      }
      if (spendText !== view.spendText) {
        view.spendText = spendText;
        view.elSpendBadge.textContent = spendText;
      }
    }

    const telemetryVisible = shatterVisible || expireVisible || growthVisible || spendVisible;
    if (telemetryVisible !== view.telemetryVisible) {
      view.telemetryVisible = telemetryVisible;
      view.elTelemetryWrap.hidden = !telemetryVisible;
    }
  }

  private syncCards(engine: GameEngine): void {
    const hand = engine.deck.hand;
    const anchored = engine.deck.anchored;

    if (this.selectedSynthUid && !hand.some((c) => c.uid === this.selectedSynthUid)) {
      this.selectedSynthUid = null;
      this.lastSynthStructSig = '';
    }

    // Pile counts (dirty-checked)
    const pileCountsText = `抽牌 ${engine.deck.drawPile.length} / 弃牌 ${engine.deck.discardPile.length} / 消耗 ${engine.deck.exhaustCount}`;
    if (pileCountsText !== this.topCache.pileCountsText) {
      this.topCache.pileCountsText = pileCountsText;
      this.elPileCounts.textContent = pileCountsText;
    }

    // Synthesis pairs & strip: recompute ONLY on structural hand/synthesis changes
    const handUidSig = hand.map((c) => `${c.uid}:${c.upgradeLevel}:${c.fusionTier ?? 0}`).join(',');
    const synthFlash = engine.lastSynthesisFlashTimer > 0 && Boolean(engine.lastSynthesizedCardId) ? 1 : 0;
    const synthStructSig = `${handUidSig}|${this.synthesisMode ? 1 : 0}|${this.selectedSynthUid ?? ''}|${engine.pendingSequenceCard?.defId ?? ''}|${engine.stats.cardsSynthesized}|${synthFlash}|${engine.lastSynthesizedCardId ?? ''}`;
    if (synthStructSig !== this.lastSynthStructSig) {
      this.lastSynthStructSig = synthStructSig;
      const pairs = engine.getSynthesisPairs();
      this.cachedPairUidSet.clear();
      for (let i = 0; i < pairs.length; i++) {
        this.cachedPairUidSet.add(pairs[i].uidA);
        this.cachedPairUidSet.add(pairs[i].uidB);
      }
      const selectedIdx = this.selectedSynthUid
        ? hand.findIndex((c) => c.uid === this.selectedSynthUid)
        : -1;
      this.syncSynthesisStrip(engine, pairs, selectedIdx);
    }

    const pairUidSet = this.cachedPairUidSet;
    const selectedIdx = this.selectedSynthUid
      ? hand.findIndex((c) => c.uid === this.selectedSynthUid)
      : -1;
    const verdictStacks = engine.player.verdictStacks;
    const playerEnergy = engine.player.energy;

    // 1. Reconcile & patch anchored cards
    const anchoredOrderSig = anchored.map((c) => c.uid).join(',');
    const anchoredStructChanged = anchoredOrderSig !== this.lastAnchoredOrderSig;
    const desiredAnchoredNodes: HTMLButtonElement[] = [];
    const activeAnchoredUids = anchoredStructChanged ? new Set<string>() : null;

    for (let idx = 0; idx < anchored.length; idx++) {
      const card = anchored[idx];
      let view = this.anchoredViews.get(card.uid);
      if (!view) {
        view = this.createAnchoredCardView(card);
        this.anchoredViews.set(card.uid, view);
      }
      if (activeAnchoredUids) activeAnchoredUids.add(card.uid);
      if (anchoredStructChanged) desiredAnchoredNodes.push(view.btn);

      const def = getCardDef(card.defId);
      const key = idx === 0 ? 'Q' : 'E';
      const ready = engine.canPlayCard(card, true);
      const catLabel = CARD_CATEGORY_LABELS[def.category] ?? def.category;
      const maxCd = Math.max(0.5, def.cooldownSec ?? 3);
      const cdPct =
        card.cooldownRemaining > 0
          ? Math.max(0, Math.min(100, Math.round((card.cooldownRemaining / maxCd) * 100)))
          : 0;
      const progressPct =
        card.cooldownRemaining > 0
          ? 100 - cdPct
          : def.cost > 0
            ? Math.min(100, Math.round((playerEnergy / def.cost) * 100))
            : 100;

      if (view.anchoredIndex !== idx) {
        view.anchoredIndex = idx;
        view.btn.dataset.anchoredIndex = String(idx);
      }

      const className = `card-btn lifecycle-${def.lifecycle}${card.cooldownRemaining > 0 ? ' is-cooling' : ''}`;
      if (className !== view.className) {
        view.className = className;
        view.btn.className = className;
      }

      const ariaDisabled = !ready;
      if (ariaDisabled !== view.ariaDisabled) {
        view.ariaDisabled = ariaDisabled;
        if (ariaDisabled) view.btn.setAttribute('aria-disabled', 'true');
        else view.btn.removeAttribute('aria-disabled');
      }

      if (cdPct !== view.cdPct) {
        view.cdPct = cdPct;
        view.elCdOverlay.style.height = `${cdPct}%`;
      }

      const keyText = `[${key}] ∞固定`;
      if (keyText !== view.keyText) {
        view.keyText = keyText;
        view.elKey.textContent = keyText;
      }

      const costText =
        card.cooldownRemaining > 0 ? `${card.cooldownRemaining.toFixed(1)}s` : `${def.cost}费`;
      if (costText !== view.costText) {
        view.costText = costText;
        view.elCost.textContent = costText;
      }

      const nameText = `${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}`;
      if (nameText !== view.nameText) {
        view.nameText = nameText;
        view.elName.textContent = nameText;
      }

      if (catLabel !== view.metaText) {
        view.metaText = catLabel;
        view.elMeta.textContent = catLabel;
      }

      this.patchCardTelemetryBadges(view, card, def, verdictStacks);

      if (progressPct !== view.progressPct) {
        view.progressPct = progressPct;
        view.elProgressFill.style.width = `${progressPct}%`;
      }
      if (ready !== view.progressReady) {
        view.progressReady = ready;
        view.elProgressFill.classList.toggle('ready', ready);
      }
    }

    if (anchoredStructChanged) {
      this.lastAnchoredOrderSig = anchoredOrderSig;
      reconcileChildren(this.elAnchored, desiredAnchoredNodes);
      for (const uid of this.anchoredViews.keys()) {
        if (!activeAnchoredUids!.has(uid)) {
          this.anchoredViews.delete(uid);
        }
      }
      if (this.activeTooltipAnchored) {
        this.tooltipPositionedForUid = null;
      }
    }

    // 2. Reconcile & patch hand cards + combo link connectors
    const isBarrageMag = engine.player.archetype === 'barrage';
    const hasPendingEmp = engine.sequenceCombo.hasPendingEmpowerment();
    let firstPlayableIdx = -1;
    for (let i = 0; i < hand.length; i++) {
      if (engine.canPlayCard(hand[i], false)) {
        firstPlayableIdx = i;
        break;
      }
    }
    const chamberIdx = hand.length > 0 ? (firstPlayableIdx >= 0 ? firstPlayableIdx : 0) : -1;
    const isFinalMagazineRound = hand.length === 1;

    const handStructSig = `${hand.map((c) => c.uid).join(',')}`;
    const handStructChanged = handStructSig !== this.lastHandStructSig;
    const desiredHandNodes: Element[] | null = handStructChanged ? [] : null;
    const activeHandUids = handStructChanged ? new Set<string>() : null;
    const activeConnKeys = handStructChanged ? new Set<string>() : null;

    let linkByFromIndex: Map<number, ReturnType<typeof detectComboPairLinks>[number]> | null = null;
    if (handStructChanged) {
      const comboLinks = detectComboPairLinks(hand, getCardDef);
      linkByFromIndex = new Map(comboLinks.map((l) => [l.fromIndex, l]));
    }

    for (let idx = 0; idx < hand.length; idx++) {
      const card = hand[idx];
      let view = this.handViews.get(card.uid);
      if (!view) {
        view = this.createHandCardView(card);
        this.handViews.set(card.uid, view);
      }
      if (activeHandUids) activeHandUids.add(card.uid);
      if (desiredHandNodes) desiredHandNodes.push(view.btn);

      const def = getCardDef(card.defId);
      const playable = engine.canPlayCard(card, false);
      const catLabel = CARD_CATEGORY_LABELS[def.category] ?? def.category;
      const isChambered = idx === chamberIdx;
      const isChamberFront = isBarrageMag && idx === 0;
      const lowWarn =
        (def.lifecycle === 'STANDARD' && card.remainingUses === 1) ||
        (def.lifecycle === 'EPHEMERAL' && card.playsUntilExpire === 1);
      const lastBulletWarn = isFinalMagazineRound || lowWarn;
      const isForged = Boolean(card.fusionTier && card.fusionTier > 0);
      const isSynthSelected = this.synthesisMode && card.uid === this.selectedSynthUid;
      const isSynthCompatible = this.synthesisMode
        ? selectedIdx >= 0
          ? selectedIdx !== idx && Boolean(engine.previewSynthesis(selectedIdx, idx))
          : pairUidSet.has(card.uid)
        : false;
      const hasSynthPair = !this.synthesisMode && pairUidSet.has(card.uid);

      if (view.handIndex !== idx) {
        view.handIndex = idx;
        view.btn.dataset.handIndex = String(idx);
      }
      const magOrder = String(idx + 1);
      if (view.magazineOrder !== magOrder) {
        view.magazineOrder = magOrder;
        view.btn.dataset.magazineOrder = magOrder;
      }
      if (view.chambered !== isChambered) {
        view.chambered = isChambered;
        if (isChambered) view.btn.dataset.chambered = 'true';
        else delete view.btn.dataset.chambered;
      }

      const slotRoleClass =
        idx === 0
          ? hasPendingEmp
            ? ' slot-chamber-lead slot-empowered'
            : ' slot-chamber-lead'
          : idx % 2 === 1
            ? ' slot-odd'
            : ' slot-even';
      const className = `card-btn lifecycle-${def.lifecycle} rarity-${def.rarity}${lowWarn ? ' card-warn-low' : ''}${slotRoleClass}${isChambered ? ' is-chambered' : ''}${isChamberFront ? ' is-chamber-front' : ''}${lastBulletWarn ? ' magazine-last-bullet' : ''}${isForged ? ' is-forged' : ''}${isSynthSelected ? ' synth-selected' : ''}${isSynthCompatible ? ' synth-compatible' : ''}${hasSynthPair ? ' has-synth-pair' : ''}`;
      if (className !== view.className) {
        view.className = className;
        // Preserve active drag classes if currently dragging
        const wasDragging = view.btn.classList.contains('is-dragging');
        const wasDropTarget = view.btn.classList.contains('is-drop-target');
        view.btn.className = className;
        if (wasDragging) view.btn.classList.add('is-dragging');
        if (wasDropTarget) view.btn.classList.add('is-drop-target');
      }

      const ariaDisabled = !playable && !this.synthesisMode;
      if (ariaDisabled !== view.ariaDisabled) {
        view.ariaDisabled = ariaDisabled;
        if (ariaDisabled) view.btn.setAttribute('aria-disabled', 'true');
        else view.btn.removeAttribute('aria-disabled');
      }

      const { tag, badge } = formatHandCardBadge(card, def);

      const costText =
        def.lifecycle === 'SPECIAL' && def.specialRule === 'BLOOD_PACT'
          ? `-${def.bloodCost ?? 10}HP`
          : isChamberFront
            ? '膛位'
            : `${def.cost}费`;

      let progressPct = 100;
      if (def.lifecycle === 'SPECIAL' && def.specialRule === 'CHARGE_ON_KILL') {
        const req = Math.max(1, def.killChargeRequired ?? 4);
        progressPct = Math.min(100, Math.round((card.killCharge / req) * 100));
      } else if (def.lifecycle === 'SPECIAL' && def.specialRule === 'BLOOD_PACT') {
        progressPct = engine.player.hp > (def.bloodCost ?? 10) ? 100 : 0;
      } else if (def.cost > 0) {
        progressPct = Math.min(100, Math.round((playerEnergy / def.cost) * 100));
      }

      const orderPipText = `#${idx + 1}`;
      if (orderPipText !== view.orderPipText) {
        view.orderPipText = orderPipText;
        view.elOrderPip.textContent = orderPipText;
      }

      const slotBadge = idx === 0 ? '首' : idx % 2 === 1 ? '奇' : '偶';
      const keySuffixText = ` ${isChamberFront ? `★[${idx + 1}${slotBadge}]` : `[${idx + 1}${slotBadge}]`} ${tag}`;
      if (keySuffixText !== view.keySuffixText) {
        view.keySuffixText = keySuffixText;
        view.elKeySuffix.data = keySuffixText;
      }

      if (costText !== view.costText) {
        view.costText = costText;
        view.elCost.textContent = costText;
      }

      const nameText = `${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}`;
      if (nameText !== view.nameText) {
        view.nameText = nameText;
        view.elNameText.data = nameText;
      }

      if (isChambered !== view.chamberBadgeVisible) {
        view.chamberBadgeVisible = isChambered;
        view.elChamberBadge.hidden = !isChambered;
      }
      if (isChambered) {
        const chamberBadgeText = isFinalMagazineRound ? '尾弹!' : '膛内';
        if (chamberBadgeText !== view.chamberBadgeText) {
          view.chamberBadgeText = chamberBadgeText;
          view.elChamberBadge.textContent = chamberBadgeText;
        }
      }

      const metaText = `${badge} · ${catLabel}${hasSynthPair ? ' · ⚒' : ''}`;
      if (metaText !== view.metaText) {
        view.metaText = metaText;
        view.elMeta.textContent = metaText;
      }

      this.patchCardTelemetryBadges(view, card, def, verdictStacks);

      if (progressPct !== view.progressPct) {
        view.progressPct = progressPct;
        view.elProgressFill.style.width = `${progressPct}%`;
      }
      if (playable !== view.progressReady) {
        view.progressReady = playable;
        view.elProgressFill.classList.toggle('ready', playable);
      }

      if (handStructChanged && linkByFromIndex) {
        const link = linkByFromIndex.get(idx);
        if (link && hand[idx + 1]) {
          const connKey = `${card.uid}->${hand[idx + 1].uid}`;
          let conn = this.connectorViews.get(connKey);
          if (!conn) {
            conn = this.createConnectorView();
            this.connectorViews.set(connKey, conn);
          }
          const connClass = `magazine-link-connector tier-${link.tier}`;
          if (connClass !== conn.className) {
            conn.className = connClass;
            conn.el.className = connClass;
          }
          const connTitle = `顺序连携：#${idx + 1} → #${idx + 2} (${link.label})`;
          if (connTitle !== conn.title) {
            conn.title = connTitle;
            conn.el.title = connTitle;
          }
          if (link.label !== conn.label) {
            conn.label = link.label;
            conn.elTag.textContent = link.label;
          }
          activeConnKeys!.add(connKey);
          desiredHandNodes!.push(conn.el);
        }
      }
    }

    if (handStructChanged) {
      this.lastHandStructSig = handStructSig;
      reconcileChildren(this.elHand, desiredHandNodes!);
      for (const uid of this.handViews.keys()) {
        if (!activeHandUids!.has(uid)) {
          this.handViews.delete(uid);
        }
      }
      for (const key of this.connectorViews.keys()) {
        if (!activeConnKeys!.has(key)) {
          this.connectorViews.delete(key);
        }
      }
      if (!this.activeTooltipAnchored) {
        this.tooltipPositionedForUid = null;
      }
    }

    // 3. Refresh active tooltip in place without layout reflows during steady-state ticks
    if (this.activeTooltipUid) {
      const list = this.activeTooltipAnchored ? anchored : hand;
      const activeCard = list.find((c) => c.uid === this.activeTooltipUid);
      if (!activeCard) {
        this.hideCardTooltip();
      } else {
        this.patchTooltipContent(activeCard, this.activeTooltipAnchored, engine);
        if (
          this.tooltipPositionedForUid !== activeCard.uid &&
          this.activeTooltipBtn &&
          !this.elTooltip.hidden
        ) {
          this.positionTooltipFor(this.activeTooltipBtn, activeCard.uid);
        }
      }
    }
  }

  private syncSynthesisStrip(
    engine: GameEngine,
    pairs: SynthesisPreviewPair[],
    selectedIdx: number
  ): void {
    const sn = this.synthNodes;
    const topPair = pairs[0] ?? null;
    const flashActive = engine.lastSynthesisFlashTimer > 0 && Boolean(engine.lastSynthesizedCardId);

    if (this.synthesisMode !== sn.active) {
      sn.active = this.synthesisMode;
      this.elSynthStrip.classList.toggle('is-active', this.synthesisMode);
      sn.btnToggle.classList.toggle('active', this.synthesisMode);
      sn.btnToggle.setAttribute('aria-pressed', String(this.synthesisMode));
    }
    if (flashActive !== sn.flashing) {
      sn.flashing = flashActive;
      this.elSynthStrip.classList.toggle('is-flashing', flashActive);
    }

    const toggleText = this.synthesisMode ? '[C] 退出合成' : '[C] 合成模式';
    if (toggleText !== sn.toggleText) {
      sn.toggleText = toggleText;
      sn.btnToggle.textContent = toggleText;
    }

    const quickText = `[V] 快捷合成${pairs.length > 0 ? ` (${pairs.length})` : ''}`;
    if (quickText !== sn.quickText) {
      sn.quickText = quickText;
      sn.btnQuick.textContent = quickText;
    }

    const quickDisabled = !topPair;
    if (quickDisabled !== sn.quickDisabled) {
      sn.quickDisabled = quickDisabled;
      sn.btnQuick.disabled = quickDisabled;
    }

    if (flashActive && engine.lastSynthesizedCardId) {
      const forgedDef = getCardDef(engine.lastSynthesizedCardId);
      const key = `flash|${forgedDef.name}|${engine.stats.cardsSynthesized}`;
      if (key !== sn.previewKey) {
        sn.previewKey = key;
        sn.elPill.className = 'synth-flash-badge';
        sn.elPill.textContent = '✦ 锻造完成';
        sn.elPill.hidden = false;
        sn.elLeadText.data = ' ';
        sn.elHighlightStrong.textContent = forgedDef.name;
        sn.elMidText.data = ` 已加入手牌（累计合成 ${engine.stats.cardsSynthesized}）`;
        sn.elStats.hidden = true;
      }
    } else if (this.synthesisMode && selectedIdx >= 0) {
      const selDef = getCardDef(engine.deck.hand[selectedIdx].defId);
      let compatCount = 0;
      for (let i = 0; i < engine.deck.hand.length; i++) {
        if (i !== selectedIdx && engine.previewSynthesis(selectedIdx, i)) {
          compatCount += 1;
        }
      }
      const key = `sel|${selDef.name}|${compatCount}`;
      if (key !== sn.previewKey) {
        sn.previewKey = key;
        sn.elPill.hidden = true;
        sn.elLeadText.data = '已选 ';
        sn.elHighlightStrong.textContent = selDef.name;
        sn.elMidText.data = ` · ${
          compatCount > 0
            ? `点击高亮手牌（${compatCount} 张兼容）立即合成`
            : '暂无兼容配对，点其他牌重新选择'
        }`;
        sn.elStats.hidden = true;
      }
    } else if (topPair) {
      const defA = getCardDef(engine.deck.hand[topPair.indexA].defId);
      const defB = getCardDef(engine.deck.hand[topPair.indexB].defId);
      const resDef = getCardDef(topPair.match.resultCardId);
      const modeTag = topPair.match.mode === 'recipe' ? '配方' : '标签融合';
      const statsText = `威力×${topPair.match.estimatedPowerMul.toFixed(2)} · 时长×${topPair.match.durationScale.toFixed(2)}`;
      const key = `pair|${modeTag}|${defA.name}|${defB.name}|${resDef.name}|${statsText}`;
      if (key !== sn.previewKey) {
        sn.previewKey = key;
        sn.elPill.className = 'synth-mode-pill';
        sn.elPill.textContent = modeTag;
        sn.elPill.hidden = false;
        sn.elLeadText.data = ` ${defA.name} + ${defB.name} → `;
        sn.elHighlightStrong.textContent = resDef.name;
        sn.elMidText.data = ' ';
        sn.elStats.textContent = statsText;
        sn.elStats.hidden = false;
      }
    } else if (engine.pendingSequenceCard) {
      const seqDef = getCardDef(engine.pendingSequenceCard.defId);
      const key = `seq|${seqDef.name}`;
      if (key !== sn.previewKey) {
        sn.previewKey = key;
        sn.elPill.className = 'synth-mode-pill';
        sn.elPill.textContent = '连锁待机';
        sn.elPill.hidden = false;
        sn.elLeadText.data = ' 已蓄能 ';
        sn.elHighlightStrong.textContent = seqDef.name;
        sn.elMidText.data = '，打出下一张兼容牌将自动合成';
        sn.elStats.hidden = true;
      }
    } else {
      if (sn.previewKey !== 'default') {
        sn.previewKey = 'default';
        sn.elPill.hidden = true;
        sn.elLeadText.data = '双模式合成：按 ';
        sn.elHighlightStrong.textContent = '[C]';
        sn.elMidText.data = ' 选两张手牌锻造，或连续打出兼容牌触发自动合成';
        sn.elStats.hidden = true;
      }
    }
  }

  private syncMagazineTelemetry(engine: GameEngine): void {
    const tac = engine.tactile;
    const hand = engine.deck.hand;
    const mc = this.magCache;
    const isFinalRound = hand.length === 1;
    let firstPlayableIdx = -1;
    for (let i = 0; i < hand.length; i++) {
      if (engine.canPlayCard(hand[i], false)) {
        firstPlayableIdx = i;
        break;
      }
    }
    const chamberIdx = hand.length > 0 ? (firstPlayableIdx >= 0 ? firstPlayableIdx : 0) : -1;

    let chamberText: string;
    if (chamberIdx >= 0) {
      const chamberDef = getCardDef(hand[chamberIdx].defId);
      chamberText = isFinalRound
        ? `尾弹警告 · #1 ${chamberDef.name}`
        : `膛内 #${chamberIdx + 1} · ${chamberDef.name}`;
    } else {
      chamberText = '空仓 · 换弹中';
    }
    if (chamberText !== mc.chamberText) {
      mc.chamberText = chamberText;
      this.elMagChamber.textContent = chamberText;
    }
    if (isFinalRound !== mc.finalRound) {
      mc.finalRound = isFinalRound;
      this.elMagChamber.classList.toggle('is-last-bullet', isFinalRound);
    }
    const comboPulse = tac.comboPulseSec > 0;
    if (comboPulse !== mc.comboPulse) {
      mc.comboPulse = comboPulse;
      this.elMagChamber.classList.toggle('is-combo-pulse', comboPulse);
    }

    const recoilPct = Math.max(0, Math.min(100, Math.round(tac.recoilLevel * 100)));
    if (recoilPct !== mc.recoilPct) {
      mc.recoilPct = recoilPct;
      this.elRecoilFill.style.width = `${recoilPct}%`;
      this.elRecoilTrack.setAttribute('aria-valuenow', String(recoilPct));
    }
    const band = tac.getRecoilBand();
    if (band !== mc.recoilBand) {
      mc.recoilBand = band;
      this.elRecoilFill.className = `mag-recoil-fill band-${band}`;
      this.elRecoilLabel.textContent =
        band === 'overload' ? '过载' : band === 'kick' ? '后坐' : '稳定';
      this.elRecoilLabel.className = `mag-gauge-state band-${band}`;
    }

    const reloadPct = Math.max(0, Math.min(100, Math.round(tac.reloadProgress * 100)));
    if (reloadPct !== mc.reloadPct) {
      mc.reloadPct = reloadPct;
      this.elReloadFill.style.width = `${reloadPct}%`;
      this.elReloadTrack.setAttribute('aria-valuenow', String(reloadPct));
    }
    if (tac.reloadActive !== mc.reloadActive) {
      mc.reloadActive = tac.reloadActive;
      this.elReloadFill.classList.toggle('is-reloading', tac.reloadActive);
    }
    const reloadSnapped = !tac.reloadActive && tac.reloadSnapFlashSec > 0;
    if (reloadSnapped !== mc.reloadSnapped) {
      mc.reloadSnapped = reloadSnapped;
      this.elReloadFill.classList.toggle('is-snapped', reloadSnapped);
    }
    const reloadLabel = tac.reloadActive
      ? '换弹中'
      : tac.reloadSnapFlashSec > 0
        ? '咔嗒上膛'
        : '就绪';
    if (reloadLabel !== mc.reloadLabel) {
      mc.reloadLabel = reloadLabel;
      this.elReloadLabel.textContent = reloadLabel;
    }
  }

  private syncModals(engine: GameEngine): void {
    if (engine.phase === this.lastPhase) return;
    this.lastPhase = engine.phase;

    if (engine.phase === 'menu') {
      this.openMenu();
      return;
    }

    if (engine.phase === 'reward') {
      const grid = document.getElementById('reward-grid')!;
      grid.innerHTML = '';
      engine.rewards.forEach((rw, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `reward-card rarity-${rw.rarity}`;
        btn.innerHTML = `
          <strong>${rw.title}</strong>
          <span class="arch-mode">${rw.subtitle}</span>
          <span class="arch-desc">${rw.description}</span>
        `;
        btn.addEventListener('click', () => {
          this.closeDialog(this.rewardDialog);
          this.callbacks.onPickReward(idx);
        });
        grid.appendChild(btn);
      });
      if (!this.rewardDialog.open) this.rewardDialog.showModal();
      this.announce('房间已清空，请选择一项构筑奖励。');
    } else if (engine.phase === 'shop') {
      this.renderShop(engine);
      if (!this.shopDialog.open) this.shopDialog.showModal();
    } else if (engine.phase === 'victory' || engine.phase === 'gameover') {
      const title = document.getElementById('end-title')!;
      const summary = document.getElementById('end-summary')!;
      const statsEl = document.getElementById('end-stats')!;
      const won = engine.phase === 'victory';
      this.collectRunDiscoveries(engine);
      this.metaProfile = recordRunOutcome(this.metaProfile, {
        mode: engine.mode,
        archetype: engine.player.archetype,
        won,
        stats: engine.stats,
        endlessFloor: engine.endlessFloor,
        discovered: {
          cards: this.runDiscoveredCards,
          relics: this.runDiscoveredRelics,
          enemies: this.runDiscoveredEnemies
        }
      });
      saveMetaProfile(this.metaProfile);
      title.textContent = won ? '法则重塑 · 主线全章通关！' : '战局终结 · 胜者即正义';
      summary.textContent = won
        ? '你已击溃《终焉法庭》的既定命运，现可进入【永恒爬塔】体验无限词条与亿级大数膨胀！'
        : `倒在了 ${engine.mode === 'endless' ? `永恒爬塔第 ${engine.endlessFloor} 层` : engine.chapter.name}。调整出牌节奏或切换流派再战！`;
      statsEl.innerHTML = `
        <div><dt>击杀敌人</dt><dd>${engine.stats.kills}</dd></div>
        <div><dt>清空房间</dt><dd>${engine.stats.roomsCleared}</dd></div>
        <div><dt>打出卡牌</dt><dd>${engine.stats.cardsPlayed}</dd></div>
        <div><dt>衍生临时牌</dt><dd>${engine.stats.ephemeralGenerated}</dd></div>
        <div><dt>最高单发伤害</dt><dd>${formatBigNumber(engine.stats.maxSingleHit)}</dd></div>
        <div><dt>峰值弹幕/聚合</dt><dd>${engine.stats.peakProjectiles} / ${engine.stats.condensedMerges}</dd></div>
      `;
      if (!this.endDialog.open) this.endDialog.showModal();
      this.announce(title.textContent);
    } else if (engine.phase === 'playing') {
      this.closeDialog(this.rewardDialog);
      this.closeDialog(this.shopDialog);
      this.closeDialog(this.endDialog);
    }
  }

  public renderShop(engine: GameEngine): void {
    document.getElementById('shop-gold')!.textContent = `当前金币：${engine.player.gold}`;
    const grid = document.getElementById('shop-grid')!;
    grid.innerHTML = '';
    engine.shopItems.forEach((item, idx) => {
      const canBuy = engine.player.gold >= (item.costGold ?? 0);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `reward-card rarity-${item.rarity}`;
      if (!canBuy) btn.setAttribute('aria-disabled', 'true');
      btn.innerHTML = `
        <strong>${item.title} (${item.costGold ?? 0} 金币)</strong>
        <span class="arch-mode">${item.subtitle}</span>
        <span class="arch-desc">${item.description}</span>
      `;
      btn.addEventListener('click', () => {
        if (!canBuy) return;
        this.callbacks.onBuyShop(idx);
        this.renderShop(engine);
      });
      grid.appendChild(btn);
    });
  }
}
