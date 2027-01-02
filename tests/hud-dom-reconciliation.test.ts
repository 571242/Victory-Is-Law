import { afterEach, describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { growCardInstance } from '../src/core/subArchetypeMechanics.ts';
import { recordFallenSummon } from '../src/core/weaponBackstabRevive.ts';
import { GameHud, type HudCallbacks } from '../src/ui/hud.ts';

class FakeClassList {
  private set = new Set<string>();
  constructor(private owner: FakeElement) {}
  add(...tokens: string[]): void {
    for (const t of tokens) if (t) this.set.add(t);
    this.sync();
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
    this.sync();
  }
  toggle(token: string, force?: boolean): boolean {
    const next = force !== undefined ? force : !this.set.has(token);
    if (next) this.set.add(token);
    else this.set.delete(token);
    this.sync();
    return next;
  }
  contains(token: string): boolean {
    return this.set.has(token);
  }
  setFromString(val: string): void {
    this.set.clear();
    for (const t of val.trim().split(/\s+/)) {
      if (t) this.set.add(t);
    }
  }
  private sync(): void {
    this.owner._className = Array.from(this.set).join(' ');
  }
}

class FakeNode {
  parentNode: FakeElement | null = null;
  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.childNodes.indexOf(this);
    if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
    this.parentNode = null;
  }
}

class FakeText extends FakeNode {
  constructor(public data: string) {
    super();
  }
  get textContent(): string {
    return this.data;
  }
  set textContent(v: string) {
    this.data = String(v);
  }
}

class FakeElement extends FakeNode {
  public id = '';
  public _className = '';
  public classList: FakeClassList;
  public dataset: Record<string, string> = {};
  public style: Record<string, string> = {};
  public attributes = new Map<string, string>();
  public childNodes: FakeNode[] = [];
  public hidden = false;
  public disabled = false;
  public open = false;
  public draggable = false;
  public type = '';
  public title = '';
  public returnValue = '';
  public offsetWidth = 280;
  public listeners = new Map<string, Array<(ev: unknown) => void>>();

  public innerHTMLWrites = 0;
  public addEventListenerCalls = 0;
  public boundingRectCalls = 0;

  constructor(
    public tagName: string,
    private doc: FakeDocument
  ) {
    super();
    this.classList = new FakeClassList(this);
  }

  get className(): string {
    return this._className;
  }
  set className(val: string) {
    this._className = val;
    this.classList.setFromString(val);
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get nextElementSibling(): FakeElement | null {
    if (!this.parentNode) return null;
    const elems = this.parentNode.children;
    const idx = elems.indexOf(this);
    return idx >= 0 && idx + 1 < elems.length ? elems[idx + 1] : null;
  }

  get textContent(): string {
    return this.childNodes.map((n) => (n instanceof FakeText ? n.data : (n as FakeElement).textContent)).join('');
  }
  set textContent(val: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (val) {
      const t = new FakeText(String(val));
      t.parentNode = this;
      this.childNodes.push(t);
    }
  }

  get innerHTML(): string {
    return this.textContent;
  }
  set innerHTML(val: string) {
    this.innerHTMLWrites += 1;
    this.doc.totalInnerHTMLWrites += 1;
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    // Parse simple static IDs needed by mountDynamicHudNodes()
    const idMatches = val.matchAll(/id="([^"]+)"/g);
    for (const m of idMatches) {
      const child = this.doc.createElement('div');
      child.id = m[1];
      this.appendChild(child);
    }
  }

  appendChild<T extends FakeNode>(node: T): T {
    if (node.parentNode) node.remove();
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  append(...nodes: Array<FakeNode | string>): void {
    for (const n of nodes) {
      if (typeof n === 'string') {
        this.appendChild(new FakeText(n));
      } else {
        this.appendChild(n);
      }
    }
  }

  prepend(...nodes: Array<FakeNode | string>): void {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      const node = typeof n === 'string' ? new FakeText(n) : n;
      if (node.parentNode) node.remove();
      node.parentNode = this;
      this.childNodes.unshift(node);
    }
  }

  insertBefore<T extends FakeNode>(node: T, ref: FakeNode | null): T {
    if (node.parentNode) node.remove();
    node.parentNode = this;
    if (!ref) {
      this.childNodes.push(node);
    } else {
      const idx = this.childNodes.indexOf(ref);
      if (idx >= 0) this.childNodes.splice(idx, 0, node);
      else this.childNodes.push(node);
    }
    return node;
  }

  insertAdjacentElement(pos: 'beforebegin' | 'afterend', el: FakeElement): FakeElement {
    const parent = this.parentNode;
    if (!parent) return el;
    if (el.parentNode) el.remove();
    el.parentNode = parent;
    const idx = parent.childNodes.indexOf(this);
    if (pos === 'beforebegin') {
      parent.childNodes.splice(Math.max(0, idx), 0, el);
    } else {
      parent.childNodes.splice(idx + 1, 0, el);
    }
    return el;
  }

  setAttribute(name: string, val: string): void {
    this.attributes.set(name, String(val));
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    this.addEventListenerCalls += 1;
    this.doc.totalAddEventListenerCalls += 1;
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  dispatchEvent(type: string, ev: Record<string, unknown> = {}): void {
    const eventObj = { target: this, preventDefault: () => {}, ...ev };
    let cur: FakeElement | null = this;
    while (cur) {
      const handlers = cur.listeners.get(type);
      if (handlers) {
        for (const h of handlers) h(eventObj);
      }
      cur = cur.parentNode;
    }
  }

  closest(selector: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }

  matches(selector: string): boolean {
    if (selector.startsWith('.')) {
      return this.classList.contains(selector.slice(1));
    }
    if (selector.startsWith('#')) {
      return this.id === selector.slice(1);
    }
    return this.tagName.toLowerCase() === selector.toLowerCase();
  }

  contains(other: FakeNode | null): boolean {
    let cur: FakeNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  querySelector(selector: string): FakeElement | null {
    const queue: FakeElement[] = [...this.children];
    while (queue.length > 0) {
      const el = queue.shift()!;
      if (el.matches(selector)) return el;
      queue.push(...el.children);
    }
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const res: FakeElement[] = [];
    const queue: FakeElement[] = [...this.children];
    while (queue.length > 0) {
      const el = queue.shift()!;
      if (el.matches(selector)) res.push(el);
      queue.push(...el.children);
    }
    return res;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    this.boundingRectCalls += 1;
    this.doc.totalBoundingRectCalls += 1;
    return { left: 100, top: 600, width: 128, height: 80 };
  }

  showModal(): void {
    this.open = true;
  }
  close(): void {
    this.open = false;
  }
}

class FakeDocument {
  public body: FakeElement;
  public activeElement: FakeElement | null = null;
  public totalInnerHTMLWrites = 0;
  public totalAddEventListenerCalls = 0;
  public totalBoundingRectCalls = 0;

  constructor() {
    this.body = new FakeElement('body', this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createTextNode(text: string): FakeText {
    return new FakeText(text);
  }

  getElementById(id: string): FakeElement | null {
    return this.body.querySelector(`#${id}`);
  }

  querySelector(selector: string): FakeElement | null {
    return this.body.querySelector(selector);
  }

  querySelectorAll(selector: string): FakeElement[] {
    return this.body.querySelectorAll(selector);
  }
}

function setupFakeHudDom(): FakeDocument {
  const doc = new FakeDocument();
  const root = doc.createElement('div');
  doc.body.appendChild(root);

  const ids = [
    'hud-mode-badge',
    'hud-archetype-badge',
    'hp-bar-track',
    'hp-bar-fill',
    'hp-text',
    'bt-bar-track',
    'bt-bar-fill',
    'bt-text',
    'energy-text',
    'gold-text',
    'verdict-badge',
    'room-label',
    'perf-badge',
    'minimap-grid',
    'relic-strip',
    'pile-counts',
    'canvas-summary',
    'game-status-live',
    'btn-shop',
    'btn-bt-toggle',
    'btn-mute',
    'btn-menu',
    'menu-dialog',
    'reward-dialog',
    'shop-dialog',
    'end-dialog',
    'btn-start-run',
    'btn-close-menu',
    'btn-skip-reward',
    'btn-close-shop',
    'btn-end-endless',
    'btn-end-retry',
    'btn-end-menu',
    'archetype-grid',
    'reward-grid',
    'shop-grid',
    'shop-gold',
    'end-title',
    'end-summary',
    'end-stats'
  ];
  for (const id of ids) {
    const el = doc.createElement('div');
    el.id = id;
    root.appendChild(el);
  }

  const cardDock = doc.createElement('div');
  cardDock.className = 'card-dock';
  const anchoredSlots = doc.createElement('div');
  anchoredSlots.id = 'anchored-slots';
  const handSlots = doc.createElement('div');
  handSlots.id = 'hand-slots';
  cardDock.append(anchoredSlots, handSlots);
  root.appendChild(cardDock);

  return doc;
}

const NOOP_CALLBACKS: HudCallbacks = {
  onStartRun: () => {},
  onPlayAnchored: () => {},
  onPlayHand: () => {},
  onReorderHand: () => {},
  onDiscardHand: () => {},
  onSwapHand: () => {},
  onRotateHand: () => {},
  onFuseHandPair: () => false,
  onQuickFuse: () => false,
  onPickReward: () => {},
  onSkipReward: () => {},
  onOpenShop: () => {},
  onBuyShop: () => {},
  onCloseShop: () => {},
  onToggleBulletTime: () => {},
  onToggleMute: () => {}
};

describe('HUD DOM Reconciliation & Lean Telemetry Accessor', () => {
  const originalDocument = globalThis.document;

  afterEach(() => {
    if (originalDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      (globalThis as Record<string, unknown>).document = originalDocument;
    }
  });

  it('matches GameEngine.getSnapshot() telemetry fields across archetypes and Endless 105F', () => {
    const engine = new GameEngine();
    engine.startRun('campaign', 'barrage', 20270101);

    const stanceCard = createCardInstance('weapon_gatling_stance');
    const growthCard = createCardInstance('growth_ember_seed');
    const spendCard = createCardInstance('point_overcharge_surge');
    growCardInstance(growthCard, 5);
    engine.deck.hand.push(stanceCard, growthCard, spendCard);
    engine.player.energy = engine.player.maxEnergy;
    engine.player.verdictStacks = 4;
    expect(engine.playHandCard(engine.deck.hand.indexOf(stanceCard))).toBe(true);

    recordFallenSummon(
      engine.summonGraveyard,
      {
        id: 'summon_1',
        summonType: 'drone',
        x: 100,
        y: 100,
        vx: 0,
        vy: 0,
        radius: 12,
        hp: 30,
        maxHp: 30,
        damageMul: 1,
        fireCooldown: 0,
        fireInterval: 0.5,
        ttl: 0,
        maxTtl: 5,
        inheritMods: true,
        orbitAngle: 0,
        spriteId: 'summon_drone'
      },
      1.0,
      'expired'
    );

    const snap = engine.getSnapshot();
    const tel = engine.getHudTelemetry();

    expect(tel.condensedProjectiles).toBe(snap.condensedProjectiles);
    expect(tel.maxProjectileResonance).toBe(snap.maxProjectileResonance);
    expect(tel.ephemeralInHand).toBe(snap.ephemeralInHand);
    expect(tel.maxGrowthStacks).toBe(snap.maxGrowthStacks);
    expect(tel.totalGrowthStacks).toBe(snap.totalGrowthStacks);
    expect(tel.spendPointsReady).toBe(snap.spendPointsReady);
    expect(tel.summonGraveyardCount).toBe(snap.summonGraveyardCount);
    expect(tel.rearCritGuaranteed).toBe(snap.rearCritGuaranteed);
    expect(tel.weaponStance?.stanceId).toBe(snap.weaponStance?.stanceId);
    expect(tel.weaponStance?.name).toBe(snap.weaponStance?.name);
    expect(tel.weaponStance?.sustainedShots).toBe(snap.weaponStance?.sustainedShots);

    // Endless Floor 105 with 800 projectiles: getHudTelemetry() must be faster than getSnapshot()
    engine.startRun('endless', 'barrage', 88888);
    engine.loadEndlessFloor(105);
    for (let i = 0; i < 1100; i++) {
      const a = (Math.PI * 2 * i) / 1100;
      engine.projectiles.spawn({
        friendly: true,
        x: engine.player.x,
        y: engine.player.y,
        vx: Math.cos(a) * 420,
        vy: Math.sin(a) * 420,
        radius: 5,
        damage: 25,
        isCrit: false,
        pierceLeft: 1,
        bouncesLeft: 2,
        splitCount: 0,
        homing: 0,
        age: 0,
        maxAge: 3,
        spriteId: 'proj_player_bolt'
      });
    }
    engine.step(1 / 60);

    const snap105 = engine.getSnapshot();
    const tel105 = engine.getHudTelemetry();
    expect(tel105.condensedProjectiles).toBe(snap105.condensedProjectiles);
    expect(tel105.maxProjectileResonance).toBe(snap105.maxProjectileResonance);

    const t0 = performance.now();
    for (let i = 0; i < 1000; i++) engine.getSnapshot();
    const snapMs = performance.now() - t0;

    const t1 = performance.now();
    for (let i = 0; i < 1000; i++) engine.getHudTelemetry();
    const telMs = performance.now() - t1;

    expect(telMs).toBeLessThan(snapMs);
  });

  it('preserves card DOM node identity with zero steady-state innerHTML, listener, or tooltip reflow churn', () => {
    const fakeDoc = setupFakeHudDom();
    (globalThis as Record<string, unknown>).document = fakeDoc;

    const hud = new GameHud(NOOP_CALLBACKS);
    const engine = new GameEngine();
    engine.startRun('campaign', 'barrage', 20270101);

    // Initial sync mounts archetype strip and card buttons
    hud.sync(engine);

    const anchoredEl = fakeDoc.getElementById('anchored-slots')!;
    const handEl = fakeDoc.getElementById('hand-slots')!;
    const initialAnchoredBtns = [...anchoredEl.children];
    const initialHandBtns = handEl.children.filter((el) => el.classList.contains('card-btn'));
    expect(initialAnchoredBtns.length).toBeGreaterThan(0);
    expect(initialHandBtns.length).toBeGreaterThan(0);

    // Simulate hovering the first anchored card so tooltip is shown and positioned once
    initialAnchoredBtns[0].dispatchEvent('mouseover', { target: initialAnchoredBtns[0] });
    const tooltipEl = fakeDoc.getElementById('card-tooltip')!;
    expect(tooltipEl.hidden).toBe(false);
    expect(initialAnchoredBtns[0].getAttribute('aria-describedby')).toBe('card-tooltip');

    // Reset counters after initial mount + hover
    const baselineInnerHTML = fakeDoc.totalInnerHTMLWrites;
    const baselineListeners = fakeDoc.totalAddEventListenerCalls;
    const baselineRects = fakeDoc.totalBoundingRectCalls;

    // Simulate 120 combat frames (2.0s) of barrel heat ticks, energy regeneration, and anchored cooldown ticks
    engine.deck.anchored[0].cooldownRemaining = 1.5;
    engine.player.energy = 1.0;
    for (let f = 0; f < 120; f++) {
      engine.player.magazine.barrelHeat = (f % 95) + 1;
      engine.player.energy = Math.min(engine.player.maxEnergy, engine.player.energy + 0.04);
      engine.deck.anchored[0].cooldownRemaining = Math.max(
        0,
        engine.deck.anchored[0].cooldownRemaining - 1 / 60
      );
      hud.sync(engine);
    }

    // 1. Exact DOM node identity preserved for every anchored and hand card button
    const afterAnchoredBtns = [...anchoredEl.children];
    const afterHandBtns = handEl.children.filter((el) => el.classList.contains('card-btn'));
    expect(afterAnchoredBtns.length).toBe(initialAnchoredBtns.length);
    for (let i = 0; i < initialAnchoredBtns.length; i++) {
      expect(afterAnchoredBtns[i]).toBe(initialAnchoredBtns[i]);
    }
    expect(afterHandBtns.length).toBe(initialHandBtns.length);
    for (let i = 0; i < initialHandBtns.length; i++) {
      expect(afterHandBtns[i]).toBe(initialHandBtns[i]);
    }

    // 2. Zero innerHTML writes, zero addEventListener calls, and zero tooltip layout reflows during ticks
    expect(fakeDoc.totalInnerHTMLWrites).toBe(baselineInnerHTML);
    expect(fakeDoc.totalAddEventListenerCalls).toBe(baselineListeners);
    expect(fakeDoc.totalBoundingRectCalls).toBe(baselineRects);

    // 3. Dynamic state actually updated in place (cooldown reached 0 -> card became ready)
    expect(initialAnchoredBtns[0].getAttribute('aria-disabled')).toBeNull();
    expect(tooltipEl.hidden).toBe(false);
    expect(tooltipEl.textContent).toContain('冷却就绪');
  });
});
