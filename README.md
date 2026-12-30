# MooCalendar 哞历

纯前端中国农历与法定节假日日历工具（基础工程脚手架）。零运行时后端，所有数据与计算均在浏览器本地完成，基于 GitHub 与 Cloudflare 免费静态托管方案构建。

## 目录结构

```text
.
├── .github/workflows/sync-holidays.yml  # 每日定时同步 holiday-cn 当年与次年数据
├── public/
│   ├── _headers                         # Cloudflare Workers 静态资源安全响应头与缓存策略
│   ├── favicon.svg                      # 应用图标
│   └── data/holidays/                   # 内置离线兜底法定节假日 JSON（2026、2027）
├── src/
│   ├── lib/
│   │   ├── calendarGrid.ts              # 6×7 月视图与 1×7 周视图网格构建
│   │   ├── holidays.ts                  # 法定节假日与调休数据加载（唯一源 holiday-cn）
│   │   ├── lunar.ts                     # 农历/节气/干支/生肖计算（基于 chinese-days）
│   │   ├── solarFestivals.ts            # 常见公历节日静态映射表
│   │   ├── theme.ts                     # 默认浅色新拟态主题与深色切换持久化
│   │   ├── timezone.ts                  # 时区（Asia/Shanghai）与 IsoDateString 品牌类型/解析
│   │   └── scaffold.test.ts             # 单元测试与数据校验
│   ├── App.tsx                          # 最小可运行页面（标题 + 6×7 空白月历网格骨架）
│   ├── App.css
│   ├── index.css                        # 含亮色/暗色主题 CSS 变量
│   └── main.tsx
├── eslint.config.js                     # 拆分浏览器与 Node globals 检查配置
├── index.html
├── package.json
├── pnpm-workspace.yaml                  # 声明允许 esbuild 构建脚本
├── tsconfig.json                        # 根引用配置（app / node / test）
├── tsconfig.app.json                    # 浏览器端 TS 配置（排除测试，隔离 @types/node）
├── tsconfig.node.json                   # Vite 配置端 TS 配置
├── tsconfig.test.json                   # Vitest 测试端 TS 配置（含 node 类型）
├── vite.config.ts
└── wrangler.jsonc                       # Cloudflare Workers Static Assets 配置
```

## 本地开发

要求 Node.js `^20.19.0 || >=22.12.0`（Vite 7 要求）与 `pnpm@12.30.1`（已在 `package.json` 的 `packageManager` 字段固定，可配合 Corepack 使用）。

```bash
pnpm install
pnpm dev
```

## 常用检查

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm preview
```

> **后续组件测试规划**：当前脚手架测试运行在 Vitest 默认 `node` 环境；后续为 `App.tsx` 等 React 组件补充渲染测试时，计划安装 `jsdom`（或 `happy-dom`）与 `@testing-library/react`，并在 Vitest 配置中按路径隔离环境（`src/lib/*.test.ts` 保持 `node`，`*.test.tsx` 使用 DOM 环境）。

## 数据源与历法边界约定

- **农历、节气、干支与生肖**：基于 [`chinese-days`](https://github.com/vsme/chinese-days)（MIT 协议，自带 `dist/index.d.ts`、ESM 约 9.9 KB gzip），**严禁接入或混用其自带节假日/调休 API**。
- **农历年边界**：按**农历正月初一（春节）**换年（非立春），与 `chinese-days` 的 `getLunarDate` 一致。
- **法定节假日与调休**：唯一数据源为 [NateScarlet/holiday-cn](https://github.com/NateScarlet/holiday-cn)。
- **公历节日归属**：`chinese-days` 仅包含传统农历节日；常见公历节日（如元旦、儿童节、教师节等展示性名称）归属前端独立静态映射表（写入 `solarFestivals`），与 `holiday-cn` 的法定放假/调休标记职责分离。

## 节假日数据同步机制

- `public/data/holidays/` 内置当年与次年 JSON（当前包含 `2026.json`、`2027.json`）作为构建期离线兜底。
- `.github/workflows/sync-holidays.yml` 每日定时拉取当年与次年的 `holiday-cn` JSON，经 `jq` 完整结构与年份校验后，仅当数据发生变化时才提交并推送到仓库（配置了 `concurrency` 防并发且 `cancel-in-progress: false`）。
- **分支保护注意**：若仓库默认分支开启了“必须通过 PR 合并”的分支保护规则，`GITHUB_TOKEN` 的直接 `git push` 会被拒绝；需允许 `github-actions[bot]` 绕过保护或改用具备权限的 GitHub App / PAT。

## 部署到 Cloudflare Workers Static Assets（自定义域名 `calendar.example.com`）

本项目统一采用 **Cloudflare Workers 静态资产（Static Assets）** 部署流，与 `wrangler.jsonc` 配置一致。

### 1. 创建 Worker 并连接 Git 仓库

1. 登录 Cloudflare Dashboard，进入 **Workers & Pages** → **Create** → **Worker** → **Connect to Git**。
2. 选择本仓库，配置构建与部署命令：
   - **Build command**：`pnpm build`
   - **Deploy command**：`npx wrangler deploy`
   - **Environment variables（可选）**：`NODE_VERSION = 22`（需满足 `^20.19.0 || >=22.12.0`），如需启用 Corepack 可设置 `COREPACK_ENABLE_STRICT = 0` 或按平台指引启用 `pnpm@12.30.1`。
3. 保存并触发首次部署。`wrangler.jsonc`（`assets.directory: "./dist"`、`not_found_handling: "single-page-application"`）与 `public/_headers` 会自动生效。
4. **重要提示**：
   - **不要**在 `public/_redirects` 添加 `/* /index.html 200` SPA 回退规则，否则会与 `wrangler.jsonc` 的 `single-page-application` 模式冲突并触发部署校验错误。
   - 在 `single-page-application` 模式下，浏览器请求尚未同步的 `/data/holidays/YYYY.json`（如未来的 `2028.json`）会收到 HTTP 200 的 `index.html` 回退页；因此 `src/lib/holidays.ts` 规定前端加载时必须同时校验 `Content-Type: application/json` 与 payload 结构。

### 2. 绑定自定义域名 `calendar.example.com`

前提：主域名 `example.com` 已接入当前 Cloudflare 账号的 DNS 托管。

1. 进入该 Worker 项目的 **Settings** → **Domains & Routes** → **Add** → **Custom Domain**。
2. 输入 `calendar.example.com` 并保存，Cloudflare 会自动在 `example.com` 的 DNS 中配置路由与证书。
3. 等待 SSL/TLS 证书签发完成（状态变为 `Active`）后，即可通过 `https://calendar.example.com` 访问。
