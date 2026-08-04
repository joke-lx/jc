// src/groups/happy/index.ts
// happy 组。阶段 3：6 条 L1（spawn）在 builtin.toml，stop（L2，复杂 powershell 脚本）保留 class。
import type { Group } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'
import { dispatch } from '../../core/dispatch.js'
import { defaultCtx } from '../../cli/ctx.js'
import { commandDef as stopCmd } from './stop.js'

// 从 builtin.toml 按 group 过滤 happy 命令（run/claude/codex/resume/daemon/doctor）。
const tomlCmds = loadBuiltinCommands().filter(c => c.group === 'happy')

// 默认 handler：只敲 `jc happy` 时跑 run 命令（走 dispatch → spawn('happy')）。
async function defaultRun(args: string[]): Promise<void> {
  const runCmd = tomlCmds.find(c => c.name === 'run')
  if (runCmd) await dispatch(runCmd, args, defaultCtx)
  else console.log('happy 组：运行 jc happy <命令>')
}

export const happyGroup: Group = {
  name: 'happy', alias: 'hy',
  description: 'Happy mobile Claude 包装',
  commands: [...tomlCmds, stopCmd],
  defaultHandler: defaultRun,
}
