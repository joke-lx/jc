// src/modules/w/service.ts
// w 域的对外业务入口：命令表 + 展示分组。
//
// 本域是 **TOML 绑定型**：命令（[[command]] group="w"）与展示分组（[[category]] group="w"）
// 全部来自 src/core/builtin.toml，无硬编码 category 结构，命令数动态算。
// 域内没有自有存储与引擎（故无 paths.ts / infra/）。
import { loadBuiltinCommands, loadBuiltinCategories } from '../../core/toml.js'
import type { TOMLCategory, TOMLCommand } from '../../core/types.js'

/** 本域的命令表（文档顺序）。 */
export function wCommands(): TOMLCommand[] {
  return loadBuiltinCommands().filter(c => c.group === 'w')
}

/** 本域的展示分组（[[category]]，文档顺序）。 */
export function wCategories(): TOMLCategory[] {
  return loadBuiltinCategories().filter(c => c.group === 'w')
}
