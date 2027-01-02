import { safeAdd, safeNum } from './bignum.ts';
import type { DamageNumber, DangerZone, Particle, Projectile } from './types.ts';

export const PROJECTILE_CONDENSE_THRESHOLD = 800;
export const MAX_PARTICLES = 600;
export const MAX_DAMAGE_NUMBERS = 220;
export const MAX_DANGER_ZONES = 48;

export class ProjectilePool {
  public readonly items: Projectile[] = [];
  public readonly activeItems: Projectile[] = [];
  private readonly freeList: Projectile[] = [];
  private nextId = 1;
  public activeCount = 0;
  public condensedMerges = 0;
  private readonly hudCountsScratch = { condensed: 0, maxResonance: 0 };

  constructor(initialCapacity = 900) {
    for (let i = 0; i < initialCapacity; i++) {
      const p = this.createEmpty();
      this.items.push(p);
      this.freeList.push(p);
    }
  }

  private createEmpty(): Projectile {
    return {
      active: false,
      id: 0,
      friendly: true,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      radius: 5,
      damage: 0,
      isCrit: false,
      pierceLeft: 0,
      bouncesLeft: 0,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      condensedCount: 1,
      resonanceCount: 0,
      fromOverdraw: false,
      spriteId: 'proj_player_bolt',
      hitIds: new Set<string>()
    };
  }

  reset(): void {
    while (this.activeItems.length > 0) {
      const p = this.activeItems.pop()!;
      p.active = false;
      p.resonanceCount = 0;
      p.fromOverdraw = false;
      p.aoeRadius = undefined;
      p.flankCurve = undefined;
      p.applyRearVulnerableMul = undefined;
      p.applyRearVulnerableSec = undefined;
      p.hitIds.clear();
      this.freeList.push(p);
    }
    this.activeCount = 0;
  }

  spawn(
    init: Omit<Projectile, 'active' | 'id' | 'hitIds' | 'condensedCount' | 'resonanceCount'> & {
      resonanceCount?: number;
    }
  ): Projectile {
    const initResonance = init.resonanceCount ?? 0;
    // High-energy condensation when active friendly projectiles exceed threshold
    if (init.friendly && this.activeCount >= PROJECTILE_CONDENSE_THRESHOLD) {
      const target = this.findNearestFriendly(init.x, init.y, init.vx, init.vy);
      if (target) {
        target.damage = safeAdd(target.damage, init.damage);
        target.condensedCount += 1;
        target.resonanceCount = Math.max(target.resonanceCount, initResonance);
        target.radius = Math.min(20, 6 + Math.log2(target.condensedCount + 1) * 2.4);
        target.pierceLeft = Math.max(target.pierceLeft, init.pierceLeft);
        target.bouncesLeft = Math.max(target.bouncesLeft, init.bouncesLeft);
        target.splitCount = Math.max(target.splitCount, init.splitCount);
        target.homing = Math.max(target.homing, init.homing);
        target.isCrit = target.isCrit || init.isCrit;
        this.condensedMerges += 1;
        return target;
      }
    }

    let slot = this.freeList.pop();
    if (!slot) {
      if (this.items.length < 1400) {
        slot = this.createEmpty();
        this.items.push(slot);
      } else {
        const fallback = this.findOldest(init.friendly) ?? this.activeItems[0];
        if (init.friendly && fallback && fallback.friendly) {
          fallback.damage = safeAdd(fallback.damage, init.damage);
          fallback.condensedCount += 1;
          fallback.resonanceCount = Math.max(fallback.resonanceCount, initResonance);
          fallback.radius = Math.min(20, fallback.radius + 0.5);
          fallback.pierceLeft = Math.max(fallback.pierceLeft, init.pierceLeft);
          fallback.bouncesLeft = Math.max(fallback.bouncesLeft, init.bouncesLeft);
          fallback.splitCount = Math.max(fallback.splitCount, init.splitCount);
          fallback.homing = Math.max(fallback.homing, init.homing);
          fallback.isCrit = fallback.isCrit || init.isCrit;
          this.condensedMerges += 1;
          return fallback;
        }
        if (fallback) {
          this.release(fallback);
          slot = this.freeList.pop()!;
        } else {
          slot = this.createEmpty();
          this.items.push(slot);
        }
      }
    }

    slot.active = true;
    slot.id = this.nextId++;
    slot.friendly = init.friendly;
    slot.x = safeNum(init.x);
    slot.y = safeNum(init.y);
    slot.vx = safeNum(init.vx);
    slot.vy = safeNum(init.vy);
    slot.radius = init.radius;
    slot.damage = safeNum(init.damage, 1);
    slot.isCrit = init.isCrit;
    slot.pierceLeft = init.pierceLeft;
    slot.bouncesLeft = init.bouncesLeft;
    slot.splitCount = init.splitCount;
    slot.homing = init.homing;
    slot.age = 0;
    slot.maxAge = init.maxAge;
    slot.orbitAngle = init.orbitAngle;
    slot.orbitRadius = init.orbitRadius;
    slot.delayDetonateSec = init.delayDetonateSec;
    slot.isLaser = init.isLaser;
    slot.aoeRadius = init.aoeRadius;
    slot.flankCurve = init.flankCurve;
    slot.applyRearVulnerableMul = init.applyRearVulnerableMul;
    slot.applyRearVulnerableSec = init.applyRearVulnerableSec;
    slot.condensedCount = 1;
    slot.resonanceCount = initResonance;
    slot.fromOverdraw = Boolean(init.fromOverdraw);
    slot.spriteId = init.spriteId;
    slot.hitIds.clear();
    this.activeItems.push(slot);
    this.activeCount = this.activeItems.length;
    return slot;
  }

  release(p: Projectile): void {
    if (!p.active) return;
    p.active = false;
    p.resonanceCount = 0;
    p.fromOverdraw = false;
    p.aoeRadius = undefined;
    p.flankCurve = undefined;
    p.applyRearVulnerableMul = undefined;
    p.applyRearVulnerableSec = undefined;
    p.hitIds.clear();
    const idx = this.activeItems.indexOf(p);
    if (idx >= 0) {
      const last = this.activeItems.pop()!;
      if (idx < this.activeItems.length) {
        this.activeItems[idx] = last;
      }
    }
    this.freeList.push(p);
    this.activeCount = this.activeItems.length;
  }

  getCondensedCount(): number {
    let count = 0;
    for (let i = 0; i < this.activeItems.length; i++) {
      if (this.activeItems[i].condensedCount > 1) count += 1;
    }
    return count;
  }

  getMaxResonance(): number {
    let maxRes = 0;
    for (let i = 0; i < this.activeItems.length; i++) {
      const p = this.activeItems[i];
      if (p.active && p.friendly && p.resonanceCount > maxRes) {
        maxRes = p.resonanceCount;
      }
    }
    return maxRes;
  }

  getHudCounts(includeResonance: boolean): { condensed: number; maxResonance: number } {
    let condensed = 0;
    let maxRes = 0;
    const items = this.activeItems;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      if (p.condensedCount > 1) condensed += 1;
      if (includeResonance && p.active && p.friendly && p.resonanceCount > maxRes) {
        maxRes = p.resonanceCount;
      }
    }
    this.hudCountsScratch.condensed = condensed;
    this.hudCountsScratch.maxResonance = maxRes;
    return this.hudCountsScratch;
  }

  private findNearestFriendly(
    x: number,
    y: number,
    vx: number,
    vy: number
  ): Projectile | null {
    let best: Projectile | null = null;
    let bestScore = Infinity;
    const speedMag = Math.hypot(vx, vy) || 1;
    const ndx = vx / speedMag;
    const ndy = vy / speedMag;
    const len = this.activeItems.length;
    // Sample up to 48 candidates for O(1) fast condensation even at 800+ active bullets
    const step = len > 48 ? Math.floor(len / 48) : 1;
    for (let i = 0; i < len; i += step) {
      const p = this.activeItems[i];
      if (!p.friendly || p.orbitRadius) continue;
      const dist = Math.hypot(p.x - x, p.y - y);
      const pMag = Math.hypot(p.vx, p.vy) || 1;
      const dot = (p.vx / pMag) * ndx + (p.vy / pMag) * ndy;
      const score = dist + (1 - dot) * 180 + p.condensedCount * 8;
      if (score < bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best;
  }

  private findOldest(friendly: boolean): Projectile | null {
    let oldest: Projectile | null = null;
    for (let i = 0; i < this.activeItems.length; i++) {
      const p = this.activeItems[i];
      if (p.friendly === friendly) {
        if (!oldest || p.age > oldest.age) oldest = p;
      }
    }
    return oldest;
  }
}

export class ParticlePool {
  public readonly items: Particle[] = [];
  public readonly activeItems: Particle[] = [];
  private readonly freeList: Particle[] = [];

  constructor(capacity = MAX_PARTICLES) {
    for (let i = 0; i < capacity; i++) {
      const p: Particle = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 2,
        color: '#22d3ee',
        alpha: 1,
        age: 0,
        maxAge: 0.4
      };
      this.items.push(p);
      this.freeList.push(p);
    }
  }

  reset(): void {
    while (this.activeItems.length > 0) {
      const p = this.activeItems.pop()!;
      p.active = false;
      this.freeList.push(p);
    }
  }

  spawn(
    x: number,
    y: number,
    vx: number,
    vy: number,
    radius: number,
    color: string,
    maxAge: number
  ): void {
    let slot = this.freeList.pop();
    if (!slot) {
      slot = this.activeItems[0];
      if (!slot) return;
      const last = this.activeItems.pop()!;
      if (this.activeItems.length > 0) this.activeItems[0] = last;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.radius = radius;
    slot.color = color;
    slot.alpha = 1;
    slot.age = 0;
    slot.maxAge = maxAge;
    this.activeItems.push(slot);
  }

  update(dt: number): void {
    const damp = Math.pow(0.08, dt);
    for (let i = this.activeItems.length - 1; i >= 0; i--) {
      const p = this.activeItems[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        const last = this.activeItems.pop()!;
        if (i < this.activeItems.length) this.activeItems[i] = last;
        this.freeList.push(p);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= damp;
      p.vy *= damp;
      p.alpha = 1 - p.age / p.maxAge;
    }
  }
}

export class DamageNumberPool {
  public readonly items: DamageNumber[] = [];
  public readonly activeItems: DamageNumber[] = [];
  private readonly freeList: DamageNumber[] = [];

  constructor(capacity = MAX_DAMAGE_NUMBERS) {
    for (let i = 0; i < capacity; i++) {
      const d: DamageNumber = {
        active: false,
        x: 0,
        y: 0,
        vy: -55,
        value: 0,
        text: '',
        tier: 'normal',
        age: 0,
        maxAge: 0.75
      };
      this.items.push(d);
      this.freeList.push(d);
    }
  }

  reset(): void {
    while (this.activeItems.length > 0) {
      const d = this.activeItems.pop()!;
      d.active = false;
      this.freeList.push(d);
    }
  }

  spawn(
    x: number,
    y: number,
    value: number,
    text: string,
    tier: DamageNumber['tier']
  ): void {
    let slot = this.freeList.pop();
    if (!slot) {
      slot = this.activeItems[0];
      if (!slot) return;
      const last = this.activeItems.pop()!;
      if (this.activeItems.length > 0) this.activeItems[0] = last;
    }
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vy = tier === 'overlimit' ? -82 : tier === 'crit' ? -68 : -52;
    slot.value = value;
    slot.text = text;
    slot.tier = tier;
    slot.age = 0;
    slot.maxAge = tier === 'overlimit' ? 0.95 : 0.72;
    this.activeItems.push(slot);
  }

  update(dt: number): void {
    const damp = Math.pow(0.25, dt);
    for (let i = this.activeItems.length - 1; i >= 0; i--) {
      const d = this.activeItems[i];
      d.age += dt;
      if (d.age >= d.maxAge) {
        d.active = false;
        const last = this.activeItems.pop()!;
        if (i < this.activeItems.length) this.activeItems[i] = last;
        this.freeList.push(d);
        continue;
      }
      d.y += d.vy * dt;
      d.vy *= damp;
    }
  }
}

export type DangerZoneInit = Omit<DangerZone, 'active' | 'id' | 'age' | 'triggered'>;

export class DangerZonePool {
  public readonly items: DangerZone[] = [];
  public readonly activeItems: DangerZone[] = [];
  private readonly freeList: DangerZone[] = [];
  private nextId = 1;

  constructor(capacity = MAX_DANGER_ZONES) {
    for (let i = 0; i < capacity; i++) {
      const z = this.createEmpty();
      this.items.push(z);
      this.freeList.push(z);
    }
  }

  private createEmpty(): DangerZone {
    return {
      active: false,
      id: 0,
      shape: 'circle',
      x: 0,
      y: 0,
      angle: 0,
      length: 0,
      width: 0,
      radius: 0,
      arcAngle: 0,
      age: 0,
      warnDuration: 0.7,
      activeDuration: 0.14,
      damage: 10,
      triggered: false,
      color: '#fb923c'
    };
  }

  reset(): void {
    while (this.activeItems.length > 0) {
      const z = this.activeItems.pop()!;
      z.active = false;
      z.triggered = false;
      this.freeList.push(z);
    }
  }

  spawn(init: DangerZoneInit): DangerZone {
    let slot = this.freeList.pop();
    if (!slot) {
      slot = this.activeItems[0];
      if (!slot) {
        slot = this.createEmpty();
        this.items.push(slot);
      } else {
        const last = this.activeItems.pop()!;
        if (this.activeItems.length > 0) this.activeItems[0] = last;
      }
    }
    slot.active = true;
    slot.id = this.nextId++;
    slot.shape = init.shape;
    slot.x = safeNum(init.x);
    slot.y = safeNum(init.y);
    slot.angle = safeNum(init.angle);
    slot.length = Math.max(0, safeNum(init.length));
    slot.width = Math.max(0, safeNum(init.width));
    slot.radius = Math.max(0, safeNum(init.radius));
    slot.arcAngle = Math.max(0, safeNum(init.arcAngle));
    slot.age = 0;
    slot.warnDuration = Math.max(0.1, safeNum(init.warnDuration, 0.7));
    slot.activeDuration = Math.max(0.05, safeNum(init.activeDuration, 0.14));
    slot.damage = Math.max(1, safeNum(init.damage, 10));
    slot.triggered = false;
    slot.color = init.color || '#fb923c';
    this.activeItems.push(slot);
    return slot;
  }

  release(z: DangerZone): void {
    if (!z.active) return;
    z.active = false;
    z.triggered = false;
    const idx = this.activeItems.indexOf(z);
    if (idx >= 0) {
      const last = this.activeItems.pop()!;
      if (idx < this.activeItems.length) {
        this.activeItems[idx] = last;
      }
    }
    this.freeList.push(z);
  }
}
