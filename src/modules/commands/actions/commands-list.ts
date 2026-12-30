// src/modules/commands/actions/commands-list.ts
// `commands.list` —— GET /api/commands（面板主数据）**与** `jc cmd ls`（CLI 面）同一条 action：
// cli 声明派生 CLI 路径，http 声明派生路由，两边跑同一个 service（同源同数据）。
// wire 映射在 ui/wire.ts——action 不认识面板字段名。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { toWire } from '../ui/wire.js'

/** commands.list 的入参契约（HTTP query / CLI 旗标共用：q 关键字、space 限定空间）。 */
const input = z.object({
  q: z.string().optional(),
  space: z.string().optional(),
})

export class CommandsListAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.list',
    cli: [['cmd', 'ls'], ['cmd', 'list']],
    http: ['GET', '/api/commands'],
    summary: '列命令目录（面板面：space 限定空间，q 关键字过滤；CLI 面：jc cmd ls [space]）',
    optionalArgs: ['space'],
    valueFlags: ['q'],
    input,
    render: (d: { items: Record<string, unknown>[] }) => {
      const items = d.items
      console.log(`${items.length} 条命令`)
      for (const it of items) {
        const tags = Array.isArray(it.tags) && it.tags.length ? ` #${(it.tags as unknown[]).join(' #')}` : ''
        console.log(
          `  ${String(it.space).padEnd(10)} ${String(it.alias).padEnd(16)} ${String(it.type).padEnd(7)} ${String(it.desc ?? '')}${tags}`,
        )
      }
    },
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
