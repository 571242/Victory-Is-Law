import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARCHETYPE_MECHANICS_CONFIG,
  estimateVerdictSlashDamage,
  sampleSynergyWeighted
} from '../src/core/archetypeMechanics.ts';
import { spawnEnemyEntity } from '../src/core/combat.ts';
import { GameEngine } from '../src/core/engine.ts';
import { SeededRng } from '../src/core/rng.ts';
import type { ArchetypeId } from '../src/core/types.ts';
import { ARCHETYPES, ARCHETYPE_LIST, CARD_MAP, RELIC_MAP } from '../src/data/index.ts';

describe('Archetype Spread Balance & Synergy Drafting Regression Suite', () => {
  it('maintains >= 55% own-archetype offer share under 86-card, synthetic 160-card, and live 184-card pools', () => {
    // 1. Synthetic 86-card pool ratio (e.g. cascade: 9 own vs 19 universal)
    const pool86 = [
      ...Array.from({ length: 9 }, (_, i) => ({ id: `own86_${i}`, own: true })),
      ...Array.from({ length: 19 }, (_, i) => ({ id: `uni86_${i}`, own: false }))
    ];
    const rng86 = new SeededRng(8601);
    let own86Offers = 0;
    let total86Offers = 0;
    for (let i = 0; i < 600; i++) {
      const picked = sampleSynergyWeighted(pool86, (c) => c.own, 3, () => rng86.next());
      expect(picked.length).toBe(3);
      expect(new Set(picked.map((p) => p.id)).size).toBe(3);
      for (const p of picked) {
        total86Offers++;
        if (p.own) own86Offers++;
      }
    }
    const share86 = own86Offers / total86Offers;
    expect(share86).toBeGreaterThanOrEqual(0.55);
    expect(share86).toBeLessThanOrEqual(0.66);

    // 2. Synthetic 160-card expanded pool (heavy universal dilution: 16 own vs 100 universal)
    const pool160 = [
      ...Array.from({ length: 16 }, (_, i) => ({ id: `own160_${i}`, own: true })),
      ...Array.from({ length: 100 }, (_, i) => ({ id: `uni160_${i}`, own: false }))
    ];
    const rng160 = new SeededRng(16001);
    let own160Offers = 0;
    let total160Offers = 0;
    for (let i = 0; i < 600; i++) {
      const picked = sampleSynergyWeighted(pool160, (c) => c.own, 3, () => rng160.next());
      expect(picked.length).toBe(3);
      expect(new Set(picked.map((p) => p.id)).size).toBe(3);
      for (const p of picked) {
        total160Offers++;
        if (p.own) own160Offers++;
      }
    }
    const share160 = own160Offers / total160Offers;
    expect(share160).toBeGreaterThanOrEqual(0.55);
    expect(share160).toBeLessThanOrEqual(0.66);

    // 3. Live engine openRewardChoice('card') & ('relic') across all 4 archetypes (184+ card pool)
    const archetypes: ArchetypeId[] = ['barrage', 'cascade', 'swarm', 'verdict'];
    for (const arch of archetypes) {
      const engine = new GameEngine(9100 + arch.charCodeAt(0));
      engine.startRun('campaign', arch, 9100 + arch.charCodeAt(0));

      let ownCardCount = 0;
      let totalCardCount = 0;
      for (let i = 0; i < 200; i++) {
        engine.openRewardChoice('card');
        expect(engine.rewards.length).toBe(3);
        expect(new Set(engine.rewards.map((r) => r.refId)).size).toBe(3);
        for (const rw of engine.rewards) {
          const def = CARD_MAP.get(rw.refId);
          expect(def).toBeDefined();
          totalCardCount++;
          if (def!.archetype === arch) ownCardCount++;
        }
      }
      const cardShare = ownCardCount / totalCardCount;
      expect(cardShare).toBeGreaterThanOrEqual(0.55);
      expect(cardShare).toBeLessThanOrEqual(0.68);

      let synergyRelicCount = 0;
      let totalRelicCount = 0;
      for (let i = 0; i < 150; i++) {
        engine.openRewardChoice('relic');
        expect(engine.rewards.length).toBe(3);
        expect(new Set(engine.rewards.map((r) => r.refId)).size).toBe(3);
        for (const rw of engine.rewards) {
          const def = RELIC_MAP.get(rw.refId);
          expect(def).toBeDefined();
          totalRelicCount++;
          if (def!.archetype === arch || (def!.hybridArchetypes?.includes(arch) ?? false)) {
            synergyRelicCount++;
          }
        }
      }
      const relicShare = synergyRelicCount / totalRelicCount;
      expect(relicShare).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('refunds 50% Verdict stacks and half of verdictMult bonus above 0.65 on miss, and resets on hit', () => {
    const engine = new GameEngine(7301);
    engine.startRun('campaign', 'verdict', 7301);

    // Place a live enemy far outside slash range so hits === 0 in active combat
    const farEnemy = spawnEnemyEntity(
      'vector_grunt',
      engine.player.x + 600,
      engine.player.y,
      10,
      1,
      1,
      [],
      new SeededRng(11)
    );
    engine.enemies.push(farEnemy);

    engine.player.verdictStacks = 9;
    engine.player.verdictMult = 1.25; // +0.60 above 0.65
    engine.dischargeVerdictSlash(1.85, 200);

    expect(engine.player.verdictStacks).toBe(4); // Math.floor(9 * 0.5)
    expect(engine.player.verdictMult).toBeCloseTo(0.95, 4); // 0.65 + (1.25 - 0.65) * 0.5

    // Now move enemy within slash range so hits > 0 resets stacks and mult cleanly
    farEnemy.x = engine.player.x + 60;
    farEnemy.y = engine.player.y;
    engine.player.verdictStacks = 8;
    engine.player.verdictMult = 1.15;
    engine.dischargeVerdictSlash(1.85, 260);

    expect(engine.player.verdictStacks).toBe(0);
    expect(engine.player.verdictMult).toBeCloseTo(0.65, 4);
  });

  it('calibrates estimateVerdictSlashDamage with 0.6 post-10 scaling, 12.5 cap, and Endless 105F safety', () => {
    const base = 10;
    const power = 1;
    const mult = 1;
    const bonus = 0;
    const dmgMul = 1;
    const critMul = 1;

    // At 15 stacks: effectiveStacks = 10 + 5 * 0.6 = 13 -> stackMult = 1 + 13 * 0.72 = 10.36 (> old 9x cap)
    const dmg15 = estimateVerdictSlashDamage(base, 15, mult, bonus, dmgMul, critMul, power);
    expect(dmg15).toBeCloseTo(base * (1 + 13 * 0.72), 4);
    expect(dmg15).toBeGreaterThan(base * 9);

    // At 35 stacks: stackMult caps cleanly at 12.5
    const dmg35 = estimateVerdictSlashDamage(base, 35, mult, bonus, dmgMul, critMul, power);
    expect(dmg35).toBeCloseTo(base * 12.5, 4);

    // Endless 105F extreme magnitudes remain finite and positive
    const extreme = estimateVerdictSlashDamage(1e200, 100, 2.0, 3.0, 1e120, 6.0, 2.5);
    expect(Number.isFinite(extreme)).toBe(true);
    expect(extreme).toBeGreaterThan(0);
  });

  it('applies calibrated Swarm passive multipliers and narrowed starter HP spread', () => {
    expect(ARCHETYPE_MECHANICS_CONFIG.swarm.summonSynergyPerUnit).toBeCloseTo(0.04, 4);
    expect(ARCHETYPE_MECHANICS_CONFIG.swarm.laserLinkDamageMul).toBeCloseTo(0.45, 4);

    const hps = ARCHETYPE_LIST.map((a) => ARCHETYPES[a.id].baseHp);
    const minHp = Math.min(...hps);
    const maxHp = Math.max(...hps);
    // Narrowed from the original 64.9% (122/74) gap
    expect(maxHp / minHp).toBeLessThan(1.45);
  });

  it(
    'keeps 500-run simulation win-rate spread <= 10% with every archetype in 45%-62%, 0 deadlocks, and Endless 105F pass',
    () => {
      const repoRoot = resolve(process.cwd());
      const tsxCli = resolve(repoRoot, 'node_modules/tsx/dist/cli.mjs');
      const output = execFileSync(process.execPath, [tsxCli, 'scripts/sim.ts'], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 110_000
      });

      const rates: number[] = [];
      for (const arch of ARCHETYPE_LIST) {
        const re = new RegExp(
          `\\[PASS\\]\\s+${arch.id}\\s+\\|\\s+winRate=\\s*([\\d.]+)%.*deadlocks=(\\d+)`
        );
        const m = output.match(re);
        expect(m, `Missing PASS line for ${arch.id} in sim output`).not.toBeNull();
        const winRate = Number(m![1]);
        const deadlocks = Number(m![2]);
        expect(deadlocks).toBe(0);
        expect(winRate).toBeGreaterThanOrEqual(45);
        expect(winRate).toBeLessThanOrEqual(62);
        rates.push(winRate);
      }

      const spread = Math.max(...rates) - Math.min(...rates);
      expect(spread).toBeLessThanOrEqual(10);
      expect(output).toContain('[PASS] Endless 105F Stress');
    },
    120_000
  );
});
