// src/modules/ws/service.ts
// ws 域的对外业务入口（对齐 nx-kv 的 modules/<domain>/service.ts = 域的唯一对外出口）。
//
// 三块内容：
//   1. 本域命令表（builtin.toml group = "ws"，5 条）；
//   2. 工作区领域操作（ops/workspace-ops.ts）；
//   3. 本域路径权威（paths.ts，workspaces.json 的位置）与数据结构（types.ts）。
import { loadBuiltinCommands } from '../../core/toml.js'
import type { TOMLCommand } from '../../core/types.js'

export * from './ops/workspace-ops.js'
export * from './paths.js'
export * from './types.js'

/** 本域的命令表（从 builtin.toml 按 group 过滤）。 */
export function wsCommands(): TOMLCommand[] {
  return loadBuiltinCommands().filter(c => c.group === 'ws')
}
