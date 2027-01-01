import { formatBigNumber } from '../core/bignum.ts';
import type { GameEngine } from '../core/engine.ts';
import type { ArchetypeId, GameMode } from '../core/types.ts';
import { ARCHETYPES, ARCHETYPE_LIST, RELIC_MAP, getCardDef } from '../data/index.ts';

export interface HudCallbacks {
  onStartRun: (mode: GameMode, archetype: ArchetypeId) => void;
  onPlayAnchored: (index: number) => void;
  onPlayHand: (index: number) => void;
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
  private lastPhase = '';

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
    this.elArchGauge = document.createElement('span');
    this.elArchGauge.id = 'archetype-gauge-badge';
    this.elArchGauge.className = 'pill pill-gauge';
    this.elArchGauge.hidden = true;
    this.elVerdict.insertAdjacentElement('afterend', this.elArchGauge);
    this.bindStaticEvents();
    this.renderArchetypeSelector();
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

    this.elModeBadge.textContent =
      engine.mode === 'endless'
        ? `永恒爬塔 · 第 ${engine.endlessFloor} 层`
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

    this.btnShop.hidden = engine.currentRoom.type !== 'shop' || engine.phase !== 'playing';

    const roomNames: Record<string, string> = {
      start: '起点房',
      combat: '战斗房',
      hazard: '机关房',
      treasure: '宝箱遗物房',
      shop: '商店/熔炉房',
      elite: '精英房',
      boss: '章末 BOSS 房'
    };
    this.elRoomLabel.textContent = roomNames[engine.currentRoom.type] ?? engine.currentRoom.type;
    const condensed = engine.projectiles.getCondensedCount();
    this.elPerfBadge.textContent =
      condensed > 0
        ? `弹幕 ${engine.projectiles.activeCount} (聚合 ${condensed})`
        : `弹幕 ${engine.projectiles.activeCount}`;

    this.elSummary.textContent = `${this.elModeBadge.textContent}，${this.elRoomLabel.textContent}，剩余敌人 ${engine.enemies.length}，生命 ${Math.round(p.hp)}。`;

    this.syncMinimap(engine);
    this.syncCards(engine);
    this.syncModals(engine);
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
    for (const r of engine.player.relics.slice(0, 6)) {
      const def = RELIC_MAP.get(r.id);
      if (!def) continue;
      const chip = document.createElement('span');
      chip.className = 'relic-chip';
      chip.textContent = r.stacks > 1 ? `${def.name}×${r.stacks}` : def.name;
      this.elRelicStrip.appendChild(chip);
    }
  }

  private syncCards(engine: GameEngine): void {
    const eFloor = Math.floor(engine.player.energy);
    const sig = [
      eFloor,
      engine.player.bulletTimeActive ? 1 : 0,
      engine.deck.drawPile.length,
      engine.deck.discardPile.length,
      engine.deck.exhaustCount,
      engine.deck.anchored
        .map((c) => `${c.uid}:${c.upgradeLevel}:${Math.ceil(c.cooldownRemaining * 4)}`)
        .join(','),
      engine.deck.hand
        .map(
          (c) =>
            `${c.uid}:${c.upgradeLevel}:${c.remainingUses ?? 'inf'}:${c.playsUntilExpire ?? 'n'}:${c.killCharge}`
        )
        .join(',')
    ].join('|');

    if (sig === this.lastDeckSig) return;
    this.lastDeckSig = sig;

    this.elPileCounts.textContent = `抽牌 ${engine.deck.drawPile.length} / 弃牌 ${engine.deck.discardPile.length} / 消耗 ${engine.deck.exhaustCount}`;

    this.elAnchored.innerHTML = '';
    engine.deck.anchored.forEach((card, idx) => {
      const def = getCardDef(card.defId);
      const key = idx === 0 ? 'Q' : 'E';
      const ready = engine.canPlayCard(card, true);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `card-btn lifecycle-${def.lifecycle}`;
      if (!ready) btn.setAttribute('aria-disabled', 'true');
      btn.innerHTML = `
        <div class="card-head"><span class="card-key">[${key}] ∞固定</span><span class="card-cost">${card.cooldownRemaining > 0 ? `${card.cooldownRemaining.toFixed(1)}s` : `${def.cost}费`}</span></div>
        <div class="card-name">${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}</div>
        <div class="card-meta">${def.category}</div>
      `;
      btn.addEventListener('click', () => {
        if (ready) this.callbacks.onPlayAnchored(idx);
      });
      this.elAnchored.appendChild(btn);
    });

    const specialLabels: Record<string, string> = {
      AUTO_ON_DRAW: '抽即触发',
      PASSIVE_IN_HAND: '手持光环',
      BLOOD_PACT: '血契免能',
      ECHO_REPEAT: '双重回响',
      ONLY_IN_BULLET_TIME: '仅限慢放',
      CHARGE_ON_KILL: '击杀充能'
    };

    this.elHand.innerHTML = '';
    engine.deck.hand.forEach((card, idx) => {
      const def = getCardDef(card.defId);
      const playable = engine.canPlayCard(card, false);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `card-btn lifecycle-${def.lifecycle} rarity-${def.rarity}`;
      if (!playable) btn.setAttribute('aria-disabled', 'true');

      let tag = '普通';
      let badge = '';
      if (def.lifecycle === 'STANDARD') {
        tag = `普通`;
        badge = `次 ${card.remainingUses ?? 0}/${card.maxUses ?? 6}`;
      } else if (def.lifecycle === 'EPHEMERAL') {
        tag = `临时`;
        badge = `⏳剩${card.playsUntilExpire ?? 0}次`;
      } else if (def.lifecycle === 'SPECIAL') {
        tag = `✦特殊`;
        if (def.specialRule === 'CHARGE_ON_KILL') {
          badge = `充能 ${card.killCharge}/${def.killChargeRequired ?? 4}`;
        } else {
          badge = specialLabels[def.specialRule ?? ''] ?? '特殊规则';
        }
      }

      const costText =
        def.lifecycle === 'SPECIAL' && def.specialRule === 'BLOOD_PACT'
          ? `-${def.bloodCost ?? 10}HP`
          : `${def.cost}费`;

      btn.innerHTML = `
        <div class="card-head"><span class="card-key">[${idx + 1}] ${tag}</span><span class="card-cost">${costText}</span></div>
        <div class="card-name">${def.name}${card.upgradeLevel > 0 ? `+${card.upgradeLevel}` : ''}</div>
        <div class="card-meta">${badge} · ${def.category}</div>
      `;
      btn.addEventListener('click', () => {
        if (playable) this.callbacks.onPlayHand(idx);
      });
      this.elHand.appendChild(btn);
    });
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
