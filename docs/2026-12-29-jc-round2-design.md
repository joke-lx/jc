# jc #2 第2轮 — 完整重构方案（只出方案，不改生产代码）

> 日期：2026-12-29 · 基线：`8edfe09`（claim 分支 `joke-lx/nxkv-jc-2`，与 `main` 头一致）
> 状态：**设计定稿，等待主人裁决后实施**；本轮未改 `bin/`、`scripts/`、`web/`、`src/`、`package.json`、`.claude/skills/` 任何生产代码。
> **更正（#5 轮，2026-12-29）**：本文原定稿的 `jc w <space> <cmd>` 语法有误，定稿为 **`jc <space> <cmd>`**（`w` 不是命名空间入口）；表结构在 #5 精简为 4 张表。全文已按此改写，见 [2026-12-29-jc-round5-design.md](./2026-12-29-jc-round5-design.md) §2/§1。
> 参照口径：`docs/2026-12-29-jc-nx-redesign.md`（#1 调研与面板原型）、`D:/DevProjects/my/github/nx-kv`（只读实证）、`D:/DevProjects/my/github/nx-sk`（配色 token 只读实证）。

---

## 0. 结论先行（一页决策摘要）

| 主人意见 | 本方案定稿结论 | 阶段 |
|---|---|---|
| ① exe 支持「打开资源管理器选中文件」+「文件拖拽到面板」 | **浏览器安全边界先说清**：HTML5 DnD 的 `DataTransferItem.getAsFile()` 只给 `File`（字节），不给 `C:\...` 绝对路径；也**无法**让浏览器选中 Explorer 里的文件。两条真实可行路径：**(A) 纯 Node + serve 本地 HTTP：`explorer /select,"<abs>"` 由 serve 执行；拖拽走 Explorer→serve 专用本地 drop 区域 / 文件选择器 + `explorer /select`（拿绝对路径靠 serve 侧路径登记或 Windows 原生拖放壳）**；**(B) Electron/Tauri 壳**才能拿到原生拖放绝对路径（需主人拍板）。本方案给出 A 的完整可执行设计与 B 的接入面。 | P1/P2 |
| ② 存储改为 lite db（同 nx-kv），需要设计表 | **驱动照抄 nx-kv：`node:sqlite`（Node ≥ 22.13.0，免 `--experimental-sqlite`），不引第三方依赖**；库文件 `~/.jc/jc.db`，`JC_DB` / `JC_REGISTRY_STORE` 单点覆盖；WAL + `busy_timeout=5000` + `foreign_keys=ON` + `synchronous=NORMAL` + `PRAGMA user_version` 迁移链 + `VACUUM INTO` 备份。设计 7 张表：`meta` / `settings` / `namespaces` / `commands` / `command_args` / `exec_history` / `feedback`（+ `command_tags` 可选，正文见 §3）。 | P1 |
| ③ 添加空间（类 nx-kv namespace UI），`jc <space> <cmd>` 中 `<space>` 是类、`<cmd>` 是类下命令，表格展示 + 每行复制按钮 | **定稿语法 `jc <space> <cmd> [args...]`**（#5 更正：顶层第一个 token 就是空间，没有 `w` 入口层）；与 nx-kv 的 `focusNs` 切换器同形（顶栏 pill 下拉 + 筛选 + 计数 + ✓）。空间下命令以**表格**展示，每行必有「复制」按钮；**复制内容定稿 `jc <space> <cmd>`**（纯命令、无解释、agent 可直接执行定位）。歧义不猜、支持精确→别名→唯一前缀、参数 `--` 透传。 | P1 |
| ④ UI 删除所有无用说明/解释文案，只留必要信息与 btn | 给出 `web/index.html` **逐条删除清单**（≈ 40 处文案/整块设计说明区/反馈说明区/弹窗 hint/placeholder 解释），保留必要信息与交互按钮；配色沿用 nx-kv `base.css` + nx-sk `colors.css` 真实 token，**无左侧竖条高亮、无黑底色块**。 | P1 |
| ⑤ web / cli / serve 完全参考 nx-kv | **一一映射**：`bin/jc.mjs` ↔ `bin/kv.mjs`；`src/runtime/{cli,api,server,serve,registry,spec,errors}.ts` ↔ 同名；`src/modules/*/actions/*.ts` 一条 action 同时声明 `cli` 与 `http`（结构性保证「每个面板按钮都有 CLI 等价」）；`/api/bootstrap` 下发命令表；`serve` 动态 import 重模块；错误码/HTTP/退出码同一张表。 | P1/P2 |
| ⑥ 启动速度仍是问题 | 复述 #1 实测 **521.7ms** 拆解，给出可量化目标：**冷启动 `jc --help` ≤ 180ms（P1 验收线 ≤ 220ms）**，Node 基线 118.8ms 之上只允许 +61ms；常驻 serve 后 CRUD/查询 **< 30ms**；执行层直接全局 bin **~198ms** 代替 npx **~2967ms**。测量脚本与交错采样口径写明。 | P1/P3 |
| ⑦ 不修改代码，交付完整方案 | 本文档 + 可选静态 HTML 原型 `docs/evidence/2026-12-29-jc-round2/prototype.html`（只读预览，不替代生产 `web/index.html`），单 commit 入 `joke-lx/nxkv-jc-2`。 | 本轮 |

**实施阶段**：

| 阶段 | 内容 | 硬验收标准 |
|---|---|---|
| **P0（#1，已完成）** | 面板原型 + 性能实测 + Rust 边界结论 | 280 用例全绿；521.7ms 基线数字化 |
| **P1（骨架对齐 + 存储 + 提速）** | `bin/jc.mjs` + runtime 分层 + `node:sqlite` 建库/迁移 + `namespaces`/`commands` CRUD + `jc <space> <cmd>` + `serve` + UI 极简 + 懒加载 | `jc --help` 中位数 ≤ 220ms；`npm test` ≥ 280 用例全绿；CLI 每个 action 有 `http` 或显式 `http:null`；`GET /api/bootstrap` 返回命令表；JSON→SQLite 迁移后 7 条种子命令零丢失；复制按钮每行可见且剪贴板失败有降级 |
| **P2（exe 增强 + 完整执行编排）** | `explorer /select` + 拖拽/壳路径登记 + `command_args` 占位 + `exec_history` + `feedback` + parallel/serial 执行器 | Explorer 选中文件打开成功；拖拽后的绝对路径落库并可执行；二次确认/白名单/可执行类型门禁 100% 拦截越界；历史与反馈可查 |
| **P3（执行层提速 + 可选取舍）** | 本地 bin 优先 + `npx --offline` 版本锁定 + 按 §7 判据决定是否 Bun/SEA/Rust | `npx` 路径调用中位数 ≤ 2500ms（全热）；同等功能本地 bin 路径 ≤ 300ms；数据文件不变 |

---

## 1. 总览：相对 #1 的变化清单与架构总图

### 1.1 变化清单（#1 → #2）

| 维度 | #1 现状 | #2 定稿 |
|---|---|---|
| 命令定位 | `w` = `builtin.toml` 里的 Windows 命令组（11 类 116 条） | **顶层第一个 token 就是空间**（`jc <space> <cmd>`）；现有 5 组（w/mgr/claude/happy/ws）即内置空间，内置 TOML 命令迁移进 `namespaces`（id 沿用组名，`builtin=1`），或保留只读内置源与用户库合并视图（见 §4.7 决策项 D3） |
| 存储 | `~/.jc/commands.json`（#1 原型落 `.tool/panel-commands.json`），JSON 全量覆盖写 | **`~/.jc/jc.db` SQLite（node:sqlite）**，行级 CRUD + 事务 + WAL；`commands.json` 降级为一次性迁移来源 / 可选导出格式 |
| 命令模型 | 扁平 `items[]`，`alias` 唯一 | **空间化 `namespaces` 1:N `commands` 1:N `command_args` + `exec_history` + `feedback`**；`(namespace_id, name)` 唯一 |
| 三态 | 只有 CLI + 原型 `panel-server.mjs` | **完全镜像 nx-kv**：单入口 `bin/jc.mjs` → `runtime` → 共享 `service` → `db`，CLI / HTTP / Web 三态同构 |
| 面板 UI | 大段「设计方案」说明 + 性能图 + 反馈解释文案 | **删全部说明性文字**；顶栏空间选择器 + 单张命令表 + 输出区 + 极简操作弹窗 |
| exe | 仅 `target` 字符串 `spawn(shell:true)` | 增加 `revealInExplorer` 原生文件选中 + `fileRef`（拖拽/选文件得到的绝对路径）+ `%F` / `{files}` 占位与多文件语义 |
| 性能 | 521.7ms（61% 花在静态重依赖） | 懒加载 + `serve` 常驻 + 本地 bin 优先；冷启动目标 ≤ 180ms |

### 1.2 架构总图（nx-kv 同构）

```text
                       ┌────────────────────────────────────────────┐
   jc dev vite  ────▶│  bin/jc.mjs  (Node 版本硬拦 + 动态 import) │
   jc mgr ...     ────▶│  src/runtime/cli.ts (action 声明→CLI解析)   │
   jc serve       ────▶│  src/runtime/serve.ts → server.ts → api.ts │◀── Web 面板 (http://127.0.0.1:7878)
                       │        ▲               │                   │
                       │        │  单一 action 声明 (cli + http)     │
                       │        └── registry.ts ┴───────────────────┘
                       └───────────────┬────────────────────────────┘
                                       │ 同一份输入契约 (zod) → service
                       ┌───────────────▼────────────────────────────┐
                       │  src/modules/*/service.ts                  │
                       │  CommandService / NamespaceService /       │
                       │  ExecService / FeedbackService             │
                       └───────────────┬────────────────────────────┘
                                       │ 窄方法 repo + tx(BEGIN IMMEDIATE)
                       ┌───────────────▼────────────────────────────┐
                       │  src/core/db/{driver,bootstrap,migrator,   │
                       │               tx,migrations/v1.sql}.ts     │
                       │  node:sqlite · WAL · busy_timeout=5000     │
                       └───────────────┬────────────────────────────┘
                                       ▼
                            ~/.jc/jc.db (唯一真相)
                            ~/.jc/backups/*.db (VACUUM INTO)
                                       │
                       ┌───────────────▼────────────────────────────┐
                       │  ExecRuntime (spawn / shell / explorer /   │
                       │  本地 bin 解析 / 并发串行 / 历史落库)        │
                       └────────────────────────────────────────────┘
```

**与 nx-kv 的单一真相约束一致**：`bin/kv.mjs:2-10` 规定「面板每个按钮对应一条 CLI 命令，二者由同一份 action 声明派生」；`src/runtime/registry.ts:1-18` 通过装载期自检强制「每条 action 必须有 cli」，因此 `Web 能做的 CLI 必能做` 是结构性保证而非人工约定。

---

## 2. exe 类型增强：Explorer 选中文件 + 文件拖拽到面板

### 2.1 浏览器安全边界（必须先讲清，不臆造）

| 事实 | 依据 / 后果 |
|---|---|
| HTML5 DnD 的 `DataTransferItem.getAsFile()` / `File` 对象**只有字节内容，没有磁盘绝对路径**；`File.webkitRelativePath` 仅在 `<input type="file" webkitdirectory>` 下有相对目录，也不含盘符 | W3C File API 规范；浏览器沙箱刻意隐藏本机路径，防止网页探测用户文件系统 |
| `DataTransfer.getData('text/uri-list')` 在从 Explorer 拖到 Chrome 页面时通常是 `file:///C:/...` 或空，且**不可依赖**（各浏览器/Windows 版本不一致，Chrome 对跨进程拖放会剥离路径） | 实测口径；不能作为产品主路径 |
| 网页**无法**调用 `explorer /select,"C:\..."` 让 Windows 资源管理器选中文件，除非经本地 serve 进程执行 | 浏览器无此权限 |
| `navigator.clipboard.read()` 能读剪贴板文本，但需用户授权且 Explorer「复制文件」放入剪贴板的是 `CF_HDROP` 二进制句柄，不是路径文本 | Windows 剪贴板格式边界 |

**结论**：纯 Web 前端「拖一下直接拿到 `C:\...` 绝对路径」是**不可能**的。要拿绝对路径，只有三条真实路径：

1. **路径 A（推荐，纯 Node，零新依赖）**：serve 侧本地 HTTP **drop-to-path 协议 + 文件选择器 + `explorer /select`**；
2. **路径 B（原生壳，需主人拍板）**：Electron / Tauri 壳，用原生窗口拖放事件拿全路径；
3. **路径 C（最轻补充）**：在 Explorer 中右键文件「复制文件地址/路径」→ 粘贴到面板输入框（Windows 11 右键「复制文件地址」得到带引号绝对路径），serve 侧校验后落库。

### 2.2 路径 A 详细设计（纯 Node + serve，可落地）

#### A1. 「打开资源管理器选中文件」

- **触发**：命令表行内 button `定位` / `打开所在目录`（仅 `type='exe'` 或含 `fileRef` 的命令显示）。
- **CLI 等价**：`jc <space> <cmd> --reveal [file]` → `src/modules/commands/actions/cmd-reveal.ts`，`http: ['POST', '/api/commands/:space/:cmd/reveal']`。
- **serve 执行**：

```js
// 仅 127.0.0.1 监听；参数不经 shell 拼接，spawn 传 argv 数组
spawn('explorer.exe', ['/select,', `"${absPath}"`], { shell: false, windowsHide: true })
// 目录不存在或文件被删 → 退化为 spawn('explorer.exe', [dir], { shell: false })
```

> Windows `explorer /select,<path>` 要求单个参数 `/select,` + 带引号路径（含空格时用 `/select,"C:\a b\x.exe"`）。用 `spawn` argv 数组 + `shell:false` 避免命令注入；若路径含 `&`/`%`/`!` 等特殊字符，仍由 `CreateProcess` 原样传参，不经 cmd.exe 展开。

- **无绝对路径时**：若命令只有 `target` 字符串（如 `D:\qq\ggit (1).exe`），service 先做 `resolveCommandTargetPath()`（见 A3），抽出已存在的文件路径后 reveal；否则返回 `CONFLICT: 无可定位的本机路径`。

#### A2. 「文件直接拖拽到面板」——两段式真实机制

因为浏览器拿不到绝对路径，采用 **serve 本地 drop endpoint + 短令牌目录约定**，用户拖一次即可完成「上传取路径 → 执行命令」：

1. 面板对 `document`、`#dropZone`（命令表容器）监听 `dragover` / `drop`；`e.preventDefault()` 仅在 `http://127.0.0.1` 且 `serve` 在线时启用。
2. `drop` 时读取 `e.dataTransfer.files`，对每个 `File` 用 `FormData` `POST /api/drop` 上传到 **serve 本地临时收件目录** `<APP_DIR>/dropbox/<token>/`（`token` = 16 字节随机 hex，serve 每次启动生成；仅监听 `127.0.0.1`）。
3. serve **不读取文件内容做业务**，只把上传流落盘为 `<dropbox>/<token>/<sanitized-name>`，返回 `{ ok:true, files:[{ absPath, name, size, mime, token }] }`。
4. 前端把 `absPath` 填进「添加/编辑命令」弹窗的 `fileRef` 字段，或者若当前已选中某条 `exe` 命令，则弹二次确认「将拖入的 N 个文件作为 `jc <space> <cmd>` 的参数执行？」→ `POST /api/commands/:space/:cmd/run { fileRefs:[absPath...] }`。
5. **隐私与体积边界**：上传走 loopback，不经外网；单文件上限 64MB、单次最多 20 个；落盘目录在 `~/.jc/dropbox/` 且用户可见；**提供「清理 dropbox」按钮与 CLI `jc admin dropbox clean`**；执行时直接把 `absPath` 原路径传给命令，不复制业务文件（dropbox 仅作「浏览器→本机绝对路径」的桥）。
6. **可选增强（同源 Explorer 集成）**：serve 额外提供 `POST /api/drop/pick` → 弹出原生 Windows 文件对话框（`powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; ...ShowOpenFileDialog()"`，返回选中路径），与拖拽等价但**直接得到原路径、不落 dropbox**。这解决「拖文件其实只是想选路径」的高频场景。

> **明确取舍**：路径 A 的拖拽落盘是「为了跨浏览器安全边界而付出的代价」，用户拿到的是 dropbox 里的副本绝对路径；如果主人要求**拖原路径**（例如把 `D:\工作\a.png` 原文件直接传给 exe），唯一可靠方案是路径 B（Electron/Tauri 原生拖放）或路径 C（复制文件地址粘贴）。此项列入 §8 决策项 D2。

#### A3. 数据结构扩展（`commands` / `command_args`）

`commands` 表新增 3 列（完整 DDL 见 §3）：

| 列 | 类型 | 含义 |
|---|---|---|
| `file_ref` | TEXT NOT NULL DEFAULT '' | 已解析的绝对路径（拖入 / 选择器 / 手填）；可含 `{files}` 占位模板 |
| `reveal_mode` | TEXT NOT NULL DEFAULT 'none' CHECK IN ('none','file','dir') | `file` = Explorer 选中该文件；`dir` = 打开该文件所在目录 |

`command_args` 表每行一个静态参数；运行期传入的 `fileRefs` 作为**动态尾参**按占位规则拼接，不污染持久化参数表。

#### A4. 参数占位语义（多文件拖拽）

| 占位符 | 展开规则 |
|---|---|
| `{file}` / `%F` | 仅取 `fileRefs[0]`；超过 1 个时若命令未声明 `{files}` 则报 `INVALID_INPUT: 多文件需使用 {files}`（不静默丢弃） |
| `{files}` / `%FS` | 展开为 `fileRefs` 全列表，逐项按 Windows 引号规则加引号（含空格必加），空格分隔 |
| `{dir}` | 取 `fileRefs[0]` 的 `dirname` |
| `{0}`, `{1}` | 按索引取第 N 个文件，越界报 `INVALID_INPUT` |
| 无占位符 | `fileRefs` 作为**动态尾参**追加在 `command_args` 之后；`cwd` 若为空则设为首个文件所在目录 |

多文件顺序 = `DataTransfer.files` 顺序（浏览器按拖放列出顺序）。

#### A5. 服务侧 API

| 方法 | 路径 | 入参 | 返回 |
|---|---|---|---|
| POST | `/api/drop` | `multipart/form-data` (`files[]`) | `{ok, files:[{absPath,name,size,mime}]}` |
| POST | `/api/drop/pick` | `{ mode:'file'|'dir'|'multi' }` | `{ok, paths:[absPath]}` |
| POST | `/api/commands/:space/:cmd/reveal` | `{ fileRef? }` | `{ok, absPath, mode}` |
| POST | `/api/commands/:space/:cmd/run` | `{ args?, fileRefs?, confirmed? }` | `{ok, runId, exit, stdout, stderr, elapsedMs}` |
| POST | `/api/admin/dropbox/clean` | `{ olderThanSec? }` | `{ok, removed:[absPath]}` |

#### A6. 安全校验（强制，三层）

1. **路径白名单**：`absPath` 必须 `isAbsolute` 且通过 `resolve` 归一化；拒绝 `..` 逃逸；默认允许根目录集合 = `JC_ALLOW_ROOTS`（默认：用户家目录、dropbox、当前工作目录及已登记 `namespaces.cwd`）；白名单外需二次确认并返回 `BLOCKED` 或 `CONFLICT`（配置可放宽）。
2. **可执行类型**：`type='exe'` 且 `target` 经解析后的扩展名属于白名单（`.exe`, `.cmd`, `.bat`, `.ps1`, `.com`, `.msi` 拒绝直接执行 MSI 改走 `msiexec`）；对 drag-in 文件**绝不自动执行拖入的文件本身**——拖入文件只作为参数传给已由用户登记的 exe 命令。
3. **二次确认**：`reveal_mode != 'none'` 或 `fileRefs` 非空时，CLI 交互模式与 Web 面板均弹确认（展示完整展开后的 argv 与 cwd）；非交互 CLI 需 `--yes` 否则报 `INVALID_INPUT`。`spawn` 一律 `shell:false` + argv 数组（保留旧 `target` 字符串的 legacy 路径用 `shell:true` 但先做 shell 元字符白名单校验）。
4. **loopback only**：serve 仅监听 `127.0.0.1`；CORS 沿用 nx-kv `runtime/cors.ts` 的 `--allow-origin` 口径；`/api/drop` 仅接受 `127.0.0.1`/`::1` 远端地址。

---

## 3. Lite DB 表设计（对齐 nx-kv 口径）

### 3.1 驱动与版本（实证）

- nx-kv **不用 `better-sqlite3`**，用的是 **Node 内置 `node:sqlite`**：`src/core/db/driver.ts:1-10` 写明「全项目只此一处引用」，`src/core/db/driver.ts:57-66` 兼容 `DatabaseSync` / `Database` 构造名。
- 版本下限 **`Node >= 22.13.0`**：`src/core/db/version.ts:92-98` 注释「22.5–22.12 要加 `--experimental-sqlite`，22.13.0 起免标志」；`bin/kv.mjs:12-29` 在动态 import 业务入口**之前**做版本硬拦，并只过滤 `SQLite is an experimental feature` 一条 stderr 警告；`package.json` 的 `engines.node` = `>=22.13.0`。
- 本机 `node -v` 为 22.23.2，满足要求。
- **jc 照抄**：`bin/jc.mjs` 先 `checkNodeVersion()` → 再 `await import('../src/runtime/cli.ts')`；`src/core/db/driver.ts` 全项目唯一 `import 'node:sqlite'`；`bindValue()` / `plain()` / `argsOf()` 三归一照抄（null 原型行、boolean→0/1、undefined→null），`STMT_CACHE_MAX=256`，`enableWal()` 4 次重试，Windows 残留 `-shm` 自愈 `quarantineStaleShm()`（只改名 `<file>-shm.stale-<tag>`，不删）。

### 3.2 连接级 PRAGMA（每个连接都要设）

对齐 `src/core/db/driver.ts:356-366` 与 `src/core/db/migrations/v1.sql:18-32`：

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA synchronous = NORMAL;
-- PRAGMA user_version 由 migrator 按步骤写入，不在连接级设
```

**为何 WAL**：serve 与 CLI 两进程并发读写；`src/core/db/migrations/v1.sql:26-27` 明写「WAL 下直接复制 `.db` 会拿到不一致快照，备份一律用 `VACUUM INTO`」。

### 3.3 完整 DDL（`src/core/db/migrations/v1.sql` 草案）

```sql
-- jc schema v1 · 与 nx-kv 同口径（node:sqlite / WAL / user_version / 软删除实例型）
-- 连接级 PRAGMA 由 driver.ts 在每个连接执行；本文件由 migrator 在事务内执行。

-- ── meta：库身份与审计标志（对齐 nx-kv src/core/db/migrations/v1.sql:820-824）──
CREATE TABLE meta (
  key        TEXT    PRIMARY KEY,
  value      TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 必需键：store_kind='sqlite'、schema_version='1'、created_by='jc/0.5.0'、
--         migrated_from_json_at='<ms>'（从 commands.json 迁来时写）

-- ── settings：键值偏好（不含任何凭据；对齐 nx-kv src/core/db/migrations/v1.sql:846-850）──
CREATE TABLE settings (
  key        TEXT    PRIMARY KEY,
  value      TEXT    NOT NULL,         -- JSON 文本
  updated_at INTEGER NOT NULL
);
-- 键：focusSpace、allowRoots、servePort、dropboxTtlSec、defaultStrategy

-- ── namespaces：命令空间（对应主人「添加空间」，对齐 nx-kv SidebarNs 语义）──
CREATE TABLE namespaces (
  id          TEXT    PRIMARY KEY,          -- 稳定 key，CLI 寻址用：'dev' / 'win' / 'nx'
  name        TEXT    NOT NULL,             -- 显示名，可重复可改
  aliases     TEXT    NOT NULL DEFAULT '[]'
              CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  description TEXT    NOT NULL DEFAULT '',  -- 可选短描述（UI 极简默认不展示）
  builtin     INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  sort_order  INTEGER NOT NULL DEFAULT 0,
  pinned      INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0,1)),
  state       TEXT    NOT NULL DEFAULT '',
  version     INTEGER NOT NULL DEFAULT 0,
  deleted_at  INTEGER,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  CHECK (id <> '')
);
-- 实例型软删：删掉后重新建同名空间不应被死行占住（nx-kv src/core/db/migrations/v1.sql:35-47 口径）
CREATE UNIQUE INDEX ux_namespaces_id_alive
  ON namespaces (id COLLATE NOCASE) WHERE deleted_at IS NULL;
CREATE INDEX ix_namespaces_order ON namespaces (pinned DESC, sort_order)
  WHERE deleted_at IS NULL;

-- ── commands：一条快捷命令 ──
CREATE TABLE commands (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  namespace_id  TEXT    NOT NULL REFERENCES namespaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name          TEXT    NOT NULL,             -- `<cmd>`：空间内唯一，对应 jc <space> <cmd>
  aliases       TEXT    NOT NULL DEFAULT '[]'
                CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  type          TEXT    NOT NULL CHECK (type IN ('npx','npm','exe','script','combo','alias')),
  target        TEXT    NOT NULL DEFAULT '',  -- 可执行文件 / 包名 / 脚本路径 / alias-chain
  desc          TEXT    NOT NULL DEFAULT '',  -- 仅在编辑弹窗与 tooltip 出现，表格默认不占列
  tags          TEXT    NOT NULL DEFAULT '[]'
                CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  strategy      TEXT    NOT NULL DEFAULT 'serial'  CHECK (strategy IN ('serial','parallel')),
  fail_policy   TEXT    NOT NULL DEFAULT 'stop'    CHECK (fail_policy IN ('stop','continue')),
  timeout_ms    INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms > 0),
  cwd           TEXT    NOT NULL DEFAULT '',
  env           TEXT    NOT NULL DEFAULT '{}'
                CHECK (json_valid(env) AND json_type(env) = 'object'),
  -- exe 增强（§2）
  file_ref      TEXT    NOT NULL DEFAULT '',  -- 拖入/选中的绝对路径或含占位模板
  reveal_mode   TEXT    NOT NULL DEFAULT 'none' CHECK (reveal_mode IN ('none','file','dir')),
  -- 执行层提速（§7）
  resolved_bin  TEXT    NOT NULL DEFAULT '',  -- 本地/全局 bin 绝对路径，命中即直达 ~198ms
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  version       INTEGER NOT NULL DEFAULT 0,   -- 行级乐观锁
  deleted_at    INTEGER,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  CHECK (name <> '')
);
-- 空间内命令名唯一；带 WHERE deleted_at IS NULL，软删后可重建（nx-kv 实例型口径）
CREATE UNIQUE INDEX ux_commands_space_name
  ON commands (namespace_id COLLATE NOCASE, name COLLATE NOCASE)
  WHERE deleted_at IS NULL;
CREATE INDEX ix_commands_ns ON commands (namespace_id, sort_order, name) WHERE deleted_at IS NULL;
CREATE INDEX ix_commands_type ON commands (type) WHERE deleted_at IS NULL;

-- ── command_args：静态参数行（取代 JSON 内嵌数组，参数可独立增删改）──
CREATE TABLE command_args (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  command_id  INTEGER NOT NULL REFERENCES commands(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  arg         TEXT    NOT NULL,
  kind        TEXT    NOT NULL DEFAULT 'literal'
              CHECK (kind IN ('literal','placeholder')),  -- placeholder 如 {file}/{files}/{dir}
  created_at  INTEGER NOT NULL,
  UNIQUE (command_id, position)
);
CREATE INDEX ix_command_args_cmd ON command_args (command_id, position);

-- ── exec_history：每次执行一行（append-only 审计，不回写 commands）──
CREATE TABLE exec_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  command_id  INTEGER          REFERENCES commands(id) ON DELETE SET NULL,
  namespace_id TEXT    NOT NULL,
  name        TEXT    NOT NULL,             -- 执行时的命令名快照（命令删后仍可读）
  argv        TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(argv) AND json_type(argv) = 'array'),
  file_refs   TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(file_refs) AND json_type(file_refs) = 'array'),
  cwd         TEXT    NOT NULL DEFAULT '',
  exit_code   INTEGER,
  elapsed_ms  INTEGER NOT NULL DEFAULT 0,
  stdout_tail TEXT    NOT NULL DEFAULT '',  -- 尾部截断（≤4000 字符，对齐 scripts/panel-server.mjs:80）
  stderr_tail TEXT    NOT NULL DEFAULT '',
  error       TEXT    NOT NULL DEFAULT '',
  from_src    TEXT    NOT NULL DEFAULT '',  -- cli / panel / serve
  created_at  INTEGER NOT NULL
);
CREATE INDEX ix_exec_history_cmd ON exec_history (command_id, id DESC);
CREATE INDEX ix_exec_history_at ON exec_history (created_at DESC);

-- ── feedback：面板评论 / 反馈闭环（对齐 #1 scripts/panel-server.mjs:204-210）──
CREATE TABLE feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  namespace_id TEXT,
  command_id  INTEGER          REFERENCES commands(id) ON DELETE SET NULL,
  body        TEXT    NOT NULL,
  from_src    TEXT    NOT NULL DEFAULT 'panel',
  derived_task_id INTEGER,                 -- 派生的 nx-kv localtask 编号
  created_at  INTEGER NOT NULL
);
CREATE INDEX ix_feedback_created ON feedback (created_at DESC);
```

**字段口径说明**：
- 所有时间列都是 **epoch ms INTEGER**（对齐 nx-kv `tasks.created_at` / `goals.started_at`）。
- `ext`/`tags`/`env`/`argv` 等 JSON 列均带 `CHECK (json_valid(...) AND json_type(...) = '...')`（对齐 nx-kv `src/core/db/migrations/v1.sql:106-107`）。
- 索引命名沿用 nx-kv 的 `ux_`（唯一）与 `ix_`（普通）前缀；**唯一索引带 `WHERE deleted_at IS NULL`** 是实例型软删的关键（nx-kv `src/core/db/migrations/v1.sql:35-47, 118-122`）。
- 无 `command_tags` 单独表：标签只做展示与客户端筛选，不进 WHERE 条件（nx-kv `src/core/db/migrations/v1.sql:833-836`：「凡需要出现在 WHERE 里的东西不许进 JSON 列」；标签若要 SQL 过滤再开 `command_tags(command_id, tag)`）。

### 3.4 与 `~/.jc/commands.json` 的迁移脚本策略

照抄 nx-kv `src/core/db/bootstrap.ts:167-303` 的 **「探测 → BEGIN IMMEDIATE 双检 → 建表 → 导入 → 归档」**：

1. `dbPathFromEnv()` 单点解析（对齐 nx-kv `src/core/paths.ts:29-46`）：
   - `JC_DB` 最优先；
   - 否则回落 `JC_REGISTRY_STORE` 的 `dirname(<path>)/jc.db`（兼容旧测试隔离，等价 `NX_KV_LOCALTASK_STORE` → `nxkv.db`）；
   - 否则 `~/.jc/jc.db`（Windows `%APPDATA%/jc/jc.db`? **定稿统一 `homedir()/.jc/jc.db`**，与主人原文 `~/.jc/commands.json` 同目录）。
2. `bootstrap()`：
   - 只读连接只探测不写（`src/core/db/bootstrap.ts:190-197`）；
   - `before.tables === 0` → `tx(..., { mode:'IMMEDIATE' })` 内**双检** `countTables(conn) > 0` → 否则执行 `v1.sql` DDL、`setMeta('store_kind','sqlite')` 等；
   - **若 `meta.store_kind` 缺失或不是 `'sqlite'` 拒绝启动**（`src/core/db/bootstrap.ts:236-242`，绝不把别人的 SQLite 改名当自己的库）；
   - `user_version > CURRENT_SCHEMA_VERSION` **拒绝降级写**（`src/core/db/bootstrap.ts:243-245`）。
3. JSON 导入（`importLegacy` 等价物）在同一 `BEGIN IMMEDIATE` 事务内：
   - 读 `~/.jc/commands.json`（`{version:1|2, items[]}`）与 `~/.jc/registry.json`（`{version:1, items[]}`）；
   - 若 `items[].tags` 含 `dev|win|nx|gui|build` 等或旧 `group` 字段 → 映射到 `namespaces`（缺省建 `default` 空间）；
   - 旧 `alias` → `commands.name`；旧 `target` → `commands.target`；旧 `tags` → JSON 数组；旧 `strategy`/`failPolicy`/`desc`/`cwd` 原样搬；旧 `RegistryItem.exec` 按 `kind`（`npm|py|exe`）映射到 `target` + `type`；
   - 写 `meta('migrated_from_json_at', nowMs)` 作幂等标志，事务内**双检**避免两个进程重复导入；
   - 成功后将 `commands.json` / `registry.json` **改名归档为 `*.migrated-<tag>.json`（不删）**，对齐 `src/core/db/bootstrap.ts:439-470`。
4. 并发首启重试：`openAndBootstrap({ retries: 6 })`，只对 `isBusyError` / `isReadOnlyError` 重试（WAL 切换窗口），退避 `40*(attempt+1)` ms（`src/core/db/bootstrap.ts:321-343`）。
5. 升级前必 `VACUUM INTO` 备份（§3.6）。

### 3.5 CRUD 事务与并发

- **同步事务 `tx(fn, {mode:'IMMEDIATE'})`**：照抄 `src/core/db/tx.ts:106-199`——`node:sqlite` 是同步 API，事务体必须同步（返回 Promise 立即抛 `TypeError`，防静默丢写）；嵌套自动 `SAVEPOINT`；`SQLITE_BUSY` 顶层退避 3 次（`25*attempt` ms）。**异步 I/O（spawn / fs / 网络）必须在事务外，事务内只写库**。
- **写路径一律窄方法 repo**（对齐 `src/modules/localtask/service.ts:31-37` 禁止「读全表→改→整表重写」）：`repo.commands.create/update/delete/batchDelete`、`repo.args.replaceAll`、`repo.history.append`。
- **批量增删单事务**：`POST /api/commands/batch {op:'add'|'delete'}` 与 `jc mgr batch` 各一次 `tx(..., {mode:'IMMEDIATE'})`，中间任一行失败整体 ROLLBACK。
- **乐观锁**：`commands.version` 随每次 UPDATE +1；`PUT` 带 `expectedVersion` 时 `UPDATE ... WHERE version = ?`，`changes===0` → `CONFLICT`。
- **多进程**：serve（常驻）与 CLI（短命）走同一 SQLite 文件；WAL 下读者不阻塞写者；`busy_timeout=5000` 覆盖绝大多数写锁等待。

### 3.6 备份 / 恢复

照抄 nx-kv `src/core/db/migrator.ts:167-237` 与 `src/modules/system/actions/backup.ts:1-24`：

- 备份动作 `jc admin backup --dir <path> --keep 5`（`http: ['POST','/api/admin/backup']`），执行 `db.run('VACUUM INTO ?', [target])`；**绝不能 `copyFileSync(jc.db)`**（WAL 下快照不一致）。
- 目录 `~/.jc/backups/`，文件名 `jc-v<user_version>-<YYYYMMDD-HHmmss>.db`，同秒冲突加 `-2/-3` 后缀；`keep=5` 按 **mtime** 排序清理（不按文件名排，理由见 `src/core/db/migrator.ts:210-223`），只清理自己产出的 `jc-(v|manual-)*.db`。
- schema 升级前**强制备份且失败即中止**（`src/core/db/bootstrap.ts:247-265`）。
- 恢复：`jc admin restore --file <backup.db>` 先校验 `meta.store_kind='sqlite'` 与 `user_version <= CURRENT`，再在**停掉 serve** 后原子替换（备份当前库为 `jc-pre-restore-*.db`），重启 `bootstrap()` 验证。
- 导出：`jc mgr export --format json` 仍可导出 `commands.json v2` 作为跨机器分享格式（必备，因为 `commands.json` 不再运行时读写）。

---

## 4. 空间（namespace）与 `jc <space> <cmd>` 命令语法

### 4.1 语义界定

- **顶层第一个 token 就是空间**：`<space>` 是类（space），`<cmd>` 是类下具体命令（command）；`w`/`mgr`/`claude`/`happy`/`ws` 本身就是内置空间（#5 更正）。
- 空间存 `namespaces` 表，命令存 `commands` 表，`(namespace_id, name)` 唯一。
- 内置 116 条 TOML 命令（`src/core/builtin.toml`）的处理见 §4.7 决策项 D3；默认建议：首次迁移时把 `builtin.toml` 按 `group` 建成只读内置空间（id 直接沿用组名 `w`/`mgr`/`claude`/`happy`/`ws`，不引入 `builtin:` 寻址前缀，`jc w l` 等肌肉记忆不变），用户空间与内置空间在 UI 用 `builtin=1` 标记区分，CLI 统一走 `jc <space> <cmd>` 解析。

### 4.2 完整语法表

| 形式 | 语义 | 示例 |
|---|---|---|
| `jc l` | 列出全部空间（等价于 `GET /api/namespaces`；与空间内 `jc <space> l` 同形） | `jc l` |
| `jc <space>` | 列出该空间下命令表（**表格形式**，含复制列） | `jc dev` |
| `jc <space> <cmd> [args...]` | 精确执行该空间下命令 | `jc dev vite -- --host 0.0.0.0` |
| `jc <space> <alias>` | 命中 `commands.aliases` 数组 | `jc dev v` （`vite` 的别名） |
| `jc <space> <prefix>` | **唯一前缀匹配**才执行；多个候选报歧义并列出候选 | `jc dev vit` → `vite`；`jc dev bu` → 歧义 |
| `jc <space> <cmd> --reveal` | Explorer 选中 `file_ref` 对应文件（§2.2 A1） | `jc gui ggit --reveal` |
| `jc <space> <cmd> --yes` | 跳过二次确认（非交互脚本用） | `jc gui open --yes -- "{files}"` |
| `jc <space> <cmd> --dry-run` | 只打印展开后的 argv/cwd/env，不执行 | `jc dev vite --dry-run` |
| `jc <space> --json` | 机器可读输出（对齐 nx-kv `src/runtime/cli.ts:89-120` 全局 `--json`） | `jc dev --json` |
| `jc <space> <cmd> -- <args>` | `--` 后全部作为目标命令参数透传，不被 jc 解析 | `jc dev sh -- -e "echo hi"` |
| `jc <alias>` | **向后兼容**：原顶层级名直达（在唯一空间命中才执行；多空间同名报歧义并提示加空间前缀） | `jc vite` |

**缺省空间**：`settings.focusSpace`（UI 当前选中空间）作为省略 `<space>` 时的缺省（即 `jc <cmd>`），但**只用于交互 TTY / 面板**；非 TTY（agent / 脚本）**不读焦点态**，必须显式给 `<space>`，避免焦点变化导致同一条命令指向不同目标（对应 nx-kv 的「多义不猜」原则，`src/core/db/migrations/v1.sql:583-589`）。

**歧义处理**：
1. 精确 `name`（大小写不敏感）→ 直接命中；
2. `aliases` 精确命中 → 直接命中；
3. 唯一前缀（`name` 或 `alias`）→ 命中；
4. 多个候选 → `CONFLICT: 空间 dev 中 "bu" 匹配多条：build-ps, build-ts；请写全名`，退出码 1，并附候选列表；
5. 无候选 → `NOT_FOUND: 空间 dev 中无命令 "xxx"`。

**保留字冲突处理**：
- 空间名保留字：`l`、`list`、`add`、`rm`、`edit`、`help`、`--help`、`--json`、`w`、`serve`、`web`、`mgr`、`r`、`ws`、`adm`（`admin`）、`new`、`ns`。建空间时命中保留字报 `INVALID_INPUT`；命令名保留字仅 `l`/`--help`/`--json` 在 `<cmd>` 位置被拦截（`<space>` 之后的参数按命令名解析，不受顶层保留字影响）。
- 命名空间别名机制：`namespaces.aliases`（可选 JSON 列）——**#5 精简已删**（空间个位数、无消费者，`builtin:` 寻址前缀也已取消）；命令级 `aliases` 保留。

### 4.3 Web 表格展示（列定义与行内操作）

空间选择器对齐 nx-kv `NsPicker`（`src/web/frontend/components/sidebar/ns-picker.tsx:1-144`）：顶栏 pill「▦ 当前空间 ▾」→ 弹出筛选框 + 空间列表（名称 / 命令计数 / 当前项 ✓）+「＋ 新建空间」「管理空间」。CSS 沿用 `.ns-picker-*` 真实 token（`src/web/frontend/styles-v2/sidebar.css:28-81`），常态不填底不阴影、hover 仅描细边、展开态才浮阴影。

选中某空间后，主区为**一张命令表**（不叠加分区头，对齐 nx-kv `src/web/frontend/components/sidebar/model.ts:391-393`「聚焦视图不输出分区头，顶部下拉即标题」）：

| 列 | 宽度 | 内容 | 说明 |
|---|---|---|---|
| 选择 | 32px | checkbox + 全选 | 批量删除 |
| 命令 | 180px | `<name>`（等宽粗体） | 唯一身份 |
| 类型 | 68px | `npx`/`npm`/`exe`/`script`/`combo`/`alias` | tag 样式 |
| 目标 | flex | `target` 单行省略 + title 全量 | 必要信息 |
| **复制** | 64px | **button「复制」** | **每行必有**，见 §4.4 |
| 操作 | 220px | `启动` `定位`(exe) `编辑` `删除` | 仅必要 btn |

不展示 `desc`、`tags`、`strategy`、`failPolicy` 列（移入编辑弹窗 / hover title），落实主人第 ④ 点。

### 4.4 每行「复制」按钮：定稿内容与理由

- **定稿复制字符串**：`jc <space> <cmd>`
  - 例：`jc dev vite`、`jc win sys-info`。
  - **不带**参数占位、**不带**引号、**不带** `--yes`、**不带**说明文字、**不带**换行。
- **理由**：
  1. agent 直接拿到这条字符串就能在本机 shell 执行并定位到该空间下的具体命令，与面板表格行一一对应；
  2. 与 nx-kv 的「面板每个操作都有 CLI 等价」同构（`bin/kv.mjs:2-4`、`src/core/command-table.ts:1-11`）；
  3. 带 `--space` 前缀消除跨空间同名歧义，比 `jc <alias>` 更稳；
  4. 短、纯 ASCII（空间与命令名约束 `[a-z0-9_-]` 且大小写不敏感），复制后可直接粘贴进任务正文、shell、agent 对话，不需二次编辑。
- **复制失败降级**（照抄 nx-kv `src/web/frontend/components/ui.tsx:21-51` 的 `Copyable`）：
  1. `navigator.clipboard.writeText(text)`；
  2. catch → 创建隐藏 `<textarea>`、`select()`、`document.execCommand('copy')`、移除；
  3. 再 catch → 把字符串填入只读输入框并全选 + toast「复制失败，请按 Ctrl+C」，**不弹 alert 阻塞**；
  4. `file://` 打开时 `clipboard` 可能不可用，降级路径必须可用。

### 4.5 与 nx-kv namespace UI 的对齐说明

| nx-kv 实证 | jc 对齐方式 |
|---|---|
| `SidebarNs { id, name, items, collapsed?, pinned? }` + `Prefs.focusNs`（`src/web/frontend/types.ts:126-148`） | `namespaces(id,name,sort_order,pinned)` + `settings.focusSpace`；`items` 由 `commands.namespace_id` 反向查询得出，不冗余存成员数组 |
| `NsPicker` 下拉：筛选框 / 图标+名称+计数+当前✓ / 底部「＋新建分组」「管理命名空间」（`src/web/frontend/components/sidebar/ns-picker.tsx:51-138`） | 完全同形，计数换为该空间 `commands` 数量；底部「＋新建空间」「管理空间」 |
| `#179：namespace = 命名空间切换器，不是一屏叠所有分区；聚焦视图不输出分区头`（`src/web/frontend/components/sidebar/model.ts:391-393, 420-435`） | 选中空间后主区只渲染该空间的单张表，不叠空间分区头 |
| 持久化「浏览器 localStorage 优先 → settings 表备份」（`src/web/frontend/use-ns-persist.ts:1-66`） | `focusSpace` 写 `settings` 表（真相）+ localStorage 即时缓存；不依赖服务端重启 |
| CLI 侧 `setting set --sidebarNamespaces '{groups,focus}'`（`src/modules/setting/actions/setting-set.ts:15`） | `jc config set focusSpace <id>` + `jc <space>` 显式指定，双通道同源 |
| 命令表下发（`src/core/command-table.ts:13-33`, `src/core/db/bootstrap.ts:47,69`） | `GET /api/bootstrap` 返回 `{app:{name:'jc',version}, commands:[{id,module,command,usage,http}]}`，与 `jc help` 同源 |

---

## 5. UI 极简清单（逐项定位 `web/index.html`）

> 原则：只留**数据本身 + 必要交互按钮**，删除所有说明性、解释性、引导性、方案展示性文案。不引入侧边 border 高亮、不引入黑底色块；沿用 nx-kv `src/web/frontend/styles/base.css:8-29` 与 nx-sk `D:/DevProjects/my/github/nx-sk/src/web/frontend/styles/tokens/colors.css:5-26` 真实 token（当前 `web/index.html:10-32` 已采用同一批 token：--canvas #F5F4F1、--paper #fff、--line #E4E2DC、--accent #2F6F5E、--accent-soft #E8F2EE、--accent-line #B7D4C8、--ink #14161a、--soft #f9f8f7、--soft-2 #eeeceb、--hover #eeeceb、--danger #b3261e）。

### 5.1 要删除的文案 / 区块（按 `web/index.html` 行号）

| 行号 / 定位 | 原文片段 | 处置 |
|---|---|---|
| `:6` `<title>` | `jc · nx 系列快捷命令管理器 — 方案与面板原型` | 改 `jc` |
| `:179` `.brand span` | `nx 系列快捷命令管理器 · 方案与可运行面板` | **删除**（改放空间选择器 NsPicker） |
| `:180` `.pill` | `panel prototype` | **删除** |
| `:182` `.stat` | `命令 N / 类型 N / 数据源 local` | 仅留命令数；删「类型」「数据源」两处解释 |
| `:190` `.card-h .sub` | `组合添加 / 删除 / 编辑 / 启动` | **删除** |
| `:196` `#search placeholder` | `搜索 alias / 目标 / 标签…` | 改 `搜索` |
| `:197-200` `#typeFilter` | `全部类型` + 5 个类型 option | **删除整行**（类型在表格列里已可见，筛选由空间承担） |
| `:202` `.hint` | `全选` | 保留（交互必要） |
| `:205` `#batchbar` | `已选 N 条` | 保留计数；删其他解释 |
| `:217` `#runHint` | `点击「启动」查看真实执行结果` | **删除**；执行状态仅显示在 `#output` |
| `:218` `#output` 初始文本 | `等待启动命令…` | **删除**（空输出区） |
| `:224-304` 右栏「设计方案」整块（`.design-nav` 5 个 tab + `#sec-shape` / `#sec-model` / `#sec-perf` / `#sec-boundary` / `#sec-roadmap` 全部 `<p>` / `.callout` / `.kv` / `.bar-row` / `.phase`） | `三态同构：一份数据 + 一个 service 层`、`换成 Rust 会不会丧失运行时可更改性？`、`启动耗时实测`、`分阶段迁移路线图` 等全部说明 | **整块删除**（这是本轮第 ④ 点的最大项；方案文档独立交付） |
| `:306-318` 「评论与反馈」卡片头 `.sub` | `一键输出评论 / 一键提交给下一轮` | **删除** |
| `:309` `textarea placeholder` | `点击「一键输出评论」生成方案摘要与当前面板状态，可直接编辑后提交…` | 改 `反馈` 或直接清空 |
| `:311-312` 按钮文案 | `一键输出评论` / `一键提交反馈` | 改为 `评论` / `提交`（保留两个交互 btn，删「一键」宣传语） |
| `:314` `.hint` | `提交后派生成下一轮任务（隔离验证不污染真实队列）` | **删除** |
| `:576` / `:580` / `:587` / `:588` / `:590` / `:596` 反馈提示文案 | `已生成评论并复制到剪贴板，可直接编辑后一键提交。` 等长句 | 改极简状态：`已复制` / `已提交 #N` / `失败: <err>` |
| `:217` + `:492` / `:514` 输出区提示 | `已批量删除选中命令。` / `批量添加完成：...` | 改极简 `已删 N` / `已加 N` |
| `:328` `#maskBatch .hint` | `每行一条：alias \| type \| target \| 说明；type 支持 npx / npm / exe / script / combo，省略默认 exe。` | **删除**（改结构化表单：空间 / 名称 / 类型 / 目标） |
| `:329-331` `#batchLines` 预填示例含说明 | `my-build \| script \| ... \| 我的构建脚本` 等 | **删除预填示例** |
| `:342-348` `#maskEdit` 各 `placeholder` | `如 dev-all` / `npx / exe / 脚本路径` / `一句话描述` / `逗号分隔，如 dev,web` | **全部删除**（字段 label 已足够：`名称` / `类型` / `目标` / `说明` / `标签` / `策略` / `失败`） |
| `:347-348` select option 文案 | `serial 串行` / `parallel 并发` / `stop 中断` / `continue 继续` | 改 `serial` / `parallel` / `stop` / `continue` |
| `:451` / `:462` / `:485` / `:588` `alert(...)` | `需通过 npm run panel 启动服务后操作` 等长提示 | 改 `服务未连接` |
| `:452` / `:484` `confirm(...)` | `确认删除命令 X？` / `确认批量删除 N 条命令？此操作不可撤销。` | 改 `删除 X？` / `删除 N 条？` |
| `:363` / `:370` `FALLBACK` + `file:// 只读` | 静态兜底说明 | 生产版改由 serve 提供；离线仅显示 `未连接` |
| `:8-9` CSS 注释 | `设计 token 抄自 ... 选中态一律...` | 代码注释可保留（非 UI 文案），不渲染 |

### 5.2 保留的必要信息与交互按钮

- **顶栏**：`jc` 标识 + 空间选择器（当前空间 / 切换 / 新建 / 管理）+ 命令计数。
- **工具栏**：`搜索` 输入框 + `全选` checkbox + `＋ 添加` + `删除选中`（选中时显示）。
- **表格**：选择列、命令名、类型、目标、`复制`（每行必有）、`启动`、`定位`（exe）、`编辑`、`删除`。
- **输出区**：仅执行命令时显示 stdout/stderr/exit，空时无文字。
- **反馈**：`评论` textarea + `提交` 按钮 + 极简状态。
- **弹窗**：添加/编辑命令的必要字段（`空间` `名称` `类型` `目标` `参数` `file_ref` `reveal_mode` `说明` `标签` `策略` `失败`）与 `保存` / `取消`。

### 5.3 视觉硬规

- ✅ 选中态：软底色 `--accent-soft` + 文字 `--accent` + 1px 分隔线（当前 `tbody tr.sel` 已符合，保留）。
- ❌ 禁止左侧竖条 / `border-left` 高亮 / inset box-shadow 模拟选中条。
- ❌ 禁止黑底色块（按钮、选中态、pill、弹窗头均用 `--paper` / `--soft` / `--accent-soft`）。
- token 一览（与 nx-kv/nx-sk 对齐）：`--canvas:#F5F4F1`、`--paper:#fff`、`--line:#E4E2DC`、`--mid:#838A93`、`--ink:#14161a`、`--soft:#f9f8f7`、`--soft-2:#eeeceb`、`--hover:#eeeceb`、`--accent:#2F6F5E`、`--accent-soft:#E8F2EE`、`--accent-line:#B7D4C8`、`--accent-blue:#4b6b8a`、`--danger:#b3261e`。

---

## 6. web / cli / serve 完全对齐 nx-kv

### 6.1 目录与分层映射表

| nx-kv（只读实证路径） | jc 目标路径 | 职责 |
|---|---|---|
| `bin/kv.mjs:1-51` | `bin/jc.mjs`（**新文件**，不动 `dist/index.js` 生产入口直到 P1 切换） | 唯一入口；Node ≥22.13 硬拦、只过滤 `SQLite is an experimental feature` 警告、动态 import runtime |
| `src/runtime/cli.ts:1-459` | `src/runtime/cli.ts` | argv 解析、最长路径匹配、全局 `--json`/`--xml`/`--wizard`、`runCli` |
| `src/runtime/serve.ts:1-143` | `src/runtime/serve.ts` | `cmdServe`；动态 import server/service/open/serve-port；端口冲突复用或顺延、空闲自释放 |
| `src/runtime/server.ts:1-180` | `src/runtime/server.ts` | `node:http` 零依赖；静态目录越界校验（`resolve`+`startsWith(PUBLIC_DIR + sep)`）、`/api/ping`→`ApiRouter` |
| `src/runtime/api.ts:1-139` | `src/runtime/api.ts` | 路由表由 `action.http` 编译、按字面量段优先排序、错误码→HTTP 状态统一映射、24MB body 上限 |
| `src/runtime/registry.ts:1-90` | `src/runtime/registry.ts` | 模块注册表；装载期自检（重复 id/CLI/HTTP 路由、每条 action 必须有 cli） |
| `src/runtime/spec.ts` / `action-decorator.ts` / `zod-bridge.ts` / `cors.ts` / `help.ts` | 同名 | 声明与校验同源 |
| `src/core/command-table.ts:13-33` | 同名 | `publishCommandTable` / `commandTable` 快照，供 `/api/bootstrap` 下发 |
| `src/core/paths.ts:6-76` | `src/core/paths.ts` | `APP_DIR`、`DB_FILE_NAME='jc.db'`、`defaultStoreTarget()`、`backupsDirFromEnv()`、`DEFAULT_PORT=7878` |
| `src/core/errors.ts:8-96` | 同名 | `CODES` / `HTTP_STATUS` / `EXIT_CODE` / `AppError` / `toErrorPayload` |
| `src/core/db/{driver,bootstrap,import-json,migrator,migrations,tx,version,errors}.ts` | 同名 | `node:sqlite` 唯一封装、bootstrap 双检、迁移链、同步事务、Windows -shm 自愈、VACUUM INTO |
| `src/modules/localtask/service.ts:1-60` | `src/modules/commands/service.ts` | 门面再导出，业务分文件，禁止全表重写 |
| `src/modules/localtask/infra/repo/open.ts:1-60` | `src/modules/commands/infra/repo/open.ts` | 连接自动打开、`JC_DB` / `JC_REGISTRY_STORE` 环境映射 |
| `src/modules/localtask/actions/localtask-add.ts:36-100` | `src/modules/commands/actions/cmd-*.ts` / `ns-*.ts` / `admin-*.ts` | 一条 action 一个文件，`@action({id,cli,http,input,render})` |
| `src/web/frontend/{App.tsx,store.tsx,api/,components/ui.tsx,styles/base.css,styles-v2/sidebar.css}` | `src/web/frontend/`（Vite 构建到 `src/web/public/`） | 前端；`Copyable` 直接复用 `src/web/frontend/components/ui.tsx:21-51` 的剪贴板降级口径 |
| `src/core/serve-port.ts:40-90` | 同名 | `/api/bootstrap` 认领签名 `{app:{name:'jc',version}}`；端口已有本面板则复用不重开 |

> **端口约定**：nx-kv 默认 `7877`（`src/core/paths.ts:52`）；#1 原型面板用 `7891`（`scripts/panel-server.mjs:21`）；jc 正式 `serve` 定 **`7878`**（紧邻 nx-kv，避开 7891 原型端口，避免并行演示撞车）。

### 6.2 共享 service 层 API 契约

```ts
// src/modules/commands/service.ts（对外唯一业务入口，CLI 与 HTTP 都只调它）
export interface NamespaceService {
  list(): Array<{id:string,builtin:number,count:number}>;   // #5 精简：namespaces 去掉 name/pinned，排序 builtin DESC, id
  get(id: string): Namespace | null;
  create(input: {id,name,pinned?}): Namespace;         // 保留字校验
  rename(id: string, name: string): Namespace;
  remove(id: string, opts?: {force?:boolean}): void;   // 有命令时默认 RESTRICT
}
export interface CommandService {
  list(space: string, opts?: {q?:string}): CommandRow[];
  resolve(space: string, key: string): CommandRow;      // 精确→别名→唯一前缀；歧义抛 CONFLICT
  create(input: CommandInput): CommandRow;
  update(space: string, key: string, patch: CommandPatch): CommandRow;
  batch(input: {op:'add'|'delete'; items?:CommandInput[]; keys?:string[]}): {added:string[]; removed:number};
  reveal(space: string, key: string, fileRef?:string): {absPath:string; mode:'file'|'dir'};
  run(space: string, key: string, opts?: RunOpts): RunResult;
  copyText(space: string, key: string): string;         // 返回 `jc <space> <cmd>`
}
export interface ExecService {
  expandArgs(cmd: CommandRow, extra: {args?:string[]; fileRefs?:string[]}): {argv:string[]; cwd:string};
  execute(plan: ExecPlan): Promise<RunResult>;          // spawn + 超时 + 历史落库
}
export interface FeedbackService {
  add(body:string, ctx?:{namespace_id?:string;command_id?:number}): FeedbackRow;
  submit(body:string): {derivedTaskId:number|null};     // 调 nx-kv localtask feedback
}
```

**契约约束**：CLI `input`（zod）与 HTTP `input`（zod）共用同一 schema；`run()` 返回结构一致；`transport: 'cli'|'http'` 只影响渲染与是否弹确认，不影响业务结果。

### 6.3 命令矩阵（CLI ↔ serve 路由 ↔ Web 按钮）

| CLI | HTTP | Web 按钮 / 位置 | 阶段 |
|---|---|---|---|
| `jc w` | `GET /api/namespaces` | 空间选择器下拉列表 | P1 |
| `jc <space>` | `GET /api/commands?space=<s>` | 选中空间→表格 | P1 |
| `jc <space> <cmd>` | `POST /api/commands/:space/:cmd/run` | `启动` | P1 |
| `jc <space> <cmd> --reveal` | `POST /api/commands/:space/:cmd/reveal` | `定位` | P2 |
| `jc <space> <cmd> --dry-run` | `POST /api/commands/:space/:cmd/dry-run` | `编辑`预览 / 二次确认内容 | P1 |
| `jc <space>` 每行复制对应值 | `GET /api/bootstrap`（`commands[]` 同源） | **`复制`** | P1 |
| `jc ns add / rename / rm / list` | `POST / PUT / DELETE /api/namespaces` | 空间下拉底「＋新建空间」「管理空间」 | P1 |
| `jc <space> add <name> ...` / `jc mgr add` | `POST /api/commands` | `＋ 添加` | P1 |
| `jc <space> edit <name> ...` | `PUT /api/commands/:space/:cmd` | `编辑` | P1 |
| `jc <space> rm <names...>` | `DELETE /api/commands/:space/:cmd` / `POST /api/commands/batch` | `删除` / `删除选中` | P1 |
| `jc mgr batch add/delete` | `POST /api/commands/batch` | 批量导入 / 批量删除 | P1 |
| `jc serve [--port] [--no-open]` | `GET /api/bootstrap`, `GET /api/ping` | 面板入口 | P1 |
| `jc admin backup / restore` | `POST /api/admin/backup`, `POST /api/admin/restore` | 无按钮（CLI only，`http:null`） | P1 |
| `jc admin dropbox clean` | `POST /api/admin/dropbox/clean` | 无按钮（CLI only） | P2 |
| `jc feedback <text>` | `POST /api/feedback` | `提交` | P1 |
| `jc help` | `GET /api/bootstrap` | 无（命令表下发） | P1 |

**结构性保证**：`registry.ts` 装载期自检「无 `cli` 则抛错」；按钮所需的 CLI 命令从 `commandTable()` 反查，不允许前端硬编码后端没有的命令。

### 6.4 数据目录与配置约定

```text
~/.jc/
├── jc.db                 # 唯一真相（SQLite WAL）
├── jc.db-wal             # SQLite 自动管理
├── jc.db-shm             # SQLite 自动管理
├── backups/              # VACUUM INTO 产出，保留最近 5 份
├── dropbox/<token>/      # P2：浏览器→本机绝对路径桥，可清理
├── migration-failed-<ts>.log
├── commands.json.migrated-<ts>.json   # 迁移归档（不删）
├── registry.json.migrated-<ts>.json   # 迁移归档（不删）
└── builtin.toml          # 沿用 #1 的用户盘内置命令文件（不搬进 DB，保持数据/代码分离）
```

| 环境变量 | 含义 |
|---|---|
| `JC_HOME` | 用户目录，默认 `homedir()/.jc` |
| `JC_DB` | 库文件绝对路径（最优先，测试隔离用） |
| `JC_REGISTRY_STORE` | 旧 JSON 隔离变量；映射为 `dirname(<v>)/jc.db`（等价 `NX_KV_LOCALTASK_STORE`） |
| `JC_BACKUPS` | 备份目录 |
| `JC_ALLOW_ROOTS` | 分号分隔的路径白名单（§2.2 A6） |
| `JC_SERVE_NO_OPEN` | `1` = 不起浏览器 |
| `JC_BUILTIN_TOML_PATH` | 沿用 #1 已有语义 |

### 6.5 错误码 / 退出码约定（照抄 `src/core/errors.ts:8-45`）

| Code | HTTP | CLI exit | 场景 |
|---|---:|---:|---|
| `INVALID_INPUT` | 400 | 1 | 保留字冲突、歧义参数缺失、路径不合法、多文件未用 `{files}` |
| `NOT_FOUND` | 404 | 1 | 空间/命令不存在 |
| `CONFLICT` | 409 | 1 | 前缀歧义、唯一索引冲突、`version` 乐观锁冲突、无可定位路径 |
| `BLOCKED` | 409 | 1 | 路径越界白名单、危险类型、未二次确认 |
| `EXTERNAL` | 502 | 1 | `explorer` / 目标子进程启动失败 |
| `INTERNAL` | 500 | 1 | 兜底（不泄漏堆栈） |
| `STORE_MIGRATION_FAILED` | 500 | **2** | 唯一非 1 退出码；迁移失败且已回滚，脚本据此重试 |

响应信封：`{ok:true,data}` / `{ok:false,error,code,details?}`；`--json` 下 CLI 输出 `{ok:false,error,code}`，与 HTTP 同形。

---

## 7. 启动速度专项

### 7.1 #1 实测基线（复述，全部为本机实测）

| 项 | 中位数 | 占比 |
|---|---:|---:|
| `node -e ""` 启动基线 | **118.8 ms** | ≈23% |
| 5 个重依赖静态导入（chalk / smol-toml / adm-zip / open / systeminformation） | **+321.0 ms** | ≈61% |
| ├ `systeminformation` | **+208.8 ms** | ≈40% |
| ├ `adm-zip` | +69.2 ms | 13% |
| ├ `open` | +62.8 ms | 12% |
| ├ `chalk` | +41.8 ms | 8% |
| └ `smol-toml` | +40.7 ms | 8% |
| jc 自身 bundle + 116 条 TOML 校验 | **+81.9 ms** | ≈16% |
| **`jc --help` 合计** | **521.7 ms** | 100% |
| 数据 IO + TOML 解析（`builtin.toml` 0.82ms + parse 13.26ms + registry.json 1.13ms） | ≈15 ms | <3% |

执行层对照（全热）：`npx --version` 787ms、`npx -p cowsay@1.5.0 cowsay hi` 2967ms（`--offline` 2293ms）、`npx -p nx-kv nx-kv --version` 6216ms、**直接全局 bin `nx-kv --version` 198ms**。

### 7.2 剩余瓶颈拆解（521.7ms 去哪）

1. **Node 基线 118.8ms**：不可消除（除非换 Bun/Rust/SEA）。
2. **静态重依赖 +321ms**：
   - `systeminformation` +208.8ms → 由 `src/core/capabilities.ts:23-36` 静态链 `caps/{proc,sys,net,svc}.ts` → `shared/system/adapter.ts` → 8 个 `*Manager.ts` → `import si from 'systeminformation'` 引入；`jc --help` **完全不需要**。
   - `adm-zip` +69.2ms → `src/shared/backup/zip.ts:9` 静态导入，仅 `mgr backup/restore` 需要。
   - `open` +62.8ms → `src/core/capabilities.ts:17` 静态导入，仅 `w tools` / `serve` 开浏览器需要。
   - `chalk` +41.8ms → `src/cli/{output,repl,router,selector/render}.ts`、`src/core/capabilities.ts` 静态导入；可用无依赖 ANSI 常量替代或用 tsup 拆 chunk 后置加载。
   - `smol-toml` +40.7ms → `src/core/toml.ts:9` 静态导入；DB 化后内置命令可只在读取 `builtin.toml` 时动态加载，普通 `jc <space> <cmd>` **完全不碰 TOML**。
3. **jc 自身 +81.9ms**：`dist/index.js` 172289 B + `chunk-EPEZZHEW.js` 32362 B 的 ESM 求值 + `cap.parse()` 116 条全量校验。nx-kv 的实证做法（`bin/kv.mjs:36-46`）是**入口极薄 + 动态 import 业务入口**，且 `cmdServe` 内部也全部动态 import（`src/runtime/serve.ts:21-30` 注释「静态引入会让每一条 agent 命令都背上这些模块的加载开销」）。

### 7.3 可量化方案与目标

| 措施 | 预期收益（基于 #1 单依赖隔离实测推算，标注为预期非实测） | 实施要点 |
|---|---|---|
| **M1 去掉 `systeminformation` 静态导入**：`capabilities.ts` 的 `caps/{proc,sys,net,svc}` 改为按需 `await import()`；`shared/system/*Manager.ts` 内 `si` 动态加载 | **≈ -208ms** | 不改 `adapter.ts` 工厂与测试 mock 边界；`cap.parse()` 只校验声明，不实例化 manager |
| **M2 `adm-zip` / `open` / `smol-toml` 全动态导入** | **≈ -150ms** | `shared/backup/zip.ts` 改 `await import('adm-zip')`；`capabilities.ts` 的 `open` 与 `core/open.ts` 动态；`core/toml.ts` 的 `parse` 动态加载；配合 `node:sqlite` 无第三方依赖 |
| **M3 薄入口 + tsup 代码分割**：`bin/jc.mjs` 只做版本检查 + `await import('../src/runtime/cli.ts')`；`cli.ts` 按模块 lazy `import()` | **≈ -50ms** | `chalk` 可用 12 行 ANSI 常量替代（省 +41.8ms） |
| **M4 `serve` 常驻 + 本地 HTTP 快速路径**：CLI 检测到 `GET /api/ping` 命中即把 CRUD/执行转发给 serve（对齐 nx-kv `src/runtime/serve.ts:63-73` 端口复用） | 常驻后 CRUD/查询 **< 30ms**、启动编排省掉重复冷启动 | `/api/bootstrap` 认领签名防误连别的服务；serve 内 SQLite 连接只打开一次 |
| **M5 本地 bin 优先**：`commands.resolved_bin` 在 add/install 时探测 `npm root -g` + `node_modules/.bin`，命中存绝对路径；`run` 直达 spawn | 执行层从 ~2967ms → **~198ms**（15×） | 未命中才 `npx --offline -p <pkg>@<锁定版本> <bin>`；网络解析从每次 run 挪到一次 add |

**量化目标**：

| 指标 | #1 实测 | P1 验收线 | P1 目标 | 测量口径 |
|---|---:|---:|---:|---|
| `jc --help` 冷启动中位数 | 521.7ms | **≤ 220ms** | **≤ 180ms** | 见 7.4 |
| `jc dev vite` 冷启动（不含目标进程） | ~526ms | ≤ 220ms | ≤ 180ms | 同上，`--dry-run` |
| 常驻 serve 下 CRUD 往返（CLI→HTTP→SQLite） | — | ≤ 60ms | ≤ 30ms | 100 次 P50 |
| 同功能本地 bin vs npx 执行 | 2967ms | ≤ 500ms | ≤ 300ms | 全热 8 次中位数 |

**Rust 边界结论的落点**：#1 已证明「命令目录是外部数据，内置能力才是代码」，换 Rust **不丧失**用户自定义命令的运行时可更改性。本方案的落点是：**§3 把命令目录从 JSON 升级为 `~/.jc/jc.db`，CLI/Web/serve 都只读这份外部数据；§6.2 的 service 契约与 §3.3 的 DDL 是语言无关的接口**。因此 P3 若按判据改用 Bun/SEA/Rust，只需替换 `bin` + `runtime` + `core/db` 实现层，**`jc.db` 表结构、命令数据、面板 API 契约全部不动**，用户自定义命令继续即时生效。反过来，若瓶颈主要是 npx 的 3–6s，换 Rust 完全不解决问题（子进程还是同一个 npx），所以先做 M1–M5。

### 7.4 测量脚本与统计口径

落 `scripts/bench-startup.mjs`（P1 实施时新增，非本轮）：

```js
// 交错采样消除机器负载漂移：每轮按固定顺序跑全部候选，共 25 轮，取中位数。
const candidates = [
  ['node-baseline', process.execPath, ['-e','']],
  ['deps-static-5', process.execPath, ['-e', heavyImportSnippet]],
  ['jc-help',       process.execPath, ['bin/jc.mjs','--help']],
  ['jc-w-dry',      process.execPath, ['bin/jc.mjs','w','dev','vite','--dry-run']],
]
// 每个候选 25 次 spawnSync，记录 wall ms（含 Node 启动，不含 shell），
// 输出 {p50, p90, min, max, samples} 与相对 node-baseline 的增量。
```

- 统计口径：**中位数（P50）**，同时报 P90；与 #1 同法（25 轮交错），保证数字可直接对比。
- 隔离：测冷启动时 `JC_DB` 指向 `.tool/bench-store/jc.db`，`JC_SERVE_NO_OPEN=1`，确保不连常驻 serve；测常驻路径时另起 `jc serve --port 7899 --no-open`。
- 验收**：连续 3 次运行 P50 均 ≤ 220ms 才算通过，避免偶发命中缓存的假绿。

---

## 8. 待主人决策项（需要拍板）

| # | 分歧点 | 选项 | 推荐 |
|---|---|---|---|
| **D1** | `jc <space> <cmd>` 精确语法（§4.2） | A. `jc w <space> <cmd> [args...]`（本文原推荐，保留 `w` 作为空间入口）<br>B. `jc <space>:<cmd>`（单 token）<br>C. `jc <space> <cmd>`（顶层第一个 token 即空间） | **C（#5 D8 更正）**：`w` 不是命名空间入口；原「与 claude/happy/mgr/ws/r 组冲突」的担忧不成立——现有组本身就是内置空间，`jc w l` 在 C 下仍合法（见 round5 §2.2） |
| **D2** | 拖拽拿绝对路径的实现（§2.1/§2.2） | A. 纯 Node serve + dropbox 上传桥（拿到的是副本绝对路径）+ `explorer /select` + 原生文件对话框<br>B. 引入 Electron / Tauri 壳拿原生拖放原路径（新增 100MB+ 运行时与打包链）<br>C. 只做「复制文件地址→粘贴」+ `explorer /select`，不做拖拽上传 | **A 先落 P2**；若主人坚持「拖原始文件原路径」，再批 B；若嫌 dropbox 落盘多余，退到 C |
| **D3** | 内置 116 条 `builtin.toml` 命令如何进空间（§4.1） | A. 首次迁移按 `group` 建成只读 `builtin:*` 空间，与用户空间统一在 `jc.db` 中查询<br>B. 保持 `builtin.toml` 独立只读源，面板只展示用户空间（内置命令继续走旧 `jc mgr`/`jc w` 路径）<br>C. 全量导入为用户可编辑空间，彻底废弃 `builtin.toml` | **A**：服从「三态同构 + 一份数据」，同时不破坏数据/代码分离（内置能力实现仍在代码） |
| **D4** | 每行「复制」按钮的复制内容（§4.4） | A. `jc <space> <cmd>`（推荐，#5 已在面板落地）<br>B. `jc <cmd>`（更短但跨空间可能歧义）<br>C. 带参数模板 `jc <space> <cmd> -- <args>` | **A** |
| **D5** | SQLite 驱动（§3.1） | A. `node:sqlite`（Node ≥22.13.0，与 nx-kv 完全一致，零新依赖）<br>B. `better-sqlite3`（兼容低版本 Node，但要编译原生模块 + 新增依赖） | **A**：主人要求「同 nx-kv」，且本机 Node 22.23.2 已满足 |
| **D6** | serve 默认端口 | A. `7878`（紧邻 nx-kv 7877，避开原型 7891）<br>B. 沿用原型 `7891` | **A** |
| **D7** | P3 是否启用 Bun/SEA/Rust | 按 §7.3 的 M1–M5 实测结果再判；若冷启动仍 >150ms 或有「无 Node 分发」需求才启动 | **先不做**，等 P1 数据 |

---

## 9. 门禁自检表

- [x] 逐条覆盖主人 7 点意见（①§2、②§3、③§4、④§5、⑤§6、⑥§7、⑦§0/§1/§9）
- [x] 架构总图 + P0/P1/P2/P3 阶段验收标准（§1.2、§0）
- [x] Lite DB 完整 DDL + 索引 + 迁移 + 事务并发 + 备份恢复（§3），驱动与 Node 版本对齐 nx-kv 实证
- [x] 浏览器 DnD 安全边界写清，不臆造绝对路径（§2.1）
- [x] Web 表格每行复制按钮、复制内容定稿、失败降级（§4.3-4.4）
- [x] `web/index.html` 逐行删除清单与保留清单、无左侧高亮无黑底（§5）
- [x] nx-kv 文件:行号引用抽样核对（见 §10 索引）
- [x] 生产代码零改动，仅新增 `docs/` 内容

## 10. 引用的 nx-kv 文件:行号索引（抽样核对）

| 引用 | 核对内容 |
|---|---|
| `bin/kv.mjs:2-10` | 唯一入口 + 按钮/CLI 同源声明 |
| `bin/kv.mjs:12-29` | Node 版本硬拦 + 只过滤一条 ExperimentalWarning |
| `bin/kv.mjs:36-51` | `register()` + `checkNodeVersion()` + 动态 import `runCli` |
| `src/core/db/driver.ts:1-10` | `node:sqlite` 唯一引用点 |
| `src/core/db/driver.ts:57-66` | `DatabaseSync ?? Database` 构造兼容与版本报错 |
| `src/core/db/driver.ts:77-107` | `bindValue` / `plain` / `argsOf` |
| `src/core/db/driver.ts:124-136` | `enableWal` 4 次重试 |
| `src/core/db/driver.ts:138-221` | Windows 残留 `-shm` 自愈（只改名不删） |
| `src/core/db/driver.ts:251-390` | `openRaw` + 连接级 PRAGMA（356-366） |
| `src/core/db/bootstrap.ts:190-303` | 只读探测 / 空库双检 / 版本拒绝 / 升级前备份 / legacy 导入 |
| `src/core/db/bootstrap.ts:321-343` | `openAndBootstrap` 并发瞬时错误重试 |
| `src/core/db/bootstrap.ts:439-470` | `archiveLegacyFiles` 改名归档不删 |
| `src/core/db/tx.ts:1-10, 106-199` | 同步事务、`BEGIN IMMEDIATE`、嵌套 SAVEPOINT、检测 Promise |
| `src/core/db/version.ts:90-98, 132-144` | `CURRENT_SCHEMA_VERSION=28`、`REQUIRED_NODE_VERSION='22.13.0'` |
| `src/core/db/migrator.ts:167-237` | `VACUUM INTO` 备份、mtime 排序保留 5 份 |
| `src/core/db/migrations/v1.sql:18-32` | 连接级 PRAGMA 与 WAL 说明 |
| `src/core/db/migrations/v1.sql:35-47, 118-122` | 软删除两套语义、`WHERE deleted_at IS NULL` |
| `src/core/db/migrations/v1.sql:77-113, 163-213` | `topics` / `tasks` 真实列名与类型 |
| `src/core/db/migrations/v1.sql:583-589, 620-629` | 多义不猜、快搜范围比较 |
| `src/core/db/migrations/v1.sql:820-850` | `meta` / `settings` 表与「凭据不进库」 |
| `src/core/paths.ts:6-61` | `APP_DIR`、`DB_FILE_NAME`、`defaultStoreTarget`、`NX_KV_LOCALTASK_STORE` 回落、备份目录 |
| `src/core/errors.ts:8-45` | `CODES` / `HTTP_STATUS` / `EXIT_CODE`（迁移失败=2） |
| `src/core/command-table.ts:13-33` | `CommandEntry` / `publishCommandTable` |
| `src/core/serve-port.ts:40-90` | `/api/bootstrap` 认领签名与探活 |
| `src/runtime/cli.ts:38-73, 89-120, 149-160, 287-366` | builtins、全局 flag、最长匹配、run/emit/fail |
| `src/runtime/serve.ts:21-30, 59-80` | 动态 import、端口冲突复用/顺延 |
| `src/runtime/server.ts:64-94, 105-180` | 静态越界校验、`/api/ping`、`PanelServer` |
| `src/runtime/api.ts:1-7, 25-38, 65-139` | action.http 编译路由、字面量优先排序、错误映射 |
| `src/runtime/registry.ts:1-18, 69-90` | 模块注册表与「必须有 cli」自检 |
| `src/modules/localtask/service.ts:31-37` | 禁止全表重写、repo 窄方法 |
| `src/modules/localtask/infra/repo/open.ts:7-42` | `NX_KV_DB` / `NX_KV_LOCALTASK_STORE` 映射 |
| `src/modules/localtask/actions/localtask-add.ts:36-100` | `@action({id,cli,http,input})` 声明写法 |
| `src/modules/setting/actions/setting-set.ts:15` | `sidebarNamespaces` CLI 参数语义 |
| `src/modules/system/actions/backup.ts:1-24` | `system.backup` 声明 |
| `src/web/frontend/types.ts:126-148` | `SidebarNs` / `Prefs.focusNs` |
| `src/web/frontend/components/sidebar/ns-picker.tsx:1-144` | 命名空间切换器全部交互 |
| `src/web/frontend/components/sidebar/brand-row.tsx:29-42` | 头部品牌行承载 NsPicker |
| `src/web/frontend/components/sidebar/model.ts:387-435` | `#167`/`#179` 聚焦视图不输出分区头 |
| `src/web/frontend/use-ns-persist.ts:1-66` | localStorage 优先 + settings 表备份 |
| `src/web/frontend/styles-v2/sidebar.css:28-81, 140-175` | `.ns-picker-*` 与 `.trow.ns-head` 真实 token |
| `src/web/frontend/styles/base.css:8-29` | `--ink`/`--paper`/`--canvas`/`--soft` 等真实 token |
| `src/web/frontend/components/ui.tsx:19-51` | `Copyable` 剪贴板 + `execCommand` 降级 |
| `src/web/frontend/api/cli-tree.json:1-30` | CLI 树快照结构 |
| `D:/DevProjects/my/github/nx-kv/package.json:54-56` | `engines.node >=22.13.0` |

> nx-sk 配色实证：`D:/DevProjects/my/github/nx-sk/src/web/frontend/styles/tokens/colors.css:5-26`（`--ink:#14161a`、`--soft:#f9f8f7`、`--soft-2:#eeeceb`、`--accent:#4b6b8a`、`--accent-soft:#eef2f6`、`--hover:#eeeceb`、全站禁止黑色色块）。
