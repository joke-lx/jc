// src/modules/commands/actions/commands-ns-remove.ts
// `commands.ns-remove` —— `jc ns rm <id> [--force]` 与 DELETE /api/namespaces 同一条 action。
// 有命令默认拒绝（service 层 BLOCKED）；`--force` / `?force=1` 两种面共用同一布尔契约。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import type { NamespaceRow } from '../infra/repo.js'

/** commands.ns-remove 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  id: z.string().min(1, '空间 id 不能为空'),
  force: z.boolean().optional(),
})

export class NsRemoveAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.ns-remove',
    cli: ['ns', 'rm'],
    http: ['DELETE', '/api/namespaces'],
    summary: '删除用户空间（有命令默认拒绝，--force 强制）',
    args: ['id'],
    flags: ['force'],
    input,
    render: (d: { id: string }) => console.log(`已删空间 ${d.id}`),
    respond: (d: { rows: NamespaceRow[] }) => ({ ok: true, items: d.rows }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ id: string; rows: NamespaceRow[] }> {
    const { openServices } = await import('../service.js')
    const { ns } = openServices()
    ns.remove(ctx.id, { force: ctx.force === true })
    return { id: ctx.id, rows: ns.list() }
  }
}
