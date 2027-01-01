# 内容扩充与换皮开发指南（CONTENT_AUTHORING）

本文档说明如何零耦合地向 `src/data/` 增量扩充卡牌、怪物、词条、章节与遗物，以及如何通过 `RenderRegistry` 完成无缝换皮。

---

## 1. 新增卡牌（`src/data/cards.json`）

每张卡牌必须遵守 `CardDef` 结构：

```json
{
  "id": "my_new_card",
  "name": "中文卡名",
  "nameEn": "English Name",
  "lifecycle": "STANDARD",
  "category": "ATTACK_MOD",
  "archetype": "barrage",
  "rarity": "rare",
  "cost": 1,
  "spriteId": "card_my_new",
  "description": "清晰说明数值、持续时间与连携触发条件。",
  "tags": ["barrage", "split"],
  "overlimitScalable": true,
  "effects": {
    "fireProjectile": {
      "count": 3,
      "damageMul": 1.1,
      "speed": 680,
      "spreadDeg": 22,
      "radius": 5,
      "bounces": 2,
      "spriteId": "proj_prism"
    },
    "addAttackMod": {
      "durationSec": 4.5,
      "splitAdd": 1
    }
  }
}
```

### 字段要点
- `lifecycle`（四态使用次数体系）：
  - `ANCHORED`（固定牌，不限次数，须填 `cooldownSec`）
  - `STANDARD`（普通牌，须填有限使用次数 `maxUses`，如 `4`–`10`，耗尽碎裂并触发 `onCardDepleted`，可通过商店或 `rechargeStandardUses` 修复）
  - `EPHEMERAL`（临时牌，须填 `expireInPlays`，如 `2`–`3`，限制在接下来 N 次出牌内用掉，否则自动消散并触发 `onCardExpired`）
  - `SPECIAL`（特殊牌，须填 `specialRule`：`AUTO_ON_DRAW` | `PASSIVE_IN_HAND` | `BLOOD_PACT` | `ECHO_REPEAT` | `ONLY_IN_BULLET_TIME` | `CHARGE_ON_KILL` | `SHIELD_BREAK_AUTO`（护盾破碎瞬间自动免费释放） | `COPY_LAST_PLAYED`（复刻上一张打出的非复刻牌效果） | `STREAK_FREE`（连杀达到 `streakRequired`，默认 3 时免耗释放））
- `category`（八大效果分类）：`ATTACK_MOD` | `DIRECT_STRIKE` | `STAT_SURVIVE` | `BUFF_LAW` | `SUMMON` | `GENERATOR` | `TACTICAL` | `CURSE_DEBUFF`。
- `effects` 可自由组合：`fireProjectile`、`addAttackMod`、`directStrike`、`statSurvive`、`debuffEnemies`、`addBuffLaw`、`spawnSummon`、`generateCard`、`drawCards`、`gainEnergy`、`gainBulletTime`、`rechargeStandardUses`、`verdictCharge`、`tactical`、`selfDamage`。
- 若新增卡牌触发新 `spriteId` 的投射物或召唤物，**必须在 `src/render/renderRegistry.ts` 注册对应矢量绘制器**。

---

## 2. 新增敌人 / Boss 与爬塔词条（`src/data/enemies.json`）

- 普通怪、精英怪、Boss 均写入 `enemies` 数组；每个 `spriteId` 必须在 `RenderRegistry` 存在对应绘制器（`tests/core-contracts.test.ts` 会自动校验）。
- 爬塔词条写入 `affixes` 数组，设置 `minFloor`、`hpMul`、`damageMul` 与 `color`，并在 `src/core/engine.ts` 中通过词条 ID 接入行为逻辑。

---

## 3. 新增遗物、跨流派事件触发与爬塔超限法则（`src/data/relics.json`）

- 标准遗物设 `"overlimit": false`；爬塔无限叠加法则设 `"overlimit": true`。
- 所有乘区字段（`damageMul` 等）在 `src/core/combat.ts` 中通过 `safeMul` 累乘，天然防止高层溢出。
- **声明式事件触发器（`triggers`）**：可通过可选 `triggers` 数组零硬编码挂载 `GameEventBus` 事件，实现跨流派杂交连携（引擎自动执行每触发器冷却、递归深度保护及 `safeAdd`/`safeMul` 防溢出）：

```json
{
  "id": "relic_hive_printer",
  "name": "蜂巢衍牌核心",
  "overlimit": false,
  "stats": { "summonCapAdd": 1 },
  "triggers": [
    {
      "id": "summon_gen_shard",
      "event": "onAttack",
      "cooldownSec": 1.2,
      "chance": 0.35,
      "filter": { "source": "summon" },
      "effect": {
        "generateCard": { "cardId": "temp_shard_bolt", "count": 1 }
      }
    }
  ]
}
```

- 支持的 `filter` 字段：`source`（`'player' | 'summon'`）、`lifecycle`、`category`、`isCrit`、`isBoss`、`roomType`。
- 支持的 `effect` 原子：`generateCard`、`gainVerdictStacks`、`gainEnergy`、`gainBulletTime`、`gainShield`、`heal`、`baseDamageAdd`、`drawCards`、`rechargeStandardUses`、`fireHomingBolt`、`spawnSummon`、`addAttackMod`、`addBuffLaw`、`directStrike`。

---

## 4. 特殊事件房与机关房（`src/core/levelGen.ts`）

`RoomType` 除基础的 `start` / `combat` / `hazard` / `treasure` / `shop` / `elite` / `boss` 外，还支持以下 Loop 2 特色房间：
- `gauntlet`（双精英车轮战房，小地图标识 `G`，道具 `prop_gauntlet_sigil`）：连续迎战两波精英梯队，全灭后开启房门并给予高阶双遗物/超限锻造奖励 + 额外金币。
- `forge_altar`（卡牌锻造祭坛，小地图标识 `⚒`，道具 `prop_forge_altar`）：通过既有 `reward` 阶段提供「深渊强化 / 法则重铸 / 核心充能」三选一，天然兼容无头模拟零死锁。
- `law_switch`（动态法则切换房，小地图标识 `⚖`，道具 `prop_law_switch`）：通过既有 `reward` 阶段实时改写全局战场律令（超频弹幕律 / 无限衍生律 / 终焉裁决律）。

---

## 5. `RenderRegistry` 零逻辑换皮接口

原型期默认渲染暗黑霓虹矢量几何图形；后期替换自定义美术时，无需触碰任何战斗/卡牌逻辑：

```ts
import { RenderRegistry } from '../src/render/renderRegistry.ts';

async function applyCustomArtPack(registry: RenderRegistry) {
  const img = new Image();
  img.src = './sprites/player-hero.png';
  await img.decode();
  registry.registerImage('player_core', { image: img, scale: 1.4 });
}
```
