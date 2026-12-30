// src/modules/commands/actions/commands-run.ts
// `commands.run` —— POST /api/commands/run **与** `jc cmd run`（CLI 面）同一条 action。
// 解析梯子（精确 → 别名 → 唯一前缀）在 service 层；未命中 NOT_FOUND → 404、歧义 CONFLICT → 409
// （错误码映射在 api.ts 一处）。CLI 通道走流式执行（stdio 直连），HTTP 面板面走捕获执行。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput, ActionRunMeta } from '../../../runtime/action-base.js'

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
    cli: ['cmd', 'run'],
    http: ['POST', '/api/commands/run'],
    summary: '运行命令（面板面：解析梯子执行，stdout/stderr 回传；CLI 面：jc cmd run <空间> <名字> [参数…]）',
    args: ['space', 'name'],
    optionalArgs: ['args...'],
    input,
    render: (d: { result: { exit?: number | null; stdout?: string; stderr?: string; error?: string; streaming?: boolean } }) => {
      const r = d.result
      if (r.streaming) {
        console.log(`退出码 ${r.exit ?? 'null'}`)
        return
      }
      if (r.stdout) console.log(r.stdout)
      if (r.stderr) console.error(r.stderr)
      if (r.error) console.error(`错误: ${r.error}`)
    },
    respond: (d: { result: unknown }) => ({ ok: true, result: d.result }),
  })
  override async run(ctx: ActionInput<this['_input']>, meta?: ActionRunMeta): Promise<{ result: unknown }> {
    const { openServices } = await import('../service.js')
    const { cmd } = openServices()
    const space = String(ctx.space || '')
    const name = String(ctx.name || ctx.alias || '')
    if (!space || !name) {
      throw new StoreError('INVALID_INPUT', '需要 space 与 name')
    }
    const args = ctx.args ?? []
    if (meta?.transport === 'cli') {
      // CLI：stdio 直连（长驻服务类命令也能实时看到输出），退出码透传。
      const code = await cmd.runStreaming(space, name, args)
      return { result: { exit: code, streaming: true } }
    }
    const result = await cmd.run(space, name, args)
    return { result }
  }
}
