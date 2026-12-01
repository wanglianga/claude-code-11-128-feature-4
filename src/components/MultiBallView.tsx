import { useEffect, useMemo } from 'react'
import { useMultiBall } from '../state/useMultiBall'
import { MultiBallCanvas } from './MultiBallCanvas'
import { MultiBallSidebar } from './MultiBallSidebar'
import type { MbRenderBall } from '../render/multiball-draw'
import { ballColor } from '../physics/multiball'

export function MultiBallView() {
  const lab = useMultiBall()

  // 与单球模式一致的键盘快捷操作（输入框聚焦时不拦截）。
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return
      if (e.key === ' ') {
        e.preventDefault()
        if (!lab.hasSession) lab.launch()
        else if (lab.running) lab.pause()
        else lab.play()
      } else if (e.key === 'n' || e.key === 'N') {
        lab.stepOnce()
      } else if (e.key === 'r' || e.key === 'R') {
        if (lab.hasSession) lab.restart()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (lab.selection.type !== 'none') lab.deleteSelection()
      } else if (e.key === 'Escape') {
        lab.setSelection({ type: 'none' })
        lab.setEditMode('select')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [lab])

  // 画布渲染球：会话中用物理快照（含实时位置/吸收状态），编辑态用文档定义。
  const renderBalls: MbRenderBall[] = useMemo(() => {
    if (lab.snap) {
      return lab.snap.balls.map((b) => ({
        id: b.id,
        name: b.name,
        color: b.color,
        radius: b.radius,
        mass: b.mass,
        x: b.x,
        y: b.y,
        vx: b.vx,
        vy: b.vy,
        absorbed: b.absorbed,
      }))
    }
    return lab.doc.balls.map((b, i) => ({
      id: b.id,
      name: b.name ?? b.id,
      color: b.color ?? ballColor(i),
      radius: b.radius,
      mass: b.mass,
      x: b.x,
      y: b.y,
      vx: b.vx,
      vy: b.vy,
      absorbed: false,
    }))
  }, [lab.snap, lab.doc.balls])

  const ended = lab.phase === 'won' || lab.phase === 'undetermined' || lab.phase === 'contact-limit'

  return (
    <main className="main mb-main">
      <div className="stage-wrap">
        <div className="toolbar">
          <button className="btn primary" onClick={lab.launch} title="按当前多球台开始一局（冻结布局）">
            <span className="btn-icon">▶</span> 发射
          </button>
          <div className="toolbar-group">
            <button className="btn" disabled={!lab.hasSession || lab.running || ended} onClick={lab.play}>
              继续
            </button>
            <button className="btn" disabled={!lab.hasSession || !lab.running} onClick={lab.pause}>
              暂停
            </button>
            <button className="btn" disabled={!lab.hasSession || ended} onClick={lab.stepOnce} title="推进一个固定物理步长">
              单步
            </button>
          </div>
          <div className="toolbar-sep" />
          <div className="toolbar-group">
            <button className="btn" disabled={!lab.hasSession} onClick={lab.restart} title="按发射时冻结的布局从 t=0 重放">
              重开本局
            </button>
            <button className="btn ghost" disabled={!lab.hasSession} onClick={lab.clearSession}>
              清除试玩
            </button>
          </div>
          <div className="toolbar-sep" />
          <div className="toolbar-group">
            <button
              className="btn small danger"
              disabled={lab.selection.type === 'none'}
              onClick={lab.deleteSelection}
              title="删除选中的球或机关"
            >
              删除选中
            </button>
          </div>
          <div style={{ flex: 1 }} />
          <span className={`pill phase-pill ${phasePillClass(lab.phase, lab.hasSession)}`}>{phaseText(lab.phase, lab.hasSession)}</span>
        </div>

        {lab.sessionError && lab.sessionError.length > 0 && (
          <div className="reason">
            <b>无法发射：</b>
            {lab.sessionError.map((err) => (
              <div key={err}>· {err}</div>
            ))}
          </div>
        )}

        <MultiBallCanvas
          doc={lab.doc}
          renderBalls={renderBalls}
          contacts={lab.snap?.contacts ?? []}
          undetermined={lab.snap?.undetermined ?? null}
          selection={lab.selection}
          editMode={lab.editMode}
          showGrid={lab.showGrid}
          running={lab.running}
          frozenMismatch={lab.frozenMismatch}
          onAdvanceFrames={lab.advanceFrames}
          onSelect={lab.setSelection}
          onAddBallAt={lab.addBallAt}
          onAddSegment={lab.addSegment}
          onAddDisc={lab.addDisc}
          onUpdateBall={lab.updateBall}
          onMoveBall={lab.moveBall}
          onUpdateObstacle={lab.updateObstacle}
          onTranslateObstacle={lab.translateObstacle}
          onMoveExit={lab.moveExit}
        />
      </div>

      <MultiBallSidebar lab={lab} />

      {lab.toast && (
        <div
          className={`toast ${lab.toast.kind === 'error' ? 'error' : lab.toast.kind === 'ok' ? 'ok' : ''}`}
          onClick={lab.dismissToast}
        >
          {lab.toast.text}
        </div>
      )}
    </main>
  )
}

function phasePillClass(phase: string, hasSession: boolean): string {
  if (!hasSession) return 'cool'
  if (phase === 'won') return 'ok'
  if (phase === 'undetermined' || phase === 'contact-limit') return 'warn'
  if (phase === 'paused') return 'warm'
  return 'cool'
}

function phaseText(phase: string, hasSession: boolean): string {
  if (!hasSession) return '待发射'
  switch (phase) {
    case 'ready':
      return '已就绪'
    case 'playing':
      return '多球飞行中'
    case 'paused':
      return '已暂停'
    case 'won':
      return '全部吸收 · 成功'
    case 'undetermined':
      return '多接触未定'
    case 'contact-limit':
      return '安全上限'
    default:
      return '待发射'
  }
}
