// 多球半径模式端到端验证（真实 Chromium）。
// 用法：
//   CHROME_BIN=/path/to/chrome node e2e/multiball.mjs [baseUrl]
// 未显式指定 CHROME_BIN 时，自动在 /tmp/ms-playwright 下查找 Chromium。
// 依赖：playwright（项目 node_modules，或 /tmp/pw-root/node_modules）。
import { createRequire } from 'node:module'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
let chromium
try {
  chromium = require('playwright').chromium
} catch {
  try {
    chromium = require('/tmp/pw-root/node_modules/playwright').chromium
  } catch {
    chromium = require('/tmp/npm-cache/_npx/playwright-root/node_modules/playwright').chromium
  }
}

function findChromeBin() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN
  const root = '/tmp/ms-playwright'
  if (existsSync(root)) {
    for (const dir of readdirSync(root)) {
      const candidates = [
        join(root, dir, 'chrome-linux64', 'chrome'),
        join(root, dir, 'chrome-linux', 'chrome'),
        join(root, dir, 'chrome', 'chrome'),
      ]
      const hit = candidates.find((p) => existsSync(p))
      if (hit) return hit
    }
  }
  return undefined
}

const base = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:4173'
const EXE = findChromeBin()
console.log('base:', base, '| chrome:', EXE ?? 'playwright bundled')

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--no-crashpad'],
})
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } })
const errors = []
page.on('console', (msg) => {
  if (msg.type() === 'error' && !msg.text().includes('favicon')) errors.push(msg.text())
})
page.on('pageerror', (err) => errors.push(String(err)))

await page.goto(base, { waitUntil: 'networkidle' })
await page.waitForTimeout(400)

// 1) 切换到多球半径模式。
await page.locator('.mode-btn', { hasText: '多球半径' }).click()
await page.waitForTimeout(300)
check('multi mode canvas present', (await page.locator('.mb-main .stage-card canvas').count()) === 1)
check('multi sidebar present', (await page.locator('.mb-sidebar .card').count()) >= 5, `${await page.locator('.mb-sidebar .card').count()} cards`)

const contactCard = () => page.locator('.card').filter({ hasText: '多球接触日志' })
const schedCard = () => page.locator('.card').filter({ hasText: '调度重算对比' })
const phasePill = () => page.locator('.mb-main .toolbar .phase-pill').first()
const readTime = async () =>
  Number(((await page.locator('.metric', { hasText: '物理时间' }).locator('.value').first().textContent()) ?? '0').replace('s', '').trim())

// 2) 默认预设：等质量双球对撞 → 交换速度 → 两球先后被出口吸收 → 成功。
await page.locator('.mb-main .toolbar button', { hasText: '发射' }).first().click()
await page.waitForFunction(() => {
  const el = document.querySelector('.mb-main .toolbar .phase-pill')
  return el && el.textContent && el.textContent.includes('全部吸收')
}, null, { timeout: 30000 }).catch(() => {})
const pill1 = (await phasePill().textContent()) ?? ''
check('equal-mass preset reaches all-absorbed success', pill1.includes('全部吸收'), pill1.trim())

const contactRows = contactCard().locator('.contact')
const rowCount = await contactRows.count()
check('contact log has ball collision + 2 exits', rowCount >= 4, `${rowCount} rows`)
const contactText1 = (await contactCard().textContent()) ?? ''
check('ball-ball impulse recorded (J=)', contactText1.includes('球-球冲量 J='))
check('two exit absorptions logged', (contactText1.match(/命中出口 · 吸收/g) ?? []).length === 2, `${(contactText1.match(/命中出口 · 吸收/g) ?? []).length}`)
check('equal masses exchange to ±300', contactText1.includes('(-300, 0) → (300, 0)') || contactText1.includes('(300, 0) → (-300, 0)'))

// 3) 暂停 + 单步：物理时间恰好推进一个 1/240 量子。
await page.locator('.mb-main .toolbar button', { hasText: '发射' }).first().click()
await page.waitForTimeout(250)
await page.locator('.mb-main .toolbar button', { hasText: '暂停' }).first().click()
const t0 = await readTime()
await page.locator('.mb-main .toolbar button', { hasText: '单步' }).first().click()
await page.waitForTimeout(120)
const t1 = await readTime()
check('single step advances one 1/240 tick', Math.abs(t1 - t0 - 1 / 240) < 2e-3, `t0=${t0.toFixed(4)} t1=${t1.toFixed(4)}`)
// 继续后仍能跑到成功（暂停恢复不同步时刻）。
await page.locator('.mb-main .toolbar button', { hasText: '继续' }).first().click()
await page.waitForFunction(() => {
  const el = document.querySelector('.mb-main .toolbar .phase-pill')
  return el && el.textContent && el.textContent.includes('全部吸收')
}, null, { timeout: 30000 }).catch(() => {})
check('resume after pause still wins', ((await phasePill().textContent()) ?? '').includes('全部吸收'))

// 4) 质量 1:3 预设：4/0 字面算例的放大版 (-120, +120)。
await page.locator('.card').filter({ hasText: '多球试玩模式' }).locator('.tool', { hasText: '质量 1:3' }).click()
await page.waitForTimeout(200)
// 4× 速度加快等待。
await page.locator('.card').filter({ hasText: '播放与物理量' }).locator('.speed-group button', { hasText: '4×' }).click()
await page.locator('.mb-main .toolbar button', { hasText: '发射' }).first().click()
await page.waitForFunction(() => {
  const el = document.querySelector('.mb-main .toolbar .phase-pill')
  return el && el.textContent && el.textContent.includes('全部吸收')
}, null, { timeout: 30000 }).catch(() => {})
const pill2 = (await phasePill().textContent()) ?? ''
check('mass-ratio preset wins', pill2.includes('全部吸收'), pill2.trim())
const massText = (await contactCard().textContent()) ?? ''
check('mass 1:3 collision yields -120 / +120', massText.includes('(-120, 0) →') && massText.includes('→ (120, 0)'), '')
check('momentum/energy recorded', massText.includes('全场 P=') && massText.includes('Ek'))

// 5) 调度对比：压力预设下队列重求显著少于全量重算且轨迹一致。
await page.locator('.card').filter({ hasText: '多球试玩模式' }).locator('.tool', { hasText: '调度压力' }).click()
await page.waitForTimeout(200)
await schedCard().locator('button', { hasText: '运行对比' }).click()
await page.waitForTimeout(1500)
const schedText = (await schedCard().textContent()) ?? ''
check('scheduler comparison table rendered', schedText.includes('候选队列') && schedText.includes('全量重求'))
check('schedulers agree', schedText.includes('球路一致'))
const schedRows = schedCard().locator('.diag-table tbody tr')
const qWork = Number(((await schedRows.nth(0).locator('td').nth(1).textContent()) ?? '0').trim())
const rWork = Number(((await schedRows.nth(1).locator('td').nth(1).textContent()) ?? '0').trim())
check('queue recomputes far fewer ball queries', qWork > 0 && rWork > qWork * 2, `queue=${qWork} recompute=${rWork}`)
const qStale = Number(((await schedRows.nth(0).locator('td').nth(4).textContent()) ?? '0').trim())
check('queue discards stale candidates', qStale > 0, `stale=${qStale}`)

// 5b) 编辑器：空白台 → 把出口半径改到小于球半径 → 出现“无法被吸收”提示；
//     用“放置球”工具在画布点击新增一颗球，球列表 1 → 2 且出现选中编辑面板。
await page.locator('.card').filter({ hasText: '多球试玩模式' }).locator('.tool', { hasText: '自定义多球台' }).click()
await page.waitForTimeout(200)
const tableCard = () => page.locator('.card').filter({ hasText: '静态桌面与出口' })
const exitRadiusInput = tableCard().locator('.field-grid input').nth(2)
await exitRadiusInput.fill('10')
await exitRadiusInput.press('Enter')
await page.waitForTimeout(200)
const tableText = (await tableCard().textContent()) ?? ''
check('exit smaller than ball shows edit hint', tableText.includes('无法被吸收'), '')

await tableCard().locator('.tool', { hasText: '放置球' }).click()
await page.waitForTimeout(150)
async function mbD2s(x, y) {
  return page.evaluate(([dx, dy]) => {
    const c = document.querySelector('.mb-main .stage-card canvas')
    const r = c.getBoundingClientRect()
    const W = 960
    const H = 600
    const s = Math.min(r.width / W, r.height / H)
    const ox = (r.width - W * s) / 2
    const oy = (r.height - H * s) / 2
    return { x: r.left + ox + dx * s, y: r.top + oy + dy * s }
  }, [x, y])
}
const place = await mbD2s(220, 520)
await page.mouse.click(place.x, place.y)
await page.waitForTimeout(300)
const ballCard = () => page.locator('.card').filter({ hasText: '添加球' })
const ballRows = ballCard().locator('.contact-list .contact')
check('canvas click adds a ball (1 → 2)', (await ballRows.count()) === 2, `${await ballRows.count()} rows`)
check('selected ball editor appears', (await page.locator('.card').filter({ hasText: '编辑选中球' }).count()) >= 1)
check('too-small exit warning persists for new ball', ((await tableCard().textContent()) ?? '').includes('无法被吸收'))

// 6) 切回单球模式，原有界面仍在。
await page.locator('.mode-btn', { hasText: '质点单球' }).click()
await page.waitForTimeout(300)
check('single mode tabs return', (await page.locator('.level-tab').count()) >= 3)
check('single canvas still present', (await page.locator('.stage-card canvas').count()) >= 1)

check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '))

await browser.close()
const fails = results.filter((r) => !r.ok)
console.log(`\n${results.length - fails.length}/${results.length} multiball e2e checks passed`)
process.exit(fails.length === 0 ? 0 : 1)
