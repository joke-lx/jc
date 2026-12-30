// src/runtime/action-cli.ts
// CLI 侧的 action 执行器（对齐 nx-kv src/runtime/action-cli.ts 的 action 通道）：
// argv → 匹配 action 的 cli 路径 → 位置参数/旗标映射 → zod 校验 → run → render。
// 布线归一与校验复用 api.ts 的 runAction——CLI 与 HTTP 同一执行入口，契约只有一份。
//
// #13 补的 CLI 表达能力（面板 CRUD 的 CLI 同源面）：
//   - 必填位置参（args）、可选位置参（optionalArgs）、变长位置参（名字以 ... 结尾）；
//   - 布尔旗标（flags，`--force`）与带值旗标（valueFlags，`--target "x"` / `--target=x`）；
//   - `--` 之后的 token 原样透传给被调命令（`jc cmd run dev foo -- --host`）。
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
  const opt = (action.optionalArgs ?? []).map(a => `[${a}]`)
  const flg = (action.flags ?? []).map(f => `[--${f}]`)
  const vflg = (action.valueFlags ?? []).map(f => `[--${f} <值>]`)
  return `用法: jc ${[...path, ...pos, ...opt, ...flg, ...vflg].join(' ')}`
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

/** 旗标名归一：kebab-case → camelCase（--fail-policy → failPolicy）。 */
function camelize(name: string): string {
  return name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())
}

/** `--x=1/true/0/false` 的布尔归一（其余按字符串原样）。 */
function boolish(value: string): boolean | string {
  if (value === '1' || value === 'true') return true
  if (value === '0' || value === 'false') return false
  return value
}

/** 位置参按声明顺序落位；名字以 ... 结尾 = 变长（收集剩余全部）。 */
function assignPositional(raw: Record<string, unknown>, specs: readonly string[], positional: string[]): number {
  let i = 0
  for (const spec of specs) {
    const variadic = spec.endsWith('...')
    const name = variadic ? spec.slice(0, -3) : spec
    if (variadic) {
      raw[name] = positional.slice(i)
      i = positional.length
      continue
    }
    if (i < positional.length) raw[name] = positional[i++]!
  }
  return i
}

/**
 * 执行一段已匹配的 argv（runAction 负责归一 + zod 校验，render 负责 CLI 人读输出）。
 * 错误按 StoreError code 映射退出码（EXIT_CODE），与 TOML 命令的 exit 契约一致。
 */
export async function runActionCliHit(hit: { action: BoundAction; path: string[]; rest: string[] }): Promise<void> {
  const { action, path, rest } = hit
  const raw: Record<string, unknown> = {}

  // `--` 之后原样透传（给被调命令的参数）。
  const sep = rest.indexOf('--')
  const head = sep === -1 ? rest : rest.slice(0, sep)
  const tail = sep === -1 ? [] : rest.slice(sep + 1)

  const flagNames = action.flags ?? []
  const valueFlags = action.valueFlags ?? []
  const positional: string[] = []

  for (let i = 0; i < head.length; i++) {
    const token = head[i]!
    if (!token.startsWith('--')) {
      positional.push(token)
      continue
    }
    const eq = token.indexOf('=')
    const rawName = eq === -1 ? token.slice(2) : token.slice(2, eq)
    const name = camelize(rawName)
    if (flagNames.includes(name)) {
      raw[name] = eq === -1 ? true : boolish(token.slice(eq + 1))
      continue
    }
    if (valueFlags.includes(name)) {
      let value: string
      if (eq !== -1) {
        value = token.slice(eq + 1)
      } else {
        const next = head[i + 1]
        if (next === undefined || next.startsWith('--')) {
          throw new StoreError('INVALID_INPUT', `旗标 --${rawName} 缺值（${usageOf(action, path)}）`)
        }
        value = next
        i++
      }
      // 同名重复 → 聚成数组（--tags a --tags b）。
      if (name in raw) {
        const prev = raw[name]
        raw[name] = Array.isArray(prev) ? [...prev, value] : [prev as string, value]
      } else {
        raw[name] = value
      }
      continue
    }
    throw new StoreError('INVALID_INPUT', `未知旗标: ${token}（${usageOf(action, path)}）`)
  }

  const required = action.args ?? []
  const optional = action.optionalArgs ?? []
  const consumed = assignPositional(raw, [...required, ...optional], [...positional, ...tail])
  for (const spec of required) {
    const name = spec.endsWith('...') ? spec.slice(0, -3) : spec
    if (raw[name] === undefined) {
      throw new StoreError('INVALID_INPUT', usageOf(action, path))
    }
  }
  if (consumed < positional.length + tail.length) {
    throw new StoreError('INVALID_INPUT', usageOf(action, path))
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
