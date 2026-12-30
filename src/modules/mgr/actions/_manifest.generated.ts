// AUTO-GENERATED —— 由 scripts/gen-manifest.mjs 生成，勿手改。
//
// 收录本域的全部对外动作：actions/ 下的代码 action + builtin.toml 里的声明式命令。
// **加一条 action = 新建一个文件 + 跑 `npm run gen:manifest`**；域的 index.ts 不需要改。

/** 清单条目。 */
export interface ManifestAction {
  /** 动作 id：代码 action 取文件名（去扩展名），TOML 命令取 `<group>.<name>`。 */
  id: string
  /** 实现来源：域内代码 action / builtin.toml 的声明式命令。 */
  source: 'action' | 'toml'
  /** 代码 action 的模块文件（相对域根）；TOML 命令为 undefined。 */
  module?: string
  /** 绑定的能力 hook（TOML 命令必有；代码 action 若对应某条 TOML 命令则带上）。 */
  hook?: string
}

export const ACTIONS: ManifestAction[] = [
  { id: 'mgr-add', source: 'action', module: './actions/mgr-add.ts', hook: 'mgr.add' },
  { id: 'mgr-backup', source: 'action', module: './actions/mgr-backup.ts', hook: 'mgr.backup' },
  { id: 'mgr-check', source: 'action', module: './actions/mgr-check.ts', hook: 'mgr.check' },
  { id: 'mgr-cname', source: 'action', module: './actions/mgr-cname.ts', hook: 'mgr.cname' },
  { id: 'mgr-config', source: 'action', module: './actions/mgr-config.ts', hook: 'mgr.config' },
  { id: 'mgr-export', source: 'action', module: './actions/mgr-export.ts', hook: 'mgr.export' },
  { id: 'mgr-import', source: 'action', module: './actions/mgr-import.ts', hook: 'mgr.import' },
  { id: 'mgr-install', source: 'action', module: './actions/mgr-install.ts', hook: 'mgr.install' },
  { id: 'mgr-list', source: 'action', module: './actions/mgr-list.ts', hook: 'mgr.list' },
  { id: 'mgr-rename', source: 'action', module: './actions/mgr-rename.ts', hook: 'mgr.rename' },
  { id: 'mgr-restore', source: 'action', module: './actions/mgr-restore.ts', hook: 'mgr.restore' },
  { id: 'mgr-rm', source: 'action', module: './actions/mgr-rm.ts', hook: 'mgr.rm' },
  { id: 'mgr-run', source: 'action', module: './actions/mgr-run.ts', hook: 'mgr.run' },
]
