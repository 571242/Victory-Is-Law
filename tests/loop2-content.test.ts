import { describe, expect, it } from 'vitest';
import { createCardInstance } from '../src/core/cards.ts';
import { GameEngine } from '../src/core/engine.ts';
import { generateChapterFloor } from '../src/core/levelGen.ts';
import { SeededRng } from '../src/core/rng.ts';
import type { RoomType } from '../src/core/types.ts';
import { CARDS, RELICS } from '../src/data/index.ts';
import { RenderRegistry } from '../src/render/renderRegistry.ts';

describe('Victory Is Law — Loop 2 Content & Trigger Runtime', () => {
  it('reaches 80 valid cards with >=15 Verdict cards, all 4 lifecycles, all 8 categories, and full RenderRegistry coverage', () => {
    expect(CARDS.length).toBeGreaterThanOrEqual(80);
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);

    const verdictCards = CARDS.filter((c) => c.archetype === 'verdict');
    expect(verdictCards.length).toBeGreaterThanOrEqual(15);

    const lifecycles = new Set(CARDS.map((c) => c.lifecycle));
    expect(lifecycles).toEqual(new Set(['ANCHORED', 'STANDARD', 'EPHEMERAL', 'SPECIAL']));

    const categories = new Set(CARDS.map((c) => c.category));
    expect(categories.size).toBe(8);

    const registry = new RenderRegistry();
    for (const c of CARDS) {
      if (c.effects.fireProjectile) {
        expect(
          registry.has(c.effects.fireProjectile.spriteId),
          `Missing projectile spriteId: ${c.effects.fireProjectile.spriteId}`
        ).toBe(true);
      }
      if (c.effects.spawnSummon) {
        expect(
          registry.has(c.effects.spawnSummon.spriteId),
          `Missing summon spriteId: ${c.effects.spawnSummon.spriteId}`
        ).toBe(true);
      }
    }
  });

  it('reaches 32 valid relics with >=14 event-driven hybrid relics and valid trigger schemas', () => {
    expect(RELICS.length).toBeGreaterThanOrEqual(32);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);

    const triggeredRelics = RELICS.filter((r) => r.triggers && r.triggers.length > 0);
    expect(triggeredRelics.length).toBeGreaterThanOrEqual(14);

    const registry = new RenderRegistry();
    for (const r of triggeredRelics) {
      for (const t of r.triggers!) {
        expect(t.id.length).toBeGreaterThan(0);
        expect(t.event.length).toBeGreaterThan(0);
        if (t.effect.spawnSummon) {
          expect(registry.has(t.effect.spawnSummon.spriteId)).toBe(true);
        }
        if (t.effect.fireHomingBolt?.spriteId) {
          expect(registry.has(t.effect.fireHomingBolt.spriteId)).toBe(true);
        }
      }
    }
  });

  it('dispatches declarative relic triggers with filters, cooldowns, recursion safety, and finite math', () => {
    const engine = new GameEngine(2027);
    engine.startRun('campaign', 'cascade', 2027);
    engine.grantRelic('relic_ash_verdict');
    engine.grantRelic('relic_shatter_anvil');
    engine.grantRelic('overlimit_hybrid_omni_resonance');

    const stacksBefore = engine.player.verdictStacks;
    engine.bus.emit('onCardExhausted', { cardId: 'temp_shard_bolt', count: 1 });
    expect(engine.player.verdictStacks).toBeGreaterThan(stacksBefore);
    const firedAfterFirst = engine.relicTriggersFired;

    // Immediate second exhaust is blocked by 0.4s cooldown
    const stacksAfterFirst = engine.player.verdictStacks;
    engine.bus.emit('onCardExhausted', { cardId: 'temp_shard_bolt', count: 2 });
    expect(engine.player.verdictStacks).toBe(stacksAfterFirst);
    expect(engine.relicTriggersFired).toBe(firedAfterFirst);

    // Stepping past cooldown allows trigger to fire again
    for (let i = 0; i < 30; i++) engine.step(1 / 60);
    engine.bus.emit('onCardExhausted', { cardId: 'temp_shard_bolt', count: 3 });
    expect(engine.player.verdictStacks).toBeGreaterThan(stacksAfterFirst);

    // Filter test: relic_hive_printer only reacts to source='summon' onAttack
    engine.grantRelic('relic_hive_printer');
    const genBefore = engine.stats.ephemeralGenerated;
    engine.bus.emit('onAttack', { damage: 20, projectileCount: 1, source: 'player' });
    expect(engine.stats.ephemeralGenerated).toBe(genBefore);

    // Recursion safety: chained triggers cannot overflow stack or produce NaN/Infinity
    for (let i = 0; i < 20; i++) {
      engine.bus.emit('onCardGenerated', { cardId: 'temp_shard_bolt', source: 'stress' });
      engine.bus.emit('onCardDepleted', { cardId: 'fan_scatter', count: i + 1 });
    }
    expect(Number.isFinite(engine.player.baseDamage)).toBe(true);
    expect(Number.isFinite(engine.player.shield)).toBe(true);
    expect(Number.isFinite(engine.player.hp)).toBe(true);
  });

  it('executes SHIELD_BREAK_AUTO, COPY_LAST_PLAYED, and STREAK_FREE special card rules', () => {
    const engine = new GameEngine(5050);
    engine.startRun('campaign', 'barrage', 5050);

    // 1) STREAK_FREE: blocked at 0 energy with combo < 3, playable at 0 energy with combo >= 3
    const streakCard = createCardInstance('spec_barrage_streak_storm');
    engine.deck.hand.push(streakCard);
    engine.player.energy = 0;
    engine.player.comboCount = 1;
    expect(engine.canPlayCard(streakCard, false)).toBe(false);
    engine.player.comboCount = 3;
    expect(engine.canPlayCard(streakCard, false)).toBe(true);
    expect(engine.playHandCard(engine.deck.hand.indexOf(streakCard))).toBe(true);

    // 2) COPY_LAST_PLAYED: copies previous non-copy card's effect bundle
    const buffCard = createCardInstance('kinetic_rebound_field');
    engine.deck.hand.push(buffCard);
    engine.player.energy = 5;
    engine.playHandCard(engine.deck.hand.indexOf(buffCard));
    expect(engine.lastPlayedCardDefId).toBe('kinetic_rebound_field');

    const shieldBeforeCopy = engine.player.shield;
    const copyCard = createCardInstance('spec_verdict_mirror_slash');
    engine.deck.hand.push(copyCard);
    expect(engine.playHandCard(engine.deck.hand.indexOf(copyCard))).toBe(true);
    expect(engine.player.shield).toBeGreaterThan(shieldBeforeCopy);
    // COPY_LAST_PLAYED does not overwrite lastPlayedCardDefId with itself
    expect(engine.lastPlayedCardDefId).toBe('kinetic_rebound_field');

    // 3) SHIELD_BREAK_AUTO: triggers automatically for 0 cost when shield breaks
    const autoCard = createCardInstance('spec_aegis_counter_pulse');
    engine.deck.hand.push(autoCard);
    engine.player.energy = 0;
    engine.player.shield = 10;
    engine.player.invulnTimer = 0;
    const playsBefore = engine.stats.cardsPlayed;
    engine.damagePlayer(12, true);
    expect(engine.stats.cardsPlayed).toBe(playsBefore + 1);
    expect(engine.player.shield).toBeGreaterThan(0);
    expect(engine.deck.hand.includes(autoCard)).toBe(false);
  });

  it('generates connected floors with gauntlet, forge_altar, and law_switch rooms and resolves all 3 room flows without deadlock', () => {
    const registry = new RenderRegistry();
    const requiredTypes: RoomType[] = [
      'start',
      'combat',
      'elite',
      'hazard',
      'shop',
      'treasure',
      'boss',
      'gauntlet',
      'forge_altar',
      'law_switch'
    ];

    for (let ch = 1; ch <= 4; ch++) {
      const floor = generateChapterFloor(ch, new SeededRng(300 + ch));
      const types = new Set(Array.from(floor.rooms.values()).map((r) => r.type));
      for (const rt of requiredTypes) {
        expect(types.has(rt), `Chapter ${ch} missing room type ${rt}`).toBe(true);
      }

      // Verify connectivity via BFS from startId
      const seen = new Set<string>([floor.startId]);
      const queue = [floor.startId];
      while (queue.length > 0) {
        const id = queue.shift()!;
        const node = floor.rooms.get(id)!;
        for (const h of node.hazards) {
          expect(registry.has(h.spriteId), `Missing room prop spriteId: ${h.spriteId}`).toBe(true);
        }
        for (const d of node.doors) {
          const dx = d === 'E' ? 1 : d === 'W' ? -1 : 0;
          const dy = d === 'S' ? 1 : d === 'N' ? -1 : 0;
          const nid = `${node.gx + dx},${node.gy + dy}`;
          if (floor.rooms.has(nid) && !seen.has(nid)) {
            seen.add(nid);
            queue.push(nid);
          }
        }
      }
      expect(seen.size).toBe(floor.rooms.size);
    }

    // Test all 3 room flows in GameEngine
    const engine = new GameEngine(9001);
    engine.startRun('campaign', 'verdict', 9001);
    const rooms = Array.from(engine.rooms.values());

    // 1) Gauntlet two-wave flow
    const gauntlet = rooms.find((r) => r.type === 'gauntlet')!;
    engine.enterRoom(gauntlet.id, null);
    expect(engine.currentRoom.cleared).toBe(false);
    expect(engine.currentRoom.gauntletWave).toBe(1);
    expect(engine.enemies.length).toBeGreaterThan(0);

    // Clear wave 1 -> wave 2 spawns and doors stay locked
    engine.enemies = [];
    engine.step(1 / 60);
    expect(engine.currentRoom.cleared).toBe(false);
    expect(engine.currentRoom.gauntletWave).toBe(2);
    expect(engine.enemies.length).toBeGreaterThan(0);

    // Clear wave 2 -> room clears and opens high-tier reward
    const goldBefore = engine.player.gold;
    engine.enemies = [];
    engine.step(1 / 60);
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.player.gold).toBeGreaterThan(goldBefore);
    engine.pickReward(0);
    expect(engine.phase).toBe('playing');

    // 2) Forge altar flow
    const forge = rooms.find((r) => r.type === 'forge_altar')!;
    engine.enterRoom(forge.id, null);
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.rewards.length).toBe(3);
    const dmgBeforeForge = engine.player.baseDamage;
    // Pick forge_recharge (index 2)
    engine.pickReward(2);
    expect(engine.phase).toBe('playing');
    expect(engine.player.baseDamage).toBeGreaterThan(dmgBeforeForge);
    // Re-entering does not re-trigger modal
    engine.enterRoom(forge.id, null);
    expect(engine.phase).toBe('playing');

    // 3) Law switch flow
    const lawRoom = rooms.find((r) => r.type === 'law_switch')!;
    engine.enterRoom(lawRoom.id, null);
    expect(engine.currentRoom.cleared).toBe(true);
    expect(engine.phase).toBe('reward');
    expect(engine.rewards.length).toBe(3);
    const damageMulBeforeLaw = engine.getStats().damageMul;
    // Pick law_execution (index 2)
    engine.pickReward(2);
    expect(engine.phase).toBe('playing');
    expect(engine.activeBattlefieldLaw?.id).toBe('law_execution');
    expect(engine.getStats().damageMul).toBeGreaterThan(damageMulBeforeLaw);
  });
});
