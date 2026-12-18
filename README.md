# RV 生存 · 寒夜行车（MVP-1 垂直切片）

2D 横版剖面视角的「移动房车 · 物理自动化 · 生存」网页游戏。Vite + TypeScript，无后端、无游戏引擎依赖，模拟 60 Hz 确定性步进，画面为 640×360 自绘像素缓冲（整数倍放大）+ DOM HUD。一局约 2.5 分钟：有出发页、三星目标和本地最佳纪录。

- **一句话玩法**：开着单节房车夜闯寒潮 —— 用 `V_rad / V_cab` 两个热管阀把引擎废热在「保引擎」与「暖驾驶室」之间调来调去；旧水管在碎石颠簸段爆裂，积水沿倾斜地板流向低位接线盒 → 短路 → 起火 → 船员 AI 按优先级断闸、关阀、灭火、补管、擦干地板、复位；一路盯着配重/质心/轴荷/压缩怎么随载荷变化；最后驶入芦湾营地、刹停、放支腿驻车、抽水加满水箱看 180 kg 压到车尾。
- **三星目标**：通关 ★ + 零起火 ★ + 引擎零降额 ★。全程开 `V_cab` 保住引擎可拿 2★「老司机」；在爆管瞬间抢先关 `V_water`（或按 `K` 断闸）掐断短路链，才能拿到 3★「公路之王」。
- **画面**：用 [pixelcore](https://github.com/xikhar/pixelcore) 引擎**纯代码烤制**的高密度像素剖面（没有调用任何图片生成模型）—— 黄昏 / 寒夜两套 640×360 沙漠公路远景（Bayer 抖动天空、雪峰、台地、绿洲营地暖灯、星月）；完整剖面房车（奶油色圆角车壳、车顶行李 / 独轮车胎纹 / 太阳能板 / 空调、木墙车厢、吊灯与灯串、挂画 / 挂钟 / 书架 / 照片墙 / 基里姆地毯、真实 2D 光照与遮蔽）、CC0 侧视 chibi 船员 4 帧行走动画（来自 pixel-barista 的 `nb3-pixel-character-craft` 示范作品）、动态公路（车道虚线、反光桩、电线杆与垂弧电线、仙人掌 / 灌木 / 岩石、营地路牌）、前景草丛 / 雪堤、移动星点 / 流星 / 飞鸟 / 雪花 / 车灯 / 尾气 / 雪雾、点击提示环与事件大字；靛紫 + 铜金 DOM HUD、SVG 像素图标与悬浮式开始页。
- **pixelcore 美术工作流**：美术源脚本在 [`tools/art/`](tools/art/)（`env_plate.js` 远景 + `rv_plate.js` 房车剖面），全部由 `paintSurface` / 形状 / 材质 / 光照算子组成；烤制步骤见 [`tools/art/README.md`](tools/art/README.md)。生成后的 PNG 已随仓库提交，运行游戏不需要 Python 或额外依赖。
- 设计基线文档：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/MVP_PLAN.md`](docs/MVP_PLAN.md) · 实现偏差清单：[`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md)

| 出发页（开始界面） | 黄昏出发 · 新像素剖面 |
| --- | --- |
| ![start](docs/screenshots/01-start.png) | ![dusk](docs/screenshots/06-dusk.png) |
| **寒夜巡航（V_cab 暖舱）** | **短路起火 · 船员抢修** |
| ![cold night](docs/screenshots/02-coldnight.png) | ![crisis](docs/screenshots/03-crisis.png) |
| **三星结算卡** | **抽水加满：配重后移（1080p ×3 整数倍）** |
| ![summary](docs/screenshots/04-summary.png) | ![pumped](docs/screenshots/05-pumped-1080p.png) |

## 快速开始

```bash
npm install
npm run dev        # http://127.0.0.1:5173 实时游玩
npm run build      # tsc --noEmit + vite build → dist/
npm run preview    # 预览构建产物
npm test           # Vitest：41 个无头模拟/场景/确定性/存档/架构测试
npm run bench      # 无头吞吐基准
```

要求：Node ≥ 20（本项目在 Node 26 下开发）。`npm run dev` 后请用 **1280×720 或更大的桌面窗口** 打开（按 640×360 基准整数倍放大：720p→×2，1080p→×3；更小窗口会退到 ×1）。

## 操作

| 输入 | 作用 |
| --- | --- |
| 点击「出发！」 / `Enter` / `Space` | 在出发页开始一局（出发页会显示最佳纪录；有存档时可「读取存档」） |
| `↑ / ↓`（或 `W / S`） | 巡航目标速度 −/+ 1 m/s（5–16 m/s；巡航关着时会先尝试开启） |
| `空格`（按住） | 刹车（终点前会自动驾驶刹停并自动退出巡航） |
| `G` | D / L 挡切换（L 挡低速轮端力更大，起步/爬坡更有劲） |
| `1` / `2` / `3` | 净水阀 `V_water` / 暖风阀 `V_cab` / 散热阀 `V_rad`（也可以直接点车上的阀） |
| `K` | 主断路器：合闸 ↔ 断开 ↔ 跳闸后复位（同样可点面板或车上的 K） |
| `Q` / 点击火苗 | 手持灭火器：对一处明火喷出干粉（1.6 s 冷却，2 喷灭一处；底部操作台有「灭火器」按钮与冷却显示）。起火后点车厢里的火苗同样触发 |
| `J` | 展开支腿驻车（需已刹停，车速 < 2 km/h）/ 驻车后再按收回 |
| `F` | 在营地驻车后抽水加满净水箱（+180 kg 于车尾） |
| `P` / 界面 `1× 2× 3×` | 暂停 / 时间倍率（倍率只在外层循环，模拟内核永远 60 Hz 固定步长） |
| `Tab` / `Esc` | 打开或关闭结算卡 / 关闭弹层、取消已选压舱物 |
| `H`（或 `/`） | 帮助面板（打开时自动暂停） |
| 鼠标悬停 | 车上的阀、断路器、压舱桶、机器都有提示气泡 |
| 鼠标点击 | 点阀/断路器直接操作；驻车后点压舱桶 → 再点虚线圈出的空地板格搬移 100 kg 压舱物 |
| `F1` / `F2` | 开发：调试数值浮层 / 热成像叠加 |

底部操作台里所有功能也都有可点击按钮（巡航开关、调速 ±、灭火器、存档 / 读档 / 重开）；目标条会实时显示三星进度（零起火 / 引擎零降额）；爆管漏水或起火时顶部提示条会变成红框紧急指引。

## 这一版跑通了什么（MVP-1 对照）

| 模块 | 状态 | 说明 |
|---|---|---|
| 模拟内核 | ✅ | 60 Hz 固定步长 + 多速率调度（60 / 20 / 10 / 5 Hz）；`Command` 队列 + `DomainEvent`；命名 RNG 流；`core` 禁止 DOM/墙钟/`Math.random`（架构测试强制）；同种子同指令世界哈希一致；存档读档续跑逐字节一致 |
| 载具物理与配重 | ✅ | `(x,y,θ)` 刚体 + 前后弹簧-阻尼 + 1D 剖面接触/摩擦/坡道/阻力/俯仰；巡航 PID、手动刹车覆盖、D/L/R/N 挡、支腿展开与运动学锁定；质量聚合（模块+罐内液体+燃油+地板积水+船员+压舱物）→ 总重/质心/惯量/前后轴荷/压缩/trim；驻车搬压舱物；HUD 配重条 + 质心轨道 |
| 网格与机器 | ✅ | 12×4 四层数据（结构 / 机器 / 管道×4 种掩码 / 导线×2 种掩码）；12 种机器（引擎、油箱、电池、散热器、暖风换热器、净水箱、废水箱、水泵、主断路器、接线盒、车灯、水龙头） |
| 电力 | ✅ | 导线并查集分量（断路器断开/跳闸时切断所在节点）；轴带 + 风轮机 + 轮端回收；分层掉电 `powerRatio`（泵 1 > 暖风风扇 2 > 灯 3）；电池充放电与效率；短路检测、故障功率、电池急放、断路器和跳闸积分 |
| 管道与液体 | ✅ | 净水管网：填充推进流 + BFS 到汇距离场；填充率压力 + 死堵超压（关阀有泄压保护）；完整性/爆裂/喷漏/补管；三阀内联；元素格液体 CA（20 L/格、势差 + `gLocal` 有效重力）—— 倾斜/加速自然“晃水”，泄漏注入并沿地板铺开 |
| 热力 | ✅ | 48 格热节点 + 环境 + 引擎/散热器/暖风节点；邻接导热、外壳散热、热管（带阀）、散热器（随车速的有效导热）、暖风器→格；成对限幅交换守恒稳定；引擎热源（怠速 + 机械功率 + 轴带负载）；过热预警 / 106°C 降额限扭（回差 5°C） |
| 故障链 | ✅ | 颠簸冲击损伤低完整度管件（旧接头 0.30 起步）→ 爆裂 → 漏 → 地板积水 → 接线盒 ≥2 L 且回路带电 → 短路 → 故障 3.7 kW 注入接线盒热节点 → 0.45 s 后引燃 → 跳闸（约 0.9 s）→ 火势燃料/蔓延/浸水格不蔓延/烧损设备/熄灭 |
| 船员 AI | ✅ | 阿禾 / 老周：饥饿、体温、体力、士气、健康；状态派发任务 + 5 Hz 对账自动取消；优先级 0 灭火 / 1 关阀·断闸 / 2 补管·擦干·复位 / 3 吃饭·取暖 / 4 待命；紧急抢占 + 反应延迟；A* 寻路；灭火/关阀/补管/擦干/复位/吃/取暖效果；颠簸踉跄打断作业 |
| 双态循环与 UI | ✅ | 出发页（开始/读档/规则速览/最佳纪录，悬浮在实时场景上）；行进（定速巡航 + 终点自动刹停）↔ 驻车（支腿锁定）；玩家手持灭火器（点火车 / Q，冷却与 HUD 按钮）；营地抽水（+190 kg 到额定 240 kg）；结算卡（三星评级 + 称号 + 统计 + 抽水按钮）；目标条与实时三星 chips（零起火 / 引擎零降额）；危险紧急提示条；最佳纪录写入 localStorage；行动日志警报条、教程气泡、工具提示、帮助；localStorage 自动/手动存档与读档、重开；暂停/1×/2×/3× |
| 表现 | ✅（pixelcore 代码绘制美术） | 640×360 Canvas2D + pixelcore 烤制的光照像素画底板（`src/render/assets/`）：黄昏 / 寒夜 640×360 远景交叉淡入、剖面房车（车壳 + 木墙车厢 + 家具装饰，真实 2D 光照、接触遮蔽、调色板量化与 Bayer 抖动）、CC0 32 色侧视 chibi 4 帧行走的 阿禾 / 老周、按真实路面坡度滚动的沥青路带 / 虚线 / 反光桩 / 电线杆弧线 / 仙人掌 / 灌木 / 岩石 / 路牌 / 草丛 / 雪堤、飘雪 / 轮胎尘雪雾 / 车灯锥形光束 / 尾灯 / 车顶雪帽与冰凌 / 旋转涡轮；热管/水管/导线动画、火舌/电弧/水花/蒸汽/热浪、震屏、事件大字与危险脉冲提示环；DOM HUD 靛紫+铜金像素面板、SVG 像素图标、羊皮纸三星结算卡 |
| 体积/性能 | ✅ | 生产构建 JS ≈ 191 kB（gzip ≈ 70 kB）+ CSS ≈ 29 kB（gzip ≈ 7 kB）+ 美术底板 PNG ≈ 240 kB；无头模拟 ≈ **0.011 ms/tick**（≈ 91k tick/s）；无头 Chromium 中 1× 实时 rAF ≈ 60 fps |

**尚未实现（MVP-2 / P1 方向，见 `docs/MVP_PLAN.md`）**：驻车建造编辑 UI（`src/core/build.ts` 的放置/拆除/移动、热力拓扑重连、导线与水管边编辑命令及 7 项单测已落地，尚未接入界面）、逻辑信号层实装（恒温器/逻辑门/自动阀）、废气 gas 通道与排口、颗粒物堆积、蒸馏器与完整水循环、散落物惯性、岔路/多 POI/酸雨沙尘暴、船员技能/搬运链/直接操控、移动端触控、音频资产（目前只有 WebAudio 合成提示音）。

## 部署（GitHub Pages）

- **在线试玩**：<https://0x5457.github.io/rv-survival/>
- **公开仓库**：<https://github.com/0x5457/rv-survival>（public）
- 早期「私有源码 + 公开产物」两仓库方案使用的 `rv-survival-pages` 已废弃（内容已清空并归档，不再对外提供页面）。

GitHub Free 的私有仓库不能开启 Pages，因此仓库已改为 public，并在源码仓库上直接启用 Pages（Build type: GitHub Actions）：

1. 每次 push 到 `master`（或手动 `workflow_dispatch`）触发 `.github/workflows/deploy-pages.yml`：`npm ci` → `npm test` → `npm run build`。
2. 工作流用官方 `actions/configure-pages@v5` + `actions/upload-pages-artifact@v3` 上传 `dist/`，再由 `actions/deploy-pages@v4` 发布到 GitHub Pages。
3. `vite.config.ts` 的 `base: './'` 让相对资源路径直接适配项目页子路径 `/rv-survival/`。
4. 旧的部署密钥/产物推送流程已删除，仓库内不含任何密钥。

## 工程结构

```
rv/
├─ index.html · package.json · tsconfig.json · vite.config.ts
├─ docs/                       # ARCHITECTURE.md / MVP_PLAN.md / IMPLEMENTATION.md / screenshots/
├─ src/
│  ├─ core/                    # 纯 TS 模拟内核（0 DOM、确定性、可无头）
│  │  ├─ constants.ts · tuning.ts · types.ts · types-enums.ts · data.ts · data-types.ts
│  │  ├─ init.ts               # coldNightRun 世界构建（布局/管网/电路/热网/船员/剧本）
│  │  ├─ sim.ts                # SimHost · 多速率调度 · applyCommand
│  │  ├─ build.ts              # 驻车建造/编辑核心（模块放置/拆除/移动/热力拓扑重连/导线水管边编辑，UI 待接入）
│  │  ├─ context.ts · rng.ts · grid-utils.ts · data.ts
│  │  ├─ selectors.ts          # 给 render/ui 的只读查询
│  │  ├─ debug.ts              # hashWorld / 守恒库存 / 不变量
│  │  ├─ save/save.ts          # SaveFile 序列化、迁移、读档重建
│  │  └─ systems/              # physics · conduits · power · elements · thermal · hazards · crew · nav · world · terrain
│  ├─ render/art.ts            # 调色板/像素基元/辅助绘制
│  ├─ render/actors.ts         # 机器绘制、chibi 船员行走表与任务气泡
│  ├─ render/assets.ts         # 加载 pixelcore 烤制底板与 CC0 船员精灵
│  ├─ render/assets/*.png      # env_dusk / env_night / rv_plate / crew_he / crew_zhou
│  ├─ render/renderer.ts       # 只读 Canvas2D 像素渲染 + 远景/公路/前景/粒子/光照/命中区/事件提示
│  ├─ ui/hud.ts · ui/style.css # DOM HUD（面板、警报、工具提示、出发页、三星结算卡、帮助）
│  ├─ app/main.ts · app/audio.ts  # 宿主：rAF 固定步长累加器、输入、最佳纪录、存档、音效
├─ tests/                      # Vitest：architecture / physics / conduits-power / thermal / crew-scenario / determinism-save / build
├─ tools/art/                  # pixelcore 底板源码（env_plate.js / rv_plate.js / README）
└─ tools/                      # probe.ts（遥测）· thermal-probe.ts · early.ts（分支时间线）· bench.ts · qa.mjs（浏览器端到端）· shot.mjs（截图）
```

**依赖方向**：`app → core ← render/ui`。`tests/architecture.test.ts` 会静态扫描 `src/core/**`：不得 import `render/ui/app/content`，不得出现 `document`/`window`/`Date`/`Math.random`/`requestAnimationFrame`/`performance.now`/`setTimeout`；`render/**` 不得 import `core/sim|save|systems|init`。

**渲染/模拟解耦**：`app/main.ts` 每步前 `renderer.capturePrev(world)`，`renderer.render(world, options)` 只读 `WorldState` + 插值 alpha；点击只通过 `Command` 进入模拟；`TickReport.events` 分发给 `renderer.pushEvents`（粒子/震动）与 `hud.onEvents`（警报/提示）及音效。表现层缓存的粒子/雪/震屏不进存档。

## 验收与测试

```bash
npm test                          # 42/42 通过（约 2 s）
npm run bench                     # 模拟吞吐
# 浏览器端到端（59 项断言）：需要先 build 并启动 preview，再运行 QA 脚本
npm run build
npm run preview -- --host 127.0.0.1 --port 4321 --strictPort   # 另开一个终端
RV_URL=http://127.0.0.1:4321/ npm run qa
RV_URL=http://127.0.0.1:4321/ npm run shot -- cold   # 生成寒夜/爆裂/短路/起火/抢修/恢复截图
```

- `tools/qa.mjs` / `tools/shot.mjs` 用 `puppeteer-core` 驱动本机 `/usr/sbin/chromium`（路径写在脚本顶部；无 GPU 的 headless 环境可跑）。QA 覆盖：出发页显示且开局暂停 → 点击「出发！」启动、真实键盘输入（↑↓/G/空格/P/1/2/3/K/J/Q/帮助）、暂停不出 tick、暂停时下指令仍生效、快进到碎石颠簸段走完整故障链、按 `Q` 喷灭火器（冷却 + 警报）并确认 AI 收场、画布悬停提示与点击阀门、终点自动刹停 → `J` 驻车 → 结算卡（2★ 老司机 + 最佳纪录写入 localStorage）→ 抽水加满 → 后轴载荷/质心变化、画布点击搬压舱物、结算卡开关、存/读档一致性、重开清场、1× 实时 60 fps、1920×1080 整数倍缩放布局。
- 无头模拟测试覆盖：
  - `physics.test.ts`：静态平衡（轴荷和 ≈ M·g、杠杆律）；驻车搬压舱物 → 质心/trim/轴荷/压缩变化；巡航 30–39 s 收敛 ±0.5 m/s；手动刹车优先；L 挡坡道起步强于 D 挡；支腿锁定/拒绝行进中展开/仅驻车可搬物/释放；阀门命令。
  - `conduits-power.test.ts`：管网充压守恒；堵死水龙头 → 超压爆裂喷入 (6,0)；关 `V_water` 后残液漏完即止（≤ 2.55 kg）；补管；液体 CA 水平摊平 / 倾角向后聚 / 质量守恒；电池巡航充电；发动机熄火 + 亏电 → 分层掉电为 0；断 K 生活回路断电但母线仍充电；接线盒浸水 → 短路 → 升温 → 起火 → 跳闸 → 电池掉电；断闸后死回路浸水不短路不起火。
  - `thermal.test.ts`：T1–T4 验收（压缩时间线，45 s 起操作）：被动（只开 V_rad）引擎峰值 <86°C 不降额但驾驶室冷、船员体温下滑；两阀都开引擎峰值 <78°C 且 90 s 舱温 >12.4°C、船员体温稳住在 36.3°C 以上；只关 V_rad 偷热 → 45–102 s 内降额且舱温快升；两阀都关 → 45–100 s 内降额。
  - `crew-scenario.test.ts`：无干预完整链条 & 任务顺序（灭火 → 关阀 → 补管 → 擦干 → 复位）与恢复后状态（爆裂发生在 85–130 s 颠簸段）；在爆裂瞬间关 `V_water` → 无短路无火无跳闸且最大积水 <2 L；在爆裂瞬间断 `K` → 无短路无火、AI 仍关阀补管，玩家合闸后灯恢复；玩家手持灭火器 `sprayFire` → 立刻削减火势、1.6 s 冷却内二次喷射被拒绝、冷却后自动瞄准再喷；好玩家通关：V_cab 开 → 175 s 内抵达自动刹停（不降额）→ 驻车成功结算 → 2★ 老司机（起火过、零降额）→ 抽水 240 kg → 后轴增载 >800 N、质心后移 >0.1 m；主动玩家爆管瞬间关 `V_water` → 零起火零降额 → 3★ 公路之王。
  - `build.test.ts`：驻车建造/编辑核心（模块放置/拆除/移动、热力拓扑重连、导线与水管边编辑、占用与越界校验）。
  - `determinism-save.test.ts`：同种子同指令哈希一致 / 不同指令分叉；存档续跑 == 连续跑；存档往返字节一致；损坏/过新存档报错；RNG 命名流互不干扰。

关键数值与阈值见 `src/core/tuning.ts`，设计偏差与调参后的真实数值见 `docs/IMPLEMENTATION.md`。
