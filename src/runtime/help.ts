// src/runtime/help.ts
// 帮助文本渲染：顶层 / 组 / 分类 / 单条命令。
// 对齐 nx-kv src/runtime/help.ts（help 只做「把命令表渲染成人看的文字」）。
import { ansi } from '../shared/color.js'
import type { Category, Group } from './types/module.js'
import type { TOMLCommand } from '../core/types.js'
import { getCliNameInfo } from '../shared/config-store.js'
import { cliText, getStyledCliName } from '../shared/output.js'
import { registeredGroups } from './registry.js'

function padEnd(s: string, n: number): string {
  return s + ' '.repeat(Math.max(0, n - s.length))
}

export function printHeader(title: string): void {
  console.log(`===== ${ansi.yellow(title)} =====`)
}

export function printCommands(commands: TOMLCommand[]): void {
  for (const cmd of commands) {
    console.log(
      `  ${getStyledCliName()} ${ansi.yellow(padEnd(cmd.name, 14))} ${cmd.description}`
    )
  }
}

export function printCommandHelp(cmd: TOMLCommand, group: string, category?: string): void {
  const tag = category ? `  [${category}]` : ''
  console.log(`${ansi.yellow(`[${getCliNameInfo().name} ${group} ${cmd.name}]`)} ${cmd.description} ${ansi.blue(tag)}`)
  console.log()
  if (cmd.helpText) {
    console.log(`  ${cliText(cmd.helpText)}`)
    console.log()
  }
  if (cmd.examples && cmd.examples.length > 0) {
    console.log(`  ${ansi.red('示例')}:`)
    for (const ex of cmd.examples) {
      console.log(`    ${cliText(ex)}`)
    }
    console.log()
  }
  if (cmd.related && cmd.related.length > 0) {
    console.log(`  ${ansi.red('相关')}: ${cmd.related.map(cliText).join(' / ')}`)
  }
}

export function printGroupHelp(group: Group): void {
  console.log() // blank line before header for readability
  printHeader(group.name)
  console.log(`  ${group.description}`)
  console.log()
  // Print commands directly on the group
  printCommands(group.commands)
  // Print categories if any
  if (group.categories) {
    for (const cat of group.categories) {
      console.log() // blank line before category
      console.log(`  ${ansi.blue(`[${cat.name}]`)} — ${cat.description}`)
      printCommands(cat.commands)
    }
  }
  console.log()
  console.log(`用法: ${getStyledCliName()} ${ansi.yellow(group.name)} ${ansi.blue('<命令>')} [参数...]`)
}

export function printCategoryHelp(cat: Category): void {
  console.log()
  printHeader(cat.name)
  console.log(`  ${cat.description}`)
  console.log()
  printCommands(cat.commands)
  console.log()
}

export function printTopLevelHelp(): void {
  console.log(`${getStyledCliName()} — j 命令套件`)
  console.log()
  for (const g of registeredGroups()) {
    console.log(`  ${getStyledCliName()} ${ansi.yellow(g.name.padEnd(14))} ${g.description}`)
  }
  console.log()
  console.log(`用法: ${getStyledCliName()} ${ansi.yellow('<组>')} ${ansi.blue('<命令>')} [参数...]`)
  console.log(`查看组详情: ${getStyledCliName()} ${ansi.yellow('<组>')} l`)
  console.log(`直接执行已注册 alias: ${getStyledCliName()} ${ansi.yellow('<alias>')} [args...]`)
}

/**
 * 某个 action 组（如 `jc cmd`）的子命令清单。裸打组名时用它代替「未知命令」。
 * 返回 false = 没有这个 action 组（调用方继续走其它分支）。
 */
export async function printActionGroupHelp(head: string): Promise<boolean> {
  const { allActions } = await import('./action-registry.js')
  const { cliPathsOf } = await import('./action-cli.js')
  const rows: Array<{ path: string[]; summary?: string }> = []
  for (const action of await allActions()) {
    for (const path of cliPathsOf(action.cli)) {
      if (path.length > 0 && path[0] === head) rows.push({ path, summary: action.summary })
    }
  }
  if (rows.length === 0) return false
  console.log()
  printHeader(head)
  for (const row of rows) {
    console.log(`  ${getStyledCliName()} ${ansi.yellow(row.path.join(' ').padEnd(20))} ${row.summary ?? ''}`)
  }
  console.log()
  return true
}

/**
 * action 派生的 CLI 命令清单（#13）：面板与 CLI 同源的那一面在这里显形。
 * 之前 `jc l` 只列 TOML 组，主人看不到 command/namespace 这套新命令面。
 */
export async function printActionHelp(): Promise<void> {
  const { allActions } = await import('./action-registry.js')
  const { cliPathsOf } = await import('./action-cli.js')
  const groups = new Map<string, Array<{ path: string[]; summary?: string }>>()
  for (const action of await allActions()) {
    for (const path of cliPathsOf(action.cli)) {
      if (path.length === 0) continue
      const head = path[0]!
      const list = groups.get(head) ?? []
      list.push({ path, summary: action.summary })
      groups.set(head, list)
    }
  }
  if (groups.size === 0) return
  const name = getCliNameInfo().name
  console.log()
  console.log(`  -- ${ansi.blue('action 派生的命令面')}（与面板同源：同一 service、同一份数据）--`)
  for (const [head, list] of groups) {
    console.log(`  ${ansi.red(name)} ${ansi.yellow(head)}`)
    for (const item of list) {
      console.log(`    ${ansi.red(name)} ${ansi.yellow(item.path.join(' ').padEnd(20))} ${item.summary ?? ''}`)
    }
  }
}
