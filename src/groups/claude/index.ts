// src/groups/claude/index.ts
// claude 组。阶段 3 起 4 条命令全是 L1（spawn），metadata 在 builtin.toml，class 全删。
import type { Group } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'
import { dispatch } from '../../core/dispatch.js'
import { defaultCtx } from '../../cli/ctx.js'

// 从 builtin.toml 按 group 过滤 claude 命令。
const tomlCmds = loadBuiltinCommands().filter(c => c.group === 'claude')

// 默认 handler：只敲 `jc claude` 时跑 run 命令（走 dispatch → spawn('claude')）。
async function defaultRun(args: string[]): Promise<void> {
  const runCmd = tomlCmds.find(c => c.name === 'run')
  if (runCmd) await dispatch(runCmd, args, defaultCtx)
  else console.log('claude 组：运行 jc claude <命令>（run / b / r / e）')
}

export const claudeGroup: Group = {
  name: 'claude', alias: 'c',
  description: 'Claude Code CLI 包装',
  commands: tomlCmds,
  defaultHandler: defaultRun,
}
