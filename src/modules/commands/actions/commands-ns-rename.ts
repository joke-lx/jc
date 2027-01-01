// src/modules/commands/actions/commands-ns-rename.ts
// `commands.ns-rename` —— `jc ns rename <old> <new>` 与 POST /api/namespaces/rename
// 同一条 action（面板空间管理用）；ON UPDATE CASCADE 同步命令（service 层）。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import type { NamespaceRow } from '../infra/repo.js'

/** commands.ns-rename 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({
  oldId: z.string().min(1, '旧空间 id 不能为空'),
  newId: z.string().min(1, '新空间 id 不能为空'),
})

export class NsRenameAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.ns-rename',
    cli: ['ns', 'rename'],
    http: ['POST', '/api/namespaces/rename'],
    summary: '空间改名（ON UPDATE CASCADE 同步命令）',
    args: ['oldId', 'newId'],
    input,
    render: (d: { oldId: string; row: NamespaceRow }) => console.log(`已改名 ${d.oldId} → ${d.row.id}`),
    respond: (d: { oldId: string; row: NamespaceRow; rows: NamespaceRow[] }) => ({ ok: true, item: d.row, items: d.rows }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ oldId: string; row: NamespaceRow; rows: NamespaceRow[] }> {
    const { openServices } = await import('../service.js')
    const { ns } = openServices()
    const row = ns.rename(ctx.oldId, ctx.newId)
    return { oldId: ctx.oldId, row, rows: ns.list() }
  }
}
