import type { MultiBallDoc, BallSpec } from '../physics/multiball'

/**
 * 多球试玩内置文档。全部坐标与既有单球关卡同一坐标系（x 右、y 下，
 * 桌面 960×600），所有预设都满足：球半径/质量为正、初始互不重叠、
 * 不与静态约束的半径外扩胶囊/扩边圆盘重叠、出口容得下每颗球。
 *
 * 物理核对用的最小算例（等质量对撞交换速度、m=1/m=3 以 4/0 接触
 * 得到 -2/2）在 tests/multiball.test.ts 中以字面数值直接验证；
 * 这里的预设使用放大的速度，便于在画面与 e2e 中观察。
 */

export const MB_TABLE_W = 960
export const MB_TABLE_H = 600

function ball(partial: BallSpec): BallSpec {
  return { name: partial.id, color: undefined, ...partial }
}

/**
 * 预设一：等质量两球正面对撞，碰撞后交换速度，
 * 分别经左右墙折返后都被同一出口整球吸收（用于完整成功流程与 e2e）。
 *
 * B1 (300,300) v=+300；B2 (600,300) v=-300；r=16,m=1。
 * 接触时刻 t=(300-32)/600=0.446667，接触时球心 434 / 466。
 * 交换后 B1 向左、B2 向右；B2 先入出口（出口 (880,300) r=40，
 * 吸收阈值 24），B1 碰左墙折返后再入出口，全部吸收 → won。
 */
export function createCollisionEqualDoc(): MultiBallDoc {
  return {
    id: 'mb-equal-collision',
    name: '双球对撞 · 等质量交换',
    description:
      '两颗等质量球正面相撞后交换速度（不是互相穿过）：左球反弹向左、右球继续向右。两球最终都经墙面折返进入右侧出口，全部吸收才算成功。',
    table: {
      width: MB_TABLE_W,
      height: MB_TABLE_H,
      exit: { center: { x: 880, y: 300 }, radius: 40 },
      obstacles: [],
    },
    balls: [
      ball({ id: 'b1', name: '球1（左）', radius: 16, mass: 1, x: 300, y: 300, vx: 300, vy: 0, color: '#5eead4' }),
      ball({ id: 'b2', name: '球2（右）', radius: 16, mass: 1, x: 600, y: 300, vx: -300, vy: 0, color: '#fb7185' }),
    ],
  }
}

/**
 * 预设二：质量 1 与 3、速度 240 与 0 的同线接触。
 * 题面字面算例 (m1,m2,v1,v2)=(1,3,4,0) 的结果为 (-2, +2)；
 * 本预设速度整体 ×60，碰撞后应为 (-120, +120)，动量与动能守恒。
 * 重球向右进入出口，轻球向左碰墙折返后也进入出口。
 */
export function createMassRatioDoc(): MultiBallDoc {
  return {
    id: 'mb-mass-ratio',
    name: '质量 1:3 · 冲量核对',
    description:
      '轻球 m=1 以 240 撞向静止重球 m=3：按题面冲量公式，碰后轻球速度 -120、重球 +120（字面 4/0 算例对应 -2/2）。注意总动量与总动能保持不变，但仍需逐球核对位置。',
    table: {
      width: MB_TABLE_W,
      height: MB_TABLE_H,
      exit: { center: { x: 880, y: 300 }, radius: 40 },
      obstacles: [
        { id: 'mr-guide', kind: 'segment', name: '导向短线', a: { x: 700, y: 120 }, b: { x: 820, y: 120 } },
      ],
    },
    balls: [
      ball({ id: 'light', name: '轻球 m=1', radius: 16, mass: 1, x: 260, y: 300, vx: 240, vy: 0, color: '#5eead4' }),
      ball({ id: 'heavy', name: '重球 m=3', radius: 16, mass: 3, x: 560, y: 300, vx: 0, vy: 0, color: '#f0b355' }),
    ],
  }
}

/**
 * 预设三 / 测试夹具：近球在两条竖线段之间高频撞墙，
 * 远处两球随后在右侧相撞。用于 queue vs recompute 调度重求工作量对比，
 * 以及旧候选失效 / 暂停恢复等场景的 UI 演示。
 *
 * 快球 A r=8 在 x=120 与 x=220 两条竖线间（胶囊内边 x=128/212），
 * v=2400，单趟 84 单位约 0.035s；远球 B/C 在 x≈620/820 以 ±200
 * 相向，约 t=0.43s 在 (706,260) 相撞 —— 此时 A 已撞墙十余次。
 */
export function createSchedulerStressDoc(): MultiBallDoc {
  return {
    id: 'mb-scheduler-stress',
    name: '调度压力 · 近墙频撞与远球相撞',
    description:
      '左侧小球在两条竖线段之间高频往返撞墙；右侧远处两球稍后正面相撞。用「调度重算对比」观察候选队列（轨迹代号失效）相对全量重算节省的球级重求次数，并核对两调度球路完全一致。',
    table: {
      width: MB_TABLE_W,
      height: MB_TABLE_H,
      exit: { center: { x: 900, y: 560 }, radius: 30 },
      obstacles: [
        { id: 'corr-left', kind: 'segment', name: '走廊左壁', a: { x: 120, y: 60 }, b: { x: 120, y: 540 } },
        { id: 'corr-right', kind: 'segment', name: '走廊右壁', a: { x: 220, y: 60 }, b: { x: 220, y: 540 } },
        { id: 'stress-disc', kind: 'disc', name: '远场圆盘', center: { x: 480, y: 470 }, radius: 26 },
      ],
    },
    balls: [
      ball({ id: 'fast', name: '近球·高频撞墙', radius: 8, mass: 1, x: 170, y: 300, vx: 2400, vy: 0, color: '#5eead4' }),
      ball({ id: 'far-b', name: '远球 B', radius: 14, mass: 1, x: 620, y: 260, vx: 200, vy: 0, color: '#7dd3fc' }),
      ball({ id: 'far-c', name: '远球 C', radius: 14, mass: 1, x: 820, y: 260, vx: -200, vy: 0, color: '#fb7185' }),
    ],
  }
}

/** 空白多球文档：一颗默认球 + 空桌面 + 大出口，供自由编辑。 */
export function createEmptyMultiBallDoc(): MultiBallDoc {
  return {
    id: 'mb-custom',
    name: '自定义多球台',
    description: '添加球、设置半径/质量/初速度，拖出线段与圆盘布置静态桌面；所有球都被出口吸收才成功。',
    table: {
      width: MB_TABLE_W,
      height: MB_TABLE_H,
      exit: { center: { x: 860, y: 300 }, radius: 46 },
      obstacles: [],
    },
    balls: [
      ball({ id: 'ball-1', name: '球 1', radius: 16, mass: 1, x: 120, y: 300, vx: 260, vy: 0, color: '#5eead4' }),
    ],
  }
}

export const MB_PRESETS: MultiBallDoc[] = [
  createCollisionEqualDoc(),
  createMassRatioDoc(),
  createSchedulerStressDoc(),
  createEmptyMultiBallDoc(),
]

/** 深拷贝预设，避免编辑污染内置定义。 */
export function presetCopy(doc: MultiBallDoc): MultiBallDoc {
  return JSON.parse(JSON.stringify(doc)) as MultiBallDoc
}

/** 为新添加的球找一个不与既有球/约束重叠的初始位置（桌面左侧扫描）。 */
export function findFreeBallSpot(doc: MultiBallDoc, radius: number): { x: number; y: number } | null {
  const candidates: Array<{ x: number; y: number }> = []
  for (let y = 80; y <= doc.table.height - 80; y += 60) {
    for (let x = 60; x <= doc.table.width - 60; x += 60) {
      candidates.push({ x, y })
    }
  }
  for (const p of candidates) {
    let ok = p.x >= radius + 4 && p.x <= doc.table.width - radius - 4
    ok = ok && p.y >= radius + 4 && p.y <= doc.table.height - radius - 4
    if (!ok) continue
    if (Math.hypot(p.x - doc.table.exit.center.x, p.y - doc.table.exit.center.y) <= doc.table.exit.radius - radius + 4) continue
    for (const b of doc.balls) {
      if (Math.hypot(p.x - b.x, p.y - b.y) < radius + b.radius + 6) {
        ok = false
        break
      }
    }
    if (!ok) continue
    for (const e of [
      ...doc.table.obstacles,
      // 四面墙在 types.wallEntities 语义下即边界矩形
      ...[
        { a: { x: 0, y: 0 }, b: { x: doc.table.width, y: 0 } },
        { a: { x: doc.table.width, y: 0 }, b: { x: doc.table.width, y: doc.table.height } },
        { a: { x: doc.table.width, y: doc.table.height }, b: { x: 0, y: doc.table.height } },
        { a: { x: 0, y: doc.table.height }, b: { x: 0, y: 0 } },
      ],
    ]) {
      const seg = e as { a?: { x: number; y: number }; b?: { x: number; y: number }; center?: { x: number; y: number }; radius?: number }
      if (seg.a && seg.b) {
        const abx = seg.b.x - seg.a.x
        const aby = seg.b.y - seg.a.y
        const l2 = abx * abx + aby * aby
        let t = l2 === 0 ? 0 : ((p.x - seg.a.x) * abx + (p.y - seg.a.y) * aby) / l2
        t = Math.max(0, Math.min(1, t))
        const qx = seg.a.x + abx * t
        const qy = seg.a.y + aby * t
        if (Math.hypot(p.x - qx, p.y - qy) < radius + 4) {
          ok = false
          break
        }
      } else if (seg.center && seg.radius !== undefined) {
        if (Math.hypot(p.x - seg.center.x, p.y - seg.center.y) < seg.radius + radius + 4) {
          ok = false
          break
        }
      }
    }
    if (ok) return p
  }
  return null
}
