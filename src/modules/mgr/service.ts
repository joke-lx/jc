// src/modules/mgr/service.ts
// mgr 域的对外业务入口（对齐 nx-kv 的 modules/<domain>/service.ts = 域的唯一对外出口）。
//
// 三块内容：
//   1. 本域命令表（builtin.toml group = "mgr"，13 条）；
//   2. 注册表领域操作（ops/registry-ops.ts）；
//   3. 本域路径权威（paths.ts）。
// 动作层（actions/mgr-*.ts）实现具体命令，域外调用方只认本文件。
import { loadBuiltinCommands } from '../../core/toml.js'
import type { TOMLCommand } from '../../core/types.js'

export * from './ops/registry-ops.js'
export * from './paths.js'

/** 本域的命令表（从 builtin.toml 按 group 过滤）。 */
export function mgrCommands(): TOMLCommand[] {
  return loadBuiltinCommands().filter(c => c.group === 'mgr')
}
