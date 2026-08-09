# File Index — jc (`je-cd`)

> 每个源文件的角色速查。组织顺序：入口 → CLI 层 → core → groups → shared → tests。
>
> **Generated**: 2026-08-08 | **Version**: 0.4.0 | **Status**: 阶段 4 完成（声明式命令模型 + Capability）

## 📍 入口

| 文件 | 作用 |
|---|---|
| `src/index.ts` | shebang 入口：`process.argv.slice(2)` 后判定 TTY+无参 → `runRepl()`，否则 `route(argv)`。`main().catch` 捕获错误打印并 `exit(1)`。 |

---

## 🧭 `src/cli/` — 路由 + 渲染 + 交互

| 文件 | 作用 |
|---|---|
| `src/cli/router.ts` | **路由引擎**。`parseArgs` / `route` / `routeDispatch` / `resolveCommand` / `resolveGroup` / `listGroupCommands` / `printTopLevelHelp`。`routeDispatch` 是唯一递归调用点；`jc r <alias>` 糖、`jc <alias>` mgr fallback、help 旗标、平台门禁（CLI 层）、mgr-only selection-style fallback 全在此收敛。 |
| `src/cli/output.ts` | **渲染层**。`cliText()`（`{cli}` 字面替换成当前 CLI 名）、`getStyledCliName()`（chalk 包裹）、`printHeader` / `printCommands` / `printCommandHelp` / `printGroupHelp` / `printCategoryHelp`、导出 `error/warning/success` chalk 工厂。 |
| `src/cli/ctx.ts` | `defaultCtx`：dispatch 唯一上下文（`dryRun:false` + `confirm` + 空 `audit`）。独立成模块是为了打破 `router → groups → router` 循环依赖。 |
| `src/cli/types.ts` | 命令注册表类型：`CommandHandler` / `Category` / `Group`（`commands`/`categories`/`defaultHandler`）。**不再有 `Command` class**——metadata 全进 TOML，执行逻辑进 Capability。 |
| `src/cli/repl.ts` | **交互式 Shell**：TTY + 裸 `jc` 进入。`runRepl()`（主循环 + 拦截 `process.exit` 为抛 `CliExitError`）+ `executeReplTokens(tokens, deps)`（单轮执行 + 缺参走 selector+prompt 重试）。`ReplDependencies` 形态全可注入 → 测试无 TTY。 |
| `src/cli/errors.ts` | `CliExitError` —— REPL 专用异常。把"命令想退出"变"可捕获的错误"，让 87 处 `process.exit` 调用点零改动即可留在循环内。 |
| `src/cli/tokenize.ts` | 命令行 tokenizer：单/双引号 + 常见反斜杠转义；未识别的反斜杠保留（保护 Windows 路径）。 |
| `src/cli/selector/index.ts` | **TUI 原始键盘选择器**（raw mode）。`selectInternal`（唯一会话生命周期：attach/remove keypress、raw mode on/off、SIGINT 屏蔽/恢复、渲染/清理）+ 三个条目适配函数（`selectGroupCommand` / `selectRegistryAlias` / `selectChoice`）。 |
| `src/cli/selector/state.ts` | 纯 reducer：**无 I/O、无 chalk、无 process**。`SelectorItem` 泛化形态（value = 任意 payload）、`createSelectorItems/AliasItems/ChoiceItems`、`reduceSelector` 状态机。便于纯单测。 |
| `src/cli/selector/render.ts` | Primary-screen 渲染器：不用 alternate screen（finally 可安全恢复终端），逐行 erase + 重绘 + cursor hide/show。消费 `SelectorItem.label/description/meta`。 |

---

## ⚙️ `src/core/` — 命令模型内核（不 import `cli/groups`）

| 文件 | 作用 |
|---|---|
| `src/core/builtin.toml` | **命令注册表的唯一事实来源**。111+ 条 `[[command]]` + 11 个 `[[category]]`，跨平台声明；`?raw` 嵌入 dist；运行时优先读用户盘 `%APPDATA%\jc\builtin.toml`（或 `JC_BUILTIN_TOML_PATH`）。 |
| `src/core/types.ts` | 共享类型：`Param` / `TOMLCategory` / **`TOMLCommand`**（注册表原子单位：name/group/description/hook/with/params/alias/danger/platform/enabled/category/examples/helpText/related/confirmText/registryAliasRequired/argChoices）/ `ArgChoice` / **`Ctx`**（dispatch 上下文：dryRun/confirm/audit）。 |
| `src/core/toml.ts` | TOML 加载 + schema 校验。`parseBuiltinCommands`（每条跑 `cap.parse` 做加载期校验）/ `loadBuiltinCommands`（用户盘优先 + fallback 嵌入式 + 解析失败 log 警告）+ `parseBuiltinCategories` / `loadBuiltinCategories`。 |
| `src/core/dispatch.ts` | **唯一调用点（模板方法）**。不变量全收敛：`enabled` / `platform` / `bindParams` / `expandTemplate`（含 `{{@rest}}` 和 `{{name}}`）/ danger `ctx.confirm` / dryRun / audit。Capability 只剩 `run`，结构上无机会绕过 confirm。 |
| `src/core/capabilities.ts` | `Capability<C>` 接口 + 注册表。**预置三能力**：`spawn`（`{bin, args?, args_by_platform?}`）/ `open`（`{target}`）/ `sh`（`{cmd}` + `expandShCmd` 占位替换）+ 真逻辑域 hook（proc/sys/net/fs/svc/reg/user/mgr/happy/ws 共 70+）注册。`getCapability(hook)` 查表，缺失抛"未知 hook"。 |
| `src/core/caps/proc.ts` | proc 域 8 个 hook：`proc.port` / `proc.portkill` / `proc.kill` / `proc.killname` / `proc.ps` / `proc.top` / `proc.mem` / `proc.psg`。 |
| `src/core/caps/sys.ts` | sys 域 12 个 hook：sysinfo / host / uptime / cpu / meminfo / disk / diskfull / gpu / bios / bat / mon / powercfg。 |
| `src/core/caps/net.ts` | net 域 15 个 hook：ip / ip4 / dns / ns / ping / trace / route / conn / wifi / wifipwd / wifiexp / proxy / portscan / mac / share。 |
| `src/core/caps/fs.ts` | fs 域 13 个 hook：ls / pwd / cd / rm / del / mkdir / touch / cp / mv / find / size / dtree / ln。 |
| `src/core/caps/svc.ts` | svc 域 5 个 hook：list / start / stop / restart / delayed。 |
| `src/core/caps/reg.ts` | reg 域 4 个 hook：query / set / del / find。 |
| `src/core/caps/user.ts` | user 域 4 个 hook：who / list / admin / runas。 |

---

## 📦 `src/groups/` — 组的装配（toml 数据 + capability 接线）

### `claude/`

| 文件 | 作用 |
|---|---|
| `src/groups/claude/index.ts` | claude 组装配：4 条命令全部从 `builtin.toml` 加载（filter `group === 'claude'`）。 |

### `happy/`

| 文件 | 作用 |
|---|---|
| `src/groups/happy/index.ts` | happy 组装配：6 条命令（5 条 spawn + 1 条 stop）。 |
| `src/groups/happy/stop.ts` | `happy.stop` Capability 实现：拉停 happy 后台进程。 |

### `w/`

| 文件 | 作用 |
|---|---|
| `src/groups/w/index.ts` | w 组装配：从 toml 加载 commands + categories，**category 描述自动拼上命令数**（无硬编码）。`commands: []`，命令靠 `category` 字段挂到分组渲染。 |

### `mgr/` — 16 条命令

| 文件 | 作用 |
|---|---|
| `src/groups/mgr/index.ts` | mgr 组装配：13 条命令全从 `builtin.toml` 加载。 |
| `src/groups/mgr/add.ts` | `mgr.add` —— `validateSource` → handler.validate → `addItem`；缺参时 TTY prompt，非 TTY exit 1。 |
| `src/groups/mgr/install.ts` | `mgr.install` —— 跑命令 → `which`/`where` 定位 bin → `addItem`（走 installAndLocate）。 |
| `src/groups/mgr/list.ts` | `mgr.list` —— `console.table` 展示当前 registry。 |
| `src/groups/mgr/check.ts` | `mgr.check` —— handler.validate 重验证；成功刷新 `sourceVerifiedAt`。 |
| `src/groups/mgr/run.ts` | `mgr.run` —— `getItem` → handler → `preflight`（轻量存在性）→ `run(item, args)`。`jc <alias>` selection-style fallback 的落点。 |
| `src/groups/mgr/rm.ts` | `mgr.rm` —— `removeItem`，含交互确认。 |
| `src/groups/mgr/rename.ts` | `mgr.rename` —— `renameItem`（重名先查，spread 保字段）。 |
| `src/groups/mgr/cname.ts` | `mgr.cname` —— set/reset CLI 别名 + launcher 装/卸（受 `JC_CLI_NAME` env 锁约束）。 |
| `src/groups/mgr/config.ts` | `mgr.config` —— 查看/修改 registry 路径（path / init 子动作）。 |
| `src/groups/mgr/backup.ts` | `mgr.backup` —— 把 registry 打包成 zip；`--include-local` 可选把 exec 指向的本机文件塞进去（默认交互确认，CI 用 `--yes`）。内联 `localPathOf`（不复用 handlers/base，跨类耦合）。 |
| `src/groups/mgr/restore.ts` | `mgr.restore` —— 从 zip 还原 registry。 |
| `src/groups/mgr/export.ts` | `mgr.export` —— 把 registry 序列化（不含 config.json）。 |
| `src/groups/mgr/import.ts` | `mgr.import` —— 反序列化注册表。 |
| `src/groups/mgr/go.ts` | `mgr.go` —— Go 工具自动注册：`install`（go install + alias 注册）/ `path`（打印 GOBIN 解析）/ `env`（PATH 设置说明）。`resolveGobin` 三级（env > `go env GOBIN` > GOPATH/bin）+ `binNameFromPkg` 推导。 |

### `ws/` — Workspace 快捷路径（新组，独立持久层）

| 文件 | 作用 |
|---|---|
| `src/groups/ws/index.ts` | ws 组装配：5 条命令全从 `builtin.toml` 加载。 |
| `src/groups/ws/types.ts` | `WsItem`（alias/path/desc/createdAt）/ `WsFile`（version:1 + items）/ `WS_ALIAS_RE`（与 mgr 共享规则，独立命名空间）。 |
| `src/groups/ws/paths.ts` | `getWsPath`（`JC_WS_PATH` > `XDG_CONFIG_HOME` > APPDATA/~/.config 三级）+ `ensureWsDir`。 |
| `src/groups/ws/store.ts` | 磁盘持久层：readWs / writeWs（tmp + rename 原子写）/ withFile 折叠 / getWsItem / listWsItems / addWsItem / removeWsItem / editWsItem。**与 mgr registry 刻意分离**——防 ws 写入被 mgr doctor 误扫。 |
| `src/groups/ws/add.ts` | `ws.add <alias> <path> [--desc]`：缺参时 TTY 逐步 prompt；非 TTY exit 1；alias 非法/重复/路径不存在时分别 exit 1/2/warn。 |
| `src/groups/ws/code.ts` | `ws.code <alias>`：spawn `code "<path>"`（shell:true 处理空格）。缺 alias → TTY prompt；非 TTY exit 1。 |
| `src/groups/ws/edit.ts` | `ws.edit <alias> [--path] [--desc]`：至少传一个 patch 字段；alias 不存在 / 缺 patch 各 exit 2/1。 |
| `src/groups/ws/list.ts` | `ws.list`：`console.table` 展示 workspace 项。 |
| `src/groups/ws/rm.ts` | `ws.rm <alias>`：`--yes` 跳过确认；非 TTY exit 2。 |

---

## 🔗 `src/shared/` — 跨组共享

### 顶层

| 文件 | 作用 |
|---|---|
| `src/shared/meta.ts` | **品牌常量唯一来源**：`META` = `{binaryName, dataDirName, envPrefix, packageName}` + `CLI_TOKEN = '{cli}'`。改工具品牌 / env 前缀 = 改这里。**不含动态值、不引业务模块、不引自身外的 shared**。 |

### `shared/registry/` — mgr 持久层 + 交互

| 文件 | 作用 |
|---|---|
| `src/shared/registry/types.ts` | `RegistryItem` / `RegistryFile` / `RegistryItemKind` / `ALIAS_RE`。 |
| `src/shared/registry/paths.ts` | `getRegistryPath`：env (`JC_REGISTRY_PATH`) > `XDG_CONFIG_HOME` > APPDATA/~/.config 三级；Windows 上 XDG 也优先于 APPDATA。 |
| `src/shared/registry/store.ts` | registry 持久层：`readRegistry` / `writeRegistry`（tmp+rename 原子）/ `withFile(mutator)` 折叠 / `getItem` / `addItem` / `removeItem` / `renameItem` / `updateItemDesc` / `updateItemVerifiedAt` / `listItems`。**alias 恒小写**。 |
| `src/shared/registry/validate.ts` | `validateSource` —— alias 格式 / kind-source 形态校验；返回 `{ ok, exec }`。 |
| `src/shared/registry/confirm.ts` | y-only 确认 helper：`Y` / `yes` / 空 / `n` 都算 "no"（保守）。非 TTY 抛 `NoTTYError`。 |
| `src/shared/registry/prompt.ts` | **行缓冲 prompt**：`prompt(question)` / `promptChoice(question, choices)` / `isInteractive()` / `_cancelPrompt()`（REPL Ctrl+C 打断）/ `NoTTYError` / `CANCEL_SENTINEL` / `_resetPromptIO`（测试注入流）。**模块顶端禁止挂 stdin listener**——避免所有 import 此模块的命令退不出。 |
| `src/shared/registry/handlers/base.ts` | `ItemHandler` 抽象基类：`kind` / `validate` / `preflight` / `run` / `localPath`（处理 Windows 路径空格 + 解释器前缀）/ `quoteExecForShell`。 |
| `src/shared/registry/handlers/npm.ts` | npm handler：`npx -p <pkg> <bin>` 推导。 |
| `src/shared/registry/handlers/py.ts` | py handler：`python <path>` 形态。 |
| `src/shared/registry/handlers/exe.ts` | exe handler：exec 直接是路径。 |
| `src/shared/registry/handlers/index.ts` | `HANDLERS` 工厂表（`Record<RegistryItemKind, ItemHandler>`）+ `getHandler(kind)`。**加 kind = 新建 handler + 表加一行**。 |

### `shared/config/` — CLI 自身配置 + launcher

| 文件 | 作用 |
|---|---|
| `src/shared/config/types.ts` | `CliConfig` schema（version + cliName + launchers）+ `CLI_NAME_RE`。 |
| `src/shared/config/paths.ts` | `getCliConfigPath` + **`getBuiltinConfigPath`**（builtin.toml 用户盘位置）。 |
| `src/shared/config/store.ts` | `readCliConfig` / `writeCliConfig`（原子写）/ `getCliNameInfo`（env > config > 默认）/ `isCliNameLockedByEnv` / `recordLauncher` / `removeLauncherRecord` / `listLaunchers`。 |
| `src/shared/config/launcher.ts` | **CLI 别名 launcher（cname）**。`LAUNCHER_MARKER = '# jc-managed-launcher:'` + `planLauncherFiles`（纯）/ `installLauncher`（失败回滚）/ `uninstallLauncher`（仅删 jc 自有）/ `isOwned` / `detectJcBinDir`。POSIX → symlink；Windows → `.cmd` + bash shim。 |

### `shared/backup/` — zip 备份格式

| 文件 | 作用 |
|---|---|
| `src/shared/backup/zip.ts` | `createZip` / `writeZip` / `toZipPath`（adm-zip wrapper；统一正斜杠）。 |
| `src/shared/backup/manifest.ts` | `buildManifest` / `ManifestItem` —— 用户从 zip 内容审计"什么文件被拷了"。 |

### `shared/system/` — systeminformation 适配器（唯一引入面）

| 文件 | 作用 |
|---|---|
| `src/shared/system/adapter.ts` | **工厂**：通过 `getProcessManager()` 等返回 mock-friendly 的 adapter 实例；测试可注入。 |
| `src/shared/system/cpu.ts` | CPU adapter（systeminformation.cpu）。 |
| `src/shared/system/disk.ts` | Disk adapter。 |
| `src/shared/system/gpu.ts` | GPU adapter。 |
| `src/shared/system/memory.ts` | Memory adapter。 |
| `src/shared/system/network.ts` | Network adapter。 |
| `src/shared/system/os.ts` | OS info adapter。 |
| `src/shared/system/process.ts` | Process adapter（listening ports / by port / kill）。 |
| `src/shared/system/service.ts` | Service adapter（list/start/stop）。 |

---

## 🧪 `tests/` — vitest 单元测试

### `tests/cli/`

| 文件 | 覆盖 |
|---|---|
| `tests/cli/router.test.ts` | dispatch 降级：`jc r <alias>` 糖 / mgr alias fallback / 未知命令 / help 旗标 / 平台门禁。 |
| `tests/cli/output.test.ts` | `cliText()` 替换规则 / `printCommandHelp` 渲染。 |
| `tests/cli/repl.test.ts` | 14 个 case：exit 拦截与恢复、help 打印、缺参重试、selector 路径、registryAliasRequired、argChoices、argPrompt、help→option→exec 链、EOF 退出、子进程自然退出。 |
| `tests/cli/tokenize.test.ts` | 引号/转义/反斜杠保留/未闭合报错。 |
| `tests/cli/selector/state.test.ts` | 纯 reducer 单测：搜索（name/alias/desc/category AND）/ Unicode backspace / up-down wrap & viewport / enter & escape / 空过滤不 select / alias selector 同样覆盖。 |
| `tests/cli/selector/render.test.ts` | 渲染输出形态。 |
| `tests/cli/selector/index.test.ts` | selectInternal 端到端（注入 IO）。 |
| `tests/cli/mgr/add.test.ts` | add 路径（validateSource / handler.validate / atomic write / alias 校验）。 |
| `tests/cli/mgr/add-install.test.ts` | `mgr add --install` 集成路径。 |
| `tests/cli/mgr/install.test.ts` | installAndLocate + which/where mock。 |
| `tests/cli/mgr/list.test.ts` | 列表展示 / 空表 / 字段排序。 |
| `tests/cli/mgr/run.test.ts` | preflight / handler.run / exit 2 on preflight fail。 |
| `tests/cli/mgr/check.test.ts` | 源重验证 / `sourceVerifiedAt` 刷新。 |
| `tests/cli/mgr/rm.test.ts` | rm 路径（destructive 确认）。 |
| `tests/cli/mgr/rename.test.ts` | rename（重名先查 / spread 保字段）。 |
| `tests/cli/mgr/cname.test.ts` | cname set/reset + launcher 装卸 + env 锁。 |
| `tests/cli/mgr/config.test.ts` | config path / init。 |
| `tests/cli/mgr/backup.test.ts` | zip 生成 + `--include-local`（含 spaced 路径）+ `--yes` 跳过。 |
| `tests/cli/mgr/restore.test.ts` | restore 路径（zip → registry）。 |
| `tests/cli/mgr/export-import.test.ts` | 导出/导入（不含 config）。 |
| `tests/cli/mgr/go.test.ts` | `parseArgs` / `binNameFromPkg` / `resolveGobin` 三级 tier / install 成功+失败 / alias 默认 / 重复 alias / 非法 alias / GOBIN missing / 缺 pkg 非 TTY / path / env / spaced GOBIN 备份集成。 |
| `tests/cli/mgr/interactive.test.ts` | TTY 交互路径（prompt 调用）。 |

### `tests/core/`

| 文件 | 覆盖 |
|---|---|
| `tests/core/toml.test.ts` | `parseBuiltinCommands` schema 校验 / `loadBuiltinCommands` 用户盘优先 / 解析失败 fallback / `loadBuiltinCategories`。 |
| `tests/core/dispatch.test.ts` | enabled 门禁 / platform 门禁 / bindParams / expandTemplate（`{{@rest}}` + `{{name}}`）/ danger confirm / dryRun / audit / `extractTemplate` args_by_platform 分支。 |
| `tests/core/capabilities.test.ts` | `Capability` 接口 / spawn/open/sh 预置 / `expandShCmd` 纯函数 / `getCapability` 未知 hook 抛错。 |

### `tests/groups/`

| 文件 | 覆盖 |
|---|---|
| `tests/groups/ws/handlers.test.ts` | 12 个 case：add/list/rm/edit/code + JC_WS_PATH 覆盖 + alias 非法/重复 + spaced 路径 spawn 集成。 |

### `tests/shared/`

| 文件 | 覆盖 |
|---|---|
| `tests/shared/meta.test.ts` | `META` 字面稳定 / `CLI_TOKEN` 不漂移。 |
| `tests/shared/config/paths.test.ts` | getCliConfigPath 三级 / getBuiltinConfigPath。 |
| `tests/shared/config/store.test.ts` | read/writeCliConfig / getCliNameInfo 优先级 / isCliNameLockedByEnv。 |
| `tests/shared/config/launcher.test.ts` | plan/install/uninstall/isOwned/detectJcBinDir（POSIX + Windows 双侧）。 |
| `tests/shared/registry/paths.test.ts` | getRegistryPath 三级 + Windows 上 XDG 优先。 |
| `tests/shared/registry/store.test.ts` | read/writeRegistry / withFile / add/remove/rename / alias lowercase。 |
| `tests/shared/registry/validate.test.ts` | validateSource 各 kind。 |
| `tests/shared/registry/prompt.test.ts` | prompt / promptChoice / NoTTYError / cancelPrompt / EOF / 行缓冲不挂常驻监听器。 |
| `tests/shared/registry/handlers/base.test.ts` | `ItemHandler` 契约 / localPath / quoteExecForShell。 |
| `tests/shared/registry/handlers/index.test.ts` | `HANDLERS` 工厂表完整性 / `getHandler` 缺 kind 抛错。 |
| `tests/shared/system/cpu.test.ts` | CPU adapter 注入 + mock。 |
| `tests/shared/system/disk.test.ts` | Disk adapter 注入 + mock。 |
| `tests/shared/system/process.test.ts` | Process adapter 注入 + mock（listening ports / by port / kill）。 |

---

## 🔁 关键依赖方向（防循环）

```
groups/  →  core/ + cli/
cli/     →  core/
core/    不反向依赖 cli/groups
ctx.ts   独立成模块 → 打破 router → groups → router 循环
caps/    以 Capability 导出 → 注册进 capabilities 表 → dispatch 只认识 hook 名
```

---

## 📊 规模速览（行数）

| 区域 | 文件数 | 总行数（粗估） |
|---|---|---|
| `src/index.ts` | 1 | 22 |
| `src/cli/` | 10 | ~830 |
| `src/core/`（除 builtin.toml） | 11 | ~900 |
| `src/core/builtin.toml` | 1 | 1186 |
| `src/core/caps/` | 7 | ~（真逻辑能力域） |
| `src/groups/claude/` | 1 | ~10 |
| `src/groups/happy/` | 2 | ~80 |
| `src/groups/w/` | 1 | 24 |
| `src/groups/mgr/` | 16 | ~1500 |
| `src/groups/ws/` | 9 | ~440 |
| `src/shared/meta.ts` | 1 | 43 |
| `src/shared/registry/` | 11 | ~700 |
| `src/shared/config/` | 4 | ~500 |
| `src/shared/backup/` | 2 | ~150 |
| `src/shared/system/` | 9 | ~400 |
| `tests/` | 35+ | — |

---

## 🧭 修改索引（"想做什么 → 改哪里"）

| 想做什么 | 改哪 |
|---|---|
| 加一条 spawn / open / sh 命令 | `src/core/builtin.toml` 加 `[[command]]` —— **无需改代码** |
| 加一条真逻辑命令 | `src/core/caps/<域>.ts` + `src/core/capabilities.ts` 注册一行 + toml |
| 加一个 group | `src/groups/<g>/index.ts` + `src/cli/router.ts` 的 `registerGroup` + toml |
| 加一个 mgr kind | `src/shared/registry/handlers/<kind>.ts` + `handlers/index.ts` 表加一行 |
| 改 CLI 名 / 数据目录名 | `src/shared/meta.ts` 的 `META` |
| 改数据文件路径语义 | `src/shared/registry/paths.ts` / `src/shared/config/paths.ts` |
| 用户内联逻辑（免代码） | `builtin.toml` 用 `hook = "sh"` + `with.cmd` |
| 加一条 ws 命令 | `src/groups/ws/<cmd>.ts` + capabilities 注册一行 + toml |
| 改 REPL 行为 | `src/cli/repl.ts` + `src/cli/selector/*` |
| 改交互 prompt | `src/shared/registry/prompt.ts`（所有 caller 自动受益） |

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