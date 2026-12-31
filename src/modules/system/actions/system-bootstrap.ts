// src/modules/system/actions/system-bootstrap.ts
// `system.bootstrap` —— GET /api/bootstrap 认领签名（对齐 nx-kv /api/bootstrap 的 data.app 形状）：
// dev 启动器（scripts/dev.mjs）据此判断端口上是否已跑着本项目的面板，并用 data.app.build
// （构建指纹）判断那个面板跑的是不是**当前源码**。
import { z } from 'zod'
import { action } from '../../../runtime/action-decorator.js'
import { ActionBase } from '../../../runtime/action-base.js'
import type { ActionInput } from '../../../runtime/action-base.js'
import { systemService } from '../service.js'

/** system.bootstrap 的入参契约（无入参）。 */
const input = z.object({})

export class SystemBootstrapAction extends ActionBase<typeof input> {
  @action({
    id: 'system.bootstrap',
    cli: [],
    http: ['GET', '/api/bootstrap'],
    summary: '面板认领签名（data.app = { name, version, build, reused }，dev 启动器端口归属判定）',
    input,
    respond: (d: { app: { name: string; version: string; build: string; reused: boolean }; store: string }) => ({ ok: true, data: d }),
  })
  override async run(_ctx: ActionInput<this['_input']>): Promise<{ app: { name: string; version: string; build: string; reused: boolean }; store: string }> {
    return systemService().bootstrap()
  }
}
