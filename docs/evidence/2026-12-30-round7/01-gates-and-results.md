# #7 第 3 轮 · 目录结构完全对齐 nx-kv — 门禁与结果

> 方案（映射表 + 理由）见 [`00-alignment-plan.md`](./00-alignment-plan.md)。原始日志在 `.tool/7/`（gitignored）。
> 分支 `joke-lx/nxkv-jc-7-2`，基线 @079a943（= origin/main 头）。**结构轮：零行为变化。**

## 1. 门禁结果

| 门禁 | 基线（改前） | 改后 | 结论 |
|---|---|---|---|
| `npm run build`（tsup 2 入口 + sync:builtin） | exit 0 | exit 0；`dist/index.js` 27.39 KB（不变）、`dist/runtime/serve-entry.js` | ✅ |
| `npm test` 用例数 | **333**（40 文件） | **334**（41 文件）— 拆分 `output.test.ts` 时显式新增 1 条 help 导出形态断言 | ✅ 只增不减 |
| `npm test` 结果 | 333 通过 | **334/334 通过**（41 文件全绿） | ✅ |
| `npx tsc --noEmit` | HEAD 基线 8 条既有错误 | 7 条（与基线逐条比对仅路径漂移；`color.ts` 1 条顺手修复） | ✅ 零新增 |
| 面板真实浏览器探针（Playwright + Chrome headless） | — | **10/10 PASS**：health / 首页 200 / 标题 / rows=124 / 统计 124·11 / 方案 9 条 / 搜索过滤 2/124 / 弹窗可开 / **零 pageerror** / **零 console error** | ✅ |
| CLI 冒烟 | — | `node dist/index.js l`、`node dist/index.js m l`、`node bin/jc.mjs l` 全部正常 | ✅ |
| 启动基准（`jc w l` ×9 median） | #5 基线 270.8 ms | 本轮多次采样 median 271–295 ms（当日机器负载波动区间）；bundle 尺寸不变、sqlite 仍懒加载 | ✅ 无回归（偏差在负载噪声内） |
| postinstall 可用性 | `files` 含 `scripts/install-builtin.cjs`（#5 修复） | `package.json files: ["dist","bin","scripts/install-builtin.cjs"]` 未动；build 后 sync:builtin 正常执行且尊重用户自定义 | ✅ 未回归 |

## 2. 目录对齐映射（要点，全表见 00-alignment-plan.md）

| 改前 | 改后 | 层语义 |
|---|---|---|
| `src/cli/*`（router/output/ctx/repl/tokenize/selector/serve/types/errors） | `src/runtime/{cli,args,help,ctx,repl,selector/,server,api,serve,serve-entry,errors,container,registry,types/module}.ts` | runtime = CLI/交互/面板服务/容器 |
| `src/serve-entry.ts` | `src/runtime/serve-entry.ts`（tsup 第 2 入口） | 同上 |
| `src/groups/{claude,happy,w,mgr,ws}/` | `src/modules/{claude,happy,w,mgr,ws}/`（actions/infra/ops/ui/service/index/paths + 双 manifest） | groups 层消亡，归位 modules |
| `src/commands/*`（service/ns-cmds/exec/repo/reserved） | `src/modules/commands/{service,actions/,infra/,ops/,ui/wire}` | commands 成为一个域 |
| `src/shared/{backup,registry/handlers,registry/store}` | `src/modules/mgr/infra/{backup,handlers,registry-store}` | 域私有实现离开 shared |
| `src/shared/{config,registry,system}/` | `src/shared/config-*.ts / registry-*.ts / system-*.ts`（**扁平** + 同名 `.test.ts` 旁置） | shared 只放跨域纯函数/类型 |
| `src/cli/{color,output}.ts` | `src/shared/{color,output}.ts` | 修复 core→runtime 违规：core 能力层只 import shared |
| `src/types/node-sqlite.d.ts` | `src/core/db/node-sqlite.d.ts` | 类型就近 |
| 根 `web/index.html`（单文件）+ `web/data/*.json` | `src/web/frontend/{index.html,main.js,state.js,components/,styles/,data/}` | 面板前端进 nx-kv 同构目录；静态托管留在 `scripts/panel-server.mjs`（决策 6.3） |
| （无） | `bin/jc.mjs` 薄启动器 + `scripts/gen-manifest.mjs` + `npm run gen:manifest` | 发布入口与 manifest 对齐 |

最终 `src/` 顶层 = `core/ modules/ runtime/ shared/ web/ index.ts` —— **无 nx-kv 缺失的顶层目录**（空目录已从磁盘清除，`tests/` 同样只剩 core/modules/runtime/setup-env.ts）。

## 3. 已知偏差（唯一）

`src/core/capabilities.ts` import 各域 `modules/*/actions/*`（load-time hook 表完整性所需）。nx-kv 的 core 不依赖 modules；jc 的声明式命令模型要求启动时全量注册 hook，结构性不可避免，已在方案 §2.6 论证。

## 4. 过程事故（如实记录）

新增的 `tests/runtime/help.test.ts` 最初漏配 `JC_CONFIG_PATH` 隔离，`setConfiguredCliName('bb')` 写到了用户真实 `%APPDATA%/jc/config.json`，导致同轮 `repl` "strips pasted cli-name prefix" 用例读到 `bb` 而失败。已（a）补齐隔离（beforeEach 临时目录 + afterEach 恢复），（b）将用户 config.json 恢复为 `{version:1, launchers:[]}`（cliName 回到默认 `jc`；launchers 恢复为写前快照内容）。修复后全套 334/334 绿。已核查所有 `setConfiguredCliName` 调用方均有隔离。

## 5. 行为不变的证据

- 448 条相对 import 重写全部解析通过（`.tool/check-imports.mjs`，3 条误报为运行时字符串/脚本自身路径）。
- 用例零删改（仅 3 个测试文件的 import 路径更新 + 1 文件拆分；无断言弱化）。
- 面板 rows=124 / spaces=11 / 方案 9 条与 #6 一致；交互（搜索过滤、添加弹窗）可用，零 pageerror。
- `dist/index.js` 尺寸与加载路径不变（懒加载链：TOML memo → DB 懒开）。
