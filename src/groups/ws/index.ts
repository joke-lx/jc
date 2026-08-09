// src/groups/ws/index.ts
// ws 组（workspace 快捷路径）。5 条命令全在 builtin.toml，从 toml 加载。
// 设计动机：高频"打开常用项目目录"操作——避免每次 cd + code 两段命令；
// 持久化用独立 workspaces.json（见 paths.ts），不与 mgr registry 共文件。
import type { Group } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'

export const wsGroup: Group = {
  name: 'ws',
  alias: 'wsp',
  description: '工作区快捷路径：保存常用目录，code 一键打开',
  commands: loadBuiltinCommands().filter(c => c.group === 'ws'),
}