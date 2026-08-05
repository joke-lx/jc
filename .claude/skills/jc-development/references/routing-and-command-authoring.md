---
name: routing-and-command-authoring
description: 在新增、修改或评审 jc 命令及其元数据、group 装配、router 分发、Capability 或 builtin.toml 时加载。
---

加载时机：只要你在新增、修改或评审 builtin.toml 命令记录、Capability 实现、group 装配、router 分发或帮助输出，都应加载本 reference。

## 声明式命令模型（阶段 4 完成）

jc 的 111 条命令全部是 **TOML 声明 + Capability 执行**：

```
builtin.toml          Capability 注册表          dispatch
[[command]]           capabilities[]             → cap.parse(with)
  name                spawn / open /             → cap.run(cfg, args, ctx)
  group               proc.* / sys.* / net.* /
  hook ──────────────→ fs.* / svc.* / reg.* /
  with                  user.* / mgr.* /
  examples              happy.*
  helpText
  related
  platform
  danger
  confirmText
```

- **TOML 记录**（`src/core/builtin.toml`）：声明命令的元数据 + hook 名 + with 配置
- **Capability**（`src/core/capabilities.ts` + `src/core/caps/*.ts` + `src/groups/mgr/*.ts`）：`parse(raw): C` + `run(cfg, args, ctx): Promise<void>`
- **dispatch**（`src/core/dispatch.ts`）：唯一调用点，收敛 enabled/platform/bindParams/danger/dryRun/audit

## TOML schema

```toml
[[command]]
name        = "kill"              # 必填
group       = "w"                 # 必填：claude/happy/w/mgr
description = "按 PID 杀进程"     # 必填
hook        = "proc.kill"         # 必填：能力名，指向 capabilities 注册表
with        = { ... }             # 可选：hook 配置，形态由 hook 决定
examples    = ["{cli} w k 1234"]  # 可选：含 {cli} 占位符
helpText    = "用法:\n  ..."      # 可选：含 {cli} 占位符
related     = ["{cli} w p"]       # 可选：相关命令链接
category    = "proc"              # 可选：w 组的展示分组
platform    = ["win32"]           # 可选：空 = 全平台
danger      = "destructive"       # 可选：触发 dispatch confirm
confirmText = "确认终止? (y/N) "  # 可选：定制 danger 确认文案
enabled     = true                # 可选：false = 禁用
```

**两个占位符约定**：
- `{cli}` —— 文本槽：examples/helpText/related 里的 CLI 名，渲染时由 `output.ts` 的 `cliText()` 替换（默认 `jc`，cname 后可变 `bb`）
- `hook` —— 逻辑槽：执行入口，指向 capabilities 注册表

## Capability 接口

```ts
interface Capability<C = unknown> {
  parse(raw: unknown): C   // 加载期校验 + 定型（builtin.toml 加载时全量跑一遍）
  run(cfg: C, args: string[], ctx: Ctx): Promise<void>
}
```

- `parse`：校验 `with` 配置，抛错 = 配置错误（启动期暴露）
- `run`：执行。cfg 已定型，零断言。args 已绑定。

预置 Capability：
- `spawn`：`with = { bin, args?, args_by_platform? }`，spawn 外部进程
- `open`：`with = { target }`，open URL/路径

专属 Capability（`src/core/caps/` 按域分文件）：
- `proc.*` / `sys.*` / `net.*` / `fs.*` / `svc.*` / `reg.*` / `user.*`
- mgr 13 条在 `src/groups/mgr/*.ts`（保留原文件，因 executor 复杂）
- `happy.stop`

## dispatch（唯一调用点）

```ts
async function dispatch(cmd: TOMLCommand, argv: string[], ctx: Ctx) {
  const cap = getCapability(cmd.hook)
  const cfg = cap.parse(cmd.with)
  // 门禁（Capability 无法绕过）
  if (cmd.enabled === false) throw ...
  if (cmd.platform?.length && !cmd.platform.includes(...)) throw ...
  const args = expandTemplate(extractTemplate(cmd.with), bindParams(cmd.params, argv))
  if (cmd.danger === 'destructive') await ctx.confirm(cmd.confirmText ?? `确认执行 ${cmd.name}?`)
  if (ctx.dryRun) { printPlan; return }
  ctx.audit(cmd.hook, args)
  return cap.run(cfg, args, ctx)
}
```

## router 分派

router（`src/cli/router.ts`）通过 `'hook' in cmd` 判别命令来源：
- **有 hook** → TOML 记录 → `dispatch(cmd, args, defaultCtx)`
- **无 hook** → 遗留 class（当前 0 个，但接口保留）

router 内部递归引擎叫 `routeDispatch`（不叫 `dispatch`，避免与 core dispatch 同名遮蔽）。

## group 装配

所有 group index 从 `loadBuiltinCommands()` 按 `group` 字段过滤：

```ts
// src/groups/mgr/index.ts
export const mgrGroup: Group = {
  name: 'mgr', alias: 'm',
  description: '...',
  commands: loadBuiltinCommands().filter(c => c.group === 'mgr'),
}
```

w 组额外按 `category` 分配到 11 个 Category（`byCategory('proc')` 等）。

## 新增命令的步骤

1. **在 `src/core/builtin.toml` 加一条 `[[command]]`**：name/group/description/hook + 可选字段
2. **如果 hook 不存在**，在 `src/core/caps/<域>.ts` 加一个 Capability：
   ```ts
   export const xxxCap: Capability = {
     parse: () => null,   // 无 with 配置时
     run: (_cfg, args) => executeXxx(args),
   }
   ```
3. **在 `src/core/capabilities.ts` 注册**：`'xxx.yyy': xxxCap`
4. **如果命令有平台分支参数**：spawn 用 `args_by_platform = { win = [...], posix = [...] }`
5. **展示文本用 `{cli}` 占位符**，不要写字面 `jc`

## 不再做的事

- 不写 `extends Command`（Command 基类已废弃）
- 不写 `export const commandDef = new XxxCommand()`
- 不写 `this.bin`（用 `{cli}` 占位符代替）
- 不在 handler 里手动 `confirm()`（用 TOML `danger` + `confirmText`，dispatch 统一拦截）
