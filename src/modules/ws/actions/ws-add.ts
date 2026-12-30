// src/modules/ws/actions/ws-add.ts
// jc ws add <alias> <path> [--desc <desc>]
// 缺 alias/path：TTY 下逐步问；非 TTY 报错退出。
import { existsSync } from 'fs'
import { resolve } from 'path'
import { error } from '../../../shared/output.js'
import { isInteractive, prompt, NoTTYError } from '../../../shared/registry-prompt.js'
import { addWsItem, getWsItem } from '../ops/workspace-ops.js'
import { WS_ALIAS_RE } from '../types.js'
import type { Capability } from '../../../core/capabilities.js'

interface ParsedArgs {
  alias?: string
  path?: string
  desc: string
}

function parseArgs(args: string[]): ParsedArgs {
  let alias: string | undefined
  let path: string | undefined
  let desc = ''
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--desc' || a === '-d') {
      desc = args[++i] ?? ''
    } else if (!alias) {
      alias = a
    } else if (!path) {
      path = a
    }
  }
  return { alias, path, desc }
}

async function collectInteractive(current: ParsedArgs): Promise<Required<ParsedArgs>> {
  let { alias, path, desc } = current
  if (!alias) {
    while (true) {
      const ans = await prompt('alias? (^[a-z0-9][a-z0-9_-]{0,31}$): ')
      if (WS_ALIAS_RE.test(ans)) { alias = ans.toLowerCase(); break }
      console.log(`非法 alias: ${ans || '(空)'}`)
    }
  }
  if (!path) {
    path = await prompt('path? (工作区绝对路径): ')
  }
  if (!desc) {
    desc = await prompt('desc? (空跳过): ')
  }
  return { alias: alias!, path: path!, desc }
}

async function executeAdd(args: string[]): Promise<void> {
  let parsed = parseArgs(args)
  if (!parsed.alias || !parsed.path) {
    if (!isInteractive()) {
      console.error(error('用法: jc ws add <alias> <path> [--desc <desc>]'))
      console.error(error('提示: 缺少参数且当前为非交互模式。'))
      process.exit(1)
    }
    try {
      parsed = await collectInteractive(parsed)
    } catch (e) {
      if (e instanceof NoTTYError) { console.error(error(e.message)); process.exit(2) }
      throw e
    }
  }

  const { alias, path, desc } = parsed
  if (!alias || !path) {
    console.error(error('用法: jc ws add <alias> <path> [--desc <desc>]'))
    process.exit(1)
  }
  const normalizedAlias = alias.toLowerCase()
  if (!WS_ALIAS_RE.test(normalizedAlias)) {
    console.error(error(`alias 非法: ${alias}`))
    process.exit(1)
  }
  if (getWsItem(normalizedAlias)) {
    console.error(error(`alias 已存在: ${normalizedAlias}`))
    process.exit(2)
  }

  // 路径校验。resolve 让相对路径变绝对；existsSync 确认磁盘可达。
  // 不存在的路径仍允许注册（用户可能提前登记未来目录），但 warn 一下。
  const absPath = resolve(path)
  if (!existsSync(absPath)) {
    console.error(error(`警告: 路径不存在: ${absPath}（仍会注册，但 code 时将失败）`))
  }

  addWsItem({ alias: normalizedAlias, path: absPath, desc, createdAt: new Date().toISOString() })
  console.log(`已注册: ${normalizedAlias} -> ${absPath}`)
}

export const wsAddCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeAdd(args),
}

export async function handler(args: string[]): Promise<void> {
  return wsAddCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}