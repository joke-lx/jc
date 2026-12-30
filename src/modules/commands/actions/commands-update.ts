// src/modules/commands/actions/commands-update.ts
// `commands.update` —— PUT /api/commands **与** `jc cmd up`（CLI 面）同一条 action。
// 定位键 space+name（alias 兼容旧字段），补丁字段经 toPatch 归一（面板字段名 → service 补丁）。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { toPatch, toWire } from '../ui/wire.js'

/** commands.update 的入参契约：定位键必填，补丁字段宽松（归一在 wire 层）。 */
const input = z.looseObject({
  space: z.string().optional(),
  name: z.string().optional(),
  alias: z.string().optional(),
})

export class CommandsUpdateAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.update',
    cli: ['cmd', 'up'],
    http: ['PUT', '/api/commands'],
    summary: '改命令（面板面：space+name 定位，其余字段为补丁；CLI 面：jc cmd up <空间> <名字> [字段旗标]）',
    args: ['space', 'name'],
    valueFlags: ['target', 'type', 'desc', 'tags', 'strategy', 'failPolicy', 'cwd', 'timeoutMs'],
    input,
    render: (d: { item: Record<string, unknown> }) => {
      console.log(`已改 ${String(d.item.space)}/${String(d.item.alias)}`)
    },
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
    const patch = toPatch(ctx as Record<string, unknown>)
    if (Object.keys(patch).length === 0) {
      throw new StoreError('INVALID_INPUT', '没有要改的字段（--target / --desc / --type / --tags / --strategy / --failPolicy / --cwd）')
    }
    const row = cmd.update(space, key, patch)
    return { item: toWire(row), items: cmd.listAll().map(toWire) }
  }
}
