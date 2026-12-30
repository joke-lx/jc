// src/modules/happy/service.ts
// happy 域的对外业务入口：命令来源 + 默认动作。
//
// 本域是 **TOML 绑定型**：命令定义在 src/core/builtin.toml（group = "happy"），
// 执行逻辑走 core 的 spawn 能力；唯一的自有动作是 actions/happy-stop.ts（hook happy.stop）。
import { loadBuiltinCommands } from '../../core/toml.js'
import { dispatch } from '../../core/dispatch.js'
import { defaultCtx } from '../../runtime/ctx.js'
import type { TOMLCommand } from '../../core/types.js'

/** 本域的命令表（从 builtin.toml 按 group 过滤）。 */
export function happyCommands(): TOMLCommand[] {
  return loadBuiltinCommands().filter(c => c.group === 'happy')
}

/** 默认动作：只敲 `jc happy` 时跑 run 命令（走 dispatch → spawn('happy')）。 */
export async function happyDefaultRun(args: string[]): Promise<void> {
  const runCmd = happyCommands().find(c => c.name === 'run')
  if (runCmd) await dispatch(runCmd, args, defaultCtx)
  else console.log('happy 组：运行 jc happy <命令>')
}
