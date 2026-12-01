import type { MultiBallDoc, MbContact, MbUndetermined } from '../physics/multiball'
import { isSegmentEntity } from '../physics/types'
import type { Vec2 } from '../physics/geometry'
import type { MbSelection } from '../state/multiBallDoc'
import type { CanvasLayout } from './draw'

export interface MbRenderBall {
  id: string
  name: string
  color: string
  radius: number
  mass: number
  x: number
  y: number
  vx: number
  vy: number
  absorbed?: boolean
}

export interface MbDraft {
  kind: 'segment' | 'disc'
  start: Vec2
  current: Vec2
}

export interface MbDrawView {
  doc: MultiBallDoc
  balls: MbRenderBall[]
  contacts: MbContact[]
  undetermined: MbUndetermined | null
  selection: MbSelection
  hoverId: string | null
  showGrid: boolean
  showHandles: boolean
  draft: MbDraft | null
  status: string
}

const C = {
  backdrop: '#0a0f1e',
  table: '#0f1626',
  tableEdge: '#2b3a5c',
  grid: 'rgba(110,150,220,0.085)',
  wall: '#54648a',
  wallGlow: 'rgba(84,100,138,0.35)',
  segment: '#f0b355',
  segmentGlow: 'rgba(240,179,85,0.18)',
  disc: '#ee7c68',
  discGlow: 'rgba(238,124,104,0.18)',
  exit: '#a78bfa',
  exitGlow: 'rgba(167,139,250,0.20)',
  contact: '#e2e8f0',
  ballContact: '#5eead4',
  tangent: '#facc15',
  undetermined: '#fb7185',
  selection: '#f8fafc',
}

const FONT = '600 12px "Noto Sans SC", ui-sans-serif, system-ui, sans-serif'
const MONO = '500 10px ui-monospace, Menlo, Consolas, monospace'

export function drawMultiBallScene(
  ctx: CanvasRenderingContext2D,
  layout: CanvasLayout,
  view: MbDrawView,
): void {
  const { width, height, dpr, scale, offsetX, offsetY } = layout
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, width * dpr, height * dpr)
  ctx.fillStyle = C.backdrop
  ctx.fillRect(0, 0, width * dpr, height * dpr)
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * offsetX, dpr * offsetY)

  const table = view.doc.table
  ctx.fillStyle = C.table
  ctx.fillRect(0, 0, table.width, table.height)
  if (view.showGrid) drawGrid(ctx, table.width, table.height)
  ctx.save()
  ctx.strokeStyle = C.tableEdge
  ctx.lineWidth = 2
  ctx.strokeRect(1, 1, table.width - 2, table.height - 2)
  ctx.restore()

  drawWalls(ctx, table.width, table.height)
  drawExit(ctx, view)

  for (const obstacle of table.obstacles) {
    const selected = view.selection.type === obstacle.kind && view.selection.id === obstacle.id
    const hovered = view.hoverId === obstacle.id
    if (isSegmentEntity(obstacle)) {
      drawSegment(ctx, obstacle.a, obstacle.b, selected, hovered, view.showHandles, view.selection.id === obstacle.id)
    } else {
      drawDisc(ctx, obstacle.center, obstacle.radius, selected, hovered, view.showHandles, view.selection.id === obstacle.id)
    }
  }

  drawContacts(ctx, view.contacts)
  if (view.undetermined) drawUndetermined(ctx, view.undetermined)
  drawBalls(ctx, view)
  if (view.draft) drawDraft(ctx, view.draft)
}

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const step = 60
  ctx.save()
  ctx.strokeStyle = C.grid
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = step; x < w; x += step) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, h)
  }
  for (let y = step; y < h; y += step) {
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
  }
  ctx.stroke()
  ctx.restore()
}

function drawWalls(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save()
  ctx.strokeStyle = C.wall
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  ctx.shadowColor = C.wallGlow
  ctx.shadowBlur = 8
  ctx.beginPath()
  ctx.moveTo(3, 3)
  ctx.lineTo(w - 3, 3)
  ctx.lineTo(w - 3, h - 3)
  ctx.lineTo(3, h - 3)
  ctx.closePath()
  ctx.stroke()
  ctx.restore()
}

function drawSegment(
  ctx: CanvasRenderingContext2D,
  a: Vec2,
  b: Vec2,
  selected: boolean,
  hovered: boolean,
  handles: boolean,
  isSelected: boolean,
): void {
  ctx.save()
  ctx.strokeStyle = selected ? C.selection : hovered ? '#ffd88a' : C.segment
  ctx.lineWidth = selected ? 7 : 5
  ctx.lineCap = 'round'
  ctx.shadowColor = C.segmentGlow
  ctx.shadowBlur = selected ? 14 : 6
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.stroke()
  ctx.shadowBlur = 0
  if (handles && isSelected) {
    drawHandle(ctx, a, C.selection)
    drawHandle(ctx, b, C.selection)
  }
  ctx.restore()
}

function drawDisc(
  ctx: CanvasRenderingContext2D,
  center: Vec2,
  radius: number,
  selected: boolean,
  hovered: boolean,
  handles: boolean,
  isSelected: boolean,
): void {
  ctx.save()
  ctx.fillStyle = selected ? 'rgba(248,250,252,0.18)' : hovered ? 'rgba(255,216,138,0.22)' : C.discGlow
  ctx.beginPath()
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineWidth = selected ? 6 : 4
  ctx.strokeStyle = selected ? C.selection : hovered ? '#ffd88a' : C.disc
  ctx.shadowColor = C.discGlow
  ctx.shadowBlur = selected ? 14 : 6
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(center.x - 5, center.y)
  ctx.lineTo(center.x + 5, center.y)
  ctx.moveTo(center.x, center.y - 5)
  ctx.lineTo(center.x, center.y + 5)
  ctx.stroke()
  if (handles && isSelected) {
    drawHandle(ctx, center, C.selection)
    drawHandle(ctx, { x: center.x + radius, y: center.y }, '#f7a58f', 5)
    ctx.strokeStyle = 'rgba(247,165,143,0.5)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(center.x, center.y)
    ctx.lineTo(center.x + radius, center.y)
    ctx.stroke()
  }
  ctx.restore()
}

function drawExit(ctx: CanvasRenderingContext2D, view: MbDrawView): void {
  const { center, radius } = view.doc.table.exit
  const selected = view.selection.type === 'exit'
  const tooSmall = view.balls.some((b) => !b.absorbed && radius < b.radius)
  ctx.save()

  // 每颗球的「整球进入」阈值圆（exitR - ballR），用球色虚线表示。
  for (const b of view.balls) {
    if (b.absorbed || radius - b.radius <= 0) continue
    ctx.strokeStyle = b.color
    ctx.globalAlpha = 0.32
    ctx.lineWidth = 1.2
    ctx.setLineDash([5, 6])
    ctx.beginPath()
    ctx.arc(center.x, center.y, radius - b.radius, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.globalAlpha = 1
  }

  const grad = ctx.createRadialGradient(center.x, center.y, radius * 0.1, center.x, center.y, radius)
  grad.addColorStop(0, 'rgba(196,181,253,0.55)')
  grad.addColorStop(1, 'rgba(167,139,250,0.04)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = tooSmall ? C.undetermined : selected ? C.selection : C.exit
  ctx.lineWidth = selected ? 5 : 3
  ctx.shadowColor = C.exitGlow
  ctx.shadowBlur = 14
  ctx.beginPath()
  ctx.arc(center.x, center.y, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(167,139,250,0.45)'
  ctx.lineWidth = 1
  for (const k of [0.72, 0.45]) {
    ctx.beginPath()
    ctx.arc(center.x, center.y, radius * k, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.fillStyle = 'rgba(226,216,255,0.92)'
  ctx.font = FONT
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('EXIT', center.x, center.y)
  if (tooSmall) {
    ctx.fillStyle = C.undetermined
    ctx.font = MONO
    ctx.fillText('出口小于球', center.x, center.y + radius + 12)
  }
  if (view.showHandles && selected) drawHandle(ctx, center, C.selection)
  ctx.restore()
}

function drawHandle(ctx: CanvasRenderingContext2D, p: Vec2, color: string, radius = 7): void {
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(10,15,30,0.8)'
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()
}

function drawContacts(ctx: CanvasRenderingContext2D, contacts: MbContact[]): void {
  ctx.save()
  for (const c of contacts) {
    const color = c.success ? C.exit : c.kind === 'ball' ? C.ballContact : c.tangent ? C.tangent : C.contact
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(c.point.x, c.point.y, c.success ? 6 : 4.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = 'rgba(10,15,30,0.85)'
    ctx.lineWidth = 1.2
    ctx.stroke()
    ctx.fillStyle = 'rgba(226,232,240,0.8)'
    ctx.font = MONO
    ctx.textAlign = 'left'
    ctx.textBaseline = 'bottom'
    ctx.fillText(`#${c.index}`, c.point.x + 7, c.point.y - 5)
  }
  ctx.restore()
}

function drawUndetermined(ctx: CanvasRenderingContext2D, info: MbUndetermined): void {
  ctx.save()
  for (const cand of info.candidates) {
    if (!cand.point) continue
    ctx.strokeStyle = C.undetermined
    ctx.globalAlpha = 0.75
    ctx.setLineDash([4, 4])
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(cand.point.x, cand.point.y, 12, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.globalAlpha = 1
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cand.point.x, cand.point.y, 12, 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(251,113,133,0.95)'
    ctx.font = MONO
    ctx.textAlign = 'left'
    ctx.textBaseline = 'bottom'
    ctx.fillText(cand.label, cand.point.x + 16, cand.point.y - 6)
    ctx.fillText(`t=${cand.time.toFixed(5)}s`, cand.point.x + 16, cand.point.y + 8)
  }
  ctx.restore()
}

function drawBalls(ctx: CanvasRenderingContext2D, view: MbDrawView): void {
  for (const b of view.balls) {
    if (b.absorbed) continue
    const selected = view.selection.type === 'ball' && view.selection.id === b.id
    const speed = Math.hypot(b.vx, b.vy)

    // 速度箭头（沿当前速度，长度随速度但有上下限）。
    if (speed > 1e-6) {
      const dx = b.vx / speed
      const dy = b.vy / speed
      const len = Math.min(78, Math.max(16, speed * 0.05))
      const sx = b.x + dx * (b.radius + 3)
      const sy = b.y + dy * (b.radius + 3)
      const ex = b.x + dx * (b.radius + len)
      const ey = b.y + dy * (b.radius + len)
      ctx.save()
      ctx.strokeStyle = b.color
      ctx.globalAlpha = 0.85
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(ex, ey)
      ctx.stroke()
      // 箭头头部
      const ah = 7
      ctx.beginPath()
      ctx.moveTo(ex, ey)
      ctx.lineTo(ex - dx * ah - dy * ah * 0.55, ey - dy * ah + dx * ah * 0.55)
      ctx.lineTo(ex - dx * ah + dy * ah * 0.55, ey - dy * ah - dx * ah * 0.55)
      ctx.closePath()
      ctx.fillStyle = b.color
      ctx.fill()
      ctx.restore()
    }

    ctx.save()
    ctx.shadowColor = b.color
    ctx.shadowBlur = selected ? 20 : 12
    const grad = ctx.createRadialGradient(
      b.x - b.radius * 0.35,
      b.y - b.radius * 0.4,
      b.radius * 0.15,
      b.x,
      b.y,
      b.radius,
    )
    grad.addColorStop(0, 'rgba(255,255,255,0.92)')
    grad.addColorStop(0.28, b.color)
    grad.addColorStop(1, shade(b.color, -0.28))
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = selected ? C.selection : 'rgba(10,15,30,0.85)'
    ctx.lineWidth = selected ? 2.5 : 1.5
    ctx.stroke()

    if (selected) {
      ctx.strokeStyle = 'rgba(248,250,252,0.9)'
      ctx.lineWidth = 1.5
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.radius + 4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
      drawHandle(ctx, { x: b.x + b.radius, y: b.y }, C.selection, 5)
    }

    // 名称 / 质量标签。
    ctx.font = FONT
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    ctx.fillStyle = 'rgba(226,232,240,0.92)'
    ctx.shadowColor = 'rgba(0,0,0,0.8)'
    ctx.shadowBlur = 4
    ctx.fillText(`${b.name} · m=${formatMass(b.mass)} · r=${b.radius}`, b.x, b.y - b.radius - 7)
    ctx.shadowBlur = 0
    ctx.restore()
  }
}

function drawDraft(ctx: CanvasRenderingContext2D, draft: MbDraft): void {
  ctx.save()
  ctx.strokeStyle = 'rgba(94,234,212,0.9)'
  ctx.fillStyle = 'rgba(94,234,212,0.12)'
  ctx.lineWidth = 2
  if (draft.kind === 'segment') {
    ctx.beginPath()
    ctx.moveTo(draft.start.x, draft.start.y)
    ctx.lineTo(draft.current.x, draft.current.y)
    ctx.stroke()
  } else {
    const r = Math.hypot(draft.current.x - draft.start.x, draft.current.y - draft.start.y)
    ctx.beginPath()
    ctx.arc(draft.start.x, draft.start.y, Math.max(3, r), 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

function formatMass(m: number): string {
  return Number.isInteger(m) ? String(m) : m.toFixed(1)
}

/** 把十六进制颜色压暗/提亮，用于球身渐变边缘。 */
function shade(hex: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const r = Math.round(clamp255(((n >> 16) & 255) * (1 + amount)))
  const g = Math.round(clamp255(((n >> 8) & 255) * (1 + amount)))
  const b = Math.round(clamp255((n & 255) * (1 + amount)))
  return `rgb(${r},${g},${b})`
}

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, v))
}
