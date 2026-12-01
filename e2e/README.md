# E2E（开发期浏览器验证）

这些脚本使用 Playwright + 真实 Chromium 验证构建产物，不参与运行时，也不是交付物的一部分。

前置：

- 已安装 `playwright`（能被 `require('playwright')` 解析，或在 `/tmp/pw-root/node_modules/playwright`、`/tmp/npm-cache/_npx/playwright-root/node_modules/playwright` 下；项目本身不依赖 playwright）。
- 已下载 Chromium（`npx playwright install chromium`），或用 `CHROME_BIN` 指向已有 Chromium / chrome-headless-shell。
- 已启动构建产物服务：`npm run build && node server.mjs`（默认 `http://127.0.0.1:4173`）。

运行：

```bash
# 多球半径模式 23 项（feature-4，含编辑器交互）
node e2e/multiball.mjs [baseUrl]        # 或 npm run e2e:mb

# 单球模式回归
node e2e/playwright.mjs [baseUrl]       # 主流程 13 项
node e2e/scenarios.mjs [baseUrl]        # 扩展流程 9 项（冻结桌面/重开一致/存档恢复/宽相对比）
node e2e/undetermined.mjs [baseUrl]     # 同刻双接触 → 未定暂停
```

本批次（2026-12-01，隔离容器内）实际执行结果（Chromium 145 chrome-headless-shell + Playwright 1.58.2，容器缺系统库时把 deb 解包到 `/tmp/chrome-libs` 并 `LD_LIBRARY_PATH` 注入）：

- `e2e/multiball.mjs`：**23/23 PASS**（模式切换、等质量对撞交换 ±300 并两球吸收成功、单步精确 1/240、暂停恢复、质量 1:3 → −120/+120、动量动能记录、调度对比表与「球路一致」、UI 实测球级重求 队列 123 vs 全量 3234、失效候选 124、出口小于球编辑提示、画布点击放球 1→2 与选中面板、切回单球模式正常、无控制台错误）。
- `e2e/playwright.mjs`：**13/13 PASS**。
- `e2e/scenarios.mjs`：**9/9 PASS**。
- `e2e/undetermined.mjs`：正确输出 `接触未定`、2 个候选、窗口 1.67e-13 s、接触日志 0 条、errors 0。

标准环境下若 Chromium 缺系统库，可按 Playwright 提示执行 `npx playwright install-deps chromium`（需要 root），或直接使用发行版 Chromium 并设置 `CHROME_BIN`。
