// src/modules/commands/index.ts
// 命令目录域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）：
//   - 暴露 service 层（CLI / serve / 面板共用的唯一业务入口）
//   - 暴露域路径权威（paths.ts）
//   - 装配 `jc ns` 子命令族（四个动作各占一个文件，符合 actions/ 一动作一文件惯例）
//
// 注意：本文件被 src/runtime/cli.ts **动态** import —— 内置组热路径不付 DB 加载成本
// （#2 §7.2 M4 口径）。
export { openServices, closeServices } from './service.js'
export type {
  Services,
  NamespaceService,
  CommandService,
  CommandInput,
  CommandPatch,
} from './service.js'
export { dbPathFromEnv, jcHome, backupsDirFromEnv, DB_FILE_NAME } from './paths.js'

import { runNsList } from './actions/commands-ns-list.js'
import { runNsAdd } from './actions/commands-ns-add.js'
import { runNsRemove } from './actions/commands-ns-remove.js'
import { runNsRename } from './actions/commands-ns-rename.js'

/**
 * jc ns —— 用户空间管理（#2 §6.3 矩阵的 CLI 面）：
 *   jc ns            / jc ns list     列出全部空间（内置在前，含命令计数）
 *   jc ns add <id>                    新建用户空间（保留字校验）
 *   jc ns rm <id> [--force]           删除用户空间（有命令默认拒绝）
 *   jc ns rename <old> <new>          改名（ON UPDATE CASCADE 同步命令）
 */
export async function runNs(argv: string[]): Promise<void> {
  const sub = argv[0] || 'list'

  if (sub === 'list') return runNsList()
  if (sub === 'add') return runNsAdd(argv)
  if (sub === 'rm') return runNsRemove(argv)
  if (sub === 'rename') return runNsRename(argv)

  console.error(`未知 ns 子命令: ${sub}（可用: list / add / rm / rename）`)
  process.exit(1)
}
