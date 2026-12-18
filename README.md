# RV 生存 · 寒夜行车（MVP-1 垂直切片）

2D 横版剖面视角的「移动房车 · 物理自动化 · 生存」网页游戏。Vite + TypeScript，无后端、无游戏引擎依赖，模拟 60 Hz 确定性步进，画面为 640×360 自绘像素缓冲（整数倍放大）+ DOM HUD。

- **一句话玩法**：开着单节房车夜闯寒潮 —— 用 `V_rad / V_cab` 两个热管阀把引擎废热在「保引擎」与「暖驾驶室」之间调来调去；旧水管在碎石颠簸段爆裂，积水沿倾斜地板流向低位接线盒 → 短路 → 起火 → 船员 AI 按优先级断闸、关阀、灭火、补管、擦干地板、复位；一路盯着配重/质心/轴荷/压缩怎么随载荷变化；最后驶入芦湾营地、刹停、放支腿驻车、抽水加满水箱看 180 kg 压到车尾。
- 设计基线文档：[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/MVP_PLAN.md`](docs/MVP_PLAN.md) · 实现偏差清单：[`docs/IMPLEMENTATION.md`](docs/IMPLEMENTATION.md)

| 黄昏出发 | 寒夜巡航（V_cab 暖舱） |
| --- | --- |
| ![start](docs/screenshots/01-start.png) | ![cold night](docs/screenshots/02-coldnight.png) |
| **短路起火 · 船员抢修** | **驻车结算卡** |
| ![crisis](docs/screenshots/03-crisis.png) | ![summary](docs/screenshots/04-summary.png) |
| **抽水加满：配重后移（1080p ×3 整数倍）** | |
| ![pumped](docs/screenshots/05-pumped-1080p.png) | |

## 快速开始

```bash
npm install
npm run dev        # http://127.0.0.1:5173 实时游玩
npm run build      # tsc --noEmit + vite build → dist/
npm run preview    # 预览构建产物
npm test           # Vitest：33 个无头模拟/场景/确定性/存档/架构测试
npm run bench      # 无头吞吐基准
```

要求：Node ≥ 20（本项目在 Node 26 下开发）。`npm run dev` 后请用 **1280×720 或更大的桌面窗口** 打开（按 640×360 基准整数倍放大：720p→×2，1080p→×3；更小窗口会退到 ×1）。

## 操作

| 输入 | 作用 |
| --- | --- |
| `↑ / ↓`（或 `W / S`） | 巡航目标速度 −/+ 1 m/s（5–16 m/s；巡航关着时会先尝试开启） |
| `空格`（按住） | 刹车（终点前会自动驾驶刹停并自动退出巡航） |
| `G` | D / L 挡切换（L 挡低速轮端力更大，起步/爬坡更有劲） |
| `1` / `2` / `3` | 净水阀 `V_water` / 暖风阀 `V_cab` / 散热阀 `V_rad`（也可以直接点车上的阀） |
| `K` | 主断路器：合闸 ↔ 断开 ↔ 跳闸后复位（同样可点面板或车上的 K） |
| `J` | 展开支腿驻车（需已刹停，车速 < 2 km/h）/ 驻车后再按收回 |
| `F` | 在营地驻车后抽水加满净水箱（+180 kg 于车尾） |
| `P` / 界面 `1× 2× 3×` | 暂停 / 时间倍率（倍率只在外层循环，模拟内核永远 60 Hz 固定步长） |
| `Tab` / `Esc` | 打开或关闭结算卡 / 关闭弹层、取消已选压舱物 |
| `H`（或 `/`） | 帮助面板（打开时自动暂停） |
| 鼠标悬停 | 车上的阀、断路器、压舱桶、机器都有提示气泡 |
| 鼠标点击 | 点阀/断路器直接操作；驻车后点压舱桶 → 再点虚线圈出的空地板格搬移 100 kg 压舱物 |
| `F1` / `F2` | 开发：调试数值浮层 / 热成像叠加 |

界面右下操作台里所有功能也都有可点击按钮（巡航开关、调速 ±、存档 / 读档 / 重开）。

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
| 双态循环与 UI | ✅ | 行进（定速巡航 + 终点自动刹停）↔ 驻车（支腿锁定）；营地抽水（+190 kg 到额定 240 kg）；结算卡（含抽水按钮）；行动日志警报条、教程气泡、目标 chips、工具提示、帮助；localStorage 自动/手动存档与读档、重开；暂停/1×/2×/3× |
| 表现 | ✅（占位精修级） | 640×360 Canvas2D：黄昏→寒夜渐变天空/星/月/落日、远山与台地视差、剖面道路与路桩/里程牌、车身与驾驶室、四层管线示意（动画流动虚线与热管、带电导线）、液体格与波浪、程序化 chibi 船员与任务气泡、火舌/电弧/水花/烟/雪粒子、夜色调 + 车灯/舱灯/暖风/火/电弧暖光、屏幕震动；DOM HUD 像素面板 |
| 体积/性能 | ✅ | 生产构建 JS ≈ 126 kB（gzip ≈ 50 kB）+ CSS ≈ 12 kB；无头模拟 ≈ **0.011 ms/tick**（≈ 90k tick/s）；无头 Chromium 中 1× 实时 rAF ≈ 60 fps |

**尚未实现（MVP-2 / P1 方向，见 `docs/MVP_PLAN.md`）**：驻车建造编辑（铺管/布线/放机器）、逻辑信号层实装（恒温器/逻辑门/自动阀）、废气 gas 通道与排口、颗粒物堆积、蒸馏器与完整水循环、散落物惯性、岔路/多 POI/酸雨沙尘暴、船员技能/搬运链/直接操控、移动端触控、音频资产（目前只有 WebAudio 合成提示音）。

## 部署（GitHub Pages）

- **在线试玩**：<https://0x5457.github.io/rv-survival-pages/>
- **私有源码仓库**：<https://github.com/0x5457/rv-survival>（private）
- **产物仓库**：<https://github.com/0x5457/rv-survival-pages>（public，只放 `dist/` 构建产物）

GitHub Free 计划的**私有仓库不能直接开启 Pages**（REST API 会返回 422 `Your current plan does not support GitHub Pages for this repository.`），因此采用「私有源码 + 公开产物」的两仓库方案：

1. 每次 push 到 `master`（或手动触发）时，私有仓库的 Actions 工作流 `.github/workflows/deploy-pages.yml` 运行：`npm ci` → `npm test`（40 项无头测试）→ `npm run build`。
2. 通过 `peaceiris/actions-gh-pages@v4` 用 **专用 ed25519 部署密钥**（仓库 secret `PAGES_DEPLOY_KEY`；对应 deploy key 仅对 `rv-survival-pages` 有 write 权限）把 `dist/` 推到公开产物仓库的 `main` 分支（每次强制孤儿提交，保持产物干净）。
3. 公开产物仓库启用 Pages（legacy branch build，源为 `main` + `.nojekyll`），对外地址即 <https://0x5457.github.io/rv-survival-pages/>。Vite `base: './'` 使用相对资源路径，天然适配项目页子路径。

> 注意：Pages 站点本身是公开可访问的，访问者拿到的打包 JS 即完整游戏逻辑；私有仓库与产物仓库里都不含任何密钥（部署私钥只存在私有仓库的 Actions Secret 中，本地生成文件已删除）。
> 如果以后升级到 GitHub Pro/Team，可以改回单仓库 Pages（`actions/deploy-pages`）并删除 `rv-survival-pages` 仓库；或者把 `rv-survival` 直接改为 public 并启用它的 Pages。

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
│  │  ├─ context.ts · rng.ts · grid-utils.ts · data.ts
│  │  ├─ selectors.ts          # 给 render/ui 的只读查询
│  │  ├─ debug.ts              # hashWorld / 守恒库存 / 不变量
│  │  ├─ save/save.ts          # SaveFile 序列化、迁移、读档重建
│  │  └─ systems/              # physics · conduits · power · elements · thermal · hazards · crew · nav · world · terrain
│  ├─ render/renderer.ts       # 只读 Canvas2D 像素渲染 + 粒子/光照/命中区
│  ├─ ui/hud.ts · ui/style.css # DOM HUD（面板、警报、工具提示、结算卡、帮助）
│  ├─ app/main.ts · app/audio.ts  # 宿主：rAF 固定步长累加器、输入、存档、音效
├─ tests/                      # Vitest：architecture / physics / conduits-power / thermal / crew-scenario / determinism-save
└─ tools/                      # probe.ts（遥测）· thermal-probe.ts · early.ts（分支时间线）· bench.ts · qa.mjs（浏览器端到端）· shot.mjs（截图）
```

**依赖方向**：`app → core ← render/ui`。`tests/architecture.test.ts` 会静态扫描 `src/core/**`：不得 import `render/ui/app/content`，不得出现 `document`/`window`/`Date`/`Math.random`/`requestAnimationFrame`/`performance.now`/`setTimeout`；`render/**` 不得 import `core/sim|save|systems|init`。

**渲染/模拟解耦**：`app/main.ts` 每步前 `renderer.capturePrev(world)`，`renderer.render(world, options)` 只读 `WorldState` + 插值 alpha；点击只通过 `Command` 进入模拟；`TickReport.events` 分发给 `renderer.pushEvents`（粒子/震动）与 `hud.onEvents`（警报/提示）及音效。表现层缓存的粒子/雪/震屏不进存档。

## 验收与测试

```bash
npm test                          # 33/33 通过（约 2 s）
npm run bench                     # 模拟吞吐
# 浏览器端到端（54 项断言）：需要先 build 并启动 preview，再运行 QA 脚本
npm run build
npm run preview -- --host 127.0.0.1 --port 4321 --strictPort   # 另开一个终端
RV_URL=http://127.0.0.1:4321/ npm run qa
RV_URL=http://127.0.0.1:4321/ npm run shot -- cold   # 生成寒夜/爆裂/短路/起火/抢修/恢复截图
```

- `tools/qa.mjs` / `tools/shot.mjs` 用 `puppeteer-core` 驱动本机 `/usr/sbin/chromium`（路径写在脚本顶部；无 GPU 的 headless 环境可跑）。QA 覆盖：真实键盘输入（↑↓/G/空格/P/1/2/3/K/J/帮助）、暂停不出 tick、暂停时下指令仍生效、刷新 150 s 后走完整故障链并确认 AI 收场、画布悬停提示与点击阀门、终点自动刹停 → `J` 驻车 → 结算卡 → 抽水加满 → 后轴载荷/质心变化、画布点击搬压舱物、结算卡开关、存/读档一致性、重开清场、1× 实时 60 fps、1920×1080 整数倍缩放布局。
- 无头模拟测试覆盖：
  - `physics.test.ts`：静态平衡（轴荷和 ≈ M·g、杠杆律）；驻车搬压舱物 → 质心/trim/轴荷/压缩变化；巡航 50 s 收敛 ±0.5 m/s；手动刹车优先；L 挡坡道起步强于 D 挡；支腿锁定/拒绝行进中展开/仅驻车可搬物/释放；阀门命令。
  - `conduits-power.test.ts`：管网充压守恒；堵死水龙头 → 超压爆裂喷入 (6,0)；关 `V_water` 后残液漏完即止（≤ 2.55 kg）；补管；液体 CA 水平摊平 / 倾角向后聚 / 质量守恒；电池巡航充电；发动机熄火 + 亏电 → 分层掉电为 0；断 K 生活回路断电但母线仍充电；接线盒浸水 → 短路 → 升温 → 起火 → 跳闸 → 电池掉电；断闸后死回路浸水不短路不起火。
  - `thermal.test.ts`：T1–T4 验收（被动不降额但驾驶室冷；开 V_cab 两阀都开引擎 <100°C 且舱温 15°C+；关 V_rad 偷热 60 s 内降额且舱温快速上升；两阀都关 60 s 内降额）。
  - `crew-scenario.test.ts`：无干预完整链条 & 任务完成顺序（灭火 → 关阀 → 补管 → 擦干 → 复位）与恢复后状态；在爆裂瞬间关 `V_water` → 无短路无火无跳闸且最大积水 <2 L；在爆裂瞬间断 `K` → 无短路无火、AI 仍关阀补管，玩家合闸后灯恢复；好玩家通关：V_cab 开 → 抵达自动刹停（不降额）→ 驻车成功结算 → 抽水 240 kg → 后轴增载 >800 N、质心后移 >0.1 m。
  - `determinism-save.test.ts`：同种子同指令哈希一致 / 不同指令分叉；存档续跑 == 连续跑；存档往返字节一致；损坏/过新存档报错；RNG 命名流互不干扰。

关键数值与阈值见 `src/core/tuning.ts`，设计偏差与调参后的真实数值见 `docs/IMPLEMENTATION.md`。
