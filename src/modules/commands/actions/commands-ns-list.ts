// src/modules/commands/actions/commands-ns-list.ts
// `commands.ns-list` —— `jc ns` / `jc ns list` 与 GET /api/namespaces 同一条 action：
// 声明（cli/http）+ 契约（zod）+ 实现同文件；业务在 service 层（三态同构）。
import { z } from 'zod'
import { ansi } from '../../../shared/color.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import type { NamespaceRow } from '../infra/repo.js'

/** commands.ns-list 的入参契约（CLI 与 HTTP 共用同一份）。 */
const input = z.object({})

export class NsListAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.ns-list',
    // 裸 `jc ns` 与 `jc ns list` 是同一条命令（别名路径）
    cli: [['ns', 'list'], ['ns']],
    http: ['GET', '/api/namespaces'],
    summary: '列出全部空间（内置在前，含命令计数）',
    input,
    render: (d: { rows: NamespaceRow[] }) => {
      const rows = d.rows
      console.log(`${rows.length} 个空间（内置 ${rows.filter(r => r.builtin === 1).length}）`)
      for (const r of rows) {
        const tag = r.builtin === 1 ? ansi.dim('builtin') : ''
        console.log(`  ${r.id.padEnd(14)} ${String(r.count).padStart(4)}  ${tag}`.trimEnd())
      }
    },
    respond: (d: { rows: NamespaceRow[] }) => ({ ok: true, items: d.rows }),
  })
  override async run(_ctx: ActionInput<this['_input']>): Promise<{ rows: NamespaceRow[] }> {
    const { openServices } = await import('../service.js')
    const { ns } = openServices()
    return { rows: ns.list() }
  }
}
