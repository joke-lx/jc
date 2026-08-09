# jc 声明式命令模型 + JSON 持久层 — 完整参考

> 跨平台 npm CLI（包 `je-cd`，bin `jc`）。本文是实现的权威说明，回答四个问题：
> 1. **TOML**：命令注册表的 schema 是什么、谁负责什么
> 2. **框架代码**：数据从磁盘到执行的完整流向 + 每一环的执行代码
> 3. **TOML 业务**：命令怎么增删改查
> 4. **mgr / JSON**：别名管理器 + 持久化层（schema / 数据流 / 增删改查）
> 最后总结**项目目录（json + toml 的家）与导出路径**。
>
> 原始设计（2026-08-04）在 TOML 迁移完成（阶段 4，2026-08-07）后重写为四段式参考。

---

## 1. TOML schema + 职责

### 1.1 定位

`src/core/builtin.toml` 是**命令注册表的唯一事实来源**：111 条命令 + 11 个展示分组，跨平台声明。它是"命令长什么样"的唯一入口——改它不用改 TS、不用重发版（运行时读用户盘文件）。

**关键分工（两个槽，各归其位）：**

| 槽 | 用途 | 谁消费 |
|---|---|---|
| `{cli}` | 显示文本里的命令名占位 | `cliText()` 渲染层 |
| `hook` | 执行逻辑的槽（指向一个 Capability） | `capabilities` 注册表 |

- `{cli}` 是**文本槽**：TOML 是纯数据，写 `{cli}` 字面，渲染层一次 `replaceAll` 替换成当前 CLI 名。
- `hook` 是**逻辑槽**：不写实现，只写"用哪个 Capability"。执行逻辑收敛到 Capability，TOML 只管声明。

### 1.2 文档结构

```toml
[[category]]    # 展示分组（仅 w 组用；11 个）
[[command]]     # 命令记录（最小单元）
```

### 1.3 `[[command]]` 字段

| 字段 | 必填 | 类型 | 默认 | 职责 |
|---|---|---|---|---|
| `name` | ✅ | string | — | 命令名，组内唯一 |
| `group` | ✅ | string | — | 所属组：`claude` / `happy` / `w` / `mgr` |
| `description` | ✅ | string | — | 列表展示的一句话描述 |
| `hook` | ✅ | string | — | 能力名 → Capability 注册表键 |
| `with` | ❌ | object | — | hook 的配置；形态由 hook 决定，字段名固定 |
| `params` | ❌ | Param[] | — | 命名参数绑定；缺省 = argv 全量进 rest |
| `alias` | ❌ | string[] | — | 附加命令名（router 按 `name` 或 `alias` 匹配） |
| `danger` | ❌ | `"safe"`\|`"destructive"` | `"safe"` | `destructive` → dispatch 拦截 `ctx.confirm` |
| `platform` | ❌ | string[] | `[]` | 平台门禁（如 `["win32"]`）；空/缺省 = 全平台 |
| `enabled` | ❌ | boolean | `true` | `false` → dispatch 拒绝执行 |
| `category` | ❌ | string | — | w 组展示分组名；group index 按此路由到 Category |
| `examples` | ❌ | string[] | — | 示例，含 `{cli}` |
| `helpText` | ❌ | string | — | 单命令帮助，含 `{cli}` |
| `related` | ❌ | string[] | — | "相关"命令链接，含 `{cli}` |
| `confirmText` | ❌ | string | — | danger 确认的定制文案（缺省"确认执行 X?"） |

### 1.4 `[[category]]` 字段

| 字段 | 必填 | 类型 | 职责 |
|---|---|---|---|
| `name` | ✅ | string | 分组名（命令用 `category` 指向它） |
| `group` | ✅ | string | 所属组（当前仅 `w`） |
| `description` | ✅ | string | 分组描述（渲染时拼上命令数） |

⚠️ w 组 `commands` 恒空，命令靠 `category` 挂到分组渲染。**引用了不存在 category 的命令会从展示里静默消失**（group 与 categories 都不含它）。

### 1.5 `params` 子结构（Param[]）

| 字段 | 必填 | 类型 | 职责 |
|---|---|---|---|
| `name` | ✅ | string | 参数名（`{{name}}` 引用） |
| `type` | ✅ | `"string"`\|`"int"` | **目前仅声明**，`bindParams` 未做强类型转换/校验 |
| `required` | ❌ | boolean | `false`；required 但 argv 不足 → dispatch 抛"缺少必填参数" |

### 1.6 `with` 形态（按 hook）

| hook | with 形态 | 职责 |
|---|---|---|
| `spawn` | `{ bin, args?, args_by_platform? }` | 启外部二进制；`args` 是模板数组；与 `args_by_platform` 互斥 |
| `open` | `{ target }` | 打开 URL / 路径（默认浏览器 / 关联应用） |
| `sh` | `{ cmd }` | 整条 shell 命令行子进程执行（L3 用户逻辑） |
| 真逻辑域 `proc.*` `sys.*` `net.*` `fs.*` `svc.*` `reg.*` `user.*` `mgr.*` `happy.stop` | `parse: () => null`，with 可省略 | 逻辑在 Capability，无配置 |

### 1.7 加载期校验（`parseBuiltinCommands`）

任何一条不过 → **整份 toml 失效**（启动即报错，不是执行到那条命令才炸）：

1. `name` / `group` / `description` / `hook` 必填非空字符串
2. `hook` 必须在 Capability 注册表解析（`getCapability`，未知 → "未知 hook"）
3. `with` 必须通过 `capabilities[hook].parse`（spawn 缺 bin、open 缺 target、sh 缺 cmd → 抛）

### 1.8 最小单元

一条 `[[command]]`（`TOMLCommand`）是命令模型的**原子单位**——一个可寻址、可禁用、可重配的命令。两个"最小"层级：

| 层级 | 最小形态 | 校验点 |
|---|---|---|
| 类型层 | 4 必填字段 `name`/`group`/`description`/`hook` | `parseBuiltinCommands` |
| 执行层 | hook 解析到 Capability + `with` 通过 `cap.parse` | `getCapability` + `capabilities[hook].parse` |

类型层最小 ≠ 执行层最小：`proc.kill` 等真逻辑 hook 的 `parse: () => null`，`with` 可省略；`spawn`/`open`/`sh` 的 `parse` 强制 with。**最小可执行单元依赖 hook 自身约束。**

---

## 2. 框架代码实现：数据流向 + 执行代码

### 2.1 端到端数据流

```
builtin.toml（磁盘，用户盘优先 / 嵌入式 fallback）
  │  loadBuiltinCommands() / loadBuiltinCategories()      src/core/toml.ts
  │  [smol-toml 解析 + 每条 hook 的 parse 全量校验]
  ▼
TOMLCommand[]（进程内存）
  │  各 group/index.ts 按 group 过滤 → 构造 Group 对象
  ▼
router.ts  route(argv) → routeDispatch(argv)
  │  [组解析 → 命令匹配（name/alias）→ help 旗标 → 平台门禁]
  ▼
dispatch.ts  dispatch(cmd, argv, ctx)                      src/core/dispatch.ts
  │  [enabled → platform → bindParams → expandTemplate → danger confirm → dryRun → audit]
  ▼
capabilities[hook].run(cfg, args, ctx)                     src/core/capabilities.ts
  │  [唯一副作用边界]
  ▼
操作系统（spawn / open / fs / systeminformation）
```

### 2.2 每一环的执行代码

**① 解析 + 校验（`src/core/toml.ts`）** —— 引入嵌入式默认（`?raw` 打包进 dist），运行时优先读盘：

```ts
import builtinText from './builtin.toml?raw'   // tsup loader: { '.toml': 'text' }

export function loadBuiltinCommands(): TOMLCommand[] {
  const p = getBuiltinConfigPath()
  if (existsSync(p)) {
    try { return parseBuiltinCommands(readFileSync(p, 'utf-8')) }
    catch (e) { console.warn(`[jc] 内置 builtin.toml 解析失败 ...，fallback 嵌入式默认`) }
  }
  return parseBuiltinCommands(builtinText)
}
```

**② 组的组装（`src/groups/w/index.ts`）** —— 无硬编码结构，全部从 toml 动态算：

```ts
const wCmds = loadBuiltinCommands().filter(c => c.group === 'w')
const wCats = loadBuiltinCategories().filter(c => c.group === 'w')
const categories: Category[] = wCats.map(cat => ({
  name: cat.name,
  description: `${cat.description} (${wCmds.filter(c => c.category === cat.name).length})`,
  commands: wCmds.filter(c => c.category === cat.name),
}))
```

**③ 路由（`src/cli/router.ts`）** —— 匹配后统一走 dispatch（全部命令都是 TOML record，无 class 分派）：

```ts
const cmd = allCmds.find(c => c.name === parsed.command || c.alias?.includes(parsed.command))
if (cmd) {
  if (parsed.args[0] === '?' || parsed.args[0] === '-h' || parsed.args[0] === '--help') {
    printCommandHelp(cmd, parsed.group); return
  }
  if (cmd.platform?.length && !cmd.platform.includes(process.platform)) {
    console.error('错误: 此命令仅支持 Windows'); process.exit(3)   // 平台门禁（CLI 层）
  }
  await dispatch(cmd, parsed.args, defaultCtx)
}
```

**④ dispatch 模板方法（`src/core/dispatch.ts`）** —— 不变量全收敛在此，Capability 只剩 `run`：

```ts
export async function dispatch(cmd: TOMLCommand, argv: string[], ctx: Ctx): Promise<void> {
  const cap = getCapability(cmd.hook)      // 未知 hook → 抛
  const cfg = cap.parse(cmd.with)           // with 形态由 hook 决定

  if (cmd.enabled === false) throw new Error(`命令已禁用: ${cmd.name}`)
  if (cmd.platform?.length && !cmd.platform.includes(process.platform)) {
    throw new Error(`命令不支持当前平台: ...`)    // 结构性门禁（程序化调用也绕不过）
  }
  const bound = bindParams(cmd.params, argv)          // 命名参数消费
  const template = extractTemplate(cmd.with)          // with.args / args_by_platform
  const args = expandTemplate(template, bound)        // {{@rest}} / {{name}} 插值

  if (cmd.danger === 'destructive') {
    const ok = await ctx.confirm(cmd.confirmText ?? `确认执行 ${cmd.name}? (y/N) `)
    if (!ok) { console.log('已取消'); return }
  }
  if (ctx.dryRun) { console.log(`[dry-run] ${cmd.name} ${args.join(' ')}`); return }
  ctx.audit(cmd.hook, args)
  return cap.run(cfg, args, ctx)            // 只有这一行进入副作用
}
```

**⑤ Capability（`src/core/capabilities.ts`）** —— `spawn` / `open` / `sh` 三预置：

```ts
interface Capability<C = unknown> {
  parse(raw: unknown): C                    // 加载期校验 + 定型（抛 = 配置错误）
  run(cfg: C, args: string[], ctx: Ctx): Promise<void>   // 执行；cfg 已定型、args 已绑定
}

const shCap: Capability<ShCfg> = {
  parse(raw) { const o = assertObject(raw); return { cmd: assertString(o.cmd, 'cmd') } },
  run(cfg, args) {
    const cmd = expandShCmd(cfg.cmd, args)   // {{@rest}} 原位替换或追尾
    return new Promise((res, rej) => {
      const child = spawn(cmd, [], { stdio: 'inherit', shell: true, windowsHide: true })
      child.on('close', (c) => c === 0 ? res() : rej(new Error(`exit ${c}`)))
      child.on('error', rej)
    })
  },
}
```

### 2.3 dispatch 不变量清单

TS 没有 `final`，抽象基类挡不住覆写——所以不变量放**唯一调用点**：

| 不变量 | 触发条件 | 行为 |
|---|---|---|
| `enabled === false` | 命令被禁用 | 抛"命令已禁用" |
| platform 门禁 | `platform` 不含当前平台 | 抛"命令不支持当前平台" |
| 参数绑定 | `params` 有声明 | `bindParams` 消费 argv → named + rest |
| 模板插值 | `with.args` / `args_by_platform` | `{{@rest}}` → rest；`{{name}}` → 绑定值 |
| danger 确认 | `danger === 'destructive'` | `ctx.confirm`，非 TTY 抛 `NoTTYError` |
| dryRun | `ctx.dryRun` | 只打印计划，不执行 |
| audit | 每次执行 | `ctx.audit(hook, args)`（当前空实现） |

### 2.4 `params` / `{{@rest}}` 消费规则

```
params 先按命名绑定消费 argv（从左到右，required 在前）
余下的 argv → {{@rest}}
{{name}} → 绑定的参数值；字面文本保留
```

`sh` 的 `cmd` 字符串特例：含 `{{@rest}}` → 原位替换（可放行中间）；不含 → 剩余 argv 追尾。

### 2.5 `{cli}` 渲染流

```
TOML/代码里的 {cli} 字面
  → cliText(template)  src/cli/output.ts
  → replaceAll(CLI_TOKEN, getCliNameInfo().name)   // 默认 'jc'，cname/env 可改
  → 当前 CLI 名
```
`{cli}` 是**单字面 token**，`replaceAll` 零误伤（不会出现在 `/jc/` 路径、`JC_` env、`jcVersion` 等位置）。漏过 `cliText()` 的字段显示字面 `{cli}`——响亮失败。

---

## 3. TOML 业务：命令的增删改查

命令是纯数据声明，CRUD = **编辑 builtin.toml**。运行时读用户盘文件，改完立即生效（无 build、无重启）。

### 3.1 增（加一条命令）

**场景 A：纯 spawn / open / sh 命令 → 只填 toml，不写代码**

```toml
[[command]]
name = "mybuild"
group = "w"
category = "tools"
description = "自定义构建"
hook = "sh"                                  # 用户内联逻辑（子进程执行）
with = { cmd = "node scripts/build.mjs {{@rest}}" }
```

**场景 B：真逻辑命令 → 需要一个 Capability**（`src/core/capabilities.ts` + `caps/`）：
1. 在 `caps/<域>.ts` 写 `executeXxx(args)` + 导出 `xxxCap: Capability`
2. 在 `capabilities.ts` 注册表加一行 `'域.xxx': xxxCap`
3. 在 toml 加 `[[command]]` 引用 `hook = "域.xxx"`

### 3.2 改

- `with` / `description` / `alias` / `params` / `examples` / `helpText`：直接改字段
- `enabled = false`：禁用（保留声明，dispatch 拒绝执行）
- `danger = "destructive"`：加上危险确认
- `platform = ["win32"]`：平台门禁（跨平台判断：有 posix 等价物用 `args_by_platform`，没有才门禁）

### 3.3 删

- **彻底删**：删掉整个 `[[command]]` 块
- **软删**：`enabled = false`（保留但禁用，便于回滚）
- ⚠️ 副作用：引用了不存在的 `category` 的命令**静默消失**（不报错）——删 category 前先确认没有命令引用

### 3.4 查

| 想查什么 | 命令 |
|---|---|
| 顶层组列表 | `jc` |
| 某组全部命令（按 category 分组） | `jc <组> l` |
| 单命令帮助（helpText/示例/相关） | `jc <组> <命令> ?` |
| 命令在磁盘的位置 | `%APPDATA%\jc\builtin.toml`（或 `JC_BUILTIN_TOML_PATH` 指向的） |

### 3.5 扩展路径（三层强度）

| 层 | 覆盖 | 用户能改 |
|---|---|---|
| L1 | spawn / open / sh 命令 | 配置全量（with/params/description）——加命令 = 填 toml |
| L2 | 真逻辑命令（proc/sys/net/...） | description/alias/enabled/platform，**不能改算法** |
| L3 | `hook = "sh"` 用户内联逻辑 | 任意 shell 命令行（**子进程**执行，进程隔离、保留 dispatch 门禁） |

L3 决策（spec 原记录修订）：进程内模块（`.ts` hook）被否——ESM 无法 import .ts、信任模型崩塌、Ctx 契约锁死。`sh` 规避全部三条：不 import、子进程隔离、执行路径由 `sh` capability 统一。

---

## 4. mgr 相关：JSON 持久层

mgr = 统一管理器：注册 **npm / py / exe** 项，用**别名**调用。**命令声明在 TOML**（`hook = "mgr.xxx"`），**业务数据在 JSON**（registry.json / config.json）。

```
mgr 命令（builtin.toml，13 条）──hook──▶ mgrXxxCap（src/groups/mgr/*.ts）──读写──▶ JSON
```

### 4.1 JSON schema + 职责

#### registry.json —— 用户注册的工具项（工具型数据）

```json
{
  "version": 1,
  "items": [
    {
      "kind": "npm",
      "source": "typescript",
      "alias": "tsc",
      "desc": "TypeScript 编译器",
      "exec": "npx -p typescript tsc",
      "args": [],
      "createdAt": "2026-08-07T00:00:00.000Z",
      "sourceVerifiedAt": "2026-08-07T00:00:00.000Z"
    }
  ]
}
```

| 字段 | 职责 |
|---|---|
| `version` | schema 版本（当前 1）；破坏性变更必须递增 + store 校验 |
| `items[]` | 按注册顺序保存；list 按数组序展示 |
| `kind` | `npm`\|`py`\|`exe`（同一 shape，靠 kind 区分——加 kind 只动 handlers） |
| `source` | 原始来源（包名/URL/路径）；写入后不修改 |
| `alias` | 用户别名（**恒小写**，`ALIAS_RE` = `^[a-z0-9][a-z0-9_-]{0,31}$`） |
| `exec` | add 时由 handler.validate 推导的最终调用词；run 直接拿去 spawn |
| `args[]` | 固定参数（如 `--yes`），run 时拼在 user args 之前 |
| `createdAt` / `sourceVerifiedAt` | ISO 8601 时间戳；check 成功刷新 verified |

#### config.json —— 工具自身的设置

```json
{
  "version": 1,
  "cliName": "bb",
  "launchers": [{ "name": "bb", "paths": ["..."], "installedAt": "..." }]
}
```

| 字段 | 职责 |
|---|---|
| `version` | schema 版本（当前 1） |
| `cliName` | 用户配的 CLI 别名（env `JC_CLI_NAME` 优先级更高） |
| `launchers[]` | 已装 launcher 记录；`reset` 按此清理（marker 判断是否 jc 创建） |

#### 两个 JSON 故意分离

- registry.json 存"用户注册的工具项"；config.json 存"工具自身的设置"。
- 分离原因：`export/import/backup/restore` 序列化 registry 时**不会误带 CLI 设置**。

### 4.2 业务数据流向 + 执行代码

#### 读路径（`mgr run` / `mgr list` / `mgr check`）

```
registry.json → store.readRegistry() → getItem()/listItems()   src/shared/registry/store.ts
  → getHandler(kind)   src/shared/registry/handlers/index.ts（工厂表）
  → preflight(item)    （轻量源存在性，URL 跳过 / 本地路径 fs.access）
  → run(item, args)    （spawn quoteExecForShell(item.exec) + argv）
```

```ts
// mgr run 的核心（src/groups/mgr/run.ts）
const item = getItem(alias.toLowerCase())
const h = getHandler(item.kind)
const pre = await h.preflight(item)
if (!pre.ok) { console.error(error(`${item.alias}: ${pre.reason}（请运行 jc mgr check 修复）`)); process.exit(2) }
await h.run(item, rest)
```

#### 写路径（`mgr add`）

```
add.ts → validateSource({kind,source,alias,desc})   src/shared/registry/validate.ts
  → handler.validate 返回 { ok, exec }              （源可达性 + exec 推导）
  → store.addItem(item)  →  withFile(read→mutate→write)
  → writeRegistry()      原子写：writeFileSync(tmp) + renameSync(tmp, path)
```

```ts
// store 的原子写（src/shared/registry/store.ts）
export function writeRegistry(file: RegistryFile): void {
  ensureRegistryDir()
  const tmp = getRegistryPath() + '.tmp'
  writeFileSync(tmp, JSON.stringify(file, null, 2), 'utf-8')
  renameSync(tmp, getRegistryPath())     // tmp+rename：写一半被杀不留下半截 JSON
}
```

#### handler 契约（`src/shared/registry/handlers/base.ts`）

| 方法 | 何时调 | 职责 |
|---|---|---|
| `validate(item)` | add / check | 源可达性 + exec 推导（npm → `npx -p <pkg> <bin>`） |
| `preflight(item)` | run 前 | 轻量存在性，不联网不重跑 validate |
| `run(item, args)` | run | 执行 `exec + args`（`item.args` 在前、user args 在后） |

工厂表 `index.ts`：`HANDLERS = { npm, py, exe }`，`Record<RegistryItemKind, ...>` 在编译期挡住"忘了加表项"。**加 kind = 建一个 XxxItemHandler + 表加一行，调用点零改动。**

### 4.3 JSON 增删改查

| 操作 | 命令 | 走什么 |
|---|---|---|
| **增** | `jc mgr add <kind> <source> --alias <a>` | `validateSource` → `addItem`（重名/非法 alias → 先拒） |
| 增（安装后注册） | `jc mgr add <kind> --install "<cmd>" --bin <name> --alias <a>` | `installAndLocate` → which/where 找 bin → `addItem` |
| **查** | `jc mgr list` | `listItems` → console.table |
| 查（源校验） | `jc mgr check <alias>` | `handler.validate` 重验证 → 成功刷新 `sourceVerifiedAt` |
| **改**（改名） | `jc mgr rename <旧> <新>` | `renameItem`（重名先查，spread 保字段） |
| **删** | `jc mgr rm <alias>` | `removeItem`（filter） |
| 生命周期 | `jc mgr export` / `import` / `backup` / `restore` | registry 序列化 / 反序列化 / zip |
| 自身配置 | `jc mgr config` / `cname set|reset` | config.json + launcher（`jc` → 别名 shim） |

store 的 mutation 都走 `withFile(mutator)` 折叠 read-modify-write（add/remove/rename/update 四个 helper 共用，展开写会重复 4 次）。**alias 重名由命令层先查，store 不重复校验（职责单一）。**

---

## 5. 项目目录（json + toml）与导出路径

### 5.1 磁盘数据目录（json + toml 的家）

三个数据文件，路径解析遵循"**env > XDG_CONFIG_HOME > 平台默认**"：

| 文件 | 职责 | 平台默认（win / unix） | env 覆盖 | 解析函数 |
|---|---|---|---|---|
| `builtin.toml` | 命令注册表 | `%APPDATA%\jc\` / `~/.config/jc/` | `JC_BUILTIN_TOML_PATH` | `getBuiltinConfigPath` |
| `registry.json` | mgr 工具项 | `%APPDATA%\jc\` / `~/.config/jc/` | `JC_REGISTRY_PATH` | `getRegistryPath` |
| `config.json` | CLI 设置 | `%APPDATA%\jc\` / `~/.config/jc/` | `JC_CONFIG_PATH` | `getCliConfigPath` |

- ⚠️ XDG 即便在 Windows 上也优先于 APPDATA（跨平台事实标准，测试可预测）。
- `builtin.toml` 双源：**用户盘优先，无则 fallback 嵌入式**（`?raw` 打包进 dist）。postinstall 把默认拷到盘上，不覆盖用户修改。
- registry / config 是**单一事实**（只读盘），无嵌入式 fallback（首次运行返回空 registry）。

### 5.2 src/ 模块目录与导出

```
src/
├── index.ts                # 入口：slice argv → await route()
├── cli/                    # 组装层：路由 + 渲染 + 上下文
│   ├── router.ts           # route() / routeDispatch()      [导出 route]
│   ├── output.ts           # cliText() / print* / error    [导出 cliText, error, warning, ...]
│   ├── ctx.ts              # defaultCtx                     [导出 defaultCtx]
│   └── types.ts            # Group / Category / CommandHandler
├── core/                   # 命令模型内核（纯内核，不 import cli/groups）
│   ├── builtin.toml        # 声明式注册表（?raw 嵌入 + onSuccess 复制到 dist/core/）
│   ├── types.ts            # TOMLCommand / Ctx / TOMLCategory
│   ├── toml.ts             # loadBuiltinCommands / loadBuiltinCategories
│   ├── dispatch.ts         # dispatch() / bindParams / expandTemplate
│   ├── capabilities.ts     # capabilities 注册表 / getCapability / expandShCmd
│   └── caps/               # 能力域实现：proc sys net fs svc reg user
├── groups/                 # 组的组装（把 toml 数据 + capability 接起来）
│   ├── claude/ happy/ w/ mgr/
└── shared/                 # 跨组共享
    ├── meta.ts             # META / CLI_TOKEN
    ├── registry/           # store paths handlers validate prompt confirm
    └── config/             # store paths launcher types
```

### 5.3 如何修改项目（改动点索引）

| 想做什么 | 改哪 |
|---|---|
| 加一条 spawn / open / sh 命令 | builtin.toml 加 `[[command]]`，**无需代码** |
| 加一条真逻辑命令 | `caps/<域>.ts` 写 Capability + `capabilities.ts` 注册一行 + toml 引用 |
| 加一个 group | 新建 `groups/<g>/index.ts` + `router.ts` `registerGroup` + toml |
| 加一个 mgr kind | `handlers/<kind>.ts` 建类 + `handlers/index.ts` 表加一行 |
| 改 CLI 名 / 数据目录名 | `shared/meta.ts` `META`（一处） |
| 改数据文件路径语义 | `shared/registry/paths.ts` / `shared/config/paths.ts` |
| 用户内联逻辑（免代码） | builtin.toml 用 `hook = "sh"` + `with.cmd` |

### 5.4 导出路径（模块边界与依赖方向）

- 全部 ESM，`.js` 后缀 import；`tsup` 打包成 `dist/index.js`（单文件）。
- **依赖方向**：`groups/` → `core/` + `cli/`；`cli/` → `core/`；`core/` 不反向依赖 cli/groups（避免循环）。`ctx.ts` 独立成模块正是为打破 router→groups→ctx 循环。
- 能力域（caps/）与 mgr executor 都以 `Capability` 导出，**注册进 `capabilities` 表**——这是唯一的"能力发现"入口，dispatch 只认识 hook 名。
- 数据文件**不通过代码 import 路径访问**——全部走 paths.ts 解析的磁盘绝对路径（env 可重定向，支持工作区隔离与 CI hermeticity）。

---

## 附：历史设计决策与迁移状态

- **迁移状态**：阶段 0-4 已完成（111 命令全进 TOML，class 命令基类删除，统一 `TOMLCommand`）。阶段 5（用户 aliases.toml 合并层）未做；阶段 6（清理 + 文档）进行中。
- **`src/cli/Command.ts`**：已删除（阶段 4 后 metadata 全进 TOML，执行逻辑进 Capability）。
- **门禁**（每次改动跑）：
  ```bash
  npm run test        # vitest，204+ 全过
  npm run build       # tsup → dist/index.js
  ```
- **快照对比**（迁移阶段的核心门禁，阶段 4 完成后帮助输出已稳定）：`for g in c hy w m; do node dist/index.js $g --help > .snap/$g.help; done`，与基线 `git diff --exit-code .snap/`。
