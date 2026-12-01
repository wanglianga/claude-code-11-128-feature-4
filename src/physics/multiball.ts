/**
 * 多球半径模式物理核心（feature-4）。
 *
 * 与单球质点引擎（engine.ts）的区别：
 *  - 每颗球有正半径 r 与正质量 m，球心是有尺寸的刚体；
 *  - 球心对有限线段的碰撞等价于对「线段按球半径外扩的胶囊」求交：
 *    直边使用线段侧法线，圆帽使用「端点 → 球心」的实际径向法线，
 *    因此圆帽命中不再像质点模式那样判为端点法线未定；
 *  - 球心对实心圆盘等价于对半径 (圆盘半径 + 球半径) 的圆求交；
 *  - 球-球在中心距等于半径和时接触，冲量严格按题面公式：
 *      n 从球1指向球2，s = (v1 - v2)·n（>0 表示正在靠近），
 *      J = 2s / (1/m1 + 1/m2)，
 *      v1 -= (J/m1) n，v2 += (J/m2) n，切向分量不变；s <= 0 不施加冲量。
 *  - 所有球共用同一个物理时钟；事件按绝对时刻排序解析，不做帧采样。
 *  - 同一容差窗（CONTACT_TIME_TOLERANCE）内出现两处及以上独立约束时
 *    暂停为 undetermined，绝不按遍历顺序强套两两公式。
 *
 * 调度器提供两种实现（同一套几何求交）：
 *  - 'queue'    ：带轨迹代号 gen 的候选事件队列；球速改变后其 gen 递增，
 *                 所有涉及该球的旧候选在出队时按代号失效（旧事件晚到/
 *                 吸收球残留候选都在此被丢弃并计数），只为受影响的球
 *                 重新求候选 —— 保留独立球路；
 *  - 'recompute'：每次接触后对全部未吸收球重新求下一事件（简单稳妥，
 *                 会重复计算未受影响的远球），用于工作量对比与交叉校验。
 */
import type { DiscEntity, SegmentEntity, Table } from './types'
import { CONTACT_TIME_TOLERANCE, ZERO_TIME_EPS, cloneTable, wallEntities } from './types'
import type { Vec2 } from './geometry'
import { add, dot, lengthSq, normalize, quadraticRoots, scale, sub } from './geometry'
import { reflect } from './intersect'

// ---------------------------------------------------------------------------
// 数据模型
// ---------------------------------------------------------------------------

export type MbStatus = 'flying' | 'undetermined' | 'won' | 'contact-limit'
export type MbContactKind = 'wall' | 'segment' | 'disc' | 'exit' | 'ball'
export type SchedulerKind = 'queue' | 'recompute'

/** 编辑器中的球定义（初始状态；运行时复制为 Ball）。 */
export interface BallSpec {
  id: string
  name?: string
  color?: string
  radius: number
  mass: number
  x: number
  y: number
  vx: number
  vy: number
}

/** 多球试玩文档：静态线段/圆盘桌面 + 一组球。不包含传送门/移动挡板。 */
export interface MultiBallDoc {
  id: string
  name: string
  description?: string
  table: Table
  balls: BallSpec[]
}

export interface Ball {
  id: string
  name: string
  color: string
  radius: number
  mass: number
  pos: Vec2
  vel: Vec2
  absorbed: boolean
  absorbedAt: number | null
  /** 轨迹代号：每次速度改变（或被吸收）后 +1，使旧候选失效。 */
  gen: number
}

export interface MbContact {
  index: number
  time: number
  kind: MbContactKind
  /** 静态约束实体 id；球-球接触为 `pair:<id1>|<id2>`。 */
  entityId: string
  entityName: string
  /** 静态接触为 [ballId]；球-球为 [i, j]（n 从 i 指向 j）。 */
  ballIds: string[]
  /** 接触点（约束表面上的点，用于绘制标记）。 */
  point: Vec2
  /** 响应法线：静态约束指向球；球-球为从 ballIds[0] 指向 ballIds[1]。 */
  normal: Vec2
  /** 接触前各球速度（按 ballId）。 */
  incoming: Record<string, Vec2>
  /** 接触后各球速度。 */
  outgoing: Record<string, Vec2>
  tangent: boolean
  success: boolean
  /** 球-球冲量 J（其余接触为 0）。 */
  impulse: number
  /** 球-球接触瞬间全场（未吸收球）总动量/动能前后值，供核对。 */
  momentumBefore: Vec2 | null
  momentumAfter: Vec2 | null
  kineticBefore: number | null
  kineticAfter: number | null
  detail?: string
}

export interface MbCandidateInfo {
  key: string
  kind: MbContactKind
  label: string
  time: number
  point: Vec2 | null
  normal: Vec2 | null
  ballIds: string[]
  reason: string
}

export interface MbUndetermined {
  time: number
  reason: string
  windowSeconds: number
  candidates: MbCandidateInfo[]
}

export interface MbStats {
  /** 全局下一事件扫描次数（recompute 每事件一次；queue 仅初始化/对账）。 */
  eventScans: number
  /** 「单球约束求下一事件」执行次数（调度重求工作量的球级度量）。 */
  ballRecomputes: number
  /** 对静态约束（墙/线段/圆盘/出口）的解析求交次数。 */
  constraintSolves: number
  /** 球-球配对解析求解次数。 */
  pairSolves: number
  /** 进入候选队列的候选数（queue）。 */
  candidatesGenerated: number
  /** 出队/对账时按代号或吸收状态丢弃的旧候选数。 */
  staleDiscarded: number
  /** 实际解析的接触数。 */
  eventsResolved: number
  undeterminedCount: number
  /** 队列历史最大长度。 */
  maxQueueSize: number
}

export interface MbValidationIssue {
  severity: 'error' | 'warning'
  message: string
  ballId?: string
  entityId?: string
}

export interface MbBallSnapshot {
  id: string
  name: string
  color: string
  radius: number
  mass: number
  x: number
  y: number
  vx: number
  vy: number
  absorbed: boolean
  absorbedAt: number | null
  gen: number
}

export interface MbSnapshot {
  time: number
  status: MbStatus
  strategy: SchedulerKind
  balls: MbBallSnapshot[]
  contacts: MbContact[]
  undetermined: MbUndetermined | null
  stats: MbStats
  momentum: Vec2
  kinetic: number
  absorbedCount: number
  totalCount: number
  queueSize: number
  limitReason: string | null
  /** 出口对每颗球是否可吸收（exit.radius - ball.radius > 0）。 */
  absorbable: Record<string, boolean>
}

export interface MbAdvanceReport {
  contacts: MbContact[]
  undetermined: MbUndetermined | null
}

// ---------------------------------------------------------------------------
// 常量与工具
// ---------------------------------------------------------------------------

export const MB_TOLERANCE = CONTACT_TIME_TOLERANCE
const APPROACH_EPS = 1e-10
const GEOM_EPS = 1e-9
const OVERLAP_EPS = 1e-7

export const MB_BALL_COLORS = [
  '#5eead4', // teal
  '#f0b355', // amber
  '#fb7185', // rose
  '#7dd3fc', // sky
  '#a78bfa', // violet
  '#4ade80', // green
  '#f472b6', // pink
  '#facc15', // yellow
]

export function ballColor(index: number): string {
  return MB_BALL_COLORS[index % MB_BALL_COLORS.length]
}

function cloneVelRecord(rec: Record<string, Vec2>): Record<string, Vec2> {
  const out: Record<string, Vec2> = {}
  for (const [k, v] of Object.entries(rec)) out[k] = { ...v }
  return out
}

export function emptyMbStats(): MbStats {
  return {
    eventScans: 0,
    ballRecomputes: 0,
    constraintSolves: 0,
    pairSolves: 0,
    candidatesGenerated: 0,
    staleDiscarded: 0,
    eventsResolved: 0,
    undeterminedCount: 0,
    maxQueueSize: 0,
  }
}

export function cloneMultiBallDoc(doc: MultiBallDoc): MultiBallDoc {
  return {
    ...doc,
    table: cloneTable(doc.table),
    balls: doc.balls.map((b) => ({ ...b })),
  }
}

/** 静态实心约束：四面墙 + 用户线段/圆盘（出口单独作为吸收约束）。 */
export function staticEntities(table: Table): Array<SegmentEntity | DiscEntity> {
  return [...wallEntities(table), ...table.obstacles]
}

function entityLabel(e: SegmentEntity | DiscEntity): string {
  if (e.name) return e.name
  if (e.kind === 'wall') return '边界墙'
  if (e.kind === 'disc') return '实心圆盘'
  return '线段'
}

function isSeg(e: SegmentEntity | DiscEntity): e is SegmentEntity {
  return e.kind === 'wall' || e.kind === 'segment'
}

// ---------------------------------------------------------------------------
// 解析几何：圆 / 胶囊 / 扩边圆盘 / 出口吸收 / 球-球
// ---------------------------------------------------------------------------

export interface CircleHit {
  /** 相对当前时刻的秒数：p(t) = origin + vel * t。 */
  t: number
  /** 接触瞬间圆心（球心或被碰圆圆心系下的绝对坐标）。 */
  center: Vec2
  /** 单位外法线（从被碰圆心指向球心；球-球另用）。 */
  normal: Vec2
  tangent: boolean
}

/**
 * 射线 vs 圆 `|o + vt - c| = r²`。只返回「进入边界」的根
 * （接触后响应使球离开，出口根不是新事件）；重根判为擦过。
 * 恰在查询原点的重根（上一接触刚处理完的零时刻擦过）返回 null，
 * 避免同一擦过被无限重复触发。
 */
export function rayCircle(origin: Vec2, vel: Vec2, center: Vec2, radius: number): CircleHit | null {
  if (!(radius > 0) || !Number.isFinite(radius)) return null
  const ox = origin.x - center.x
  const oy = origin.y - center.y
  const vv = dot(vel, vel)
  if (vv === 0) return null

  const b = 2 * (ox * vel.x + oy * vel.y)
  const c = lengthSq({ x: ox, y: oy }) - radius * radius
  const disc = b * b - 4 * vv * c
  const scale = Math.max(1, b * b, 4 * vv * Math.abs(c))

  if (disc < -1e-12 * scale) return null

  if (disc <= 1e-9 * scale) {
    // 重根：轨迹与圆相切。
    const tClose = -b / (2 * vv)
    if (tClose < -ZERO_TIME_EPS) return null
    if (Math.abs(tClose) <= ZERO_TIME_EPS) return null
    const t = Math.max(0, tClose)
    const px = ox + vel.x * t
    const py = oy + vel.y * t
    const nl = Math.hypot(px, py)
    if (nl < 1e-12) return null
    return { t, center: { x: center.x + px, y: center.y + py }, normal: { x: px / nl, y: py / nl }, tangent: true }
  }

  const roots = quadraticRoots(vv, b, c)
  if (!roots) return null
  for (const t0 of roots) {
    if (t0 < -ZERO_TIME_EPS) continue
    const t = Math.max(0, t0)
    const px = ox + vel.x * t
    const py = oy + vel.y * t
    const nx = px / radius
    const ny = py / radius
    // 进入条件：外法线与入射速度反向（v·n < 0）。
    if (vel.x * nx + vel.y * ny < -APPROACH_EPS) {
      return { t, center: { x: center.x + px, y: center.y + py }, normal: { x: nx, y: ny }, tangent: false }
    }
  }
  return null
}

export interface CapsuleHit extends CircleHit {
  /** 接触特征：直边 / A 端圆帽 / B 端圆帽。 */
  feature: 'side' | 'cap-a' | 'cap-b'
  /** 约束表面上的接触点（绘制用）。 */
  surfacePoint: Vec2
}

/**
 * 球心（视为质点）vs 线段按球半径外扩的胶囊。
 * 同时求解两条偏移直边与两个端圆，取最早的真实边界接触；
 * 圆帽接触的法线是「端点 → 球心」的实际径向法线。
 */
export function rayCapsule(
  origin: Vec2,
  vel: Vec2,
  seg: SegmentEntity,
  ballRadius: number,
): CapsuleHit | null {
  const ab = sub(seg.b, seg.a)
  const l2 = dot(ab, ab)
  if (l2 < 1e-18) return null
  const l = Math.sqrt(l2)
  const ux = ab.x / l
  const uy = ab.y / l // 线段单位方向 A→B
  const nx = -uy
  const ny = ux // 线段单位侧法线
  const d0 = (origin.x - seg.a.x) * nx + (origin.y - seg.a.y) * ny
  const vn = vel.x * nx + vel.y * ny
  const hits: CapsuleHit[] = []

  // 1) 两条偏移直边（dLine = ±ballRadius，投影参数 u ∈ [0,1]）。
  for (const k of [ballRadius, -ballRadius]) {
    if (Math.abs(vn) < 1e-15) continue // 平行于直边：滑动/共线，无唯一事件
    const t = (k - d0) / vn
    if (t < -ZERO_TIME_EPS) continue
    const tt = Math.max(0, t)
    const cx = origin.x + vel.x * tt
    const cy = origin.y + vel.y * tt
    const u = ((cx - seg.a.x) * ab.x + (cy - seg.a.y) * ab.y) / l2
    if (u < -GEOM_EPS || u > 1 + GEOM_EPS) continue
    const sign = k >= 0 ? 1 : -1
    const normal: Vec2 = { x: nx * sign, y: ny * sign }
    // 响应法线指向球所在一侧；靠近时 v·n < 0。
    if (dot(vel, normal) >= -APPROACH_EPS) continue
    const uc = Math.min(1, Math.max(0, u))
    const qx = seg.a.x + ab.x * uc
    const qy = seg.a.y + ab.y * uc
    hits.push({
      t: tt,
      center: { x: cx, y: cy },
      normal,
      tangent: false,
      feature: 'side',
      surfacePoint: { x: qx + normal.x * ballRadius, y: qy + normal.y * ballRadius },
    })
  }

  // 2) A 端圆帽：仅保留胶囊外半弧（沿 -u 方向一侧）。
  const capA = rayCircle(origin, vel, seg.a, ballRadius)
  if (capA) {
    const along = (capA.center.x - seg.a.x) * ux + (capA.center.y - seg.a.y) * uy
    if (along <= GEOM_EPS * Math.max(1, ballRadius)) {
      hits.push({
        ...capA,
        feature: 'cap-a',
        surfacePoint: { x: seg.a.x + capA.normal.x * ballRadius, y: seg.a.y + capA.normal.y * ballRadius },
      })
    }
  }

  // 3) B 端圆帽：仅保留胶囊外半弧（沿 +u 方向一侧）。
  const capB = rayCircle(origin, vel, seg.b, ballRadius)
  if (capB) {
    const along = (capB.center.x - seg.b.x) * ux + (capB.center.y - seg.b.y) * uy
    if (along >= -GEOM_EPS * Math.max(1, ballRadius)) {
      hits.push({
        ...capB,
        feature: 'cap-b',
        surfacePoint: { x: seg.b.x + capB.normal.x * ballRadius, y: seg.b.y + capB.normal.y * ballRadius },
      })
    }
  }

  if (hits.length === 0) return null
  hits.sort((a, b) => a.t - b.t)
  return hits[0]
}

/** 球心 vs 实心圆盘：等价于半径 (disc.radius + ball.radius) 的圆。 */
export function rayExpandedDisc(
  origin: Vec2,
  vel: Vec2,
  disc: DiscEntity,
  ballRadius: number,
): CapsuleHit | null {
  const expanded = disc.radius + ballRadius
  const hit = rayCircle(origin, vel, disc.center, expanded)
  if (!hit) return null
  return {
    ...hit,
    feature: 'side',
    surfacePoint: {
      x: disc.center.x + hit.normal.x * disc.radius,
      y: disc.center.y + hit.normal.y * disc.radius,
    },
  }
}

/**
 * 出口整球吸收事件：球心到出口圆心距离 ≤ exit.radius - ball.radius
 * （整颗球进入）。返回首次到达该阈值圆的进入接触；擦过不算吸收。
 * 出口半径 ≤ 球半径时阈值非正，返回 null（不可能吸收，编辑层另有提示）。
 */
export function rayExitAbsorb(
  origin: Vec2,
  vel: Vec2,
  exit: { center: Vec2; radius: number },
  ballRadius: number,
): CircleHit | null {
  const absorbRadius = exit.radius - ballRadius
  if (!(absorbRadius > 0)) return null
  const hit = rayCircle(origin, vel, exit.center, absorbRadius)
  if (!hit || hit.tangent) return null
  return hit
}

/**
 * 两球下一接触：中心距等于 r1+r2 且正在靠近。
 * 返回相对时间 t 与单位法向 n（从 a 指向 b）。
 */
export function ballPairEvent(a: Ball, b: Ball): { t: number; n: Vec2 } | null {
  const d = sub(b.pos, a.pos)
  const radiusSum = a.radius + b.radius
  const d2 = lengthSq(d)
  const w = sub(b.vel, a.vel) // b 相对 a 的速度
  const wv = dot(w, w)

  if (d2 <= radiusSum * radiusSum + OVERLAP_EPS) {
    const n = normalize(d)
    if (n.x === 0 && n.y === 0) return null
    const s = dot(sub(a.vel, b.vel), n) // (v_a - v_b)·n，n 从 a→b
    return s > APPROACH_EPS ? { t: 0, n } : null
  }
  if (wv === 0) return null

  const bb = 2 * dot(d, w)
  const cc = d2 - radiusSum * radiusSum
  const roots = quadraticRoots(wv, bb, cc)
  if (!roots) return null
  const t1 = roots[0]
  if (t1 < -ZERO_TIME_EPS) return null
  const t = Math.max(0, t1)
  const cx = d.x + w.x * t
  const cy = d.y + w.y * t
  const dist = Math.hypot(cx, cy)
  if (dist < 1e-12) return null
  const n: Vec2 = { x: cx / dist, y: cy / dist }
  const s = dot(sub(a.vel, b.vel), n)
  if (s <= APPROACH_EPS) return null
  return { t, n }
}

export interface ImpulseResult {
  applied: boolean
  /** 相对法向靠近速度 s = (v1-v2)·n。 */
  s: number
  /** 冲量标量 J。 */
  J: number
  v1: Vec2
  v2: Vec2
}

/**
 * 题面规定的等质量/不等质量弹性冲量（恢复系数 1）。
 * n 从球1指向球2；s <= 0（分离或静止）时不施加冲量。
 * 切向分量天然不变：更新只沿 n。
 */
export function resolveBallImpulse(
  v1: Vec2,
  m1: number,
  v2: Vec2,
  m2: number,
  n: Vec2,
): ImpulseResult {
  const s = dot(sub(v1, v2), n)
  if (!(s > 0) || !(m1 > 0) || !(m2 > 0)) {
    return { applied: false, s, J: 0, v1: { ...v1 }, v2: { ...v2 } }
  }
  const invMassSum = 1 / m1 + 1 / m2
  const J = (2 * s) / invMassSum
  return {
    applied: true,
    s,
    J,
    v1: { x: v1.x - (J / m1) * n.x, y: v1.y - (J / m1) * n.y },
    v2: { x: v2.x + (J / m2) * n.x, y: v2.y + (J / m2) * n.y },
  }
}

/** 全场未吸收球的总动量。 */
export function totalMomentum(balls: Ball[]): Vec2 {
  let px = 0
  let py = 0
  for (const b of balls) {
    if (b.absorbed) continue
    px += b.mass * b.vel.x
    py += b.mass * b.vel.y
  }
  return { x: px, y: py }
}

/** 全场未吸收球的总动能 Σ ½mv²。 */
export function totalKinetic(balls: Ball[]): number {
  let k = 0
  for (const b of balls) {
    if (b.absorbed) continue
    k += 0.5 * b.mass * (b.vel.x * b.vel.x + b.vel.y * b.vel.y)
  }
  return k
}

// ---------------------------------------------------------------------------
// 文档校验（编辑时提示；error 阻止开局，warning 允许开局但行为受限）
// ---------------------------------------------------------------------------

export function validateMultiBallDoc(doc: MultiBallDoc): MbValidationIssue[] {
  const issues: MbValidationIssue[] = []
  const table = doc.table
  if (!(table.width > 0) || !(table.height > 0)) {
    issues.push({ severity: 'error', message: '桌面宽高必须为正数' })
  }
  if (!(table.exit.radius > 0)) {
    issues.push({ severity: 'error', message: '出口半径必须为正数', entityId: 'exit' })
  }
  if (doc.balls.length === 0) {
    issues.push({ severity: 'error', message: '至少添加一颗球' })
  }

  const entities = staticEntities(table)
  for (const b of doc.balls) {
    const label = b.name || b.id
    if (!(b.radius > 0)) issues.push({ severity: 'error', message: `球「${label}」半径必须为正数`, ballId: b.id })
    if (!(b.mass > 0)) issues.push({ severity: 'error', message: `球「${label}」质量必须为正数`, ballId: b.id })
    if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) {
      issues.push({ severity: 'error', message: `球「${label}」坐标/速度必须是有限数`, ballId: b.id })
    }
    if (b.x < -OVERLAP_EPS || b.x > table.width + OVERLAP_EPS || b.y < -OVERLAP_EPS || b.y > table.height + OVERLAP_EPS) {
      issues.push({ severity: 'error', message: `球「${label}」初始位置超出桌面范围`, ballId: b.id })
    }

    // 初始不得与实心约束（按半径外扩后的胶囊/扩边圆盘）重叠。
    for (const e of entities) {
      let gap: number
      if (isSeg(e)) {
        gap = Math.sqrt(segmentDistanceSq(b.x, b.y, e.a, e.b)) - b.radius
      } else {
        gap = Math.hypot(b.x - e.center.x, b.y - e.center.y) - e.radius - b.radius
      }
      if (gap < -OVERLAP_EPS) {
        issues.push({
          severity: 'error',
          message: `球「${label}」初始与${entityLabel(e)}重叠（需留正半径间隙）`,
          ballId: b.id,
          entityId: e.id,
        })
      }
    }

    // 出口尺寸核对：整球吸收要求 exit.radius >= ball.radius。
    if (table.exit.radius < b.radius) {
      issues.push({
        severity: 'warning',
        message: `出口半径 ${fmt(table.exit.radius)} 小于球「${label}」半径 ${fmt(b.radius)}：整颗球无法进入出口，该球无法被吸收（请加大出口半径或减小球半径）`,
        ballId: b.id,
        entityId: 'exit',
      })
    } else {
      const dExit = Math.hypot(b.x - table.exit.center.x, b.y - table.exit.center.y)
      if (dExit <= table.exit.radius - b.radius + OVERLAP_EPS) {
        issues.push({
          severity: 'error',
          message: `球「${label}」初始已处于出口整球吸收区内，请把球移到出口外`,
          ballId: b.id,
          entityId: 'exit',
        })
      }
    }
  }

  for (let i = 0; i < doc.balls.length; i += 1) {
    for (let j = i + 1; j < doc.balls.length; j += 1) {
      const a = doc.balls[i]
      const b = doc.balls[j]
      const d = Math.hypot(a.x - b.x, a.y - b.y)
      if (d < a.radius + b.radius - OVERLAP_EPS) {
        issues.push({
          severity: 'error',
          message: `球「${a.name || a.id}」与球「${b.name || b.id}」初始重叠（中心距 ${fmt(d)} < 半径和 ${fmt(a.radius + b.radius)}）`,
          ballId: a.id,
        })
      }
    }
  }
  return issues
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

/** 点到线段距离平方（与 geometry.segmentDistanceSq 同式，本地引用避免循环依赖歧义）。 */
function segmentDistanceSq(px: number, py: number, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const l2 = abx * abx + aby * aby
  let t = l2 === 0 ? 0 : ((px - a.x) * abx + (py - a.y) * aby) / l2
  t = Math.min(1, Math.max(0, t))
  const qx = a.x + abx * t
  const qy = a.y + aby * t
  return (px - qx) ** 2 + (py - qy) ** 2
}

// ---------------------------------------------------------------------------
// 候选事件
// ---------------------------------------------------------------------------

interface MbCandidate {
  key: string
  time: number // 绝对物理时刻
  kind: MbContactKind
  entityId: string
  label: string
  ballIds: string[]
  normal: Vec2
  point: Vec2
  tangent: boolean
  /** 队列代号快照：key=ballId → 生成时候选球的 gen。 */
  gens: Record<string, number>
  /** 球-球配对的有序双方（normal 从 i 指向 j）。 */
  pair?: { i: string; j: string }
}

interface QueuedEvent extends MbCandidate {
  seq: number
}

export interface MultiBallSimOptions {
  strategy?: SchedulerKind
  /** 安全阀：最多解析接触数（不属于物理模型）。 */
  maxEvents?: number
  /** 安全阀：最大物理时间（秒）。 */
  maxTime?: number
  tolerance?: number
}

type ProcessOutcome =
  | { kind: 'event'; contact: MbContact }
  | { kind: 'undetermined' }
  | { kind: 'beyond' }
  | { kind: 'idle' }

export class MultiBallSim {
  readonly doc: MultiBallDoc
  readonly table: Table
  readonly strategy: SchedulerKind
  readonly tolerance: number
  balls: Ball[]
  time = 0
  status: MbStatus = 'flying'
  contacts: MbContact[] = []
  undetermined: MbUndetermined | null = null
  limitReason: string | null = null
  stats: MbStats = emptyMbStats()
  queue: QueuedEvent[] = []

  private seqCounter = 0
  private contactIndex = 0
  private readonly maxEvents: number
  private readonly maxTime: number

  constructor(doc: MultiBallDoc, options: MultiBallSimOptions = {}) {
    this.doc = cloneMultiBallDoc(doc)
    this.table = this.doc.table
    this.strategy = options.strategy ?? 'queue'
    this.tolerance = options.tolerance ?? MB_TOLERANCE
    this.maxEvents = options.maxEvents ?? 20000
    this.maxTime = options.maxTime ?? 120
    this.balls = this.doc.balls.map((spec, i) => ({
      id: spec.id,
      name: spec.name || spec.id,
      color: spec.color || ballColor(i),
      radius: spec.radius,
      mass: spec.mass,
      pos: { x: spec.x, y: spec.y },
      vel: { x: spec.vx, y: spec.vy },
      absorbed: false,
      absorbedAt: null,
      gen: 0,
    }))
    if (this.strategy === 'queue') this.buildInitialQueue()
  }

  // ----- 基础查询 ---------------------------------------------------------

  ballById(id: string): Ball | undefined {
    return this.balls.find((b) => b.id === id)
  }

  activeBalls(): Ball[] {
    return this.balls.filter((b) => !b.absorbed)
  }

  totals(): { momentum: Vec2; kinetic: number } {
    return { momentum: totalMomentum(this.balls), kinetic: totalKinetic(this.balls) }
  }

  absorbable(id: string): boolean {
    const b = this.ballById(id)
    return !!b && this.table.exit.radius - b.radius > 0
  }

  snapshot(): MbSnapshot {
    const t = this.totals()
    return {
      time: this.time,
      status: this.status,
      strategy: this.strategy,
      balls: this.balls.map((b) => ({
        id: b.id,
        name: b.name,
        color: b.color,
        radius: b.radius,
        mass: b.mass,
        x: b.pos.x,
        y: b.pos.y,
        vx: b.vel.x,
        vy: b.vel.y,
        absorbed: b.absorbed,
        absorbedAt: b.absorbedAt,
        gen: b.gen,
      })),
      contacts: this.contacts.map((c) => ({
        ...c,
        point: { ...c.point },
        normal: { ...c.normal },
        incoming: cloneVelRecord(c.incoming),
        outgoing: cloneVelRecord(c.outgoing),
        momentumBefore: c.momentumBefore ? { ...c.momentumBefore } : null,
        momentumAfter: c.momentumAfter ? { ...c.momentumAfter } : null,
      })),
      undetermined: this.undetermined
        ? {
            ...this.undetermined,
            candidates: this.undetermined.candidates.map((c) => ({
              ...c,
              point: c.point ? { ...c.point } : null,
              normal: c.normal ? { ...c.normal } : null,
            })),
          }
        : null,
      stats: { ...this.stats },
      momentum: { ...t.momentum },
      kinetic: t.kinetic,
      absorbedCount: this.balls.filter((b) => b.absorbed).length,
      totalCount: this.balls.length,
      queueSize: this.queue.length,
      limitReason: this.limitReason,
      absorbable: Object.fromEntries(
        this.balls.map((b) => [b.id, this.table.exit.radius - b.radius > 0] as [string, boolean]),
      ),
    }
  }

  // ----- 时间推进 ---------------------------------------------------------

  /**
   * 推进恰好 dt 秒物理时间；内部按精确事件时刻解析，事件不会被步长截断。
   * 渲染循环只按固定量子调用本方法；暂停后不调用即静止。
   */
  advance(dt: number): MbAdvanceReport {
    if (!(dt >= 0)) throw new Error('MultiBallSim.advance requires dt >= 0')
    const report: MbAdvanceReport = { contacts: [], undetermined: null }
    if (this.status !== 'flying' || dt === 0) {
      report.undetermined = this.undetermined
      return report
    }
    // 安全时间上限同时约束本量子的滑行终点，避免安全阀被大步长跨过。
    const target = Math.min(this.time + dt, this.maxTime)
    while (this.status === 'flying') {
      const outcome = this.processNext(target)
      if (this.status !== 'flying') {
        report.undetermined = this.undetermined
        break
      }
      if (outcome.kind === 'event') {
        report.contacts.push(outcome.contact)
        continue
      }
      if (outcome.kind === 'undetermined') {
        report.undetermined = this.undetermined
        break
      }
      // beyond | idle：下一事件在本量子之外（或无数事件）：匀速滑行到量子边界。
      const remain = target - this.time
      if (remain > ZERO_TIME_EPS) this.advanceAll(remain)
      this.time = target
      break
    }
    if (this.status === 'flying' && this.time >= this.maxTime - 1e-9) {
      this.setLimit(`物理时间超过安全上限 ${this.maxTime}s`)
    }
    report.undetermined = this.undetermined
    return report
  }

  /** 解析恰好下一个事件（测试逐事件核对球位用）；target=null 表示不限时间。 */
  stepEvent(): ProcessOutcome {
    if (this.status !== 'flying') return { kind: 'idle' }
    return this.processNext(null)
  }

  private processNext(horizon: number | null): ProcessOutcome {
    if (this.time >= this.maxTime) {
      this.setLimit(`物理时间超过安全上限 ${this.maxTime}s`)
      return { kind: 'idle' }
    }

    let earliest: MbCandidate
    let group: MbCandidate[]

    if (this.strategy === 'queue') {
      this.pruneStale()
      if (this.queue.length === 0) return { kind: 'idle' }
      this.queue.sort((a, b) => a.time - b.time || a.seq - b.seq)
      earliest = this.queue[0]
      if (horizon !== null && earliest.time > horizon + ZERO_TIME_EPS) {
        return { kind: 'beyond' }
      }
      group = this.queue.filter((e) => e.time - earliest.time <= this.tolerance)
    } else {
      const scan = this.scanAll()
      this.stats.eventScans += 1
      if (scan.length === 0) return { kind: 'idle' }
      scan.sort((a, b) => a.time - b.time)
      earliest = scan[0]
      if (horizon !== null && earliest.time > horizon + ZERO_TIME_EPS) {
        return { kind: 'beyond' }
      }
      group = scan.filter((c) => c.time - earliest.time <= this.tolerance)
    }

    const distinctKeys = new Set(group.map((c) => c.key))
    if (distinctKeys.size > 1) {
      this.pauseUndetermined(earliest.time, group)
      return { kind: 'undetermined' }
    }

    // 到达最早事件时刻：所有球共用时钟，统一把全部球移到该时刻。
    this.advanceAll(earliest.time - this.time)
    this.time = earliest.time

    const contact = this.resolve(earliest)
    this.contacts.push(contact)
    this.contactIndex += 1
    this.stats.eventsResolved += 1

    if (this.strategy === 'queue') {
      const seq = (earliest as QueuedEvent).seq
      this.queue = this.queue.filter((e) => e.seq !== seq)
    }

    if (this.contacts.length >= this.maxEvents) {
      this.setLimit(`接触数超过安全阀 ${this.maxEvents}（不属于物理模型）`)
    } else if (this.time >= this.maxTime) {
      this.setLimit(`物理时间超过安全上限 ${this.maxTime}s`)
    }
    return { kind: 'event', contact }
  }

  private advanceAll(dt: number): void {
    if (dt === 0) return
    for (const b of this.balls) {
      if (b.absorbed) continue
      b.pos.x += b.vel.x * dt
      b.pos.y += b.vel.y * dt
    }
  }

  private setLimit(reason: string): void {
    this.status = 'contact-limit'
    this.limitReason = reason
  }

  // ----- 候选生成（queue 策略）-------------------------------------------

  private buildInitialQueue(): void {
    for (const b of this.activeBalls()) {
      for (const c of this.queryBallConstraints(b)) this.pushQueue(c)
    }
    const active = this.activeBalls()
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const c = this.queryPair(active[i], active[j])
        if (c) this.pushQueue(c)
      }
    }
    this.stats.maxQueueSize = Math.max(this.stats.maxQueueSize, this.queue.length)
  }

  private pushQueue(c: MbCandidate): void {
    const ev: QueuedEvent = { ...c, seq: (this.seqCounter += 1) }
    this.queue.push(ev)
    this.stats.candidatesGenerated += 1
  }

  /**
   * 事件解析后，只为速度改变的球重建候选：
   *  - 该球的全部静态约束/出口候选；
   *  - 所有涉及该球的球-球配对候选（每对只生成一次）。
   * 旧候选靠 gen 代号在 pruneStale 时失效，不做主动删除。
   */
  private regenerateAfter(affectedIds: string[]): void {
    const affected = new Set(affectedIds)
    for (const id of affectedIds) {
      const b = this.ballById(id)
      if (!b || b.absorbed) continue
      for (const c of this.queryBallConstraints(b)) this.pushQueue(c)
    }
    const active = this.activeBalls()
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        if (!affected.has(active[i].id) && !affected.has(active[j].id)) continue
        const c = this.queryPair(active[i], active[j])
        if (c) this.pushQueue(c)
      }
    }
    this.stats.maxQueueSize = Math.max(this.stats.maxQueueSize, this.queue.length)
  }

  /** 丢弃所有代号过期 / 球已吸收的候选，并计数（旧事件晚到的兜底）。 */
  pruneStale(): number {
    const before = this.queue.length
    this.queue = this.queue.filter((e) =>
      e.ballIds.every((id) => {
        const b = this.ballById(id)
        return !!b && !b.absorbed && e.gens[id] === b.gen
      }),
    )
    const dropped = before - this.queue.length
    this.stats.staleDiscarded += dropped
    return dropped
  }

  // ----- 全量扫描（recompute 策略 + 对比校验）-----------------------------

  private scanAll(): MbCandidate[] {
    const out: MbCandidate[] = []
    const active = this.activeBalls()
    for (const b of active) out.push(...this.queryBallConstraints(b))
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const c = this.queryPair(active[i], active[j])
        if (c) out.push(c)
      }
    }
    return out
  }

  /** 一颗球对全部静态约束 + 出口的下一事件候选（球级重求工作量单位）。 */
  private queryBallConstraints(b: Ball): MbCandidate[] {
    this.stats.ballRecomputes += 1
    const out: MbCandidate[] = []
    const gens = { [b.id]: b.gen }

    for (const e of staticEntities(this.table)) {
      this.stats.constraintSolves += 1
      if (isSeg(e)) {
        const hit = rayCapsule(b.pos, b.vel, e, b.radius)
        if (!hit) continue
        const kind: MbContactKind = e.kind === 'wall' ? 'wall' : 'segment'
        out.push({
          key: `${b.id}:${e.id}`,
          time: this.time + hit.t,
          kind,
          entityId: e.id,
          label: entityLabel(e),
          ballIds: [b.id],
          normal: { ...hit.normal },
          point: { ...hit.surfacePoint },
          tangent: hit.tangent,
          gens: { ...gens },
        })
      } else {
        const hit = rayExpandedDisc(b.pos, b.vel, e, b.radius)
        if (!hit) continue
        out.push({
          key: `${b.id}:${e.id}`,
          time: this.time + hit.t,
          kind: 'disc',
          entityId: e.id,
          label: entityLabel(e),
          ballIds: [b.id],
          normal: { ...hit.normal },
          point: { ...hit.surfacePoint },
          tangent: hit.tangent,
          gens: { ...gens },
        })
      }
    }

    // 出口（吸收，非实心）。
    this.stats.constraintSolves += 1
    const exitHit = rayExitAbsorb(b.pos, b.vel, this.table.exit, b.radius)
    if (exitHit) {
      out.push({
        key: `${b.id}:exit`,
        time: this.time + exitHit.t,
        kind: 'exit',
        entityId: 'exit',
        label: '出口',
        ballIds: [b.id],
        normal: { ...exitHit.normal },
        point: { ...exitHit.center },
        tangent: false,
        gens: { ...gens },
      })
    }
    return out
  }

  private queryPair(a: Ball, b: Ball): MbCandidate | null {
    this.stats.pairSolves += 1
    const ev = ballPairEvent(a, b)
    if (!ev) return null
    // 接触点取事件时刻两球表面相切点。
    const pa = add(a.pos, scale(a.vel, ev.t))
    const point = add(pa, scale(ev.n, a.radius))
    return {
      key: `pair:${[a.id, b.id].sort().join('|')}`,
      time: this.time + ev.t,
      kind: 'ball',
      entityId: `pair:${a.id}|${b.id}`,
      label: `球碰球 · ${a.name} ↔ ${b.name}`,
      ballIds: [a.id, b.id],
      normal: { ...ev.n },
      point,
      tangent: false,
      gens: { [a.id]: a.gen, [b.id]: b.gen },
      pair: { i: a.id, j: b.id },
    }
  }

  // ----- 未定暂停 ---------------------------------------------------------

  private pauseUndetermined(t: number, group: MbCandidate[]): void {
    // 所有球统一到暂停时刻，保证画面与物理时钟一致。
    this.advanceAll(t - this.time)
    this.time = t
    this.status = 'undetermined'
    this.stats.undeterminedCount += 1
    const sorted = [...group].sort((a, b) => a.time - b.time)
    const reason =
      `同一时刻（时间差 ≤ ${this.tolerance.toExponential(0)} 秒）有 ${new Set(group.map((c) => c.key)).size} 处独立约束接触，` +
      `多接触先后顺序未定，已暂停；不按遍历顺序强套两两碰撞公式。`
    this.undetermined = {
      time: t,
      reason,
      windowSeconds: Math.max(...group.map((c) => c.time)) - Math.min(...group.map((c) => c.time)),
      candidates: sorted.map<MbCandidateInfo>((c) => ({
        key: c.key,
        kind: c.kind,
        label: c.label,
        time: c.time,
        point: c.point ? { ...c.point } : null,
        normal: c.normal ? { ...c.normal } : null,
        ballIds: [...c.ballIds],
        reason: c.kind === 'ball' ? '球-球接触与其它约束同刻' : '多约束同刻接触',
      })),
    }
  }

  // ----- 接触解析 ---------------------------------------------------------

  private resolve(ev: MbCandidate): MbContact {
    const base = {
      index: this.contactIndex,
      time: this.time,
      kind: ev.kind,
      entityId: ev.entityId,
      entityName: ev.label,
      ballIds: [...ev.ballIds],
      point: { ...ev.point },
      normal: { ...ev.normal },
      tangent: ev.tangent,
      success: false,
      impulse: 0,
      momentumBefore: null as Vec2 | null,
      momentumAfter: null as Vec2 | null,
      kineticBefore: null as number | null,
      kineticAfter: null as number | null,
    }

    if (ev.kind === 'exit') {
      const b = this.ballById(ev.ballIds[0])!
      const incoming = { [b.id]: { ...b.vel } }
      b.absorbed = true
      b.absorbedAt = this.time
      b.gen += 1 // 使该球所有残留候选失效
      const outgoing = { [b.id]: { ...b.vel } }
      const contact: MbContact = {
        ...base,
        point: { ...b.pos },
        incoming,
        outgoing,
        success: true,
        detail: `整球进入出口（球心距 ${Math.hypot(b.pos.x - this.table.exit.center.x, b.pos.y - this.table.exit.center.y).toFixed(3)} ≤ 出口半径 ${this.table.exit.radius} − 球半径 ${b.radius}）`,
      }
      if (this.balls.every((x) => x.absorbed)) {
        this.status = 'won'
      }
      return contact
    }

    if (ev.kind === 'ball' && ev.pair) {
      const bi = this.ballById(ev.pair.i)!
      const bj = this.ballById(ev.pair.j)!
      const beforeTotals = this.totals()
      const incoming = { [bi.id]: { ...bi.vel }, [bj.id]: { ...bj.vel } }
      const result = resolveBallImpulse(bi.vel, bi.mass, bj.vel, bj.mass, ev.normal)
      bi.vel = result.v1
      bj.vel = result.v2
      bi.gen += 1
      bj.gen += 1
      const outgoing = { [bi.id]: { ...bi.vel }, [bj.id]: { ...bj.vel } }
      const afterTotals = this.totals()
      // 接触点按解析后的当前球位重算（与已推进到事件时刻的状态一致）。
      const point = add(bi.pos, scale(ev.normal, bi.radius))
      const contact: MbContact = {
        ...base,
        point,
        incoming,
        outgoing,
        impulse: result.J,
        momentumBefore: beforeTotals.momentum,
        momentumAfter: afterTotals.momentum,
        kineticBefore: beforeTotals.kinetic,
        kineticAfter: afterTotals.kinetic,
        detail: result.applied
          ? `s=${result.s.toFixed(4)} · J=${result.J.toFixed(4)} · m=${bi.mass}/${bj.mass}`
          : '法向相对速度不靠近，未施加冲量',
      }
      if (this.strategy === 'queue') this.regenerateAfter([bi.id, bj.id])
      return contact
    }

    // 静态约束（墙 / 线段胶囊 / 扩边圆盘）：镜面反射，切向不变。
    const b = this.ballById(ev.ballIds[0])!
    const incoming = { [b.id]: { ...b.vel } }
    let outVel: Vec2
    if (ev.tangent) {
      outVel = { ...b.vel } // 擦过：记录但不改速度
    } else {
      outVel = reflect(b.vel, ev.normal)
    }
    b.vel = outVel
    b.gen += 1
    const outgoing = { [b.id]: { ...b.vel } }
    const contact: MbContact = {
      ...base,
      incoming,
      outgoing,
      detail: ev.tangent ? '擦过接触：法向速度为零，速度不变' : undefined,
    }
    if (this.strategy === 'queue') this.regenerateAfter([b.id])
    return contact
  }
}

// ---------------------------------------------------------------------------
// 两种调度器的工作量对比 + 轨迹一致性校验
// ---------------------------------------------------------------------------

export interface SchedulerRunReport {
  strategy: SchedulerKind
  status: MbStatus
  time: number
  eventsResolved: number
  ballRecomputes: number
  constraintSolves: number
  pairSolves: number
  candidatesGenerated: number
  staleDiscarded: number
  contactKeys: string[]
  contactTimes: number[]
  /** 每个固定量子边界的球位快照（按量子序号对齐）。 */
  samples: Array<{ t: number; positions: Record<string, Vec2> }>
}

export interface SchedulerComparison {
  queue: SchedulerRunReport
  recompute: SchedulerRunReport
  sequencesMatch: boolean
  timesMatch: boolean
  positionsMaxDiff: number
  identical: boolean
  /** 球级重求工作量节省百分比（recompute 为基线）。 */
  recomputeWorkSavedPercent: number
  exactSolveSavedPercent: number
  note: string
}

export interface CompareSchedulersOptions {
  tick?: number
  /** 只跑到该物理时刻（秒）；缺省跑到终态或安全阀。 */
  horizon?: number
  maxSteps?: number
}

function runScheduler(doc: MultiBallDoc, strategy: SchedulerKind, opts: Required<Omit<CompareSchedulersOptions, 'horizon'>> & { horizon?: number }): SchedulerRunReport {
  const sim = new MultiBallSim(doc, { strategy })
  const tick = opts.tick
  const samples: SchedulerRunReport['samples'] = []
  let steps = 0
  while (sim.status === 'flying' && steps < opts.maxSteps) {
    if (opts.horizon !== undefined && sim.time >= opts.horizon - 1e-12) break
    sim.advance(tick)
    steps += 1
    const positions: Record<string, Vec2> = {}
    for (const b of sim.balls) positions[b.id] = { ...b.pos }
    samples.push({ t: sim.time, positions })
    if (sim.status !== 'flying') break
  }
  return {
    strategy,
    status: sim.status,
    time: sim.time,
    eventsResolved: sim.stats.eventsResolved,
    ballRecomputes: sim.stats.ballRecomputes,
    constraintSolves: sim.stats.constraintSolves,
    pairSolves: sim.stats.pairSolves,
    candidatesGenerated: sim.stats.candidatesGenerated,
    staleDiscarded: sim.stats.staleDiscarded,
    contactKeys: sim.contacts.map((c) => `${c.kind}:${c.entityId}:${c.ballIds.slice().sort().join('|')}`),
    contactTimes: sim.contacts.map((c) => c.time),
    samples,
  }
}

/**
 * 同一文档分别用 queue 与 recompute 调度跑到同一条件，
 * 比较调度重求工作量，并逐量子核对球位与接触序列（不只用汇总量）。
 */
export function compareSchedulers(doc: MultiBallDoc, options: CompareSchedulersOptions = {}): SchedulerComparison {
  const opts = { tick: options.tick ?? 1 / 240, maxSteps: options.maxSteps ?? 6000, horizon: options.horizon }
  const queue = runScheduler(doc, 'queue', opts)
  const recompute = runScheduler(doc, 'recompute', opts)

  const sequencesMatch =
    queue.contactKeys.length === recompute.contactKeys.length &&
    queue.contactKeys.every((k, i) => k === recompute.contactKeys[i])
  const timesMatch =
    queue.contactTimes.length === recompute.contactTimes.length &&
    queue.contactTimes.every((t, i) => Math.abs(t - recompute.contactTimes[i]) <= MB_TOLERANCE)

  const n = Math.min(queue.samples.length, recompute.samples.length)
  let positionsMaxDiff = 0
  for (let i = 0; i < n; i += 1) {
    const a = queue.samples[i]
    const b = recompute.samples[i]
    if (Math.abs(a.t - b.t) > 1e-9) continue
    for (const id of Object.keys(a.positions)) {
      const pa = a.positions[id]
      const pb = b.positions[id]
      if (!pb) continue
      positionsMaxDiff = Math.max(positionsMaxDiff, Math.hypot(pa.x - pb.x, pa.y - pb.y))
    }
  }

  const identical = sequencesMatch && timesMatch && positionsMaxDiff < 1e-6 && queue.status === recompute.status
  const workBase = Math.max(1, recompute.ballRecomputes)
  const solveBase = Math.max(1, recompute.constraintSolves + recompute.pairSolves)
  const recomputeWorkSavedPercent = Math.max(0, ((recompute.ballRecomputes - queue.ballRecomputes) / workBase) * 100)
  const exactSolveSavedPercent = Math.max(
    0,
    (((recompute.constraintSolves + recompute.pairSolves) - (queue.constraintSolves + queue.pairSolves)) / solveBase) * 100,
  )

  const note =
    queue.strategy === 'queue'
      ? `队列调度只重求改速球及其配对（球级重求 ${queue.ballRecomputes} 次），全量重算为 ${recompute.ballRecomputes} 次；` +
        `旧候选失效丢弃 ${queue.staleDiscarded} 个。两调度接触序列${identical ? '完全一致' : '存在差异'}，量子边界球位最大差 ${positionsMaxDiff.toExponential(2)}。`
      : ''

  return {
    queue,
    recompute,
    sequencesMatch,
    timesMatch,
    positionsMaxDiff,
    identical,
    recomputeWorkSavedPercent,
    exactSolveSavedPercent,
    note,
  }
}
