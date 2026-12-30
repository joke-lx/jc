// src/runtime/registry.ts
// 命令组注册表：全部功能域（= jc 的 CLI 命令组）在此汇合。
//
// 对齐 nx-kv src/runtime/registry.ts 的形态：注册表是「所有域的装配点」——
// CLI 命令表、help 文本、REPL 补全都由这里派生。域本身住在 src/modules/<domain>/，
// 本文件只负责**登记**，不承载业务逻辑。
//
// 域与 CLI 组名一一对应（claude / happy / mgr / w / ws），别名同键登记，
// 所以 `jc m` 与 `jc mgr` 命中同一条目。
import type { Category, Group } from './types/module.js'
import { claudeGroup } from '../modules/claude/index.js'
import { happyGroup } from '../modules/happy/index.js'
import { wGroup } from '../modules/w/index.js'
import { mgrGroup } from '../modules/mgr/index.js'
import { wsGroup } from '../modules/ws/index.js'
import type { TOMLCommand } from '../core/types.js'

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

/** 顶层帮助要列的组（按登记顺序，只列主名不列别名）。 */
export function registeredGroups(): Group[] {
  const seen = new Set<string>()
  const out: Group[] = []
  for (const g of Object.values(groups)) {
    if (seen.has(g.name)) continue
    seen.add(g.name)
    out.push(g)
  }
  return out
}
