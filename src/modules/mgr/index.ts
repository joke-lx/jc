// src/modules/mgr/index.ts
// mgr 域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）。
// 阶段 4b 完成：13 条命令全在 builtin.toml，从 toml 加载。
// 无 class import（旧 mgr class 已改为 Capability，见 actions/mgr-*.ts 的 mgrXxxCap 导出）。
import type { Group } from '../../runtime/types/module.js'
import { MGR_GROUP } from './ui/group.js'
import { mgrCommands } from './service.js'

export const mgrGroup: Group = {
  name: MGR_GROUP.name,
  alias: MGR_GROUP.alias,
  description: MGR_GROUP.description,
  commands: mgrCommands(),
}

export { MGR_GROUP } from './ui/group.js'
export { mgrCommands } from './service.js'
