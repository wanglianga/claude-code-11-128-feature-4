import { useEffect, useMemo, useState } from 'react'
import { useLab } from './state/useLab'
import { TableCanvas } from './components/TableCanvas'
import { Toolbar } from './components/Toolbar'
import { Sidebar } from './components/Sidebar'
import { MultiBallView } from './components/MultiBallView'

type AppMode = 'single' | 'multi'

export function App() {
  const lab = useLab()
  const [mode, setMode] = useState<AppMode>('single')

  // Keyboard shortcuts for the primary playback actions (single-ball mode).
  useEffect(() => {
    if (mode !== 'single') return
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
        lab.restart()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (lab.selection.id) lab.deleteSelected()
      } else if (e.key === 'Escape') {
        lab.setSelection({ type: 'none' })
        lab.setEditMode('select')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [lab, mode])

  const shot = useMemo(
    () =>
      lab.snapshot
        ? {
            pos: lab.snapshot.pos,
            vel: lab.snapshot.vel,
            status: lab.snapshot.status,
            contacts: lab.snapshot.contacts,
            undetermined: lab.snapshot.undetermined,
          }
        : null,
    [lab.snapshot],
  )


  return (
    <div className="app">
      <header className="header">
        <div className="brand">
          <div className="brand-mark" aria-hidden />
          <div>
            <h1>Marble Lab</h1>
            <p>弹珠物理实验室 · 质点单球 / 半径多球</p>
          </div>
        </div>
        <div className="mode-switch" role="tablist" aria-label="模式切换">
          <button
            className={`mode-btn ${mode === 'single' ? 'active' : ''}`}
            onClick={() => setMode('single')}
            role="tab"
            aria-selected={mode === 'single'}
            title="无半径质点单球：线段端点未定、宽相对比、存档"
          >
            质点单球
          </button>
          <button
            className={`mode-btn ${mode === 'multi' ? 'active' : ''}`}
            onClick={() => setMode('multi')}
            role="tab"
            aria-selected={mode === 'multi'}
            title="正半径/正质量多球：胶囊法线、球-球冲量、队列调度"
          >
            多球半径
          </button>
        </div>
        {mode === 'single' && (
          <div className="level-tabs">
            {lab.levels.map((level) => (
              <button
                key={level.id}
                className={`level-tab ${level.id === lab.activeId ? 'active' : ''}`}
                onClick={() => lab.selectLevel(level.id)}
                title={level.description}
              >
                <span className="tab-dot" />
                {level.name}
                <span className="tiny">v{level.version}</span>
              </button>
            ))}
          </div>
        )}
        <div className="header-actions">
          {mode === 'single' && (
            <button className="btn small" onClick={() => void lab.resetWorkspace()} title="恢复内置示例关卡">
              恢复示例
            </button>
          )}
        </div>
      </header>

      {lab.restoredNotice && (
        <div
          className="toast"
          style={{ borderColor: 'rgba(94,234,212,0.5)', color: '#ccfbf1' }}
          onClick={lab.dismissToast}
        >
          {lab.restoredNotice}
        </div>
      )}

      {mode === 'single' ? (
      <main className="main">
        <div className="stage-wrap">
          <Toolbar
            level={lab.activeLevel}
            phase={lab.phase}
            hasSession={lab.hasSession}
            running={lab.running}
            speed={lab.speed}
            editMode={lab.editMode}
            selectionId={lab.selection.id}
            frozenVersion={lab.sessionLevelVersion}
            onLaunch={lab.launch}
            onPlay={lab.play}
            onPause={lab.pause}
            onStep={lab.stepOnce}
            onRestart={lab.restart}
            onClear={lab.clearSession}
            onSetSpeed={lab.setSpeed}
            onSetEditMode={lab.setEditMode}
            onDeleteSelected={lab.deleteSelected}
          />
          <TableCanvas
            level={lab.activeLevel}
            shot={shot}
            trace={lab.tracePoints}
            selection={lab.selection}
            editMode={lab.editMode}
            showGrid={lab.showGrid}
            frozenMismatch={lab.frozenMismatch}
            running={lab.running}
            onSelection={lab.setSelection}
            onSetEditMode={lab.setEditMode}
            onSetEmitter={lab.setEmitterDraft}
            onTranslateObstacle={lab.translateObstacle}
            onUpdateObstacle={lab.updateObstacleDraft}
            onMoveExit={lab.moveExit}
            onCreateSegment={lab.createSegment}
            onCreateDisc={lab.createDisc}
            onAdvanceFrames={lab.advanceFrames}
          />
          {lab.sessionError && lab.sessionError.length > 0 && (
            <div className="reason">
              <b>无法发射：</b>
              {lab.sessionError.map((err) => (
                <div key={err}>· {err}</div>
              ))}
            </div>
          )}
        </div>
        <Sidebar
          level={lab.activeLevel}
          levels={lab.levels}
          selection={lab.selection}
          editMode={lab.editMode}
          showGrid={lab.showGrid}
          tickSeconds={lab.tickSeconds}
          broadPhase={lab.broadPhase}
          speed={lab.speed}
          saves={lab.saves}
          comparison={lab.comparison}
          phase={lab.phase}
          hasSession={lab.hasSession}
          snapshot={lab.snapshot}
          stepCount={lab.stepCount}
          engineStats={lab.engineStats}
          undetermined={lab.undetermined}
          onRename={lab.renameActive}
          onDescription={lab.setDescription}
          onSetEmitter={lab.setEmitterDraft}
          onUpdateObstacle={lab.updateObstacleDraft}
          onMoveExit={lab.moveExit}
          onDeleteSelected={lab.deleteSelected}
          onSetEditMode={lab.setEditMode}
          onToggleGrid={lab.toggleGrid}
          onSetBroadPhase={lab.setBroadPhase}
          onSetSpeed={lab.setSpeed}
          onSetTick={lab.setTickSeconds}
          onCompare={lab.runComparison}
          onSave={lab.saveShot}
          onRestore={lab.restoreSave}
          onDeleteSave={lab.removeSave}
          onDuplicate={lab.duplicateLevel}
          onDeleteLevel={() => lab.deleteLevel(lab.activeId)}
          onAddLevel={lab.addLevel}
          onToast={lab.showToast}
        />
      </main>
      ) : (
        <MultiBallView />
      )}

      {mode === 'single' && lab.toast && (
        <div className={`toast ${lab.toast.kind === 'error' ? 'error' : lab.toast.kind === 'ok' ? 'ok' : ''}`} onClick={lab.dismissToast}>
          {lab.toast.text}
        </div>
      )}
    </div>
  )
}
