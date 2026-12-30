// src/modules/system/actions/system-ping.ts
// `system.ping` —— GET /api/ping（与 /api/health 同形，legacy 契约保持两条路径）。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { systemService } from '../service.js'

/** system.ping 的入参契约（无入参）。 */
const input = z.object({})

export class SystemPingAction extends ActionBase<typeof input> {
  @action({
    id: 'system.ping',
    cli: [],
    http: ['GET', '/api/ping'],
    summary: '面板探活（与 /api/health 同形）',
    input,
    respond: (d: Record<string, unknown>) => ({ ok: true, ...d }),
  })
  override async run(_ctx: ActionInput<this['_input']>): Promise<Record<string, unknown>> {
    return systemService().health() as unknown as Record<string, unknown>
  }
}
