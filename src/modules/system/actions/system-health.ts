// src/modules/system/actions/system-health.ts
// `system.health` —— GET /api/health（纯 HTTP 面：cli 显式 []，http 声明派生路由）。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { systemService } from '../service.js'

/** system.health 的入参契约（无入参）。 */
const input = z.object({})

export class SystemHealthAction extends ActionBase<typeof input> {
  @action({
    id: 'system.health',
    cli: [],
    http: ['GET', '/api/health'],
    summary: '面板健康面（app/store/namespaces）',
    input,
    respond: (d: Record<string, unknown>) => ({ ok: true, ...d }),
  })
  override async run(_ctx: ActionInput<this['_input']>): Promise<Record<string, unknown>> {
    return systemService().health() as unknown as Record<string, unknown>
  }
}
