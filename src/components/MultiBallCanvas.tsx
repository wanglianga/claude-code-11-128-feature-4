import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BallSpec, MbContact, MbUndetermined, MultiBallDoc } from '../physics/multiball'
import type { Vec2 } from '../physics/geometry'
import { computeLayout, screenToDesk, type CanvasLayout } from '../render/draw'
import { drawMultiBallScene, type MbRenderBall, type MbDraft } from '../render/multiball-draw'
import { useAnimationTick } from '../runtime/useAnimationTick'
import {
  clampDesk,
  hitTestMultiBall,
  round1,
  type MbEditMode,
  type MbSelection,
} from '../state/multiBallDoc'

interface MultiBallCanvasProps {
  doc: MultiBallDoc
  renderBalls: MbRenderBall[]
  contacts: MbContact[]
  undetermined: MbUndetermined | null
  selection: MbSelection
  editMode: MbEditMode
  showGrid: boolean
  running: boolean
  frozenMismatch: string | null
  onAdvanceFrames: (deltaMs: number) => void
  onSelect: (selection: MbSelection) => void
  onAddBallAt: (p: Vec2) => void
  onAddSegment: (a: Vec2, b: Vec2) => void
  onAddDisc: (center: Vec2, radius: number) => void
  onUpdateBall: (id: string, patch: Partial<BallSpec>) => void
  onMoveBall: (id: string, p: Vec2) => void
  onUpdateObstacle: (id: string, patch: Record<string, unknown>) => void
  onTranslateObstacle: (id: string, dx: number, dy: number) => void
  onMoveExit: (center: Vec2, radius?: number) => void
}

type DragState =
  | { kind: 'new-segment'; start: Vec2; current: Vec2 }
  | { kind: 'new-disc'; start: Vec2; current: Vec2 }
  | { kind: 'ball-move'; id: string }
  | { kind: 'ball-radius'; id: string }
  | { kind: 'endpoint'; id: string; which: 'a' | 'b' }
  | { kind: 'disc-radius'; id: string }
  | { kind: 'obstacle-move'; id: string; lastDesk: Vec2 }
  | { kind: 'exit-move' }
  | { kind: 'exit-radius' }
  | null

export function MultiBallCanvas(props: MultiBallCanvasProps) {
  const {
    doc,
    renderBalls,
    contacts,
    undetermined,
    selection,
    editMode,
    showGrid,
    running,
    frozenMismatch,
    onAdvanceFrames,
    onSelect,
    onAddBallAt,
    onAddSegment,
    onAddDisc,
    onUpdateBall,
    onMoveBall,
    onUpdateObstacle,
    onTranslateObstacle,
    onMoveExit,
  } = props

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 800, height: 500 })
  const [drag, setDrag] = useState<DragState>(null)
  const dragRef = useRef<DragState>(null)
  dragRef.current = drag
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)

  useAnimationTick(onAdvanceFrames, running)

  useLayoutEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rect = entry.contentRect
        setSize({ width: Math.max(320, rect.width), height: Math.max(260, rect.height) })
      }
    })
    observer.observe(wrap)
    const rect = wrap.getBoundingClientRect()
    setSize({ width: Math.max(320, rect.width), height: Math.max(260, rect.height) })
    return () => observer.disconnect()
  }, [])

  const layout: CanvasLayout = computeLayout(size.width, size.height, doc.table, Math.min(window.devicePixelRatio || 1, 2))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = layout.dpr
    if (canvas.width !== Math.round(size.width * dpr)) canvas.width = Math.round(size.width * dpr)
    if (canvas.height !== Math.round(size.height * dpr)) canvas.height = Math.round(size.height * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const draft: MbDraft | null =
      drag && (drag.kind === 'new-segment' || drag.kind === 'new-disc')
        ? { kind: drag.kind === 'new-segment' ? 'segment' : 'disc', start: drag.start, current: drag.current }
        : null
    drawMultiBallScene(ctx, layout, {
      doc,
      balls: renderBalls,
      contacts,
      undetermined,
      selection,
      hoverId,
      showGrid,
      showHandles: editMode !== 'select' || selection.type !== 'none',
      draft,
      status: 'flying',
    })
  }, [doc, renderBalls, contacts, undetermined, selection, hoverId, showGrid, editMode, drag, layout, size.width, size.height])

  const pointerDesk = (e: React.PointerEvent<HTMLCanvasElement>): Vec2 => {
    const rect = e.currentTarget.getBoundingClientRect()
    return screenToDesk(e.clientX - rect.left, e.clientY - rect.top, layout)
  }

  const handleR = 11 / layout.scale

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const desk = pointerDesk(e)

    if (editMode === 'add-segment') {
      setDrag({ kind: 'new-segment', start: desk, current: desk })
      return
    }
    if (editMode === 'add-disc') {
      setDrag({ kind: 'new-disc', start: desk, current: desk })
      return
    }
    if (editMode === 'add-ball') {
      onAddBallAt(desk)
      return
    }

    const hit = hitTestMultiBall(doc, desk, handleR, selection)
    switch (hit.type) {
      case 'ball':
        onSelect({ type: 'ball', id: hit.id })
        setDrag({ kind: 'ball-move', id: hit.id! })
        return
      case 'ball-radius':
        onSelect({ type: 'ball', id: hit.id })
        setDrag({ kind: 'ball-radius', id: hit.id! })
        return
      case 'endpoint-a':
        onSelect({ type: 'segment', id: hit.id })
        setDrag({ kind: 'endpoint', id: hit.id!, which: 'a' })
        return
      case 'endpoint-b':
        onSelect({ type: 'segment', id: hit.id })
        setDrag({ kind: 'endpoint', id: hit.id!, which: 'b' })
        return
      case 'segment-body':
        onSelect({ type: 'segment', id: hit.id })
        setDrag({ kind: 'obstacle-move', id: hit.id!, lastDesk: desk })
        return
      case 'disc-center':
        onSelect({ type: 'disc', id: hit.id })
        setDrag({ kind: 'obstacle-move', id: hit.id!, lastDesk: desk })
        return
      case 'disc-radius':
        onSelect({ type: 'disc', id: hit.id })
        setDrag({ kind: 'disc-radius', id: hit.id! })
        return
      case 'exit':
        onSelect({ type: 'exit' })
        setDrag(e.altKey ? { kind: 'exit-radius' } : { kind: 'exit-move' })
        return
      default:
        onSelect({ type: 'none' })
        setDrag(null)
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const desk = pointerDesk(e)
    setCursor(desk)
    const current = dragRef.current
    if (!current) {
      const hit = hitTestMultiBall(doc, desk, handleR, selection)
      setHoverId(
        hit.type === 'segment-body' || hit.type === 'disc-center' || hit.type === 'endpoint-a' || hit.type === 'endpoint-b' || hit.type === 'disc-radius'
          ? hit.id ?? null
          : null,
      )
      return
    }
    switch (current.kind) {
      case 'new-segment':
      case 'new-disc':
        setDrag({ ...current, current: desk })
        return
      case 'ball-move':
        onMoveBall(current.id, desk)
        return
      case 'ball-radius': {
        const b = doc.balls.find((x) => x.id === current.id)
        if (b) {
          const r = Math.hypot(desk.x - b.x, desk.y - b.y)
          onUpdateBall(current.id, { radius: Math.max(4, round1(r)) })
        }
        return
      }
      case 'endpoint':
        onUpdateObstacle(current.id, {
          [current.which]: { x: clampDesk(desk.x, doc.table.width), y: clampDesk(desk.y, doc.table.height) },
        })
        return
      case 'disc-radius': {
        const o = doc.table.obstacles.find((x) => x.id === current.id)
        if (o && o.kind === 'disc') {
          const r = Math.hypot(desk.x - o.center.x, desk.y - o.center.y)
          onUpdateObstacle(current.id, { radius: Math.max(3, round1(r)) })
        }
        return
      }
      case 'obstacle-move': {
        const dx = desk.x - current.lastDesk.x
        const dy = desk.y - current.lastDesk.y
        if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
          onTranslateObstacle(current.id, dx, dy)
          setDrag({ ...current, lastDesk: desk })
        }
        return
      }
      case 'exit-move':
        onMoveExit(desk)
        return
      case 'exit-radius': {
        const ex = doc.table.exit.center
        onMoveExit(ex, Math.max(4, round1(Math.hypot(desk.x - ex.x, desk.y - ex.y))))
        return
      }
    }
  }

  const onPointerUp = () => {
    const current = dragRef.current
    if (current) {
      if (current.kind === 'new-segment') {
        if (Math.hypot(current.current.x - current.start.x, current.current.y - current.start.y) > 6) {
          onAddSegment(current.start, current.current)
        }
      } else if (current.kind === 'new-disc') {
        const r = Math.hypot(current.current.x - current.start.x, current.current.y - current.start.y)
        if (r > 4) onAddDisc(current.start, Math.max(3, r))
      }
    }
    setDrag(null)
  }

  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const delta = e.deltaY < 0 ? 1.06 : 1 / 1.06
    if (selection.type === 'ball' && selection.id) {
      const b = doc.balls.find((x) => x.id === selection.id)
      if (b) onUpdateBall(selection.id, { radius: Math.max(4, round1(b.radius * delta)) })
    } else if (selection.type === 'segment' && selection.id) {
      const seg = doc.table.obstacles.find((o) => o.id === selection.id)
      if (seg && seg.kind === 'segment') {
        const anchor = seg.b
        onUpdateObstacle(selection.id, {
          a: { x: anchor.x + (seg.a.x - anchor.x) * delta, y: anchor.y + (seg.a.y - anchor.y) * delta },
        })
      }
    } else if (selection.type === 'disc' && selection.id) {
      const disc = doc.table.obstacles.find((o) => o.id === selection.id)
      if (disc && disc.kind === 'disc') onUpdateObstacle(selection.id, { radius: Math.max(2, round1(disc.radius * delta)) })
    } else if (selection.type === 'exit') {
      onMoveExit(doc.table.exit.center, Math.max(4, round1(doc.table.exit.radius * delta)))
    }
  }

  const cursorStyle =
    editMode === 'add-segment' || editMode === 'add-disc' || editMode === 'add-ball'
      ? 'crosshair'
      : drag
        ? 'grabbing'
        : hoverId
          ? 'grab'
          : 'default'

  return (
    <div className="stage-card" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, cursor: cursorStyle }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          setHoverId(null)
          setCursor(null)
        }}
        onWheel={onWheel}
      />
      <div className="stage-badge">
        <span>{doc.table.width}×{doc.table.height}</span>
        <span>·</span>
        <span>半径模式</span>
        <span>·</span>
        <b>{editModeLabel(editMode)}</b>
        {cursor && (
          <>
            <span>·</span>
            <span>x {cursor.x.toFixed(0)} / y {cursor.y.toFixed(0)}</span>
          </>
        )}
      </div>
      {frozenMismatch && (
        <div className="stage-overlay">
          <div className="banner warn">
            <span className="dot" />
            <span>{frozenMismatch}</span>
          </div>
        </div>
      )}
    </div>
  )
}

function editModeLabel(mode: MbEditMode): string {
  switch (mode) {
    case 'select':
      return '选择 / 拖动球与机关'
    case 'add-segment':
      return '拖出新线段（胶囊碰撞）'
    case 'add-disc':
      return '拖出新圆盘（半径和碰撞）'
    case 'add-ball':
      return '点击放置新球'
  }
}
