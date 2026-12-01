import type { MultiBallDoc, BallSpec } from '../physics/multiball'
import { ballColor } from '../physics/multiball'
import { isSegmentEntity } from '../physics/types'
import type { Vec2 } from '../physics/geometry'
import { findFreeBallSpot } from '../levels/multiball-levels'

export type MbEditMode = 'select' | 'add-segment' | 'add-disc' | 'add-ball'

export interface MbSelection {
  type: 'none' | 'ball' | 'segment' | 'disc' | 'exit'
  id?: string
}

export type MbPhase = 'ready' | 'playing' | 'paused' | 'won' | 'undetermined' | 'contact-limit'

let mbIdCounter = 0
export function mbUid(prefix: string): string {
  mbIdCounter += 1
  return `${prefix}-${Date.now().toString(36)}-${mbIdCounter}`
}

export function clampDesk(v: number, max: number): number {
  return Math.max(0, Math.min(max, v))
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

/** 新增一颗球；优先找不重叠空位，找不到则返回 null。 */
export function addBallToDoc(doc: MultiBallDoc, at?: Vec2): { doc: MultiBallDoc; id: string } | null {
  const radius = 16
  const spot = at ?? findFreeBallSpot(doc, radius)
  if (!spot) return null
  const id = mbUid('mb-ball')
  const spec: BallSpec = {
    id,
    name: `球 ${doc.balls.length + 1}`,
    color: ballColor(doc.balls.length),
    radius,
    mass: 1,
    x: round1(clampDesk(spot.x, doc.table.width)),
    y: round1(clampDesk(spot.y, doc.table.height)),
    vx: 200,
    vy: 0,
  }
  return { doc: { ...doc, balls: [...doc.balls, spec] }, id }
}

export function updateBallInDoc(doc: MultiBallDoc, id: string, patch: Partial<BallSpec>): MultiBallDoc {
  return {
    ...doc,
    balls: doc.balls.map((b) => (b.id === id ? { ...b, ...patch } : b)),
  }
}

export function moveBallInDoc(doc: MultiBallDoc, id: string, p: Vec2): MultiBallDoc {
  return updateBallInDoc(doc, id, {
    x: round1(clampDesk(p.x, doc.table.width)),
    y: round1(clampDesk(p.y, doc.table.height)),
  })
}

export function removeBallFromDoc(doc: MultiBallDoc, id: string): MultiBallDoc {
  return { ...doc, balls: doc.balls.filter((b) => b.id !== id) }
}

export function addSegmentToDoc(doc: MultiBallDoc, a: Vec2, b: Vec2): { doc: MultiBallDoc; id: string } {
  const id = mbUid('mb-seg')
  const seg = {
    id,
    kind: 'segment' as const,
    name: '线段',
    a: { x: round1(clampDesk(a.x, doc.table.width)), y: round1(clampDesk(a.y, doc.table.height)) },
    b: { x: round1(clampDesk(b.x, doc.table.width)), y: round1(clampDesk(b.y, doc.table.height)) },
  }
  return { doc: { ...doc, table: { ...doc.table, obstacles: [...doc.table.obstacles, seg] } }, id }
}

export function addDiscToDoc(doc: MultiBallDoc, center: Vec2, radius: number): { doc: MultiBallDoc; id: string } {
  const id = mbUid('mb-disc')
  const disc = {
    id,
    kind: 'disc' as const,
    name: '圆盘',
    center: { x: round1(clampDesk(center.x, doc.table.width)), y: round1(clampDesk(center.y, doc.table.height)) },
    radius: Math.max(3, round1(radius)),
  }
  return { doc: { ...doc, table: { ...doc.table, obstacles: [...doc.table.obstacles, disc] } }, id }
}

export function updateObstacleInDoc(doc: MultiBallDoc, id: string, patch: Record<string, unknown>): MultiBallDoc {
  return {
    ...doc,
    table: {
      ...doc.table,
      obstacles: doc.table.obstacles.map((o) => (o.id === id ? ({ ...o, ...patch } as typeof o) : o)),
    },
  }
}

export function moveObstacleByInDoc(doc: MultiBallDoc, id: string, dx: number, dy: number): MultiBallDoc {
  return {
    ...doc,
    table: {
      ...doc.table,
      obstacles: doc.table.obstacles.map((o) => {
        if (o.id !== id) return o
        if (isSegmentEntity(o)) {
          return { ...o, a: { x: o.a.x + dx, y: o.a.y + dy }, b: { x: o.b.x + dx, y: o.b.y + dy } }
        }
        return { ...o, center: { x: o.center.x + dx, y: o.center.y + dy } }
      }),
    },
  }
}

export function removeObstacleFromDoc(doc: MultiBallDoc, id: string): MultiBallDoc {
  return {
    ...doc,
    table: { ...doc.table, obstacles: doc.table.obstacles.filter((o) => o.id !== id) },
  }
}

export function setExitInDoc(doc: MultiBallDoc, center: Vec2, radius?: number): MultiBallDoc {
  return {
    ...doc,
    table: {
      ...doc.table,
      exit: {
        center: { x: round1(clampDesk(center.x, doc.table.width)), y: round1(clampDesk(center.y, doc.table.height)) },
        radius: Math.max(2, round1(radius ?? doc.table.exit.radius)),
      },
    },
  }
}

export function removeSelection(doc: MultiBallDoc, selection: MbSelection): MultiBallDoc {
  if (selection.type === 'ball' && selection.id) return removeBallFromDoc(doc, selection.id)
  if ((selection.type === 'segment' || selection.type === 'disc') && selection.id) {
    return removeObstacleFromDoc(doc, selection.id)
  }
  return doc
}

// ---------------------------------------------------------------------------
// 画布命中测试
// ---------------------------------------------------------------------------

export type MbHitType =
  | 'ball'
  | 'ball-radius'
  | 'endpoint-a'
  | 'endpoint-b'
  | 'segment-body'
  | 'disc-center'
  | 'disc-radius'
  | 'exit'
  | 'exit-radius'
  | 'none'

export interface MbHit {
  type: MbHitType
  id?: string
}

function pointSegDist(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x
  const aby = b.y - a.y
  const l2 = abx * abx + aby * aby
  let t = l2 === 0 ? 0 : ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t))
}

/** 多球画布命中测试（desk 坐标；handleR 为手柄在 desk 单位下的半径）。 */
export function hitTestMultiBall(doc: MultiBallDoc, p: Vec2, handleR: number, selection: MbSelection): MbHit {
  // 选中球的半径手柄优先。
  if (selection.type === 'ball' && selection.id) {
    const b = doc.balls.find((x) => x.id === selection.id)
    if (b) {
      const hx = b.x + b.radius
      if (Math.hypot(p.x - hx, p.y - b.y) <= Math.max(handleR, 8)) return { type: 'ball-radius', id: b.id }
      if (Math.hypot(p.x - b.x, p.y - b.y) <= Math.max(b.radius, 10)) return { type: 'ball', id: b.id }
    }
  }
  // 球（后加入的在上层）。
  for (let i = doc.balls.length - 1; i >= 0; i -= 1) {
    const b = doc.balls[i]
    if (Math.hypot(p.x - b.x, p.y - b.y) <= Math.max(b.radius, 12 / 1)) {
      return { type: 'ball', id: b.id }
    }
  }
  // 选中线段的端点。
  if (selection.type === 'segment' && selection.id) {
    const seg = doc.table.obstacles.find((o) => o.id === selection.id && o.kind === 'segment')
    if (seg && seg.kind === 'segment') {
      if (Math.hypot(p.x - seg.a.x, p.y - seg.a.y) <= handleR) return { type: 'endpoint-a', id: seg.id }
      if (Math.hypot(p.x - seg.b.x, p.y - seg.b.y) <= handleR) return { type: 'endpoint-b', id: seg.id }
    }
  }
  if (selection.type === 'disc' && selection.id) {
    const disc = doc.table.obstacles.find((o) => o.id === selection.id && o.kind === 'disc')
    if (disc && disc.kind === 'disc') {
      const hx = disc.center.x + disc.radius
      if (Math.hypot(p.x - hx, p.y - disc.center.y) <= handleR) return { type: 'disc-radius', id: disc.id }
    }
  }
  // 机关。
  for (let i = doc.table.obstacles.length - 1; i >= 0; i -= 1) {
    const o = doc.table.obstacles[i]
    if (isSegmentEntity(o)) {
      if (pointSegDist(p, o.a, o.b) <= Math.max(8, handleR)) return { type: 'segment-body', id: o.id }
    } else if (Math.hypot(p.x - o.center.x, p.y - o.center.y) <= o.radius + Math.max(4, handleR / 2)) {
      return { type: 'disc-center', id: o.id }
    }
  }
  // 出口（Alt 拖半径由画布在 down 时结合 altKey 判断）。
  const ex = doc.table.exit
  if (Math.hypot(p.x - ex.center.x, p.y - ex.center.y) <= Math.max(ex.radius, 12)) {
    return { type: 'exit', id: 'exit' }
  }
  return { type: 'none' }
}
