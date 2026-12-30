# File Index — jc (`je-cd`)

> 每个源文件的角色速查。组织顺序：入口 → runtime → core → modules → shared → web → tests。
> 目录分层与 nx-kv 完全同构（#7 轮：`core / modules / runtime / shared / web(frontend)`）。
>
> **Generated**: 2026-12-30 | **Version**: 0.4.0 | **Status**: 阶段 4 完成（#7 目录对齐 nx-kv 分层）

## 📍 入口

| 文件 | 作用 |
|---|---|
| `src/index.ts` | shebang 入口：`process.argv.slice(2)` 后判定 TTY+无参 → `runRepl()`，否则 `route(argv)`。`main().catch` 捕获错误打印并 `exit(1)`。 |
| `bin/jc.mjs` | 发布后的薄启动器：`import ../dist/index.js`（`package.json bin` 指向它）。 |

---

## 🧭 `src/runtime/` — CLI / 交互 / 服务（装配与接线层）

| 文件 | 作用 |
|---|---|
| `src/runtime/cli.ts` | **路由引擎**（原 `src/cli/router.ts`）。`route` / `routeDispatch` / `dispatchUserSpace` / `resolveCommand`。`routeDispatch` 是唯一递归调用点；`jc r <alias>` 糖、`jc <alias>` mgr fallback、help 旗标、平台门禁（CLI 层）、mgr-only selection-style fallback 全在此收敛。 |
| `src/runtime/args.ts` | `parseArgs`（length-aware 解析）+ `tokenize`（引号/反斜杠 tokenizer，原 tokenize.ts 合并于此）。 |
| `src/runtime/registry.ts` | 组注册表：`registerGroup` / `resolveGroup` / `listGroupCommands` / `registeredGroups`（顶层 help 按注册顺序枚举）。 |
| `src/runtime/help.ts` | **帮助渲染层**：`printHeader` / `printCommands` / `printCommandHelp` / `printGroupHelp` / `printCategoryHelp` / `printTopLevelHelp`。 |
| `src/runtime/output.ts` | 输出辅助：`getStyledCliName()`、`error/warning/success`、`cliText()`（`{cli}` 字面替换成当前 CLI 名）→ **已上移至 `src/shared/output.ts`**（core 不依赖 runtime；本文件删除）。 |
| `src/runtime/color.ts` | 无依赖 ANSI 着色 → **已上移至 `src/shared/color.ts`**（理由同上，本文件删除）。 |
| `src/runtime/ctx.ts` | `defaultCtx`：dispatch 唯一上下文（`dryRun:false` + `confirm` + 空 `audit`）。独立成模块是为了打破 `router → modules → router` 循环依赖。 |
| `src/runtime/errors.ts` | `CliExitError` —— REPL 专用异常。把"命令想退出"变"可捕获的错误"。 |
| `src/runtime/repl.ts` | **交互式 Shell**：TTY + 裸 `jc` 进入。`runRepl()`（主循环 + 拦截 `process.exit`）+ `executeReplTokens(tokens, deps)`（单轮执行 + 缺参走 selector+prompt 重试）。`ReplDependencies` 形态全可注入 → 测试无 TTY。 |
| `src/runtime/selector/index.ts` | **TUI 原始键盘选择器**（raw mode）。`selectInternal` + 三个条目适配函数（`selectGroupCommand` / `selectRegistryAlias` / `selectChoice`）。 |
| `src/runtime/selector/state.ts` | 纯 reducer：**无 I/O、无 ANSI、无 process**。`SelectorItem` / `reduceSelector` 状态机。 |
| `src/runtime/selector/render.ts` | Primary-screen 渲染器：逐行 erase + 重绘 + cursor hide/show。 |
| `src/runtime/server.ts` | **面板 HTTP 服务**（原 serve.ts）：`startPanelServer` / `findPkgRoot`；静态文件从 `src/web/frontend/` 读，`/api/*` 先进 `api.ts` 的 ApiRouter。 |
| `src/runtime/api.ts` | 面板 API 路由层：`ApiRouter` 把注册表 action 的 `http: [METHOD, path]` 声明编译成路由表（无手写路由）；`runAction` 统一归一 + zod 校验（wire 序列化走 `modules/commands/ui/wire.ts`）。 |
| `src/runtime/action-base.ts` | **action 基类**（nx-kv 同构）：`ActionBase<TInput>` 幻影字段 `_input` + `ActionInput` 类型样板；依赖经容器。 |
| `src/runtime/action-decorator.ts` | **action 装饰器**：`@action({ id, cli, http, input, args, flags, render, respond })` 声明 + zod 契约 + 实现同文件；`zodActionsOf` 装配成 `BoundAction`。 |
| `src/runtime/action-cli.ts` | CLI 侧 action 执行器：`matchActionCli`（cli 路径最长匹配）/ `runActionCli`（位置参数 + 旗标映射 + render），`jc ns …` 由此派生。 |
| `src/runtime/action-registry.ts` | 全量 action 注册表：聚合各模块 `commandsActions` / `systemActions`（懒加载缓存），ApiRouter 与 CLI 共用。 |
| `src/runtime/serve.ts` | 面板启动编排（openServices → server → 自动开浏览器）。 |
| `src/runtime/serve-entry.ts` | tsup 第二入口 → `dist/runtime/serve-entry.js`（`scripts/panel-server.mjs` / `scripts/serve-dev.mjs` 加载它）。 |
| `vite.config.ts` | 前端 dev 服务器（`root: src/web/frontend`，`/api` + `/docs` 代理到 `JC_SERVE_PORT`）。 |
| `scripts/dev.mjs` | `pnpm start` 启动器（对齐 nx-kv）：端口协商 + 先后端后 vite + 单一 Ctrl+C 退出。 |
| `scripts/serve-dev.mjs` | dev 后端薄入口：读 `JC_SERVE_PORT` 起 `startPanelServer`（隔离 `.tool/jc.db`）。 |
| `src/runtime/container.ts` | **依赖容器**（nx-kv 同构）：`Container.register/get/create`，预注册 `config` + `appInfo`（认领签名） + `services`（懒加载 `modules/commands/service.js`）。 |
| `src/runtime/types/module.ts` | `CommandHandler` / `Category` / `Group` 接口。 |

---

## ⚙️ `src/core/` — 领域内核 + 数据层（**不 import runtime**）

| 文件 | 作用 |
|---|---|
| `src/core/builtin.toml` | **命令注册表的唯一事实来源**。117 条 `[[command]]` + 11 个 `[[category]]`；`?raw` 嵌入 dist；运行时优先读用户盘 `%APPDATA%\jc\builtin.toml`。 |
| `src/core/types.ts` | 共享类型：`Param` / `TOMLCategory` / **`TOMLCommand`** / `ArgChoice` / **`Ctx`**。 |
| `src/core/toml.ts` | TOML 加载 + schema 校验（每条跑 `cap.parse` 加载期校验）。 |
| `src/core/dispatch.ts` | **唯一调用点（模板方法）**。不变量全收敛：`enabled` / `platform` / `bindParams` / `expandTemplate` / danger `ctx.confirm` / dryRun / audit。 |
| `src/core/capabilities.ts` | `Capability<C>` 接口 + 注册表。预置 `spawn` / `open` / `sh` + 真逻辑域 hook（proc/sys/net/fs/svc/reg/user/mgr/happy/ws/commands-ns）。 |
| `src/core/caps/proc.ts` | proc 域 8 hook：port / portkill / kill / killname / ps / top / mem / psg。 |
| `src/core/caps/sys.ts` | sys 域 12 hook：sysinfo / host / uptime / cpu / meminfo / disk / diskfull / gpu / bios / bat / mon / powercfg。 |
| `src/core/caps/net.ts` | net 域 15 hook：ip / ip4 / dns / ns / ping / trace / route / conn / wifi / wifipwd / wifiexp / proxy / portscan / mac / share。 |
| `src/core/caps/fs.ts` | fs 域 13 hook：ls / pwd / cd / rm / del / mkdir / touch / cp / mv / find / size / dtree / ln。 |
| `src/core/caps/svc.ts` | svc 域 5 hook：list / start / stop / restart / delayed。 |
| `src/core/caps/reg.ts` | reg 域 4 hook：query / set / del / find。 |
| `src/core/caps/user.ts` | user 域 4 hook：who / list / admin / runas。 |
| `src/core/db/` | **Lite DB 数据层**（node:sqlite，懒加载）：`driver.ts`（连接）/ `paths.ts`（JC_DB 三级路径）/ `bootstrap.ts`（建表）/ `migrate.ts` / `tx.ts` / `errors.ts` / `builtin-seed.ts` / `import-json.ts`（seed 从 `src/web/frontend/data/commands.seed.json`）/ `node-sqlite.d.ts`（类型声明）。 |

---

## 📦 `src/modules/<domain>/` — 领域模块（actions / infra / ops / ui + service + index + paths）

每个模块同构：`actions/<域>-<动作>.ts`（一个对外动作一个文件）+ `infra/`（存储与引擎）+ `ops/`（域操作）+ `ui/`（装配描述）+ `service.ts`（同构服务层出口）+ `index.ts`（公共出口）+ `paths.ts`（路径）+ `_manifest.generated.ts`（`scripts/gen-manifest.mjs` 生成，勿手改）。

### `commands/` — 用户空间命令 CRUD + 执行

| 文件 | 作用 |
|---|---|
| `service.ts` | `openServices` / `closeServices`：Lite DB 服务层（面板与 CLI 共用）。 |
| `paths.ts` | re-export `core/db/paths`。 |
| `actions/commands-ns-{list,add,remove,rename}.ts` | `commands.ns.*` hook 实现：命名空间管理。 |
| `infra/repo.ts` | DB repository（命令 CRUD）。 |
| `infra/exec.ts` | 命令执行引擎。 |
| `ops/reserved.ts` | 保留命名空间（内置命令占据的 ns）。 |
| `ui/wire.ts` | `toWire` / `fromWire`：面板 API 的 DTO 序列化。 |

### `w/` — 87 条 Windows 快捷命令（11 categories）

| 文件 | 作用 |
|---|---|
| `service.ts` | `wCommands()` / `wCategories()`：从 builtin.toml 加载 + category 描述自动拼命令数。 |
| `ui/group.ts` | `W_GROUP` 描述常量。 |

### `mgr/` — 13 条 alias 注册命令

| 文件 | 作用 |
|---|---|
| `actions/mgr-{add,install,list,check,run,rm,rename,cname,config,backup,restore,export,import}.ts` | `mgr.*` hook 实现（原 `src/groups/mgr/*.ts`）。 |
| `infra/registry-store.ts` | registry 持久层（原 `shared/registry/store.ts`）：原子写 / `withFile` / alias 恒小写。 |
| `infra/handlers/{base,npm,py,exe,index}.ts` | `ItemHandler` 抽象基类 + 三 kind 工厂表。 |
| `infra/backup/{zip,manifest}.ts` | zip 打包 / 备份清单。 |
| `ops/registry-ops.ts` | 域操作出口（re-export infra API）。 |

### `ws/` — 5 条 workspace 快捷路径

| 文件 | 作用 |
|---|---|
| `actions/ws-{add,code,edit,list,rm}.ts` | `ws.*` hook 实现。 |
| `infra/store.ts` | 独立持久层（`WsItem` / tmp+rename 原子写）。**与 mgr registry 刻意分离**。 |
| `ops/workspace-ops.ts` | 域操作出口。 |
| `types.ts` / `paths.ts` | `WsItem` schema + `JC_WS_PATH` 三级路径。 |

### `claude/` `happy/` — 包装组

| 文件 | 作用 |
|---|---|
| `claude/service.ts` | `claudeCommands()` / `claudeDefaultRun()`（4 条，全 toml 加载）。 |
| `happy/service.ts` | `happyCommands()` / `happyDefaultRun()`（6 条）。 |
| `happy/actions/happy-stop.ts` | `happy.stop` Capability 实现：拉停 happy 后台进程。 |
| `*/ui/group.ts` | `CLAUDE_GROUP` / `HAPPY_GROUP` 描述常量。 |

---

## 🔗 `src/shared/` — 跨域共享（**扁平文件**，同名 `.test.ts` 旁置）

| 文件 | 作用 |
|---|---|
| `meta.ts` | **品牌常量唯一来源**：`META` + `CLI_TOKEN = '{cli}'`。 |
| `color.ts` | 无依赖 ANSI 着色（#5 启动提速，替代 chalk）：`resolveColorEnabled` / `colorEnabled` / `ansi`。 |
| `output.ts` | 输出原语：`error` / `warning` / `success` / `getStyledCliName` / `cliText()`（`{cli}` 字面替换）。core 能力层与 runtime 帮助层共同依赖。 |
| `config-types.ts` | `CliConfig` schema + `CLI_NAME_RE`。 |
| `config-paths.ts` | `getCliConfigPath` + `getBuiltinConfigPath`。 |
| `config-store.ts` | `readCliConfig` / `writeCliConfig` / `getCliNameInfo`（env > config > 默认）/ launcher 记录。 |
| `config-launcher.ts` | **CLI 别名 launcher（cname）**：plan / install / uninstall / isOwned / detectJcBinDir。 |
| `registry-types.ts` | `RegistryItem` / `RegistryFile` / `ALIAS_RE`。 |
| `registry-paths.ts` | `getRegistryPath`：env > XDG > APPDATA/~/.config。 |
| `registry-prompt.ts` | 行缓冲 prompt / `promptChoice` / `isInteractive` / `NoTTYError` / `CANCEL_SENTINEL` / `_resetPromptIO`。 |
| `registry-confirm.ts` | y-only 确认 helper。 |
| `registry-validate.ts` | `validateSource`。 |
| `system-adapter.ts` | systeminformation 工厂表（唯一引入面，core/caps 只从这里拿 manager）。 |
| `system-{cpu,disk,gpu,memory,network,os,process,service}.ts` | 各域 adapter。 |
| `system-si.ts` | `systeminformation` 懒加载（#5 启动提速）。 |

> registry 存储本体在 `src/modules/mgr/infra/registry-store.ts`（mgr 域私有，不进 shared）。

---

## 🖥 `src/web/frontend/` — 面板前端（nx-kv 同构）

| 文件 | 作用 |
|---|---|
| `index.html` | 面板骨架（仅 markup + css link + `<script type="module" src="./main.js">`）。 |
| `main.js` | 前端入口：装配组件 + `load()`。 |
| `state.js` | 前端共享状态（`items` / `selected` / `editingKey`）。 |
| `components/api.js` | fetch 封装。 |
| `components/command-table.js` | 命令表渲染。 |
| `components/edit-modal.js` | 编辑弹窗。 |
| `components/reload.js` | 组件间刷新回调注册（打破 command-table ↔ edit-modal 依赖环）。 |
| `styles/panel.css` | 样式。 |
| `data/commands.seed.json` | 首次 bootstrap 的种子数据。 |

> 静态托管保留在 `scripts/panel-server.mjs`（不改 #6 面板行为），它加载 `dist/runtime/serve-entry.js`。

---

## 🧪 `tests/` — vitest 单元测试（`src/shared/` 用例同名旁置）

| 文件 | 覆盖 |
|---|---|
| `tests/runtime/cli.test.ts` | dispatch 降级：`jc r <alias>` 糖 / mgr alias fallback / 未知命令 / help 旗标 / 平台门禁。 |
| `tests/runtime/cli-space.test.ts` | 带空格参数路由。 |
| `tests/runtime/args.test.ts` | tokenize：引号/转义/反斜杠保留/未闭合报错。 |
| `tests/runtime/help.test.ts` | `printCommandHelp` `{cli}` 替换 / help 导出形态 / 命令元数据 {cli} 守卫。 |
| `tests/runtime/repl.test.ts` | exit 拦截、help、缺参重试、selector、registryAliasRequired、argChoices、EOF 退出、子进程自然退出。 |
| `tests/runtime/selector/*` | 纯 reducer / 渲染 / selectInternal 端到端。 |
| `tests/runtime/server.test.ts` | 面板 HTTP 服务。 |
| `tests/core/*` | toml schema / dispatch 不变量 / capabilities / db bootstrap。 |
| `tests/modules/mgr/*` | add/install/list/run/rm/rename/cname/config/backup/restore/export-import/go/interactive。 |
| `tests/modules/ws/handlers.test.ts` | ws 12 case。 |
| `tests/modules/commands/service.test.ts` | 命令 service 层。 |
| `src/shared/*.test.ts` | meta / color / output / config-* / registry-* / system-*（旁置单测）。 |

---

## 🔁 关键依赖方向（nx-kv 同构）

```
runtime/  →  modules/ + core/ + shared/
modules/  →  core/ + shared/
core/     →  shared/（仅 color/output/meta/config-paths）
core/     ✗ 不 import runtime（#7 起：输出原语上移 shared 后零违规）
shared/   ✗ 不 import 任何上层
```

---

## 📊 规模速览

| 区域 | 说明 |
|---|---|
| `src/index.ts` | 1 文件入口 |
| `src/runtime/` | 17 文件（CLI/交互/面板服务/容器） |
| `src/core/` | 21 文件（builtin.toml + db/ + caps/ + dispatch/toml/types/capabilities） |
| `src/modules/` | 6 域（claude/commands/happy/mgr/w/ws），60 文件 |
| `src/shared/` | 25 文件（扁平，含旁置单测） |
| `src/web/frontend/` | 12 文件（html/js/css/seed） |
| `tests/` | 27 文件（41 个测试文件含旁置 → 334 用例） |

---

## 🧭 修改索引（"想做什么 → 改哪里"）

| 想做什么 | 改哪 |
|---|---|
| 加一条 spawn / open / sh 命令 | `src/core/builtin.toml` 加 `[[command]]` —— **无需改代码** |
| 加一条真逻辑命令 | `src/modules/<域>/actions/` 新 hook 文件 + `src/core/capabilities.ts` 注册 + toml |
| 加一个域模块 | `src/modules/<域>/`（actions/infra/ops/ui/service/index）+ `src/runtime/registry.ts` 注册 + toml |
| 加一个 mgr kind | `src/modules/mgr/infra/handlers/<kind>.ts` + `handlers/index.ts` 表加一行 |
| 改 CLI 名 / 数据目录名 | `src/shared/meta.ts` 的 `META` |
| 改数据文件路径语义 | `src/shared/registry-paths.ts` / `src/shared/config-paths.ts` / `src/core/db/paths.ts` |
| 用户内联逻辑（免代码） | `builtin.toml` 用 `hook = "sh"` + `with.cmd` |
| 改面板 UI | `src/web/frontend/`（components + styles） |
| 改面板 API | `src/modules/<domain>/actions/*.ts`（`@action` 声明 `http` 面；DTO 在 `modules/commands/ui/wire.ts`） |
| 改 REPL 行为 | `src/runtime/repl.ts` + `src/runtime/selector/*` |
| 改交互 prompt | `src/shared/registry-prompt.ts`（所有 caller 自动受益） |
| 改输出样式 / `{cli}` | `src/shared/color.ts` / `src/shared/output.ts` |

---

## ⚠️ Critical Invariants（不可破坏）

1. **dispatch 唯一调用点** —— 不变量（confirm / platform / dryRun / audit）全收敛在此；Capability 无机会绕过。
2. **`{cli}` 单字面 token** —— `replaceAll` 零误伤；漏过 `cliText()` 显示字面 `{cli}`（响亮失败）。
3. **加载期全量校验** —— 每条 `[[command]]` 跑 `cap.parse`，失败即抛。
4. **alias 恒小写** —— `^[a-z0-9][a-z0-9_-]{0,31}$`；写读都 lowercase。
5. **非 TTY 必显式报错** —— 所有 prompt 都先 `isInteractive()`，非 TTY 抛 `NoTTYError` → exit 2。
6. **y-only 确认** —— `Y` / `yes` / 空 / `n` 都算 "no"。
7. **JC_CLI_NAME env 锁** —— env 设置 → `cname set/reset` 拒绝。
8. **CLI 别名 ≠ 数据目录别名** —— `bb` alias 仍用 `jc` 数据目录。
9. **ws 与 mgr registry 分文件** —— 独立 store，独立 `paths.ts`。
10. **prompt 模块顶端不挂 stdin listener** —— 否则 import 此模块的命令退不出。
11. **REPL 拦截 `process.exit`** —— 替换为抛 `CliExitError`；87 处调用点零改动。
12. **数据文件不通过代码 import 路径访问** —— 全部走 `paths.ts` 解析的磁盘绝对路径。
13. **core 不 import runtime** —— 输出/颜色原语放 `src/shared/`；运行时钩子表（capabilities）是唯一例外。
14. **shared 保持扁平** —— 跨域共享 = 同名 `.test.ts` 旁置；域私有实现归 `modules/<域>/infra/`。
15. **manifest 勿手改** —— `src/modules/*/_manifest.generated.ts` 由 `pnpm run gen:manifest` 生成。
