# jc #7 第 3 轮 —— 目录结构完全对齐 nx-kv（对齐方案）

> 任务：`目录结构也需要完全对齐nx-kv`（jc #7 第 3 轮）
> 参考仓库（只读）：`D:/DevProjects/my/github/nx-kv`
> 性质：**纯结构轮** —— 不加功能、不改命令语义、不改表结构、不改面板交互。

---

## 0. 口径确认

| 口径 | 本轮做法 | 落点 |
|---|---|---|
| 先出方案再落地 | 本文件即方案，落地后回填实际结果 | §2 映射表 / §7 验收 |
| `src/core` 只放领域内核 + 数据层，不得 import runtime | `src/core/**` 零 `runtime` import（门禁 grep 断言） | §3.1 |
| `src/modules` 按领域切分，域内 `actions/ infra/ ops/ ui/ + service.ts index.ts paths.ts + _manifest.generated.ts` | 6 个域，逐域落地 | §2 / §4 |
| `src/runtime` 承载 CLI/serve/api：`cli.ts serve.ts api.ts registry.ts container.ts args.ts help.ts` | 全部落地（另加 `server.ts output.ts color.ts ctx.ts errors.ts repl.ts selector/ types/module.ts`） | §2 |
| `src/shared` 扁平化（nx-kv shared 是扁平文件 + 同名 `.test.ts`） | 扁平化 + 单测迁到同名旁置 | §5 |
| `src/web/frontend/` 承接面板 | `web/` → `src/web/frontend/`（index.html + main.js + components/ + styles/） | §6 |
| `src/groups/` 不得作为顶层目录存在 | 拆成 `src/modules/{claude,happy,mgr,w,ws}/` 五个域 | §2 |
| `src/types/` 不得作为顶层目录存在 | `node-sqlite.d.ts` → `src/core/db/`；`cli/types.ts` → `src/runtime/types/module.ts` | §2 |
| 结构轮 = 不改行为 | 全部改动限于「文件位置 + import 路径 + 打包路径」 | §7 |

---

## 1. nx-kv 分层基准（只读参考）

```
nx-kv/src/
├── core/                领域内核 + 数据层（不 import runtime / 不 import shared）
├── modules/<domain>/    功能域
│   ├── actions/<domain>-<action>.ts   一动作一文件（kebab-case 带域前缀）
│   ├── actions/_manifest.generated.ts AUTO-GENERATED，由 scripts/gen-actions.mjs 生成
│   ├── infra/…          存储 / IO / 引擎
│   ├── ops/…            领域操作
│   ├── ui/…             前端侧 UI 逻辑
│   ├── service.ts       对外业务入口（同构服务层）
│   ├── index.ts         对外出口（只做装配）
│   ├── paths.ts         本域路径权威
├── runtime/             进程壳层
│   ├── cli.ts serve.ts api.ts registry.ts container.ts args.ts help.ts
│   ├── server.ts types/module.ts …
├── shared/              跨域共享纯函数（**扁平文件**，同名 `.test.ts` 旁置）
└── web/frontend/        index.html + main/App 入口 + components/ + styles/
nx-kv/{bin,scripts,tests,docs}/   仓库根同名目录
```

依赖方向（nx-kv）：`core ← modules ← runtime`；modules **可以** import runtime；core 不 import runtime。

---

## 2. 目录映射表（改前 → 改后 → nx-kv 对应 → 理由）

### 2.1 顶层目录

| jc 改前 | jc 改后 | nx-kv 对应 | 理由 |
|---|---|---|---|
| `src/cli/` | `src/runtime/` | `src/runtime/` | jc 的 `cli/` 是**进程壳层**（路由/输出/REPL/serve/选单器），与 nx-kv runtime 语义完全一致 |
| `src/groups/` | `src/modules/{claude,happy,mgr,w,ws}/` | `src/modules/<domain>/` | nx-kv 无 groups 层；jc 的 5 个 CLI 命令组是**功能域**，按域归位 |
| `src/types/` | `src/core/db/node-sqlite.d.ts` + `src/runtime/types/module.ts` | `src/runtime/types/module.ts` | nx-kv 无独立 types 顶层目录：类型就近放 |
| `web/` | `src/web/frontend/` | `src/web/frontend/` | 面板归前端层 |
| `src/modules/commands/` | `src/modules/commands/`（域内重排） | `src/modules/<domain>/` | 已是域形态，补齐域内分层 |
| `src/shared/` | `src/shared/`（扁平化） | `src/shared/` | 对齐 nx-kv 扁平 + 同名单测 |
| `src/core/` | `src/core/` | `src/core/` | 不变 |
| （无） | `bin/jc.mjs` | `bin/kv.mjs` | 仓库根顶层目录语义对齐（见 §6.4） |
| `scripts/` `tests/` `docs/` | 同 | 同 | 已对齐 |

### 2.2 `src/cli/` → `src/runtime/`

| 改前 | 改后 | nx-kv 对应 | 理由 |
|---|---|---|---|
| `cli/router.ts` | `runtime/cli.ts` + `runtime/registry.ts` + `runtime/help.ts` | `runtime/cli.ts` / `runtime/registry.ts` / `runtime/help.ts` | router 混了三件事：组注册表 / 帮助渲染 / 路由引擎。nx-kv 三者分属三个文件 |
| `cli/output.ts` | `runtime/help.ts`（打印帮助）+ `runtime/output.ts`（`error/warning/success/cliText`） | `runtime/help.ts` | 帮助渲染归 help；输出原语留 output（nx-kv 有 `runtime/output` 同类职责，jc 特有但同层） |
| `cli/tokenize.ts` | `runtime/args.ts`（与 `parseArgs` 合并） | `runtime/args.ts` | nx-kv 的 args.ts = CLI 参数扫描与映射；tokenize + parseArgs 正是同一职责 |
| `cli/types.ts` | `runtime/types/module.ts` | `runtime/types/module.ts` | Group/Category 是「域/模块」的运行时契约，就近放 runtime/types |
| `cli/ctx.ts` `cli/errors.ts` `cli/color.ts` `cli/repl.ts` `cli/selector/*` | `runtime/` 同名 | `runtime/*` | 壳层内聚，路径不变语义 |
| `cli/serve.ts` | `runtime/server.ts`（HTTP 引导 + 静态）+ `runtime/api.ts`（`/api/*` 路由） | `runtime/server.ts` / `runtime/api.ts` | nx-kv 明确分 server（引导）与 api（路由） |
| `cli/serve-run.ts` | `runtime/serve.ts` | `runtime/serve.ts` | `jc serve` 命令入口 |
| `cli/ns-cmds.ts` | `src/modules/commands/actions/commands-ns-{list,add,remove,rename}.ts` | `modules/<domain>/actions/` | `jc ns` 是命令目录域的对外动作，一动作一文件（nx-kv `localtask-add.ts` 惯例） |
| `src/serve-entry.ts` | `src/runtime/serve-entry.ts` | `runtime/server.ts` | tsup 第二入口，随 runtime 归位 |

### 2.3 `src/groups/` → `src/modules/<domain>/`

| 改前 | 改后 | 理由 |
|---|---|---|
| `groups/claude/index.ts` | `modules/claude/index.ts` + `service.ts` + `ui/group.ts` | 域装配 / 域服务 / 展示描述三层分开 |
| `groups/happy/index.ts`、`groups/happy/stop.ts` | `modules/happy/index.ts` + `service.ts` + `ui/group.ts` + `actions/happy-stop.ts` | `happy-stop` 是域的对外动作（hook `happy.stop`） |
| `groups/mgr/*.ts`（13 个能力文件） | `modules/mgr/actions/mgr-<name>.ts` | 一动作一文件 + 域前缀（nx-kv `localtask-add.ts` 惯例） |
| `groups/mgr/index.ts` | `modules/mgr/index.ts` | 域出口 |
| `groups/w/index.ts` | `modules/w/index.ts` + `service.ts` + `ui/group.ts` | 同 claude |
| `groups/ws/{add,code,edit,list,rm}.ts` | `modules/ws/actions/ws-<name>.ts` | 同 mgr |
| `groups/ws/{store,types,paths}.ts` | `modules/ws/infra/store.ts`、`modules/ws/types.ts`、`modules/ws/paths.ts` | 存储走 `infra/`，路径权威走 `paths.ts` |
| `groups/ws/index.ts` | `modules/ws/index.ts` | 域出口 |

### 2.4 `src/shared/` 扁平化

| 改前 | 改后 | 理由 |
|---|---|---|
| `shared/meta.ts` | `shared/meta.ts` | 不变 |
| `shared/config/{launcher,paths,store,types}.ts` | `shared/config-{launcher,paths,store,types}.ts` | nx-kv shared 是**扁平文件**，无按子域建目录 |
| `shared/registry/{confirm,paths,prompt,store,types,validate}.ts` | `shared/registry-{confirm,paths,prompt,store,types,validate}.ts` | 同上 |
| `shared/system/*.ts`（10） | `shared/system-*.ts` | 同上 |
| `shared/backup/{manifest,zip}.ts` | `modules/mgr/infra/backup/{manifest,zip}.ts` | 备份只服务 mgr 域 → 归域内 `infra/`（shared 只留跨域共享） |
| `shared/registry/handlers/*.ts`（5） | `modules/mgr/infra/handlers/*.ts` | npm/py/exe 执行引擎只服务 mgr 域 → 归域内 `infra/` |

**取舍说明**：nx-kv 的 `shared/` 允许 `blocks/` `links/` 两个子目录，但主体是扁平文件。本轮按「跨域共享才进 shared」原则扁平化；
jc 与 nx-kv 的差异是 jc 的 shared 里仍有少量**带 IO 的**工具（registry store / prompt / config store），
因为 `core`（数据层）与 `runtime`（壳层）都要用它们，放进 `modules/<domain>` 会形成 `core → modules` 反向依赖。
本轮保留它们在 shared，并在 §7 记录为**已知偏离**。

### 2.5 `src/modules/commands/` 域内重排

| 改前 | 改后 | nx-kv 对应 | 理由 |
|---|---|---|---|
| `modules/commands/service.ts` | `modules/commands/service.ts` | `service.ts` | 已是同构服务层，不动 |
| `modules/commands/repo.ts` | `modules/commands/infra/repo.ts` | `infra/repo/` | 窄方法持久层 → `infra/` |
| `modules/commands/exec.ts` | `modules/commands/infra/exec.ts` | `infra/`（引擎） | 子进程引擎 → `infra/` |
| `modules/commands/reserved.ts` | `modules/commands/ops/reserved.ts` | `ops/` | 领域操作（保留名校验）→ `ops/` |
| （新） | `modules/commands/ui/wire.ts` | `modules/<domain>/ui/` | 面板 wire 形态映射（`toWire`/`fromWire`）属前端侧 UI 逻辑，从 serve.ts 抽出归域 |
| （新） | `modules/commands/actions/commands-ns-*.ts` | `actions/` | `jc ns` 四条子命令拆成一动作一文件 |
| （新） | `modules/commands/paths.ts` | `paths.ts` | 域路径权威（DB 位置） |
| （新） | `modules/commands/index.ts` | `index.ts` | 域出口 |

### 2.6 `src/core/`

| 改前 | 改后 | 理由 |
|---|---|---|
| `core/{builtin.toml,capabilities.ts,dispatch.ts,toml.ts,types.ts}` | 不变 | 领域内核 + 数据层 |
| `core/caps/*.ts` | 不变 | 内核能力实现 |
| `core/db/*.ts` | 不变（+ `node-sqlite.d.ts`） | 数据层 |
| `core/capabilities.ts` 里 `import { mgrAddCap } from '../groups/mgr/add.js'` | `import { mgrAddCap } from '../modules/mgr/actions/mgr-add.js'` | hook 表随能力实现归域（路径改写） |

**已知偏离（唯一一处）**：`src/core/capabilities.ts` 需要**加载期完备**的 hook 表（`core/toml.ts` 解析每条 `[[command]]` 时校验 `cap.parse`），
而 mgr/ws/happy 的能力实现按 nx-kv 口径住在 `modules/<domain>/actions/`。因此 core 存在 `core → modules` 的**值引用**（无循环：域动作只 type-import core）。
nx-kv 无此问题是因为它没有「声明式命令 + hook 表」这一层。
本轮不改这条链路（改它需要把 TOML 加载从模块顶层挪到运行期，属于行为变更），仅记录并加门禁断言：`src/core/**` 不得 import `runtime`。

---

## 3. 门禁对应的可检查断言

| 门禁 | 断言方式 |
|---|---|
| `src/` 无 nx-kv 没有的顶层目录 | `ls src/` = `core modules runtime shared web`（+ 根级 `index.ts`） |
| `src/core` 不 import runtime | `grep -r "runtime" src/core/` 无命中 |
| `src/shared` 扁平 | `ls src/shared/` 无子目录 |
| 域内分层齐备 | 每个 `src/modules/<d>/` 含 `index.ts service.ts actions/_manifest.generated.ts`；有存储的域另有 `paths.ts` |
| 面板结构 | `src/web/frontend/{index.html, main.js, components/, styles/}` |
| postinstall 可用 | `npm run build` 后 `node scripts/install-builtin.cjs` 退出 0；`JC_BUILTIN_TOML_PATH` 指向临时路径验证落盘 |
| 用例数不减 | 改前 333 → 改后 ≥ 333 |

---

## 4. `_manifest.generated.ts` 格式对齐

nx-kv 的 `actions/_manifest.generated.ts` 由 `scripts/gen-actions.mjs` 生成，头部固定为
`// AUTO-GENERATED —— 由 scripts/gen-actions.mjs 生成，勿手改。`

jc 本轮新增 `scripts/gen-manifest.mjs`（同机制）：扫 `src/modules/*/actions/*.ts` + 解析 `src/core/builtin.toml`，
生成两份清单：

- `src/modules/<d>/actions/_manifest.generated.ts` —— **nx-kv 原位**（域内 action 清单）
- `src/modules/<d>/_manifest.generated.ts` —— **任务书要求的「模块根」位**：声明域 id + 重导出上面的清单

（两处同源、一份真值，避免清单分叉。）

---

## 5. `src/shared` 单测归位

nx-kv 的 shared 单测与源码**同名旁置**（`src/shared/attach.ts` + `src/shared/attach.test.ts`）。
本轮把 jc 的 `tests/shared/**` 按此口径迁到 `src/shared/<name>.test.ts`：

```
tests/shared/config/launcher.test.ts  → src/shared/config-launcher.test.ts
tests/shared/config/paths.test.ts     → src/shared/config-paths.test.ts
tests/shared/config/store.test.ts     → src/shared/config-store.test.ts
tests/shared/meta.test.ts              → src/shared/meta.test.ts
tests/shared/registry/paths.test.ts   → src/shared/registry-paths.test.ts
tests/shared/registry/prompt.test.ts  → src/shared/registry-prompt.test.ts
tests/shared/registry/store.test.ts   → src/shared/registry-store.test.ts
tests/shared/registry/validate.test.ts→ src/shared/registry-validate.test.ts
tests/shared/registry/handlers/*.test.ts → src/modules/mgr/infra/handlers/*.test.ts
tests/shared/system/{cpu,disk,process}.test.ts → src/shared/system-{cpu,disk,process}.test.ts
```

其余测试按新结构重排：`tests/cli/**` → `tests/runtime/**` + `tests/modules/**`；`tests/core/**` 原地不动。

---

## 6. 面板迁移（`web/` → `src/web/frontend/`）

### 6.1 文件切分

```
web/index.html                     → src/web/frontend/index.html   （只留结构 + 外链）
  内联 <style>（150 行）            → src/web/frontend/styles/panel.css
  内联 <script>（310 行 IIFE）      → src/web/frontend/main.js + components/*.js
web/data/commands.seed.json        → src/web/frontend/data/commands.seed.json
```

### 6.2 前端模块切分（`src/web/frontend/`）

```
main.js               入口：装配 + 初始 load()
components/api.js         fetch 封装 + esc()
components/command-table.js  命令表渲染 / 选中 / 复制 / 启动
components/edit-modal.js    编辑弹窗（添加 / 编辑）
components/plan-panel.js    方案展示区（含 PLAN 常量与折叠）
components/feedback.js      反馈提交 / 评论
styles/panel.css      全部样式
```

原 IIFE 的共享状态（`items` / `selected` / `editingKey`）提到模块级 `state.js`（导出可变 state 对象），
行为（渲染、事件、提示文案）逐条保持不变；`<script>` 改为 `type="module"`（ESM，天然 defer，DOM 已就绪）。

### 6.3 静态服务归属（**二选一：留 `scripts/panel-server.mjs`**）

- **决定**：静态服务**留在** `scripts/panel-server.mjs`（薄壳：解析端口、设隔离 `JC_DB`、调 `startPanelServer`），
  HTTP 服务实现从 `src/cli/serve.ts` 迁到 `src/runtime/server.ts`，路由迁到 `src/runtime/api.ts`。
- **理由**：① `scripts/panel-server.mjs` 是**面板专用隔离实例**（端口 7891 + 隔离 DB），与 `jc serve`（7878 + 真实 DB）
  是两种运行形态，薄壳放 scripts 层最省事；② nx-kv 的 `bin/kv.mjs serve` 与 jc 的 `jc serve` 语义已对齐，
  面板脚本只是多一个「隔离演示实例」；③ 若把静态服务再挪进 `src/runtime/`，会与 `runtime/server.ts` 职责重叠，
  反而偏离 nx-kv「runtime 是壳层、scripts 是运维脚本」的分工。

### 6.4 仓库根 `bin/`

nx-kv 有 `bin/kv.mjs`（源码直跑），jc 是**打包发布型**（`dist/index.js`）。
本轮新增 `bin/jc.mjs` 薄启动器（`import('../dist/index.js')`），`package.json` 的 `bin.jc` 指向它，
`files` 增加 `"bin"`（保住 #5 修过的 `scripts/install-builtin.cjs` 条目不回退）。
启动语义不变：仍是同一个 `dist/index.js` 入口、同一套退出码。

---

## 7. 验收（回填实际结果）

| 门禁 | 结果 |
|---|---|
| `npm run build`（tsup + sync:builtin） | 回填 |
| `npm test` 用例数（改前 333） | 回填 |
| 面板可启动 + 真实浏览器探针（无 MCP） | 回填 |
| `src/` 顶层目录 = core/modules/runtime/shared/web | 回填 |
| `src/core` 零 runtime import | 回填 |

> 已知偏离清单（须如实报告）：
> 1. `src/core/capabilities.ts → modules/*/actions/*` 的值引用（hook 表完备性要求，见 §2.6）。
> 2. `src/shared` 仍含少量带 IO 的跨域工具（见 §2.4 取舍说明）。
> 3. 面板静态资源仍不随 npm 包发布（`files` 未含 `src/web/frontend`，与改前 `web/` 同样不发布）——**本轮不改**。
