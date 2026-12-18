# 《RV 生存》技术架构与核心数据结构

> **实现状态（v0.1）**：MVP-1 已落地（`src/` + `tests/` + `tools/`）。实际代码相对本设计基线的偏差、调参后的真实数值与已知限制见 [`IMPLEMENTATION.md`](./IMPLEMENTATION.md)；冲突时以代码与测试为准。运行与操作说明见仓库根目录 `README.md`。

> 设计基线 v1 · 技术栈：**Vite + TypeScript (strict)**，浏览器运行、无后端
> 视角：2D 横版剖面（车头朝右）；模拟 **60 Hz 固定步长、确定性**；表现 **640×360 低分辨率 Canvas2D 整数倍放大** + DOM HUD
> 参考气质：SANDHOME 的剖面信息密度与"移动基地即工厂" + 缺氧的系统涌现 + 潜渊症的狭小舱室危机 + FAR: Lone Sails 的旅途氛围

---

## 0. 设计公理

读懂这些取舍，后面的所有结构都是它们的推论。

| # | 公理 | 落地约束 |
|---|---|---|
| **A1** | **模拟与表现彻底解耦，单向数据流** | `src/core` 是纯 TS：不 import DOM/Canvas/音频/`Date`/`Math.random`/任何外层模块。外部输入只能以 `Command` 进入；`render`/`ui` 只读 `WorldState` + 消费 `DomainEvent`。AI 也在 `core` 内，和玩家走同一套系统与数据。 |
| **A2** | **确定性** | 一个 tick 的结果只由 `(WorldState, Command[])` 决定：整数 tick 驱动、命名独立 RNG 流、固定遍历顺序、无墙钟。同种子可重放、可从任意存档续跑、可无头回归测试。 |
| **A3** | **共享物理量产生涌现，不写剧情特判** | 例：`gLocal`（有效重力）同时驱动液体流动、散落物滚动、船员踉跄；短路功率变成热节点热量，再自然触发着火与 AI 任务。系统里没有 `if (剧情阶段 === 3)`。 |
| **A4** | **数据驱动内容，行为写在系统里** | 模块、流体、地形、交互规则、剧本时间线全部在 `core/data/defs`（带 `defsHash` 校验）；定义里不写函数。 |
| **A5** | **先垂直切片，后广度** | 先用「寒夜行车」把 4 个底层系统的耦合跑通（M0–M5），再扩建造、逻辑自动化、颗粒物等（MVP-2）。 |
| **A6** | **像素律** | 世界只画在 640×360 缓冲上，整数倍放大；插值后绘制坐标吸附整像素；相机/视差整像素步进；粒子整像素；发光靠调色与叠加，不靠模糊重采样。 |

### 单位与尺度契约

| 概念 | 取值 | 说明 |
|---|---|---|
| 单位制 | SI：m / kg / s / N / W / J / °C / bar；容积 L | 存档与模拟全用 SI；HUD 可换算显示（kWh、km/h） |
| 网格 | `CELL_M = 0.5 m`；默认单节车厢 `12 × 4 = 48 格` = 6.0 m × 2.0 m | 车厢局部系：+x 车头方向，+y 向上；`y = 0` 为地板行；格号 `cell = y * w + x` |
| 像素 | 基准画布 `640×360`；`PX_PER_CELL = 32` | 车厢内部 384×128 px；整数倍放大 ×2 → 1280×720，×3 → 1920×1080 |
| 船员 | 逻辑占位 `1×2 格`；精灵 `64×64`（人高 54–58 px，nb3 side2 档） | 64 px = 2 格，与 32 px/格恰好对齐 |
| 水质量 | 1 L ≈ 1 kg | 液体在元素格用 L 计量，在管线/储罐用 kg 计量 |

---

## 1. 总览

### 1.1 分层与数据流

```
┌──────────────────────── app（Vite 宿主，唯一同时认识两边的层）────────────────────────┐
│  rAF 循环 · 固定步长累加器 · 输入→Command 映射 · 音频 · 本地存档 IO · 时间倍率          │
└───────────────┬──────────────────────────────────────────────▲────────────────────────┘
        Command[] push（带 clientSeq）                  Selectors（只读）+ TickReport.events
                ▼                                              │
┌──────────────────────── core（纯 TS · 确定性 · 可无头运行）──────────────────────────┐
│ SimHost：WorldState · 调度表 · CommandQueue · EventQueue · 命名 RNG 流                  │
│ 相位：Commands → Physics → Networks → Elements → Machines → Thermal → Hazards → Crew   │
│       → Meta/World → Commit                                                            │
│ 子系统：vehicle physics · grid · conduits · power · signals · elements · machines ·    │
│         thermal · hazards · crew AI · route/weather · defs · save · debug              │
└───────────────▲──────────────────────────────────────────────┬────────────────────────┘
   只读访问 WorldState / selectors（MVP 同线程零拷贝；接口预留 Worker 边界）              │
┌───────────────┴───────────────┐                  ┌───────────┴───────────────────────┐
│ render/  Canvas2D 低分缓冲      │                  │ ui/  DOM HUD · 警报 · 调试面板      │
└───────────────────────────────┘                  └───────────────────────────────────┘
```

**为什么 MVP 同线程、却按 Worker 边界设计**：同线程最易调试、截图与测试；而 `Command`/`Event`/`SaveFile` 都可结构化克隆，等性能需要时把 `core` 整体搬进 Web Worker，`app` 只改消息通道，`render`/`ui` 不动。

### 1.2 目录结构

```
rv/
├─ index.html
├─ package.json · tsconfig.json · vite.config.ts · eslint.config.js
├─ docs/ARCHITECTURE.md · docs/MVP_PLAN.md
├─ src/
│  ├─ core/                         # 0 个 DOM import；纯 TS；确定性
│  │  ├─ constants.ts               # SIM_HZ, DT, CELL_M, PX_PER_CELL, 阈值常量
│  │  ├─ types/                     # ids.ts, world.ts, vehicle.ts, grid.ts, conduits.ts, power.ts,
│  │  │                             # thermal.ts, elements.ts, crew.ts, world-route.ts, commands.ts, events.ts
│  │  ├─ sim/
│  │  │  ├─ SimHost.ts              # 持有 WorldState/队列，step() 按调度表推进
│  │  │  ├─ scheduler.ts            # 频率表（60/30/20/10/5/1 Hz）
│  │  │  ├─ commands.ts             # applyCommand + 校验 + 拒绝原因
│  │  │  ├─ events.ts               # emit/drain
│  │  │  └─ rng.ts                  # 命名 RNG 流（xoshiro/splitmix），状态可存档
│  │  ├─ systems/
│  │  │  ├─ physics/                # vehiclePhysics, suspension, terrain, cruise, powertrain, mass
│  │  │  ├─ grid/                   # grid.ts, topology.ts, nav.ts
│  │  │  ├─ conduits/               # pipeGraph.ts, pipeFlow.ts, valves.ts, pipeIntegrity.ts
│  │  │  ├─ power/                  # powerNet.ts, shortCircuit.ts
│  │  │  ├─ signals/                # signalNet.ts
│  │  │  ├─ elements/               # liquidFlow.ts, gasFlow.ts, granular.ts, reactions.ts
│  │  │  ├─ machines/               # machineSystem.ts + 每种能力（tank/battery/pump/heater/radiator/breaker/light/radiator…）
│  │  │  ├─ thermal/                # thermal.ts, thresholds.ts
│  │  │  ├─ hazards/                # fire.ts, fireSpread.ts
│  │  │  ├─ crew/                   # needs.ts, jobProviders.ts, taskBoard.ts, crewAI.ts, locomotion.ts, work.ts
│  │  │  └─ world/                  # autopilot.ts, route.ts, weather.ts, parked.ts, scenario.ts
│  │  ├─ data/                      # defs.ts, defs/*.ts（modules/fluids/structs/terrain/rules/scenarios）, validate.ts
│  │  ├─ selectors/                 # 给 render/ui 的只读查询（getCellInfo, getAlertsView, getTrimView…）
│  │  ├─ save/                      # serialize.ts, migrate.ts
│  │  └─ debug/                     # scenarios.ts, invariants.ts, probes.ts, replay.ts
│  ├─ app/                          # main.ts, loop.ts, input.ts, audio.ts, storage.ts, devtools.ts
│  ├─ render/                       # renderer.ts, camera.ts, palette.ts, layers/*, sprites.ts, fx.ts
│  ├─ ui/                           # hud.ts, alerts.ts, panels.ts, debugOverlay.ts, styles.css
│  └─ content/                      # 美术/音频绑定：spriteKey → 图集、图标、音效表（core 不感知）
└─ tests/                           # Vitest：unit / scenario / determinism / invariants / architecture / save
```

**依赖规则（用 ESLint `no-restricted-imports` + 一条架构测试强制）**
- `core/**` 不得 import `render/ ui/ app/ content/`，不得出现 `document`、`window`、`requestAnimationFrame`、`Date.now`、`Math.random`、`performance.now`。
- `render/**` 只能 import `core/types`、`core/selectors`、`core/sim/events`（类型），以及自己的模块；不得 import 系统、`save`、`commands`，不得改 `WorldState`。
- `app/**` 是唯一组装点：创建 `SimHost`，驱动循环，喂 `Command`，把 `TickReport` 分发给 `render`/`ui`/`audio`。

### 1.3 纯表现与玩法状态的边界

| 归 `core`（可存档、可重放） | 归 `render`/`ui`（纯表现，不反作用于模拟） |
|---|---|
| 车辆位姿、悬挂压缩、温度、压力、电量、液位、火势、任务、配重 | 粒子（火花、水花、烟）、屏幕震动、镜头缓动、警报闪烁、音效、教程气泡、悬浮提示 |
| 液位格数据、机器占位、管道/导线边 | 管道/导线的像素走线样式、机器贴图、昼夜色调、灯光叠加 |
| 液体/气体**格级**状态 | 喷溅水珠、蒸汽粒子（粒子不等于模拟液体） |

---

## 2. 模拟内核

### 2.1 固定步长与多速率调度

`SIM_HZ = 60`，`DT = 1/60 s`。`SimHost.step()` 每次推进一个 tick：`state.tick` 为当前 tick 序号（从 0 起），系统按 `tick % period === 0` 触发，`ctx.dt = DT * period`。

| 频率 | period | dt | 系统 | 备注 |
|---|---|---|---|---|
| **60 Hz** | 1 | 1/60 s | CommandApply → VehiclePhysics（巡航/动力/悬挂/接触/支腿）、MassAggregate（脏标记）、CrewLocomotion、CrewStagger、Meta 中的模式迁移检查 | 刚体稳定优先 |
| **30 Hz** | 2 | 1/30 s | LooseItemInertia（Mvp-2） | |
| **20 Hz** | 3 | 1/20 s | ConduitFlow、PowerNet（含短路检测）、SignalNet、ElementFlow（液/气）、MachineProcess、PipeIntegrity、Hazard（火/跳闸积分/AI 工作推进） | 玩法主节奏 |
| **10 Hz** | 6 | 0.1 s | ThermalStep（成对限幅交换）、反应规则扫描（R-InteractionRules） | 热惯性慢，dt 大步更省 |
| **5 Hz** | 12 | 0.2 s | CrewNeeds、JobProviders + TaskBoard 对账、CrewAI 认领/规划、天气时间线采样 | 决策层 |
| **1 Hz** | 60 | 1.0 s | 环境/时钟、Telemetry、自动存档标记（进入停驻/到 POI） | |

> 倍速（1×/2×/3×）与暂停是 **app 层** 的事：每帧多步进/少步进 `SimHost.step()`，`core` 永远不知道真实时间。

### 2.2 Tick 相位顺序

```
Phase 0  Commands      出队并校验 Command → 只做安全即时写入（开关阀、切断路器、设巡航速度、换挡、选岔路、申请支腿、船员指令）
Phase 1  Physics       (60Hz) 巡航/动力 → 轮端力 → 刚体+悬挂积分 → 接触/支腿 → 质量聚合(脏时) → 派生 gLocal/accelLocal/slope
                              → 写 engine.mechKW/heatW/alternatorAvailW、wheelRegenAvailW、windAvailW
Phase 2  Networks      (20Hz) ConduitFlow → PowerNet(分量/供给/需求/电池/loadRatio/短路故障) → SignalNet(传感器→逻辑→执行器目标态)
Phase 3  Elements      (20Hz) 液体/气体元胞流动（用 gLocal）→ 维护 conductiveL 派生缓存
Phase 4  Machines      (20Hz) 机器按 powerRatio 工作（泵/散热器/暖风/发电机/断路器等），产出/消耗流体与热量，写耐久
Phase 5  Thermal       (10Hz) 汇总 qInW（引擎/机器/短路/火）→ 成对限幅交换 → 节点温度 → 阈值（引擎降额标记、机器过温、着火条件）
Phase 6  Hazards       (20Hz) 火：引燃/蔓延/燃料消耗/烟；管：压力损伤/爆裂；短路→跳闸积分→跳闸；反应规则（水+火、浸水+电路等）
Phase 7  Crew          Needs(5Hz) → JobProviders(5Hz) → AI 认领/抢占(5Hz) → 移动(60Hz) → 工作推进(20Hz) → 踉跄判定(60Hz)
Phase 8  Meta/World    (60Hz 检查 + 1Hz 环境) 巡航↔驻车迁移、岔路提示、POI 到达、天气/环境温度、目标判定、存档标记
Phase 9  Commit        state.tick++、revision++、派生缓存收尾；SimHost 返回 TickReport { tick, events }
```

**相位纪律**
- 每个系统只读"当前相位及之前相位已定稿"的量；跨相位输出必须显式命名（`gLocal`、`accelLocal`、`powerRatio`、`engine.derated`、`shortFaults`）。
- 避免代数环：物理写 `alternatorAvailW`，PowerNet 决定实际取用并写回 `engine.electricalLoadW`（供下一 tick 物理/热用）；SignalNet 写的执行器目标态（阀/断路器）在**下一 tick** 的 Command/Networks 生效（50–200 ms 延迟，真实且解环）。
- 相位内遍历一律按稠密数组索引或排序后的 id，禁止依赖 `Map`/`Set` 的插入序或对象键遍历做数值累积。

### 2.3 Command / Event / RNG

**Command：意图，唯一的外部写入口。** app 将键鼠/触屏映射为 Command 入队；`applyCommand(world, cmd)` 校验并返回 `{ ok: true } | { ok: false; reason: string }`（拒绝时不改状态，app 可弹提示）。同一套 Command 也用于回放、脚本机器人、自动化测试与未来的联机。

```ts
// core/types/commands.ts（MVP-1 全量 + 预留）
export type Command =
  | { type: 'setCruiseSpeed'; mps: number }          // 5..16 m/s
  | { type: 'cruiseOn' } | { type: 'cruiseOff' }
  | { type: 'holdBrake'; down: boolean }
  | { type: 'setGear'; gear: 'R' | 'N' | 'D' | 'L' }
  | { type: 'chooseFork'; optionEdgeId: string }
  | { type: 'toggleValve'; pipeEdgeId: EntityId }    // 手动阀（净水阀 / 热管阀共用，按边 id）
  | { type: 'toggleBreaker'; machineId: EntityId }   // 合/分闸（跳闸后需 reset:true）
  | { type: 'resetBreaker'; machineId: EntityId }
  | { type: 'setJackTarget'; deployed: boolean }     // 仅 |v| 低于阈值时允许展开
  | { type: 'relocateBallast'; itemId: EntityId; toCell: Cell } // MVP-1 简化版压舱物搬移（仅驻车）
  | { type: 'issueCrewOrder'; crewId?: EntityId; order: CrewOrder } // 例：优先处理某目标
  | { type: 'buildModule'; defId: string; cell: Cell } | { type: 'removeModule'; machineId: EntityId } // MVP-2
  | { type: 'placePipe' | 'removePipe' | 'placeWire' | 'removeWire'; kind: string; cell: Cell; dir: Dir } // MVP-2
  | { type: 'startScenario' | 'restartScenario'; scenarioId: string };
```

**Event：已发生的事实，不是请求。** 相位中 `emit(world, event)` 入队；`step()` 结尾由 `SimHost` 交给 `app`（`TickReport.events`）。`render/fx`、`ui/alerts`、`audio` 各自消费；AI 任务生成**不依赖**事件（靠 5 Hz 扫描世界状态），所以读档续跑不会丢任务。事件不入档。

```ts
export type DomainEvent =
  | { type: 'commandRejected'; command: Command; reason: string }
  | { type: 'modeChanged'; from: VehicleMode; to: VehicleMode }
  | { type: 'forkPrompt'; nodeId: string; options: { edgeId: string; label: string }[] }
  | { type: 'pipeLeakStarted'; pipeEdgeId: EntityId; cell: Cell; fluid: FluidId; rateKgPerS: number }
  | { type: 'pipeBurst'; pipeEdgeId: EntityId; cell: Cell }
  | { type: 'pipeRepaired'; pipeEdgeId: EntityId }
  | { type: 'shortCircuit'; cell: Cell; circuitId: number; powerKW: number }
  | { type: 'breakerTripped'; machineId: EntityId; circuitId: number }
  | { type: 'fireStarted'; cell: Cell; cause: 'short' | 'overheat' | 'spread' }
  | { type: 'fireSpread'; from: Cell; to: Cell }
  | { type: 'fireOut'; cell: Cell }
  | { type: 'machineOverheat'; machineId: EntityId; tempC: number; stage: 'warn' | 'derate' | 'damage' }
  | { type: 'engineDerated'; on: boolean }
  | { type: 'crewStagger'; crewId: EntityId }
  | { type: 'crewTaskAssigned' | 'crewTaskDone' | 'crewTaskAborted'; crewId: EntityId; taskId: EntityId; kind: TaskKind }
  | { type: 'crewHurt'; crewId: EntityId; cause: 'fire' | 'smoke' | 'cold' | 'heat' | 'short' }
  | { type: 'arrivedAtPOI'; poiId: string }
  | { type: 'ballastMoved'; itemId: EntityId; cell: Cell }
  | { type: 'objectiveUpdated'; key: string; value: number }
  | { type: 'scenarioEnded'; result: 'success' | 'failed'; summary: ScenarioSummary };
```

**RNG：命名流。** `rng.ts` 保存 `{ [stream]: RngState }`，流名如 `'fire' | 'wear' | 'crew' | 'weather' | 'scenario'`。每条流独立推进并随存档保存；新增一处随机调用不会扰动其它系统。**表现层**粒子用 `render/fx` 自己的 `fxRng`，与模拟隔离。模拟里禁止 `Math.random`。

### 2.4 为什么不是"全量 ECS"

本作同屏实体量级：1 辆车、~15 台机器、~50 流体堆、2–4 名船员、几十个任务、少量散落物。全量 ECS 的查询/原型开销与序列化复杂度换不来收益。采用 **「类型化注册表 + 系统」**（ECS 的轻量变体）：

- 实体是**稠密数组的 1-based 下标**（`EntityId = index`，`0 = none`）：`machines[]`、`crew[]`、`items[]`、`tasks[]`、`pipeEdges[]`。
- 每种实体的状态是普通可 JSON 序列化的对象；能力差异用可选子结构与 `defId` 表达能力块（`tank?`、`battery?`、`breaker?`…）。
- 系统是纯函数 `(world, ctx) => void`，只读写自己负责的字段；顺序由相位表固定。
- 存档 = `JSON.stringify(world)`；回放 = `(seed, commands[])`；无头测试 = 直接在 Node 里 `new SimHost()`。

---

## 3. 核心数据结构

**存档规则**：`WorldState` 内**只放 JSON 友好结构**（`number[]`、`Record`、普通对象、字符串、布尔；不放 `Map`/`Set`/类实例/函数/类型化数组）。`Float32Array`、邻接表、`Union-Find` 等只做运行时派生缓存，标 `// derived`，读档后由 `rebuildCaches(world)` 重建，不写入存档。

### 3.1 根结构

```ts
// core/types/world.ts
export interface WorldState {
  format: 'rv-world';
  version: number;                    // SAVE_VERSION
  tick: Tick;
  defsHash: string;
  rng: Record<string, RngState>;      // 命名流状态
  vehicle: VehicleState;              // 3.2 物理/驾驶/配重
  grid: GridState;                    // 3.3 四层网格
  machines: (MachineInstance | null)[];   // 1-based 注册表；3.4
  pipes: PipeState;                   // 3.5 管道网络（含热管阀）
  power: PowerState;                  // 3.6 电力派生缓存 + 故障
  signals: SignalState;               // 3.6 逻辑信号
  thermal: ThermalState;              // 3.7 热网络
  elements: ElementState;             // 3.8 液体/气体/颗粒格
  hazards: HazardState;               // 3.9 火与故障
  crew: (CrewState | null)[];         // 3.10 1-based
  items: (ItemInstance | null)[];     // 3.10 散落物/压舱物（1-based）
  taskBoard: TaskBoard;               // 3.10
  route: RouteState;                  // 3.11 路线/岔路
  weather: WeatherState;              // 3.11 环境
  scenario: ScenarioState;            // 3.11 剧本与目标
}
```

### 3.2 载具物理与配重

```ts
// core/types/vehicle.ts
export interface Vec2 { x: number; y: number; }     // 车身局部系：+x 车头，+y 向上；世界系：+x 右，+y 上
export type VehicleMode = 'driving' | 'parked';
export type Gear = 'R' | 'N' | 'D' | 'L';           // R 倒挡 / N 空挡 / D 巡航前进挡 / L 低速大扭矩（爬坡）

export interface VehicleState {
  mode: VehicleMode;
  // —— 世界系刚体位姿（原点 = 车厢网格几何中心；θ 为俯仰，+ 抬头）——
  x: number; y: number; theta: number;              // m, m, rad
  vx: number; vy: number; omega: number;            // m/s, m/s, rad/s
  // —— 每物理 tick 派生（其它系统唯一可信的"重力"来源）——
  gLocal: Vec2;                                     // 车身系有效重力 m/s²（含惯性伪力）
  accelLocal: Vec2;                                 // 车身系比力（散落物/踉跄/液体用；驻车时≈0）
  slope: number;                                    // 当前路面坡度 rad（派生自接触）
  // —— 驾驶 ——
  gear: Gear;
  cruise: CruiseState;
  manualBrake: number;                              // 0..1 玩家按住刹车
  engine: EngineState;
  axles: { front: AxleState; rear: AxleState };
  jacks: JackState;
  mass: MassState;
}

export interface CruiseState {
  enabled: boolean;
  targetMps: number;                                // 玩家设定 5..16 m/s
  throttle: number; brake: number;                  // 控制器输出 0..1
  integ: number; prevErr: number;                   // PID 状态
}

export interface EngineState {
  running: boolean;
  rpm: number; throttle: number;
  mechKW: number; heatW: number;                    // 本 tick 机械功率 / 废热（后者进引擎热节点）
  alternatorAvailW: number;                         // 本 tick 可供 PowerNet 取用的发电上限
  electricalLoadW: number;                          // PowerNet 实际取用（回写，影响下一 tick 热/油耗）
  loadFactor: number; fuelKgPerS: number;
  derated: boolean;                                 // 过热降额（Thermal 写；下一 tick 物理限扭）
  cutIgnition: boolean;                             // 逻辑/玩家断点火（预留）
}

export interface AxleState {
  anchorLocal: Vec2;                                // 悬挂上车身锚点（前轴 +2.6 m / 后轴 −2.2 m，y 由底盘 Def 给）
  travelM: number;                                  // 悬挂总行程 m
  compressionM: number; compressionVel: number;     // 当前压缩量与速度
  contact: boolean; normalN: number;                // 是否接地 / 法向载荷
  wheelSpinRad: number;                            // 车轮转角（表现用）
  driveN: number; brakeN: number;                   // 本 tick 轮端纵向力
}

export interface JackState {
  target: 'stowed' | 'deployed';
  progress: number;                                 // 0..1 动画进度（约 2.5 s）
  locked: boolean;                                  // 完全展开且速度足够低 → 刚体锁定
}

export interface MassState {
  totalKg: number; comLocal: Vec2; inertiaKgM2: number;
  baseMassKg: number;
  revision: number;                                 // 任何质量源变化自增 → 触发重算
  // 悬挂/配重输出（Physics 写，HUD/测试读）
  frontLoadN: number; rearLoadN: number;
  frontCompressionM: number; rearCompressionM: number;
  // 供 UI 画配重条（相对静态参考的百分比，−1..+1）
  trim: number;
}

// 静态（来自 ChassisDef + 剧本，不是每 tick 状态）
export interface ChassisDef {
  gridW: number; gridH: number; cellM: number;
  baseMassKg: number; baseInertiaKgM2: number;
  frontAxle: { anchorLocal: Vec2; travelM: number; kSpringNPerM: number; cDampNsPerM: number; wheelRadiusM: number };
  rearAxle:  { anchorLocal: Vec2; travelM: number; kSpringNPerM: number; cDampNsPerM: number; wheelRadiusM: number; drive: boolean };
  engine: { maxKW: number; idleKW: number; idleHeatW: number; heatPerKW: number; fuelPerKWsKg: number; derateFactor: number;
            altMaxW: number; altPerRpmW: number; regenKWPerNs: number; windCoefWPerMps2: number; gearRatios: Record<Gear, number> };
  dragCdA: number; rollingResistance: number;
  jackSpreadM: number;
}
```

### 3.3 网格四层

```ts
// core/types/grid.ts
export type PipeKind = 'water' | 'waste' | 'exhaust' | 'heat';   // 第 3 层：管道
export type WireKind = 'power' | 'signal';                       // 第 4 层：电力 + 逻辑信号
export type StructKind = 'empty' | 'backwall' | 'floor' | 'ladder' | 'door' | 'window' | 'hullVent';

// 方向位掩码：N=1, E=2, S=4, W=8。位含义 =「从本格出发沿该方向的边」。
// 一条无向边规范化：E 边记在左格，N 边记在下格（W/S 位为冗余对称，写入时成对维护）。
export const BIT_N = 1, BIT_E = 2, BIT_S = 4, BIT_W = 8;

export interface GridState {
  w: number; h: number;                              // 12 × 4
  struct: StructKind[];                              // [cell] 第 1 层：结构/背景
  flammable: number[];                               // [cell] 0..1 结构可燃度（火灾燃料上限）
  machineAt: EntityId[];                             // [cell] 第 2 层：占位机器 id（0=空）；多格机器每格都写
  pipes: Record<PipeKind, number[]>;                 // [cell] 第 3 层：每种管各一张方向掩码
  wires: Record<WireKind, number[]>;                 // [cell] 第 4 层：电力线/信号线方向掩码
}
```

- **层共存**：同一格可同时有结构、机器、多种管道、两种导线（像剖面图里管线贴着舱壁/地板走）；渲染层可分别开关显示。
- **管道图由掩码生成**：`pipes[kind]` 的每条规范化边 → `PipeEdge`（`water/waste/exhaust`）或热管边（`heat` → 同步进 `ThermalState.edges` 的 `heatPipe` 边）。拓扑变化时 `topologyRevision++`。
- **机器接入规则**：机器定义声明端口格与方向；净水/废水/废气经端口格对应的管道边相连；电力经 `power.portCell` 所在格的 `power` 导线节点接入；热管经端口格或"机身节点"接入热网络。

### 3.4 机器实例

```ts
// core/types/machines.ts
export interface MachineInstance {
  id: EntityId;
  defId: string;
  x: number; y: number; w: number; h: number;        // 左下角格坐标与占位（来自 Def）
  enabled: boolean;                                   // 玩家/信号使能
  health: number;                                     // 0..1（磨损/烧损/水浸损伤）
  powerRatio: number;                                 // 本步实际供电比 0..1（PowerNet 写）
  tempNodeId: number;                                 // 对应热节点（0 = 无）
  work: { progress: number; active: boolean; rate: number };   // 工作周期进度 0..1
  flags: Record<string, number | boolean>;            // 轻量扩展（如恒温器读数、阀门开度等）
  // —— 能力子结构（按 Def 出现；存档只存非空字段）——
  tank?: { fluid: FluidId; kg: number; capacityKg: number; tempC: number; spillCell?: Cell };
  battery?: { socKWh: number; capacityKWh: number };
  breaker?: { closed: boolean; tripped: boolean; ratingKW: number; tripIntegrator: number; bypass: boolean };
  generatorAvailW?: number;                           // 本 tick 可发功率（风机/燃油发电机）
  sensor?: { value: number; hysteresis: number; latched: boolean };
}
```

```ts
// core/data/defs.ts —— 机器定义（能力块示意，完整 schema 见实现）
export interface MachineDef {
  id: string; name: string; size: [number, number]; massKg: number; tags: string[];
  spriteKey: string;                                  // render 用；core 不解释
  power?: { portCell: [number, number]; demandKW: number; priority: 0 | 1 | 2 | 3; essential?: boolean };
  thermal?: { heatCapacityJK: number; ambientK_WPerK: number; baseHeatW: number; workHeatW: number;
              warnC: number; derateC?: number; maxC: number; onOverheat: 'derate' | 'shutdown' | 'fire' };
  tank?: { fluid: FluidId; capacityKg: number; cellK_WPerK: number };
  battery?: { capacityKWh: number; maxChargeKW: number; maxDischargeKW: number; roundTrip: number };
  breaker?: { ratingKW: number; tripTimeS: number };
  heatSource?: { node: 'self' };                      // 引擎等
  heatExchanger?: { to: 'cell' | 'ambient'; baseK_WPerK: number; speedCoefWPerKPerMps?: number }; // 暖气片/散热器
  fluidPorts?: { kind: Exclude<PipeKind, 'heat'>; cell: [number, number]; dir: Dir; role: 'in' | 'out' | 'bidir'; rateKgPerS: number }[];
  heatPorts?: { cell: [number, number]; dir: Dir }[]; // 热管连接到机身的端口（可选）
  work?: { cycleS: number; rateKgPerS?: number; inputFluid?: FluidId; outputFluid?: FluidId };
  overheatFire?: { igniteC: number };
  conductive?: boolean;                               // 浸水导电（接线盒/电池等）
}
```

**MVP-1 机器种类**：`engine`(2×2，引擎，产热源+发电机)、`fuelTank`、`waterTank`、`wasteTank`、`battery`、`radiator`(贴外壳，对 env 强散热)、`cabinHeater`(热管→舱内热交换，带小风扇耗电)、`pump`(抽水/输水)、`breaker`(主断路器 K)、`junctionBox`(接线盒 J，低位、导电)、`light`、`windTurbine`(车顶，非占格挂件/或占 1 格)、`inlet/outlet`(车外排出口，用于废气/泄漏定位)。阀门是**管道边上的内联件**（`PipeEdge.valve`），不占格。

### 3.5 管线网络

```ts
// core/types/conduits.ts
export interface FluidStack { fluid: FluidId; kg: number; tempC: number; }

export interface PipeEdge {
  id: EntityId;                                       // 1-based；由 (cell, 方向) 规范化生成，重建时保持稳定顺序
  kind: Exclude<PipeKind, 'heat'>;                    // heat 由 ThermalEdge(kind:'heatPipe') 表达
  a: Cell; b: Cell;                                   // 两端的格（规范：a 为西/下侧）
  capacityKg: number; flowRateKgPerS: number;         // 容量 / 每步输送上限（来自 Def）
  contents: FluidStack[];                             // ≤ 2 项，按质量加权温度
  integrity: number;                                  // 0..1，
  valve: { open: boolean; control: 'manual' | 'signal'; signalTag?: string; label?: string } | null;
  // derived（不存档）：
  pressureBar: number;                                // 1 + kP * fillRatio * tempFactor
  blocked: boolean; leakRateKgPerS: number;           // 下游满/阀关 → 背压；破损小孔泄漏速率
  componentId: number; distToSink: number;            // 连通分量与到最近"汇"的边距离
}

export interface PipeState {
  edges: (PipeEdge | null)[];                         // 1-based
  topologyRevision: number; solvedRevision: number;   // 掩码/阀/端口变化 → topologyRevision++
  // derived: components[]（见 4.2，不入档，重建即可）
}
```

**热管阀门**存放在 `ThermalEdge.open`（其边由 `pipes.heat` 掩码生成，`ThermalEdge.valve = { control, signalTag }`），点击操作经 `toggleValve(pipeEdgeId)` 语义统一映射；实现时给热管边也分配稳定 id。

### 3.6 电力与逻辑信号

```ts
// core/types/power.ts
export interface ShortFault { cell: Cell; circuitId: number; powerKW: number; liquidL: number; }

export interface PowerState {
  topologyRevision: number; solvedRevision: number;
  cellCircuit: number[];                              // [cell] → circuitId（derived；0=未接电）
  faults: ShortFault[];                               // 本次解算检出的短路（derived）
  // derived 每步重算的回路视图（不入档，UI 读 selectors）
  circuits: { id: number; genW: number; demandW: number; servedW: number; ratio: number;
              chargeW: number; dischargeW: number; shortW: number }[];
}

// core/types/signals.ts
export type SignalKind = 'thermostat' | 'pressureSensor' | 'floodSensor' | 'speedSensor' | 'manualSwitch' | 'const';
export interface SignalSourceState { id: EntityId; defId: string; value: number; lastRaw: number; }
export interface SignalState {
  // MVP-1 仅预留结构；MVP-2 实装 thermostat + 阈值/滞回 + 与/或/非 + 阀/断路器执行器
  sources: SignalSourceState[];
  lastSolveTick: Tick;
}
```

**电力模型要点**（详见 4.3）：回路 = `power` 导线边 + 闭合的开关/断路器 + 端口接入的机器。供给 = 发电机（引擎轴带 + 风机 + 轮端回收）+ 电池放电；需求按优先级分层；部分满足的层按 `loadRatio` 比例降额 → 写入每台机器的 `powerRatio`（灯亮度、泵流量、加热器功率、风机转速线性缩放）。不再做电压/频率/三相。

### 3.7 热力学

```ts
// core/types/thermal.ts
export type ThermalNodeKind = 'cell' | 'machine' | 'env';
export interface ThermalNode {
  id: number; kind: ThermalNodeKind; label: string;
  tempC: number; capacityJK: number;
  qInW: number;                                       // 本步热源累加；ThermalStep 后清零（跨帧不保留）
  warnC?: number; derateC?: number; maxC?: number;    // 阈值（机器/引擎节点）
  // 环境对流由边表达；节点不存余温
}
export interface ThermalEdge {
  id: number;
  a: number; b: number;                               // 节点 id
  gWPerK: number;                                     // 导热系数 W/K
  kind: 'conduction' | 'heatPipe' | 'hull' | 'radiator';
  open: boolean;                                      // heatPipe：阀开/关；其它恒 true
  valve?: { control: 'manual' | 'signal'; signalTag?: string; label?: string } | null;
  speedCoefWPerKPerMps?: number;                      // radiator/hull：g_eff = g + speedCoef * v（驻车 v=0）
}
export interface ThermalState {
  nodes: (ThermalNode | null)[];                      // 1-based；前 48 个是 cell 节点，随后 env 节点，再机器节点
  edges: ThermalEdge[];
  nodeOfCell: number[];                               // [cell] → nodeId
  env: { airC: number; roadC: number; dayPhase: number };
  topologyRevision: number;
  // derived: adj[], 不入档
}
```

### 3.8 元素网格（液体 / 气体 / 颗粒）

```ts
// core/types/elements.ts
export interface ElementState {
  w: number; h: number;
  liquidCapL: number;                                 // 每格液体总容量（起点 20 L）
  gasCapKg: number;                                   // 每格气体总容量（起点 0.05 kg，调参定）
  liquids: Record<string, number[]>;                  // 液体通道：[cell] → L（MVP：'water','waste'）
  gases: Record<string, number[]>;                    // 气体通道：[cell] → kg（MVP：'exhaust','smoke'；'steam' 预留）
  granular: Record<string, number[]>;                 // 颗粒通道：[cell] → kg（MVP-2：'sand','dust'）
  // derived（每步重算，不存档）：
  conductiveL: number[];                              // [cell] 导电液体总量 L
}
```

- **液体**：每格统一容量，所有液体通道共享；水体充满车厢底部并从 `y=0` 向上升。机器占位**不阻挡**液体（水会淹没底格机器/接线盒——这正是短路的来源）。边界即车厢四壁。
- **气体**：独立容量；`exhaust` 下沉/滞留在低位（浮力 ≤ 0），`smoke` 上升至顶棚（浮力 > 0）；经 `hullVent/window(开)` 或 `exhaust` 管出口排出车外；船员吸入增加 `toxin`。
- **颗粒物**（MVP-2）：不做连续 CA；`granular[cell]` 超过安息角阈值向斜下格滑落；堵塞进气口/传送带；可被铲走。

### 3.9 火灾与故障

```ts
// core/types/hazards.ts
export interface FireCell { intensity: number; fuel: number; }   // intensity 0..1；fuel 0..1（来自结构/物品）
export interface HazardState {
  fires: Record<string, FireCell>;                    // key = String(cell)；稀疏存储，JSON 友好
  // 其余临时故障积分放在机器/管边自身字段（breaker.tripIntegrator, pipe.integrity）
}
```

### 3.10 船员、任务与散落物

```ts
// core/types/crew.ts
export interface CrewNeeds { hunger: number; bodyTempC: number; stamina: number; morale: number; health: number; toxin: number; }
export type CrewActivity = 'idle' | 'moving' | 'working' | 'stagger' | 'down';

export interface CrewState {
  id: EntityId; name: string;
  pos: Vec2;                                          // 车身系脚底中心（m）；驻留格由 pos 推出
  vel: Vec2; facing: -1 | 1;
  footprint: { w: 1; h: 2 };
  activity: CrewActivity;
  needs: CrewNeeds;
  taskId: EntityId;                                   // 当前任务，0 = 无
  path: Cell[]; pathIndex: number; pathRevision: number;  // 寻路缓存（导航拓扑版本）
  workProgress: number;                               // 当前任务累计（0..durationS）
  staggerS: number;                                   // 踉跄剩余硬直
  carry: { itemDefId: string; count: number } | null; // MVP-2 搬运；MVP-1 仅灭火器为"自带工具"不占 carrying
}

export type TaskPriority = 0 | 1 | 2 | 3 | 4;
// 0 紧急（灭火/避险） · 1 止损（关阀/断闸） · 2 维修（补管/复位） · 3 生活/补给 · 4 例行
export type TaskKind =
  | 'extinguishFire' | 'shutValve' | 'tripBreaker' | 'patchPipe' | 'resetBreaker'
  | 'eat' | 'warmUp' | 'refuel' | 'idle';             // MVP-2 追加：haul/load/cook/pump…

export type TaskTarget =
  | { kind: 'cell'; cell: Cell }
  | { kind: 'machine'; machineId: EntityId }
  | { kind: 'pipeEdge'; pipeEdgeId: EntityId }
  | { kind: 'pos'; pos: Vec2 };

export interface Task {
  id: EntityId;
  kind: TaskKind; priority: TaskPriority;
  target: TaskTarget;
  dedupeKey: string;                                  // 例 "fire:37" / "valve:12"；同键只允许一个活跃任务
  createdTick: Tick; expiresTick: Tick;               // 0 = 不过期
  claimedBy: EntityId;                                // 0 = 未认领
  progress: number; durationS: number;
  interruptible: boolean;
  reactDelayS: number;                                // 紧急任务的反应延迟
  utility: number;                                    // 生成时基础分（距离/需求在认领时叠加）
}

export interface TaskBoard {
  tasks: (Task | null)[];                             // 1-based
  dedupe: Record<string, EntityId>;                   // 活跃 dedupeKey → taskId
  revision: number;
}

export interface ItemInstance {                       // MVP-1：压舱物（可搬运重物）；MVP-2：通用散落物
  id: EntityId; defId: string; massKg: number;
  cell: Cell;                                         // 驻留格（驻车搬移后更新）
  secured: boolean;                                   // 未固定 → 受 accelLocal 影响（MVP-2 滚动）
  itemKind: 'ballast' | 'loose' | 'consumable';
}
```

### 3.11 世界、路线与天气

```ts
// core/types/world-route.ts
export interface RouteState {
  graphId: string;
  edgeId: string;                                     // 当前所在路段
  localX: number;                                     // 段内里程 m（= 车辆 x 在路段坐标中的投影）
  pendingFork: { nodeId: string; options: { edgeId: string; label: string; lengthM: number }[]; promptAtX: number } | null;
  speedLimitMps?: number;
  arrivedPoiId?: string;
}
export interface WeatherState {
  current: 'clear' | 'coldNight' | 'sandstorm' | 'acidRain';   // MVP-1 只实装 clear / coldNight 的环境影响
  severity: number; windMps: number; ambientC: number; roadC: number;
  timelineIndex: number;
}
export interface ScenarioState {
  id: string; elapsedS: number; state: 'running' | 'success' | 'failed';
  objectives: Record<string, { value: number; done: boolean; label: string }>;
}
```

**路线的 1D 本质**：横版剖面里路面是 `y = roadY(x)` 的一维剖面（分段定义：平路/坡/颠簸/凹坑 + 路面材质），车辆是一个沿该剖面运动的「x + y + θ + 两轮悬挂」刚体。自动沿路行驶 = 不需要横向转向；岔路 = 在节点切换下一段剖面（`pendingFork` 出现时自动减速滑行至节点等待选择；剧情节点的 `promptAtX` 提前提示）。

---

## 4. 系统细则（关键算法）

### 4.1 载具物理与配重

**自由度与模型**：车身刚体 `(x, y, θ)` + 两个无质量车轮的接触。每个车轮：沿车身竖轴的弹簧-阻尼相对压缩（`kSpring`、`cDamp`，按 ζ≈0.5–0.7 调），车轮位置 = 车身锚点 + 压缩伸展后的竖直偏移；车轮与地形高 `roadY(x_wheel)` 接触 → 法向力（沿路面法线）作用于轮，悬挂力与驱动力/制动力作用于车身锚点。车速低/驻车时用**支腿**：两根极硬阻尼支撑 + 摩擦，`jacks.locked` 后把 `(y, θ, vy, ω)` 运动学锁定（`x` 保留 0 速度）；解锁时平滑释放。

**力的清单**（全部由物理量推出，无特判）：
- 重力 `M_total * g` 作用于质心（质心不在几何中心 → 自然产生俯仰矩：后重则抬头、前重则点头）；
- 悬挂簧力+阻尼力（前后轴）；
- 轮端纵向力：`driveN = clamp(demand, −μN, μN)`（D/L 挡由引擎扭矩经传动比/轮径换算；R 为倒车；N 无驱动力），`brakeN` 为制动（含手刹保持驻车）；
- 滚动阻力、空气阻力 `½ ρ CdA v²`、坡度由接触法线自然给出（上坡减速、下坡溜车）；
- 支腿支撑（展开后）。

**巡航控制器**（60 Hz）：`err = targetMps − v_x`；PI + 坡度前馈；输出 `throttle`/`brake`（两者互斥，带死区与变化率限制）；`manualBrake > 0` 时覆盖为最大制动；`enabled=false` 时仅手动。`gear='L'` 提高传动比、降低最高速、提升爬坡轮端力；`'N'` 无驱动力；`'R'` 倒车（低速）。

**动力与产热**：
- `mechKW = f(throttle, rpm) × (engine.derated ? derateFactor : 1)`；`rpm` 由车轮转速 × 传动比（驻车怠速）。
- 燃料消耗 `fuelKgPerS = idleBurn + kFuel * mechKW`，从 `fuelTank` 里扣（油尽 → 熄火）；燃料消耗 → 质量减少 → 配重缓慢变化。
- `heatW = idleHeatW + heatPerKW * mechKW + kAlt * electricalLoadW`（写 `engine.heatW`，Thermal 相位注入引擎节点 `qInW`）。
- `alternatorAvailW = min(altMaxW, altPerRpmW * rpm)`（引擎运行时；供 PowerNet）；轮端动能回收 `regenAvailW = kRegen * |brakeN| * |v|`（D/L 挡且轮接地）；车顶风机 `windAvailW = kWind * v²`（上限受 Def 限）。以上均写入 `engine`/`power` 的可用量，实际取用由 PowerNet 决定。

**配重（MassAggregator）**：
- 质量源：底盘 `baseMassKg`；每台机器 `def.massKg` + 储罐内液体质量 + 电池/燃油；船员（`crewDef.massKg`）；散落物/压舱物；行驶中已固定的压舱物同样计入。
- 每源提供 `(m_i, r_i)`：机器/物品取占位格中心（储罐液体按液位映射到其格内中心，简化：格中心即可）；船员取其 `pos`。
- `totalKg = Σ m_i`；`comLocal = Σ m_i r_i / totalKg`；`I = baseInertia + Σ m_i (|r_i − comLocal|² + k_i²)`（`k_i` 取 0.3×占位尺寸，来自 Def）。
- 触发：任何质量源变更处调用 `markMassDirty(world)`（`mass.revision++`）；Physics 相位开头若脏则重算。`cutaway` 里直接每 tick 检查几项和（48 格+机器，成本可忽略）也行，实施时以 profile 为准。
- 可感知性：`mass.trim = (rearLoadN − frontLoadN) / (frontLoadN + rearLoadN)` 派生；HUD 显示配重条 + 车身上画动态质心十字；前后悬挂压缩量直接决定车身姿态。**MVP-1 用「驻车搬移压舱物（两个 60 kg 桶）」+「营地抽水加满后水箱（120 kg）」+ 船员走动/燃油消耗来让玩家亲手感受配重。**

**有效重力**：`a_chassis` 为车身原点处加速度（数值差分或由力/质量求得，必须平滑限幅）；`gLocal = R(θ)^T ( [0, −g] − a_chassis )`（车身系，`+y` 向上，所以静止时 `gLocal = (g sinθ, −g cosθ)` 量级）。`accelLocal = R(θ)^T a_chassis`（比力，驻车≈0）。液体流动用 `gLocal`，散落物与船员踉跄用 `accelLocal`。

**稳定与断言**：60 Hz 半隐式欧拉（`PHYS_SUBSTEPS = 1`，参数可调至 2）；弹簧力与接触力 clamp 非负；每 tick 检查位姿/速度有限（NaN 立即抛错）；驻车锁定后 `|vy|,|ω| < 1e-6`。

### 4.2 管线流动、压力与破裂（20 Hz）

**拓扑**：`pipes[kind]` 掩码 → 规范化边列表；`topologyRevision` 变化时（建造/阀变化/读档）重建：对每种 `kind` 用并查集按"同格即连通"合并边 → `components`；阀关闭的边不可传质但仍是容器。每分量收集：
- **源（source）**：`out` 端口机器（泵按 `powerRatio` 注入，储罐直供口按压力），注入上限 `flowRate * dt * ratio`；
- **汇（sink）**：`in` 端口机器/储罐（需求由机器逻辑给）、破损泄漏边、开口排出口；
- **BFS 距离场**：多源 BFS 从所有活跃汇出发，得每条边 `distToSink`（按边跳数）；无汇的分量 `dist = ∞`。

**每步流动**（确定性顺序：先按 BFS 层从汇端向外层扩散）：
1. 源向相邻边注入（目标 = `distToSink` 更小的邻边，且有剩余容量），写出 `flowRate*dt`；注入不了 → 源被背压（泵空转/不耗电或耗电减半，由机器规则定）。
2. 每条边把内容物向 `distToSink − 1` 的邻边推进最多 `flowRate * dt`（多邻边按固定方向序轮转分配）；接收边容量不够就少推；阀关边不推不收。
3. 汇从其相邻边抽取（最多 `flowRate * dt * ratio`）；泄漏边按 `leakRate * dt` 直接喷入元素格（`spillCell`，默认取 `b` 格；气体入对应气通道）。
4. 混合：同边内同种流体合并；异种按质量加权温度。

**压力与损伤**：
- `fillRatio = Σkg / capacityKg`；`pressureBar = 1.0 + kP * fillRatio * (1 + α_T*(T − 20))`（量级：满边 ~3–5 bar；`kP ≈ 25` 调参）。
- `blocked = 有上游注入意图但本步未能送出`（或下标在饱和边）；此时压力持续累积（上一项已隐含），当 `pressureBar > pSafe` 时每步累积损伤 `Δintegrity = kDmg * (p − pSafe) * dt * tempFactor(T)`。
- `integrity <= 0` → `pipeBurst` 事件，`leakRateKgPerS` 达到喷口量级（如 `0.8 × flowRate` × 压力系数），同时把边标记 `burst=true`（`integrity` 保持 0）；小孔泄漏 `leakRate = kLeak * (1 − integrity)² * (p/pRef)`。
- 冲击载荷：颠簸（`|accelLocal|` 尖峰）对 `integrity < 0.5` 的边施加一次性 `shockDamage`（`rng('wear')` 流）——剧本里的"旧接头" `integrity` 初始 0.3，颠簸段遵循此规则爆裂（在 M3 调到"必然/高概率"，不写特判）。
- 修复：船员 `patchPipe` 任务完成后 `integrity → 0.85`、`burst=false`、清泄漏；阀门关闭会立即停止向漏点供液（上游无源）但**已存于该边的液体仍会漏完**——所以"关阀"比"修管"快但漏水量取决于管段容量。
- 传热（10 Hz）：管内流体温度向所在两端格的热节点做小系数交换。

**热管**：`pipes.heat` 掩码生成的边直接进入热网络（`ThermalEdge{kind:'heatPipe'}`），20 Hz 不传质；`open` 由 `valve` 控制。热管阀门是 MVP-1 的核心操作对象：`V_rad`（引擎↔散热器）、`V_cab`（引擎↔驾驶室暖风换热器）。

### 4.3 电力平衡、掉电与短路（20 Hz）

**分量**：`wires.power` 边 + 闭合开关/断路器（机器占位格视为把其端口格接入）用并查集合并 → `circuits`；`cellCircuit[cell]`。断路器的"闭合"决定两侧是否同回路：实现上把断路器视为一个 1 格的"可断导线节点"（其所在格的四条导线边仅在其 `closed && !tripped` 时并入；否则各自成小分量）。同理开关。

**解算顺序**：
1. **供给**：`genW = Σ (引擎 alternatorAvailW 若引擎运行且接电) + Σ 发电机 generatorAvailW + windAvailW + regenAvailW`；电池可放电 `dischargeCapW = Σ maxDischargeKW×1000`（且 `socKWh > 0`），可充 `chargeCapW`（且未满）。
2. **短路检测**：扫所有格：`conductiveL[cell] ≥ CONDUCTIVE_L_THRESHOLD`（默认 3 L）且（该格有 `power` 导线边 或 该格有 `conductive` 机器/接线盒且其接入某回路）→ 记 `ShortFault{cell, circuitId, liquidL}`。每回路取所有 fault 合计；`faultKW = min(SHORT_MAX_KW, genW + dischargeCapW)`（起步 `SHORT_MAX_KW = 4`，可调）。
3. **需求分层**：各负载 `demandKW * (enabled ? 1 : 0)` 按 `priority 0→3` 分层累加。故障回路的"非故障负载"可用功率 = 供给 − 故障占用（故障优先吃电池，模拟电压崩溃）。逐层分配：能全满足 → `ratio = 1`；部分满足 → 该层 `ratio = 剩余/该层需求`，更低层 `ratio = 0`；对层内机器写 `powerRatio = ratio`（下一相位生效），未供电机器 `powerRatio = 0`。
4. **电池与盈余**：`surplus = genW − servedW − faultKW`；若 >0 给电池充电（受 `chargeCapW` 限、按 `roundTrip` 损耗）；若总供给不足 → 电池放电补足（受 `dischargeCapW` 与剩余电量限，电量按 `kWh -= P*dt/3.6e6`）；再不足由第 3 步的比例掉电吸收。
5. **故障后果**（写 `hazards`/`thermal` 的输入）：`faultKW` → 每个 fault 格 `qInW += faultKW × 份额`；电池按故障功率放电；每只断路器 `tripIntegrator += faultKW*dt`，超过 `ratingKW * tripTimeS` → `breakerTripped`（`tripped=true`，等效断开）并事件通知 AI。若故障持续与可燃条件满足 → 在 Hazards 相位按 `rng('fire')` 触发 `fireStarted(cause:'short')`（滞回：`faultDurationS > T_IGNITE_BASE` 后按概率加速）。

**逻辑信号（MVP-2 实装，结构先留）**：`SignalNet` 5 Hz 采样：恒温器（节点温度 vs 设定 + 滞回）、压力/液位/浸水/车速传感器、手动开关 → 逻辑门（与/或/非/阈值比较/RS 锁存，拓扑排序求值）→ 执行器目标态（阀 `control:'signal'`、断路器、泵使能、灯）。MVP-1 的全部阀/断路器为手动 + 船员 AI 操作。

### 4.4 热力学（10 Hz）

**节点与边**：48 个 cell 节点（每格一个；`capacityJK` = 该格空气+结构的等效热容，量级 2–6 kJ/K，墙面/玻璃结构不同）；每台机器自己的节点（`machine.thermal.heatCapacityJK`，数十 kJ/K 量级）；`env` 节点（恒温槽，吸收任意热量不改温；其 `tempC` 由天气/昼夜写）。
**边**：cell 邻接（`g` 约 1.5–4 W/K，空气混合）；机器↔所占格（约 4–12 W/K，落地/贴墙由 Def 给）；外壳/窗/通风口↔env（`kind:'hull'`，墙体 0.3 W/K、窗 2.5 W/K、开通风口 15 W/K 量级；`g_eff = g + speedCoef*|v|`）；热管（`kind:'heatPipe'`，如 90–160 W/K，`open` 可关，边由 `pipes.heat` 生成）；散热器（`kind:'radiator'`，机器节点↔env，`g = base + speedCoef*|v|`，如 base 25、speedCoef 8 W/K per m/s）。

**每步积分**（成对限幅，守恒且免调稳定性）：
```
for edge in edges (固定顺序):
  if !open: continue
  g = edge.g + (edge.speedCoef ?? 0) * |v_x|        // 仅 hull/radiator 有 speedCoef
  gEff = min(g, 0.45 * min(C_a, C_b) / dt)          // 防过冲
  q = gEff * (T_a − T_b)                            // 热量从 a 流向 b
  T_a −= q*dt / C_a ;  T_b += q*dt / C_b            // env 节点只吸收不改温
// 热源：先按 qInW 显式加温：T_i += qInW_i * dt / C_i，然后清零 qInW
```
**热源汇总**（Machine/Thermal 相位写入 `qInW`）：引擎 `engine.heatW` + `kAlt * electricalLoadW` → 引擎节点；机器 `baseHeatW + workHeatW * powerRatio`（工作时）；短路口 `faultW`；火 `fireW = intensity * FIRE_PEAK_W`；暖气换热器不产热（它只是把热管热量经机器节点↔格边放进舱室；其耗电是风扇，用于 `powerRatio` 与少量 `baseHeatW`）。

**阈值与效果**（Thermal 相位末）：
- 引擎节点 ≥ `derateC` → `engine.derated = true`（下一 tick 限扭；带滞回回差 6°C 解除），≥ `maxC` → 触发熄火/起火风险；事件 `engineDerated`/`machineOverheat`。
- 机器节点按 Def `onOverheat`：`derate`（工作速率 ×0.5）、`shutdown`（停机）、`fire`（概率引燃）；`health` 在 `maxC` 以上缓慢下降。
- 格温度供船员 `bodyTempC` 趋向目标、供着火判定、供水沸腾（MVP-2）。
- **调参目标（M3 验收）**：冷夜 −12°C 稳态，关 `V_rad` 开 `V_cab` 时舱温 60–90 s 内升到 16°C 以上、而引擎在缓坡巡航下 90–150 s 内到达 `derateC`；开 `V_rad` 时引擎稳定在 `derateC` 以下 15°C 以上、舱温停在舒适区下沿；两阀都开时各得一半——形成持续微操取舍。

### 4.5 液体流动与有效重力（20 Hz）

- **容量与液面**：`fill_c = Σ_liquids[c]`（L），`h_c = fill_c / liquidCapL`（0..1）。
- **势差**：对每对相邻格 `c → n`（固定方向顺序：下、左、右、上；每步左右交替起始方向以消除偏置）：
  ```
  d = normalize(n.center − c.center)                 // 车身系方向
  downhill = normalize(−gLocal)                      // 有效重力"下坡"方向（含惯性）
  Δ = (h_c − h_n) + wG * dot(d, downhill)            // wG ≈ 0.35：坡度/惯性对流动的偏置权重
  if Δ > DEADBAND(≈0.02):
      move = min(kFlow * Δ * dt, h_c * liquidCapL, vacuum_n)   // kFlow 约 6–10 L/s 量级
      ```
  - 倾角/加速时 `downhill` 带横向分量 → 水往车尾/车头/坡下聚；纯靠 `h` 差时水面自动找平（连通器）。
  - 每格每步总转出量设上限（防振荡）；单通道遍历后再处理多通道占比（MVP 仅 `water`/`waste`，水优先）。
- **泄漏注入**：`spill(fluid, kg, cell)` 直接加到 `liquids[fluid][cell]`；若超 `liquidCapL`，在下一步流动前按顺序压入上方格（不超过顶则视为溢出顶棚，受伤/警告）。
- **导电缓存**：`conductiveL[cell] = liquids.water[cell] + liquids.waste[cell]`（Def `conductive: true` 的液体）；供 PowerNet 短路检测。
- **气体**（同框架，独立容量）：势差为扩散项 `kDiff*(ρ_c − ρ_n)` + 浮力项 `wB * buoyancy * dot(d, up)`（`up = −downhill`；smoke 正浮力上升，exhaust 负浮力下沉/滞留）；`hullVent` 开启格每步向车外排 `kVent * ρ`；排气口/泄漏源注入；船员占用 2 格的 `toxin` 增长 ∝ 该两格气体浓度。
- **守恒不变量**：`Σ liquids[fluid] + Σ pipes.contents[fluid] + Σ 储罐内 fluid + 机器缓冲` 在泄漏/注入之外严格守恒（测试断言，允许 1e-6 误差）。

### 4.6 火灾与短路链路（20 Hz）

- **引燃**：短路持续 + 可燃条件（格内 `flammable>0` 或机器/物品可燃标签）→ `fireStarted(cause:'short')`；机器节点 > `overheatFire.igniteC` 时按 `rng('fire')` 概率引燃；蔓延：对每个火格的四邻格，若 `flammable>0` 且 `water L < WET_L`，则 `P = kSpread * intensity * dt`（`rng('fire')`）→ `fireSpread`。
- **火格状态**：`intensity ∈ (0,1]`；初燃 0.25；`fuel` 初始取 `flammable`（0.2–0.8）；每步 `fuel -= kBurn * intensity * dt`，`fuel ≤ 0` → 自然熄灭 `fireOut`；火格 → `qInW += intensity * FIRE_PEAK_W`（~8 kW 调参）并注入 `smoke` 到气通道；灼烧所处机器/管边（`health/integrity` 下降）。
- **灭火**：船员对火格 `extinguishFire` 工作：`intensity -= rate * work * dt`，并向该格热节点注入少量冷却（可选）；`intensity ≤ 0` → `fireOut`。若火格所在回路正在短路，跳闸/断电后短路热消失但火仍继续（必须人工灭）。
- **断路器跳闸积分**：在 PowerNet/短路步骤里累加 `tripIntegrator += faultKW * dt`；`> ratingKW * tripTimeS` → 跳闸。**先跳闸再灭火**是标准解：跳闸切断 J 回路供电 → 短路消失（前提是电池不直连/未旁路）→ 火势不再新增热源但已点燃的火焰需灭火 + 关上游水阀 + 修管 + 复位断路器。玩家可以先手动断 K 抢时间（AI 反应有 0.6–1.2 s 延迟）。
- **水与火**：普通火不蔓延到 `conductiveL ≥ WET_L` 的格（水浸格不可燃）；电气短路格即使浸水仍持续发热（短路规则优先）——所以"放水淹一切"不是万能解，且水会让更多电路短路。

### 4.7 船员 AI（Needs 5 Hz / AI 5 Hz / 移动 60 Hz / 工作 20 Hz）

**需求**：
- `hunger` 0..1 缓慢增长（~1/600 s）；>0.85 降低 stamina 恢复与工作效率。
- `bodyTempC`：以 `τ≈25 s` 趋向所在 2 格空气温度加权（含近邻机器节点影响），± 保暖修正；< 35°C 或 > 38°C 警告；< 33°C / > 40°C 伤 health。
- `stamina`：工作消耗、休息/`idle` 恢复；耗尽 → 强制休息。
- `morale`：火灾、寒冷、受伤、队友倒地、饥饿降低；舒适/安全缓慢恢复；低士气降低工作速率（MVP-1 只作数值/提示，不做精神崩溃）。
- `health`：火格/高温/烟/低温/短路格（浸水邻电）扣减；0 → `down`（无法行动，剧本失败条件之一或告警）。
- `toxin`：吸入 `exhaust/smoke` 增加，离开后缓慢代谢；高浓度扣 health。

**任务生成（JobProviders，5 Hz）**——由状态导出，不靠事件：

| kind | 优先级 | 目标 | 生成条件 | 自动完成 / 取消（按世界状态重查） |
|---|---|---|---|---|
| `extinguishFire` | 0 | 火格 | `fires[cell]` 存在 | 火灭 → done；火格不可达 → abort |
| `shutValve` | 1 | 泄漏点上游最近的**开着的**手动净水阀 | 某 `water` 边 `leakRate>0` 且上游存在可关阀 | 漏点不再有源（关阀完成/管修好）→ done |
| `tripBreaker` | 1 | 短路回路的断路器 | `power.faults` 非空或断路器 `tripped` 且火未灭 | 回路已无故障电流 → done/abort |
| `patchPipe` | 2 | 破损/泄漏边 | 边 `burst` 或 `integrity<0.5` | `integrity≥0.8` 且不漏 → done |
| `resetBreaker` | 2 | 跳闸断路器 | 某断路器 `tripped && !closed` 且其回路无故障 | 合闸 → done；仍有故障 → 暂缓（不生成） |
| `eat` | 3 | 食物/水（若饥饿） | 任一船员 `hunger > 0.7`（对其自身生成） | 吃饱 → done |
| `warmUp` | 3 | 当前最暖且安全格 | 任一船员 `bodyTempC < 35.5` | 回暖 → done |
| `idle` | 4 | 原地 | 无任务 | — |

`dedupeKey` 如 `fire:37`、`valve:12`、`patch:9`、`breaker:4`；同键只存在一个活跃任务。每 5 Hz：对账（新增/重查完成与取消/过期）、清理失效任务（不变量：`claimedBy` 指向的任务必须存在且被其持有）。

**认领与抢占（5 Hz）**：
1. 每位船员若当前任务被取消/不可达/被更高优先级需求抢占 → 释放；
2. 取当前**最高非空优先级层**的所有可认领任务（`claimedBy==0` 或自身持有）；同层内算 `score = utility − w_dist * pathCost − w_risk * danger(path) + needBonus(自身需求)`；用 A* 路径长度做 `pathCost`；选最高分并 `claim`；
3. 紧急层（0/1）可打断非紧急工作：设置 `reactDelayS`（0.6–1.2 s）；反应期间仍完成当前工作，然后切换；`interruptible=false` 的短动作（几秒内）做完再走；
4. 玩家 `issueCrewOrder` 可强制某船员优先某目标（实现为在该目标上生成一个高 `needBonus` 的任务或直接指派，保留自动权限）。

**寻路（NavGrid）**：格级图，可行走面 = `floor`（及机器顶面可站？MVP-1 仅地板行 + 梯子/门）；`footprint 1×2`（需上方一格空）；竖直移动仅梯子格 `ladder`；A*（四邻 + 梯子），代价：平地 1、梯子 1.5、经过火格/导电液格 +危险惩罚（可通行但昂贵，紧急时可能已知风险）；拓扑/火/液变化导致路径失效时重算（`pathRevision` 比对）。路径用格中心序列，移动为 60 Hz 连续位姿（匀速 ~1.5 m/s，梯子 0.8 m/s），到格中心再转下一段。**MVP-1 布局是单层地板 + 不需要梯子**（梯子结构先支持在 NavGrid 中，供后续布置）。

**工作与踉跄**：
- 到达目标 1 格内 → `working`；`progress += rate * dt / durationS`；`rate` 可按 1（MVP）。完成后执行效果（灭火、关阀、补管、合闸…）并重查条件 → `crewTaskDone`。
- 60 Hz：`|accelLocal.x| > STAGGER_ACCEL`（如 4 m/s²）或 `|omega|` 过大 → `staggerS = 0.4–0.9 s`，打断工作进度累积（进度保留），触发 `crewStagger`（表现：播 stagger 动画/滑动几像素）。这是"行进态实时微操"的物理来源，无特判。

**MVP-1 简化边界**：无技能/工具耐久/搬运链（灭火器、扳手视为随身）；无直接操控船员（只有高优先级派单）；不做精神崩溃。

---

## 5. 表现层契约（Render & UI）

### 5.1 画布与缩放
- 世界内部缓冲 `640×360`（`PX_PER_CELL=32`；12×4 车厢 = 384×128 px）。整数倍放大：找不超过视口的最大整数 `k`（720p→×2，1080p→×3），CSS `image-rendering: pixelated` 居中，剩余区域用同色系边框/留黑。
- 绘制用 `Canvas2D`（`imageSmoothingEnabled=false`）；每层使用独立离屏缓冲或直接按序 `drawImage`；HUD 用 DOM（像素字体 2× 整数倍字号、`transform` 定位），不重排世界画布。
- 交互坐标：`screenToCell(px, py)` 由整数缩放与相机偏移反算，落在世界缓冲像素格上。

### 5.2 渲染顺序（下 → 上）
1. 天空/昼夜渐变 + 远景层（远山系数 0.08、中景沙丘/枯树/路牌 0.25，整像素步进）
2. 路面/地形前景（剖面，按 Def 的材质地砖）
3. 车辆：支腿/车底阴影 → 车轮（按接触点与 `wheelSpinRad`）→ 悬挂连杆 → 车身外轮廓（整体绕质心/网格中心旋转 `theta`，后续可用 9 帧俯仰姿态替换任意旋转的像素糊）
4. 车厢剖面（随车身一起旋转）：结构背景墙/地板/窗/通风口 → 机器（按 `spriteKey` 或占位块 + 状态灯）→ 管道层（按 `PipeKind` 配色；阀门图标；热管按开/关/温度高亮）→ 导线层（电力粗线/信号细线；断路器开合）→ 液体/气体（格内液面高度、颜色；气体浓度雾）→ 船员（64×64 side2 精灵，`facing`、`activity` 帧；`stagger` 抖动）→ 散落物/压舱物 → 火焰/烟/蒸汽/水珠粒子
5. 天气覆盖（沙尘/雨/雪，纯表现）
6. 光照与调色：夜晚整体冷色乘算 + 车窗冷光；暖色叠加（舱灯、暖气片、火焰、短路电弧、车头灯锥形）；用调色 LUT/`globalCompositeOperation` 实现，不用模糊重采样（高分辨率光晕可接受，但像素主体保持硬边）
7. DOM HUD：左上时钟/模式/巡航；左下配重条+质心；右下地图/检查（阀/断路器按钮）；中央底部警报条；顶部教程气泡；结算卡。

### 5.3 插值与像素吸附
- `app/loop` 每帧：`alpha = acc / DT`。`render` 对 `vehicle.x/y/theta`、船员 `pos`、相机、视差偏移做 `lerp(prev, curr, alpha)`，**最终绘制坐标吸附整像素**（`Math.round`），保证像素不抖不糊。
- `prev` 姿态由 `SimHost` 在每步开始前存入 `viewState.prev`（属于表现缓存，不入档）。
- 液体/气体/机器/管道/火格直接读当前 tick 状态（格级跳变是像素游戏常态；液面高度在格内可做 `lerp` 平滑表现）。

### 5.4 FX 事件（`render/fx.ts` 消费 `TickReport.events`）
| 事件 | 表现 |
|---|---|
| `pipeLeakStarted` / `pipeBurst` | 对应格喷水粒子（整像素水滴，受重力抛物线，落到液面消失）、嘶声、屏幕轻震 |
| `shortCircuit` | 该格电弧闪烁（2–4 帧白/青锯齿像素）、焦糊音、亮度闪 |
| `fireStarted/fireSpread/fireOut` | 火格粒子（红橙黄三色 2–4 px 跳动）+ 烟上升到顶 + 热浪调色；火光动态叠加 |
| `breakerTripped` | 断路器图标翻下 + 舱内灯闪两下熄灭 + 警报条 |
| `crewStagger` | 船员精灵左右 1–2 px 抖动 + 冒出感叹号气泡 |
| `engineDerated` | 仪表降温色/引擎图标冒白汽 + 提示"引擎过热降额" |
| `modeChanged` | 支腿展开音/画面小震动；驻车时 HUD 切换 |
| `ballastMoved` | 灰尘粒子 + 车身压缩量立刻变化 |

粒子系统有一个固定大小的对象池（如 256 个），由 `fxRng` 驱动；**不进入 `WorldState`**，暂停时不更新（可 `alpha` 继续飘完，纯表现）。

### 5.5 调试叠加（dev only，按 F1–F8 切换）
物理矢量（质心、`gLocal` 箭头、各轴载荷与压缩条、接触点）｜热成像（节点温度上色 + 关键温度数字）｜管道（压力填充色、流向箭头、`distToSink`）｜电力（回路着色、掉电比例、短路格、跳闸积分）｜元素（液位/气体数字）｜AI（任务表、认领线、路径、状态机）｜时间（暂停/单步/0.25×/1×/2×/3×）｜状态转储（`save()` JSON 复制）。

---

## 6. 工程质量

### 6.1 脚本与门禁
`npm run dev` / `build` / `preview` / `typecheck`（`tsc --noEmit`）/ `test`（Vitest）/ `lint`（ESLint，含 `core` 禁止导入规则与 `no-restricted-globals`）/ `format`。

### 6.2 测试矩阵（全部无头，Vitest + Node）

| 类别 | 测试 | 断言要点 |
|---|---|---|
| 单位 | `vehicle/mass.test.ts` | 静态平衡：质心偏移 → 前后轴载荷比 = 几何反比（±2%）；后移 120 kg → 后压缩增加、前减少；`I` 与解析值一致；坡道静止无溜车（刹车/支腿） |
| 单位 | `vehicle/cruise.test.ts` | 阶跃目标速度 50 s 内收敛 ±0.3 m/s 无持续振荡；手动刹车优先；L 挡爬坡速度 > D 挡；过热 `derated` 时加速度下降 |
| 单位 | `conduits/pipe.test.ts` | 堵塞 → 压力上升 → 到时爆裂；关阀停供但边内余液继续漏；`integrity` 修复；质量守恒（含泄漏到元素格） |
| 单位 | `thermal/thermal.test.ts` | 两节点热平衡温度 = 加权平均；无散热路径的引擎节点升温到 `derateC`；成对限幅在极端 `dt` 下无过冲 |
| 单位 | `elements/liquid.test.ts` | 倾斜 `theta=0.2` 静置 → 液面沿车身系水平（格内左高右低）；加速 → 水向后聚；总质量守恒；向上溢出处理 |
| 单位 | `power/power.test.ts` | 分层掉电顺序；电池充放电守恒（含往返效率）；跳闸积分阈值；浸水 + 导线 → `faults`；断闸后故障消失 |
| 单位 | `crew/tasks.test.ts` | 紧急任务抢占普通任务；任务条件消失自动取消；`dedupeKey` 唯一；A* 最短路 & 不可达返回空；`claimedBy` 不变量 |
| 场景 | `scenarios/coldNight.test.ts` | 见《MVP_PLAN》第 5 节：完整剧本用脚本命令 + 断言（跳闸、灭火、修管、驻车成功）；另跑"玩家不干预"与"玩家先断闸"两条分支，结果符合调参预期 |
| 确定性 | `determinism.test.ts` | 同种子两次 1800 tick（含脚本命令）→ 状态哈希一致；存档 tick T → 读档续跑 T+K == 一口气跑 T+K；RNG 流互不干扰（在不同流多调一次不影响 `'fire'` 序列） |
| 架构 | `architecture.test.ts` | 静态扫描 `src/core/**` 无禁止 import/全局；`render` 不 import 系统/save/commands |
| 存档 | `save.test.ts` | 序列化→反序列化→`rebuildCaches`→再序列化逐字节相等；旧版本迁移 fixture |

**确定性哈希**：`debug/probes.ts` 提供 `hashWorld(world)`（对 `JSON.stringify` 做 FNV-1a 64 位或简单双 32 位哈希），排除派生缓存与事件队列；测试与回放面板共用。

### 6.3 不变量（dev 构建每 N tick 断言）
- 水/废液总质量守恒（管网 + 元素格 + 储罐 + 机器内）；燃料守恒（油箱 + 已燃烧差值）。
- 所有 `number` 有限（无 NaN/Infinity）；`powerRatio ∈ [0,1]`；`integrity/health ∈ [0,1]`；液位 ≤ 容量。
- `claimedBy ≠ 0` 的船员与其 `taskId` 双向一致；`dedupe` 表与 `tasks` 一致。
- 相位顺序符合调度表（`debug` 记录上一 tick 执行过的系统名）。

### 6.4 性能预算
- 单 tick 目标 < 1.5 ms（2020 年代中端笔记本单核），20% 余量；60 Hz 下 CPU 占用 < 10%。
- 热点顺序：热网络（~100 节点/边）> 液体 CA（48 格）> 管线 BFS（~60 边）> 物理（解析，便宜）> AI 5 Hz。全部规模极小，先直白实现、再按 profile 优化；避免无意义地逐 tick 新建对象（`rebuildCaches` 复用数组）。
- 渲染 < 4 ms @ 640×360（Canvas2D 足够）；DOM HUD 只在数值/警报变化时更新（`textContent` 缓存比较），不每帧重建。

### 6.5 存档
`SaveFile { format:'rv-save'; version; savedAtTick; defsHash; state: WorldState; meta:{ scenarioId, playtimeS, label } }`；`localStorage`（键 `rv.save.auto`/`rv.save.slotN`，JSON < 1 MB）。自动存档点：进入 `parked`、到达 POI、剧本结束；另留手动存档按钮。读档：版本迁移表 `migrate(save)` → 校验 `defsHash`（不一致警告但仍尝试）→ `rebuildCaches(world)` → 继续步进。`version` 与 `SAVE_VERSION` 同步维护。

---

## 7. 数据驱动内容清单（MVP-1 用到的 Defs）

| 类别 | 条目（MVP-1） | 关键字段示例 |
|---|---|---|
| 机器 | `engine`(2×2)、`fuelTank`、`waterTank`(2×1)、`wasteTank`、`battery`、`radiator`、`cabinHeater`、`pump`、`breaker`、`junctionBox`、`light`、`windTurbine`、`exhaustVent`(车外排口) | `size/massKg/power/thermal/tank/battery/breaker/fluidPorts/work` |
| 流体 | `water`(导电)、`waste`(导电)、`fuel`(仅管网/罐)、`exhaust`(下沉)、`smoke`(上升)、`steam`(预留) | `phase, conductive, buoyancy, densityKgPerL, colorKey, hazards` |
| 结构 | `empty`、`backwall`、`floor`、`ladder`、`door`、`window`、`hullVent` | `flammable, hullK_WPerK, walkable, climbable` |
| 地形/路面 | `asphalt`(μ=0.9)、`gravel`(0.75)、`sand`(0.55)、`mud`(0.45) | 摩擦系数、滚动阻力、剖面生成器（平/坡/颠簸/坑） |
| 交互规则 | `shortCircuit`、`waterVsFire`、`exhaustExposure`、`overheatIgnite`、`pipeShockDamage` | 触发条件参数、优先级、产物（热/气/火/事件） |
| 剧本 | `coldNightRun`（寒夜行车） | 初始布局、阀门/断路器初态、船员、压舱物、路线剖面、天气时间线、目标、提示脚本 |
| 船员 | `crewA`、`crewB`（姓名、速度、质量、需求参数） | 64×64 side2 精灵键（美术 pass 用） |

**定义校验**：`validateDefs(defs)` 在启动/测试时运行（手写校验函数即可，零依赖；或引入 zod 若需要）：尺寸在网格内、端口方向合法、ID 引用存在、数值范围与单位注释；`defsHash` 由稳定序列化（键排序）计算并写入存档与测试快照。

**剧本时间线（数据）**：`ScenarioDef { chunks: { atS: number; ambientC?: number; weather?: ...; edgeId?: string; tip?: string; objective?: ... }[] }`，Meta/World 相位按 `elapsedS` 读取；`coldNightRun` 不写任何"如果爆管则…"脚本——爆管、短路、跳闸、灭火全是系统涌现；剧本只负责环境（气温/天气/路线）与初始条件（旧接头低 `integrity`）。

---

## 8. 关键决策记录（ADR 摘要）

| 决策 | 备选 | 选择理由 |
|---|---|---|
| 类型化注册表 + 系统（ECS-lite） | 全量 ECS / 纯 OOP 场景树 | 实体量小；JSON 存档、回放、无头测试最省事；系统边界同样清晰 |
| 世界缓冲 640×360 + Canvas2D + DOM HUD | WebGL/Pixi/Phaser；直接高分辨率绘制 | 像素律最硬、零引擎依赖、易截图验收；side2 64 px 精灵 ×2 格恰好对齐；以后换渲染器不影响 core |
| 同线程驱动 SimHost（按 Worker 边界设计） | 一开始就上 Worker | 调试与测试简单；接口（Command/Event/Save 可克隆）已为迁移留路 |
| 横版 1D 路面剖面 + `(x,y,θ)` 刚体 | 2D 平面自由驾驶 + 转向 | 反精分操作：自动沿路；物理复杂度全花在悬挂/俯仰/配重这个可见维度 |
| 管线：连续流 + 填充率压力 + 完整性 | ONI 式 1 kg 包在边里逐格走 | 压力/堵塞/爆管/小孔泄漏能连续涌现；代码量仍很小（BFS + 推流） |
| 热管走 ThermalEdge，不传质 | 与水管共用流体包 | 工程更简；阀门交互语义一致；热管"过载"留待 MVP-2 如需 |
| 电力：回路平衡 + 分层掉电比例 `ratio` | 解电压/潮流；或纯开关跳闸 | 玩家能理解"掉电 → 变慢/变暗"；短路用故障功率 + 跳闸积分表达 |
| 液体：格级势差 CA（含 `gLocal`） | 粒子元胞 / 预结算水路 | 48 格极小；倾斜/加速"晃水"自然涌现；淹没电路、地板找平皆可直接读出 |
| 热：成对限幅交换 + 显式 `qInW` | 迭代隐式求解 | 10 Hz 下稳定、守恒、几十行；对阈值玩法足够精确 |
| 船员 AI：优先级分层 + 层内效用 + 状态重查任务 | 纯行为树 / GOAP/HTN | 紧急抢占明确、实现短、可测试；"任务由状态导出"天然防卡死 |
| 阀门做管道内联件，不占格 | 阀门占 1×1 机器格 | 48 格很贵；内联阀让"管线 + 逻辑"更纯粹；点击命中由管线层放大的图标解决 |
| 状态只存 JSON 友好结构 | 直接存类型化数组 | 存档/重放/测试零摩擦；派生缓存读档重建 |
| 配重的玩家抓手：MVP-1 搬压舱物 + 营地灌水 | 等 MVP-2 完整建造 | 不动大工程就能让"配重 → 悬挂"可玩、可验证 |

---

## 9. 风险与对策

| 风险 | 现象 | 对策 |
|---|---|---|
| 悬挂-接触抖动/发散 | 60 Hz 弹簧过硬、车轮穿地、车身抖 | 半隐式欧拉 + `PHYS_SUBSTEPS` 可调 + 力 clamp + ζ 设计；M1 单测锁死静态平衡与阶跃收敛；驻车用运动学锁定而非超大刚度 |
| 液体/管网振荡或质量泄漏 | 水在两格间永动、总量漂移 | 每格转出上限 + 死区 + 固定遍历顺序；守恒不变量测试；左右交替扫描 |
| 涌现太惩罚，玩家看不懂因果 | 一个漏水瞬间烧光 | 断路器（自动跳闸）作为兜底；所有危险有前兆警报（压力/温度/焦糊味图标、警报条）；调参旋钮集中 Defs；事件→警报文案映射 |
| 循环依赖 / 代数环 | 供电↔产热↔发电互相追 | 相位表 + "执行器下一 tick 生效 + 可用量/实际取用分离"；不引入新的跨相位直读 |
| AI 卡死/来回走 | 任务目标变了还在原地 | 任务由状态导出 + 5 Hz 对账 + 路径失效重算 + 认领双向一致不变量；专门测试（目标被毁/不可达/被玩家抢先完成） |
| 范围膨胀 | 建造编辑器/逻辑门拖垮进度 | M0–M5 锁死 P0 清单；所有 P1 功能只留数据结构不写 UI；砍单顺序写进 MVP_PLAN |
| 帧率/CPU | 20 Hz 网络 + 60 Hz 物理叠加 | 规模预算与 profile 门槛；必要时 Worker 化；避免每 tick 分配 |
| 像素美术拖期 | 精细精灵未就绪影响验收 | 占位块渲染 + `spriteKey` 接入位；M0–M5 用色板化几何占位验收；美术锚定 pass 独立推进 |
| 确定性被破坏 | 读档后任务/火势不同 | 禁止 `Math.random`/时间/Map 序做数值累积；命名 RNG 流；确定性与续跑测试进 CI |
