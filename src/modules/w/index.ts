// src/modules/w/index.ts
// w 域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）。
// 命令 + 分组都来自 builtin.toml；内核只做「映射 + 执行」。
import type { Group, Category } from '../../runtime/types/module.js'
import { W_GROUP } from './ui/group.js'
import { wCategories, wCommands } from './service.js'

const wCmds = wCommands()
const wCats = wCategories()

// 每个 category：描述拼接命令数（不硬编码），commands 从 toml 按 category 过滤。
const categories: Category[] = wCats.map(cat => ({
  name: cat.name,
  description: `${cat.description} (${wCmds.filter(c => c.category === cat.name).length})`,
  commands: wCmds.filter(c => c.category === cat.name),
}))

export const wGroup: Group = {
  name: W_GROUP.name,
  alias: W_GROUP.alias,
  description: W_GROUP.description,
  commands: [],
  categories,
}

export { W_GROUP } from './ui/group.js'
export { wCategories, wCommands } from './service.js'
