// src/modules/happy/index.ts
// happy 域的对外出口（对齐 nx-kv src/modules/<domain>/index.ts = 只做装配）。
// 阶段 4b 完成：7 条命令全在 builtin.toml（run/claude/codex/resume/daemon/doctor/x），从 toml 加载。
// stop 已改为 happyStopCap（见 actions/happy-stop.ts）。
import type { Group } from '../../runtime/types/module.js'
import { HAPPY_GROUP } from './ui/group.js'
import { happyCommands, happyDefaultRun } from './service.js'

export const happyGroup: Group = {
  name: HAPPY_GROUP.name,
  alias: HAPPY_GROUP.alias,
  description: HAPPY_GROUP.description,
  commands: happyCommands(),
  defaultHandler: happyDefaultRun,
}

export { HAPPY_GROUP } from './ui/group.js'
export { happyCommands, happyDefaultRun } from './service.js'
