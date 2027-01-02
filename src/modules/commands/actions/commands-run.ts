// src/modules/commands/actions/commands-run.ts
// `commands.run` —— POST /api/commands/run **与** `jc cmd run`（CLI 面）同一条 action。
// 解析梯子（精确 → 别名 → 唯一前缀）在 service 层；未命中 NOT_FOUND → 404、歧义 CONFLICT → 409
// （错误码映射在 api.ts 一处）。CLI 通道走流式执行（stdio 直连），HTTP 面板面走捕获执行。
//
// #23 的面板终端面：入参带 `session: true` 时不再「跑完才返回」，而是把执行挂进会话注册表
// （infra/exec-session.ts）即启即回 runId + streaming 标记；逐行输出与终态由 commands.run-status
// 增量轮询取。不带该标记时（旧调用方/测试）保持原样：命令跑完、RunResult 一次性回传。
// 三种面（CLI stdio / HTTP 捕获 / HTTP 会话）共用 service 的同一执行语义，只是回传方式不同。
import { z } from 'zod'
import { StoreError } from '../../../core/db/errors.js'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput, ActionRunMeta } from '../../../runtime/action-base.js'
import type { RunInfo } from '../infra/exec-session.js'

/** commands.run 的入参契约：space+name 定位（alias 兼容旧字段），args 转发，session 开会话面。 */
const input = z.looseObject({
  space: z.string().optional(),
  name: z.string().optional(),
  alias: z.string().optional(),
  args: z.array(z.string()).optional(),
  session: z.boolean().optional(),
})

export class CommandsRunAction extends ActionBase<typeof input> {
  @action({
    id: 'commands.run',
    cli: ['cmd', 'run'],
    http: ['POST', '/api/commands/run'],
    summary: '运行命令（面板面：解析梯子执行，stdout/stderr 回传；session:true 开会话流式面；CLI 面：jc cmd run <空间> <名字> [参数…]）',
    args: ['space', 'name'],
    optionalArgs: ['args...'],
    flags: ['session'],
    input,
    render: (d: { result: { exit?: number | null; stdout?: string; stderr?: string; error?: string; streaming?: boolean; run?: RunInfo } }) => {
      const r = d.result
      if (r.run) {
        console.log(`会话 ${r.run.id}（${r.run.space}/${r.run.name}）已启动`)
        return
      }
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
    if (ctx.session) {
      // 面板终端面：即启即回，不阻塞 HTTP——逐行输出与终态走 run-status 增量轮询。
      const run = cmd.startRun(space, name, args)
      return { result: { streaming: true, run } }
    }
    const result = await cmd.run(space, name, args)
    return { result }
  }
}
