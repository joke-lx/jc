# jc 主题 #5 设计定稿（2026-12-29）：表结构精简 + 语法定稿纠偏 + 启动提速实测 + 第 5 轮面板

> 本文是第 5 轮的定稿文档，承接 [2026-12-29-jc-nx-redesign.md](./2026-12-29-jc-nx-redesign.md)（#1）与 [2026-12-29-jc-round2-design.md](./2026-12-29-jc-round2-design.md)（#2）。
> 本轮四项：① 表结构审计与精简（DDL 定稿）② 语法定稿纠偏（`jc <space> <cmd>`）③ 启动提速（改前/改后实测）④ 第 5 轮面板交付。

## 0. 结论速览

| 项 | 结论 |
|---|---|
| 表结构 | #2 的 7 张表 → **4 张**（meta / settings / namespaces / commands）；删 `command_args`、`exec_history`、`feedback`；冗余字段 11 个；SQLite 未实现（面板仍 JSON），本轮只定稿 DDL |
| 语法 | 定稿 **`jc <space> <cmd>`**，`w` 不是命名空间入口（推翻 #2 D1 的 A）；现有 5 组即内置空间，`jc w l` 在新语法下仍合法，README 无需改 |
| 启动 | `jc w l` 527.6 → **270.8 ms**、`jc mgr list` 477.8 → **214.8 ms**、`jc c l` 487.1 → **218.2 ms**（改前/改后同机交错 A/B，−49%~−55%）；si / adm-zip / open 懒加载 + chalk → 内部 ANSI（依赖 5 → 4）+ TOML 解析进程级 memo |
| npx | 发布就绪缺陷已修（`files` 缺 `scripts/install-builtin.cjs`）；npx 直启 p50 **2620.7ms** vs 安装 bin **377.6ms**（≈7×），定位为零安装兜底而非主路径 |
| 门禁 | `npm ci` / `npm run build` / `npm test` 全绿，用例 280 → **288**（不减反增） |

---

## 1. 表结构审计与精简（第 1 项）

### 1.1 #2 设计里的全部表（7 张，逐表职责）

#2 §3.3 的完整 DDL（`src/core/db/migrations/v1.sql` 草案）共 7 张表：

| # | 表 | 一句话职责 |
|---|---|---|
| 1 | `meta` | 库身份与审计标志（`store_kind` / `schema_version` / `created_by` / `migrated_from_json_at`），bootstrap 双检与拒降级靠它 |
| 2 | `settings` | 键值偏好（focusSpace、allowRoots、servePort、dropboxTtlSec、defaultStrategy） |
| 3 | `namespaces` | 命令空间（主人「添加空间」；id 为 CLI 寻址 key） |
| 4 | `commands` | 一条快捷命令（空间内唯一，六类 type + strategy/fail_policy/timeout） |
| 5 | `command_args` | 静态参数行（逐行存参数，可独立增删改，kind 区分 literal/placeholder） |
| 6 | `exec_history` | 每次执行一行的 append-only 审计（argv/exit/耗时/输出尾部） |
| 7 | `feedback` | 面板评论/反馈闭环（derived_task_id 指向派生的 nx-kv 任务） |

（另：#2 明确**不设** `command_tags` 表——标签只做展示筛选不进 WHERE，这句话本轮成为删表判据的依据。）

### 1.2 逐表判定

判定规则（本轮定稿）：**P1 有读取方或写入方的保留；没有的删，后续真需要时经 `user_version` 迁移链补建**（v2 迁移的成本是一次 `CREATE TABLE`，比常年背一张死表便宜）。命令目录（namespaces/commands）是数据不是代码，存储形态永不动摇。

| 表 | 判定 | 理由 |
|---|---|---|
| `meta` | **保留** | bootstrap「探测→BEGIN IMMEDIATE 双检→迁移→归档」与拒串库（`store_kind`）都依赖它，砍掉等于放弃防降级 |
| `settings` | **保留**（键瘦身） | `focusSpace` 是 UI 当前空间的真实状态位，KV 形态正确；但 5 个键里 4 个无 P1 消费者（见 1.3） |
| `namespaces` | **保留** | 模型核心：namespaces 1:N commands |
| `commands` | **保留** | 模型核心，字段瘦身见 1.3 |
| `command_args` | **删除** | 参数从不独立查询/排序/过滤——面板与 CLI 都是拿 `target` 整体 spawn，参数随命令整存整取；#2 自己引的 nx-kv 判据「凡需要出现在 WHERE 里的东西不许进 JSON 列」反过来说：**不进 WHERE 的东西不值得一张表**。删掉少一次 JOIN、少一套 CRUD、少一个事务边界；参数并入 `target` 字符串（现状即如此）。真出现「参数级编辑 UI」时 v2 `CREATE TABLE` 补回 |
| `exec_history` | **删除** | P1 没有任何查询面（无历史 UI / CLI 子命令），每次执行写一行是纯写放大；`panel-server.runCommand` 只回显不落盘。代价仅是「从 v2 上线起才有历史」，可接受 |
| `feedback` | **删除** | 双写。反馈闭环已由 nx-kv localtask 承载（`panel-server` 的 `deriveFeedback` 直接调 `localtask feedback --feedback`，面板零持久化即可闭环到下一轮任务）；jc.db 再存一份是第二个真相源，还引入 `derived_task_id` 与 nx-kv 的对账问题 |

### 1.3 冗余字段判定（11 个）

| 表 | 字段 | 判定 | 理由 |
|---|---|---|---|
| meta | `updated_at` | 删 | meta 是写一次的库身份事实，`migrated_from_json_at` 本身就是时间戳；`updated_at` 无读取方 |
| settings | `servePort` | 删 | 端口是 CLI `--port` / env 的运行期参数，存盘必然与实际漂移 |
| settings | `allowRoots` / `dropboxTtlSec` | 删 | P2 拖拽/explorer 增强的配套（D2 未拍板），届时随功能一起进 v2 迁移 |
| settings | `defaultStrategy` | 删 | 与 `commands.strategy DEFAULT 'serial'` 双源；每条命令自己带默认值，全局默认是冗余状态 |
| namespaces | `name` | 删 | UI 极简没有空间显示名；id 即显示名（`dev`/`win`/`nx`），要改名直接改 id |
| namespaces | `aliases` | 删 | 空间别名在「精确→别名→唯一前缀」三级解析上再叠一层歧义面；空间数量个位数，无消费者；命令级 `aliases` 保留（背书梯子第 2 级） |
| namespaces | `description` | 删 | #2 自己写「UI 极简默认不展示」——无消费者 |
| namespaces | `sort_order` / `pinned` | 删 | 这是 nx-kv 侧边栏的产物；jc 面板是顶栏 pill + 表格，无侧边栏无拖拽排序；`ORDER BY builtin DESC, id` 即可 |
| namespaces | `state` | 删 | 生命周期已由 `deleted_at IS NULL` 完整表达，双源 |
| commands | `sort_order` | 删 | 同上，`ORDER BY name` |
| commands | `file_ref` / `reveal_mode` | 删 | P2 exe 增强（D2 未拍板），v2 随功能补列 |
| commands | `resolved_bin` | 删 | P3 执行层提速（#2 M5）的字段，v2 随功能补列；本轮 A/B 已证明执行层瓶颈在 npx 而非冷启动 |
| commands | `status` | 删 | `active/disabled` 无任何 UI / CLI 消费者（面板表格、编辑弹窗都不读它）；「禁用」= 删除，软删行由 `deleted_at` 兜底 |
| commands | `version` | 删 | 行级乐观锁：单用户本地库 + WAL + busy_timeout 已覆盖并发；面板 CRUD 无并发编辑场景，乐观锁只增加「带 expectedVersion 往返」的实现税 |

保留说明：`created_at`/`updated_at`（namespaces/commands）保留——每次 CRUD 都在写（有写入方），是审计与将来排序的兜底；`timeout_ms`/`cwd`/`env` 保留——`panel-server.runCommand` 现在就读 `cwd`/`env`，超时是每次执行都需要的策略位（存数据而不是写死常量，与「命令目录是数据」一致）。

### 1.4 最终表结构（DDL v1，4 张表）

```sql
-- jc schema v1 · #5 精简定稿（7 → 4 张表）
-- 连接级 PRAGMA 与 #2 一致：journal_mode=WAL / foreign_keys=ON / busy_timeout=5000 / synchronous=NORMAL
-- PRAGMA user_version 由 migrator 在事务内按步骤写入

-- ── meta：库身份与迁移标志（写一次的事实，无 updated_at）──
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- 必需键：store_kind='sqlite'、schema_version='1'、created_by='jc/0.5.0'、
--         migrated_from_json_at='<ms>'（从 commands.json 迁来时写）

-- ── settings：用户可变偏好（v1 仅 focusSpace）──
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,          -- JSON 文本
  updated_at INTEGER NOT NULL        -- epoch ms
);

-- ── namespaces：空间（现有 5 组迁移后即内置空间，CLI 寻址名不变，见 §2.2）──
CREATE TABLE namespaces (
  id         TEXT PRIMARY KEY,       -- CLI 寻址名：'w'/'mgr'/'claude'/'happy'/'ws' + 用户空间
  builtin    INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0,1)),
  deleted_at INTEGER,                -- 软删实例型：同名可重建，旧行留档
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (id <> '')
);
CREATE UNIQUE INDEX ux_namespaces_id_alive
  ON namespaces (id COLLATE NOCASE) WHERE deleted_at IS NULL;

-- ── commands：一条快捷命令（空间内唯一）──
CREATE TABLE commands (
  id           INTEGER PRIMARY KEY,  -- rowid 别名，不用 AUTOINCREMENT（省 sqlite_sequence 表）
  namespace_id TEXT    NOT NULL REFERENCES namespaces(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name         TEXT    NOT NULL,     -- `<cmd>`：对应 jc <space> <cmd>
  aliases      TEXT    NOT NULL DEFAULT '[]'
               CHECK (json_valid(aliases) AND json_type(aliases) = 'array'),
  type         TEXT    NOT NULL DEFAULT 'exe'
               CHECK (type IN ('npx','npm','exe','script','combo','alias')),
  target       TEXT    NOT NULL DEFAULT '',  -- 含参数的整体命令串（原 command_args 并回）
  desc         TEXT    NOT NULL DEFAULT '',
  tags         TEXT    NOT NULL DEFAULT '[]'
               CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  strategy     TEXT    NOT NULL DEFAULT 'serial' CHECK (strategy IN ('serial','parallel')),
  fail_policy  TEXT    NOT NULL DEFAULT 'stop'   CHECK (fail_policy IN ('stop','continue')),
  timeout_ms   INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms > 0),
  cwd          TEXT    NOT NULL DEFAULT '',
  env          TEXT    NOT NULL DEFAULT '{}'
               CHECK (json_valid(env) AND json_type(env) = 'object'),
  deleted_at   INTEGER,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  CHECK (name <> '')
);
CREATE UNIQUE INDEX ux_commands_space_name
  ON commands (namespace_id COLLATE NOCASE, name COLLATE NOCASE)
  WHERE deleted_at IS NULL;
```

索引从 6 个减到 2 个：`ix_commands_ns`/`ix_commands_type`/`ix_command_args`/`ix_exec_history`/`ix_feedback`/`ix_namespaces_order` 全部随表或查询面一起消失；空间内命令列表查询（`WHERE namespace_id AND deleted_at IS NULL ORDER BY name`）由 `ux_commands_space_name` 部分唯一索引直接覆盖。

### 1.5 与面板现状的对齐（本轮只定稿 DDL，SQLite 未实现）

面板/服务端的持久化仍是 JSON（`web/data/commands.seed.json` → `.tool/panel-commands.json`），`node:sqlite` 建库与 JSON→SQLite 迁移属 #2 的 P1 实施项，**本轮未实现，仅定稿 DDL**。已对齐的部分（本轮已改）：

| 面板 JSON 字段 | DDL 列 | 本轮动作 |
|---|---|---|
| （新增）`space` | `commands.namespace_id` / `namespaces.id` | 种子 7 条补 `space`（dev/gui/build/win/nx），服务端 POST/PUT 接受该字段 |
| `alias` | `commands.name` | 保留字段名（面板行身份），复制串改为 `jc <space> <alias>` |
| `status` | （已删） | 从种子与服务端写入路径移除，UI 本就不显示 |
| `strategy`/`failPolicy`/`cwd`/`env`/`desc`/`tags`/`type`/`target` | 同名列 | 不动 |

---

## 2. 语法定稿纠偏（第 2 项）

### 2.1 判定

定稿语法是 **`jc <space> <cmd> [args...]`**，不是 `jc w <space> <cmd>`。#2 里「`w` 从 Windows 命令组升级为用户命名空间入口」的说法错误：`w` 是一个空间的名字，不是命名空间层的入口词；多写一层 `w` 只会让每条命令都多一个无意义 token。模型不变：namespaces 1:N commands，解析梯子（精确 → 别名 → 唯一前缀）与 `--` 透传不变。每行「复制」内容必须是纯命令（agent 可直接执行，无解释、无占位符）。

### 2.2 与现有 5 组的关系（对 #2 D1 的复议）

#2 D1 的 C 选项（`jc <space> <cmd>`）当时被否，理由是「与现有 claude/happy/mgr/ws/r 组冲突」。这个担忧不成立：**现有 5 组本身就是空间**——`jc claude b`、`jc happy daemon`、`jc mgr list`、`jc ws list`、`jc w l` 在 `jc <space> <cmd>` 语法下全部已经是合法形态。内置 116 条 TOML 命令迁移时（D3 A），内置空间直接沿用现有组名 `w`/`mgr`/`claude`/`happy`/`ws` 作为 `namespaces.id`（`builtin=1` 标记只读），**不引入 `builtin:` 寻址前缀**——肌肉记忆与 `jc w l` 完全保留。用户空间不得占用保留名（5 个组名 + 顶层别名 `l`/`list` 等）。#2 D1 的推荐由此改判为 C。

连带修正：
- D3 的「按 `group` 建成只读 `builtin:*` 空间」细化为「按 `group` 建成只读内置空间，id 用组名」。
- `w` 组的 11 个 category 在扁平模型里降级为 tags（`jc w l` 列出全部 116 条，可按 tag 客户端筛选），category 不再是 CLI 层级。

### 2.3 全仓纠偏清单（`jc w ` → `jc <space> <cmd>`）

| 文件 | 处置 |
|---|---|
| `docs/2026-12-29-jc-round2-design.md` | 全文 22 处语法样例与 D1/D4/§4.2/§4.4/§6.2 表格改写为 `jc <space> <cmd>`；D1 推荐改判 C（§2.2 口径）；文首加更正横幅指向本文 |
| `web/index.html` | 方案展示区「空间与 jc w」要点、plan-detail `空间` 行、每行复制按钮文案与生成串全部改 `jc <space> <cmd>`；复制串为 `jc <space> <alias>` 纯命令 |
| `README.md` | **不改**：README 26–39 行的 `jc w l` / `jc w p 3306` 描述的是已发布的 w 组命令，在新语法下字面合法（空间 `w`、命令 `l`/`p`），不属于错误语法 |
| `.claude/skills/jc-development/references/review-checklist-and-examples.md` | **不改**：`jc w k 1234` 同上，是反例语境里的真实命令形态 |
| `docs/evidence/2026-12-29-panel-round4/probe-result.json` | **不改**：历史实测证据，记录的是第 4 轮当时的行为，改写等于伪造记录 |

### 2.4 复制串定稿

每行复制内容 = `jc <space> <cmd>`，其中 `<space>` 取该行的 `space` 字段、`<cmd>` 取 `alias`。不带任何前缀符号、不带说明文字、不带参数模板（参数模板是 D4 的 C，未采纳）。

---

## 3. 启动提速（第 3 项）

### 3.1 a) `npx jc` 安装路径可行性与发布就绪

`package.json` 现状：`bin.jc → dist/index.js`、tsup bundle（esm/node18）、`postinstall` 跑 `scripts/install-builtin.cjs` 把 `builtin.toml` 装到 `~/.jc/`。本轮发现并修复一个**发布就绪缺陷**：

- 缺陷：`files: ["dist"]` 不含 `scripts/install-builtin.cjs`，`npm pack` 出的 tarball 缺 postinstall 入口，真实安装直接 `MODULE_NOT_FOUND` 失败。
- 修复：`files` 补 `"scripts/install-builtin.cjs"`；tarball 隔离安装复测通过（`.tool/npx-test/installed`，15 个依赖 2s 装完）。

npx 直启 vs 安装 bin 直启（同一 tarball，全热，本机）：

| 路径 | p50 | min | 口径 |
|---|---:|---:|---|
| `npx --yes <tarball> w l` | **2620.7 ms** | 2361.7 | 每次 npm 参数解析 + 临时沙箱准备 + bin 定位 |
| 安装到 `node_modules/.bin` 后直启 | **377.6 ms** | 354.7 | 只剩 shim → node |
| #1 参考：`npx -p cowsay@1.5.0` | 2967 ms | — | 与实现语言无关的执行层开销 |
| #1 参考：全局 bin 直达 | 198 ms | — | |

结论：`npx je-cd` 直启**可行**（发布缺陷已修）但 inherent 开销 ~2.2s ≈ 安装 bin 的 7 倍，这部分与实现语言无关（换 Rust 不解决）。定位为**零安装兜底**；主路径是全局安装 bin，执行层提速留给 #2 M5（`resolved_bin` 本地 bin 优先，P3）。

### 3.2 b) 真实耗时拆解（改前基线构成）

复现：`node scripts/bench-breakdown.mjs --rounds 25`（交错采样取中位数）。本轮实测（`docs/evidence/2026-12-29-round5/breakdown.json`）：

| 段 | 实测 | 说明 |
|---|---:|---|
| node 基线（`node -e ""`） | 126.7–150.1 ms | 不可消除（换语言才能动） |
| + chalk | +32.0~43.3 ms | **已消除**（§3.3，chalk 依赖移除） |
| + smol-toml | +35.3~46.0 ms | 保留：`builtin.toml` 是用户的可编辑数据源（数据不是代码），TOML 解析不能绕过 |
| + systeminformation | +207.7 ms | **已消除**（懒加载，`jc w l`/`mgr`/`c` 路径完全不碰） |
| + adm-zip | +51.9 ms | **已消除**（仅 `mgr backup/restore` 需要） |
| + open | +53.1 ms | **已消除**（仅 `w tools`/`serve` 需要） |
| jc 自身（含 registry 读取） | +101~105 ms | bundle 求值 + 116 条 `cap.parse()` 校验 + TOML 解析 |
| `jc w l` 与 `mgr list` 之差 | +67.5 ms | 116 条命令的控制台打印量（非 registry 开销；registry.json 读取 ≈ 数 ms） |

（机器负载在不同时段漂移 ±20%，以上给区间；同一次运行内的 A/B 对比不受影响，见 3.4。）

### 3.3 本轮已落的改造清单

| 改造 | 文件 | 收益 |
|---|---|---|
| systeminformation 懒加载接缝 | `src/shared/system/si.ts`（新增，进程级单例 `loadSi()`）+ 8 个 `*Manager.ts` 方法内 `await loadSi()` | −208 ms；不改 adapter 工厂与测试边界（测试同步构造 manager、异步方法内才加载） |
| adm-zip 动态导入 | `src/shared/backup/zip.ts` 改 `createZip()/openZip()` 异步加载；`mgr/backup.ts`、`mgr/restore.ts` 适配 | −52 ms（仅 backup/restore 付） |
| open 动态导入 | `src/core/capabilities.ts` openCap.run 内 `await import('open')` | −53 ms（仅开浏览器付） |
| chalk → 内部 ANSI | `src/cli/color.ts`（新增 ~100 行：6 种样式 + supports-color 开关判定对齐，含纯函数 `resolveColorEnabled` 供单测）；4 个文件换用；依赖 5 → 4 | −32~43 ms；开关语义与 chalk 一致（FORCE_COLOR > 旗标 > TF_BUILD > TTY > TERM=dumb > CI/TERM），管道输出保持纯文本 |
| builtin.toml 解析进程级 memo | `src/core/toml.ts` `loadBuiltinCommands/Categories` 缓存 | REPL/多次查询免重复解析；磁盘文件仍是唯一数据源，用户编辑后重启生效（行为不变） |
| 死依赖清理 | `process.ts` 删除不存在的 `pidusage` 导入 | 隐患消除 |
| 发布就绪 | `package.json` `files` 补 `scripts/install-builtin.cjs` | npm 安装路径恢复可用 |

**没有为速度破坏命令目录的数据性**：`builtin.toml` 仍是用户可编辑的目录数据源（`smol-toml` 保留）；懒加载只发生在「这条命令根本用不到的能力」上（系统信息/压缩/开浏览器/着色），不触碰目录读取。

### 3.4 改前/改后 A/B 实测

改前 = HEAD（adfc38d）干净构建，改后 = 本轮构建；`node .tool/ab-bench.mjs --rounds 25`，两侧交错且每轮交替先后消除缓存偏差。两轮独立复测：

| 候选 | 改前 p50 | 改后 p50（第 1 轮） | 改后 p50（第 2 轮） | Δ |
|---|---:|---:|---:|---|
| node 基线 | — | 128.0 ms | 134.1 ms | — |
| `jc w l` | 527.6 / 545.6 ms | **270.8 ms** | **275.7 ms** | **−256.8 / −269.9（−48.7%）** |
| `jc mgr list` | 477.8 / 499.9 ms | **214.8 ms** | **220.4 ms** | **−263.0 / −279.5（−55.0%）** |
| `jc c l` | 487.1 / 504.8 ms | **218.2 ms** | **225.2 ms** | **−268.9 / −279.6（−55.2%）** |

- 扣除 node 基线后的 jc 自身开销：~350–370 ms → **~87–91 ms**（−75%）。
- 对照 #2 P1 验收线：`jc w dev vite --dry-run`（单行输出，等价 `mgr list` 量级）已到 **214.8~220.4 ms**，压线达标；`jc w l` 的 270 ms 里 ~68 ms 是 116 行控制台打印。
- 口径修正：#2 §7.1 的 `jc --help` 基线实为「未知命令」错误路径（本 CLI 无 `--help` 顶层命令），本轮实测全部改用真实命令路径。
- 证据：`docs/evidence/2026-12-29-round5/{ab-bench,ab-bench-2,bench-before,bench-after1,bench-after2}.json`；测量脚本 `scripts/bench-breakdown.mjs`、`scripts/bench-startup.mjs` 已入库可复现。

### 3.5 剩余项（本轮不做，注明去向）

- node 基线 ~128 ms：只能换运行时（Bun/SEA/Rust，#2 D7，等 P1 数据再判）。
- smol-toml +35~46 ms：数据源解析，保留；DB 化后按 #2 M2 思路只在实际读 TOML 时加载。
- serve 常驻（M4，CRUD ≤30ms）与薄入口拆 chunk（M3 剩余 ~50ms）：P1 实施项。

---

## 4. 第 5 轮面板交付（第 4 项）

面板单文件 `web/index.html` + `scripts/panel-server.mjs`，本轮变更：

1. **空间模型上线**：种子 7 条补 `space`（dev×3 / gui / build / win / nx），表格新增「空间」列，顶栏统计 `命令 N · 空间 M`，编辑弹窗可设空间。
2. **每行复制 = 纯命令**：`jc <space> <alias>`（无前缀、无解释），按钮 title 同步为 `复制 jc <space> <cmd>`；剪贴板失败降级为选中提示（不变）。
3. **方案展示区更新**：「空间与 jc w」要点改 `jc <space> <cmd>` 定稿口径（来源标注 #5）；「存储 Lite DB」要点改 4 张表口径；性能要点换成本轮实测数字；细节链接补 round5 文档。
4. **plan-detail 数据行**：实测基线 / 提速路线 / 执行层 / 存储 / 空间五行全部换成本轮实测与定稿口径。
5. 服务端：POST/PUT 接受 `space`，不再写 `status`（对齐 1.3/1.5）。
6. 样式不动：仍用 nx-kv/nx-sk tokens，无侧边 border 高亮、无黑底色块；无新增解释性文案。

隔离验证（不碰真实队列/注册表）：端口 **7899**、`JC_PANEL_DATA` 指向独立 store、`JC_PANEL_TASK_KEY` 隔离、反馈派生指向隔离 store。探针与截图在 `docs/evidence/2026-12-29-round5/`（`probe-result.json` + PNG），断言：精简口径展示正确、每行复制串匹配 `^jc <space> <cmd>$` 纯命令、`pageerror` 为空。

---

## 5. 门禁与验证

| 门禁 | 结果 |
|---|---|
| `npm ci` | 通过（chalk 移除后 lock 同步） |
| `npm run build` | tsup 全绿（bundle + builtin.toml 同步） |
| `npm test` | **288/288**（36 文件；280 → 288，新增 `tests/cli/color.test.ts` 8 例），用例数不减 |
| 面板探针 | 见 §4 与 evidence 目录 |

另：`vitest.config.ts` 排除 `.tool/**`（A/B 基准的 HEAD 干净构建副本带自己的 tests/，不排除会被收进来导致用例数虚翻倍）。

## 6. 决策记录（本轮新增）

| # | 决策 | 内容 |
|---|---|---|
| **D8** | 语法纠偏 | `jc <space> <cmd>` 为定稿，推翻 #2 D1 的 A；现有 5 组即内置空间，保留名不对用户空间开放（§2.2） |
| **D9** | 表结构 7 → 4 | 删 `command_args` / `exec_history` / `feedback`；`settings` 键 5 → 1；冗余字段 11 个；索引 6 → 2（§1） |
| **D10** | chalk 移除 | 内部 `src/cli/color.ts`（开关判定对齐 supports-color），依赖 5 → 4（§3.3） |
| **D11** | `status` 删除 | DDL 与面板 JSON store 同步移除；「禁用」语义由软删 `deleted_at` 承担（§1.3） |
| **D12** | npx 定位 | 发布缺陷修复后 npx 直启可用但 ~2.2s 是 inherent 开销；定为主路径之外的开发体验，执行层提速走 M5（§3.1） |
