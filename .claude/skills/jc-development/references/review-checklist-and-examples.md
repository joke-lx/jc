---
name: review-checklist-and-examples
description: 仅在评审时加载：按 jc-development 的 reference 检查 PR，并查阅常用的好/坏例子目录。
---

加载时机：当你准备评审一个触及 `jc` CLI 的 PR，或者在提 PR 前做自检时，打开本 reference。**不要**在初次开发时加载。

## 预合并检查清单

- 是否新增或修改了 builtin.toml 的 `[[command]]` 记录？→ 见 [routing-and-command-authoring](routing-and-command-authoring.md)。
- 是否新增了 Capability（hook）？是否在 `capabilities.ts` 注册表注册？→ 同上。
- 是否触及 router 或 dispatch？→ router 内部引擎叫 `routeDispatch`（不叫 `dispatch`，避免与 core 的 `dispatch` 同名遮蔽）。
- 是否新增了系统资源，或 Capability 是否直接触达 `systeminformation`？→ 见 [system-adapters](system-adapters.md)。
- TOML 记录的展示文本（examples/helpText/related）是否用了 `{cli}` 占位符，而不是字面 `jc`？
- danger 命令是否用了 TOML `danger = "destructive"` + `confirmText`，而非 Capability 内部 `confirm()`？
- 本会话是第一次打开本项目？请先读 [project-map](project-map.md)。

## 好/坏例子（阶段 4 后）

### 命令编写

**好**：`src/core/caps/proc.ts` 的 `procKillCap` —— executor 原样搬移，Capability 包装 `parse: () => null` + `run: (_c, a) => executeKill(a)`。builtin.toml 里 `hook = "proc.kill"`。

**坏**：写 `extends Command` / `export const commandDef = new XxxCommand()` —— class 形态已废弃（阶段 4 完成）。所有命令走 TOML + Capability。

### 破坏性操作确认

**好**：builtin.toml `danger = "destructive"` + `confirmText = "确认删除? (y/N) "`。dispatch 统一拦截，Capability 内部不再调 `confirm()`。

**坏**：Capability 内部调 `confirm()` —— 与 dispatch 的 danger 确认双重确认。

### 平台门禁

**好**：builtin.toml `platform = ["win32"]`。dispatch 在调用 cap.run 前强制门禁。

**坏**：Capability 内部手动 `if (process.platform !== 'win32')` —— 重复门禁。

### 系统信息访问

**好**：Capability 从 `src/shared/system/adapter.ts` 引入工厂。

**坏**：Capability 直接 `import si from 'systeminformation'`。

### 展示文本

**好**：builtin.toml `examples = ["{cli} w k 1234"]`。`{cli}` 由 cliText() 运行时替换。

**坏**：写字面 `"jc w k 1234"` —— cname 后不会跟随。

## 评审员口诀

触及某个面却没有测试，那是缺陷，不是欠账。
