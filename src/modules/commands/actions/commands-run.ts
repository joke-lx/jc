// src/modules/commands/actions/commands-run.ts
// `commands.run` —— POST /api/commands/run。解析梯子（精确 → 别名 → 唯一前缀）在 service 层；
// 未命中 NOT_FOUND → 404、歧义 CONFLICT → 409（错误码映射在 api.ts 一处）。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'

/** commands.run 的入参契约：space+name 定位（alias 兼容旧字段），args 转发。 */
const input = z.looseObject({
  space: z.string().optional(),
  name: z.string().optional(),
  alias: z.string().optional(),
  args: z.array(z.string()).optional(),
})

export class CommandsRunAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.run',
    cli: [],
    http: ['POST', '/api/commands/run'],
    summary: '运行命令（面板面：解析梯子执行，stdout/stderr 回传）',
    input,
    respond: (d: { result: unknown }) => ({ ok: true, result: d.result }),
  })
  override async run(ctx: ActionInput<this['_input']>): Promise<{ result: unknown }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const space = String(ctx.space || '')
    const name = String(ctx.name || ctx.alias || '')
    if (!space || !name) {
      throw new StoreError('INVALID_INPUT', '需要 space 与 name')
    }
    const result = await cmd.run(space, name, ctx.args ?? [])
    return { result }
  }
}
