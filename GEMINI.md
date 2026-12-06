# 跨设备项目记忆与交接入口（个人自用）

本文件会在每次打开本仓库时由 Antigravity 自动加载（macOS 与 Windows 通用），用于在**不修改上游 `AGENTS.md`** 的前提下同步个人偏好、最新进度与未完成事项。上游仓库规范仍以 [AGENTS.md](AGENTS.md) 为准。

## 1. 项目定位与仓库关系

- **用途**：绝区零本地面板计算与驱动盘优化器，**仅个人本地使用，不部署公网**。
- **远端仓库**：
  - `origin`：`git@github.com:xkcxkc/ZZZ-cal.git`（个人私有/主开发仓，主分支 `main`）
  - `upstream`：`https://github.com/ZztIsolation/zzz_calculator.git`（原上游仓库，用于按需同步上游修复/新角色）
- **协作约定**：所有代码提交（`git commit`）与推送（`git push`）前都必须先征得用户当次确认。

## 2. 用户已定决策与偏好（勿重复询问或擅自推翻）

- **3.4 挽昼（`sunbringer` / `1601`）与配套建模**：
  - 展示属性：`genesis_flare`（燎源），伤害按 `fire`（火属性）结算。
  - 专属【烬痕 / 烬灭】：独立结算在 `core/emberSettlement.js`；**C2（+35%）与 C4（+65%）同区加算（`×2.0`）**；关闭核心被动时停用。
  - 默认目标：**0 影单次失衡爆发循环**，**不预设 `defaultTeammates`**（工作台手动搭配队友）。
  - 已配套：专武「蜃炎梦火」（`zzz_wiki_2330` / `14160`）、队友「知更鸟」（`robin` / `1661`）、音擎「星韵流彩」（`zzz_wiki_2333` / `14166`），含头像缩略图与 Enka 映射（`9d65ef05`）。
  - 详情与已知未建模边界见 [docs/characters/sunbringer.md](docs/characters/sunbringer.md)。
- **内置扫描器架构（A + B）**：
  - **源码**：`scanner/` 收录 `ZztIsolation/ZZZ-Scanner.Next` tag `scanner-1.0.53`（`ff1fa5e69ad1b5b34217386d42afee559c24ac04`，MIT 许可，已含 3.4「星之碑」「赤翼夜曲」），**使用普通文件而非 git submodule**，避免破坏 `scripts/package-server-release.js`。
  - **二进制与本地优先**：运行 `npm run scanner:setup` 按 SHA-256 校验下载并落盘到被忽略的 `downloads/zzz-scanner/`；非生产模式下 `backend/server.js` 提供 `GET /api/local-scanner/status`、`POST /api/local-scanner/launch` 及本地优先 `*manifest.json` 路由，前端 `webapp/src/stores/inventory.ts` 优先通过本地后端拉起内置 Helper。
  - **红线**：**不要修改 `config/scanner-manifest.json` 或 `config/helper-manifest.json` 原文件**，不要让 `downloads/` 被 Git 追踪，也不要在 `core/` / `webapp/src/` 中使用 `Object.hasOwn()`。
- **暂缓事项**：Windows 独立桌面 `.exe`（Electron 壳等）暂不制作，先在 Windows 上跑通日常扫码与配装闭环后再决定。

## 3. 当前状态与下一步（Windows 实机试用）

- **已完成**：
  1. 挽昼（1601）+ 知更鸟（1661）+ 专武/音擎 + 烬痕结算与回归测试（已推送 `origin/main` `b6062ba`）。
  2. 内置扫描器 A + B（`scanner/`、`backend/localScanner.js`、`scripts/setup-scanner.js`、`backend/server.js`、`webapp/src/stores/inventory.ts`、`tests/local-scanner.test.js`、`docs/local-data.md`、`docs/changelog.md`）；macOS 本地全量前端单测（1053 项）、构建与扫描器集成测试已通过，已集成到 `main`。
- **待在 Windows 实机验证清单**（按顺序执行）：
  1. 拉取最新 `main` 并安装依赖：`npm install && npm --prefix webapp ci`
  2. 拉取并校验扫描器：`npm run scanner:setup`（检查状态用 `npm run scanner:status`）
  3. 构建并启动服务：`npm run build:webapp` 后运行 `$env:PORT='8787'; npm run serve`
  4. 在浏览器打开 `http://localhost:8787/discs` 测试点击连接时由本地后端自动拉起 `ZZZ-Scanner-Helper.exe`，并实扫《绝区零》验证 3.4 新盘「星之碑」「赤翼夜曲」识别与导入
  5. 在工作台选用「挽昼」跑驱动盘优化器，核对伤害快照与白盒明细是否符合预期

## 4. 跨设备开发环境与常用命令

- **Windows（PowerShell）**：
  - 需安装 Node.js 20+（若未来要自行重编 `scanner/` 再安装 .NET 8 SDK）。
  - 构建与启动：`npm run build:webapp` → `$env:PORT='8787'; npm run serve`
  - 聚焦验证：`npm run test:local-scanner`、`npm run test:sunbringer-damage`、`npm run test:repository-integrity`、`npm run test:webapp`、`npm run build:webapp`
- **macOS 备注**：
  - Node 20 与 `uv`/Python 3.13 安装在用户目录（`~/.local/node/bin`、`~/.local/bin`）；`test:deployment-timeouts`（缺 GNU `timeout`）与 `tests/production-tree-digests.test.js`（缺 GNU `stat -c`）为平台差异，非业务回归。

## 5. 跨设备接力规范（给两端 Antigravity 执行）

1. **直接在当前电脑修改**：在 Windows 试用时若遇到扫描或计算问题，直接在 Windows 的 Antigravity 里定位、修复、运行对应测试即可，无需切回 macOS。
2. **收尾留好接力棒**：每次改完并测试通过后，务必顺手：
   - 在 [docs/changelog.md](docs/changelog.md) 记一条“问题 / 变化 / 关键边界 / 验证”；
   - 更新本文件 `GEMINI.md` 第 3 节的“当前状态 / 已知问题 / 下一步”；
   - 经用户确认后执行 `git commit` 并 `git push origin main`。
3. **切回另一台电脑时**：先 `git pull --ff-only origin main`，新开 Antigravity 会话即可直接继续当前任务。
