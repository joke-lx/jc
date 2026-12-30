// src/modules/commands/actions/commands-list.ts
// `commands.list` —— GET /api/commands（面板主数据）。面板面动作：cli: []（无 CLI 面，
// `jc <space> <cmd>` 列表走 cli.ts 的 userspace 梯子），http 声明派生路由。
// wire 映射在 ui/wire.ts——action 不认识面板字段名。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { toWire } from '../ui/wire.js'

/** commands.list 的入参契约（HTTP query：q 关键字、space 限定空间）。 */
const input = z.object({
  q: z.string().optional(),
  space: z.string().optional(),
})

export class CommandsListAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.list',
    cli: [],
    http: ['GET', '/api/commands'],
    summary: '列命令目录（面板面：space 限定空间，q 关键字过滤）',
    input,
    respond: (d: { items: Record<string, unknown>[] }) => ({ ok: true, items: d.items }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ items: Record<string, unknown>[] }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const rows = ctx.space
      ? cmd.list(ctx.space, { q: ctx.q })
      : cmd.listAll({ q: ctx.q })
    return { items: rows.map(toWire) }
  }
}
