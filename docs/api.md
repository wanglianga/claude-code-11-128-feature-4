# 内部 API 说明

本项目仅为浏览器前端，不暴露 HTTP API，因此**不提供 OpenAPI/Swagger 文档**（约束要求：仅当项目类型为“后端”时提供）。作为参考，下列是前端内部的关键接口（TypeScript）：

## 物理引擎（src/physics）

```ts
// 创建一局（冻结桌面副本）
function startShot(opts: { level: Level; emitter?: EmitterSettings; options?: Partial<EngineOptions> }): StartShotResult

// 从冻结桌面重开
function restartShot(session: ShotSession, options?: Partial<EngineOptions>): StartShotResult

// 固定物理步长推进一次
function stepSession(session: ShotSession): { contact: ContactRecord | null; undetermined: UndeterminedInfo | null }

// 引擎层：任意 dt（秒）推进；接触在精确时刻解析
function advanceBy(engine: Engine, dt: number): AdvanceResult

// 精确求交查询（宽相 -> 精确求交），返回最近接触或未定信息
function findNextContact(table: Table, state: SimState, index: BroadPhaseIndex): NextContactResult

// 发射校验（实体内/边界拒绝；出口内/边界直接成功）
function validateLaunch(table: Table, pos: Vec2, vel: Vec2): { ok: boolean; errors: string[]; startsInExit: boolean }

// 存档 / 恢复
function makeSave(session: ShotSession, label: string, createdAt: number): SaveRecord
function restoreSession(save: SaveRecord, phase: PlayPhase): ShotSession

// 宽相对比
function compareBroadPhases(level: Level, options?: Partial<EngineOptions>): ComparisonReport
```

## 多球半径模式（src/physics/multiball.ts，feature-4）

与单球质点引擎并行的半径/质量多球事件驱动核心，UI 入口为顶部「多球半径」模式（`src/components/MultiBallView.tsx` + `src/state/useMultiBall.ts`）。

```ts
// 文档与运行时
interface BallSpec { id: string; name?: string; color?: string; radius: number; mass: number; x: number; y: number; vx: number; vy: number }
interface MultiBallDoc { id: string; name: string; description?: string; table: Table; balls: BallSpec[] }

// 校验（error 阻止发射；warning 如“出口小于球，无法吸收”仅编辑提示）
function validateMultiBallDoc(doc: MultiBallDoc): MbValidationIssue[]

// 纯几何
function rayCapsule(origin: Vec2, vel: Vec2, seg: SegmentEntity, ballRadius: number): CapsuleHit | null
  // 球心 vs 线段半径外扩胶囊；feature: 'side' | 'cap-a' | 'cap-b'；圆帽法线=端点→球心
function rayExpandedDisc(origin, vel, disc: DiscEntity, ballRadius): CapsuleHit | null
  // 球心 vs 圆盘：碰撞圆半径 = disc.radius + ballRadius
function rayExitAbsorb(origin, vel, exit: { center: Vec2; radius: number }, ballRadius): CircleHit | null
  // 整球吸收阈值圆半径 = exit.radius - ballRadius；<=0 返回 null
function ballPairEvent(a: Ball, b: Ball): { t: number; n: Vec2 } | null  // n 从 a 指向 b
function resolveBallImpulse(v1: Vec2, m1: number, v2: Vec2, m2: number, n: Vec2): ImpulseResult
  // s=(v1-v2)·n；s>0 时 J=2s/(1/m1+1/m2)，v1-=(J/m1)n，v2+=(J/m2)n

// 模拟器：strategy 'queue'（轨迹代号 gen 候选队列，旧候选按代号失效）
//          | 'recompute'（每次接触后全量重求，用于交叉校验/工作量对比）
class MultiBallSim {
  time: number; status: 'flying' | 'undetermined' | 'won' | 'contact-limit'
  balls: Ball[]; contacts: MbContact[]; undetermined: MbUndetermined | null
  stats: MbStats; queue: QueuedEvent[]
  advance(dt: number): MbAdvanceReport   // 固定量子推进，事件按精确时刻解析
  stepEvent(): ProcessOutcome            // 解析下一个事件（测试逐球核对用）
  pruneStale(): number                   // 丢弃 gen 过期/吸收球候选并计数
  snapshot(): MbSnapshot
}

// 双调度同文档对跑：工作量 + 接触序列/时刻 + 逐量子球位一致性
function compareSchedulers(doc: MultiBallDoc, opts?: { tick?: number; horizon?: number; maxSteps?: number }): SchedulerComparison
```

关键规则常量复用单球引擎的 `CONTACT_TIME_TOLERANCE = 1e-9`：同一容差窗内出现 ≥2 个独立约束键时 `status='undetermined'` 并列出候选，不按遍历顺序强套两两冲量。

## IndexedDB（src/storage）

```ts
loadProject(): Promise<Project | null>
storeProject(project: Project): Promise<void>
loadSaves(): Promise<SaveRecord[]>
putSave(save: SaveRecord): Promise<void>
getSave(id: string): Promise<SaveRecord | null>
deleteSave(id: string): Promise<void>
exportAll(): Promise<{ project: Project | null; saves: SaveRecord[] }>
```

## 数据格式摘要

- `Level`: `{ id, name, version, tag: 'direct'|'bank'|'dense', description, table, emitter }`
- `Table`: `{ width, height, exit: { center, radius }, obstacles: (Segment|Disc)[] }`
  - `Segment`: `{ id, kind: 'segment', a: {x,y}, b: {x,y} }`
  - `Disc`: `{ id, kind: 'disc', center: {x,y}, radius }`
- `EmitterSettings`: `{ x, y, angleDeg, speed }`
- `SimState`: `{ time, pos, vel, status, contacts[], nextContactIndex, undetermined, stats, skipEntityId, skipAtTime, skipWindow, startedInExit, limitReason }`
- `ContactRecord`: `{ index, time, entityId, entityKind, entityName, point, normal, incoming, outgoing, tangent, success, exactTests, broadPhaseCandidates }`
- `SaveRecord`: `{ id, createdAt, label, levelId, levelName, levelVersion, table, emitter, state, options, snapshotFrozen }`
