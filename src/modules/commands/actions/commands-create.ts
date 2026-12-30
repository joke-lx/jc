// src/modules/commands/actions/commands-create.ts
// `commands.create` —— POST /api/commands。单条或 `{ items: [...] }` 批量（面板「多行粘贴」面），
// 行字段经 fromWire 归一到 CommandInput。自动建空间语义在 service 层。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { fromWire, toWire } from '../ui/wire.js'

/** commands.create 的入参契约：面板行字段是前端契约（宽松对象），归一在 fromWire。 */
const input = z.looseObject({
  items: z.array(z.record(z.string(), z.unknown())).optional(),
})

export class CommandsCreateAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.create',
    cli: [],
    http: ['POST', '/api/commands'],
    summary: '新建命令（面板面：单条或 items 批量，自动建空间）',
    input,
    respond: (d: { added: string[]; items: Record<string, unknown>[] }) => ({ ok: true, added: d.added, items: d.items }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ added: string[]; items: Record<string, unknown>[] }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const list = Array.isArray(ctx.items) ? ctx.items : [ctx]
    const added: string[] = []
    for (const raw of list) {
      const row = cmd.create(fromWire(raw))
      added.push(`${row.namespace_id}/${row.name}`)
    }
    return { added, items: cmd.listAll().map(toWire) }
  }
}
