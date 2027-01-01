import './styles.css';
import { GameEngine } from './core/engine.ts';
import { ARENA_H, ARENA_W } from './core/levelGen.ts';
import type { ArchetypeId, EngineSnapshot, GameMode } from './core/types.ts';
import { ARCHETYPE_LIST } from './data/index.ts';
import { ProceduralAudio } from './render/audio.ts';
import { CanvasRenderer } from './render/canvasRenderer.ts';
import { GameHud } from './ui/hud.ts';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const engine = new GameEngine(20270101);
const renderer = new CanvasRenderer();
const audio = new ProceduralAudio();

const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
renderer.reducedMotion = reducedMotionMq.matches;
reducedMotionMq.addEventListener('change', (ev) => {
  renderer.reducedMotion = ev.matches;
});

let btToggleLock = false;

const hud = new GameHud({
  onStartRun: (mode, archetype) => {
    audio.unlock();
    btToggleLock = false;
    engine.input.bulletTimeHeld = false;
    engine.startRun(mode, archetype, Date.now());
    hud.announce(`已开始 ${mode === 'endless' ? '永恒爬塔' : '主线闯关'}，流派 ${archetype}`);
    canvas.focus();
  },
  onPlayAnchored: (index) => {
    audio.unlock();
    engine.playAnchoredCard(index);
  },
  onPlayHand: (index) => {
    audio.unlock();
    engine.playHandCard(index);
  },
  onReorderHand: (fromIndex, toIndex) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
    audio.unlock();
    if (engine.reorderHand(fromIndex, toIndex)) {
      hud.announce(`已调整弹夹顺序：槽位 ${fromIndex + 1} → ${toIndex + 1}`);
    }
  },
  onDiscardHand: (index) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
    audio.unlock();
    engine.discardHandCard(index);
  },
  onSwapHand: (indexA, indexB) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
    audio.unlock();
    engine.swapHandSlots(indexA, indexB);
  },
  onRotateHand: (direction) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
    audio.unlock();
    engine.rotateHand(direction);
  },
  onFuseHandPair: (indexA, indexB) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return false;
    audio.unlock();
    return Boolean(engine.fuseHandCards(indexA, indexB));
  },
  onQuickFuse: () => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return false;
    audio.unlock();
    return Boolean(engine.quickFuseTopPair());
  },
  onPickReward: (index) => {
    engine.pickReward(index);
    canvas.focus();
  },
  onSkipReward: () => {
    engine.skipReward();
    canvas.focus();
  },
  onOpenShop: () => {
    engine.openShop();
  },
  onBuyShop: (index) => {
    engine.buyShopItem(index);
  },
  onCloseShop: () => {
    engine.closeShop();
    canvas.focus();
  },
  onToggleBulletTime: () => {
    audio.unlock();
    btToggleLock = !btToggleLock;
    engine.input.bulletTimeHeld = btToggleLock;
  },
  onToggleMute: () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    hud.setMutedVisual(audio.muted);
  }
});

// Pointer input mapped accurately to 1120x660 logical arena coordinates
function updateAimFromPointer(e: PointerEvent): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  engine.input.aimX = ((e.clientX - rect.left) / rect.width) * ARENA_W;
  engine.input.aimY = ((e.clientY - rect.top) / rect.height) * ARENA_H;
}

canvas.addEventListener('pointermove', updateAimFromPointer);
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  updateAimFromPointer(e);
  if (e.button === 0) {
    engine.input.fireHeld = true;
  } else if (e.button === 2) {
    engine.input.bulletTimeHeld = true;
  }
});
window.addEventListener('pointerup', (e) => {
  if (e.button === 0) {
    engine.input.fireHeld = false;
  } else if (e.button === 2 && !btToggleLock) {
    engine.input.bulletTimeHeld = false;
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Keyboard controls (strictly disabled while modal dialogs are open)
window.addEventListener('keydown', (e) => {
  if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
  audio.unlock();

  if (e.code === 'KeyW' || e.code === 'ArrowUp') engine.input.up = true;
  else if (e.code === 'KeyS' || e.code === 'ArrowDown') engine.input.down = true;
  else if (e.code === 'KeyA' || e.code === 'ArrowLeft') engine.input.left = true;
  else if (e.code === 'KeyD' || e.code === 'ArrowRight') engine.input.right = true;
  else if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    if (document.activeElement === canvas || document.activeElement === document.body) {
      e.preventDefault();
      engine.triggerDodge();
    }
  } else if (e.code === 'KeyF') {
    engine.input.bulletTimeHeld = true;
  } else if (e.code === 'KeyQ') {
    engine.playAnchoredCard(0);
  } else if (e.code === 'KeyE') {
    engine.playAnchoredCard(1);
  } else if (e.code === 'KeyX') {
    engine.discardHandCard(0);
  } else if (e.code === 'KeyZ') {
    if (engine.swapHand(0, 1)) {
      hud.announce('已交换 1 号与 2 号弹夹膛位');
    }
  } else if (e.code === 'KeyC') {
    hud.toggleSynthesisMode();
    hud.sync(engine);
    hud.announce(
      hud.isSynthesisModeActive()
        ? '已进入卡牌合成模式：选择两张兼容手牌即可锻造。'
        : '已退出卡牌合成模式。'
    );
  } else if (e.code === 'KeyV') {
    if (engine.quickFuseTopPair()) {
      hud.clearSynthesisMode();
      hud.sync(engine);
      hud.announce('快捷合成成功！锻造牌已加入手牌。');
    }
  } else if (e.code === 'KeyR') {
    if (hud.isSynthesisModeActive()) {
      if (engine.quickFuseTopPair()) {
        hud.clearSynthesisMode();
        hud.sync(engine);
        hud.announce('快捷合成成功！锻造牌已加入手牌。');
      }
    } else {
      engine.swapHandSlots(0, 1);
    }
  } else if (e.code === 'Escape' && hud.isSynthesisModeActive()) {
    hud.clearSynthesisMode();
    hud.sync(engine);
  } else if (e.code === 'BracketLeft') {
    engine.rotateHand('left');
  } else if (e.code === 'BracketRight') {
    engine.rotateHand('right');
  } else if (e.code.startsWith('Digit')) {
    const num = Number(e.code.replace('Digit', ''));
    if (num >= 1 && num <= 7) {
      if (e.altKey) {
        e.preventDefault();
        engine.swapHandSlots(0, num === 1 ? 1 : num - 1);
      } else if (hud.isSynthesisModeActive()) {
        hud.handleSynthesisDigit(engine, num - 1);
        hud.sync(engine);
      } else {
        engine.playHandCard(num - 1);
      }
    }
  }
});

// Mouse wheel rotates magazine chamber (disabled while modal dialogs are open)
window.addEventListener(
  'wheel',
  (e) => {
    if (hud.isAnyModalOpen() || engine.phase !== 'playing') return;
    if (e.deltaY === 0) return;
    e.preventDefault();
    audio.unlock();
    engine.rotateHand(e.deltaY < 0 ? 'left' : 'right');
  },
  { passive: false }
);

window.addEventListener('keyup', (e) => {
  if (e.code === 'KeyW' || e.code === 'ArrowUp') engine.input.up = false;
  else if (e.code === 'KeyS' || e.code === 'ArrowDown') engine.input.down = false;
  else if (e.code === 'KeyA' || e.code === 'ArrowLeft') engine.input.left = false;
  else if (e.code === 'KeyD' || e.code === 'ArrowRight') engine.input.right = false;
  else if (e.code === 'KeyF' && !btToggleLock) engine.input.bulletTimeHeld = false;
});

window.addEventListener('blur', () => {
  engine.input.up = false;
  engine.input.down = false;
  engine.input.left = false;
  engine.input.right = false;
  engine.input.fireHeld = false;
  if (!btToggleLock) engine.input.bulletTimeHeld = false;
});

// Main animation loop
let lastTs = performance.now();
let rafFpsSamples: number[] = [];

function frame(now: number): void {
  const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;
  rafFpsSamples.push(1 / rawDt);
  if (rafFpsSamples.length > 60) rafFpsSamples.shift();

  engine.step(rawDt);
  audio.setBulletTimeFilter(engine.player.bulletTimeActive);
  audio.playEvents(engine.drainAudioEvents());

  renderer.render(ctx, engine);
  hud.sync(engine);
  requestAnimationFrame(frame);
}

// Show main menu on boot and start RAF loop
hud.openMenu();
requestAnimationFrame(frame);

// Protected automation & inspection contract for Playwright smoke & Stitch Loop
export interface VictoryLawDebugApi {
  startRun: (mode: GameMode, archetype: ArchetypeId, seed?: number) => EngineSnapshot;
  stepSeconds: (seconds: number) => EngineSnapshot;
  getSnapshot: () => EngineSnapshot;
  setBulletTime: (active: boolean) => void;
  playAnchored: (index: number) => boolean;
  playHand: (index: number) => boolean;
  reorderHand: (fromIndex: number, toIndex: number) => boolean;
  swapHand: (indexA: number, indexB: number) => boolean;
  rotateMagazine: (dir?: 1 | -1) => boolean;
  fuseHandPair: (indexA: number, indexB: number) => boolean;
  quickFuse: () => boolean;
  pickReward: (index: number) => boolean;
  jumpToEndlessFloor: (floor: number) => EngineSnapshot;
  spawnStressProjectiles: (count: number) => EngineSnapshot;
  listArchetypes: () => string[];
  getRegistryIds: () => string[];
  getApproxFps: () => number;
}

declare global {
  interface Window {
    __VICTORY_LAW__: VictoryLawDebugApi;
  }
}

window.__VICTORY_LAW__ = {
  startRun: (mode, archetype, seed = 20270101) => {
    hud.closeMenu();
    engine.startRun(mode, archetype, seed);
    renderer.render(ctx, engine);
    hud.sync(engine);
    return engine.getSnapshot();
  },
  stepSeconds: (seconds) => {
    const steps = Math.max(1, Math.round(seconds / (1 / 60)));
    for (let i = 0; i < steps; i++) {
      engine.step(1 / 60);
    }
    renderer.render(ctx, engine);
    hud.sync(engine);
    return engine.getSnapshot();
  },
  getSnapshot: () => engine.getSnapshot(),
  setBulletTime: (active) => {
    btToggleLock = active;
    engine.input.bulletTimeHeld = active;
  },
  playAnchored: (index) => engine.playAnchoredCard(index),
  playHand: (index) => engine.playHandCard(index),
  reorderHand: (fromIndex, toIndex) => engine.reorderHand(fromIndex, toIndex),
  swapHand: (indexA, indexB) => engine.swapHand(indexA, indexB),
  rotateMagazine: (dir = 1) => engine.rotateMagazine(dir),
  fuseHandPair: (indexA, indexB) => Boolean(engine.fuseHandCards(indexA, indexB)),
  quickFuse: () => Boolean(engine.quickFuseTopPair()),
  pickReward: (index) => engine.pickReward(index),
  jumpToEndlessFloor: (floor) => {
    engine.mode = 'endless';
    engine.loadEndlessFloor(floor);
    renderer.render(ctx, engine);
    hud.sync(engine);
    return engine.getSnapshot();
  },
  spawnStressProjectiles: (count) => {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / Math.max(1, count);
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
    renderer.render(ctx, engine);
    hud.sync(engine);
    return engine.getSnapshot();
  },
  listArchetypes: () => ARCHETYPE_LIST.map((a) => a.id),
  getRegistryIds: () => renderer.registry.listIds(),
  getApproxFps: () =>
    rafFpsSamples.length > 0
      ? Math.round(rafFpsSamples.reduce((a, b) => a + b, 0) / rafFpsSamples.length)
      : 60
};
