import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BallSpec, MbSnapshot, MultiBallDoc, SchedulerComparison } from '../physics/multiball'
import {
  MultiBallSim,
  compareSchedulers,
  validateMultiBallDoc,
} from '../physics/multiball'
import type { Vec2 } from '../physics/geometry'
import { createCollisionEqualDoc, presetCopy } from '../levels/multiball-levels'
import {
  addBallToDoc,
  addDiscToDoc,
  addSegmentToDoc,
  moveBallInDoc,
  moveObstacleByInDoc,
  removeBallFromDoc,
  removeObstacleFromDoc,
  setExitInDoc,
  updateBallInDoc,
  updateObstacleInDoc,
  type MbEditMode,
  type MbPhase,
  type MbSelection,
} from './multiBallDoc'

export type MbSpeedPreset = 0.5 | 1 | 2 | 4

const STORAGE_KEY = 'marble-lab-multiball-doc-v1'
const STORAGE_DEBOUNCE = 350

interface MbToast {
  id: number
  text: string
  kind: 'ok' | 'error' | 'info'
}

function loadInitialDoc(): MultiBallDoc {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as MultiBallDoc
      if (parsed && parsed.table && typeof parsed.table.width === 'number' && Array.isArray(parsed.balls)) {
        return parsed
      }
    }
  } catch {
    /* 忽略损坏的本地文档，回退到内置预设 */
  }
  return createCollisionEqualDoc()
}

function phaseFromStatus(status: MbSnapshot['status']): MbPhase {
  switch (status) {
    case 'won':
      return 'won'
    case 'undetermined':
      return 'undetermined'
    case 'contact-limit':
      return 'contact-limit'
    default:
      return 'playing'
  }
}

/**
 * 多球试玩模式的集中状态。与 useLab 同样的原则：可变物理模拟器放在
 * React state 之外（ref），React 只在固定量子/事件点收到克隆快照；
 * 渲染帧循环只提供墙钟时间，物理只按固定步长推进。
 */
export function useMultiBall() {
  const [doc, setDoc] = useState<MultiBallDoc>(loadInitialDoc)
  const docRef = useRef(doc)
  docRef.current = doc

  const [selection, setSelection] = useState<MbSelection>({ type: 'none' })
  const [editMode, setEditMode] = useState<MbEditMode>('select')
  const [showGrid, setShowGrid] = useState(true)
  const [speed, setSpeed] = useState<MbSpeedPreset>(1)
  const [tickSeconds, setTickSeconds] = useState(1 / 240)
  const [phase, setPhase] = useState<MbPhase>('ready')
  const [running, setRunning] = useState(false)
  const [snap, setSnap] = useState<MbSnapshot | null>(null)
  const [sessionError, setSessionError] = useState<string[] | null>(null)
  const [comparison, setComparison] = useState<SchedulerComparison | null>(null)
  const [toast, setToast] = useState<MbToast | null>(null)
  const [rev, setRev] = useState(0)
  const [launchRev, setLaunchRev] = useState(0)

  const simRef = useRef<MultiBallSim | null>(null)
  const frozenDocRef = useRef<MultiBallDoc | null>(null)
  const remainderRef = useRef(0)
  const speedRef = useRef<MbSpeedPreset>(speed)
  speedRef.current = speed
  const tickRef = useRef(tickSeconds)
  tickRef.current = tickSeconds

  const issues = useMemo(() => validateMultiBallDoc(doc), [doc])
  const errorIssues = useMemo(() => issues.filter((i) => i.severity === 'error'), [issues])
  const warningIssues = useMemo(() => issues.filter((i) => i.severity === 'warning'), [issues])

  const showToast = useCallback((text: string, kind: MbToast['kind'] = 'info') => {
    setToast({ id: Date.now() + Math.floor(Math.random() * 1000), text, kind })
  }, [])
  const dismissToast = useCallback(() => setToast(null), [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(t)
  }, [toast])

  // 文档自动持久化（多球台为纯前端编辑产物）。
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(doc))
      } catch {
        /* 存储不可用时仅保留内存状态 */
      }
    }, STORAGE_DEBOUNCE)
    return () => window.clearTimeout(t)
  }, [doc])

  const mutateDoc = useCallback((next: MultiBallDoc, select?: MbSelection) => {
    docRef.current = next
    setDoc(next)
    setRev((r) => r + 1)
    if (select) setSelection(select)
  }, [])

  // ----- 文档编辑 ---------------------------------------------------------

  const loadPreset = useCallback((next: MultiBallDoc) => {
    const copy = presetCopy(next)
    docRef.current = copy
    setDoc(copy)
    setRev((r) => r + 1)
    simRef.current = null
    frozenDocRef.current = null
    remainderRef.current = 0
    setSnap(null)
    setRunning(false)
    setPhase('ready')
    setSessionError(null)
    setSelection({ type: 'none' })
    setEditMode('select')
  }, [])

  const addBallAt = useCallback(
    (at?: Vec2) => {
      const res = addBallToDoc(docRef.current, at)
      if (!res) {
        showToast('桌面没有足够空间放置新球：请移动/删除其他球或机关', 'error')
        return
      }
      mutateDoc(res.doc, { type: 'ball', id: res.id })
      setEditMode('select')
    },
    [mutateDoc, showToast],
  )

  const updateBall = useCallback(
    (id: string, patch: Partial<BallSpec>) => {
      mutateDoc(updateBallInDoc(docRef.current, id, patch))
    },
    [mutateDoc],
  )

  const moveBall = useCallback(
    (id: string, p: Vec2) => {
      mutateDoc(moveBallInDoc(docRef.current, id, p))
    },
    [mutateDoc],
  )

  const removeBall = useCallback(
    (id: string) => {
      mutateDoc(removeBallFromDoc(docRef.current, id), { type: 'none' })
    },
    [mutateDoc],
  )

  const addSegment = useCallback(
    (a: Vec2, b: Vec2) => {
      const res = addSegmentToDoc(docRef.current, a, b)
      mutateDoc(res.doc, { type: 'segment', id: res.id })
    },
    [mutateDoc],
  )

  const addDisc = useCallback(
    (center: Vec2, radius: number) => {
      const res = addDiscToDoc(docRef.current, center, radius)
      mutateDoc(res.doc, { type: 'disc', id: res.id })
    },
    [mutateDoc],
  )

  const updateObstacle = useCallback(
    (id: string, patch: Record<string, unknown>) => {
      mutateDoc(updateObstacleInDoc(docRef.current, id, patch))
    },
    [mutateDoc],
  )

  const translateObstacle = useCallback(
    (id: string, dx: number, dy: number) => {
      mutateDoc(moveObstacleByInDoc(docRef.current, id, dx, dy))
    },
    [mutateDoc],
  )

  const moveExit = useCallback(
    (center: Vec2, radius?: number) => {
      mutateDoc(setExitInDoc(docRef.current, center, radius), { type: 'exit' })
    },
    [mutateDoc],
  )

  const deleteSelection = useCallback(() => {
    setSelection((sel) => {
      if (sel.type === 'ball' && sel.id) {
        mutateDoc(removeBallFromDoc(docRef.current, sel.id))
      } else if ((sel.type === 'segment' || sel.type === 'disc') && sel.id) {
        mutateDoc(removeObstacleFromDoc(docRef.current, sel.id))
      }
      return { type: 'none' }
    })
  }, [mutateDoc])

  const toggleGrid = useCallback(() => setShowGrid((v) => !v), [])
  const changeSpeed = useCallback((s: MbSpeedPreset) => setSpeed(s), [])
  const changeTick = useCallback((t: number) => setTickSeconds(t), [])

  // ----- 试玩生命周期 -----------------------------------------------------

  const launch = useCallback(() => {
    const errors = validateMultiBallDoc(docRef.current).filter((i) => i.severity === 'error')
    if (errors.length > 0) {
      setSessionError(errors.map((e) => e.message))
      setRunning(false)
      return
    }
    setSessionError(null)
    const frozen = presetCopy(docRef.current)
    const sim = new MultiBallSim(frozen, { strategy: 'queue' })
    simRef.current = sim
    frozenDocRef.current = frozen
    remainderRef.current = 0
    setLaunchRev(rev)
    setSnap(sim.snapshot())
    setPhase('playing')
    setRunning(true)
  }, [rev])

  const pause = useCallback(() => {
    remainderRef.current = 0
    setRunning(false)
    const sim = simRef.current
    if (sim) {
      if (sim.status === 'flying') setPhase('paused')
      setSnap(sim.snapshot())
    }
  }, [])

  const play = useCallback(() => {
    const sim = simRef.current
    if (!sim || sim.status !== 'flying') return
    setPhase('playing')
    setRunning(true)
  }, [])

  const stepOnce = useCallback(() => {
    const sim = simRef.current
    if (!sim) return
    if (sim.status !== 'flying') {
      showToast('该局已结束，请「重开本局」或「清除试玩」后重新发射', 'error')
      return
    }
    setRunning(false)
    sim.advance(tickRef.current)
    setSnap(sim.snapshot())
    if (sim.status !== 'flying') {
      setPhase(phaseFromStatus(sim.status))
      if (sim.status === 'undetermined') {
        showToast(`接触未定，已暂停：${sim.undetermined?.reason ?? ''}`, 'error')
      } else if (sim.status === 'contact-limit') {
        showToast(sim.limitReason ?? '达到安全上限', 'error')
      } else if (sim.status === 'won') {
        showToast('全部球已被出口吸收，成功！', 'ok')
      }
    }
  }, [showToast])

  const restart = useCallback(() => {
    const frozen = frozenDocRef.current
    if (!frozen) return
    const sim = new MultiBallSim(presetCopy(frozen), { strategy: 'queue' })
    simRef.current = sim
    remainderRef.current = 0
    setSessionError(null)
    setSnap(sim.snapshot())
    setPhase('playing')
    setRunning(true)
  }, [])

  const clearSession = useCallback(() => {
    simRef.current = null
    frozenDocRef.current = null
    remainderRef.current = 0
    setSnap(null)
    setRunning(false)
    setPhase('ready')
    setSessionError(null)
  }, [])

  /**
   * 渲染帧回调：墙钟时间 × 速度折算成余量，只按固定物理量子整步推进；
   * 余量跨帧保留，后台标签页的大 delta 被钳制，不会快进物理。
   */
  const advanceFrames = useCallback(
    (deltaMs: number) => {
      const sim = simRef.current
      if (!sim || !running) return
      if (sim.status !== 'flying') {
        setRunning(false)
        return
      }
      remainderRef.current += Math.min((deltaMs / 1000) * speedRef.current, 0.5)
      const quantum = tickRef.current
      let guard = 0
      while (remainderRef.current + 1e-12 >= quantum && guard < 600) {
        sim.advance(quantum)
        remainderRef.current -= quantum
        guard += 1
        if (sim.status !== 'flying') break
      }
      if (sim.status !== 'flying') {
        setRunning(false)
        setPhase(phaseFromStatus(sim.status))
        if (sim.status === 'undetermined') {
          showToast(`接触未定，已暂停：${sim.undetermined?.reason ?? ''}`, 'error')
        } else if (sim.status === 'contact-limit') {
          showToast(sim.limitReason ?? '达到安全上限', 'error')
        } else if (sim.status === 'won') {
          showToast('全部球已被出口吸收，成功！', 'ok')
        }
      }
      setSnap(sim.snapshot())
    },
    [running, showToast],
  )

  const runComparison = useCallback(() => {
    const report = compareSchedulers(docRef.current, { horizon: 4, tick: 1 / 240, maxSteps: 6000 })
    setComparison(report)
    showToast(
      `调度对比：队列球级重求 ${report.queue.ballRecomputes} 次 / 全量重算 ${report.recompute.ballRecomputes} 次；轨迹${report.identical ? '一致' : '存在差异'}`,
      report.identical ? 'ok' : 'error',
    )
  }, [showToast])

  const hasSession = simRef.current !== null || snap !== null
  const frozenMismatch = hasSession && rev !== launchRev ? '多球台已编辑：当前试玩仍使用发射时冻结的布局。点「发射」用新布局开局，「重开本局」按冻结布局重放。' : null

  return {
    // 文档与编辑
    doc,
    issues,
    errorIssues,
    warningIssues,
    selection,
    setSelection,
    editMode,
    setEditMode,
    showGrid,
    toggleGrid,
    speed,
    changeSpeed,
    tickSeconds,
    changeTick,
    rev,
    loadPreset,
    addBallAt,
    updateBall,
    moveBall,
    removeBall,
    addSegment,
    addDisc,
    updateObstacle,
    translateObstacle,
    moveExit,
    deleteSelection,
    runComparison,
    comparison,
    // 会话与播放
    snap,
    phase,
    running,
    hasSession,
    sessionError,
    frozenMismatch,
    launch,
    pause,
    play,
    stepOnce,
    restart,
    clearSession,
    advanceFrames,
    // 提示
    toast,
    showToast,
    dismissToast,
  }
}

export type MultiBallLab = ReturnType<typeof useMultiBall>
