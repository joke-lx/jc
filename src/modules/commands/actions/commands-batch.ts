// src/modules/commands/actions/commands-batch.ts
// `commands.batch` —— POST /api/commands/batch。op=add|delete 两态，items 为面板行/定位键数组。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { fromWire, toWire } from '../ui/wire.js'

/** commands.batch 的入参契约：op 必填（add|delete），items 宽松行数组。 */
const input = z.object({
  op: z.enum(['add', 'delete']),
  items: z.array(z.record(z.string(), z.unknown())).optional(),
})

export class CommandsBatchAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.batch',
    cli: [],
    http: ['POST', '/api/commands/batch'],
    summary: '命令批量增删（面板面：op=add|delete）',
    input,
    respond: (d: { body: Record<string, unknown> }) => d.body,
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ body: Record<string, unknown> }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const items = (ctx.items ?? []) as Array<Record<string, unknown>>

    if (ctx.op === 'delete') {
      const groups = new Map<string, string[]>()
      for (const it of items) {
        const s = String(it.space || '')
        const n = String(it.name || it.alias || '')
        if (!s || !n) continue
        groups.set(s, [...(groups.get(s) ?? []), n])
      }
      let removed = 0
      for (const [s, names] of groups) removed += cmd.remove(s, names)
      return { body: { ok: true, removed, items: cmd.listAll().map(toWire) } }
    }

    // op === 'add'
    const added: string[] = []
    for (const raw of items) {
      const row = cmd.create(fromWire(raw))
      added.push(`${row.namespace_id}/${row.name}`)
    }
    return { body: { ok: true, added, items: cmd.listAll().map(toWire) } }
  }
}
