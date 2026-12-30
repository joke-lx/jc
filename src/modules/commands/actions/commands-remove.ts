// src/modules/commands/actions/commands-remove.ts
// `commands.remove` —— DELETE /api/commands?space=&name=&name=。name 可重复（legacy
// getAll('name') 契约），路由层把重复 query 折叠成数组，这里展开。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { toWire } from '../ui/wire.js'

/** commands.remove 的入参契约：space 定位（缺省 default），name 单值或数组。 */
const input = z.looseObject({
  space: z.string().optional(),
  name: z.union([z.string(), z.array(z.string())]).optional(),
})

export class CommandsRemoveAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.remove',
    cli: [],
    http: ['DELETE', '/api/commands'],
    summary: '删命令（面板面：space 定位，name 可重复）',
    input,
    respond: (d: { removed: number; items: Record<string, unknown>[] }) => ({ ok: true, removed: d.removed, items: d.items }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ removed: number; items: Record<string, unknown>[] }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const space = ctx.space || 'default'
    const names = Array.isArray(ctx.name)
      ? ctx.name.map(String)
      : ctx.name !== undefined ? [String(ctx.name)] : []
    const removed = cmd.remove(space, names)
    return { removed, items: cmd.listAll().map(toWire) }
  }
}
