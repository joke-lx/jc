// src/modules/commands/actions/commands-run-status.ts
// `commands.run-status` —— GET /api/commands/runs/:id?since=<seq>（#23）：
// 会话状态 + 增量日志。前端终端面板按 nextSeq 续轮询，边跑边逐行显示输出。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { readSession } from '../infra/exec-session.js'
import type { RunDetail } from '../infra/exec-session.js'

/** id 来自路由段；since = 已看到的最后一条 seq（缺省 0 = 从头取）。 */
const input = z.object({
  id: z.string().min(1),
  since: z.coerce.number().int().min(0).optional(),
})

export class CommandsRunStatusAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.run-status',
    cli: [],
    http: ['GET', '/api/commands/runs/:id'],
    summary: '查会话状态与增量输出（面板终端面板：running/exit/elapsed + 逐行日志）',
    input,
    respond: (d: RunDetail) => ({ ok: true, ...d }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<RunDetail> {
    return readSession(ctx.id, ctx.since ?? 0)
  }
}
