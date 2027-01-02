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
  EngineSnapshot,
  GameMode
} from '../core/types.ts';
import { ARCHETYPES, ARCHETYPE_LIST, RELIC_MAP, getCardDef } from '../data/index.ts';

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
  private lastDeckSig = '';
  private lastMinimapSig = '';
  private lastStatusSig = '';
  private lastPhase = '';
  private lastOverdrawCount = 0;
  private overdrawFlashUntil = 0;
  private activeTooltipUid: string | null = null;
  private isRebuildingCards = false;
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
  private lastChamberSig = '';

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

  private callbacks: HudCallbacks;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.mountDynamicHudNodes();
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
      <div id="sequence-combo-status" class="sequence-combo-status">顺序连击 0 · 滚轮旋膛 · 中键退壳</div>
    `;
    this.elArchetypeStrip.insertAdjacentElement('afterend', this.elChamberBar);
    this.elSeqStatus = this.elChamberBar.querySelector<HTMLElement>('#sequence-combo-status')!;

    this.elSynthStrip = document.createElement('div');
    this.elSynthStrip.id = 'synthesis-preview-strip';
    this.elSynthStrip.className = 'synthesis-preview-strip';
    this.elSynthStrip.setAttribute('aria-label', '卡牌双模式合成预览');
    this.elChamberBar.insertAdjacentElement('afterend', this.elSynthStrip);

    this.elChamberBar.addEventListener('click', (ev) => {
      const target = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-chamber-act]');
      if (!target || this.isAnyModalOpen()) return;
      const act = target.dataset.chamberAct;
      if (act === 'rot-left') this.callbacks.onRotateHand('left');
      else if (act === 'rot-right') this.callbacks.onRotateHand('right');
      else if (act === 'swap-01') this.callbacks.onSwapHand(0, 1);
      else if (act === 'eject-0') this.callbacks.onDiscardHand(0);
    });

    this.elTooltip = document.createElement('div');
    this.elTooltip.id = 'card-tooltip';
    this.elTooltip.className = 'card-tooltip';
    this.elTooltip.setAttribute('role', 'tooltip');
    this.elTooltip.hidden = true;
    this.cardDock.appendChild(this.elTooltip);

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
      this.endDialog
    ]) {
      dlg.addEventListener('close', () => {
        dlg.returnValue = '';
      });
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
      this.endDialog.open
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
    const p = engine.player;
    const arch = ARCHETYPES[p.archetype];
    const maxBt = engine.getMaxBulletTime();

    const activeLaw = engine.activeLawMod ?? engine.activeBattlefieldLaw;
    this.elModeBadge.textContent =
      engine.mode === 'endless'
        ? `永恒爬塔 · 第 ${engine.endlessFloor} 层`
        : activeLaw
          ? `${engine.chapter.name} · ${activeLaw.name}`
          : `${engine.chapter.name}`;
    this.elArchBadge.textContent = `${arch.name}`;

    const hpPct = Math.max(0, Math.min(100, Math.round((p.hp / Math.max(1, p.maxHp)) * 100)));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpTrack.setAttribute('aria-valuenow', String(hpPct));
    this.elHpText.textContent =
      p.shield > 0
        ? `${Math.round(p.hp)}/${Math.round(p.maxHp)} (+${Math.round(p.shield)})`
        : `${Math.round(p.hp)}/${Math.round(p.maxHp)}`;

    const btPct = Math.max(0, Math.min(100, Math.round((p.bulletTime / Math.max(1, maxBt)) * 100)));
    this.elBtFill.style.width = `${btPct}%`;
    this.elBtTrack.setAttribute('aria-valuenow', String(btPct));
    this.elBtText.textContent = `${Math.round(p.bulletTime)}`;

    this.btnBt.setAttribute('aria-pressed', String(p.bulletTimeActive));
    this.elEnergy.textContent = `能量 ${Math.floor(p.energy)}/${p.maxEnergy}`;
    this.elGold.textContent = `金币 ${p.gold}`;

    if (p.verdictStacks > 0) {
      this.elVerdict.hidden = false;
      this.elVerdict.textContent =
        p.perfectBulletTimeTimer > 0
          ? `⚡极限裁决 ${p.verdictStacks}层`
          : `裁决 ${p.verdictStacks}层`;
    } else {
      this.elVerdict.hidden = true;
    }

    // Archetype signature mechanic gauge feedback
    const snap = engine.getSnapshot();
    if (p.archetype === 'barrage') {
      this.elArchGauge.hidden = false;
      this.elArchGauge.textContent =
        snap.maxProjectileResonance > 0
          ? `弹道共振 Lv.${snap.maxProjectileResonance}`
          : '弹道共振 就绪';
      this.elArchGauge.classList.toggle('is-active', snap.maxProjectileResonance > 0);
    } else if (p.archetype === 'cascade') {
      this.elArchGauge.hidden = false;
      this.elArchGauge.textContent = `衍生连击 ${snap.cascadeStreak}/10`;
      this.elArchGauge.classList.toggle('is-active', snap.cascadeStreak >= 3);
    } else if (p.archetype === 'swarm') {
      this.elArchGauge.hidden = false;
      const focusTag = snap.swarmFocusActive ? '集火锁定' : '蜂群待命';
      this.elArchGauge.textContent =
        snap.swarmLinkCount > 0
          ? `${focusTag} · 光束×${snap.swarmLinkCount}`
          : focusTag;
      this.elArchGauge.classList.toggle(
        'is-active',
        snap.swarmFocusActive || snap.swarmLinkCount > 0
      );
    } else if (p.archetype === 'verdict') {
      this.elArchGauge.hidden = false;
      this.elArchGauge.textContent = snap.perfectBulletTimeActive
        ? '极限时停 触发!'
        : snap.verdictExecutePreview > 0
          ? `拔刀预估 ${formatBigNumber(snap.verdictExecutePreview)}`
          : '贴弹慢放 蓄印';
      this.elArchGauge.classList.toggle('is-active', snap.perfectBulletTimeActive);
    } else {
      this.elArchGauge.hidden = true;
    }

    if (snap.lastShotStreak > 0) {
      this.elLastShotBadge.hidden = false;
      this.elLastShotBadge.textContent = `末发连击 ×${snap.lastShotStreak}`;
    } else {
      this.elLastShotBadge.hidden = true;
    }

    this.btnShop.hidden = engine.currentRoom.type !== 'shop' || engine.phase !== 'playing';

    const roomNames: Record<string, string> = {
      start: '起点房',
      combat: '战斗房',
      hazard: '机关房',
      treasure: '宝箱遗物房',
      shop: '商店/熔炉房',
      elite: '精英房',
      boss: '章末 BOSS 房',
      gauntlet: '双精英车轮战房',
      forge_altar: '卡牌锻造祭坛',
      law_switch: '动态法则切换房'
    };
    this.elRoomLabel.textContent = roomNames[engine.currentRoom.type] ?? engine.currentRoom.type;
    const condensed = engine.projectiles.getCondensedCount();
    this.elPerfBadge.textContent =
      condensed > 0
        ? `弹幕 ${engine.projectiles.activeCount} (聚合 ${condensed})`
        : `弹幕 ${engine.projectiles.activeCount}`;

    this.elSummary.textContent = `${this.elModeBadge.textContent}，${this.elRoomLabel.textContent}，剩余敌人 ${engine.enemies.length}，生命 ${Math.round(p.hp)}。`;

    this.syncMinimap(engine);
    this.syncOverdrawFlash(snap.cardsOverdrawn, snap.overdrawFlashActive);
    this.syncArchetypeStrip(engine, snap);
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
    this.lastDeckSig = '';
  }

  public clearSynthesisMode(): void {
    if (!this.synthesisMode && !this.selectedSynthUid) return;
    this.synthesisMode = false;
    this.selectedSynthUid = null;
    this.lastDeckSig = '';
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
      this.lastDeckSig = '';
      return;
    }
    if (this.selectedSynthUid) {
      const selIdx = engine.deck.hand.findIndex((c) => c.uid === this.selectedSynthUid);
      if (selIdx >= 0 && selIdx !== idx && engine.previewSynthesis(selIdx, idx)) {
        const ok = this.callbacks.onFuseHandPair(selIdx, idx);
        if (ok) {
          this.synthesisMode = false;
          this.selectedSynthUid = null;
          this.lastDeckSig = '';
          this.announce('手牌合成成功！锻造牌已加入手牌。');
        }
        return;
      }
    }
    this.selectedSynthUid = card.uid;
    this.lastDeckSig = '';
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
    this.cardDock.classList.toggle('overdraw-flash', showFlash);
  }

  private syncArchetypeStrip(engine: GameEngine, snap: EngineSnapshot = engine.getSnapshot()): void {
    const p = engine.player;
    const st = engine.getStats();
    const arch = ARCHETYPES[p.archetype];
    const cardsOverdrawn = snap.cardsOverdrawn;
    const ephCount = engine.deck.hand.filter(
      (c) => getCardDef(c.defId).lifecycle === 'EPHEMERAL'
    ).length;
    const verdictPreview =
      p.archetype === 'verdict' ? Math.round(engine.estimateVerdictSlashDamage()) : 0;

    const mag = p.magazine;
    const heatPct = Math.max(
      0,
      Math.min(100, Math.round((mag.barrelHeat / Math.max(1, mag.maxHeat)) * 100))
    );
    const weaponSig = snap.weaponStance
      ? `${snap.weaponStance.stanceId}:${snap.weaponStance.sustainedShots}`
      : '';
    const sig = `${p.archetype}|${p.comboCount}|${p.activeMods.length}|${st.bonusProjectiles}|${st.bounceAdd}|${heatPct}|${mag.comboTier}|${ephCount}|${engine.stats.ephemeralGenerated}|${cardsOverdrawn}|${engine.summons.length}|${st.summonCap}|${p.verdictStacks}|${verdictPreview}|${weaponSig}|${snap.summonGraveyardCount}|${snap.rearCritGuaranteed ? 1 : 0}|${snap.totalGrowthStacks}|${snap.maxGrowthStacks}|${snap.spendPointsReady}`;
    if (sig === this.lastStatusSig) return;
    this.lastStatusSig = sig;

    const overdrawMetric = `<span class="strip-metric strip-overdraw${cardsOverdrawn > 0 ? ' is-active' : ''}" id="hud-overdraw-metric">爆牌 <strong>${cardsOverdrawn}</strong></span>`;
    const contextualPills: string[] = [];
    if (snap.weaponStance) {
      const shotsSuffix =
        snap.weaponStance.sustainedShots > 0 ? ` · 连射 ${snap.weaponStance.sustainedShots}` : '';
      contextualPills.push(
        `<span class="strip-metric strip-pill strip-pill-weapon" id="hud-weapon-stance-pill">姿态 <strong>${snap.weaponStance.name}</strong>${shotsSuffix}</span>`
      );
    }
    if (snap.summonGraveyardCount > 0) {
      contextualPills.push(
        `<span class="strip-metric strip-pill strip-pill-graveyard" id="hud-graveyard-pill">召唤墓地 <strong>${snap.summonGraveyardCount}</strong></span>`
      );
    }
    if (snap.rearCritGuaranteed) {
      contextualPills.push(
        `<span class="strip-metric strip-pill strip-pill-backstab" id="hud-rear-crit-pill">背刺必暴 <strong>就绪</strong></span>`
      );
    }
    if (snap.totalGrowthStacks > 0) {
      const maxSuffix = snap.maxGrowthStacks > 0 ? ` (最高${snap.maxGrowthStacks})` : '';
      contextualPills.push(
        `<span class="strip-metric strip-pill strip-pill-growth" id="hud-growth-pill">成长 <strong>${snap.totalGrowthStacks}层</strong>${maxSuffix}</span>`
      );
    }
    if (snap.spendPointsReady > 0) {
      contextualPills.push(
        `<span class="strip-metric strip-pill strip-pill-spend" id="hud-spend-points-pill">耗点就绪 <strong>${snap.spendPointsReady}张</strong> (${snap.verdictStacks}点)</span>`
      );
    }
    const contextualPillsHtml = contextualPills.join('');

    if (p.archetype === 'barrage') {
      const heatStatus =
        heatPct >= 75 ? '过热软限' : heatPct >= 40 ? '枪管升温' : '枪管凉爽';
      const comboLabel =
        mag.comboTier >= 2
          ? '引信+加速 就绪'
          : mag.comboTier === 1
            ? '引信已点燃'
            : '待起手';
      this.elArchetypeStrip.innerHTML = `
        <span class="strip-title" style="color:${arch.accentColor}">${arch.name} · 弹夹膛位顺序</span>
        <span class="strip-metric strip-bar-wrap">
          枪管热量 <strong>${heatStatus}</strong>
          <span class="strip-bar-track" aria-hidden="true"><span class="strip-bar-fill heat-bar-fill${heatPct >= 75 ? ' is-hot' : ''}" style="width:${heatPct}%"></span></span>
        </span>
        <span class="strip-metric${mag.comboTier >= 2 ? ' strip-highlight' : ''}">弹夹连段 <strong>${comboLabel}</strong></span>
        <span class="strip-metric">拖拽手牌或按 <strong>Z / R</strong> 调序</span>
        ${overdrawMetric}
        ${contextualPillsHtml}
      `;
    } else if (p.archetype === 'cascade') {
      this.elArchetypeStrip.innerHTML = `
        <span class="strip-title" style="color:${arch.accentColor}">${arch.name} · ${arch.playModeLabel}</span>
        <span class="strip-metric">连击 <strong>${p.comboCount}</strong></span>
        <span class="strip-metric">手中临时牌 <strong>${ephCount}</strong> 张</span>
        <span class="strip-metric">累计衍生 <strong>${engine.stats.ephemeralGenerated}</strong></span>
        ${overdrawMetric}
        ${contextualPillsHtml}
      `;
    } else if (p.archetype === 'swarm') {
      const cap = Math.max(1, st.summonCap);
      const pct = Math.min(100, Math.round((engine.summons.length / cap) * 100));
      this.elArchetypeStrip.innerHTML = `
        <span class="strip-title" style="color:${arch.accentColor}">${arch.name} · ${arch.playModeLabel}</span>
        <span class="strip-metric strip-bar-wrap">
          召唤上限 <strong>${engine.summons.length}/${cap}</strong>
          <span class="strip-bar-track" aria-hidden="true"><span class="strip-bar-fill" style="width:${pct}%"></span></span>
        </span>
        <span class="strip-metric">连击 <strong>${p.comboCount}</strong></span>
        ${overdrawMetric}
        ${contextualPillsHtml}
      `;
    } else {
      const readySlash = p.verdictStacks >= 2;
      this.elArchetypeStrip.innerHTML = `
        <span class="strip-title" style="color:${arch.accentColor}">${arch.name} · ${arch.playModeLabel}</span>
        <span class="strip-metric">裁决印 <strong>${p.verdictStacks}</strong> 层</span>
        <span class="strip-metric${readySlash ? ' strip-highlight' : ''}">
          拔刀斩预估 <strong>${formatBigNumber(verdictPreview)}</strong>${readySlash ? ' · 退出慢放即斩' : ''}
        </span>
        <span class="strip-metric">连击 <strong>${p.comboCount}</strong></span>
        ${overdrawMetric}
        ${contextualPillsHtml}
      `;
    }
  }

  private syncChamberBar(engine: GameEngine): void {
    const sc = engine.sequenceCombo;
    const empowered = sc.hasPendingEmpowerment();
    const pending = sc.getPendingEmpowerment();
    const sig = `${sc.comboLength}|${empowered ? pending.charges : 0}|${sc.roomDiscardCount}|${sc.swapRotateStacks}|${sc.parityFlipTimer > 0 ? 1 : 0}|${sc.lastTriggerLabel}`;
    if (sig === this.lastChamberSig) return;
    this.lastChamberSig = sig;

    const parts: string[] = [`顺序连击 <strong>${sc.comboLength}</strong>`];
    if (sc.lastTriggerLabel) {
      parts.push(`<span class="seq-badge">${sc.lastTriggerLabel}</span>`);
    }
    if (empowered) {
      parts.push(`<span class="seq-badge seq-empowered">下一发充能×${pending.charges}</span>`);
    }
    if (sc.roomDiscardCount > 0) {
      parts.push(`本房退壳 <strong>${sc.roomDiscardCount}</strong>`);
    }
    if (sc.swapRotateStacks > 0) {
      parts.push(`调膛蓄能 <strong>${sc.swapRotateStacks}</strong>`);
    }
    if (sc.parityFlipTimer > 0) {
      parts.push(`<span class="seq-badge">奇偶翻倍</span>`);
    }
    this.elSeqStatus.innerHTML = parts.join(' · ');
  }

  private showCardTooltip(
    btn: HTMLButtonElement,
    card: CardInstance,
    fromAnchored: boolean,
    engine: GameEngine
  ): void {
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
    const ballistics =
      !fromAnchored && (def.ballistics || engine.player.archetype === 'barrage')
        ? resolveBallisticsForCard(def)
        : null;
    const ballisticRow = ballistics
      ? (() => {
          const cues = getQualitativeBallisticsCues(ballistics);
          return `
            <div class="tooltip-ballistics">
              <span class="ballistic-cue role">${cues.roleLabel}</span>
              <span class="ballistic-cue">${cues.caliberLabel}</span>
              <span class="ballistic-cue">${cues.recoilLabel}</span>
              <span class="ballistic-cue">${cues.heatLabel}</span>
              <span class="ballistic-cue">${cues.cadenceLabel}</span>
            </div>
          `;
        })()
      : '';
    const displayDesc = resolveCardTooltipDescription(def, ballistics);
    const forgeLine =
      card.fusionTier && card.fusionTier > 0
        ? `<div class="tooltip-meta"><span class="tooltip-ready">⚒ 锻造阶位 T${card.fusionTier} · 持续时长 ×${(card.durationScale ?? 1).toFixed(2)}</span></div>`
        : '';

    const telemetryRows: string[] = [];
    const growthStacks = Math.max(0, Math.floor(card.growthStacks ?? 0));
    if (growthStacks > 0) {
      const growthScale = computeGrowthScale(growthStacks);
      telemetryRows.push(
        `<div class="tooltip-telemetry-row is-growth">成长层数 <strong>+${growthStacks}</strong> · 实时威力 <strong>×${growthScale.toFixed(2)}</strong></div>`
      );
    } else if (def.effects.cardGrowth) {
      const maxG = def.effects.cardGrowth.maxStacks ?? MAX_CARD_GROWTH_STACKS;
      telemetryRows.push(
        `<div class="tooltip-telemetry-row is-growth">成长潜能：当前 <strong>0/${maxG}</strong> 层（基础 ×1.00）</div>`
      );
    }

    if (def.effects.spendPoints) {
      const spend = computeSpendPointsOutcome(engine.player.verdictStacks, def.effects.spendPoints);
      if (spend.spent > 0) {
        const payouts: string[] = [];
        if (spend.damageMul > 1) payouts.push(`伤害 ×${spend.damageMul.toFixed(2)}`);
        if (spend.shieldGain > 0) payouts.push(`护盾 +${spend.shieldGain}`);
        if (spend.energyGain > 0) payouts.push(`能量 +${Number(spend.energyGain.toFixed(1))}`);
        if (spend.drawCount > 0) payouts.push(`抽牌 +${spend.drawCount}`);
        if (spend.growthStacksToInfuse > 0) {
          payouts.push(`成长注能 +${spend.growthStacksToInfuse}层`);
        }
        telemetryRows.push(
          `<div class="tooltip-telemetry-row is-spend is-ready">耗点预估（消耗 <strong>${spend.spent}</strong>/${engine.player.verdictStacks} 点，余 ${spend.remaining}）：<strong>${payouts.join(' · ') || '已就绪'}</strong></div>`
        );
      } else {
        const minSpend = Math.max(1, Math.floor(def.effects.spendPoints.minSpend ?? 1));
        telemetryRows.push(
          `<div class="tooltip-telemetry-row is-spend">耗点预估：需至少 <strong>${minSpend}</strong> 点（当前 ${engine.player.verdictStacks} 点，暂按基础效果打出）</div>`
        );
      }
    }
    const telemetryBlock =
      telemetryRows.length > 0
        ? `<div class="tooltip-telemetry">${telemetryRows.join('')}</div>`
        : '';

    this.elTooltip.innerHTML = `
      <div class="tooltip-head">
        <strong class="tooltip-title">${def.name}${card.upgradeLevel > 0 ? ` +${card.upgradeLevel}` : ''}</strong>
        <span class="tooltip-pill">${lifeLabel} · ${catLabel}${recoilLabel ? ` · ${recoilLabel}` : ''}</span>
      </div>
      <div class="tooltip-meta">
        <span>${costLabel}</span>
        <span>${statusLine}</span>
        <span class="${ready ? 'tooltip-ready' : 'tooltip-blocked'}">${ready ? '可打出' : '条件未满'}</span>
      </div>
      ${forgeLine}
      ${telemetryBlock}
      ${ballisticRow}
      <p class="tooltip-desc">${displayDesc}</p>
    `;
    this.elTooltip.hidden = false;
    this.activeTooltipUid = card.uid;
    btn.setAttribute('aria-describedby', 'card-tooltip');

    const dockRect = this.cardDock.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const tipWidth = Math.min(340, Math.max(220, this.elTooltip.offsetWidth || 300));
    const centerX = btnRect.left - dockRect.left + btnRect.width * 0.5;
    const clampedLeft = Math.max(8, Math.min(dockRect.width - tipWidth - 8, centerX - tipWidth * 0.5));
    this.elTooltip.style.left = `${Math.round(clampedLeft)}px`;
  }

  private hideCardTooltip(): void {
    this.elTooltip.hidden = true;
    this.activeTooltipUid = null;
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

  private buildCardTelemetryBadges(
    card: CardInstance,
    def: CardDef,
    verdictStacks: number
  ): string {
    return formatCardTelemetryBadges(card, def, verdictStacks);
  }

  private syncCards(engine: GameEngine): void {
    if (
      this.selectedSynthUid &&
      !engine.deck.hand.some((c) => c.uid === this.selectedSynthUid)
    ) {
      this.selectedSynthUid = null;
    }

    const eQuarter = Math.floor(engine.player.energy * 4);
    const synthFlash = engine.lastSynthesisFlashTimer > 0 ? 1 : 0;
    const sig = [
      eQuarter,
      engine.player.archetype,
      engine.player.magazine.comboTier,
      engine.player.bulletTimeActive ? 1 : 0,
      engine.player.verdictStacks,
      engine.deck.drawPile.length,
      engine.deck.discardPile.length,
      engine.deck.exhaustCount,
      engine.sequenceCombo.hasPendingEmpowerment() ? 1 : 0,
      this.synthesisMode ? 1 : 0,
      this.selectedSynthUid ?? '',
      engine.pendingSequenceCard?.defId ?? '',
      engine.stats.cardsSynthesized,
      synthFlash,
      engine.deck.anchored
        .map(
          (c) =>
            `${c.uid}:${c.upgradeLevel}:${Math.ceil(c.cooldownRemaining * 5)}:${c.growthStacks ?? 0}`
        )
        .join(','),
      engine.deck.hand
        .map(
          (c) =>
            `${c.uid}:${c.upgradeLevel}:${c.remainingUses ?? 'inf'}:${c.playsUntilExpire ?? 'n'}:${c.killCharge}:${c.fusionTier ?? 0}:${c.durationScale ?? 1}:${c.growthStacks ?? 0}`
        )
        .join(',')
    ].join('|');

    if (sig === this.lastDeckSig) return;
    this.lastDeckSig = sig;

    const synthPairs = engine.getSynthesisPairs();
    const pairUidSet = new Set<string>();
    for (const p of synthPairs) {
      pairUidSet.add(p.uidA);
      pairUidSet.add(p.uidB);
    }
    const selectedIdx = this.selectedSynthUid
      ? engine.deck.hand.findIndex((c) => c.uid === this.selectedSynthUid)
      : -1;

    this.renderSynthesisStrip(engine, synthPairs, selectedIdx);

    const activeEl = document.activeElement as HTMLElement | null;
    const focusedUid = activeEl?.dataset?.cardUid ?? null;
    const preservedTooltipUid = this.activeTooltipUid;
    this.isRebuildingCards = true;

    this.elPileCounts.textContent = `抽牌 ${engine.deck.drawPile.length} / 弃牌 ${engine.deck.discardPile.length} / 消耗 ${engine.deck.exhaustCount}`;

    let restoreFocusBtn: HTMLButtonElement | null = null;
    let activeTooltipCard: { btn: HTMLButtonElement; card: CardInstance; anchored: boolean } | null = null;

    const attachCardInteractions = (
      btn: HTMLButtonElement,
      card: CardInstance,
      fromAnchored: boolean
    ) => {
      btn.dataset.cardUid = card.uid;
      btn.addEventListener('mouseenter', () => {
        this.showCardTooltip(btn, card, fromAnchored, engine);
      });
      btn.addEventListener('mouseleave', () => {
        if (!this.isRebuildingCards && document.activeElement !== btn) {
          this.hideCardTooltip();
        }
      });
      btn.addEventListener('focus', () => {
        if (!this.isRebuildingCards) {
          this.showCardTooltip(btn, card, fromAnchored, engine);
        }
      });
      btn.addEventListener('blur', () => {
        if (!this.isRebuildingCards) {
          this.hideCardTooltip();
        }
      });
      btn.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          this.hideCardTooltip();
        }
      });
      if (focusedUid === card.uid) restoreFocusBtn = btn;
      if (preservedTooltipUid === card.uid) {
        activeTooltipCard = { btn, card, anchored: fromAnchored };
      }
    };

    this.elAnchored.innerHTML = '';
    engine.deck.anchored.forEach((card, idx) => {
      const def = getCardDef(card.defId);
      const key = idx === 0 ? 'Q' : 'E';
      const ready = engine.canPlayCard(card, true);
      const catLabel = CARD_CATEGORY_LABELS[def.category] ?? def.category;
      const maxCd = Math.max(0.5, def.cooldownSec ?? 3);
      const cdPct = card.cooldownRemaining > 0
        ? Math.max(0, Math.min(100, Math.round((card.cooldownRemaining / maxCd) * 100)))
        : 0;
      const progressPct = card.cooldownRemaining > 0
        ? 100 - cdPct
        : def.cost > 0
          ? Math.min(100, Math.round((engine.player.energy / def.cost) * 100))
          : 100;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `card-btn lifecycle-${def.lifecycle}${card.cooldownRemaining > 0 ? ' is-cooling' : ''}`;
      if (!ready) btn.setAttribute('aria-disabled', 'true');
      const anchoredTelemetryBadges = this.buildCardTelemetryBadges(
        card,
        def,
        engine.player.verdictStacks
      );
      btn.innerHTML = `
        <span class="card-cd-overlay" style="height:${cdPct}%" aria-hidden="true"></span>
        <div class="card-head"><span class="card-key">[${key}] ∞固定</span><span class="card-cost">${card.cooldownRemaining > 0 ? `${card.cooldownRemaining.toFixed(1)}s` : `${def.cost}费`}</span></div>
        <div class="card-name">${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}</div>
        <div class="card-meta">${catLabel}</div>
        ${anchoredTelemetryBadges}
        <div class="card-progress-track" aria-hidden="true"><div class="card-progress-fill${ready ? ' ready' : ''}" style="width:${progressPct}%"></div></div>
      `;
      btn.addEventListener('click', () => {
        if (ready) this.callbacks.onPlayAnchored(idx);
      });
      attachCardInteractions(btn, card, true);
      this.elAnchored.appendChild(btn);
    });

    this.elHand.innerHTML = '';
    const hand = engine.deck.hand;
    const isBarrageMag = engine.player.archetype === 'barrage';
    const comboLinks = detectComboPairLinks(hand, getCardDef);
    const linkByFromIndex = new Map(comboLinks.map((l) => [l.fromIndex, l]));
    const firstPlayableIdx = hand.findIndex((c) => engine.canPlayCard(c, false));
    const chamberIdx = hand.length > 0 ? (firstPlayableIdx >= 0 ? firstPlayableIdx : 0) : -1;
    const isFinalMagazineRound = hand.length === 1;

    hand.forEach((card, idx) => {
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

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.draggable = true;
      btn.dataset.handIndex = String(idx);
      const slotRoleClass =
        idx === 0
          ? engine.sequenceCombo.hasPendingEmpowerment()
            ? ' slot-chamber-lead slot-empowered'
            : ' slot-chamber-lead'
          : idx % 2 === 1
            ? ' slot-odd'
            : ' slot-even';
      btn.className = `card-btn lifecycle-${def.lifecycle} rarity-${def.rarity}${lowWarn ? ' card-warn-low' : ''}${slotRoleClass}${isChambered ? ' is-chambered' : ''}${isChamberFront ? ' is-chamber-front' : ''}${lastBulletWarn ? ' magazine-last-bullet' : ''}${isForged ? ' is-forged' : ''}${isSynthSelected ? ' synth-selected' : ''}${isSynthCompatible ? ' synth-compatible' : ''}${hasSynthPair ? ' has-synth-pair' : ''}`;
      btn.dataset.magazineOrder = String(idx + 1);
      if (isChambered) btn.dataset.chambered = 'true';
      if (!playable && !this.synthesisMode) btn.setAttribute('aria-disabled', 'true');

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
        progressPct = Math.min(100, Math.round((engine.player.energy / def.cost) * 100));
      }

      const slotBadge = idx === 0 ? '首' : idx % 2 === 1 ? '奇' : '偶';
      const chamberBadge = isChambered
        ? `<span class="chamber-badge">${isFinalMagazineRound ? '尾弹!' : '膛内'}</span>`
        : '';

      const telemetryBadges = this.buildCardTelemetryBadges(
        card,
        def,
        engine.player.verdictStacks
      );

      btn.innerHTML = `
        <div class="card-head">
          <span class="card-key"><span class="card-order-pip" aria-hidden="true">#${idx + 1}</span> ${isChamberFront ? `★[${idx + 1}${slotBadge}]` : `[${idx + 1}${slotBadge}]`} ${tag}</span>
          <span class="card-cost">${costText}</span>
        </div>
        <div class="card-name">${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}${chamberBadge}</div>
        <div class="card-meta">${badge} · ${catLabel}${hasSynthPair ? ' · ⚒' : ''}</div>
        ${telemetryBadges}
        <div class="card-progress-track" aria-hidden="true"><div class="card-progress-fill${playable ? ' ready' : ''}" style="width:${progressPct}%"></div></div>
      `;
      btn.addEventListener('click', () => {
        if (this.synthesisMode) {
          this.handleSynthesisCardPick(engine, idx, card);
          this.syncCards(engine);
          return;
        }
        if (playable) this.callbacks.onPlayHand(idx);
      });
      btn.addEventListener('dragstart', (ev) => {
        this.dragSourceIdx = idx;
        btn.classList.add('is-dragging');
        if (ev.dataTransfer) {
          ev.dataTransfer.effectAllowed = 'move';
          ev.dataTransfer.setData('text/plain', String(idx));
        }
      });
      btn.addEventListener('dragover', (ev) => {
        if (this.dragSourceIdx === null || this.dragSourceIdx === idx) return;
        ev.preventDefault();
        btn.classList.add('is-drop-target');
      });
      btn.addEventListener('dragleave', () => {
        btn.classList.remove('is-drop-target');
      });
      btn.addEventListener('drop', (ev) => {
        ev.preventDefault();
        btn.classList.remove('is-drop-target');
        const fromIdx =
          this.dragSourceIdx ??
          Number.parseInt(ev.dataTransfer?.getData('text/plain') ?? '', 10);
        this.dragSourceIdx = null;
        if (Number.isInteger(fromIdx) && fromIdx !== idx) {
          this.callbacks.onReorderHand(fromIdx, idx);
        }
      });
      btn.addEventListener('dragend', () => {
        this.dragSourceIdx = null;
        btn.classList.remove('is-dragging', 'is-drop-target');
      });
      btn.addEventListener('mousedown', (ev) => {
        if (ev.button === 1) {
          ev.preventDefault();
        }
      });
      btn.addEventListener('auxclick', (ev) => {
        if (ev.button === 1) {
          ev.preventDefault();
          if (!this.isAnyModalOpen() && engine.phase === 'playing') {
            this.callbacks.onDiscardHand(idx);
          }
        }
      });
      attachCardInteractions(btn, card, false);
      this.elHand.appendChild(btn);

      const link = linkByFromIndex.get(idx);
      if (link) {
        const conn = document.createElement('span');
        conn.className = `magazine-link-connector tier-${link.tier}`;
        conn.setAttribute('aria-hidden', 'true');
        conn.title = `顺序连携：#${idx + 1} → #${idx + 2} (${link.label})`;
        conn.innerHTML = `<span class="link-line"></span><span class="link-tag">${link.label}</span><span class="link-line"></span>`;
        this.elHand.appendChild(conn);
      }
    });

    if (restoreFocusBtn) {
      (restoreFocusBtn as HTMLButtonElement).focus({ preventScroll: true });
    }
    this.isRebuildingCards = false;
    if (activeTooltipCard) {
      const target = activeTooltipCard as { btn: HTMLButtonElement; card: CardInstance; anchored: boolean };
      this.showCardTooltip(target.btn, target.card, target.anchored, engine);
    } else if (preservedTooltipUid) {
      this.hideCardTooltip();
    }
  }

  private renderSynthesisStrip(
    engine: GameEngine,
    pairs: ReturnType<GameEngine['getSynthesisPairs']>,
    selectedIdx: number
  ): void {
    const topPair = pairs[0] ?? null;
    const flashActive = engine.lastSynthesisFlashTimer > 0 && Boolean(engine.lastSynthesizedCardId);
    this.elSynthStrip.classList.toggle('is-active', this.synthesisMode);
    this.elSynthStrip.classList.toggle('is-flashing', flashActive);

    let previewHtml = '';
    if (flashActive && engine.lastSynthesizedCardId) {
      const forgedDef = getCardDef(engine.lastSynthesizedCardId);
      previewHtml = `<span class="synth-flash-badge">✦ 锻造完成</span> <strong>${forgedDef.name}</strong> 已加入手牌（累计合成 ${engine.stats.cardsSynthesized}）`;
    } else if (this.synthesisMode && selectedIdx >= 0) {
      const selDef = getCardDef(engine.deck.hand[selectedIdx].defId);
      const compatCount = engine.deck.hand.filter(
        (_, i) => i !== selectedIdx && Boolean(engine.previewSynthesis(selectedIdx, i))
      ).length;
      previewHtml = `已选 <strong>${selDef.name}</strong> · ${
        compatCount > 0
          ? `点击高亮手牌（${compatCount} 张兼容）立即合成`
          : '暂无兼容配对，点其他牌重新选择'
      }`;
    } else if (topPair) {
      const defA = getCardDef(engine.deck.hand[topPair.indexA].defId);
      const defB = getCardDef(engine.deck.hand[topPair.indexB].defId);
      const resDef = getCardDef(topPair.match.resultCardId);
      const modeTag = topPair.match.mode === 'recipe' ? '配方' : '标签融合';
      previewHtml = `<span class="synth-mode-pill">${modeTag}</span> ${defA.name} + ${defB.name} → <strong>${resDef.name}</strong> <span class="synth-stats">威力×${topPair.match.estimatedPowerMul.toFixed(2)} · 时长×${topPair.match.durationScale.toFixed(2)}</span>`;
    } else if (engine.pendingSequenceCard) {
      const seqDef = getCardDef(engine.pendingSequenceCard.defId);
      previewHtml = `<span class="synth-mode-pill">连锁待机</span> 已蓄能 <strong>${seqDef.name}</strong>，打出下一张兼容牌将自动合成`;
    } else {
      previewHtml = `双模式合成：按 <strong>[C]</strong> 选两张手牌锻造，或连续打出兼容牌触发自动合成`;
    }

    this.elSynthStrip.innerHTML = `
      <div class="synth-controls">
        <button id="btn-synth-toggle" type="button" class="synth-btn${this.synthesisMode ? ' active' : ''}" aria-pressed="${String(this.synthesisMode)}">
          ${this.synthesisMode ? '[C] 退出合成' : '[C] 合成模式'}
        </button>
        <button id="btn-synth-quick" type="button" class="synth-btn synth-btn-quick" ${topPair ? '' : 'disabled'}>
          [V] 快捷合成${pairs.length > 0 ? ` (${pairs.length})` : ''}
        </button>
      </div>
      <div id="synth-preview-text" class="synth-preview-text">${previewHtml}</div>
    `;

    const toggleBtn = this.elSynthStrip.querySelector<HTMLButtonElement>('#btn-synth-toggle');
    toggleBtn?.addEventListener('click', () => {
      this.toggleSynthesisMode();
      this.syncCards(engine);
    });

    const quickBtn = this.elSynthStrip.querySelector<HTMLButtonElement>('#btn-synth-quick');
    quickBtn?.addEventListener('click', () => {
      if (this.callbacks.onQuickFuse()) {
        this.synthesisMode = false;
        this.selectedSynthUid = null;
        this.lastDeckSig = '';
        this.syncCards(engine);
        this.announce('快捷合成成功！锻造牌已加入手牌。');
      }
    });
  }

  private syncMagazineTelemetry(engine: GameEngine): void {
    const tac = engine.tactile;
    const hand = engine.deck.hand;
    const isFinalRound = hand.length === 1;
    const firstPlayableIdx = hand.findIndex((c) => engine.canPlayCard(c, false));
    const chamberIdx = hand.length > 0 ? (firstPlayableIdx >= 0 ? firstPlayableIdx : 0) : -1;

    if (chamberIdx >= 0) {
      const chamberDef = getCardDef(hand[chamberIdx].defId);
      this.elMagChamber.textContent = isFinalRound
        ? `尾弹警告 · #1 ${chamberDef.name}`
        : `膛内 #${chamberIdx + 1} · ${chamberDef.name}`;
    } else {
      this.elMagChamber.textContent = '空仓 · 换弹中';
    }
    this.elMagChamber.classList.toggle('is-last-bullet', isFinalRound);
    this.elMagChamber.classList.toggle('is-combo-pulse', tac.comboPulseSec > 0);

    const recoilPct = Math.max(0, Math.min(100, Math.round(tac.recoilLevel * 100)));
    const band = tac.getRecoilBand();
    this.elRecoilFill.style.width = `${recoilPct}%`;
    this.elRecoilFill.className = `mag-recoil-fill band-${band}`;
    this.elRecoilTrack.setAttribute('aria-valuenow', String(recoilPct));
    this.elRecoilLabel.textContent =
      band === 'overload' ? '过载' : band === 'kick' ? '后坐' : '稳定';
    this.elRecoilLabel.className = `mag-gauge-state band-${band}`;

    const reloadPct = Math.max(0, Math.min(100, Math.round(tac.reloadProgress * 100)));
    this.elReloadFill.style.width = `${reloadPct}%`;
    this.elReloadFill.classList.toggle('is-reloading', tac.reloadActive);
    this.elReloadFill.classList.toggle('is-snapped', !tac.reloadActive && tac.reloadSnapFlashSec > 0);
    this.elReloadTrack.setAttribute('aria-valuenow', String(reloadPct));
    this.elReloadLabel.textContent = tac.reloadActive
      ? '换弹中'
      : tac.reloadSnapFlashSec > 0
        ? '咔嗒上膛'
        : '就绪';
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
