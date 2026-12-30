// src/modules/claude/index.ts
// claude 域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）。
// 阶段 3 起 4 条命令全是 L1（spawn），metadata 在 builtin.toml，class 全删。
import type { Group } from '../../runtime/types/module.js'
import { CLAUDE_GROUP } from './ui/group.js'
import { claudeCommands, claudeDefaultRun } from './service.js'

export const claudeGroup: Group = {
  name: CLAUDE_GROUP.name,
  alias: CLAUDE_GROUP.alias,
  description: CLAUDE_GROUP.description,
  commands: claudeCommands(),
  defaultHandler: claudeDefaultRun,
}

export { CLAUDE_GROUP } from './ui/group.js'
export { claudeCommands, claudeDefaultRun } from './service.js'
