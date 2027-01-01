import type { CardDef, CardInstance, EnemyEntity, WeaponStanceId } from './types.ts';

export type RecoilBand = 'stable' | 'kick' | 'overload';

export interface CasingParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  length: number;
  width: number;
  color: string;
  age: number;
  maxAge: number;
}

export interface OverflowShockwave {
  active: boolean;
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface MuzzleFlashState {
  timer: number;
  maxTimer: number;
  angle: number;
  heavy: boolean;
  color: string;
}

export interface MagazineComboLink {
  fromIndex: number;
  toIndex: number;
  label: string;
  tier: 'synergy' | 'chain';
}

export interface StanceAuraPulse {
  active: boolean;
  x: number;
  y: number;
  stanceId: WeaponStanceId;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface ReviveBeam {
  active: boolean;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface GrowthPulse {
  active: boolean;
  x: number;
  y: number;
  stacks: number;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface PointDischargeWave {
  active: boolean;
  x: number;
  y: number;
  spent: number;
  maxRadius: number;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface AmbushSlashCue {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  radius: number;
  color: string;
  accentColor: string;
  age: number;
  maxAge: number;
}

export interface TactileEvent {
  kind:
    | 'chamber_advance'
    | 'heavy_recoil'
    | 'last_bullet'
    | 'reload_start'
    | 'reload_complete'
    | 'sequence_combo'
    | 'overflow_shockwave'
    | 'synth_fuse'
    | 'stance_swap'
    | 'backstab_crit'
    | 'summon_revive'
    | 'card_growth'
    | 'point_spend'
    | 'card_discard';
  intensity: number;
  x?: number;
  y?: number;
  label?: string;
}

const MAX_CASINGS = 48;
const MAX_SHOCKWAVES = 12;
const MAX_STANCE_PULSES = 6;
const MAX_REVIVE_BEAMS = 12;
const MAX_GROWTH_PULSES = 8;
const MAX_POINT_DISCHARGES = 8;
const MAX_AMBUSH_SLASHES = 10;
const MAX_TACTILE_EVENTS = 24;

/**
 * Classifies whether a card carries heavy ballistic kickback, muzzle flash, and thump audio.
 */
export function isHeavyCard(def: CardDef): boolean {
  if (def.cost >= 2) return true;
  if (def.category === 'DIRECT_STRIKE') return true;
  if (def.lifecycle === 'SPECIAL' && def.specialRule !== 'PASSIVE_IN_HAND') return true;
  if ((def.effects.fireProjectile?.count ?? 0) >= 4) return true;
  if ((def.effects.fireProjectile?.damageMul ?? 0) >= 1.8) return true;
  return false;
}

/**
 * Determines whether playing `nextDef` right after `prevDef` forms a sequence combo pair.
 */
export function isSequenceComboPair(prevDef: CardDef, nextDef: CardDef): boolean {
  if (prevDef.category === 'ATTACK_MOD' && nextDef.category === 'DIRECT_STRIKE') return true;
  if (prevDef.category === 'BUFF_LAW' && (nextDef.category === 'ATTACK_MOD' || nextDef.category === 'DIRECT_STRIKE')) {
    return true;
  }
  if (prevDef.category === 'CURSE_DEBUFF' && nextDef.category === 'DIRECT_STRIKE') return true;
  if (prevDef.category === 'GENERATOR' && nextDef.lifecycle === 'EPHEMERAL') return true;
  if (prevDef.lifecycle === 'EPHEMERAL' && nextDef.lifecycle === 'EPHEMERAL') return true;
  if (prevDef.category === 'SUMMON' && nextDef.category === 'SUMMON') return true;
  if (prevDef.category === 'TACTICAL' && (nextDef.category === 'DIRECT_STRIKE' || nextDef.category === 'ATTACK_MOD')) {
    return true;
  }
  return false;
}

/**
 * Scans an ordered hand (magazine) and returns adjacent combo-pair connectors.
 */
export function detectComboPairLinks(
  hand: readonly CardInstance[],
  getDef: (defId: string) => CardDef
): MagazineComboLink[] {
  const links: MagazineComboLink[] = [];
  for (let i = 0; i < hand.length - 1; i++) {
    const a = getDef(hand[i].defId);
    const b = getDef(hand[i + 1].defId);
    if (!isSequenceComboPair(a, b)) continue;
    const isChain = a.lifecycle === 'EPHEMERAL' || b.lifecycle === 'EPHEMERAL' || a.category === 'GENERATOR';
    links.push({
      fromIndex: i,
      toIndex: i + 1,
      label: isChain ? '连锁' : '连携',
      tier: isChain ? 'chain' : 'synergy'
    });
  }
  return links;
}

/**
 * Computes an enemy's current facing angle (radians) from telegraph, shield, or velocity.
 */
export function computeEnemyFacingAngle(enemy: EnemyEntity): number {
  if (enemy.telegraphSec > 0) {
    return enemy.telegraphAngle;
  }
  if (enemy.shieldAngle !== undefined) {
    return enemy.shieldAngle;
  }
  const speedSq = enemy.vx * enemy.vx + enemy.vy * enemy.vy;
  if (speedSq > 16) {
    return Math.atan2(enemy.vy, enemy.vx);
  }
  return enemy.telegraphAngle;
}

/**
 * Returns true when the player is positioned within an enemy's rear backstab arc (~110 deg cone behind facing).
 */
export function isPlayerInRearArc(
  player: { x: number; y: number },
  enemy: EnemyEntity
): boolean {
  const dx = player.x - enemy.x;
  const dy = player.y - enemy.y;
  const distSq = dx * dx + dy * dy;
  if (distSq < 1) return false;
  const facing = computeEnemyFacingAngle(enemy);
  const angleToPlayer = Math.atan2(dy, dx);
  let diff = angleToPlayer - facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  // Rear arc: within 55 deg of the exact opposite direction (|diff| >= 125 deg)
  return Math.abs(diff) >= (Math.PI * 125) / 180;
}

/**
 * Pure, DOM-free tactile feedback state controller.
 * Uses deterministic trigonometric hashing for cosmetic casing jitter so combat SeededRng is never perturbed.
 */
export class TactileFeedbackController {
  public recoilLevel = 0; // 0..1 normalized recoil load
  public recoilKickPx = 0; // visual sprite kickback in px
  public recoilAngle = 0; // firing angle (kickback applies opposite to this angle)
  public recoilPeakSec = 0;

  public muzzleFlash: MuzzleFlashState = {
    timer: 0,
    maxTimer: 0.08,
    angle: 0,
    heavy: false,
    color: '#38bdf8'
  };

  public reloadActive = false;
  public reloadProgress = 1; // 0..1 (1 = ready)
  public reloadDuration = 0.45;
  public reloadElapsed = 0;
  public reloadSnapFlashSec = 0;

  public lastBulletFlashSec = 0;
  public comboPulseSec = 0;
  public chamberClickCooldown = 0;
  public stanceSwapFlashSec = 0;
  public growthPulseTimer = 0;
  public pointDischargeTimer = 0;
  public backstabFlashSec = 0;

  public readonly casings: CasingParticle[] = [];
  public readonly shockwaves: OverflowShockwave[] = [];
  public readonly stancePulses: StanceAuraPulse[] = [];
  public readonly reviveBeams: ReviveBeam[] = [];
  public readonly growthPulses: GrowthPulse[] = [];
  public readonly pointDischarges: PointDischargeWave[] = [];
  public readonly ambushSlashes: AmbushSlashCue[] = [];
  private events: TactileEvent[] = [];
  private deterministicSeq = 0;

  constructor() {
    for (let i = 0; i < MAX_CASINGS; i++) {
      this.casings.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        angle: 0,
        spin: 0,
        length: 6,
        width: 2.5,
        color: '#fbbf24',
        age: 0,
        maxAge: 0.55
      });
    }
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      this.shockwaves.push({
        active: false,
        x: 0,
        y: 0,
        maxRadius: 120,
        color: '#38bdf8',
        accentColor: '#fde047',
        age: 0,
        maxAge: 0.4
      });
    }
    for (let i = 0; i < MAX_STANCE_PULSES; i++) {
      this.stancePulses.push({
        active: false,
        x: 0,
        y: 0,
        stanceId: 'shotgun',
        color: '#22d3ee',
        accentColor: '#fde047',
        age: 0,
        maxAge: 0.36
      });
    }
    for (let i = 0; i < MAX_REVIVE_BEAMS; i++) {
      this.reviveBeams.push({
        active: false,
        fromX: 0,
        fromY: 0,
        toX: 0,
        toY: 0,
        color: '#34d399',
        accentColor: '#c084fc',
        age: 0,
        maxAge: 0.44
      });
    }
    for (let i = 0; i < MAX_GROWTH_PULSES; i++) {
      this.growthPulses.push({
        active: false,
        x: 0,
        y: 0,
        stacks: 1,
        color: '#4ade80',
        accentColor: '#34d399',
        age: 0,
        maxAge: 0.42
      });
    }
    for (let i = 0; i < MAX_POINT_DISCHARGES; i++) {
      this.pointDischarges.push({
        active: false,
        x: 0,
        y: 0,
        spent: 1,
        maxRadius: 120,
        color: '#a855f7',
        accentColor: '#c084fc',
        age: 0,
        maxAge: 0.46
      });
    }
    for (let i = 0; i < MAX_AMBUSH_SLASHES; i++) {
      this.ambushSlashes.push({
        active: false,
        x: 0,
        y: 0,
        angle: 0,
        radius: 44,
        color: '#c084fc',
        accentColor: '#38bdf8',
        age: 0,
        maxAge: 0.28
      });
    }
  }

  public reset(): void {
    this.recoilLevel = 0;
    this.recoilKickPx = 0;
    this.recoilAngle = 0;
    this.recoilPeakSec = 0;
    this.muzzleFlash.timer = 0;
    this.muzzleFlash.heavy = false;
    this.reloadActive = false;
    this.reloadProgress = 1;
    this.reloadElapsed = 0;
    this.reloadSnapFlashSec = 0;
    this.lastBulletFlashSec = 0;
    this.comboPulseSec = 0;
    this.chamberClickCooldown = 0;
    this.stanceSwapFlashSec = 0;
    this.growthPulseTimer = 0;
    this.pointDischargeTimer = 0;
    this.backstabFlashSec = 0;
    this.events.length = 0;
    for (let i = 0; i < this.casings.length; i++) {
      this.casings[i].active = false;
    }
    for (let i = 0; i < this.shockwaves.length; i++) {
      this.shockwaves[i].active = false;
    }
    for (let i = 0; i < this.stancePulses.length; i++) {
      this.stancePulses[i].active = false;
    }
    for (let i = 0; i < this.reviveBeams.length; i++) {
      this.reviveBeams[i].active = false;
    }
    for (let i = 0; i < this.growthPulses.length; i++) {
      this.growthPulses[i].active = false;
    }
    for (let i = 0; i < this.pointDischarges.length; i++) {
      this.pointDischarges[i].active = false;
    }
    for (let i = 0; i < this.ambushSlashes.length; i++) {
      this.ambushSlashes[i].active = false;
    }
  }

  public getRecoilBand(): RecoilBand {
    if (this.recoilLevel >= 0.72) return 'overload';
    if (this.recoilLevel >= 0.25) return 'kick';
    return 'stable';
  }

  /**
   * Advances recoil recovery, muzzle flash, reload progress, casings, and shockwaves.
   * Returns true if a reload completed on this frame (so engine can emit `reload_snap` audio).
   */
  public step(dt: number): { reloadCompleted: boolean } {
    let reloadCompleted = false;

    if (this.chamberClickCooldown > 0) {
      this.chamberClickCooldown = Math.max(0, this.chamberClickCooldown - dt);
    }

    // Recoil decays exponentially with a snappy initial recovery
    if (this.recoilLevel > 0) {
      const decay = 1.65 + this.recoilLevel * 1.1;
      this.recoilLevel = Math.max(0, this.recoilLevel - decay * dt);
    }
    if (this.recoilKickPx > 0) {
      this.recoilKickPx = Math.max(0, this.recoilKickPx * Math.pow(0.0008, dt) - dt * 6);
    }
    if (this.recoilPeakSec > 0) {
      this.recoilPeakSec = Math.max(0, this.recoilPeakSec - dt);
    }
    if (this.muzzleFlash.timer > 0) {
      this.muzzleFlash.timer = Math.max(0, this.muzzleFlash.timer - dt);
    }
    if (this.lastBulletFlashSec > 0) {
      this.lastBulletFlashSec = Math.max(0, this.lastBulletFlashSec - dt);
    }
    if (this.comboPulseSec > 0) {
      this.comboPulseSec = Math.max(0, this.comboPulseSec - dt);
    }
    if (this.reloadSnapFlashSec > 0) {
      this.reloadSnapFlashSec = Math.max(0, this.reloadSnapFlashSec - dt);
    }
    if (this.stanceSwapFlashSec > 0) {
      this.stanceSwapFlashSec = Math.max(0, this.stanceSwapFlashSec - dt);
    }
    if (this.growthPulseTimer > 0) {
      this.growthPulseTimer = Math.max(0, this.growthPulseTimer - dt);
    }
    if (this.pointDischargeTimer > 0) {
      this.pointDischargeTimer = Math.max(0, this.pointDischargeTimer - dt);
    }
    if (this.backstabFlashSec > 0) {
      this.backstabFlashSec = Math.max(0, this.backstabFlashSec - dt);
    }

    if (this.reloadActive) {
      this.reloadElapsed += dt;
      this.reloadProgress = Math.min(1, this.reloadElapsed / Math.max(0.05, this.reloadDuration));
      if (this.reloadProgress >= 1) {
        this.reloadActive = false;
        this.reloadSnapFlashSec = 0.35;
        reloadCompleted = true;
        this.pushEvent({ kind: 'reload_complete', intensity: 1 });
      }
    }

    // Update casing particles
    const drag = Math.pow(0.09, dt);
    for (let i = 0; i < this.casings.length; i++) {
      const c = this.casings[i];
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= c.maxAge) {
        c.active = false;
        continue;
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= drag;
      c.vy *= drag;
      c.angle += c.spin * dt;
    }

    // Update overflow shockwaves
    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.maxAge) {
        sw.active = false;
      }
    }

    // Update sub-archetype pooled cues
    for (let i = 0; i < this.stancePulses.length; i++) {
      const sp = this.stancePulses[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
      }
    }
    for (let i = 0; i < this.reviveBeams.length; i++) {
      const rb = this.reviveBeams[i];
      if (!rb.active) continue;
      rb.age += dt;
      if (rb.age >= rb.maxAge) {
        rb.active = false;
      }
    }
    for (let i = 0; i < this.growthPulses.length; i++) {
      const gp = this.growthPulses[i];
      if (!gp.active) continue;
      gp.age += dt;
      if (gp.age >= gp.maxAge) {
        gp.active = false;
      }
    }
    for (let i = 0; i < this.pointDischarges.length; i++) {
      const pd = this.pointDischarges[i];
      if (!pd.active) continue;
      pd.age += dt;
      if (pd.age >= pd.maxAge) {
        pd.active = false;
      }
    }
    for (let i = 0; i < this.ambushSlashes.length; i++) {
      const as = this.ambushSlashes[i];
      if (!as.active) continue;
      as.age += dt;
      if (as.age >= as.maxAge) {
        as.active = false;
      }
    }

    return { reloadCompleted };
  }

  public recordShot(
    x: number,
    y: number,
    aimAngle: number,
    heavy: boolean,
    accentColor = '#38bdf8'
  ): boolean {
    const recoilAdd = heavy ? 0.38 : 0.12;
    this.recoilLevel = Math.min(1, this.recoilLevel + recoilAdd);
    this.recoilKickPx = Math.min(14, Math.max(this.recoilKickPx, heavy ? 11.5 : 4.5));
    this.recoilAngle = aimAngle;
    if (heavy) {
      this.recoilPeakSec = 0.22;
    }

    this.muzzleFlash.angle = aimAngle;
    this.muzzleFlash.heavy = heavy;
    this.muzzleFlash.maxTimer = heavy ? 0.13 : 0.065;
    this.muzzleFlash.timer = this.muzzleFlash.maxTimer;
    this.muzzleFlash.color = heavy ? '#fde047' : accentColor;

    this.spawnCasing(x, y, aimAngle, heavy ? '#fde047' : '#fbbf24', heavy);
    if (heavy) {
      this.spawnCasing(x, y, aimAngle, accentColor, true);
      this.pushEvent({ kind: 'heavy_recoil', intensity: 1, x, y });
    }

    if (this.chamberClickCooldown <= 0) {
      this.chamberClickCooldown = heavy ? 0.05 : 0.11;
      this.pushEvent({ kind: 'chamber_advance', intensity: heavy ? 1 : 0.5, x, y });
      return true;
    }
    return false;
  }

  public recordLastBullet(x: number, y: number, aimAngle: number): void {
    this.lastBulletFlashSec = 0.42;
    this.spawnCasing(x, y, aimAngle, '#fb923c', true);
    this.triggerOverflowShockwave(x, y, 95, '#fb923c', '#fde047', 0.34);
    this.pushEvent({ kind: 'last_bullet', intensity: 1, x, y });
  }

  public startReload(durationSec = 0.42): void {
    this.reloadActive = true;
    this.reloadDuration = Math.max(0.12, durationSec);
    this.reloadElapsed = 0;
    this.reloadProgress = 0;
    this.pushEvent({ kind: 'reload_start', intensity: 1 });
  }

  public recordSequenceCombo(label: string): void {
    this.comboPulseSec = 0.38;
    this.pushEvent({ kind: 'sequence_combo', intensity: 1, label });
  }

  public recordSynthFuse(x: number, y: number): void {
    this.triggerOverflowShockwave(x, y, 120, '#c084fc', '#67e8f9', 0.38);
    this.pushEvent({ kind: 'synth_fuse', intensity: 1, x, y });
  }

  public recordStanceSwap(x: number, y: number, stanceId: WeaponStanceId): void {
    let slot = this.stancePulses.find((p) => !p.active);
    if (!slot) {
      slot = this.stancePulses[this.deterministicSeq % this.stancePulses.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    const isGoldAccent =
      stanceId === 'railgun' || stanceId === 'sniper' || stanceId === 'mortar';
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.stanceId = stanceId;
    slot.color = isGoldAccent ? '#fde047' : '#22d3ee';
    slot.accentColor = isGoldAccent ? '#38bdf8' : '#fde047';
    slot.age = 0;
    slot.maxAge = 0.36;
    this.stanceSwapFlashSec = 0.36;
    this.pushEvent({ kind: 'stance_swap', intensity: 1, x, y, label: stanceId });
  }

  public recordBackstabCrit(x: number, y: number, angle: number, radius = 44): void {
    let slot = this.ambushSlashes.find((s) => !s.active);
    if (!slot) {
      slot = this.ambushSlashes[this.deterministicSeq % this.ambushSlashes.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.angle = angle;
    slot.radius = Math.max(28, Math.min(110, radius));
    slot.color = '#c084fc';
    slot.accentColor = '#38bdf8';
    slot.age = 0;
    slot.maxAge = 0.28;
    this.backstabFlashSec = 0.28;
    this.pushEvent({ kind: 'backstab_crit', intensity: 1, x, y });
  }

  public recordSummonRevive(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    count = 1
  ): void {
    let slot = this.reviveBeams.find((b) => !b.active);
    if (!slot) {
      slot = this.reviveBeams[this.deterministicSeq % this.reviveBeams.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    slot.active = true;
    slot.fromX = fromX;
    slot.fromY = fromY;
    slot.toX = toX;
    slot.toY = toY;
    slot.color = '#34d399';
    slot.accentColor = '#c084fc';
    slot.age = 0;
    slot.maxAge = 0.44;
    this.pushEvent({
      kind: 'summon_revive',
      intensity: Math.min(1.6, 0.8 + count * 0.2),
      x: toX,
      y: toY
    });
  }

  public recordCardGrowth(x: number, y: number, stacks = 1): void {
    let slot = this.growthPulses.find((g) => !g.active);
    if (!slot) {
      slot = this.growthPulses[this.deterministicSeq % this.growthPulses.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.stacks = Math.max(1, stacks);
    slot.color = '#4ade80';
    slot.accentColor = '#34d399';
    slot.age = 0;
    slot.maxAge = 0.42;
    this.growthPulseTimer = 0.42;
    this.pushEvent({
      kind: 'card_growth',
      intensity: Math.min(1.5, 0.8 + stacks * 0.15),
      x,
      y
    });
  }

  public recordPointSpend(x: number, y: number, spent: number): void {
    let slot = this.pointDischarges.find((p) => !p.active);
    if (!slot) {
      slot = this.pointDischarges[this.deterministicSeq % this.pointDischarges.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    const clampedSpent = Math.max(1, spent);
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.spent = clampedSpent;
    slot.maxRadius = Math.min(210, 82 + clampedSpent * 14);
    slot.color = '#a855f7';
    slot.accentColor = '#c084fc';
    slot.age = 0;
    slot.maxAge = 0.46;
    this.pointDischargeTimer = 0.46;
    this.pushEvent({
      kind: 'point_spend',
      intensity: Math.min(1.8, 0.8 + clampedSpent * 0.12),
      x,
      y
    });
  }

  public recordCardDiscard(x: number, y: number): void {
    this.pushEvent({ kind: 'card_discard', intensity: 0.85, x, y });
  }

  public triggerOverflowShockwave(
    x: number,
    y: number,
    maxRadius = 175,
    color = '#38bdf8',
    accentColor = '#fde047',
    maxAge = 0.44
  ): void {
    let slot = this.shockwaves.find((s) => !s.active);
    if (!slot) {
      slot = this.shockwaves[0];
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.maxRadius = maxRadius;
    slot.color = color;
    slot.accentColor = accentColor;
    slot.age = 0;
    slot.maxAge = maxAge;
    this.pushEvent({ kind: 'overflow_shockwave', intensity: 1, x, y });
  }

  public drainEvents(): TactileEvent[] {
    if (this.events.length === 0) return [];
    const copy = this.events;
    this.events = [];
    return copy;
  }

  private spawnCasing(
    x: number,
    y: number,
    aimAngle: number,
    color: string,
    heavy: boolean
  ): void {
    let slot = this.casings.find((c) => !c.active);
    if (!slot) {
      slot = this.casings[this.deterministicSeq % this.casings.length];
    }
    this.deterministicSeq = (this.deterministicSeq + 1) | 0;
    const jitter = Math.sin(this.deterministicSeq * 12.9898) * 0.42;
    const side = this.deterministicSeq % 2 === 0 ? 1 : -1;
    const ejectAngle = aimAngle + side * (Math.PI * 0.55 + jitter);
    const speed = (heavy ? 185 : 135) + Math.abs(Math.cos(this.deterministicSeq * 7.23)) * 70;

    slot.active = true;
    slot.x = x + Math.cos(aimAngle) * 6;
    slot.y = y + Math.sin(aimAngle) * 6;
    slot.vx = Math.cos(ejectAngle) * speed;
    slot.vy = Math.sin(ejectAngle) * speed;
    slot.angle = aimAngle + jitter;
    slot.spin = side * (11 + (this.deterministicSeq % 7) * 1.8);
    slot.length = heavy ? 7.5 : 5.5;
    slot.width = heavy ? 3.2 : 2.2;
    slot.color = color;
    slot.age = 0;
    slot.maxAge = heavy ? 0.62 : 0.48;
  }

  private pushEvent(ev: TactileEvent): void {
    if (this.events.length < MAX_TACTILE_EVENTS) {
      this.events.push(ev);
    }
  }
}
