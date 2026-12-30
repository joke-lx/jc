// src/runtime/action-cli.ts
// CLI 侧的 action 执行器（对齐 nx-kv src/runtime/cli.ts 的 action 通道）：
// argv → 匹配 action 的 cli 路径 → 位置参数/旗标映射 → zod 校验 → run → render。
// 布线归一与校验复用 api.ts 的 runAction——CLI 与 HTTP 同一执行入口，契约只有一份。
import { EXIT_CODE, isStoreError, StoreError } from '../core/db/errors.js'
import type { BoundAction, CliPaths } from './action-decorator.js'
import { runAction } from './api.js'

/** CliPaths 归一：单路径与多路径别名都展开成 string[][]。 */
export function cliPathsOf(cli: CliPaths): string[][] {
  if (cli.length === 0) return []
  if (typeof cli[0] === 'string') return [cli as string[]]
  return (cli as readonly string[][]).map(p => [...p])
}

/** 用法串（与 legacy 手写解析时代的提示同形：`用法: jc ns add <id>`）。 */
export function usageOf(action: BoundAction, path: string[]): string {
  const pos = (action.args ?? []).map(a => `<${a}>`)
  const flg = (action.flags ?? []).map(f => `[--${f}]`)
  return `用法: jc ${[...path, ...pos, ...flg].join(' ')}`
}

/**
 * 在 actions 里匹配 argv 前缀命中的 cli 路径（最长路径优先）。
 * 返回 null = 没有任何 action 认领这段 argv（调用方走其它路由分支）。
 */
export function matchActionCli(
  actions: readonly BoundAction[],
  argv: readonly string[],
): { action: BoundAction; path: string[]; rest: string[] } | null {
  let best: { action: BoundAction; path: string[]; rest: string[] } | null = null
  for (const action of actions) {
    for (const path of cliPathsOf(action.cli)) {
      if (path.length === 0 || path.length > argv.length) continue
      if (!path.every((seg, i) => seg === argv[i])) continue
      if (!best || path.length > best.path.length) {
        best = { action, path, rest: argv.slice(path.length) }
      }
    }
  }
  return best
}

/**
 * 执行一段已匹配的 argv（runAction 负责归一 + zod 校验，render 负责 CLI 人读输出）。
 * 错误按 StoreError code 映射退出码（EXIT_CODE），与 TOML 命令的 exit 契约一致。
 */
export async function runActionCliHit(hit: { action: BoundAction; path: string[]; rest: string[] }): Promise<void> {
  const { action, path, rest } = hit
  // 位置参数 / 布尔旗标（legacy 语义：--x 不占位置；布尔旗标出现即 true）
  const positional = rest.filter(a => !a.startsWith('--'))
  const flagNames = action.flags ?? []
  const raw: Record<string, unknown> = {}
  const names = action.args ?? []
  if (positional.length < names.length) {
    throw new StoreError('INVALID_INPUT', usageOf(action, path))
  }
  names.forEach((name, i) => {
    raw[name] = positional[i]
  })
  if (positional.length > names.length) {
    throw new StoreError('INVALID_INPUT', usageOf(action, path))
  }
  for (const token of rest.filter(a => a.startsWith('--'))) {
    const name = token.replace(/^-+/, '')
    if (!flagNames.includes(name)) {
      throw new StoreError('INVALID_INPUT', `未知旗标: ${token}（${usageOf(action, path)}）`)
    }
    raw[name] = true
  }
  const result = await runAction(action, raw, 'cli')
  action.render?.(result)
}

/**
 * argv → action 的 CLI 全流程。命中并执行（或抛错）返回 true；没有 action 认领返回 false。
 */
export async function runActionCli(actions: readonly BoundAction[], argv: readonly string[]): Promise<boolean> {
  const hit = matchActionCli(actions, argv)
  if (!hit) return false
  try {
    await runActionCliHit(hit)
  } catch (e) {
    const code = isStoreError(e) ? EXIT_CODE[e.code] ?? 1 : 1
    console.error(`错误: ${(e as Error).message}`)
    process.exit(code)
  }
  return true
}
