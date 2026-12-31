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
  - `SPECIAL`（特殊牌，须填 `specialRule`：`AUTO_ON_DRAW` | `PASSIVE_IN_HAND` | `BLOOD_PACT` | `ECHO_REPEAT` | `ONLY_IN_BULLET_TIME` | `CHARGE_ON_KILL`，后续也可在引擎中扩展全新特殊规则！）
- `category`（八大效果分类）：`ATTACK_MOD` | `DIRECT_STRIKE` | `STAT_SURVIVE` | `BUFF_LAW` | `SUMMON` | `GENERATOR` | `TACTICAL` | `CURSE_DEBUFF`。
- `effects` 可自由组合：`fireProjectile`、`addAttackMod`、`directStrike`、`statSurvive`、`debuffEnemies`、`addBuffLaw`、`spawnSummon`、`generateCard`、`drawCards`、`gainEnergy`、`gainBulletTime`、`rechargeStandardUses`、`verdictCharge`、`tactical`、`selfDamage`。
- 若新增卡牌触发新 `spriteId` 的投射物或召唤物，**必须在 `src/render/renderRegistry.ts` 注册对应矢量绘制器**。

---

## 2. 新增敌人 / Boss 与爬塔词条（`src/data/enemies.json`）

- 普通怪、精英怪、Boss 均写入 `enemies` 数组；每个 `spriteId` 必须在 `RenderRegistry` 存在对应绘制器（`tests/core-contracts.test.ts` 会自动校验）。
- 爬塔词条写入 `affixes` 数组，设置 `minFloor`、`hpMul`、`damageMul` 与 `color`，并在 `src/core/engine.ts` 中通过词条 ID 接入行为逻辑。

---

## 3. 新增遗物与爬塔超限法则（`src/data/relics.json`）

- 标准遗物设 `"overlimit": false`；爬塔无限叠加法则设 `"overlimit": true`。
- 所有乘区字段（`damageMul` 等）在 `src/core/combat.ts` 中通过 `safeMul` 累乘，天然防止高层溢出。

---

## 4. `RenderRegistry` 零逻辑换皮接口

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
