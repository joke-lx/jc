// src/modules/commands/actions/commands-run-kill.ts
// `commands.run-kill` —— POST /api/commands/runs/:id/kill（#23）：
// 终止单个会话的进程树（Windows taskkill /F /T /PID，POSIX SIGKILL，同源 dev.mjs killTree）。
// 只动这一条会话的进程；其它并行会话继续正常跑。已退出的会话回终态（幂等）。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { killSession } from '../infra/exec-session.js'
import type { RunInfo } from '../infra/exec-session.js'

const input = z.object({
  id: z.string().min(1),
})

export class CommandsRunKillAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.run-kill',
    cli: [],
    http: ['POST', '/api/commands/runs/:id/kill'],
    summary: '终止会话进程（面板终端面板：杀进程树，仅本会话，幂等）',
    input,
    respond: (d: { run: RunInfo }) => ({ ok: true, run: d.run }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ run: RunInfo }> {
    return { run: killSession(ctx.id) }
  }
}
