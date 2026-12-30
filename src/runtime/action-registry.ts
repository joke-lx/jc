// src/runtime/action-registry.ts
// 全量 action 注册表（对齐 nx-kv runtime/registry.ts 的 actions 聚合职责）：
// 把各模块 index.ts 装配出的 BoundAction 数组汇成一张表，ApiRouter 与 CLI 都从这里拿。
//
// 懒加载：commands 域的 index.ts 被动态 import（内置组热路径不付 DB/TOML 加载成本，
// #2 §7.2 M4 口径）。进程内缓存一份——action 实例是无状态薄壳，缓存安全。
import type { BoundAction } from './action-decorator.js'

let cached: BoundAction[] | null = null

/** 全部模块的 action（当前：commands 域 + system 域；TOML 声明式组不走此表）。 */
export async function allActions(): Promise<BoundAction[]> {
  if (cached) return cached
  const { commandsActions } = await import('../modules/commands/index.js')
  const { systemActions } = await import('../modules/system/index.js')
  cached = [...commandsActions, ...systemActions]
  return cached
}

/** 测试 / 热重载用：清缓存（下次 allActions 重新装配）。 */
export function resetActionRegistry(): void {
  cached = null
}
