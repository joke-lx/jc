// src/runtime/repl.ts
// 交互式 Shell：TTY 下裸 `jc`（无参）进入。连续执行任意命令，缺参时重试向导。
import { ansi } from '../shared/color.js'
import { prompt, _cancelPrompt, isEof, isInteractive, CANCEL_SENTINEL } from '../shared/registry-prompt.js'
import { route, resolveCommand } from './cli.js'
import { parseArgs } from './args.js'
import { resolveGroup, listGroupCommands, type GroupCommandEntry } from './registry.js'
import { printCommandHelp } from './help.js'
import { getCliNameInfo } from '../shared/config-store.js'
import { CliExitError } from './errors.js'
import { selectGroupCommand, selectRegistryAlias, selectChoice } from './selector/index.js'
import { listItems } from '../modules/mgr/infra/registry-store.js'
import { tokenize } from './args.js'
import type { RegistryItem } from '../shared/registry-types.js'
import type { ArgChoice, TOMLCommand } from '../core/types.js'

export interface ReplDependencies {
  selectGroupCommand: (title: string, entries: GroupCommandEntry[]) => Promise<GroupCommandEntry | undefined>
  selectRegistryAlias: (title: string, items: RegistryItem[]) => Promise<RegistryItem | undefined>
  listItems: () => RegistryItem[]
  selectChoice: (title: string, choices: { label: string; value: ArgChoice }[]) => Promise<ArgChoice | undefined>
  prompt: (question: string) => Promise<string>
  route: (argv: string[]) => Promise<void>
  printCommandHelp: (cmd: TOMLCommand, group: string, category?: string) => void
}

const defaultDeps: ReplDependencies = { selectGroupCommand, selectRegistryAlias, listItems, selectChoice, prompt, route, printCommandHelp }

export async function executeReplTokens(tokens: string[], deps: ReplDependencies = defaultDeps): Promise<void> {
  if (tokens[0] === getCliNameInfo().name) tokens = tokens.slice(1)
  if (tokens.length === 0) return

  const parsed = parseArgs(tokens)
  if (parsed?.command === 'l') {
    const group = resolveGroup(parsed.group)
    if (group && isInteractive()) {
      const picked = await deps.selectGroupCommand(`${group.name} 命令`, listGroupCommands(group))
      if (!picked) return
      deps.printCommandHelp(picked.command, group.name, picked.category?.name)

      // 引用已注册 alias 的命令：先用 alias 选择器选一个，注入为 args[0]
      if (picked.command.registryAliasRequired) {
        const items = deps.listItems()
        if (items.length === 0) {
          console.error(ansi.red('❌ 注册表为空；先用 {cli} mgr add 注册'.replace('{cli}', getCliNameInfo().name)))
          return
        }
        const aliasItem = await deps.selectRegistryAlias('已注册 alias', items)
        if (!aliasItem) return
        const rawArgs = await deps.prompt('附加参数（可选，直接回车=仅 alias）: ')
        if (rawArgs === CANCEL_SENTINEL) return
        const args = tokenize(rawArgs)
        await executeReplTokens([group.name, picked.command.name, aliasItem.alias, ...args], deps)
        return
      }

      // 离散子选项（如 mgr config 的 path / init）：上下箭头选择器选一个，注入 argv 首位。
      // 后续参数（init 的 --dir）交给 handler 现有的缺参交互；
      // 选项自带 argPrompt（如 cname set 的新名字）则先问再拼进 argv。
      if (picked.command.argChoices?.length) {
        const choice = await deps.selectChoice(
          `请选择 ${picked.command.name} 的操作:`,
          picked.command.argChoices.map(c => ({ label: c.label, value: c })),
        )
        if (!choice) return
        const argv = [group.name, picked.command.name, choice.value]
        if (choice.argPrompt) {
          const raw = await deps.prompt(choice.argPrompt)
          if (raw === CANCEL_SENTINEL) return
          argv.push(...tokenize(raw))
        }
        await executeReplTokens(argv, deps)
        return
      }

      const rawArgs = await deps.prompt('参数（可选，直接回车=无参数）: ')
      if (rawArgs === CANCEL_SENTINEL) return
      const args = tokenize(rawArgs)
      await executeReplTokens([group.name, picked.command.name, ...args], deps)
      return
    }
  }

  try {
    await deps.route(tokens)
  } catch (err) {
    if (err instanceof CliExitError) {
      if (err.code === 1) {
        const r = resolveCommand(tokens)
        if (r) { console.log(); deps.printCommandHelp(r.cmd, r.group) }
      }
      return
    }
    console.error(ansi.red('❌'), (err as Error).message)
  }
}

export async function runRepl(): Promise<void> {
  if (!isInteractive()) { console.error('REPL 需要 TTY'); return }
  const cliName = getCliNameInfo().name
  const origExit = process.exit
  ;(process as any).exit = ((code?: number): never => { throw new CliExitError(code ?? 1) }) as typeof process.exit
  const onSigint = () => { console.log(); _cancelPrompt() }
  process.on('SIGINT', onSigint)
  try {
    console.log(`${cliName} 交互模式（输入 help 查看帮助 / exit 退出）`)
    for (;;) {
      const raw = await prompt(`${cliName}> `)
      if (isEof() && !raw) break
      if (raw === CANCEL_SENTINEL) continue
      const line = raw.trim()
      if (!line) continue
      if (line === 'exit' || line === 'quit' || line === 'q') break
      if (line === 'clear') { console.clear(); continue }
      try {
        await executeReplTokens(tokenize(line))
      } catch (err) {
        console.error(ansi.red('❌'), (err as Error).message)
      }
    }
  } finally {
    process.off('SIGINT', onSigint)
    ;(process as any).exit = origExit
  }
}
