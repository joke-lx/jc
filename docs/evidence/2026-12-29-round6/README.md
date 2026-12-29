# jc #6 第 2 轮证据 — Lite DB 上线 + 空间模型 + service 层同构 + 面板 SQLite（2026-12-29）

## 内容

| 文件 | 说明 |
|---|---|
| `probe-result.json` | 面板探针结果（19 项断言全过，`allPassed=true`） |
| `01-panel-overview.png` | 面板全览：内置空间只读行（仅复制按钮）+ 用户空间行 + 方案区 #6 口径 |
| `02-crud-and-copy.png` | CRUD 后近景：新增命令（probespace/probe-cmd-6）经编辑弹窗改名/改空间生效 |
| `03-builtin-readonly.png` | 内置行近景：`jc w taskmgr` 等只有复制按钮，无编辑/删除 |
| `bench-after.json` | 启动 A/B 基准（25 轮交错中位数，口径同 #5） |

## 探针口径（隔离，绝不碰真实数据）

- 端口 **7901**（7899 是第 5 轮历史端口）；
- `JC_DB` 指向 `.tool/probe-round6/jc.db`（独立 SQLite store，探针断言 `isolatedStore`）；
- `JC_PANEL_TASK_KEY` 隔离（反馈派生不触真实队列）；
- Playwright `channel:'chrome'`（headless），结果写 `probe-result.json` 不信任 stdout。

## 关键断言（probe-result.json checks）

| 断言 | 说明 |
|---|---|
| `sqliteFourTables` | node:sqlite 直读探针库：恰好 `commands/meta/namespaces/settings` 4 张表（#5 §1.4 定稿 DDL） |
| `sqliteRowPresent` | UI 新增命令直接落库（namespace_id/target 与 UI 输入一致） |
| `uiCreatePersistsAcrossReload` / `uiEditPersists` / `uiDelete` | SQLite 后端 CRUD 经 UI 生效且跨刷新持久 |
| `rowCopyPureCommand` | 全部行复制串匹配 `^jc [a-z0-9_-]+ [a-z0-9-]+$`（纯命令，无前缀无解释） |
| `builtinRowReadOnly` | 内置空间行无编辑/删除按钮（只读目录镜像） |
| `crudLatencyP50Under30ms` | 常驻 serve 下 `GET /api/commands` 30 次 p50 = **14.3 ms**（M4 目标 ≤30ms） |
| `pageErrors` | 空（无 pageerror/console error） |

## 启动基准（bench-after.json，25 轮交错，全热，同机同口径）

| 候选 | #5 基线 p50 | 本轮 p50 | 说明 |
|---|---:|---:|---|
| node 基线 | ~128 ms | 126.8 ms | 不可消除 |
| `jc --help`（未知命令路径） | 218.2 ms* | 217.2 ms | *c l 口径（#5 实测 `jc c l`=218.2）；flag 形 token 不触发 DB 探测 |
| `jc w l` | 270.8 ms | 270.5 ms | 内置组热路径不碰 DB，无回归 |
| `jc mgr list` | 214.8 ms | 218.5 ms | 同上（±机器漂移内） |

- M3「薄入口拆 chunk」本轮做了（tsup 双入口 + splitting，serve/ns 拆独立 chunk），但 `jc w l`/`mgr list` 的 p50 无可测收益（#5 估计 ~50ms 未兑现：剩余成本在组模块求值 + TOML 解析，`w l` 本来就要全量加载，属诚实零收益，非编造）。
- DB 路径新增实测：`jc ns list`（热，含 bootstrap 探测 + 空间查询）p50 **207 ms**（15 次采样），与 `mgr list` 同量级。
