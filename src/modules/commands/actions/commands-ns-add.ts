// src/modules/commands/actions/commands-ns-add.ts
// `commands.ns-add` —— `jc ns add <id>` 与 POST /api/namespaces 同一条 action。
// 保留字校验在 service 层；实现只做「声明 + 调 service」。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import type { NamespaceRow } from '../infra/repo.js'

/** commands.ns-add 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({ id: z.string().min(1, '空间 id 不能为空') })

export class NsAddAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.ns-add',
    cli: ['ns', 'add'],
    http: ['POST', '/api/namespaces'],
    summary: '新建用户空间（保留字校验）',
    args: ['id'],
    input,
    render: (d: { row: NamespaceRow }) => console.log(`已建空间 ${d.row.id}`),
    respond: (d: { row: NamespaceRow; rows: NamespaceRow[] }) => ({ ok: true, item: d.row, items: d.rows }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ row: NamespaceRow; rows: NamespaceRow[] }> {
    const { openServices } = await import('../service.js')
    const { ns } = openServices()
    const row = ns.create({ id: ctx.id })
    return { row, rows: ns.list() }
  }
}
