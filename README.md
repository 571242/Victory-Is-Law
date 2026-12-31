# 《胜者即正义》 / VICTORY IS LAW

> 俯视角动作肉鸽（《以撒的结合》）× 实时子弹时间卡牌构筑（《杀戮尖塔》）  
> 纯 `Vite + TypeScript + HTML5 Canvas 2D + Web Audio API` 零重型依赖底座，面向 **Stitch Loop** 全自动 1→N 持续进化。

- **在线试玩（GitHub Pages）**：https://571242.github.io/Victory-Is-Law/
- **总策划文档**：[PROJECT_PLAN.md](PROJECT_PLAN.md)
- **Stitch Loop 自主进化守则**：[AGENTS.md](AGENTS.md)
- **1→N 持续进化路线图**：[docs/STITCH_LOOP_ROADMAP.md](docs/STITCH_LOOP_ROADMAP.md)

## 核心特性

- **暗黑霓虹矢量视觉 + `RenderRegistry` 换皮预留**：所有实体统一经由 `RenderRegistry` 按 `spriteId` 绘制，零逻辑改动即可无缝切换定制 PNG / SpriteSheet。
- **四态使用次数体系 × 八大效果分类 × 12 事件钩子**：52 张初始卡牌完整覆盖 `ANCHORED`（固定牌·不限次数）、`STANDARD`（普通牌·差异化使用耐久与充能修复）、`EPHEMERAL`（临时牌·接下来 N 次出牌内必用倒计时）与 `SPECIAL`（特殊牌·抽即触发/手持光环/血契免能/双重回响/仅限慢放/击杀充能等奇特规则），涵盖弹道改造、直伤爆发、永久属性回血、增益法则、召唤铺场、造牌充能、战术位移与敌人减益 8 大类效果。
- **四大差异化流派原型与专属出牌模式**：
  - **弹幕织网（连发流）**：按住射击自动串联低费攻击修饰牌，分裂/反弹/穿透清屏。
  - **无限衍生（瞬发连击流）**：高频造牌衍生 0 费临时牌，自动倾泻手牌并返能抽牌。
  - **机械蜂群（阵地指挥流）**：瞄准定点部署炮台、无人机、自爆虫与镜像分身，继承玩家弹幕词条。
  - **裁决时刻（蓄力一击流）**：慢放叠高倍裁决印记，退出子弹时间瞬间自动触发「拔刀斩」。
- **双模式完整闭环**：
  - **主线 4 章节**：霓虹回廊、齿轮工坊、虚空镜殿、终焉法庭，含程序化房间拓扑、章节专属机关与 4 位多阶段机制 Boss。
  - **永恒爬塔**：无限层数分段指数膨胀、8 种动态怪物词条、无限叠加超限法则、大数安全格式化（`K/M/B/T/e+`）及 **>800 发高能聚合弹** 对象池防卡顿机制。

## 基础操作

| 按键 | 功能 |
| :--- | :--- |
| `WASD` / 方向键 | 俯视角移动 |
| 鼠标移动 + 左键按住 | 瞄准与射击（弹幕织网流自动串联修饰牌） |
| `Space` / `Shift` | 闪避冲刺（带无敌帧与霓虹残影） |
| 右键按住 / `F` / 顶栏按钮 | 开启子弹时间（世界流速降至 20%，裁决流松手自动拔刀斩） |
| `Q` / `E` | 释放 1/2 号固定牌 |
| `1` – `7` 或点击卡牌 | 打出手牌 |

## 本地开发与自动化门禁

```bash
npm install
npm run dev           # 启动本地开发服
npm run typecheck     # TypeScript 严格类型检查
npm run test:unit     # 核心契约与不变量单测 (Vitest)
npm run test:sim      # 500 局无头数值平衡模拟 + 105 层爬塔压测
npm run build         # 生产构建
npm run test:browser  # Playwright 真实浏览器冒烟与 1100 弹幕聚合压测
npm run check         # 一键执行 typecheck + test:unit + test:sim + build
```
