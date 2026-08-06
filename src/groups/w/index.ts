// src/groups/w/index.ts
// w 组。全部从 builtin.toml 加载：命令（[[command]] group="w"）+ 展示分组（[[category]]）。
// 无硬编码 category 结构；命令数动态算。内核只做"映射 + 执行"。
import type { Group, Category } from '../../cli/types.js'
import { loadBuiltinCommands, loadBuiltinCategories } from '../../core/toml.js'

// 命令 + 分组都来自 builtin.toml（保持文档顺序）。
const wCmds = loadBuiltinCommands().filter(c => c.group === 'w')
const wCats = loadBuiltinCategories().filter(c => c.group === 'w')

// 每个 category：描述拼接命令数（不硬编码），commands 从 toml 按 category 过滤。
const categories: Category[] = wCats.map(cat => ({
  name: cat.name,
  description: `${cat.description} (${wCmds.filter(c => c.category === cat.name).length})`,
  commands: wCmds.filter(c => c.category === cat.name),
}))

export const wGroup: Group = {
  name: 'w',
  alias: 'w',
  description: 'Windows 快捷命令集 / 系统工具',
  commands: [],
  categories,
}
