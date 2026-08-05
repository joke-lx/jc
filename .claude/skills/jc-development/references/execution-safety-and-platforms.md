---
name: execution-safety-and-platforms
description: 在修改 Capability 的子进程执行、Shell 处理、信号、平台门禁、退出码或破坏性操作确认逻辑时加载。
---

加载时机：只要你在新增或修改 Capability（`src/core/caps/*.ts` 或 `src/groups/mgr/*.ts`）时会派生子进程、调用 `execSync`、发送信号、按 `process.platform` 决定行为、设置退出码，或需要破坏性操作确认时，就应加载本 reference。

本文件锁定仓库已有的三种执行模式、用户参数处理规则、平台门禁决策树、退出码契约，以及 TOML 化的破坏性操作确认机制。在新增或评审上述任一场景前先读本文件。

## 决策顺序

先选定执行模式，再决定如何处理用户参数，再决定如何门禁平台支持，再决定退出码，最后再考虑是否需要确认提示。顺序颠倒正是多数 legacy hazard 的来源。

## 1. 执行模式

仓库有三种执行模式，每种都有规范位置与决策规则。

### 1.1 `child_process.spawn` 包装（交互式长时子进程首选）

当子进程需要独占终端（`stdio: 'inherit'`），或需要真实转发信号与退出码时，使用 `spawn`。Capability 在 `code === 0` 时 resolve，其他情况或 `error` 时 reject。

**规范位置**：`spawn` 预置能力（`src/core/capabilities.ts`）—— L1 的 claude/happy 等 spawn 命令统一走它：

```ts
// src/core/capabilities.ts — spawnCap.run
const child = spawn(cfg.bin, args, { stdio: 'inherit', shell: true, windowsHide: true })
child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`exit ${code}`)))
child.on('error', reject)
```

`shell: true` 仅当 `cfg.bin` 是已知启动器二进制且参数不来自用户输入时安全。用户参数流入命令时去掉 `shell`，见 §2。

### 1.2 `child_process.execSync`（同步 Shell 动作）

当命令很短、一次性跑完，调用方在运行期间无其他工作可做时，用 `execSync`（Windows 服务控制、shutdown、lock 等）。继承 stdio。

**规范位置**：`src/core/caps/reg.ts` 的 `regQueryCap` 等 —— `execSync(`reg query "${path}"`, { encoding: 'utf8' })`。

`execSync` 仅在命令字符串完全字面（无用户参数插值）时安全。一旦要插用户参数，改用带参数数组的 `spawn`（§2）。

### 1.3 直接的 `process.kill` 信号

向 PID 发信号、无需其他交互时用 `process.kill`。两个模式：adapter 管理的 SIGTERM→SIGKILL 升级，以及用户标志驱动的软/硬切换。

**规范位置（adapter 升级）**：`src/shared/system/process.ts` 的 `killProcess` —— try/catch 升级逻辑是调用方共用的单点，不要在 Capability 里复制。

**规范位置（用户标志）**：`src/core/caps/proc.ts` 的 `procPortkillCap` —— `--list` / `--soft` 语义见 §7。

## 2. 用户参数处理

**规则**：用户参数绝不能被插值进 Shell 命令字符串。两种可接受的替代：

1. **带参数数组的 `spawn`，不开 shell**。构造数组作为第二参数；不要 `shell: true`。
2. **`powershell -NoProfile -Command -` 配合 stdin**。调用无稳定二进制名的 cmdlet 时，通过 stdin 驱动，让命令文本不带用户输入上命令行。

**legacy hazard —— 不要把用户参数插值进字符串**。当前 `src/core/caps/reg.ts` 的 `regSetCap` / `regDelCap` 仍是这个形态（`reg add "${path}"` / `reg delete "${path}"`）。评审时如果发现 Capability 通过模板字符串引用 `args[*]` 拼命令，应驳回。

## 3. 平台门禁决策树

三种情形，三条规则。

### 3.1 仅 Windows 命令

在 builtin.toml 设置 `platform = ["win32"]`。dispatch（`src/core/dispatch.ts`）在调用 cap.run 前强制门禁：

```ts
if (cmd.platform?.length && !cmd.platform.includes(process.platform)) {
  throw new Error(`命令不支持当前平台: ${process.platform}（仅 ${cmd.platform.join('/')}）`)
}
```

Capability 内不需要再写平台检查。

**规范位置**：builtin.toml 的 `task`/`wsl`/`reg`/`wifipwd`/`wifiexp` 等命令的 `platform = ["win32"]`。

### 3.2 跨平台且两分支都有意义

用 `process.platform === 'win32'` 三元在 Capability executor 内选分支。遇到"本系统不适用"时 `console.error` + `return`；**不要**在分支内 `process.exit`（那是 router/dispatch 的职责）。

**规范位置**：`src/core/caps/user.ts` 的 `userListCap`（win `net user` / posix `cat /etc/passwd`）、`userAdminCap`、`userRunasCap`。

### 3.3 已被声明式门禁覆盖的命令

**不要**重复平台门禁。builtin.toml 已设 `platform = ["win32"]` 的命令（reg/task/wsl 等），Capability 内再检查就是死代码。

**legacy hazard —— 重复门禁**：`src/core/caps/reg.ts` 的 `requireWin()` 在 dispatch 已门禁后仍检查 `process.platform`。下次触及该文件时清理。

## 4. 退出码契约

退出码契约是固定的，不要新增。

| Code | 含义 | 执行点 |
|---|---|---|
| `0` | 成功 | 正常 return |
| `1` | 未知命令 / 用法错误 | router 未知命令 / Capability 缺参 |
| `2` | 执行失败 | Capability `process.exit(2)` |
| `3` | 平台不支持 | router / dispatch platform 门禁 |

新增命令时不要自创新码。若需第四类失败，先在设计规范里修改契约并同步所有 reference。

## 5. 破坏性操作的确认（TOML 化）

阶段 4 后，破坏性确认统一由 **dispatch** 拦截，不再在 Capability 内部调 `confirm()`。

**规范做法**：builtin.toml 里给破坏性命令设 `danger = "destructive"` + 定制文案 `confirmText`：

```toml
[[command]]
name = "off"
hook = "spawn"
with = { bin = "shutdown", ... }
danger = "destructive"           # ← dispatch 会先 ctx.confirm
confirmText = "确认执行? (y/N) "
```

dispatch 在调用 cap.run 前统一确认：

```ts
if (cmd.danger === 'destructive') {
  const ok = await ctx.confirm(cmd.confirmText ?? `确认执行 ${cmd.name}? (y/N) `)
  if (!ok) { console.log('已取消'); return }
}
```

**要点**：
- 用 `danger === 'destructive'` 判断（不是 `!== 'safe'`，后者会让无 danger 字段的命令也触发确认）
- Capability 内部**不要**再调 `confirm()`（双重确认）
- 当前无命令设置 danger（proc kill/kn/pk 保持原行为不确认）—— 这是设计决策，危险命令是否确认由 TOML 决定

## 6. 平台门禁总结

- 声明式门禁（builtin.toml `platform` 数组）→ 由 dispatch 强制，Capability 保持干净
- 跨平台 Capability → executor 顶部单个三元；分支为 no-op 时 `console.error` + `return`
- 已被声明式门禁覆盖 → 不重复检查
- 仅在 dispatch 无法产生正确退出码时，Capability 内才允许 `process.exit`；platform 门禁由 dispatch 负责

## 7. 软/硬 kill 标志

参考模型：`src/core/caps/proc.ts` 的 `procPortkillCap`：
- `--list` —— 只查询不杀（`if (isListOnly) return`）
- `--soft` —— `SIGTERM`
- 默认 —— `SIGKILL`

新增 kill 风格命令时复制这套标志与帮助文本格式（`用法: {cli} w <cmd> <target> [--list|--soft]`）。

## 跳转链接

- 相关 reference：`project-map.md`、`routing-and-command-authoring.md`
- dispatch 唯一调用点：`src/core/dispatch.ts`
- 预置能力：`src/core/capabilities.ts`
- 历史设计文档已归档到 git 历史，需要时 `git log --all` 可查。
