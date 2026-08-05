// src/groups/mgr/index.ts
// mgr 组。阶段 4b 完成：13 条命令全在 builtin.toml，从 toml 加载。
// 无 class import（旧 mgr class 已改为 Capability，见各命令文件的 mgrXxxCap 导出）。
import type { Group } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'

export const mgrGroup: Group = {
  name: 'mgr',
  alias: 'm',
  description: '统一管理器：注册 npm / py / exe 项并通过别名调用',
  commands: loadBuiltinCommands().filter(c => c.group === 'mgr'),
}
