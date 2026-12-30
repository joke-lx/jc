// src/modules/commands/actions/commands-update.ts
// `commands.update` —— PUT /api/commands。定位键 space+name（alias 兼容旧字段），
// 补丁字段原样透传 service 层窄方法。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { toWire } from '../ui/wire.js'

/** commands.update 的入参契约：定位键必填，补丁字段宽松（归一在 service 层）。 */
const input = z.looseObject({
  space: z.string().optional(),
  name: z.string().optional(),
  alias: z.string().optional(),
})

export class CommandsUpdateAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.update',
    cli: [],
    http: ['PUT', '/api/commands'],
    summary: '改命令（面板面：space+name 定位，其余字段为补丁）',
    input,
    respond: (d: { item: Record<string, unknown>; items: Record<string, unknown>[] }) => ({
      ok: true,
      item: d.item,
      items: d.items,
    }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ item: Record<string, unknown>; items: Record<string, unknown>[] }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const space = String(ctx.space || '')
    const key = String(ctx.name || ctx.alias || '')
    if (!space || !key) {
      throw new StoreError('INVALID_INPUT', '需要 space 与 name')
    }
    const patch: Record<string, unknown> = { ...ctx }
    delete patch.space
    delete patch.name
    delete patch.alias
    const row = cmd.update(space, key, patch)
    return { item: toWire(row), items: cmd.listAll().map(toWire) }
  }
}
