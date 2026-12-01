# Marble Lab — 弹珠物理实验室（质点单球 + 半径多球）

用 React + TypeScript + Canvas + IndexedDB/localStorage 构建的浏览器弹珠物理实验台。应用提供**两种并行模式**，顶部「质点单球 / 多球半径」切换：

1. **质点单球模式**（父任务交付）：弹珠视为无半径质点，桌面是有限线段与实心圆盘，出口为吸收圆盘；含关卡编辑、存档、宽相对比、未定接触暂停。
2. **多球半径模式**（本批次 feature-4）：每颗球有**正半径、正质量、位置、速度**，球与球按题面弹性冲量公式真实交换运动趋势（不会互相穿过再续播原路线）；球心对线段碰撞等价于碰**半径外扩胶囊**（圆帽使用实际径向法线），对实心圆盘碰**两半径之和的圆**；同刻多约束仍暂停；所有球共用同一物理时钟；出口按**整球进入**吸收，全部指定球被吸收才成功。

> 这是一个前端单页应用（由零依赖 Node 静态服务 / Docker 提供），无后端服务，按约束**不提供 Swagger/OpenAPI UI**。

---

## 1. 功能一览

| 能力 | 质点单球模式 | 多球半径模式（feature-4） |
| --- | --- | --- |
| 物理模型 | 无半径质点 + 解析求交 + 镜面反射 | 正半径/正质量刚体；胶囊/扩边圆盘/球-球冲量；弹性碰撞交换速度 |
| 桌面 | 静态线段、实心圆盘、吸收出口、四面墙 | 同样的静态线段/圆盘/出口/四面墙；**不启用传送门、移动挡板或任何扩展** |
| 编辑 | 关卡、机关、发射点/角/速度、出口、IndexedDB 工程与存档 | 多球台文档：增删球、r/m/x/y/vx/vy 数值编辑、画布拖动球与机关、拖出新线段/圆盘、出口编辑；初始不重叠与正半径/正质量校验 |
| 试玩控制 | 发射/继续/暂停/单步/重开/清除、固定步长、0.5–4× 显示速度 | 同左；另有快捷键 Space/N/R/Delete/Esc |
| 接触记录 | 序号、时刻、机关、点、法线、入/出射、tangent、求交次数 | 每次接触记录时刻/球/法线/逐球入出速度/球-球冲量 J/全场动量与动能前后值 |
| 未定处理 | 同刻 ≤1e-9s、端点/共线法线未定 → 暂停列候选 | 同刻 ≤1e-9s 的**多个独立约束**（含三球同碰、球-球与墙面同刻）→ 暂停列候选，不按遍历顺序强套两两公式 |
| 调度 | 单球精确事件查询 + scan/bvh 宽相 | 双调度可选：**带轨迹代号 gen 的候选事件队列**（改速球旧候选全部失效）与**每次全量重求**；面板对比球级重求/求交/失效计数与轨迹一致性 |
| 成功条件 | 单球进入出口即成功 | 出口整球吸收判定 `d(球心,出口心) ≤ 出口半径 − 球半径`；出口比球小时编辑提示且该球不可吸收；**全部球吸收才 won** |
| 内置内容 | 直接到达 / 反弹到达 / 密集圆盘 3 张关卡 | 4 个多球文档：等质量双球对撞、质量 1:3 冲量核对、调度压力场景、空白自定义台 |
| 持久化 | IndexedDB（工程 + 存档） | 多球台文档自动保存到 localStorage（键 `marble-lab-multiball-doc-v1`） |

---

## 2. 物理模型与实现要点

核心代码在 `src/physics/`：

### 2.1 质点单球引擎（既有）

- `intersect.ts` — 解析求交（不使用帧末位置判断穿越）：射线 vs 有限线段解线性方程，端点命中返回 `endpoint`；射线 vs 圆盘解二次方程，只取进入根，重根判擦过；反射 `v' = v − 2(v·n)n`。
- `engine.ts` — `findNextContact` 收集候选按时刻排序，最早者胜出；时间差 ≤ `CONTACT_TIME_TOLERANCE = 1e-9` 的多接触或端点/退化法线返回 `undetermined`；反弹后排除仍站在同一表面的零时间重接触。
- `space.ts` — `ScanIndex` 全量扫描与 `SpatialGridIndex` 均匀网格宽相。
- `shot.ts` / `diagnostics.ts` / `trace.ts` / `types.ts` — 一局生命周期（冻结桌面）、宽相对比、轨迹重建、数据类型。

### 2.2 多球半径引擎（本批次新增 `multiball.ts`）

- **数据**：`BallSpec { id, radius>0, mass>0, x,y,vx,vy }`；`MultiBallDoc { table: Table, balls: BallSpec[] }`；运行时 `Ball` 增加 `pos/vel/absorbed/gen`。
- **半径模式几何**（全部解析求解，无采样穿越）：
  - `rayCapsule`：球心 vs 线段按球半径外扩的胶囊。同时求两条偏移直边（投影参数 u∈[0,1]，法线为线段侧法线）与两个端圆（`rayCircle` 二次方程），取最早真实边界；圆帽接触法线取 **端点 → 球心的实际径向单位法线**，并保留外半弧判定。因此球正对线段圆帽时是**确定的反射**（对照测试锁定：同一几何在旧质点引擎中仍判端点/共线未定）。
  - `rayExpandedDisc`：球心 vs 实心圆盘等价于半径 `disc.radius + ball.radius` 的圆。
  - `rayExitAbsorb`：整球吸收阈值圆半径 `exit.radius − ball.radius`；`≤0`（出口不比球大）返回 `null`，校验层给出编辑警告。
  - `ballPairEvent`：解 `|(p_j−p_i) + (v_j−v_i)t|² = (r_i+r_j)²`，取最早靠近根，法向 n 从 i 指向 j，并用 `s=(v_i−v_j)·n > 0` 过滤分离/静止接触。
- **球-球冲量**（`resolveBallImpulse`，严格按题面）：
  ```
  n 从球1指向球2；s = (v1 − v2)·n
  s > 0 时：J = 2s / (1/m1 + 1/m2)
            v1 ← v1 − (J/m1) n；v2 ← v2 + (J/m2) n
  s ≤ 0 不施加冲量；切向分量不变（更新只沿 n）
  ```
  字面算例 `(m1,m2,v1,v2)=(1,3,4,0)`、`n=(1,0)` → `J=6`、`v1=−2`、`v2=+2`；等质量 `±300` 正面对撞 → 交换为 `∓300`。
- **统一时钟与事件循环**：`MultiBallSim` 所有球共用 `time`；每个事件时刻先把**全部球**匀速移到该时刻再解析，暂停时也统一对齐，杜绝不同步时刻。`advance(dt)` 按固定物理量子调用，内部按精确事件时刻处理事件；`stepEvent()` 解析单个事件供逐球位置核对。
- **同刻多约束暂停**：取最早有效事件后，收集时间窗 `≤1e-9s` 内全部有效候选，按约束键去重；出现 ≥2 个独立键（不同球对、球-墙、球-出口等）即置 `undetermined`，把所有球移到暂停时刻并列出候选，**不做任意遍历顺序的两两求解**。
- **事件组织（开发者选择：队列为主，全量重算为对照）**：
  - `'queue'`：每个球维护轨迹代号 `gen`；球速改变/吸收后 `gen++`。队列候选携带生成时各方 gen；出队对账 `pruneStale()` 丢弃 gen 不匹配或球已吸收的旧候选并计数（旧事件晚到、吸收球残留候选都不会执行）。事件后只为**受影响球**重建静态/出口候选与涉及它的配对候选，独立球路的候选原样保留。
  - `'recompute'`：每次事件后对全部未吸收球重新求下一事件；`compareSchedulers()` 同文档双跑，比较球级重求次数、解析求交数、失效数、接触键/时刻序列与每个量子边界的逐球位置差。
- **吸收与成功**：出口事件把球标记 `absorbed`（冻结在吸收点、不再绘制/参与物理、其候选全部失效）；仅当 `balls.every(absorbed)` 时 `status='won'`。另有 `maxEvents`/`maxTime` 安全阀（`contact-limit`，不属于物理模型）。
- **记录**：每次球-球接触保存冲量 J、逐球入/出速度、接触瞬间全场总动量与总动能前后值；`snapshot()` 提供实时 `Σm v` 与 `Σ½mv²`。测试明确要求**逐球位置断言**，不以汇总量相等替代。

### 2.3 多球 UI 与状态

- `src/state/useMultiBall.ts` — 多球模式集中状态；模拟器存于 `ref`，React 只收克隆快照；帧循环（`runtime/useAnimationTick`）只报墙钟，`advanceFrames` 用速度折算余量并只按固定量子整步推进（余量跨帧保留、后台 delta 钳制）。
- `src/state/multiBallDoc.ts` — 纯文档编辑操作与画布命中测试。
- `src/render/multiball-draw.ts` — 纯 Canvas 绘制：真实半径球、球色渐变与速度箭头、名称/质量/半径标签、出口与**每球的整球吸收阈值虚线圆**、胶囊线段/扩边圆盘、接触标记、未定候选、拖拽草稿。
- `src/components/MultiBallCanvas.tsx` / `MultiBallSidebar.tsx` / `MultiBallView.tsx` — 画布交互（拖球/改半径、拖机关端点/半径/移动、拖出新线段/圆盘、点击放球、Alt 拖出口半径、滚轮缩放）、七张侧栏卡片、工具栏与快捷键。
- `src/levels/multiball-levels.ts` — 4 个内置多球文档与空位查找。

---

## 3. 本地开发

预装运行时：Node 22.14.0 / npm 10.9.2（固定入口 `/opt/node-22/bin/node`、`/opt/node-22/bin/npm`），npm 源已配置 `https://registry.npmmirror.com`。本题不需要 Python/Java/Go/PostgreSQL/Redis。

```bash
# 安装依赖（若默认 ~/.npm 缓存不可写，可加：npm_config_cache=/tmp/npm-cache）
npm ci

# 开发服务器（http://localhost:5173，host 0.0.0.0）
npm run dev

# 类型检查 + 生产构建（产出 dist/）
npm run build

# 预览生产构建（Vite preview，http://localhost:4173）
npm run preview

# 或用与 Docker 运行阶段一致的零依赖静态服务
npm run build && node server.mjs        # 默认 0.0.0.0:4173，可用 PORT=xxxx 覆盖
```

打开页面后点顶部「**多球半径**」即进入本批次模式；默认载入「双球对撞 · 等质量交换」预设，点「发射」即可看到两球对撞交换速度、分别折返后被出口吸收的完整流程。多球台文档自动保存在浏览器 localStorage；单球模式的关卡/存档保存在 IndexedDB（数据库名 `marble-lab`）。

---

## 4. Docker 一键启动

多阶段构建（Node 22 Alpine）：构建阶段 `npm ci && npm run build`；运行阶段仅复制零依赖 `server.mjs` 与 `dist/`，监听 `0.0.0.0:4173`，带 HTTP 健康检查。

```bash
# 推荐：docker compose（仓库已含 docker-compose.yml）
docker compose up --build -d
# 浏览器打开 http://localhost:4173

# 或直接 docker
docker build -t marble-lab .
docker run --rm -p 4173:4173 marble-lab
```

可切换 npm 源：`docker build --build-arg NPM_REGISTRY=https://registry.npmjs.org -t marble-lab .`。

> 本验证容器内**没有 Docker CLI/守护进程**，因此未实际执行 `docker build`；但已在本机等价验证：`npm ci`（镜像源）成功、`npm run build` 成功产出 `dist/`、`node server.mjs` 提供 `dist/` 时 `GET /` 返回 200 且资源正常加载（e2e 全部针对该服务执行）。

---

## 5. 测试账号

纯浏览器单页应用，**没有登录/账号系统，无测试账号**。数据仅存当前浏览器：单球模式用 IndexedDB（`marble-lab`），多球模式用 localStorage 键 `marble-lab-multiball-doc-v1`；不同浏览器/隐私窗口互不影响。

---

## 6. 验证方式与实际执行结果

以下结论均来自本次会话在本容器内**实际执行**的命令与输出。

### 6.1 单元测试（Vitest，必须）

```bash
npm test          # = vitest run
npm run typecheck # = tsc --noEmit（strict + noUnusedLocals/Parameters）
```

实际结果：

- `npm run typecheck`：**通过，无错误**。
- `npm test`：**8 个测试文件、54 个用例全部通过**（基线 7 文件 31 用例 + 新增 `tests/multiball.test.ts` 23 用例）。

新增 `tests/multiball.test.ts` 的 23 个用例覆盖题面全部要求：

1. **题面公式字面核对**：`(1,3,4,0)→(−2,+2)`、`J=6`；等质量 `±300` 交换；`s≤0` 不冲量；斜碰切向不变；动量/动能守恒数值核对。
2. **端到端逐球位置**：等质量对撞在精确时刻 `268/600 s` 的球心 `(434,300)/(466,300)`、碰后速度 `∓300`；推进到 t=1.0s 的解析位置 `268/632`（显式否定“穿过后续播”的 `494/406` 交叉路线）；质量 1:3 预设在 `268/240 s` 的位置与 `−120/+120`；等质量预设完整跑通（b2 约 1.75s 先吸收、b1 左墙反弹一次后约 4.6s 吸收，status=won）；部分吸收时保持 flying、静止球导致安全上限。
3. **半径几何**：圆帽实际法线 `(0,−1)` 与反弹 `vy −400`（并对照旧质点引擎同几何判 `undetermined`）；垂直圆帽接缝法线 `(−1,0)`；扩边圆盘命中时刻 `(400−80−100)/500`；出口整球阈值 `(800−24−100)/600` 且晚于出口原边界时刻、出口 r=10<球 r=16 返回 null；校验文案/重叠/非正半径与内置预设无 error。
4. **同刻多约束**：三球同碰（A-B 与 B-C 同为 `148/300 s`）在 queue/recompute 两调度下都 `undetermined`、候选键恰为 `pair:A|B`、`pair:B|C`、窗口 ≤1e-9、零接触记录、速度未改、三球统一到 `448/480/512`；球与相距 1e-10 的双线段同刻暂停列 ≥2 候选。
5. **调度与异常时序**：压力场景（近球 43 次走廊撞墙 + 远两球 0.43s 相撞）`compareSchedulers` 两调度接触序列/时刻一致、量子边界球位最大差 <1e-6、queue 球级重求 < recompute 的 25%、节省 >60%、`staleDiscarded>30`；首个近球事件后立即检查旧 gen 兄弟候选存在且 `pruneStale` 精确清除；吸收球候选清理后队列归零、step 不再产生接触；**暂停后分段推进（0.3+0.5s）与连续 0.8s** 的接触签名与逐球位置差 <1e-9；200×1/240 单步与一次 `200/240` 推进一致；recompute 交叉实现球路一致且球级重求 >3×。
6. **预设**：质量比预设两调度均 won 且一致；四个预设 JSON 可序列化且校验无 error。

既有 31 个用例（`physics / advanced / edge / graze-sweep / diagnostics / storage / seed-levels`）在新增 UI 与核心模块后**全部继续通过**，单球模式无回归。

### 6.2 浏览器端到端（真实 Chromium，已实际执行）

`e2e/` 脚本为开发期验证工具，不参与运行时。本次在 `/tmp` 安装 Playwright 1.58.2 与 Chromium 145（不写入项目依赖），并为该容器补齐 Chromium 所需系统库（deb 解包到 `/tmp/chrome-libs`，以 `LD_LIBRARY_PATH` 注入；完整 chrome 在本容器 crashpad 异常，改用同版本 `chrome-headless-shell`）。先 `npm run build && node server.mjs` 启动 4173，然后：

```bash
# 多球模式 23 项（新增，含编辑器交互）
LD_LIBRARY_PATH=/tmp/chrome-libs/usr/lib/x86_64-linux-gnu \
CHROME_BIN=/tmp/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell \
node e2e/multiball.mjs http://127.0.0.1:4173
# 实际结果：23/23 PASS（无 console/page error）
```

实际通过项：模式切换与 7 张侧栏卡片；等质量预设发射后到达「全部吸收 · 成功」；接触日志含球-球冲量、2 条出口吸收、`(-300,0)→(300,0)` 交换；暂停后单步恰好 +1/240（实测 t0=0.2625 → t1=0.2667）；继续后仍成功；质量 1:3 预设成功且日志含 `(-120,0)→` 与 `→(120,0)` 及全场 P/Ek 记录；调度对比表渲染、两调度「球路一致」、UI 实测球级重求 **队列 123 vs 全量 3234**（约 96% 节省）、队列失效候选 124；编辑器链路（出口半径改到 10 < 球半径 16 出现「无法被吸收」提示、「放置球」工具画布点击使球 1→2 并出现选中编辑面板）；切回质点单球后 3 个关卡 tab 与画布仍在；无控制台错误。

原有三套 e2e 作为回归同样实际执行（同一服务与浏览器）：

- `e2e/playwright.mjs`：**13/13 PASS**（三种子关卡、直接/反弹通关、单步精确 1/240、存档与刷新恢复、无报错）。
- `e2e/scenarios.mjs`：**9/9 PASS**（宽相对比表、冻结桌面横幅、按冻结布局重放一致、存档恢复物理时间）。
- `e2e/undetermined.mjs`：正确产出 `pill: 接触未定`、`2 处接触`、`窗口 1.67e-13 s`、`candidates: 2`、`contacts: 0`、`errors: 0`。

在标准环境（已安装 Playwright 与 Chromium、系统库齐全）直接：

```bash
npm run build && node server.mjs   # 另一终端
node e2e/multiball.mjs            # 或 npm run e2e:mb
node e2e/playwright.mjs
node e2e/scenarios.mjs
node e2e/undetermined.mjs
```

### 6.3 构建与服务冒烟

- `npm run build`：`tsc --noEmit` + Vite 构建成功（产物 `dist/`，JS 356 KB / gzip 111 KB，CSS 121 KB）。
- `node server.mjs`（PORT=4173）：`GET / → 200`，返回带哈希资源的 SPA 入口；上述全部 e2e 均针对该服务。
- Docker：本环境无 docker CLI/守护进程，未执行镜像构建；Dockerfile 运行阶段与已验证的 `server.mjs + dist/` 完全一致，构建阶段等价于已成功执行的 `npm ci && npm run build`。

### 6.4 建议的手动交互确认

- 顶部切换「多球半径」→ 默认等质量预设 → 发射：观察两球**真实反弹交换速度**（带速度箭头与球色），右球先进出口、左球撞左墙折返后进出口，最终徽标「全部吸收 · 成功」。
- 选「质量 1:3」预设 → 发射（可点 4×）：接触日志核对轻球 −120、重球 +120 与动量/动能。
- 选「调度压力」→ 侧栏「运行对比」：查看队列 vs 全量重求的工作量表与「球路一致」。
- 选中一颗球把半径调到大于出口半径：桌面出口环变玫瑰色并提示「出口小于球」，侧栏出现 warning；该球无法被吸收，局不会成功。
- 用「放置球」或「新线段/新圆盘」在画布编辑；故意把两球拖重叠或把球放进线段：发射被错误清单阻止。
- 三球同碰可在测试中复现（`tests/multiball.test.ts`）；UI 中可把三颗球摆成等距同线、中间静止来观察「多接触未定」暂停与候选列表。

---

## 7. 数据模型（多球模式）

| 字段 | 含义 |
| --- | --- |
| `MultiBallDoc.id/name/description` | 文档标识与展示名（内置预设固定 id，自定义文档为 `mb-custom`） |
| `table.width/height` | 桌面尺寸（默认 960×600，1 unit = 1 px） |
| `table.exit.center/radius` | 吸收出口；整球吸收阈值为 `radius − ball.radius` |
| `table.obstacles[]` | 静态 `Segment {id,kind:'segment',a,b}` 与 `Disc {id,kind:'disc',center,radius}`；四面墙由 `wallEntities` 隐式提供 |
| `balls[]` | `BallSpec { id, name?, color?, radius>0, mass>0, x, y, vx, vy }`，初始互不重叠且不与约束胶囊/扩边圆盘重叠 |
| `MbSnapshot` | 运行时克隆：`time/status/balls[]/contacts[]/undetermined/stats/momentum/kinetic/absorbedCount/queueSize/absorbable` |
| `MbContact` | `index,time,kind('wall'|'segment'|'disc'|'exit'|'ball'),entityId,ballIds,point,normal,incoming,outgoing,tangent,success,impulse,momentumBefore/After,kineticBefore/After,detail` |

多球文档持久化于浏览器 localStorage（自动防抖保存）；单球模式的 `SaveRecord`/IndexedDB 结构见下节与 `docs/api.md`。

---

## 8. 目录结构

```
src/
  physics/
    types.ts            单球类型、常量(1e-9 容差)、墙实体、克隆工具
    geometry.ts         向量/二次方程/距离等无依赖几何
    intersect.ts       质点模式射线-线段/圆盘求交与反射
    engine.ts          单球事件引擎、未定判定、发射校验
    space.ts            scan / 空间哈希宽相
    shot.ts             单球一局生命周期、存档
    diagnostics.ts      宽相对比
    trace.ts            轨迹重建
    multiball.ts        ★ 多球半径核心：胶囊/扩边圆盘/吸收/球对求解、冲量公式、
                        MultiBallSim（queue/recompute）、校验、compareSchedulers
  levels/
    levels.ts           单球种子关卡与参考解
    multiball-levels.ts ★ 4 个多球内置文档与空位查找
  state/
    useLab.ts           单球模式状态
    edits.ts            单球文档编辑/命中测试
    useMultiBall.ts     ★ 多球模式状态、播放循环、持久化、对比
    multiBallDoc.ts     ★ 多球纯编辑操作与命中测试
  render/
    draw.ts             单球 Canvas 场景与布局
    multiball-draw.ts   ★ 多球 Canvas 场景（真实半径球/胶囊语义可视化）
  components/
    App.tsx             顶栏与「质点单球 / 多球半径」模式切换
    TableCanvas/Toolbar/Sidebar/fields.tsx   单球 UI
    MultiBallView.tsx/MultiBallCanvas.tsx/MultiBallSidebar.tsx ★ 多球 UI
  storage/db.ts         IndexedDB（单球工程/存档）
  runtime/useAnimationTick.ts  渲染帧 → 墙钟回调（物理与渲染分离）
tests/
  physics/advanced/edge/graze-sweep/diagnostics/storage/seed-levels.test.ts（31）
  multiball.test.ts     ★ 多球 23 用例
e2e/
  playwright.mjs / scenarios.mjs / undetermined.mjs（单球，41 项浏览器检查）
  multiball.mjs         ★ 多球 23 项浏览器检查（含编辑器交互）
server.mjs              生产静态服务（零依赖，与 Docker 运行阶段一致）
Dockerfile / docker-compose.yml
```

---

## 9. 内部 API 与技术栈

纯前端项目不提供 HTTP API / Swagger；内部接口见 `docs/api.md`（含多球 `multiball.ts` 的关键签名）。

React 19 · TypeScript 5.9（strict）· Vite 8 · Canvas 2D · idb 8（IndexedDB）· Vitest 5 · Playwright（仅 e2e 开发期）· 内置 Noto Sans SC 网页字体。
