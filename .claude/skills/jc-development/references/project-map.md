---
name: project-map
description: 打开任何开发任务时先加载这份 reference，用于确认包身份、运行时数据流、模块归属与声明式命令模型；阅读本 skill 的其他 reference 之前先读这一份。
---

# project-map

打开 `je-cd`（`jc`）CLI 的任何开发任务时，先读这一份。

## 包身份

| 字段 | 值 | 来源 |
|---|---|---|
| 包名 | `je-cd` | `package.json` `name` |
| CLI 可执行名 | `jc`（cname 后可变） | `package.json` `bin.jc`；canonical 名集中在 `src/shared/meta.ts` `META.binaryName` |
| 模块类型 | ESM | `package.json` `type` |
| Node 目标 | Node 18 | `tsup.config.ts` `target` |
| TOML 库 | `smol-toml`（零依赖、纯 ESM） | `package.json` `dependencies` |

## 声明式命令模型（阶段 4 完成）

111 条命令全部走 **TOML 声明 + Capability 执行**：

```
builtin.toml（src/core/builtin.toml）
  [[command]] 记录 → loadBuiltinCommands() → 按 group 分配到各 group index
                                        ↓
router 'hook' in cmd → dispatch(cmd, args, ctx)
                                        ↓
capabilities[hook].parse(with) → cap.run(cfg, args, ctx)
```

- 命令元数据（name/description/examples/helpText/related/platform/danger）全在 `builtin.toml`
- 执行逻辑（Capability）在 `src/core/caps/*.ts`（w 组）或 `src/groups/mgr/*.ts`（mgr 组，因 executor 复杂保留原文件）
- 预置能力：`spawn` / `open`（`src/core/capabilities.ts`）
- `dispatch`（`src/core/dispatch.ts`）：唯一调用点，收敛 enabled/platform/danger/dryRun/audit

## 模块归属

| 目录 | 归属职责 |
|---|---|
| `src/index.ts` | 单一入口：`process.argv.slice(2)` → `route(argv)` |
| `src/cli/router.ts` | route → routeDispatch（内部递归引擎）；`'hook' in cmd` 分派 TOML/class |
| `src/cli/output.ts` | `cliText()`（`{cli}` 占位符替换）、`getStyledCliName()`、`print*Help` |
| `src/cli/ctx.ts` | `defaultCtx`（dispatch 的默认上下文，打破 router↔groups 循环依赖） |
| `src/cli/types.ts` | `Command` / `Category` / `Group` / `AnyCommand` 接口 |
| `src/core/builtin.toml` | 111 条命令的 TOML 声明 |
| `src/core/capabilities.ts` | Capability 接口 + spawn/open 预置 + 注册表 |
| `src/core/caps/{proc,sys,net,fs,svc,reg,user}.ts` | w 组 61 条专属 Capability |
| `src/core/dispatch.ts` | 唯一调用点（模板方法）+ bindParams + expandTemplate |
| `src/core/toml.ts` | smol-toml 解析 + 加载期 hook.parse 全量校验 |
| `src/core/types.ts` | TOMLCommand / Param / Ctx |
| `src/shared/meta.ts` | META（binaryName/dataDirName/envPrefix/packageName）+ CLI_TOKEN |
| `src/shared/config/` | CLI 自身配置（cname 别名 + launcher） |
| `src/shared/registry/` | mgr 注册表（XDG 路径、schema、store、confirm） |
| `src/shared/backup/` | zip 备份/恢复 |
| `src/shared/system/` | systeminformation 适配器（唯一引入面） |
| `src/groups/{claude,happy,mgr,w}/index.ts` | 各 group 装配（从 toml 加载） |
| `src/groups/mgr/*.ts` | mgr 13 条 Capability 实现（executor + cap 导出） |
| `src/groups/happy/stop.ts` | happy.stop Capability 实现 |

## CLI 名解析链

```
src/shared/meta.ts:21     META.binaryName = 'jc'     ← canonical 唯一字面
src/shared/meta.ts:35     CLI_TOKEN = '{cli}'        ← 渲染占位符
        ↓
Command.bin getter        → 返回 CLI_TOKEN（class 时代遗留，当前 0 个 class）
builtin.toml examples     → "{cli} mgr list"          ← TOML 里写占位符
        ↓
output.ts cliText()       → replaceAll('{cli}', name) ← 运行时替换
        ↓
默认 'jc'；JC_CLI_NAME=bb 或 jc mgr cname set bb → 'bb'
```

## ESM `.js` 导入后缀 + `?raw`

TypeScript 源码是 ESM，每个相对导入必须以 `.js` 结尾。TOML 文件用 `?raw` 后缀导入（tsup loader + vitest assetsInclude 都支持）：

```ts
import builtinText from './builtin.toml?raw'
```
