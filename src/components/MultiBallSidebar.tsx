import { NumberField } from './fields'
import type { MultiBallLab } from '../state/useMultiBall'
import { MB_PRESETS } from '../levels/multiball-levels'
import type { MbContact, MbUndetermined } from '../physics/multiball'

export function MultiBallSidebar({ lab }: { lab: MultiBallLab }) {
  return (
    <aside className="sidebar mb-sidebar">
      <PresetCard lab={lab} />
      <BallCard lab={lab} />
      <TableCard lab={lab} />
      <PlaybackCard lab={lab} />
      <ContactCard lab={lab} />
      <SchedulerCard lab={lab} />
      <RulesCard />
    </aside>
  )
}

function Card({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        {extra}
      </div>
      <div className="card-body">{children}</div>
    </section>
  )
}

function Metric({ label, value, cls = '' }: { label: string; value: string; cls?: string }) {
  return (
    <div className="metric">
      <div className="label">{label}</div>
      <div className={`value ${cls}`}>{value}</div>
    </div>
  )
}

function PresetCard({ lab }: { lab: MultiBallLab }) {
  return (
    <Card title="多球试玩模式" extra={<span className="pill cool">半径 · 质量 · 冲量</span>}>
      <div className="help">
        球与球在中心距等于半径和时按弹性冲量交换运动趋势；球心对线段碰半径外扩胶囊（圆帽用法向），对圆盘碰半径和圆。所有球共用一个物理时钟，全部球被出口整球吸收才成功。
      </div>
      <div className="chips">
        {MB_PRESETS.map((p) => (
          <button
            key={p.id}
            className={`tool ${lab.doc.id === p.id ? 'active' : ''}`}
            onClick={() => lab.loadPreset(p)}
            title={p.description}
          >
            {p.name}
          </button>
        ))}
      </div>
      <div className="tiny">切换预设会清空当前试玩与未保存编辑（编辑内容自动保存在本浏览器）。</div>
    </Card>
  )
}

function BallCard({ lab }: { lab: MultiBallLab }) {
  const selectedId = lab.selection.type === 'ball' ? lab.selection.id : undefined
  const selected = lab.doc.balls.find((b) => b.id === selectedId) ?? null
  return (
    <Card
      title={`球（${lab.doc.balls.length}）`}
      extra={
        <button className="btn small primary" onClick={() => lab.setEditMode(lab.editMode === 'add-ball' ? 'select' : 'add-ball')}>
          {lab.editMode === 'add-ball' ? '点击画布放置…' : '＋ 添加球'}
        </button>
      }
    >
      <div className="contact-list" style={{ maxHeight: 168 }}>
        {lab.doc.balls.map((b) => {
          const snap = lab.snap?.balls.find((s) => s.id === b.id)
          const absorbed = snap?.absorbed ?? false
          const tooSmall = lab.doc.table.exit.radius < b.radius
          return (
            <div
              key={b.id}
              className={`contact ${selectedId === b.id ? 'success' : ''}`}
              style={{ cursor: 'pointer', borderColor: selectedId === b.id ? 'var(--accent)' : undefined }}
              onClick={() => lab.setSelection({ type: 'ball', id: b.id })}
            >
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  background: b.color,
                  boxShadow: `0 0 8px ${b.color}`,
                  flex: 'none',
                  marginTop: 3,
                }}
              />
              <div className="who">
                <b>
                  {b.name} {absorbed ? '· 已吸收' : ''}
                </b>
                <span>
                  r={b.radius} · m={b.mass} · v=({b.vx}, {b.vy})
                </span>
                {tooSmall && <span style={{ color: 'var(--rose)' }}>出口小于该球半径，无法吸收</span>}
              </div>
            </div>
          )
        })}
        {lab.doc.balls.length === 0 && <div className="empty">还没有球：点「＋ 添加球」后在画布点击放置。</div>}
      </div>

      {selected && (
        <>
          <div className="section-title">编辑选中球 · {selected.name}</div>
          <div className="field-grid">
            <NumberField label="半径 r" value={selected.radius} step={1} min={2} max={200} unit="px" onChange={(v) => lab.updateBall(selected.id, { radius: v })} />
            <NumberField label="质量 m" value={selected.mass} step={0.5} min={0.1} max={1000} onChange={(v) => lab.updateBall(selected.id, { mass: v })} />
            <NumberField label="位置 x" value={selected.x} step={10} min={0} max={lab.doc.table.width} onChange={(v) => lab.updateBall(selected.id, { x: v })} />
            <NumberField label="位置 y" value={selected.y} step={10} min={0} max={lab.doc.table.height} onChange={(v) => lab.updateBall(selected.id, { y: v })} />
            <NumberField label="速度 vx" value={selected.vx} step={10} min={-4000} max={4000} onChange={(v) => lab.updateBall(selected.id, { vx: v })} />
            <NumberField label="速度 vy" value={selected.vy} step={10} min={-4000} max={4000} onChange={(v) => lab.updateBall(selected.id, { vy: v })} />
          </div>
          <div className="hrow">
            <button className="btn small danger" onClick={() => lab.removeBall(selected.id)}>
              删除该球
            </button>
            <span className="tiny">也可在画布直接拖动球；选中后拖右侧手柄或滚轮改半径。</span>
          </div>
        </>
      )}
    </Card>
  )
}

function TableCard({ lab }: { lab: MultiBallLab }) {
  const ex = lab.doc.table.exit
  return (
    <Card title="静态桌面与出口" extra={<span className="pill warm">线段 / 圆盘</span>}>
      <div className="field-grid">
        <NumberField label="出口中心 x" value={ex.center.x} step={10} min={0} max={lab.doc.table.width} onChange={(v) => lab.moveExit({ x: v, y: ex.center.y })} />
        <NumberField label="出口中心 y" value={ex.center.y} step={10} min={0} max={lab.doc.table.height} onChange={(v) => lab.moveExit({ x: ex.center.x, y: v })} />
        <NumberField label="出口半径" value={ex.radius} step={1} min={2} max={400} unit="px" onChange={(v) => lab.moveExit(ex.center, v)} />
      </div>
      <div className="section-title">编辑工具</div>
      <div className="chips">
        <button className={`tool ${lab.editMode === 'select' ? 'active' : ''}`} onClick={() => lab.setEditMode('select')}>
          选择 / 拖动
        </button>
        <button className={`tool ${lab.editMode === 'add-segment' ? 'active' : ''}`} onClick={() => lab.setEditMode('add-segment')}>
          新线段
        </button>
        <button className={`tool ${lab.editMode === 'add-disc' ? 'active' : ''}`} onClick={() => lab.setEditMode('add-disc')}>
          新圆盘
        </button>
        <button className={`tool ${lab.editMode === 'add-ball' ? 'active' : ''}`} onClick={() => lab.setEditMode('add-ball')}>
          放置球
        </button>
      </div>
      <label className="inline-check">
        <input type="checkbox" checked={lab.showGrid} onChange={lab.toggleGrid} /> 显示网格
      </label>
      {lab.warningIssues.map((i) => (
        <div key={i.message} className="reason" style={{ color: '#fde68a', borderColor: 'rgba(240,179,85,0.45)', background: 'rgba(48,36,16,0.35)' }}>
          ⚠ {i.message}
        </div>
      ))}
      {lab.errorIssues.map((i) => (
        <div key={i.message} className="reason">
          ✕ {i.message}
        </div>
      ))}
      <div className="help">
        线段是实心障碍：球心按「线段 + 球半径」的胶囊碰撞，圆帽接触用法线（端点→球心），不再判为端点未定；圆盘按「圆盘半径 + 球半径」的圆碰撞。出口为吸收区：球心到出口圆心 ≤ 出口半径 − 球半径 时整球被吸收。
      </div>
    </Card>
  )
}

function PlaybackCard({ lab }: { lab: MultiBallLab }) {
  const snap = lab.snap
  const phase = lab.phase
  return (
    <Card title="播放与物理量" extra={<PhasePill phase={phase} hasSession={lab.hasSession} />}>
      <div className="metrics">
        <Metric label="物理时间 t" value={`${(snap?.time ?? 0).toFixed(4)} s`} cls="accent" />
        <Metric label="吸收球" value={`${snap?.absorbedCount ?? 0}/${snap?.totalCount ?? lab.doc.balls.length}`} cls="violet" />
        <Metric label="总动量 |P|" value={snap ? Math.hypot(snap.momentum.x, snap.momentum.y).toFixed(1) : '0'} cls="warm" />
        <Metric label="总动能 Ek" value={snap ? snap.kinetic.toFixed(0) : '0'} cls="ok" />
      </div>
      <div className="field">
        <label>
          <span>播放速度</span>
          <span className="tiny">只影响显示频率</span>
        </label>
        <div className="speed-group">
          {([0.5, 1, 2, 4] as const).map((s) => (
            <button key={s} className={lab.speed === s ? 'active' : ''} onClick={() => lab.changeSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>
          <span>固定物理步长</span>
          <span className="tiny">秒 / 次单步</span>
        </label>
        <div className="segmented">
          {[1 / 60, 1 / 120, 1 / 240, 1 / 480].map((t) => (
            <button key={t} className={Math.abs(lab.tickSeconds - t) < 1e-12 ? 'active' : ''} onClick={() => lab.changeTick(t)}>
              {formatTick(t)}
            </button>
          ))}
        </div>
      </div>
      <div className="tiny">
        调度（队列）：球级重求 {snap?.stats.ballRecomputes ?? 0} 次 · 解析求交 {snap ? snap.stats.constraintSolves + snap.stats.pairSolves : 0} 次 · 旧候选失效丢弃{' '}
        {snap?.stats.staleDiscarded ?? 0} 个 · 队列 {snap?.queueSize ?? 0}
      </div>
      <div className="help">空格 发射/暂停/继续，N 单步，R 重开，Delete 删除选中。物理时间只按固定步长推进，渲染帧不改变球路。</div>
    </Card>
  )
}

function ContactCard({ lab }: { lab: MultiBallLab }) {
  const contacts = lab.snap?.contacts ?? []
  const undetermined = lab.snap?.undetermined ?? null
  return (
    <Card
      title="多球接触日志"
      extra={<span className={`pill ${lab.phase === 'won' ? 'ok' : lab.phase === 'undetermined' ? 'warn' : 'cool'}`}>{phaseText(lab.phase)}</span>}
    >
      {lab.phase === 'undetermined' && undetermined && <UndeterminedBlock info={undetermined} />}
      {contacts.length === 0 ? (
        <div className="empty">尚无接触。点「发射」开始多球试玩；球-球碰撞会在这里记录冲量与逐球速度。</div>
      ) : (
        <div className="contact-list" style={{ maxHeight: 320 }}>
          {contacts.map((c) => (
            <ContactRow key={c.index} c={c} doc={lab.doc} />
          ))}
        </div>
      )}
    </Card>
  )
}

function ContactRow({ c, doc }: { c: MbContact; doc: MultiBallLab['doc'] }) {
  const tag = c.success ? '命中出口 · 吸收' : c.kind === 'ball' ? `球-球冲量 J=${c.impulse.toFixed(1)}` : c.tangent ? '擦过（速度不变）' : '约束反射'
  const nameOf = (id: string) => doc.balls.find((b) => b.id === id)?.name ?? id
  return (
    <div className={`contact ${c.success ? 'success' : ''} ${c.tangent ? 'tangent' : ''}`}>
      <span className="idx">#{c.index}</span>
      <div className="who">
        <b>
          {c.entityName} · {tag}
        </b>
        {c.ballIds.map((id) => {
          const inV = c.incoming[id]
          const outV = c.outgoing[id]
          if (!inV || !outV) return null
          return (
            <span key={id}>
              {nameOf(id)}：({inV.x.toFixed(0)}, {inV.y.toFixed(0)}) → ({outV.x.toFixed(0)}, {outV.y.toFixed(0)})
            </span>
          )
        })}
        {c.kind === 'ball' && c.momentumBefore && c.momentumAfter && (
          <span>
            全场 P=({c.momentumBefore.x.toFixed(1)}, {c.momentumBefore.y.toFixed(1)})→({c.momentumAfter.x.toFixed(1)}, {c.momentumAfter.y.toFixed(1)})
            · Ek {c.kineticBefore?.toFixed(0)}→{c.kineticAfter?.toFixed(0)}
          </span>
        )}
        {c.detail && <span className="tiny">{c.detail}</span>}
        <span>
          t={c.time.toFixed(4)}s · 法线 ({c.normal.x.toFixed(2)}, {c.normal.y.toFixed(2)})
        </span>
      </div>
      <span className="t">{c.time.toFixed(3)}s</span>
    </div>
  )
}

function UndeterminedBlock({ info }: { info: MbUndetermined }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="reason">
        <b>多接触未定，已暂停。</b>
        <div style={{ marginTop: 4 }}>{info.reason}</div>
        <div style={{ marginTop: 4, fontFamily: 'var(--mono)', fontSize: 11 }}>
          t = {info.time.toFixed(9)} s · 窗口 {info.windowSeconds.toExponential(2)} s · 候选 {info.candidates.length} 处
        </div>
      </div>
      <div className="cand-list">
        {info.candidates.map((cand, i) => (
          <div key={`${cand.key}-${i}`} className="cand">
            <b>{cand.label}</b>
            <span>{cand.kind}</span>
            <span>{cand.point ? `点 (${cand.point.x.toFixed(1)}, ${cand.point.y.toFixed(1)})` : '点未定'}</span>
            <span>t+{cand.time.toFixed(6)}</span>
          </div>
        ))}
      </div>
      <div className="help">同刻（≤1e-9s）多约束时不按遍历顺序强套两两公式。请调整球的初值/布局后重新「发射」；普通暂停后可直接「继续」。</div>
    </div>
  )
}

function SchedulerCard({ lab }: { lab: MultiBallLab }) {
  const r = lab.comparison
  return (
    <Card
      title="调度重算对比"
      extra={
        <button className="btn small" onClick={lab.runComparison}>
          运行对比
        </button>
      }
    >
      <div className="help">
        同一多球台分别用「带轨迹代号的候选事件队列」（只重求改速球）与「每次全量重求」跑到 4s，比较球级重求工作量并逐量子核对球位。
      </div>
      {!r ? (
        <div className="empty">点击「运行对比」：在当前文档上双调度对跑。压力预设「近墙频撞与远球相撞」最能体现差异。</div>
      ) : (
        <>
          <div className="hrow" style={{ justifyContent: 'space-between' }}>
            <span className="tiny">队列 vs 全量重算 · 最长 4s</span>
            <span className={`pill ${r.identical ? 'ok' : 'warn'}`}>{r.identical ? '球路一致' : '存在差异'}</span>
          </div>
          <table className="diag-table">
            <thead>
              <tr>
                <th>调度</th>
                <th>球级重求</th>
                <th>解析求交</th>
                <th>接触</th>
                <th>失效候选</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="name">候选队列</td>
                <td>{r.queue.ballRecomputes}</td>
                <td>{r.queue.constraintSolves + r.queue.pairSolves}</td>
                <td>{r.queue.eventsResolved}</td>
                <td>{r.queue.staleDiscarded}</td>
              </tr>
              <tr>
                <td className="name">全量重求</td>
                <td>{r.recompute.ballRecomputes}</td>
                <td>{r.recompute.constraintSolves + r.recompute.pairSolves}</td>
                <td>{r.recompute.eventsResolved}</td>
                <td>0</td>
              </tr>
            </tbody>
          </table>
          <div className="bar">
            <i className="bvh" style={{ width: `${barShare(r.queue.ballRecomputes, r.recompute.ballRecomputes)}%` }} />
          </div>
          <div className="tiny">
            球级重求节省 {r.recomputeWorkSavedPercent.toFixed(1)}%；量子边界球位最大差 {r.positionsMaxDiff.toExponential(2)}；接触时刻差 ≤ 1e-9s。
          </div>
          <div className="help">{r.note}</div>
        </>
      )}
    </Card>
  )
}

function RulesCard() {
  return (
    <Card title="本题物理规则（实现与测试对照）">
      <div className="help" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div>· 球-球：n 从球1指向球2，s=(v1−v2)·n；s&gt;0 时 J=2s/(1/m1+1/m2)，v1−=(J/m1)n，v2+=(J/m2)n；s≤0 不冲量。</div>
        <div>· 核对：等质量对撞交换速度；(m1,m2,v1,v2)=(1,3,4,0) → (−2, +2)。</div>
        <div>· 线段=半径外扩胶囊（圆帽实际法线）；圆盘=半径和圆；球距=半径和时接触。</div>
        <div>· 同刻容差 1e-9s 内多约束 → 暂停未定；所有球同一时钟。</div>
        <div>· 出口吸收：球心距 ≤ 出口半径 − 球半径；出口比球小则不可吸收（编辑提示）；全部球吸收才成功。</div>
        <div>· 验证：<code>npm test</code> 中 <code>tests/multiball.test.ts</code> 共 23 个用例覆盖上述全部场景。</div>
      </div>
    </Card>
  )
}

function barShare(value: number, max: number): number {
  return Math.min(100, Math.max(2, (value / Math.max(1, max)) * 100))
}

function formatTick(t: number): string {
  if (Math.abs(t - 1 / 60) < 1e-12) return '1/60'
  if (Math.abs(t - 1 / 120) < 1e-12) return '1/120'
  if (Math.abs(t - 1 / 240) < 1e-12) return '1/240'
  if (Math.abs(t - 1 / 480) < 1e-12) return '1/480'
  return String(t)
}

function phaseText(phase: string): string {
  switch (phase) {
    case 'ready':
      return '待发射'
    case 'playing':
      return '飞行中'
    case 'paused':
      return '已暂停'
    case 'won':
      return '全部吸收'
    case 'undetermined':
      return '接触未定'
    case 'contact-limit':
      return '安全上限'
    default:
      return '待发射'
  }
}

function PhasePill({ phase, hasSession }: { phase: string; hasSession: boolean }) {
  if (!hasSession && phase === 'ready') return <span className="pill">待发射</span>
  const map: Record<string, [string, string]> = {
    ready: ['已就绪', 'cool'],
    playing: ['飞行中', 'cool'],
    paused: ['已暂停', 'warm'],
    won: ['全部吸收', 'ok'],
    undetermined: ['接触未定', 'warn'],
    'contact-limit': ['安全上限', 'warn'],
  }
  const [text, cls] = map[phase] ?? ['未知', 'cool']
  return <span className={`pill ${cls}`}>{text}</span>
}
