// src/modules/commands/index.ts
// 命令目录域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）：
//   - 暴露 service 层（CLI / serve / 面板共用的唯一业务入口）
//   - 暴露域路径权威（paths.ts）
//   - 装配本域全部 action（类清单由 gen:manifest 生成，本文件不手工列举）——
//     action 声明里的 cli/http 两面分别派生 CLI 子命令与面板路由（三态同构）。
//
// 注意：本文件被 src/runtime/cli.ts **动态** import —— 内置组热路径不付 DB 加载成本
// （#2 §7.2 M4 口径）；action 实例是无状态薄壳，装配不触 DB。
export { openServices, closeServices } from './service.js'
export type {
  Services,
  NamespaceService,
  CommandService,
  CommandInput,
  CommandPatch,
} from './service.js'
export { dbPathFromEnv, jcHome, backupsDirFromEnv, DB_FILE_NAME } from './paths.js'

import { container } from '../../runtime/container.js'
import { zodActionsOf, type BoundAction } from '../../runtime/action-decorator.js'
import { ACTIONS } from './actions/_manifest.generated.js'

/**
 * commands 域的全部对外动作（`jc ns` 子命令族 + 面板 CRUD 面）。
 * CLI：runtime/cli.ts 经 action-cli.ts 按 cli 路径匹配；HTTP：ApiRouter 按 action.http 编译路由表。
 */
export const commandsActions: BoundAction[] = ACTIONS.flatMap(Cls => zodActionsOf(container.create(Cls), 'commands'))
