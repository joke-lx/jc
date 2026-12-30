// src/modules/claude/service.ts
// claude 域的对外业务入口：命令来源 + 默认动作。
//
// 本域是 **TOML 绑定型**：命令定义在 src/core/builtin.toml（group = "claude"），
// 执行逻辑走 core 的 spawn 能力，域内没有自有存储与引擎（故无 paths.ts / infra/）。
import { loadBuiltinCommands } from '../../core/toml.js'
import { dispatch } from '../../core/dispatch.js'
import { defaultCtx } from '../../runtime/ctx.js'
import type { TOMLCommand } from '../../core/types.js'

/** 本域的命令表（从 builtin.toml 按 group 过滤）。 */
export function claudeCommands(): TOMLCommand[] {
  return loadBuiltinCommands().filter(c => c.group === 'claude')
}

/** 默认动作：只敲 `jc claude` 时跑 run 命令（走 dispatch → spawn('claude')）。 */
export async function claudeDefaultRun(args: string[]): Promise<void> {
  const runCmd = claudeCommands().find(c => c.name === 'run')
  if (runCmd) await dispatch(runCmd, args, defaultCtx)
  else console.log('claude 组：运行 jc claude <命令>（run / b / r / e）')
}
