import { CHAPTERS, ENDLESS_AFFIXES } from '../data/index.ts';
import { safeMul, safePow } from './bignum.ts';
import { SeededRng } from './rng.ts';
import type {
  ChapterDef,
  EndlessAffixDef,
  HazardEntity,
  HazardType,
  RoomNode,
  RoomType
} from './types.ts';

export const ARENA_W = 1120;
export const ARENA_H = 660;
export const WALL_PAD = 44;

const DIRS: Array<{ key: 'N' | 'S' | 'E' | 'W'; dx: number; dy: number; opp: 'N' | 'S' | 'E' | 'W' }> = [
  { key: 'N', dx: 0, dy: -1, opp: 'S' },
  { key: 'S', dx: 0, dy: 1, opp: 'N' },
  { key: 'E', dx: 1, dy: 0, opp: 'W' },
  { key: 'W', dx: -1, dy: 0, opp: 'E' }
];

function coordKey(gx: number, gy: number): string {
  return `${gx},${gy}`;
}

export function generateHazardsForRoom(
  roomType: RoomType,
  hazardPool: HazardType[],
  rng: SeededRng,
  roomId: string
): HazardEntity[] {
  if (roomType === 'start' || roomType === 'treasure' || roomType === 'shop') {
    return [];
  }
  if (roomType === 'forge_altar') {
    return [
      {
        id: `${roomId}_prop_forge`,
        type: 'forge_altar_prop',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.45,
        w: 76,
        h: 76,
        radius: 36,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        used: false,
        spriteId: 'prop_forge_altar'
      }
    ];
  }
  if (roomType === 'law_switch') {
    return [
      {
        id: `${roomId}_prop_law`,
        type: 'law_switch_prop',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.45,
        w: 84,
        h: 84,
        radius: 40,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        used: false,
        spriteId: 'prop_law_switch'
      }
    ];
  }
  if (roomType === 'synthesis_bench') {
    return [
      {
        id: `${roomId}_prop_synthesis_bench`,
        type: 'synthesis_bench_prop',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.45,
        w: 84,
        h: 84,
        radius: 38,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        used: false,
        spriteId: 'prop_synthesis_bench'
      }
    ];
  }
  if (roomType === 'vault') {
    return [
      {
        id: `${roomId}_prop_vault`,
        type: 'vault_prop',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.45,
        w: 84,
        h: 84,
        radius: 38,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        used: false,
        spriteId: 'prop_vault'
      }
    ];
  }
  const hazards: HazardEntity[] = [];
  if (roomType === 'gauntlet') {
    hazards.push({
      id: `${roomId}_prop_gauntlet`,
      type: 'gauntlet_sigil',
      x: ARENA_W * 0.5,
      y: ARENA_H * 0.5,
      w: 180,
      h: 180,
      radius: 90,
      hp: 9999,
      maxHp: 9999,
      active: true,
      timer: 0,
      dirX: 0,
      dirY: 0,
      spriteId: 'prop_gauntlet_sigil'
    });
  }
  const chosen =
    roomType === 'hazard'
      ? hazardPool
      : hazardPool.length > 0
        ? [rng.pick(hazardPool)]
        : [];

  let hIdx = 0;
  for (const hType of chosen) {
    if (hType === 'destructible_cover') {
      const positions = [
        { x: ARENA_W * 0.32, y: ARENA_H * 0.34 },
        { x: ARENA_W * 0.68, y: ARENA_H * 0.34 },
        { x: ARENA_W * 0.32, y: ARENA_H * 0.66 },
        { x: ARENA_W * 0.68, y: ARENA_H * 0.66 }
      ];
      for (const pos of positions) {
        hazards.push({
          id: `${roomId}_hz_${hIdx++}`,
          type: 'destructible_cover',
          x: pos.x,
          y: pos.y,
          w: 64,
          h: 36,
          radius: 26,
          hp: 90,
          maxHp: 90,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_cover'
        });
      }
    } else if (hType === 'pulse_floor') {
      hazards.push(
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'pulse_floor',
          x: ARENA_W * 0.35,
          y: ARENA_H * 0.5,
          w: 150,
          h: 150,
          radius: 75,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_pulse'
        },
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'pulse_floor',
          x: ARENA_W * 0.65,
          y: ARENA_H * 0.5,
          w: 150,
          h: 150,
          radius: 75,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 1.75,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_pulse'
        }
      );
    } else if (hType === 'conveyor') {
      hazards.push(
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'conveyor',
          x: ARENA_W * 0.5,
          y: ARENA_H * 0.3,
          w: 480,
          h: 64,
          radius: 40,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 1,
          dirY: 0,
          spriteId: 'hazard_conveyor'
        },
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'conveyor',
          x: ARENA_W * 0.5,
          y: ARENA_H * 0.7,
          w: 480,
          h: 64,
          radius: 40,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: -1,
          dirY: 0,
          spriteId: 'hazard_conveyor'
        }
      );
    } else if (hType === 'moving_laser') {
      hazards.push({
        id: `${roomId}_hz_${hIdx++}`,
        type: 'moving_laser',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.5,
        w: 22,
        h: ARENA_H - WALL_PAD * 2 - 40,
        radius: 14,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: rng.range(0, Math.PI * 2),
        dirX: 1,
        dirY: 0,
        spriteId: 'hazard_laser'
      });
    } else if (hType === 'explosive_barrel') {
      const spots = [
        { x: ARENA_W * 0.38, y: ARENA_H * 0.42 },
        { x: ARENA_W * 0.62, y: ARENA_H * 0.58 },
        { x: ARENA_W * 0.5, y: ARENA_H * 0.35 }
      ];
      for (const s of spots) {
        hazards.push({
          id: `${roomId}_hz_${hIdx++}`,
          type: 'explosive_barrel',
          x: s.x,
          y: s.y,
          w: 36,
          h: 36,
          radius: 18,
          hp: 30,
          maxHp: 30,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_barrel'
        });
      }
    } else if (hType === 'refract_portal') {
      const idA = `${roomId}_hz_${hIdx++}`;
      const idB = `${roomId}_hz_${hIdx++}`;
      hazards.push(
        {
          id: idA,
          type: 'refract_portal',
          x: ARENA_W * 0.27,
          y: ARENA_H * 0.5,
          w: 52,
          h: 52,
          radius: 26,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          pairId: idB,
          spriteId: 'hazard_portal'
        },
        {
          id: idB,
          type: 'refract_portal',
          x: ARENA_W * 0.73,
          y: ARENA_H * 0.5,
          w: 52,
          h: 52,
          radius: 26,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          pairId: idA,
          spriteId: 'hazard_portal'
        }
      );
    } else if (hType === 'sacrifice_altar' && roomType === 'hazard') {
      hazards.push({
        id: `${roomId}_hz_${hIdx++}`,
        type: 'sacrifice_altar',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.5,
        w: 58,
        h: 58,
        radius: 29,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        used: false,
        spriteId: 'hazard_altar'
      });
    } else if (hType === 'law_zone') {
      hazards.push({
        id: `${roomId}_hz_${hIdx++}`,
        type: 'law_zone',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.5,
        w: 220,
        h: 220,
        radius: 110,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        spriteId: 'hazard_law_zone'
      });
    } else if (hType === 'cryo_field') {
      hazards.push(
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'cryo_field',
          x: ARENA_W * 0.32,
          y: ARENA_H * 0.48,
          w: 152,
          h: 152,
          radius: 76,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_cryo_field'
        },
        {
          id: `${roomId}_hz_${hIdx++}`,
          type: 'cryo_field',
          x: ARENA_W * 0.68,
          y: ARENA_H * 0.52,
          w: 152,
          h: 152,
          radius: 76,
          hp: 9999,
          maxHp: 9999,
          active: true,
          timer: 0,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_cryo_field'
        }
      );
    } else if (hType === 'gravity_well') {
      hazards.push({
        id: `${roomId}_hz_${hIdx++}`,
        type: 'gravity_well',
        x: ARENA_W * 0.5,
        y: ARENA_H * 0.48,
        w: 190,
        h: 190,
        radius: 95,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        spriteId: 'hazard_gravity_well'
      });
    } else if (hType === 'sanction_pillar') {
      const spots = [
        { x: ARENA_W * 0.32, y: ARENA_H * 0.42, phase: 0 },
        { x: ARENA_W * 0.68, y: ARENA_H * 0.58, phase: 2.0 }
      ];
      for (const s of spots) {
        hazards.push({
          id: `${roomId}_hz_${hIdx++}`,
          type: 'sanction_pillar',
          x: s.x,
          y: s.y,
          w: 56,
          h: 56,
          radius: 28,
          hp: 240,
          maxHp: 240,
          active: true,
          timer: s.phase,
          dirX: 0,
          dirY: 0,
          spriteId: 'hazard_sanction_pillar'
        });
      }
    } else if (hType === 'chrono_rift') {
      hazards.push({
        id: `${roomId}_hz_${hIdx++}`,
        type: 'chrono_rift',
        x: ARENA_W * 0.72,
        y: ARENA_H * 0.5,
        w: 180,
        h: 180,
        radius: 90,
        hp: 9999,
        maxHp: 9999,
        active: true,
        timer: 0,
        dirX: 0,
        dirY: 0,
        spriteId: 'hazard_chrono_rift'
      });
    }
  }
  if (roomType === 'hazard' && !hazards.some((hz) => hz.type === 'sacrifice_altar')) {
    const hasCenterZone = hazards.some(
      (hz) => hz.type === 'law_zone' || hz.type === 'gravity_well'
    );
    hazards.push({
      id: `${roomId}_hz_${hIdx++}`,
      type: 'sacrifice_altar',
      x: hasCenterZone ? ARENA_W * 0.28 : ARENA_W * 0.5,
      y: ARENA_H * 0.5,
      w: 58,
      h: 58,
      radius: 29,
      hp: 9999,
      maxHp: 9999,
      active: true,
      timer: 0,
      dirX: 0,
      dirY: 0,
      used: false,
      spriteId: 'hazard_altar'
    });
  }
  return hazards;
}

export function generateChapterFloor(
  chapterIndex: number,
  rng: SeededRng
): { chapter: ChapterDef; rooms: Map<string, RoomNode>; startId: string } {
  const chapter = CHAPTERS[Math.max(0, Math.min(CHAPTERS.length - 1, chapterIndex - 1))];
  const baseTargetCount = Math.max(10, chapter.roomCount + 2);

  const coords: Array<{ gx: number; gy: number }> = [{ gx: 0, gy: 0 }];
  const occupied = new Set<string>(['0,0']);
  let minGx = 0;
  let maxGx = 0;
  let minGy = 0;
  let maxGy = 0;

  let guard = 0;
  while (coords.length < baseTargetCount && guard < 500) {
    guard++;
    const base = rng.pick(coords);
    const d = rng.pick(DIRS);
    const nx = base.gx + d.dx;
    const ny = base.gy + d.dy;
    const key = coordKey(nx, ny);
    if (occupied.has(key)) continue;
    // Keep layout compact inside 5x5 minimap bounds
    const nextMinX = Math.min(minGx, nx);
    const nextMaxX = Math.max(maxGx, nx);
    const nextMinY = Math.min(minGy, ny);
    const nextMaxY = Math.max(maxGy, ny);
    if (guard < 350 && (nextMaxX - nextMinX >= 5 || nextMaxY - nextMinY >= 5)) {
      continue;
    }
    // Prefer Isaac-like branching over dense 2x2 blobs
    let neighborCount = 0;
    for (const nd of DIRS) {
      if (occupied.has(coordKey(nx + nd.dx, ny + nd.dy))) neighborCount++;
    }
    if (neighborCount > 2 && rng.next() < 0.72) continue;
    occupied.add(key);
    coords.push({ gx: nx, gy: ny });
    minGx = nextMinX;
    maxGx = nextMaxX;
    minGy = nextMinY;
    maxGy = nextMaxY;
  }

  // Sort non-start rooms by Manhattan distance from (0,0)
  const nonStart = coords
    .slice(1)
    .sort((a, b) => Math.abs(b.gx) + Math.abs(b.gy) - (Math.abs(a.gx) + Math.abs(a.gy)));

  const assigned = new Map<{ gx: number; gy: number }, RoomType>();
  const assignSlot = (idx: number, rt: RoomType) => {
    const coord = nonStart[idx];
    if (coord && !assigned.has(coord)) {
      assigned.set(coord, rt);
    }
  };
  assignSlot(0, 'boss');
  assignSlot(1, 'gauntlet');
  assignSlot(2, 'elite');
  assignSlot(3, 'hazard');
  assignSlot(4, 'law_switch');
  assignSlot(5, 'forge_altar');
  assignSlot(nonStart.length - 1, 'treasure');
  assignSlot(Math.max(0, nonStart.length - 2), 'shop');

  const rooms = new Map<string, RoomNode>();

  for (const c of coords) {
    const id = coordKey(c.gx, c.gy);
    let type: RoomType = 'combat';
    if (c.gx === 0 && c.gy === 0) type = 'start';
    else type = assigned.get(c) ?? 'combat';

    const doors: Array<'N' | 'S' | 'E' | 'W'> = [];
    for (const d of DIRS) {
      if (occupied.has(coordKey(c.gx + d.dx, c.gy + d.dy))) {
        doors.push(d.key);
      }
    }

    const waveCount =
      type === 'boss'
        ? 1
        : type === 'elite'
          ? 2 + Math.min(2, chapter.index)
          : type === 'combat' || type === 'hazard'
            ? 3 + chapter.index
            : 0;

    const enemyWaveIds: string[] = [];
    let gauntletWave: number | undefined;
    let gauntletSecondWaveIds: string[] | undefined;

    if (type === 'boss') {
      enemyWaveIds.push(pickChapterBoss(chapter, rng));
    } else if (type === 'gauntlet') {
      gauntletWave = 1;
      enemyWaveIds.push(pickChapterElite(chapter, rng), rng.pick(chapter.enemyPool), rng.pick(chapter.enemyPool));
      gauntletSecondWaveIds = [pickChapterElite(chapter, rng), rng.pick(chapter.enemyPool), rng.pick(chapter.enemyPool)];
    } else if (type === 'elite') {
      enemyWaveIds.push(pickChapterElite(chapter, rng));
      for (let i = 1; i < waveCount; i++) {
        enemyWaveIds.push(rng.pick(chapter.enemyPool));
      }
    } else if (type === 'combat' || type === 'hazard') {
      for (let i = 0; i < waveCount; i++) {
        enemyWaveIds.push(rng.pick(chapter.enemyPool));
      }
    }

    const hazards = generateHazardsForRoom(type, chapter.hazards, rng, id);
    const initiallyCleared =
      type === 'start' ||
      type === 'treasure' ||
      type === 'shop' ||
      type === 'forge_altar' ||
      type === 'law_switch';

    rooms.set(id, {
      id,
      gx: c.gx,
      gy: c.gy,
      type,
      cleared: initiallyCleared,
      visited: type === 'start',
      doors,
      hazards,
      enemyWaveIds,
      gauntletWave,
      gauntletSecondWaveIds,
      specialResolved: false,
      lawLabel: chapter.lawMod?.name
    });
  }

  // Append synthesis_bench and vault rooms using a local deterministic RNG so base/subsequent chapter RNG state is untouched
  let layoutHash = (chapterIndex * 2654435761) >>> 0;
  for (const c of coords) {
    layoutHash = Math.imul(layoutHash ^ ((c.gx + 31) * 73856093) ^ ((c.gy + 31) * 19349663), 0x45d9f3b) >>> 0;
  }
  const extraRng = new SeededRng(layoutHash || 0x9e3779b9);
  const extraTypes: readonly RoomType[] = ['synthesis_bench', 'vault'];
  for (const extraType of extraTypes) {
    let placed: { gx: number; gy: number } | null = null;
    for (let attempt = 0; attempt < 250; attempt++) {
      const base = extraRng.pick(coords);
      const d = extraRng.pick(DIRS);
      const nx = base.gx + d.dx;
      const ny = base.gy + d.dy;
      const key = coordKey(nx, ny);
      if (occupied.has(key)) continue;
      const nextMinX = Math.min(minGx, nx);
      const nextMaxX = Math.max(maxGx, nx);
      const nextMinY = Math.min(minGy, ny);
      const nextMaxY = Math.max(maxGy, ny);
      if (attempt < 200 && (nextMaxX - nextMinX >= 5 || nextMaxY - nextMinY >= 5)) {
        continue;
      }
      let neighborCount = 0;
      for (const nd of DIRS) {
        if (occupied.has(coordKey(nx + nd.dx, ny + nd.dy))) neighborCount++;
      }
      if (attempt < 140 && neighborCount > 2) continue;
      occupied.add(key);
      placed = { gx: nx, gy: ny };
      coords.push(placed);
      minGx = nextMinX;
      maxGx = nextMaxX;
      minGy = nextMinY;
      maxGy = nextMaxY;
      break;
    }
    if (!placed) {
      outer: for (const base of coords) {
        for (const d of DIRS) {
          const nx = base.gx + d.dx;
          const ny = base.gy + d.dy;
          const key = coordKey(nx, ny);
          if (occupied.has(key)) continue;
          const nextMinX = Math.min(minGx, nx);
          const nextMaxX = Math.max(maxGx, nx);
          const nextMinY = Math.min(minGy, ny);
          const nextMaxY = Math.max(maxGy, ny);
          if (nextMaxX - nextMinX < 5 && nextMaxY - nextMinY < 5) {
            occupied.add(key);
            placed = { gx: nx, gy: ny };
            coords.push(placed);
            minGx = nextMinX;
            maxGx = nextMaxX;
            minGy = nextMinY;
            maxGy = nextMaxY;
            break outer;
          }
        }
      }
    }
    if (!placed) continue;

    const id = coordKey(placed.gx, placed.gy);
    const doors: Array<'N' | 'S' | 'E' | 'W'> = [];
    for (const d of DIRS) {
      const neighborId = coordKey(placed.gx + d.dx, placed.gy + d.dy);
      const neighbor = rooms.get(neighborId);
      if (neighbor) {
        doors.push(d.key);
        if (!neighbor.doors.includes(d.opp)) {
          neighbor.doors.push(d.opp);
        }
      }
    }

    rooms.set(id, {
      id,
      gx: placed.gx,
      gy: placed.gy,
      type: extraType,
      cleared: true,
      visited: false,
      doors,
      hazards: generateHazardsForRoom(extraType, chapter.hazards, extraRng, id),
      enemyWaveIds: [],
      specialResolved: false,
      lawLabel: chapter.lawMod?.name
    });
  }

  return { chapter, rooms, startId: '0,0' };
}

export const ENDLESS_APEX_BOSS_POOL: readonly string[] = [
  'boss_apex_singularity',
  'boss_apex_overlord'
];

export function pickChapterBoss(chapter: ChapterDef, rng: SeededRng): string {
  if (chapter.bossPool && chapter.bossPool.length > 0) {
    return rng.pick(chapter.bossPool);
  }
  return chapter.bossId;
}

export function pickChapterElite(chapter: ChapterDef, rng: SeededRng): string {
  if (chapter.elitePool && chapter.elitePool.length > 0) {
    return rng.pick(chapter.elitePool);
  }
  return chapter.eliteId;
}

export function isEndlessApexFloor(floor: number): boolean {
  const f = Math.max(1, Math.floor(floor));
  return f >= 12 && f % 6 === 0;
}

export interface EndlessFloorSpec {
  floor: number;
  hpScale: number;
  damageScale: number;
  speedScale: number;
  isBossFloor: boolean;
  affixes: EndlessAffixDef['id'][];
  chapterVisual: ChapterDef;
  room: RoomNode;
}

export function computeEndlessScaling(floor: number): {
  hpScale: number;
  damageScale: number;
  speedScale: number;
  affixCount: number;
} {
  const f = Math.max(1, floor);
  // Piecewise smooth exponential scaling that stays finite past floor 200
  const baseExp = f <= 20 ? safePow(1.16, f - 1) : safeMul(safePow(1.16, 19), safePow(1.11, f - 20));
  const dmgExp = f <= 20 ? safePow(1.07, f - 1) : safeMul(safePow(1.07, 19), safePow(1.045, f - 20));
  const speedScale = Math.min(1.85, 1 + (f - 1) * 0.014);
  const affixCount =
    f < 2 ? 0 : f < 5 ? 1 : f < 10 ? 2 : f < 20 ? 3 : f < 40 ? 4 : 5;
  return {
    hpScale: baseExp,
    damageScale: dmgExp,
    speedScale,
    affixCount
  };
}

const ENDLESS_NON_BOSS_ROTATION: readonly RoomType[] = [
  'combat',
  'hazard',
  'gauntlet',
  'forge_altar',
  'law_switch',
  'shop',
  'treasure'
];

export function generateEndlessFloor(
  floor: number,
  rng: SeededRng
): EndlessFloorSpec {
  const f = Math.max(1, Math.floor(floor));
  const chapterVisual = CHAPTERS[(f - 1) % CHAPTERS.length];
  const scaling = computeEndlessScaling(f);
  const isBossFloor = f % 3 === 0;

  const eligibleAffixes = ENDLESS_AFFIXES.filter((a) => f >= a.minFloor);
  const poolCopy = [...eligibleAffixes];
  rng.shuffle(poolCopy);
  const affixes = poolCopy.slice(0, scaling.affixCount).map((a) => a.id);

  const nonBossIndex = f - Math.floor(f / 3) - 1;
  const roomType: RoomType = isBossFloor
    ? 'boss'
    : ENDLESS_NON_BOSS_ROTATION[
        ((nonBossIndex % ENDLESS_NON_BOSS_ROTATION.length) +
          ENDLESS_NON_BOSS_ROTATION.length) %
          ENDLESS_NON_BOSS_ROTATION.length
      ];

  const enemyWaveIds: string[] = [];
  let gauntletWave: number | undefined;
  let gauntletSecondWaveIds: string[] | undefined;

  if (roomType === 'boss') {
    if (isEndlessApexFloor(f)) {
      const apexIndex = Math.floor((f - 12) / 6) % ENDLESS_APEX_BOSS_POOL.length;
      const primaryApex = ENDLESS_APEX_BOSS_POOL[apexIndex];
      enemyWaveIds.push(primaryApex);
      if (f >= 24 && f % 12 === 0) {
        const secondaryApex =
          ENDLESS_APEX_BOSS_POOL[(apexIndex + 1) % ENDLESS_APEX_BOSS_POOL.length];
        enemyWaveIds.push(secondaryApex);
      }
      const escortCount = f >= 24 && f % 12 === 0 ? 1 : Math.min(3, 1 + Math.floor(f / 12));
      for (let i = 0; i < escortCount; i++) {
        enemyWaveIds.push(rng.pick(chapterVisual.enemyPool));
      }
    } else {
      enemyWaveIds.push(pickChapterBoss(chapterVisual, rng));
      const escortCount = Math.min(4, 1 + Math.floor(f / 6));
      for (let i = 0; i < escortCount; i++) {
        enemyWaveIds.push(rng.pick(chapterVisual.enemyPool));
      }
    }
  } else if (roomType === 'gauntlet') {
    gauntletWave = 1;
    const waveSize = Math.min(6, 3 + Math.floor(f * 0.15));
    enemyWaveIds.push(pickChapterElite(chapterVisual, rng));
    while (enemyWaveIds.length < waveSize) {
      enemyWaveIds.push(rng.pick(chapterVisual.enemyPool));
    }
    gauntletSecondWaveIds = [pickChapterElite(chapterVisual, rng)];
    while (gauntletSecondWaveIds.length < waveSize) {
      gauntletSecondWaveIds.push(rng.pick(chapterVisual.enemyPool));
    }
  } else if (roomType === 'combat' || roomType === 'hazard') {
    const count = Math.min(10, 4 + Math.floor(f * 0.35));
    if (f >= 4) enemyWaveIds.push(pickChapterElite(chapterVisual, rng));
    while (enemyWaveIds.length < count) {
      enemyWaveIds.push(rng.pick(chapterVisual.enemyPool));
    }
  }

  const roomId = `endless_${f}`;
  const initiallyCleared =
    roomType === 'forge_altar' ||
    roomType === 'law_switch' ||
    roomType === 'shop' ||
    roomType === 'treasure';
  const room: RoomNode = {
    id: roomId,
    gx: 0,
    gy: 0,
    type: roomType,
    cleared: initiallyCleared,
    visited: true,
    doors: ['N'],
    hazards: generateHazardsForRoom(roomType, chapterVisual.hazards, rng, roomId),
    enemyWaveIds,
    gauntletWave,
    gauntletSecondWaveIds,
    specialResolved: false,
    lawLabel:
      affixes.length > 0
        ? `爬塔第 ${f} 层词条：${affixes.join(' + ')}`
        : `爬塔第 ${f} 层`
  };

  return {
    floor: f,
    hpScale: scaling.hpScale,
    damageScale: scaling.damageScale,
    speedScale: scaling.speedScale,
    isBossFloor,
    affixes,
    chapterVisual,
    room
  };
}
