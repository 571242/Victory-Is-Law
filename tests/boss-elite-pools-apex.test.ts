import { describe, expect, it, vi } from 'vitest';
import {
  BOSS_PATTERN_HANDLERS,
  MAX_BOSS_DANGER_ZONES,
  getTelegraphDuration,
  isBossPattern
} from '../src/core/bossChoreography.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import {
  ENDLESS_APEX_BOSS_POOL,
  generateChapterFloor,
  generateEndlessFloor,
  isEndlessApexFloor
} from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import { CHAPTERS, ENEMIES } from '../src/data/index.ts';
import { CanvasRenderer } from '../src/render/canvasRenderer.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Chapter Boss & Elite Pools with Endless Apex Bosses', () => {
  const ORIGINAL_BOSS_IDS = [
    'boss_order_arbiter',
    'boss_clockwork_architect',
    'boss_twin_paradox',
    'boss_destined_fate'
  ];
  const NEW_CHAPTER_BOSS_IDS = [
    'boss_prism_overseer',
    'boss_furnace_tyrant',
    'boss_chrono_weaver',
    'boss_axiom_sovereign'
  ];
  const APEX_BOSS_IDS = ['boss_apex_singularity', 'boss_apex_overlord'];
  const ORIGINAL_ELITE_IDS = [
    'shield_warden',
    'rail_colossus',
    'swarm_carrier',
    'law_arbiter_elite'
  ];
  const NEW_ELITE_IDS = [
    'prism_vanguard',
    'slag_juggernaut',
    'mirror_archon',
    'verdict_inquisitor'
  ];

  it('preserves all 24 original enemies and adds 4 chapter elites, 4 chapter bosses, and 2 Endless Apex bosses (34 total)', () => {
    expect(ENEMIES.length).toBe(34);
    const idSet = new Set(ENEMIES.map((e) => e.id));
    expect(idSet.size).toBe(34);

    for (const id of [
      ...ORIGINAL_BOSS_IDS,
      ...NEW_CHAPTER_BOSS_IDS,
      ...APEX_BOSS_IDS,
      ...ORIGINAL_ELITE_IDS,
      ...NEW_ELITE_IDS
    ]) {
      expect(idSet.has(id), `Expected enemy id ${id} in ENEMIES`).toBe(true);
    }

    const bosses = ENEMIES.filter((e) => e.role === 'boss');
    const elites = ENEMIES.filter((e) => e.role === 'elite');
    expect(bosses.length).toBe(10);
    expect(elites.length).toBe(8);
  });

  it('retains scalar bossId/eliteId and defines 2-entry bossPool and elitePool for all 4 chapters', () => {
    expect(CHAPTERS.length).toBe(4);
    for (let i = 0; i < CHAPTERS.length; i++) {
      const ch = CHAPTERS[i];
      expect(ch.bossId).toBe(ORIGINAL_BOSS_IDS[i]);
      expect(ch.eliteId).toBe(ORIGINAL_ELITE_IDS[i]);
      expect(ch.bossPool).toEqual([ORIGINAL_BOSS_IDS[i], NEW_CHAPTER_BOSS_IDS[i]]);
      expect(ch.elitePool).toEqual([ORIGINAL_ELITE_IDS[i], NEW_ELITE_IDS[i]]);
    }
  });

  it('produces both original and alternate bosses and elites across 20 seeds for Chapters 1-4 deterministically', () => {
    for (let ch = 1; ch <= 4; ch++) {
      const seenBosses = new Set<string>();
      const seenElites = new Set<string>();

      for (let s = 1; s <= 20; s++) {
        const seed = ch * 1000 + s * 37;
        const floorA = generateChapterFloor(ch, new SeededRng(seed));
        const floorB = generateChapterFloor(ch, new SeededRng(seed));

        const bossRoomA = Array.from(floorA.rooms.values()).find((r) => r.type === 'boss')!;
        const bossRoomB = Array.from(floorB.rooms.values()).find((r) => r.type === 'boss')!;
        expect(bossRoomA.enemyWaveIds).toEqual(bossRoomB.enemyWaveIds);
        seenBosses.add(bossRoomA.enemyWaveIds[0]);

        const eliteRoomA = Array.from(floorA.rooms.values()).find((r) => r.type === 'elite')!;
        const eliteRoomB = Array.from(floorB.rooms.values()).find((r) => r.type === 'elite')!;
        expect(eliteRoomA.enemyWaveIds).toEqual(eliteRoomB.enemyWaveIds);
        seenElites.add(eliteRoomA.enemyWaveIds[0]);
      }

      const expectedChapter = CHAPTERS[ch - 1];
      for (const bId of expectedChapter.bossPool!) {
        expect(seenBosses.has(bId), `Chapter ${ch} missing boss ${bId} across 20 seeds`).toBe(true);
      }
      for (const eId of expectedChapter.elitePool!) {
        expect(seenElites.has(eId), `Chapter ${ch} missing elite ${eId} across 20 seeds`).toBe(true);
      }
    }
  });

  it('spawns Endless Apex bosses at Floors 12, 18, 24 and expanded chapter bosses at Floors 3, 6, 9', () => {
    expect(isEndlessApexFloor(9)).toBe(false);
    expect(isEndlessApexFloor(12)).toBe(true);
    expect(isEndlessApexFloor(15)).toBe(false);
    expect(isEndlessApexFloor(18)).toBe(true);
    expect(isEndlessApexFloor(24)).toBe(true);

    // Milestone Apex floors
    const f12 = generateEndlessFloor(12, new SeededRng(1200));
    const f18 = generateEndlessFloor(18, new SeededRng(1800));
    const f24 = generateEndlessFloor(24, new SeededRng(2400));

    expect(f12.isBossFloor).toBe(true);
    expect(ENDLESS_APEX_BOSS_POOL).toContain(f12.room.enemyWaveIds[0]);
    expect(f18.isBossFloor).toBe(true);
    expect(ENDLESS_APEX_BOSS_POOL).toContain(f18.room.enemyWaveIds[0]);
    expect(f18.room.enemyWaveIds[0]).not.toBe(f12.room.enemyWaveIds[0]);

    // Floor 24 spawns dual independent Apex bosses for fusion encounter
    expect(f24.isBossFloor).toBe(true);
    expect(f24.room.enemyWaveIds.filter((id) => ENDLESS_APEX_BOSS_POOL.includes(id)).length).toBe(2);

    // Standard Endless boss floors 3, 6, 9 draw from expanded chapter bossPool
    for (const floor of [3, 6, 9]) {
      const seen = new Set<string>();
      const expectedPool = CHAPTERS[(floor - 1) % CHAPTERS.length].bossPool!;
      for (let s = 1; s <= 20; s++) {
        const spec = generateEndlessFloor(floor, new SeededRng(floor * 500 + s * 19));
        expect(spec.isBossFloor).toBe(true);
        expect(expectedPool).toContain(spec.room.enemyWaveIds[0]);
        seen.add(spec.room.enemyWaveIds[0]);
      }
      expect(seen.size).toBe(expectedPool.length);
    }
  });

  it('registers all 10 new spriteIds in RenderRegistry without altering existing sprite contracts', () => {
    const reg = new RenderRegistry();
    const newSpriteIds = [
      'enemy_prism_vanguard',
      'enemy_slag_juggernaut',
      'enemy_mirror_archon',
      'enemy_verdict_inquisitor',
      'boss_prism',
      'boss_furnace',
      'boss_chrono',
      'boss_sovereign',
      'boss_apex_singularity',
      'boss_apex_overlord'
    ];
    for (const id of newSpriteIds) {
      expect(reg.has(id), `RenderRegistry missing spriteId: ${id}`).toBe(true);
    }
    for (const enemy of ENEMIES) {
      expect(reg.has(enemy.spriteId), `RenderRegistry missing ${enemy.spriteId}`).toBe(true);
    }
  });

  it('dispatches all 10 bosses via handler map with 0.55s-0.75s telegraphs and <= 5 active danger zones', () => {
    const allBosses = ENEMIES.filter((e) => e.role === 'boss');
    expect(allBosses.length).toBe(10);

    for (const def of allBosses) {
      expect(isBossPattern(def.pattern)).toBe(true);
      const handler = BOSS_PATTERN_HANDLERS[def.pattern as keyof typeof BOSS_PATTERN_HANDLERS];
      expect(handler).toBeDefined();
      expect(handler.telegraphDuration).toBeGreaterThanOrEqual(0.55);
      expect(handler.telegraphDuration).toBeLessThanOrEqual(0.75);

      const engine = new GameEngine(55501);
      engine.startRun('campaign', 'barrage', 55501);
      engine.enemies = [];
      engine.currentRoom.cleared = false;

      const boss = spawnEnemyEntity(def.id, 560, 220, 1, 1, 1, [], new SeededRng(42));
      expect(getTelegraphDuration(boss)).toBe(handler.telegraphDuration);
      engine.enemies.push(boss);

      // Phase 2 transition + combat frames
      boss.hp = boss.maxHp * 0.6;
      for (let i = 0; i < 45; i++) {
        engine.player.invulnTimer = 1;
        engine.step(1 / 60);
        expect(
          engine.dangerZones.activeItems.length,
          `${def.id} exceeded ${MAX_BOSS_DANGER_ZONES} active danger zones`
        ).toBeLessThanOrEqual(MAX_BOSS_DANGER_ZONES);
      }
      expect(boss.phase).toBe(2);

      // Phase 3 transition + combat frames
      boss.hp = boss.maxHp * 0.25;
      for (let i = 0; i < 45; i++) {
        engine.player.invulnTimer = 1;
        engine.step(1 / 60);
        expect(
          engine.dangerZones.activeItems.length,
          `${def.id} exceeded ${MAX_BOSS_DANGER_ZONES} active danger zones in P3`
        ).toBeLessThanOrEqual(MAX_BOSS_DANGER_ZONES);
      }
      expect(boss.phase).toBe(3);
    }
  });

  it('draws from chapter elitePool during altar_elite_trial across distinct seeds', () => {
    const seenElites = new Set<string>();
    for (let s = 1; s <= 24; s++) {
      const engine = new GameEngine(8800 + s * 13);
      engine.startRun('campaign', 'cascade', 8800 + s * 13);
      const hazardRoom = Array.from(engine.rooms.values()).find((r) => r.type === 'hazard')!;
      engine.enterRoom(hazardRoom.id, null);
      const altar = engine.currentRoom.hazards.find((h) => h.type === 'sacrifice_altar')!;
      engine.player.x = altar.x;
      engine.player.y = altar.y;
      engine.step(1 / 60);

      const enemiesBefore = engine.enemies.length;
      engine.pickReward(2); // altar_elite_trial
      const spawned = engine.enemies.slice(enemiesBefore);
      expect(spawned.length).toBeGreaterThanOrEqual(1);
      seenElites.add(spawned[0].defId);
    }

    expect(seenElites.has('shield_warden')).toBe(true);
    expect(seenElites.has('prism_vanguard')).toBe(true);
  });

  it('renders stacked boss health bars for multiple independent bosses and 1 bar for shared-HP Twin Paradox', () => {
    const renderer = new CanvasRenderer();
    const makeMockCtx = () => {
      const fillTextCalls: Array<{ text: string; x: number; y: number }> = [];
      const ctx = {
        save: vi.fn(),
        restore: vi.fn(),
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(),
        fillText: vi.fn((text: string, x: number, y: number) => {
          fillTextCalls.push({ text, x, y });
        }),
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left'
      } as unknown as CanvasRenderingContext2D;
      return { ctx, fillTextCalls };
    };

    // 1. Two independent Endless Apex bosses -> 2 stacked bars at distinct Y positions
    const engineApex = new GameEngine(24024);
    engineApex.startRun('endless', 'barrage', 24024);
    engineApex.loadEndlessFloor(24);
    const { ctx: apexCtx, fillTextCalls: apexTexts } = makeMockCtx();
    (renderer as unknown as { drawBossBar: (c: CanvasRenderingContext2D, e: GameEngine) => void }).drawBossBar(
      apexCtx,
      engineApex
    );
    expect(apexTexts.length).toBe(2);
    expect(apexTexts[0].text).toContain('APEX');
    expect(apexTexts[1].text).toContain('APEX');
    expect(apexTexts[1].y).toBeGreaterThan(apexTexts[0].y);

    // 2. Shared-HP Twin Paradox (2 entities sharing sharedHpGroupId) -> 1 unified bar
    const engineTwin = new GameEngine(30303);
    engineTwin.startRun('campaign', 'verdict', 30303);
    engineTwin.loadChapter(3);
    const bossRoom = Array.from(engineTwin.rooms.values()).find((r) => r.type === 'boss')!;
    engineTwin.enterRoom(bossRoom.id, null);
    expect(engineTwin.enemies.filter((e) => e.defId === 'boss_twin_paradox').length).toBe(2);
    const { ctx: twinCtx, fillTextCalls: twinTexts } = makeMockCtx();
    (renderer as unknown as { drawBossBar: (c: CanvasRenderingContext2D, e: GameEngine) => void }).drawBossBar(
      twinCtx,
      engineTwin
    );
    expect(twinTexts.length).toBe(1);
  });
});
