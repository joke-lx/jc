// src/modules/ws/actions/ws-edit.ts
// jc ws edit <alias> [--path <newpath>] [--desc <newdesc>]
// 至少传一个 --path 或 --desc；TTY 下缺 alias 走 prompt。
import { existsSync } from 'fs'
import { resolve } from 'path'
import { error } from '../../../shared/output.js'
import { isInteractive, prompt, NoTTYError } from '../../../shared/registry-prompt.js'
import { editWsItem, getWsItem, listWsItems } from '../ops/workspace-ops.js'
import type { Capability } from '../../../core/capabilities.js'

interface ParsedArgs {
  alias?: string
  path?: string
  desc?: string
}

function parseArgs(args: string[]): ParsedArgs {
  let alias: string | undefined
  let path: string | undefined
  let desc: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--path' || a === '-p') { path = args[++i] }
    else if (a === '--desc' || a === '-d') { desc = args[++i] }
    else if (!alias) { alias = a }
  }
  return { alias, path, desc }
}

async function collectAliasInteractive(): Promise<string> {
  const items = listWsItems()
  if (items.length === 0) {
    console.error(error('工作区表为空'))
    process.exit(2)
  }
  console.log('已注册 alias:')
  for (const it of items) console.log(`  ${it.alias}  -> ${it.path}`)
  return await prompt('输入要编辑的 alias: ')
}

async function executeEdit(args: string[]): Promise<void> {
  let parsed = parseArgs(args)
  if (!parsed.alias) {
    if (!isInteractive()) {
      console.error(error('用法: jc ws edit <alias> [--path <newpath>] [--desc <newdesc>]'))
      console.error(error('提示: 缺 alias 且当前为非交互模式。'))
      process.exit(1)
    }
    try {
      parsed.alias = await collectAliasInteractive()
    } catch (e) {
      if (e instanceof NoTTYError) { console.error(error(e.message)); process.exit(2) }
      throw e
    }
  }

  if (!parsed.path && parsed.desc === undefined) {
    console.error(error('至少需要 --path 或 --desc 之一'))
    process.exit(1)
  }

  const alias = parsed.alias.toLowerCase()
  const item = getWsItem(alias)
  if (!item) { console.error(error(`未找到 alias: ${alias}`)); process.exit(2) }

  let newPath = item.path
  if (parsed.path) {
    newPath = resolve(parsed.path)
    if (!existsSync(newPath)) {
      console.error(error(`警告: 新路径不存在: ${newPath}（仍会更新）`))
    }
  }
  let newDesc = item.desc
  if (parsed.desc !== undefined) newDesc = parsed.desc

  editWsItem(alias, { path: newPath, desc: newDesc })
  console.log(`已更新: ${alias} -> ${newPath}`)
}

export const wsEditCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeEdit(args),
}

export async function handler(args: string[]): Promise<void> {
  return wsEditCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}