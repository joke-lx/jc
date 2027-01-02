// src/modules/commands/actions/commands-run-list.ts
// `commands.run-list` —— GET /api/commands/runs：面板终端会话总览（#23）。
// 只读内存注册表（exec-session.ts），不落库、不碰命令表； serve 重启即清空，属预期。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { listSessions } from '../infra/exec-session.js'
import type { RunInfo } from '../infra/exec-session.js'

/** 无入参（全量列表，上限 MAX_SESSIONS，无需分页）。 */
const input = z.object({})

export class CommandsRunListAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.run-list',
    cli: [],
    http: ['GET', '/api/commands/runs'],
    summary: '列运行会话（面板终端面板：各会话状态/exit/elapsed 总览）',
    input,
    respond: (d: { runs: RunInfo[] }) => ({ ok: true, runs: d.runs }),
  })
  override async run(_ctx: ActionInput<this['_input']>): Promise<{ runs: RunInfo[] }> {
    return { runs: listSessions() }
  }
}
