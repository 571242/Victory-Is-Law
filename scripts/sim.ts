import { GameEngine } from '../src/core/engine.ts';
import { ARENA_H, ARENA_W, computeEndlessScaling } from '../src/core/levelGen.ts';
import type { ArchetypeId, RoomNode } from '../src/core/types.ts';
import { ARCHETYPE_LIST } from '../src/data/index.ts';

interface ArchetypeReport {
  archetype: ArchetypeId;
  runs: number;
  wins: number;
  winRatePct: number;
  avgChaptersCleared: number;
  avgKills: number;
  avgCardsPlayed: number;
  avgEphemeralGen: number;
  maxSingleHit: number;
  nanDetected: boolean;
  deadlocks: number;
}

const RUNS_PER_ARCHETYPE = Number(process.env.SIM_RUNS_PER_ARCH ?? 125);
const SIM_DT = 1 / 25;
const MAX_SIM_SECONDS_PER_RUN = 340;

function pickBestRewardIndex(engine: GameEngine): number {
  let bestIdx = 0;
  let bestScore = -1;
  engine.rewards.forEach((rw, idx) => {
    let score = 1;
    if (rw.rarity === 'law') score += 5;
    else if (rw.rarity === 'epic') score += 3;
    else if (rw.rarity === 'rare') score += 2;
    if (rw.kind === 'relic' || rw.kind === 'overlimit') score += 3;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function findNextDoorTowardTarget(engine: GameEngine): 'N' | 'S' | 'E' | 'W' | null {
  const cur = engine.currentRoom;
  if (cur.doors.length === 0) return null;

  // Prefer unvisited non-boss rooms first (for powerups), then boss room
  const targetFilter = (r: RoomNode) => !r.visited && r.type !== 'boss';
  const fallbackFilter = (r: RoomNode) => !r.visited;

  const bfs = (predicate: (r: RoomNode) => boolean): 'N' | 'S' | 'E' | 'W' | null => {
    const queue: Array<{ room: RoomNode; firstDir: 'N' | 'S' | 'E' | 'W' | null }> = [
      { room: cur, firstDir: null }
    ];
    const seen = new Set<string>([cur.id]);
    while (queue.length > 0) {
      const node = queue.shift()!;
      if (node.room.id !== cur.id && predicate(node.room)) {
        return node.firstDir;
      }
      for (const dir of node.room.doors) {
        const dx = dir === 'E' ? 1 : dir === 'W' ? -1 : 0;
        const dy = dir === 'S' ? 1 : dir === 'N' ? -1 : 0;
        const nid = `${node.room.gx + dx},${node.room.gy + dy}`;
        if (seen.has(nid)) continue;
        const nextRoom = engine.rooms.get(nid);
        if (!nextRoom) continue;
        seen.add(nid);
        queue.push({ room: nextRoom, firstDir: node.firstDir ?? dir });
      }
    }
    return null;
  };

  return bfs(targetFilter) ?? bfs(fallbackFilter) ?? cur.doors[0];
}

function simulateSingleCampaignRun(
  archetype: ArchetypeId,
  seed: number
): {
  won: boolean;
  chaptersCleared: number;
  kills: number;
  cardsPlayed: number;
  ephemeralGen: number;
  maxSingleHit: number;
  nanDetected: boolean;
  deadlocked: boolean;
} {
  const engine = new GameEngine(seed);
  engine.startRun('campaign', archetype, seed);

  // Bot skill profile tuned to represent an engaged human player with occasional mistakes
  let strafeSign = seed % 2 === 0 ? 1 : -1;
  let strafeTimer = 0;
  let cardThinkTimer = 0;
  let btPulseTimer = 0;
  let simTime = 0;
  let loopGuard = 0;
  let nanDetected = false;

  while (
    engine.phase !== 'victory' &&
    engine.phase !== 'gameover' &&
    simTime < MAX_SIM_SECONDS_PER_RUN &&
    loopGuard < 16000
  ) {
    loopGuard++;
    if (engine.phase === 'reward') {
      engine.pickReward(pickBestRewardIndex(engine));
      continue;
    }
    if (engine.phase === 'shop') {
      if (engine.shopItems.length > 0 && engine.player.gold >= (engine.shopItems[0].costGold ?? 999)) {
        engine.buyShopItem(0);
      }
      engine.closeShop();
      continue;
    }

    // Buy heal/upgrade in shop rooms if affordable
    if (engine.currentRoom.type === 'shop' && engine.shopItems.length > 0 && engine.player.gold >= 20) {
      engine.openShop();
      engine.buyShopItem(0);
      engine.closeShop();
    }

    if (engine.currentRoom.cleared) {
      const dir = findNextDoorTowardTarget(engine);
      if (dir) {
        engine.moveThroughDoor(dir);
      } else {
        break;
      }
      continue;
    }

    strafeTimer += SIM_DT;
    if (strafeTimer > 1.4) {
      strafeTimer = 0;
      strafeSign = -strafeSign;
    }

    // Find nearest enemy & nearest dangerous enemy projectile
    let target = engine.enemies[0];
    let targetDist = Infinity;
    for (const e of engine.enemies) {
      const d = Math.hypot(e.x - engine.player.x, e.y - engine.player.y);
      if (d < targetDist) {
        targetDist = d;
        target = e;
      }
    }

    let evadeX = 0;
    let evadeY = 0;
    let dangerNear = false;
    for (let pi = 0; pi < engine.projectiles.activeItems.length; pi++) {
      const p = engine.projectiles.activeItems[pi];
      if (p.friendly) continue;
      const dx = engine.player.x - p.x;
      const dy = engine.player.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 92 && d > 0.1) {
        evadeX += (dx / d) * (1 - d / 92) * 2.2;
        evadeY += (dy / d) * (1 - d / 92) * 2.2;
        if (d < 46) dangerNear = true;
      }
    }

    if (target) {
      engine.input.aimX = target.x;
      engine.input.aimY = target.y;
      engine.input.fireHeld = true;

      const dx = target.x - engine.player.x;
      const dy = target.y - engine.player.y;
      const d = Math.hypot(dx, dy) || 1;
      const nx = dx / d;
      const ny = dy / d;
      let moveX = -ny * strafeSign + evadeX;
      let moveY = nx * strafeSign + evadeY;
      if (d < 175) {
        moveX -= nx * 0.9;
        moveY -= ny * 0.9;
      } else if (d > 330) {
        moveX += nx * 0.65;
        moveY += ny * 0.65;
      }
      // Pull slightly away from arena corners
      if (engine.player.x < 120) moveX += 0.9;
      if (engine.player.x > ARENA_W - 120) moveX -= 0.9;
      if (engine.player.y < 110) moveY += 0.9;
      if (engine.player.y > ARENA_H - 110) moveY -= 0.9;

      engine.input.right = moveX > 0.18;
      engine.input.left = moveX < -0.18;
      engine.input.down = moveY > 0.18;
      engine.input.up = moveY < -0.18;

      if (dangerNear && engine.player.dodgeCooldown <= 0 && engine.rng.next() < 0.42) {
        engine.triggerDodge();
      }
    } else {
      engine.input.fireHeld = false;
    }

    // Archetype-specific bullet-time & card play cadence
    btPulseTimer += SIM_DT;
    if (archetype === 'verdict') {
      if (engine.player.bulletTime > 38 && engine.player.verdictStacks < 5) {
        engine.input.bulletTimeHeld = true;
      } else if (engine.player.verdictStacks >= 5 || engine.player.bulletTime < 15) {
        engine.input.bulletTimeHeld = false;
      }
    } else {
      engine.input.bulletTimeHeld = dangerNear && engine.player.bulletTime > 30 && btPulseTimer % 2.5 < 0.7;
    }

    cardThinkTimer += SIM_DT;
    if (cardThinkTimer >= 0.34) {
      cardThinkTimer = 0;
      // Play anchored cards when ready
      if (engine.deck.anchored[0] && engine.deck.anchored[0].cooldownRemaining <= 0) {
        engine.playAnchoredCard(0);
      }
      if (engine.deck.anchored[1] && engine.deck.anchored[1].cooldownRemaining <= 0) {
        if (archetype !== 'verdict' || engine.player.verdictStacks >= 4) {
          engine.playAnchoredCard(1);
        }
      }
      // Play hand card (respecting special card play conditions!)
      const idx = engine.deck.hand.findIndex(
        (c) => !c.isInterference && engine.canPlayCard(c, false)
      );
      if (idx >= 0) {
        engine.playHandCard(idx);
      }
    }

    engine.step(SIM_DT);
    simTime += SIM_DT;

    if (
      !Number.isFinite(engine.player.hp) ||
      !Number.isFinite(engine.player.x) ||
      !Number.isFinite(engine.stats.maxSingleHit)
    ) {
      nanDetected = true;
      break;
    }
  }

  return {
    won: engine.phase === 'victory',
    chaptersCleared: engine.stats.chaptersCleared,
    kills: engine.stats.kills,
    cardsPlayed: engine.stats.cardsPlayed,
    ephemeralGen: engine.stats.ephemeralGenerated,
    maxSingleHit: engine.stats.maxSingleHit,
    nanDetected,
    deadlocked: engine.phase !== 'victory' && engine.phase !== 'gameover'
  };
}

function runEndlessStressCheck(): {
  ok: boolean;
  floor105HpScale: number;
  peakProjectiles: number;
  condensedMerges: number;
} {
  let ok = true;
  let floor105HpScale = 1;
  for (let f = 1; f <= 120; f++) {
    const s = computeEndlessScaling(f);
    if (!Number.isFinite(s.hpScale) || !Number.isFinite(s.damageScale) || s.hpScale <= 0) {
      ok = false;
    }
    if (f === 105) floor105HpScale = s.hpScale;
  }

  // Stress test 1200 simultaneous projectiles condensation & floor 105 combat step
  const engine = new GameEngine(99999);
  engine.startRun('endless', 'barrage', 99999);
  engine.grantRelic('overlimit_multishot');
  engine.grantRelic('overlimit_multishot');
  engine.grantRelic('overlimit_exponential_law');
  engine.loadEndlessFloor(105);

  for (let i = 0; i < 1200; i++) {
    const a = (Math.PI * 2 * i) / 1200;
    engine.projectiles.spawn({
      friendly: true,
      x: engine.player.x + Math.cos(a) * 15,
      y: engine.player.y + Math.sin(a) * 15,
      vx: Math.cos(a) * 480,
      vy: Math.sin(a) * 480,
      radius: 5,
      damage: 1e9,
      isCrit: true,
      pierceLeft: 2,
      bouncesLeft: 2,
      splitCount: 0,
      homing: 0,
      age: 0,
      maxAge: 2,
      spriteId: 'proj_player_bolt'
    });
  }
  const peakProjectiles = engine.projectiles.activeCount;
  const condensedMerges = engine.projectiles.condensedMerges;
  for (let s = 0; s < 30; s++) {
    engine.step(1 / 30);
  }

  if (
    condensedMerges <= 0 ||
    peakProjectiles > 850 ||
    !Number.isFinite(engine.stats.maxSingleHit)
  ) {
    ok = false;
  }

  return { ok, floor105HpScale, peakProjectiles, condensedMerges };
}

function main(): void {
  const t0 = Date.now();
  const reports: ArchetypeReport[] = [];
  let totalRuns = 0;
  let failedGate = false;

  for (const arch of ARCHETYPE_LIST) {
    let wins = 0;
    let sumChapters = 0;
    let sumKills = 0;
    let sumCards = 0;
    let sumEph = 0;
    let maxHit = 0;
    let nanDetected = false;
    let deadlocks = 0;

    for (let i = 0; i < RUNS_PER_ARCHETYPE; i++) {
      const seed = 10000 + arch.id.charCodeAt(0) * 1000 + i * 17;
      const res = simulateSingleCampaignRun(arch.id, seed);
      totalRuns++;
      if (res.won) wins++;
      sumChapters += res.chaptersCleared;
      sumKills += res.kills;
      sumCards += res.cardsPlayed;
      sumEph += res.ephemeralGen;
      if (res.maxSingleHit > maxHit) maxHit = res.maxSingleHit;
      if (res.nanDetected) nanDetected = true;
      if (res.deadlocked) deadlocks++;
    }

    const winRatePct = Number(((wins / RUNS_PER_ARCHETYPE) * 100).toFixed(1));
    reports.push({
      archetype: arch.id,
      runs: RUNS_PER_ARCHETYPE,
      wins,
      winRatePct,
      avgChaptersCleared: Number((sumChapters / RUNS_PER_ARCHETYPE).toFixed(2)),
      avgKills: Number((sumKills / RUNS_PER_ARCHETYPE).toFixed(1)),
      avgCardsPlayed: Number((sumCards / RUNS_PER_ARCHETYPE).toFixed(1)),
      avgEphemeralGen: Number((sumEph / RUNS_PER_ARCHETYPE).toFixed(1)),
      maxSingleHit: Math.round(maxHit),
      nanDetected,
      deadlocks
    });
  }

  const endlessStress = runEndlessStressCheck();
  const elapsedMs = Date.now() - t0;

  console.log(`\n=== VICTORY IS LAW Headless Simulator (${totalRuns} runs in ${elapsedMs}ms) ===`);
  for (const r of reports) {
    const inBand = r.winRatePct >= 35 && r.winRatePct <= 70;
    console.log(
      `[${inBand && !r.nanDetected && r.deadlocks === 0 ? 'PASS' : 'FAIL'}] ${r.archetype.padEnd(8)} | winRate=${String(r.winRatePct).padStart(5)}% (${r.wins}/${r.runs}) | avgCh=${r.avgChaptersCleared} | kills=${r.avgKills} | cards=${r.avgCardsPlayed} | eph=${r.avgEphemeralGen} | maxHit=${r.maxSingleHit} | deadlocks=${r.deadlocks}`
    );
    if (!inBand || r.nanDetected || r.deadlocks > 0) {
      failedGate = true;
    }
  }

  console.log(
    `[${endlessStress.ok ? 'PASS' : 'FAIL'}] Endless 105F Stress | hpScale@105F=${endlessStress.floor105HpScale.toExponential(2)} | peakActiveProj=${endlessStress.peakProjectiles} | condensedMerges=${endlessStress.condensedMerges}`
  );
  if (!endlessStress.ok) failedGate = true;

  if (failedGate) {
    console.error('\nSIMULATION BALANCE/STABILITY GATE FAILED!');
    process.exit(1);
  }
  console.log('\nALL HEADLESS SIMULATION GATES PASSED!');
}

main();
