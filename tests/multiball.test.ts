import { describe, expect, it } from 'vitest'
import {
  MultiBallSim,
  compareSchedulers,
  rayCapsule,
  rayExitAbsorb,
  rayExpandedDisc,
  resolveBallImpulse,
  validateMultiBallDoc,
  totalKinetic,
  totalMomentum,
  type MbContact,
  type MultiBallDoc,
  type BallSpec,
} from '../src/physics/multiball'
import {
  createCollisionEqualDoc,
  createMassRatioDoc,
  createSchedulerStressDoc,
  createEmptyMultiBallDoc,
  presetCopy,
} from '../src/levels/multiball-levels'
import { createEngine, createInitialState, advanceBy } from '../src/physics/engine'
import type { Obstacle, Table } from '../src/physics/types'

// ---------------------------------------------------------------------------
// 测试夹具
// ---------------------------------------------------------------------------

function makeDoc(
  balls: BallSpec[],
  obstacles: Obstacle[] = [],
  exit: { x: number; y: number; r: number } = { x: 900, y: 550, r: 24 },
  size: { w: number; h: number } = { w: 960, h: 600 },
): MultiBallDoc {
  const table: Table = {
    width: size.w,
    height: size.h,
    exit: { center: { x: exit.x, y: exit.y }, radius: exit.r },
    obstacles,
  }
  return { id: 'test-mb', name: '测试多球台', table, balls }
}

function spec(partial: Partial<BallSpec> & { id: string; x: number; y: number }): BallSpec {
  return {
    name: partial.id,
    radius: 16,
    mass: 1,
    vx: 0,
    vy: 0,
    ...partial,
  }
}

/** 以固定 1/240 量子推进若干秒（与 UI 帧循环同一调用方式）。 */
function runTicks(sim: MultiBallSim, seconds: number, tick = 1 / 240): void {
  const steps = Math.round(seconds / tick)
  for (let i = 0; i < steps; i += 1) {
    if (sim.status !== 'flying') break
    sim.advance(tick)
  }
}

function contactSignature(c: MbContact): string {
  return `${c.kind}:${c.entityId}:${c.ballIds.slice().sort().join('|')}@${c.time.toFixed(9)}`
}

function findBallContact(sim: MultiBallSim): MbContact {
  const c = sim.contacts.find((x) => x.kind === 'ball')
  if (!c) throw new Error('expected a ball-ball contact')
  return c
}

/** 逐事件推进，直到解析出第一个球-球接触并停在该事件时刻。 */
function stepUntilBallContact(sim: MultiBallSim, maxEvents = 30): MbContact {
  for (let i = 0; i < maxEvents; i += 1) {
    const out = sim.stepEvent()
    if (out.kind !== 'event') break
    if (out.contact.kind === 'ball') return out.contact
  }
  return findBallContact(sim)
}

// ---------------------------------------------------------------------------
// 1. 题面冲量公式：字面数值核对
// ---------------------------------------------------------------------------

describe('题面冲量公式（严格按给定公式）', () => {
  it('m1=1,m2=3,v1=4,v2=0 同线接触 → v1=-2, v2=+2，J=6', () => {
    const r = resolveBallImpulse({ x: 4, y: 0 }, 1, { x: 0, y: 0 }, 3, { x: 1, y: 0 })
    expect(r.applied).toBe(true)
    expect(r.s).toBeCloseTo(4, 12)
    expect(r.J).toBeCloseTo(6, 12) // 2*4 / (1 + 1/3) = 6
    expect(r.v1.x).toBeCloseTo(-2, 12)
    expect(r.v1.y).toBeCloseTo(0, 12)
    expect(r.v2.x).toBeCloseTo(2, 12)
    expect(r.v2.y).toBeCloseTo(0, 12)

    // 总动量 4 与总动能 8 前后一致（仅作记录核对，不替代逐球断言）。
    const pBefore = 1 * 4 + 3 * 0
    const pAfter = 1 * r.v1.x + 3 * r.v2.x
    expect(pAfter).toBeCloseTo(pBefore, 12)
    const kBefore = 0.5 * 1 * 4 * 4
    const kAfter = 0.5 * 1 * (r.v1.x ** 2) + 0.5 * 3 * (r.v2.x ** 2)
    expect(kAfter).toBeCloseTo(kBefore, 12)
    expect(kAfter).toBeCloseTo(8, 12)
  })

  it('等质量两球正面对撞交换速度（±300 → ∓300）', () => {
    // n 从球1（左）指向球2（右），接触时 n=(1,0)。
    const r = resolveBallImpulse({ x: 300, y: 0 }, 1, { x: -300, y: 0 }, 1, { x: 1, y: 0 })
    expect(r.applied).toBe(true)
    expect(r.J).toBeCloseTo(600, 9)
    expect(r.v1.x).toBeCloseTo(-300, 9)
    expect(r.v2.x).toBeCloseTo(300, 9)
    // 切向分量不变（本算例切向为 0）。
    expect(r.v1.y).toBe(0)
    expect(r.v2.y).toBe(0)
  })

  it('s<=0（正在分离/静止背离）时不施加冲量', () => {
    const separating = resolveBallImpulse({ x: -1, y: 0 }, 1, { x: 1, y: 0 }, 1, { x: 1, y: 0 })
    expect(separating.applied).toBe(false)
    expect(separating.J).toBe(0)
    expect(separating.v1.x).toBe(-1)
    expect(separating.v2.x).toBe(1)

    const stationary = resolveBallImpulse({ x: 0, y: 0 }, 1, { x: 0, y: 0 }, 1, { x: 1, y: 0 })
    expect(stationary.applied).toBe(false)
  })

  it('斜向碰撞只改变法向分量，切向分量保持', () => {
    // n=(1,0)；球1 速度 (3,4)，球2 静止，m 相等。
    const r = resolveBallImpulse({ x: 3, y: 4 }, 1, { x: 0, y: 0 }, 1, { x: 1, y: 0 })
    expect(r.v1.x).toBeCloseTo(0, 12) // 法向交换给静止球
    expect(r.v1.y).toBe(4) // 切向不变
    expect(r.v2.x).toBeCloseTo(3, 12)
    expect(r.v2.y).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 2. 端到端球-球碰撞：逐球位置验证（禁止穿过后继续原路线）
// ---------------------------------------------------------------------------

describe('多球端到端碰撞与逐球位置', () => {
  it('等质量正面相撞：精确接触时刻、接触球位、速度交换、随后彼此分离', () => {
    const sim = new MultiBallSim(presetCopy(createCollisionEqualDoc()), { strategy: 'queue' })
    const c = stepUntilBallContact(sim)

    // 接触时刻 t=(600-300-32)/600 = 268/600。
    expect(c.time).toBeCloseTo(268 / 600, 10)
    const b1 = sim.ballById('b1')!
    const b2 = sim.ballById('b2')!
    // stepEvent 在事件时刻停下：所有球位于精确接触位置。
    expect(b1.pos.x).toBeCloseTo(300 + 300 * (268 / 600), 9) // 434
    expect(b2.pos.x).toBeCloseTo(600 - 300 * (268 / 600), 9) // 466
    expect(Math.hypot(b2.pos.x - b1.pos.x, b2.pos.y - b1.pos.y)).toBeCloseTo(32, 9)
    // 速度已交换。
    expect(b1.vel.x).toBeCloseTo(-300, 9)
    expect(b2.vel.x).toBeCloseTo(300, 9)

    // 推进到 t=1.0s（碰撞后、撞墙前）：逐球解析位置核对。
    sim.advance(1.0 - sim.time)
    const dtAfter = 1.0 - 268 / 600
    expect(b1.pos.x).toBeCloseTo(434 - 300 * dtAfter, 7) // 向左
    expect(b2.pos.x).toBeCloseTo(466 + 300 * dtAfter, 7) // 向右
    expect(b1.pos.x).toBeLessThan(434)
    expect(b2.pos.x).toBeGreaterThan(466)
    // 若错误地“互相穿过”，t=1.0 时两球会在 ~494 / ~406（已交叉）；
    // 实际球路是交换趋势后的 268 / 632，距离持续增大。
    expect(Math.hypot(b2.pos.x - b1.pos.x, b2.pos.y - b1.pos.y)).toBeGreaterThan(300)

    // 接触记录里的动量/动能前后值。
    expect(c.momentumBefore).not.toBeNull()
    expect(c.kineticBefore).not.toBeNull()
    expect(c.kineticAfter!).toBeCloseTo(c.kineticBefore!, 9)
  })

  it('质量 1:3、速度 240:0 的同线接触 → -120 与 +120（字面 4/0 → -2/2 的 ×60）', () => {
    const sim = new MultiBallSim(presetCopy(createMassRatioDoc()), { strategy: 'queue' })
    const c = stepUntilBallContact(sim)
    expect(c.ballIds[0]).toBe('light')
    expect(c.ballIds[1]).toBe('heavy')
    // t=(560-260-32)/240 = 268/240。
    expect(c.time).toBeCloseTo(268 / 240, 10)
    const light = sim.ballById('light')!
    const heavy = sim.ballById('heavy')!
    expect(light.pos.x).toBeCloseTo(260 + 240 * (268 / 240), 9) // 528
    expect(heavy.pos.x).toBeCloseTo(560, 9)
    expect(light.vel.x).toBeCloseTo(-120, 8)
    expect(heavy.vel.x).toBeCloseTo(120, 8)
    // 全场总动量/动能守恒（记录值与直接计算一致）。
    const { momentum, kinetic } = sim.totals()
    expect(momentum.x).toBeCloseTo(1 * -120 + 3 * 120, 9) // 240 = 初始 1*240
    expect(kinetic).toBeCloseTo(0.5 * 1 * 240 ** 2, 6)
    expect(c.momentumBefore!.x).toBeCloseTo(240, 9)
    expect(c.momentumAfter!.x).toBeCloseTo(240, 9)
    expect(c.kineticBefore!).toBeCloseTo(c.kineticAfter!, 6)
  })

  it('等质量预设完整跑通：两球都被出口整球吸收后才 won，吸收顺序与时刻合理', () => {
    const sim = new MultiBallSim(presetCopy(createCollisionEqualDoc()), { strategy: 'queue' })
    runTicks(sim, 8)
    expect(sim.status).toBe('won')
    expect(sim.balls.every((b) => b.absorbed)).toBe(true)
    const exits = sim.contacts.filter((c) => c.kind === 'exit')
    expect(exits).toHaveLength(2)
    expect(exits.map((c) => c.ballIds[0])).toEqual(['b2', 'b1']) // 右球先入，左球撞墙折返后入
    // b2 吸收时刻 ≈ 碰撞 0.4467 + (856-466)/300 = 1.7467。
    expect(exits[0].time).toBeGreaterThan(1.7)
    expect(exits[0].time).toBeLessThan(1.8)
    // b1 经左墙折返后吸收 ≈ 4.64。
    expect(exits[1].time).toBeGreaterThan(4.4)
    expect(exits[1].time).toBeLessThan(4.8)
    // 左墙反弹确实发生且只一次。
    const wallHits = sim.contacts.filter((c) => c.kind === 'wall' && c.ballIds[0] === 'b1')
    expect(wallHits.length).toBe(1)
    expect(wallHits[0].outgoing['b1'].x).toBeCloseTo(300, 6)
  })

  it('只有部分球被吸收时仍为 flying，全部吸收才 won', () => {
    // a 飞向右侧大出口；b 静止在左下角且路线无关。
    const doc = makeDoc(
      [
        spec({ id: 'a', x: 200, y: 300, vx: 500 }),
        spec({ id: 'b', x: 120, y: 520, vx: 0, vy: 0 }),
      ],
      [],
      { x: 880, y: 300, r: 40 },
    )
    const sim = new MultiBallSim(doc, { strategy: 'queue', maxTime: 5 })
    let exitContact: MbContact | null = null
    for (let i = 0; i < 100 && sim.status === 'flying'; i += 1) {
      const out = sim.stepEvent()
      if (out.kind === 'event' && out.contact.kind === 'exit') {
        exitContact = out.contact
        break
      }
      if (out.kind !== 'event') break
    }
    expect(exitContact).not.toBeNull()
    expect(exitContact!.ballIds[0]).toBe('a')
    expect(sim.status).toBe('flying') // 还有 b 未吸收
    expect(sim.ballById('b')!.absorbed).toBe(false)
    runTicks(sim, 6)
    expect(sim.status).toBe('contact-limit') // 静止球永远不会被吸收 → 安全阀
    expect(sim.limitReason).toContain('时间')
    expect(sim.contacts.some((c) => c.success)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// 3. 半径模式几何：胶囊实际法线 / 扩边圆盘 / 整球吸收
// ---------------------------------------------------------------------------

describe('半径模式碰撞几何', () => {
  it('球心正对线段圆帽（沿线段延长线撞上端点）使用圆帽实际径向法线并反弹', () => {
    const seg: Obstacle = { id: 'cap', kind: 'segment', name: '竖线', a: { x: 500, y: 300 }, b: { x: 500, y: 500 } }
    // 球从正上方沿 x=500 直下，射线穿过 A 端圆心方向；r=16。
    const hit = rayCapsule({ x: 500, y: 100 }, { x: 0, y: 400 }, seg as never, 16)
    expect(hit).not.toBeNull()
    expect(hit!.feature).toBe('cap-a')
    expect(hit!.t).toBeCloseTo((284 - 100) / 400, 9) // 球心到达 A 上方 16 处 y=284
    expect(hit!.normal.x).toBeCloseTo(0, 9)
    expect(hit!.normal.y).toBeCloseTo(-1, 9) // 端点 → 球心的实际法线（向上）
    expect(hit!.surfacePoint).toEqual({ x: 500, y: 284 })

    // 端到端：模拟器中该接触是确定的线段反射，而不是未定。
    const doc = makeDoc([spec({ id: 'q', x: 500, y: 100, vy: 400, radius: 16 })], [seg])
    const sim = new MultiBallSim(doc, { strategy: 'queue' })
    const out = sim.stepEvent()
    expect(out.kind).toBe('event')
    const contact = (out as { contact: MbContact }).contact
    expect(contact.kind).toBe('segment')
    expect(contact.normal.y).toBeCloseTo(-1, 8)
    expect(contact.outgoing['q'].y).toBeCloseTo(-400, 6)

    // 对照：同一几何在旧的质点引擎中是「共线/端点」→ undetermined 暂停。
    const pointTable: Table = {
      width: 960,
      height: 600,
      exit: { center: { x: 900, y: 550 }, radius: 24 },
      obstacles: [seg],
    }
    const state = createInitialState({ x: 500, y: 100 }, { x: 0, y: 400 })
    const engine = createEngine(pointTable, state)
    advanceBy(engine, 1)
    expect(state.status).toBe('undetermined')
    expect(state.undetermined).not.toBeNull()
  })

  it('水平射线正对竖直段端点（垂直于线段）在圆帽/直边接缝处取同一实际法线', () => {
    const seg: Obstacle = { id: 'edge', kind: 'segment', a: { x: 400, y: 300 }, b: { x: 400, y: 600 } }
    const hit = rayCapsule({ x: 100, y: 300 }, { x: 600, y: 0 }, seg as never, 16)
    expect(hit).not.toBeNull()
    expect(hit!.t).toBeCloseTo(284 / 600, 9) // (400-16-100)/600
    expect(hit!.normal.x).toBeCloseTo(-1, 9)
    expect(hit!.normal.y).toBeCloseTo(0, 9)
  })

  it('球心碰实心圆盘等价于碰半径 (圆盘半径+球半径) 的圆', () => {
    const disc: Obstacle = { id: 'd', kind: 'disc', name: '圆盘', center: { x: 400, y: 300 }, radius: 60 }
    const hit = rayExpandedDisc({ x: 100, y: 300 }, { x: 500, y: 0 }, disc as never, 20)
    expect(hit).not.toBeNull()
    expect(hit!.t).toBeCloseTo((400 - 80 - 100) / 500, 9) // 扩边半径 80
    expect(hit!.normal.x).toBeCloseTo(-1, 9)
    expect(hit!.surfacePoint.x).toBeCloseTo(340, 9) // 圆盘表面点 400-60
  })

  it('出口按整球进入判定：d ≤ exitR - ballR；出口比球小则不可能吸收', () => {
    const exit = { center: { x: 800, y: 300 }, radius: 40 }
    const hit = rayExitAbsorb({ x: 100, y: 300 }, { x: 600, y: 0 }, exit, 16)
    expect(hit).not.toBeNull()
    expect(hit!.t).toBeCloseTo((800 - 24 - 100) / 600, 9) // 阈值半径 24
    // 到达出口原边界（球心 x=760，t=1.1）时整球尚未进入，吸收事件更晚（t≈1.1267）。
    const tReachExitRim = (800 - 40 - 100) / 600
    expect(hit!.t).toBeGreaterThan(tReachExitRim)
    const impossible = rayExitAbsorb({ x: 100, y: 300 }, { x: 600, y: 0 }, { center: { x: 800, y: 300 }, radius: 10 }, 16)
    expect(impossible).toBeNull()
  })

  it('文档校验：出口小于球给出编辑提示（warning），重叠/非正半径为 error', () => {
    const tooSmallExit = makeDoc(
      [spec({ id: 'big', x: 200, y: 300, radius: 30, vx: 100 })],
      [],
      { x: 800, y: 300, r: 20 },
    )
    const issues = validateMultiBallDoc(tooSmallExit)
    const warn = issues.find((i) => i.severity === 'warning')
    expect(warn).toBeTruthy()
    expect(warn!.message).toContain('无法被吸收')
    expect(new MultiBallSim(tooSmallExit).absorbable('big')).toBe(false)

    const overlapBalls = makeDoc([
      spec({ id: 'a', x: 400, y: 300, radius: 20 }),
      spec({ id: 'b', x: 405, y: 300, radius: 20 }),
    ])
    expect(validateMultiBallDoc(overlapBalls).some((i) => i.severity === 'error' && i.message.includes('初始重叠'))).toBe(true)

    const overlapSolid = makeDoc(
      [spec({ id: 'q', x: 400, y: 300, radius: 16 })],
      [{ id: 's', kind: 'segment', name: '线', a: { x: 400, y: 200 }, b: { x: 400, y: 400 } }],
    )
    expect(validateMultiBallDoc(overlapSolid).some((i) => i.severity === 'error')).toBe(true)

    // 三个内置运动预设均无 error。
    for (const d of [createCollisionEqualDoc(), createMassRatioDoc(), createSchedulerStressDoc()]) {
      expect(validateMultiBallDoc(d).filter((i) => i.severity === 'error')).toEqual([])
    }
  })
})

// ---------------------------------------------------------------------------
// 4. 同刻多约束 → 暂停为多接触未定
// ---------------------------------------------------------------------------

describe('同刻多约束暂停', () => {
  it('三球同时相碰（A-B 与 B-C 同刻）→ undetermined，不施加任何冲量、时刻同步', () => {
    const doc = makeDoc([
      spec({ id: 'A', x: 300, y: 300, vx: 300 }),
      spec({ id: 'B', x: 480, y: 300, mass: 1, vx: 0 }),
      spec({ id: 'C', x: 660, y: 300, vx: -300 }),
    ])
    for (const strategy of ['queue', 'recompute'] as const) {
      const sim = new MultiBallSim(presetCopy(doc), { strategy })
      const out = sim.stepEvent()
      expect(out.kind).toBe('undetermined')
      expect(sim.status).toBe('undetermined')
      expect(sim.contacts).toHaveLength(0) // 没有任何两两公式被强行套用
      const u = sim.undetermined!
      expect(u.time).toBeCloseTo(148 / 300, 9)
      const keys = new Set(u.candidates.map((c) => c.key))
      expect(keys.size).toBe(2)
      expect([...keys].sort()).toEqual(['pair:A|B', 'pair:B|C'])
      expect(u.windowSeconds).toBeLessThanOrEqual(1e-9)
      // 所有球被统一推进到同一暂停时刻，位置与解析一致、速度未改。
      expect(sim.ballById('A')!.pos.x).toBeCloseTo(448, 8)
      expect(sim.ballById('B')!.pos.x).toBeCloseTo(480, 8)
      expect(sim.ballById('C')!.pos.x).toBeCloseTo(512, 8)
      expect(sim.ballById('A')!.vel.x).toBe(300)
      expect(sim.ballById('C')!.vel.x).toBe(-300)
      // 终态：再次 step 不产生新事件。
      expect(sim.stepEvent().kind).toBe('idle')
    }
  })

  it('球与两条相距 1e-10 的平行线段同刻接触 → 未定并列出两个墙面候选', () => {
    const doc = makeDoc(
      [spec({ id: 'q', x: 500, y: 400, radius: 10, vy: -1000 })],
      [
        { id: 'p1', kind: 'segment', name: '同刻线1', a: { x: 300, y: 300 }, b: { x: 800, y: 300 } },
        { id: 'p2', kind: 'segment', name: '同刻线2', a: { x: 300, y: 300 + 1e-10 }, b: { x: 800, y: 300 + 1e-10 } },
      ],
    )
    const sim2 = new MultiBallSim(doc, { strategy: 'queue' })
    const out = sim2.stepEvent()
    expect(out.kind).toBe('undetermined')
    expect(sim2.undetermined!.candidates.length).toBeGreaterThanOrEqual(2)
    expect(sim2.undetermined!.windowSeconds).toBeLessThanOrEqual(1e-9)
    expect(sim2.contacts).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// 5. 调度器：队列代号失效、吸收球候选、暂停恢复、工作量对比
// ---------------------------------------------------------------------------

describe('事件调度：候选队列 / 轨迹代号 / 工作量对比', () => {
  it('压力场景：近球高频撞墙 + 远两球随后相撞；queue 与 recompute 球路完全一致且 queue 重求更少', () => {
    const doc = createSchedulerStressDoc()
    const cmp = compareSchedulers(doc, { horizon: 1.5, tick: 1 / 240, maxSteps: 4000 })

    expect(cmp.sequencesMatch).toBe(true)
    expect(cmp.timesMatch).toBe(true)
    expect(cmp.identical).toBe(true)
    expect(cmp.positionsMaxDiff).toBeLessThan(1e-6)

    // 队列调度确实丢弃了大量过期/失效候选（旧事件晚到不会被执行）。
    expect(cmp.queue.staleDiscarded).toBeGreaterThan(30)
    // 球级重求工作量：queue 只重求改速球，recompute 每扫描重求全部球。
    expect(cmp.queue.ballRecomputes).toBeLessThan(cmp.recompute.ballRecomputes * 0.25)
    expect(cmp.recomputeWorkSavedPercent).toBeGreaterThan(60)
    // 两种调度都记录到了远球相撞与近球大量撞墙。
    const ballContacts = cmp.queue.contactKeys.filter((k) => k.startsWith('ball:'))
    expect(ballContacts.length).toBe(1)
    const wallLike = cmp.queue.contactKeys.filter((k) => k.includes('corr-'))
    expect(wallLike.length).toBeGreaterThan(30)

    // 逐量子球位样本一致（不是只比汇总动量）。
    expect(cmp.queue.samples.length).toBe(cmp.recompute.samples.length)
  })

  it('队列中旧代号候选在对账时全部失效，且不会产生幽灵碰撞', () => {
    const sim = new MultiBallSim(presetCopy(createSchedulerStressDoc()), { strategy: 'queue' })
    // 第一个事件是近球在右侧走廊壁的高频撞墙（t≈0.0175s）。
    const first = sim.stepEvent()
    expect(first.kind).toBe('event')
    const firstContact = (first as { contact: MbContact }).contact
    expect(firstContact.ballIds).toContain('fast')
    expect(sim.ballById('fast')!.gen).toBe(1)

    // 解析后、下一次对账前：队列里仍留着 fast 旧轨迹代号（gen=0）的兄弟候选。
    const staleInQueue = sim.queue.filter((e) =>
      e.ballIds.some((id) => e.gens[id] !== sim.ballById(id)!.gen || sim.ballById(id)!.absorbed),
    )
    expect(staleInQueue.length).toBeGreaterThan(0)
    const dropped = sim.pruneStale()
    expect(dropped).toBe(staleInQueue.length)
    expect(
      sim.queue.every((e) => e.ballIds.every((id) => e.gens[id] === sim.ballById(id)!.gen)),
    ).toBe(true)

    // 继续推进到 ~1.5s：所有接触都来自当前轨迹；与全量重算的独立运行一致。
    runTicks(sim, 1.5)
    expect(sim.stats.staleDiscarded).toBeGreaterThan(0)
    const cmp = compareSchedulers(createSchedulerStressDoc(), { horizon: 1.5 })
    expect(cmp.identical).toBe(true)
    for (const c of sim.contacts) {
      for (const id of c.ballIds) expect(sim.ballById(id)).toBeTruthy()
    }
  })

  it('吸收球残留候选被清理：全部吸收后队列无活候选，step 不再产生接触', () => {
    const sim = new MultiBallSim(presetCopy(createCollisionEqualDoc()), { strategy: 'queue' })
    // 逐事件推进，定位 b2 被吸收的瞬间。
    let b2AbsorbedContact: MbContact | null = null
    for (let i = 0; i < 60; i += 1) {
      const out = sim.stepEvent()
      if (out.kind !== 'event') break
      if (out.contact.kind === 'exit' && out.contact.ballIds[0] === 'b2') {
        b2AbsorbedContact = out.contact
        break
      }
    }
    expect(b2AbsorbedContact).not.toBeNull()
    expect(sim.ballById('b2')!.absorbed).toBe(true)
    // 此时队列里仍可能有 b2 的旧候选（“吸收球还有候选”）。
    const b2Candidates = sim.queue.filter((e) => e.ballIds.includes('b2'))
    // 下一次 processNext 的 prune 会清掉；显式对账验证。
    const dropped = sim.pruneStale()
    expect(dropped).toBeGreaterThanOrEqual(b2Candidates.length)
    expect(sim.queue.every((e) => !e.ballIds.includes('b2'))).toBe(true)
    // b2 吸收之后，任何接触都不得再涉及 b2（无幽灵碰撞）。
    const contactsAfterB2 = sim.contacts.slice(sim.contacts.indexOf(b2AbsorbedContact!) + 1)
    expect(contactsAfterB2.some((c) => c.ballIds.includes('b2'))).toBe(false)

    // 继续跑完 b1 的吸收 → won；清理后队列不含任何吸收球候选。
    runTicks(sim, 6)
    expect(sim.status).toBe('won')
    sim.pruneStale()
    expect(sim.queue).toHaveLength(0)
    expect(sim.stepEvent().kind).toBe('idle')
    const contactsAtEnd = sim.contacts.length
    sim.stepEvent()
    expect(sim.contacts.length).toBe(contactsAtEnd)
  })

  it('暂停后恢复：分段推进与连续推进的接触序列、时刻、逐球位置完全一致', () => {
    const mk = () => new MultiBallSim(presetCopy(createCollisionEqualDoc()), { strategy: 'queue' })
    const segmented = mk()
    segmented.advance(0.3) // 播放一段后“暂停”（不调用任何推进）
    segmented.advance(0.5) // 恢复后继续，累计 0.8s
    const continuous = mk()
    continuous.advance(0.8)

    expect(segmented.status).toBe('flying')
    expect(continuous.status).toBe('flying')
    const sigA = segmented.contacts.map(contactSignature)
    const sigB = continuous.contacts.map(contactSignature)
    expect(sigA).toEqual(sigB)
    expect(segmented.contacts.length).toBeGreaterThanOrEqual(1) // 已发生对撞
    for (const b of segmented.balls) {
      const other = continuous.ballById(b.id)!
      expect(Math.abs(b.pos.x - other.pos.x)).toBeLessThan(1e-9)
      expect(Math.abs(b.pos.y - other.pos.y)).toBeLessThan(1e-9)
      expect(Math.abs(b.vel.x - other.vel.x)).toBeLessThan(1e-12)
      expect(Math.abs(b.vel.y - other.vel.y)).toBeLessThan(1e-12)
    }

    // 固定量子逐次单步（200 × 1/240）与一次推进 200/240 一致。
    const stepped = mk()
    for (let i = 0; i < 200; i += 1) stepped.advance(1 / 240)
    const chunked = mk()
    chunked.advance(200 / 240)
    expect(stepped.contacts.map(contactSignature)).toEqual(chunked.contacts.map(contactSignature))
    for (const b of stepped.balls) {
      const other = chunked.ballById(b.id)!
      expect(Math.hypot(b.pos.x - other.pos.x, b.pos.y - other.pos.y)).toBeLessThan(1e-9)
    }
  })

  it('recompute 调度器在同一压力场景下与 queue 的接触序列一致（交叉实现校验）', () => {
    const doc = createSchedulerStressDoc()
    const q = new MultiBallSim(presetCopy(doc), { strategy: 'queue' })
    const r = new MultiBallSim(presetCopy(doc), { strategy: 'recompute' })
    runTicks(q, 1.2)
    runTicks(r, 1.2)
    expect(q.contacts.map(contactSignature)).toEqual(r.contacts.map(contactSignature))
    for (const bq of q.balls) {
      const br = r.ballById(bq.id)!
      expect(Math.hypot(bq.pos.x - br.pos.x, bq.pos.y - br.pos.y)).toBeLessThan(1e-7)
    }
    // recompute 每次扫描都重求全部球，球级重求次数显著更多。
    expect(r.stats.ballRecomputes).toBeGreaterThan(q.stats.ballRecomputes * 3)
  })

  it('总动量/动能辅助函数与快照可用', () => {
    const sim = new MultiBallSim(presetCopy(createMassRatioDoc()), { strategy: 'queue' })
    const p0 = totalMomentum(sim.balls)
    const k0 = totalKinetic(sim.balls)
    expect(p0.x).toBeCloseTo(240, 9)
    expect(k0).toBeCloseTo(28800, 6)
    const snap = sim.snapshot()
    expect(snap.momentum.x).toBeCloseTo(240, 9)
    expect(snap.kinetic).toBeCloseTo(28800, 6)
    expect(snap.absorbable['heavy']).toBe(true)
    expect(snap.balls).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------
// 6. 内置预设自身的确定性与可跑通性
// ---------------------------------------------------------------------------

describe('内置多球预设', () => {
  it('质量比预设在 queue 与 recompute 下都能全部吸收成功且结果一致', () => {
    const doc = createMassRatioDoc()
    const cmp = compareSchedulers(doc, { tick: 1 / 240, maxSteps: 6000 })
    expect(cmp.queue.status).toBe('won')
    expect(cmp.recompute.status).toBe('won')
    expect(cmp.identical).toBe(true)
    expect(cmp.queue.contactKeys.some((k) => k.startsWith('ball:'))).toBe(true)
    expect(cmp.queue.contactKeys.filter((k) => k.startsWith('exit:'))).toHaveLength(2)
  })

  it('所有预设文档可序列化且通过校验', () => {
    for (const d of [createCollisionEqualDoc(), createMassRatioDoc(), createSchedulerStressDoc(), createEmptyMultiBallDoc()]) {
      const json = JSON.stringify(d)
      expect(JSON.parse(json).id).toBe(d.id)
      expect(validateMultiBallDoc(d).filter((i) => i.severity === 'error')).toEqual([])
    }
  })
})
