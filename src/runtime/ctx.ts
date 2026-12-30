// src/runtime/ctx.ts
// dispatch 的默认上下文。独立模块避免 router → groups → router 循环依赖：
// router.ts import groups，groups（defaultHandler）import ctx.ts，ctx.ts 不依赖任何 group。
import { confirm } from '../shared/registry-confirm.js'
import type { Ctx } from '../core/types.js'

// dispatch 的默认上下文：CLI 直接执行时用。
// dryRun：当前 CLI 无 --dry-run 全局开关，恒 false（未来可加）。
// confirm：复用 registry 的 y-only 确认 helper（非 TTY 抛 NoTTYError）。
// audit：当前无审计后端，空实现。
export const defaultCtx: Ctx = {
  dryRun: false,
  confirm: (msg: string) => confirm(msg),
  audit: () => {},
}
