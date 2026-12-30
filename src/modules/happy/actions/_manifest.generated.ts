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
  { id: 'happy-stop', source: 'action', module: './actions/happy-stop.ts', hook: 'happy.stop' },
  { id: 'happy.claude', source: 'toml', hook: 'spawn' },
  { id: 'happy.codex', source: 'toml', hook: 'spawn' },
  { id: 'happy.daemon', source: 'toml', hook: 'spawn' },
  { id: 'happy.doctor', source: 'toml', hook: 'spawn' },
  { id: 'happy.resume', source: 'toml', hook: 'spawn' },
  { id: 'happy.run', source: 'toml', hook: 'spawn' },
]
