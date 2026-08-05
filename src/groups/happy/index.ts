// src/groups/happy/index.ts
// happy 组。阶段 4b 完成：7 条命令全在 builtin.toml（run/claude/codex/resume/daemon/doctor/x），从 toml 加载。
// 无 class import（stop 已改为 happyStopCap，见 stop.ts）。
import type { Group } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'
import { dispatch } from '../../core/dispatch.js'
import { defaultCtx } from '../../cli/ctx.js'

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
  commands: tomlCmds,
  defaultHandler: defaultRun,
}
