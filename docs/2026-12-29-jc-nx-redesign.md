# jc 重构调研：nx 系列 cli / web / serve 一体化快捷命令管理器

> 日期：2026-12-29 · 基线：`main @ 050a8e2` · 工作分支：`joke-lx/nxkv-jc-1`
> 本文所有耗时数字均为本机实测（Windows 11、Node 22.23.2 / Volta、25 次交错采样取中位数），未实测的区间已明确标注为「预期区间」。

---

## 1. 结论先行

| 问题 | 结论 |
|---|---|
| 当前慢在哪？ | `jc --help` 中位数 **521.7ms**，其中 Node 启动基线 **118.8ms**、全量静态导入 5 个重依赖 **+321.0ms**（`systeminformation` 单项 **+208.8ms**）、jc 自身代码+TOML 解析+注册 **+81.9ms**。命令选项 `jc mgr list` 也是 **525.5ms**——**慢在"每次冷启动都把整个系统管理面加载一遍"，而不是"分发逻辑慢"**。 |
| 换 Rust 会丧失运行时可更改性吗？ | **不会**。关键在于「命令目录是数据还是代码」：别名→目标命令/参数/cwd/并发策略存外部数据文件（TOML/JSON/SQLite），任何实现语言都能运行时增删改；换语言只影响**内置能力实现逻辑**（需要重编译），用户自定义快捷命令完全不受影响。 |
| 为什么现在感觉"一个命令执行多个 npx"更慢？ | `npx` 本身固有开销极大：`npx --version` **787ms**，`npx -p cowsay@1.5.0 cowsay hi` 全热 **2967ms**（`--offline` **2293ms**），`npx -p nx-kv nx-kv --version` **6216ms**。相比直接调用全局 bin **198ms**，单次 npx 多付 **1.5–6s**；串行 3 个 npx 就是 9–18s。这是**执行层**成本，与 jc CLI 冷启动无关。 |
| 短期要不要换语言？ | **不建议先换**。先做"懒加载重依赖 + 常驻 serve + 落地本地 bin/缓存避免每次 npx"，可把冷启动从 ~520ms 压到 ~160–200ms、把单次调用从 ~3s 压到 ~200ms。只有证实启动延迟仍是瓶颈、且需要分发单文件无 Node 环境时，才值得上 Rust/Bun/SEA。 |

---

## 2. 现状盘点（对照验收项 3）

### 2.1 已支持

- **声明式内置命令注册表**：`src/core/builtin.toml`（116 条 `[[command]]` + 11 条 `[[category]]`），通过 `?raw` 打进 bundle；`src/core/toml.ts` 的 `loadBuiltinCommands()` **优先读用户盘**（`JC_BUILTIN_TOML_PATH` → `XDG_CONFIG_HOME/jc/builtin.toml` → `%APPDATA%/jc/builtin.toml`），无则 fallback 嵌入式默认；`scripts/install-builtin.cjs`（`postinstall` / `sync:builtin`）负责把默认拷到用户盘且**不覆盖用户修改**。实测本机用户盘路径：`C:\Users\joke\AppData\Roaming\jc\builtin.toml`（27108 字节，116 条命令）。
- **Capability 架构**：`src/core/capabilities.ts` 是 hook 名→实现的注册表（约 90 个能力），`src/core/dispatch.ts` 是唯一调用点，收敛 `enabled` / `platform` / `bindParams` / `danger` 确认 / `dryRun` / `audit`；`parse` 在加载期全量校验。
- **组路由 + REPL**：`src/cli/router.ts` 静态注册 `claude` / `happy` / `w` / `mgr` / `ws` 五个组，`jc r <alias>` 是 `jc mgr run <alias>` 的语法糖；`src/cli/repl.ts` 提供裸 `jc` 的 TTY 交互 Shell、缺参重试向导、上下箭头选择器。
- **`mgr` 外部命令注册表**：`src/shared/registry/store.ts` 用单文件 JSON（`{version:1, items:[]}`，原子 tmp+rename）持久化；`JC_REGISTRY_PATH` > `XDG_CONFIG_HOME` > `%APPDATA%/jc/registry.json`。`RegistryItemKind = 'npm' | 'py' | 'exe'`，`src/shared/registry/handlers/` 三个 handler：
  - `NpmItemHandler.validate()` 跑 `npm view <pkg> version`（10s 超时）后推导 `exec = "npx -p <pkg> <bin>"`；
  - `PyItemHandler` 推导 `exec = "python <path>"`（URL 走 HEAD 探测，不预下载）；
  - `ExeItemHandler` 推导 `exec = <绝对路径>`，含空格路径由 `quoteExecForShell()` 按 `existsSync` 加引号；
  - `ItemHandler.run()` 用 `spawn(exec, args, {stdio:'inherit', shell:true, windowsHide:true})`。
- **CRUD + 运维**：`jc mgr add / install / list / run / rm / rename / check / export / import / backup / restore / config / cname`；`adm-zip` 支撑 zip 备份还原；`jc ws` 另有一套工作区路径注册表。
- **门禁基线**：`npm ci && npm run build && npm test` 全绿，**35 个测试文件 / 280 个用例全过**。

### 2.2 缺什么（对照主人原话）

| 需求 | 现状 | 缺口 |
|---|---|---|
| nx 系列 cli/web/serve 一体 | 只有 CLI + REPL | 无 web 面板、无 serve 常驻、无三态同构 service 层 |
| 用户通过 web 或 cli 自定义快捷命令 | 只能 CLI 改用户盘 `builtin.toml` / `registry.json` | 无面板 CRUD；builtin.toml 手改需懂 TOML/hook schema |
| 一个命令执行多个 npx（并发/串行） | 一条 `RegistryItem` 只有一个 `exec` 字符串 | 无组合命令模型、无并发/串行策略、无部分失败策略与输出汇总 |
| exe / 脚本映射命令 | `exe` 已支持；`py` 只支持 `.py`（硬编码 `python`） | `.ps1` / `.bat` / `.cmd` / `.sh` 无专门 kind；`py` 无 `uv`/`python3` 选择；URL 类 item 每次 run 都走网络 |
| 组合批量添加/删除 | 只能逐条 `mgr add` / `mgr rm` | 无批量操作、无选择态 |
| 快速启动 | 每次 `jc ...` 冷启动 ~520ms + npx 每次 ~3s | 无常驻进程复用、无"本地已安装 bin 优先"策略 |
| 反馈闭环 | 无 | 面板需能一键输出评论 + 派生下一轮任务 |

---

## 3. 性能实测（真实数字）

### 3.1 启动耗时拆解

采样方法：`spawnSync` 顺序交错跑 6 个候选 × 25 轮（抵消机器负载漂移），各取中位数。脚本见仓库 `.tool/bench4.mjs` / `.tool/bench-heavy.mjs` / `.tool/bench-phases.json`（`.tool/` 已加入 `.gitignore`）。

| 候选 | 中位数 | 相对 node 基线增量 |
|---|---:|---:|
| `node -e ""` 启动基线 | **118.8 ms** | 0 |
| 静态导入全部 5 个依赖（chalk / smol-toml / adm-zip / open / systeminformation） | **439.8 ms** | **+321.0 ms** |
| 仅导入 4 个依赖（去掉 systeminformation） | **268.4 ms** | **+149.6 ms** |
| `node dist/index.js --help` | **521.7 ms** | **+402.9 ms** |
| `node dist/index.js l` | **526.3 ms** | **+407.5 ms** |
| `node dist/index.js mgr list` | **525.5 ms** | **+406.7 ms** |

单依赖隔离导入（21 次交错采样，`node baseline = 113.0ms`）：

| 依赖 | 中位数 | 增量 |
|---|---:|---:|
| `systeminformation` | 321.8 ms | **+208.8 ms** |
| `adm-zip` | 182.2 ms | **+69.2 ms** |
| `open` | 175.8 ms | **+62.8 ms** |
| `chalk` | 154.9 ms | **+41.8 ms** |
| `smol-toml` | 153.7 ms | **+40.7 ms** |

按 bundle 加载阶段再拆（25 次交错采样，`.tool/bench-phases.json`）：

| 阶段 | 中位数 | 说明 |
|---|---:|---|
| node baseline | 116.4 ms | — |
| 加载 `dist/chunk-EPEZZHEW.js`（chalk + config/output） | 171.1 ms | **+54.7 ms** |
| 执行 `dist/index.js` 全量入口 | 531.1 ms | **+414.7 ms** |
| 其中余下部分（capabilities + systeminformation + zip/open/toml + 自身代码） | — | **+360.0 ms** |

进程内数据读取（`.tool/bench6.mjs`）：

| 项 | 数值 |
|---|---:|
| `builtin.toml` 读盘 | 0.82 ms（27108 B） |
| `smol-toml.parse` 116 条命令 | 13.26 ms |
| `registry.json` 读盘 | 1.13 ms |
| 合计数据 IO + 解析 | **≈ 15 ms**（占冷启动 **< 3%**） |

**瓶颈归因（以 `jc --help` 521.7ms 为 100%）**：

1. **Node 启动基线：118.8ms（≈23%）** —— 任何 Node 实现都绕不开。
2. **重依赖静态加载：+321.0ms（≈61%）** —— 其中 `systeminformation` 独占 **+208.8ms（≈40%）**，仅因 `core/capabilities.ts` 静态 import 了 `caps/{proc,sys,net,svc}.ts` → `shared/system/adapter.ts` → 8 个 `*Manager.ts`；`adm-zip` +69.2ms 仅用于 `mgr backup/restore`；`open` +62.8ms 仅用于 `w tools`。
3. **jc 自身 bundle 解析 + 命令表全量校验：≈ +81.9ms（≈16%）** —— 171KB `dist/index.js` + 32KB chunk 的 ESM 求值、116 条 `[[command]]` 的 `cap.parse()` 全量校验、TOML 解析 ~15ms 含在其中。

**结论**：不是"Node 慢"这么笼统，而是 **61% 的启动时间花在一条 `jc --help` 根本用不到的重依赖上**，且 `systeminformation` 单项就占 40%。

### 3.2 `npx` 固有开销（组合命令的真实成本）

本机 npm 10.9.8 / Volta Node 22.23.2，全热缓存下 5–8 次中位数（`.tool/bench-npx2.json` / `.tool/bench-npx3.json` / `.tool/bench-npx4.json`）：

| 调用 | 中位数 | 说明 |
|---|---:|---|
| `npm --version` | 752 ms | npm CLI 自身启动 |
| `npx --version`（`--no-install` 同） | 787–757 ms | 不解析任何包已有 ~0.76s |
| `npx --offline -p cowsay@1.5.0 cowsay hi` | 2293 ms | 全离线缓存仍要 2.3s |
| `npx -p cowsay@1.5.0 cowsay hi`（默认） | 2967 ms | 多付 ~0.67s 联网/校验 |
| `npx -p semver@7.6.3 semver --version` | 2832 ms | 同上 |
| `npx cowsay hi`（无 `-p`） | 5875 ms | 可能触发交互式安装提示 |
| `npx -p nx-kv nx-kv --version` | 6216 ms | 全局已装 nx-kv 仍走 npx 解析 |
| **直接调用全局 `nx-kv --version`** | **198 ms** | 对照：比 npx 快 **31 倍** |

**含义**：一个组合命令串行跑 3 个 `npx -p` ≈ **9–18 秒**；并发 3 个也至少 **3 秒**（受 npm 缓存锁竞争，实际会更长）。`npx` 的开销是**执行层**的，与 jc 是 Node/Rust/Go 写的完全无关。真正的提速是把"已全局安装或已固定到 node_modules/.bin 的工具"直接解析成本地 bin 路径（198ms 量级），只在 genuinely 需要临时包时才用 `npx --offline` / 预下载到 `~/.jc/bin/`。

---

## 4. 更快方案 + 运行时可更改性边界（主人最关心的边界）

### 4.1 核心判据：命令目录是数据，不是代码

把"快捷命令管理器"拆成两层：

```text
┌─ 数据层（运行时可改，任何语言一致）──────────────────────────┐
│  commands.json / commands.toml / SQLite                      │
│  alias → [ { type: npm|npx|exe|script|alias-chain,            │
│              command/argv, cwd, env, strategy, timeout, tags }]│
│  用户增删改查 = 改文件 / 调 serve API，零重编译               │
└──────────────────────────────────────────────────────────────┘
                              │ 读取
┌─ 实现层（代码，换语言才需要重写/重编译）──────────────────────┐
│  内置 Capability：spawn / open / sh / proc.* / sys.* / ...    │
│  执行器：并发/串行编排、超时、输出汇总、进程管理               │
│  CLI 解析 / Web serve / 静态资源                              │
└──────────────────────────────────────────────────────────────┘
```

**边界结论（明确回答主人）**：
> **换成 Rust 不会丧失用户自定义命令的运行时可更改性。** 只要坚持「命令目录 = 外部数据文件，内置能力 = 代码」的分离，用户通过 Web 面板或 CLI 增删改快捷命令在 Rust / Bun / Node SEA / pkg 下都照常即时生效（读同一份 `commands.json`）。会丧失"运行时更改"的是**把命令实现逻辑编译进二进制**的做法——例如把 `builtin.toml` 里的 `hook = "sys.cpu"` 对应的 TS 实现重写成 Rust 后，想改这个内置能力的内部行为就得重编译；但这与"用户自定义快捷命令"是两回事。当前项目已有这个分离的雏形（`builtin.toml` 在用户盘上、`registry.json` 独立），迁移时应继续扩大数据层，把组合命令也放进数据层。

### 4.2 方案横向对比

| 方案 | 冷启动量级（预期区间，非本机实测） | 用户自定义命令运行时可改？ | 内置能力改逻辑 | 代价 / 风险 |
|---|---|---|---|---|
| **Node 现状**（全量静态导入） | **实测 521.7 ms** | ✅ 改 `builtin.toml` / `registry.json` | ✅ 改 TS | 61% 时间浪费在无关依赖 |
| **Node + 懒加载 + 常驻 serve**（短期推荐） | 预期 **~150–210 ms**（基线 119ms + 轻量入口）；常驻后调用 **< 10 ms** | ✅ 同现状 + Web 面板即时生效 | ✅ 同现状 | 改动集中在入口与依赖边界，不动现有 280 个测试 |
| **Node SEA**（Single Executable Application） | 预期 **~100–150 ms**（省 ESM 解析，仍有 Node 运行时） | ✅ 外部数据文件照读 | ❌ 需重新打包 SEA | 跨平台要各打一份、生成 blob 需构建步骤；对"数据驱动"没有额外收益 |
| **pkg / nexe** | 预期 **~100–180 ms** | ✅ 同上 | ❌ 需重打包 | 上游维护停滞、Node 版本落后、Windows Defender 误报风险 |
| **Bun 编译二进制 / Bun 运行时** | 预期 **~30–80 ms** | ✅ 同上 | ⚠️ Bun 运行时下可热改 TS 源码；编译成单文件后需重编 | `systeminformation` 等依赖的 Bun 兼容性需逐项验证；分发要带 Bun 或各平台编译 |
| **Rust（clap + tokio + serde）** | 预期 **~5–20 ms** | ✅ **照样运行时可改**（读写 JSON/TOML/SQLite） | ❌ 内置能力要 Rust 重写并重编译 | 重写成本最高；跨平台分发要各平台产物；`systeminformation` 的等价实现（WMI/PowerShell/WinAPI）工程量不小 |

**注**：上表除"Node 现状"外均为**架构预期区间**，本轮未安装 Bun/Rust 工具链做实测，不冒充实测数字。

### 4.3 分阶段建议与"何时值得上 Rust"的判据

**Phase 0（本轮交付，不做破坏性改动）**：面板原型 + 设计定稿 + 性能基线数字化，保留现有 CLI 行为。

**Phase 1（短期提速，纯 Node，收益最大）**：
1. **懒加载重依赖**：`capabilities.ts` 把 `caps/{proc,sys,net,svc}.ts` 改为按需 `import()`；`mgr backup/restore` 里动态 `import('adm-zip')`；`open` 内置能力动态导入。仅这一项预期砍掉 **~250–300ms**（对应实测的 61% 启动增量），且不改任何命令行为。
2. **常驻 `jc serve`**：面板与 CLI 共用同一 service 层；热路径（CRUD、列表、启动组合）走 IPC/HTTP，省掉每次冷启动。
3. **消除无谓 npx**：`mgr add npm` 时优先探测本地/全局 bin（`npm root -g`、`node_modules/.bin`），命中则直接存绝对路径（~200ms 而非 ~3000ms）；未命中才 `npx --offline -p <pkg>@<锁定版本> <bin>`，把网络解析从"每次 run"挪到"一次 add/install"。
4. **内置命令 registry 缓存**：`builtin.toml` 解析 13ms 虽小，但 serve 常驻后只解析一次，避免重复校验。

**何时才值得上 Rust / Bun / SEA**：
- 判据 A：完成 Phase 1 后冷启动仍 > 150ms 且用户明确感知卡顿；
- 判据 B：需要在**没有 Node 的机器**上分发单文件（此时 SEA 或 Rust 才真正解决"运行时依赖"问题，而不是"快 300ms"）；
- 判据 C：需要高频（每秒级）调用或同时管理数百个并发子进程，Node 事件循环/内存成为实测瓶颈；
- 反判据：如果瓶颈主要是 `npx` 的 3–6s，换 Rust **完全不解决问题**（子进程还是同一个 npx）。

---

## 5. 目标形态设计

### 5.1 jc 在 nx 系列中的定位

nx-kv（任务/知识队列）、nx-sk（个人资源）、nx-rp（项目上下文）、nx-ft（文件工具）……共同形态是 **「一份本地数据 + 一个 service 层 + CLI / Web / serve 三态同构」**。jc 的定位是其中专管**快捷命令**的一员：

```text
                  ┌──────────────────────┐
   jc <alias> ───▶│                      │
   jc cmd ... ───▶│   jc service 层       │◀─── jc web (面板 / HTTP)
                  │  (CRUD + 执行编排)    │◀─── jc serve (后台常驻，统一入口)
                  └──────────┬───────────┘
                             ▼
                   ~/.jc/commands.json  (用户数据，运行时可改)
                             ▼
                   本地 bin / npx / exe / 脚本
```

- `jc` CLI：增删改查 + 快速启动（兼容现有 `jc mgr` / `jc w` / `jc r <alias>` 等全部行为）。
- `jc web [--port 7891]`：启动本地面板（静态 HTML + API），或连接已运行的 `jc serve`。
- `jc serve [--port 7891]`：后台常驻，提供 `/api/commands` 与执行 WebSocket/SSE；CLI 与 Web 调同一 service。

### 5.2 命令条目数据模型草案

```jsonc
{
  "alias": "dev-start",
  "desc": "一键起前端与后端",
  "tags": ["dev", "web"],
  "strategy": "parallel",          // "parallel" | "serial"
  "failPolicy": "continue",        // "continue" | "stop"
  "timeoutMs": 60000,
  "cwd": "",
  "env": {},
  "steps": [
    { "type": "exe",     "target": "D:\\tools\\mytool.exe", "args": ["--flag"], "cwd": "" },
    { "type": "script",  "target": ".\\scripts\\dev.ps1",   "args": [], "shell": "powershell" },
    { "type": "npx",     "target": "vite@5",  "args": ["--host"], "pinned": true },
    { "type": "npm",     "target": "tsc",     "args": ["--watch"] },
    { "type": "alias",   "target": "dev-api" }   // alias-chain 组合复用
  ]
}
```

- **目标类型**：`npm`（已装包/本地 bin）、`npx`（带版本锁定的临时包）、`exe`、`script`（`.ps1/.bat/.cmd/.sh/.py`，按扩展名自动选解释器）、`alias`（引用另一条快捷命令，形成组合）。
- **并发语义**：`parallel` 用 `Promise.allSettled` 并发启动并汇总每个 step 的退出码与输出；`serial` 依次执行，遇错由 `failPolicy` 决定 `stop`（立即中断，返回已完成步骤结果）或 `continue`（继续跑完再汇总非零退出码）。
- **输出汇总**：每步带 `[alias/step#]` 前缀，Web 输出区实时追加，CLI 走 `stdio: 'inherit'` 保持一致。
- **兼容现有 schema**：`RegistryItem`（`kind: npm|py|exe` + `exec` 字符串）作为 v1 数据，迁移时按 `kind` + `exec` 映射成 `steps[0]`，零数据丢失；`version` 从 1 升到 2 并保留 v1 读取兼容。

### 5.3 迁移路线图

| 阶段 | 交付物 | 风险 |
|---|---|---|
| **P0（本轮）** | 调研文档 + 可运行面板原型（批量增删、编辑、启动、评论反馈）+ 性能基线 | 零改动现有 CLI |
| **P1** | 懒加载重依赖（砍 ~250–300ms 启动）+ `jc serve` + 统一 `CommandService` + commands.json v2 | 不动现有 280 用例 |
| **P2** | 组合命令执行器（parallel/serial、script kind、alias-chain、超时/输出汇总）+ CLI 接新模型 | 需加新单测，保留 v1 兼容 |
| **P3** | 本地 bin 解析优先替代每次 npx + `npx --offline` + 预下载到 `~/.jc/bin` | 需处理版本锁定/升级 |
| **P4（可选）** | 依据 4.3 判据决定 Bun / SEA / Rust 重写，数据文件不动 | 仅在判据成立时启动 |

---

## 6. 面板原型与反馈接线

### 6.1 交付物与启动

- `web/index.html`：单文件自包含（内联 CSS/JS，无 CDN / 无 npm 包），双击 `file://` 可见方案与种子列表，完整交互需起服务。
- `scripts/panel-server.mjs`：本地静态服务 + `GET/POST/PUT/DELETE /api/commands` + `POST /api/commands/batch` + `POST /api/commands/run` + `POST /api/feedback`；数据落到 `.tool/panel-commands.json`（首次由 `web/data/commands.seed.json` 生成），**不碰主人真实注册表/队列**。
- `web/data/commands.seed.json`：种子数据。
- `package.json` 新增 `"panel": "node scripts/panel-server.mjs"`。

启动：
```bash
npm run panel                 # 默认 http://127.0.0.1:7891
npm run panel -- --port 7900  # 覆盖端口
```

### 6.2 视觉口径（抄 nx-kv / nx-sk token，禁侧边高亮）

配色源自 `nx-kv/src/web/frontend/styles/base.css` + `modules/md/styles/shell.css` 与 `nx-sk/src/web/frontend/styles/tokens/colors.css`：
- `--canvas:#F5F4F1`、`--paper:#fff`、`--line:#E4E2DC`、`--mid:#838A93`、`--mdw-accent:#2F6F5E`、`--mdw-accent-soft:#E8F2EE`、`--mdw-accent-line:#B7D4C8`；
- `--ink:#14161a`、`--soft:#f9f8f7`、`--soft-2:#eeeceb`、`--accent:#4b6b8a`、`--accent-soft:#eef2f6`、`--hover:#eeeceb`；
- 选中态/当前项一律用**软底色 + 文字强调色 + 分隔线**，**无左侧竖条 / inset border-left 高亮 / 黑色色块**。

### 6.3 评论框与反馈派生

- 「一键输出评论」：根据当前命令数量、选中项、方案摘要生成可编辑 Markdown 反馈文本，调用 `navigator.clipboard.writeText()`，失败降级为选中文本 + 手动复制提示。
- 「一键提交反馈」：`POST /api/feedback` → 服务端调用
  `node D:/DevProjects/my/github/nx-kv/bin/kv.mjs localtask feedback --id 1 --key ee056326ffb31c91 --feedback "<文本>"`
  （**必须带 `--key`**，否则在 worktree cwd 下解析不到主题）。
- 真实使用时默认落真实库；**验证时**通过 `NX_KV_LOCALTASK_STORE` 指向 `.tool/probe-store/localtasks.json` 实现隔离（已核实该环境变量对 nx-kv CLI 生效：SQLite 库落在 `<dirname>/nxkv.db`，隔离库能读到 #1，`feedback` 返回「已派生 #2 @ jc（← #1）」，且真实库 #1 仍为 `claimed`、`childCount=0`）。

---

## 7. 门禁与实测记录

| 项 | 结果 |
|---|---|
| `npm ci` | 通过 |
| `npm run build`（tsup + sync:builtin） | 通过，`dist/index.js` 172289 B + `chunk-EPEZZHEW.js` 32362 B |
| `npm test`（vitest） | **35 文件 / 280 用例全过**，无 skip |
| `jc --help` 冷启动 | 中位数 **521.7 ms**（n=25） |
| `jc mgr list` | 中位数 **525.5 ms**（n=25） |
| `systeminformation` 导入增量 | **+208.8 ms**（n=21） |
| `npx -p cowsay@1.5.0 cowsay hi`（全热） | **2967 ms** vs 直接全局 bin **198 ms** |
| 隔离 store `localtask feedback` | 成功派生 **#2**，真实库未受影响 |
| Playwright 面板探针 | 见 `docs/evidence/2026-12-29-panel/probe-result.json` |
