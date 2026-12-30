// src/modules/commands/actions/commands-remove.ts
// `commands.remove` —— DELETE /api/commands?space=&name=&name= **与** `jc cmd rm`（CLI 面）同一条 action。
// name 可重复（legacy getAll('name') 契约 / CLI 的变长位置参），路由层把重复 query 折叠成数组。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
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
    cli: [['cmd', 'rm'], ['cmd', 'remove']],
    http: ['DELETE', '/api/commands'],
    summary: '删命令（面板面：space 定位，name 可重复；CLI 面：jc cmd rm <空间> <名字>…）',
    args: ['space', 'name...'],
    input,
    render: (d: { removed: number }) => console.log(`已删 ${d.removed} 条命令`),
    respond: (d: { removed: number; items: Record<string, unknown>[] }) => ({ ok: true, removed: d.removed, items: d.items }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ removed: number; items: Record<string, unknown>[] }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const space = ctx.space || 'default'
    const names = Array.isArray(ctx.name)
      ? ctx.name.map(String).filter(Boolean)
      : ctx.name !== undefined ? [String(ctx.name)] : []
    if (names.length === 0) {
      throw new StoreError('INVALID_INPUT', '至少给一个要删的命令名')
    }
    const removed = cmd.remove(space, names)
    return { removed, items: cmd.listAll().map(toWire) }
  }
}
