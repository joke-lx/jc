// src/modules/ws/index.ts
// ws 域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）。
// ws 组（workspace 快捷路径）。5 条命令全在 builtin.toml，从 toml 加载。
// 设计动机：高频"打开常用项目目录"操作——避免每次 cd + code 两段命令；
// 持久化用独立 workspaces.json（见 paths.ts），不与 mgr registry 共文件。
import type { Group } from '../../runtime/types/module.js'
import { WS_GROUP } from './ui/group.js'
import { wsCommands } from './service.js'

export const wsGroup: Group = {
  name: WS_GROUP.name,
  alias: WS_GROUP.alias,
  description: WS_GROUP.description,
  commands: wsCommands(),
}

export { WS_GROUP } from './ui/group.js'
export { wsCommands } from './service.js'
