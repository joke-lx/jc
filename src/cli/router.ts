import { ansi } from './color.js'
import type { Category, Group } from './types.js'
import { claudeGroup } from '../groups/claude/index.js'
import { happyGroup } from '../groups/happy/index.js'
import { wGroup } from '../groups/w/index.js'
import { mgrGroup } from '../groups/mgr/index.js'
import { wsGroup } from '../groups/ws/index.js'
import { getItem } from '../shared/registry/store.js'
import { dispatch } from '../core/dispatch.js'
import type { TOMLCommand } from '../core/types.js'
import { defaultCtx } from './ctx.js'
import {
  getStyledCliName,
  printGroupHelp,
  printCategoryHelp,
  printCommandHelp,
} from './output.js'

interface ParsedArgs {
  group: string
  command: string
  args: string[]
}

export function parseArgs(argv: string[]): ParsedArgs | null {
  if (argv.length === 0) return null
  if (argv.length === 1) return { group: argv[0], command: '', args: [] }
  if (argv.length === 2 && argv[1] === 'l') return { group: argv[0], command: 'l', args: [] }
  return { group: argv[0], command: argv[1], args: argv.slice(2) }
}

const groups: Record<string, Group> = {}

function registerGroup(group: Group): void {
  groups[group.name] = group
  groups[group.alias] = group
}

registerGroup(claudeGroup)
registerGroup(happyGroup)
registerGroup(wGroup)
registerGroup(mgrGroup)
registerGroup(wsGroup)

export interface GroupCommandEntry {
  command: TOMLCommand
  category?: Category
}

export function resolveGroup(nameOrAlias: string): Group | undefined {
  return groups[nameOrAlias]
}

// 保持 printGroupHelp 的顺序：所有 category（文档顺序）在前，direct commands 在后。
export function listGroupCommands(group: Group): GroupCommandEntry[] {
  const categorized = (group.categories ?? []).flatMap(category =>
    category.commands.map(command => ({ command, category })),
  )
  return [...categorized, ...group.commands.map(command => ({ command }))]
}

export function printTopLevelHelp(): void {
  console.log(`${getStyledCliName()} — j 命令套件`)
  console.log()
  for (const [key, g] of Object.entries(groups)) {
    if (key === g.name) {
      console.log(`  ${getStyledCliName()} ${ansi.yellow(g.name.padEnd(14))} ${g.description}`)
    }
  }
  console.log()
  console.log(`用法: ${getStyledCliName()} ${ansi.yellow('<组>')} ${ansi.blue('<命令>')} [参数...]`)
  console.log(`查看组详情: ${getStyledCliName()} ${ansi.yellow('<组>')} l`)
  console.log(`直接执行已注册 alias: ${getStyledCliName()} ${ansi.yellow('<alias>')} [args...]`)
}

// `route` is the public entry called from src/index.ts (line 7):
//   const args = process.argv.slice(2)
//   await route(args)
// It strips nothing (slice is done by the caller), then handles the
// three top-level shortcuts and delegates the rest to `dispatch`.
//
// `routeDispatch` is the internal recursive engine (NOT the core
// dispatch from ../core/dispatch.js — that one dispatches a TOML
// command record). The three "argv = [...] + return route(argv)" call
// sites below used to recurse through the public `route`; that worked
// but reassigned a parameter and conflated the public contract with
// the internal rewrite step. Pulling them into `routeDispatch(argv)`
// makes the data flow explicit: each rewrite produces a new argv that
// loops back into the same engine.
export async function route(argv: string[]): Promise<void> {
  // Top-level help shortcuts: `jc l` and `jc ?` print the same listing as bare `jc`.
  // Group resolution (below) always wins, so `jc m l` etc. are unaffected.
  if (argv.length === 1 && (argv[0] === 'l' || argv[0] === '?' || argv[0] === 'help')) {
    printTopLevelHelp()
    return
  }
  // jc serve —— 常驻面板服务（#2 D6，默认 7878）。
  if (argv[0] === 'serve') {
    const { runServe } = await import('./serve-run.js')
    return runServe(argv.slice(1))
  }
  // jc ns —— 用户空间管理（service 层 DB 面）。
  if (argv[0] === 'ns') {
    const { runNs } = await import('./ns-cmds.js')
    return runNs(argv.slice(1))
  }
  return routeDispatch(argv)
}

// The single recursive dispatch point. `readonly string[]` because
// `argv` is never mutated; rewrites always allocate a fresh array.
async function routeDispatch(argv: readonly string[]): Promise<void> {
  // Shortcut: `jc r <alias> [args...]` is sugar for `jc mgr run <alias> [args...]`.
  if (argv.length >= 2 && argv[0] === 'r') {
    return routeDispatch(["mgr", "run", ...argv.slice(1)])
  }

  const parsed = parseArgs([...argv])
  if (!parsed) {
    printTopLevelHelp()
    return
  }

  const group = groups[parsed.group]
  if (!group) {
    // Group resolution lost — check whether `parsed.group` is actually a registered
    // mgr alias. If so, dispatch as `mgr run <alias> [args...]`. Group name (above)
    // always takes precedence, so this fallback only fires for plain `jc <alias>`.
    if (argv.length >= 1 && getItem(parsed.group.toLowerCase())) {
      return routeDispatch(["mgr", "run", ...argv])
    }
    // DB 用户空间（D8 定稿语法 `jc <space> <cmd>`）：内置组名已在 groups 命中，
    // 这里只兜 namespaces 表里的用户空间。动态 import —— 内置组热路径不付 DB 加载成本。
    // flag 形 token（--help 等）不触发 DB 探测：维持原「未知命令」契约，也不为它建库。
    if (!parsed.group.startsWith('-') && (await dispatchUserSpace([...argv]))) return
    console.error(`错误: 未知命令: ${parsed.group}`)
    process.exit(1)
  }

  if (parsed.command === 'l') {
    printGroupHelp(group)
    return
  }

  if (parsed.command === '' || !parsed.command) {
    // Default handler
    if (group.defaultHandler) {
      await group.defaultHandler(parsed.args)
    } else {
      printGroupHelp(group)
    }
    return
  }

  // Find command in group or categories
  // 全部命令都是 TOML record（builtin.toml），统一走 dispatch（Capability 执行）。
  const allCmds = group.categories
    ? group.categories.flatMap(c => c.commands).concat(group.commands)
    : group.commands
  const cmd = allCmds.find(c => c.name === parsed.command || c.alias?.includes(parsed.command))
  if (cmd) {
    // Check for help flag
    if (parsed.args[0] === '?' || parsed.args[0] === '-h' || parsed.args[0] === '--help') {
      printCommandHelp(cmd, parsed.group)
      return
    }
    // 平台门禁：TOML 用数组 ['win32']；空 = 全平台。dispatch 里也有此门禁（抛 Error），
    // 这里先拦并给 exit 3 + 中文提示（与 class 时代行为一致）。
    if (cmd.platform?.length && !cmd.platform.includes(process.platform)) {
      console.error('错误: 此命令仅支持 Windows')
      process.exit(3)
    }
    await dispatch(cmd, parsed.args, defaultCtx)
    return
  }

  // Maybe it's a category? (w group has categories)
  if (group.categories) {
    const cat = group.categories.find(c => c.name === parsed.command)
    if (cat) {
      printCategoryHelp(cat)
      return
    }
  }

  // Selection-style fallback for mgr group: when the typed "command" is not a known
  // mgr command but is a registered alias, treat the whole argv as `mgr run <rest>`.
  // Only enabled for mgr so other groups keep their strict "未知命令" error contract.
  if (group === mgrGroup && getItem(parsed.command.toLowerCase())) {
    return routeDispatch(["mgr", "run", parsed.command, ...parsed.args])
  }

  console.error(`错误: 未知命令: ${parsed.group} ${parsed.command}`)
  process.exit(1)
}

// DB 用户空间执行（`jc <space> [<cmd> [args...]]`，#5 §2 定稿语法）。
// 解析梯子（精确 → 别名 → 唯一前缀）在 service 层实现；--dry-run 只打印执行计划。
// 返回 false = token 不是用户空间（继续走「未知命令」错误路径）。
async function dispatchUserSpace(argv: string[]): Promise<boolean> {
  const { openServices } = await import('../modules/commands/service.js')
  const { cmd, ns } = openServices()
  const space = ns.get(argv[0]!)
  if (!space) return false

  if (argv.length === 1) {
    // `jc <space>`：列出该空间下命令表（#2 §4.2）。
    const rows = cmd.list(space.id)
    console.log(`空间 ${space.id}（${rows.length} 条${space.builtin === 1 ? '，内置只读' : ''}）`)
    for (const r of rows) {
      const tags = r.tags.length ? ansi.dim(` #${r.tags.join(' #')}`) : ''
      console.log(`  ${r.name.padEnd(14)} ${r.type.padEnd(7)} ${r.desc}${tags}`)
    }
    return true
  }

  const args = argv.slice(2)
  const dryRun = args[0] === '--dry-run'
  const realArgs = dryRun ? args.slice(1) : args
  if (dryRun) {
    const plan = cmd.dryRun(space.id, argv[1]!, realArgs)
    console.log(`[dry-run] jc ${plan.space} ${plan.name}`)
    console.log(`  command: ${plan.commandLine}`)
    console.log(`  cwd:     ${plan.cwd}`)
    console.log(`  timeout: ${plan.timeoutMs}ms`)
    return true
  }
  const code = await cmd.runStreaming(space.id, argv[1]!, realArgs)
  if (code) process.exit(code)
  return true
}

// 供 REPL 缺参重试用：解析 argv，定位到具体命令对象。
// 与 routeDispatch 保持**完全一致**的命令查找表达式（含 r <alias> sugar 重写、
// name/alias 匹配、category flatten），保证 REPL 看到的命令与 route 实际命中同一个。
// 返回 null 的路径（未知组/未知命令/组级命令 l）正好让 REPL 静默跳过——未知命令
// 不该显示 helpText。
export function resolveCommand(argv: readonly string[]): { cmd: TOMLCommand; group: string } | null {
  let a = [...argv]
  if (a.length >= 2 && a[0] === 'r') a = ['mgr', 'run', ...a.slice(1)]
  const parsed = parseArgs(a)
  if (!parsed) return null
  const group = groups[parsed.group]
  if (!group) return null
  if (parsed.command === '' || parsed.command === 'l') return null
  const entry = listGroupCommands(group).find(({ command }) =>
    command.name === parsed.command || command.alias?.includes(parsed.command),
  )
  return entry ? { cmd: entry.command, group: group.name } : null
}
