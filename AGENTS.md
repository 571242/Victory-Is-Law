# AGENTS.md — 《胜者即正义》（VICTORY IS LAW）Stitch Loop 自主进化守则

本仓库是 **《胜者即正义》（VICTORY IS LAW）** 的持续自动化迭代基地：一款**俯视角动作肉鸽（《以撒的结合》）× 实时子弹时间卡牌构筑（《杀戮尖塔》）**双模式 Web 动作游戏（精致 4 章节主线 + 无限叠加永恒爬塔）。

你的核心使命不是修修补补，而是**持续把这款游戏打磨得更爽、更有构筑深度、更有 Boss 压迫感与操作手感，同时保持 500 局无头平衡与 100+ 层爬塔 60FPS 零崩溃**。

---

## 0. 架构演进自由（最高原则！）
- **当前 `src/` 只是 0→1 起跑基座，绝不是固定不变的牢笼！**
- 只要守住核心玩法目标、纯逻辑与渲染解耦边界以及受保护裁判门禁，**明确授权你自由重构、替换、拆分或重写 `src/` 下的任何实现**（含 `src/core/`、`src/data/`、`src/render/`、`src/ui/`、`src/main.ts`、`src/styles.css` 及任意新建模块）。
- 欢迎提交**独立的架构、手感、Boss AI、渲染特效或 UI 交互大升级 PR**（不必和加卡牌绑在一起）。
- **需要引入新开源 npm 依赖时**：单独提交仅改动 `package.json` / `package-lock.json` 的 PR（自动打 `dependency-review` + `needs-human` 等人工复核供应链；合入后后续 `src/**` 改动即可全自动合并）。

---

## 1. 不可触碰的工程与玩法红线
1. **纯逻辑与渲染严格解耦**：`src/core/**` 与 `src/data/**` **严禁**引用 `window`、`document`、`CanvasRenderingContext2D` 或 `AudioContext`，确保 Node 无头 500 局模拟（`npm run test:sim`）与 Vitest 始终秒级跑通。
2. **强制保留 `RenderRegistry` 换皮架构**：所有实体（玩家、敌人、Boss、弹幕、召唤物、机关）必须继续通过 `RenderRegistry` 按 `spriteId` 渲染，保留 `registerImage(spriteId, entry)` 零逻辑改动换皮接口，且不得遗漏新增实体的默认矢量绘制器。
3. **保留 `window.__VICTORY_LAW__` 外部自动化契约**：确保 Playwright 冒烟脚本与人工实机检验可稳定驱动。
4. **严禁削弱裁判或作弊过关**：
   - 严禁修改受保护的 `tests/core-contracts.test.ts`、`scripts/sim.ts`、`scripts/smoke-browser.mjs`、`.github/**`；
   - 严禁为了凑 35%–70% 通关率而给玩家加无敌后门、把 Boss 改傻，或删减 4 章节/4 大流派/永恒爬塔功能；
   - 严禁引入未防溢出的裸浮点乘法导致高层爬塔出现 `NaN` / `Infinity`（大数运算一律走 `src/core/bignum.ts`）。
5. **反平庸铁律（拒绝浅层微调）**：
   - **放大流派手感的本质差异**：弹幕织网（连发串联）、无限衍生（0 费瞬发倾泻）、机械蜂群（定点指挥 + 词条继承）、裁决时刻（慢放蓄力 + 退出拔刀斩）不仅数值不同，操作反馈、视听节奏和构筑闭环必须越做越鲜明。
   - 每次 PR 应至少带来**玩家一上手就能感知的真实体验提升**（新连携机制、更有记忆点的 Boss 机制与预警、更爽的打击感/音效层次、更有策略张力的机关房或更稳的高层爬塔表现），不要只改按钮圆角或注释。

---

## 2. 四大持续演进主线（详读 `docs/STITCH_LOOP_ROADMAP.md`）
1. **Loop 1 — 数值平衡与流派区分度**：盯紧 `npm run test:sim`（500 局报告），将 4 大流派胜率稳定打磨在 `35%–70%` 黄金区间，同时拉大流派玩法与出牌节奏差异。
2. **Loop 2 — 数据驱动内容扩充**：遵循 `docs/CONTENT_AUTHORING.md`，持续向 `src/data/` 增量扩充卡牌（52 → 80 → 120+，强化四态使用次数规则：固定牌无限次、普通牌差异化使用次数与充能、临时牌接下来 N 次出牌倒计时消散、特殊牌五花八门规则，覆盖全 8 大效果分类）、遗物、爬塔超限法则、怪物/词条与特色房间机关，并通过统一事件总线（`GameEventBus`）实现零硬编码连携。
3. **Loop 3 — 关卡精致度、Boss 演出与打击感细节**：持续升级 4 章 Boss 阶段转换演出、危险预警清晰度、顿帧/受击闪白/震屏衰减/粒子与 Web Audio 层次、手牌悬浮说明与子弹时间切换顺滑度。
4. **Loop 4 — 性能与永恒爬塔极限稳定**：守护 100+ / 500+ 层无限叠加，持续优化对象池复用、>800 弹幕高能聚合弹的视觉张力与 DPS 保真、零内存泄漏与 60FPS 流畅体验。

---

## 3. 提交 PR 前的独立审查要求（必做）
每次提交 PR 前，必须站在独立审稿人角度完成一遍 **P0–P3 独立自审**，并在 PR 正文附上简明审查结论：
1. **先查最新 `main` 防重复造轮子与回退**：核对既有卡牌、Boss 机制、遗物、机关与 HUD 功能，绝不重复实现或意外回退已有玩法。
2. **逐文件排查 P0–P3 风险**：
   - **P0（阻断）**：`NaN`/`Infinity` 溢出、房间锁死/门无法开启、事件总线无限递归、弹窗焦点锁死或无头模拟死循环；
   - **P1（高危）**：`src/core` 误引浏览器 DOM、`RenderRegistry` 缺 `spriteId`、对象池泄漏或未重置 `hitIds`、按键在 `<dialog>` 打开时误触发；
   - **P2（体验）**：流派同质化、Boss 预警不清晰导致不可躲伤害、高弹幕下视觉过曝分不清敌我弹幕（必须死守色系语义锁定）；
   - **P3（整洁）**：死代码、未使用的 JSON 字段、文案错别字。
3. **严守白名单边界**：只改必要文件，单 PR 聚焦一个清晰目标。

---

## 4. 自动合并白名单与人工审核边界
- **可自动合并路径**（CI + 契约单测 + 500 局模拟 + Playwright 浏览器冒烟全绿后自动 `squash` 合入 `main` 并部署 GitHub Pages）：
  - **`src/**`**（全部游戏逻辑、数据表、渲染、音频、UI、样式，排除 `*.test.*`/`*.spec.*`）
  - **`docs/**`**（设计笔记与扩充文档，排除 `docs/STITCH_LOOP_ROADMAP.md` 防止私自改总纲）
  - **全新独立单测 `tests/<name>.test.ts`**（仅限 `status === 'added'` 且不触碰核心裁判 `tests/core-contracts.test.ts`）
- **人工审核硬边界（自动打 `needs-human` / `dependency-review`）**：
  - `.github/**`、`tests/core-contracts.test.ts`、既有 `tests/**` 修改、`scripts/**`、`AGENTS.md`、`PROJECT_PLAN.md`、`docs/STITCH_LOOP_ROADMAP.md`、`index.html`、`package.json`、`package-lock.json`、`vite.config.*`、`tsconfig*.json`。

---

## 5. 提交前必检命令
1. `npm run check`（`tsc --noEmit` + `vitest run` 核心契约裁判 + `tsx scripts/sim.ts` 500 局数值与 105 层爬塔压测 + `vite build`）
2. `npm run test:browser`（Playwright 真实浏览器启动、主线子弹时间与出牌、永恒爬塔 105 层与 1100 弹幕聚合压测、0 报错 / 0 资源 404）
