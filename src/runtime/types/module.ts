// src/runtime/types/module.ts
// 命令注册表的统一条目：全部来自 builtin.toml 的 TOMLCommand。
// Command class（src/runtime/Command.ts）已在阶段 4 后删除——metadata 全进 TOML，
// 执行逻辑进 Capability。defaultHandler 保留：claude / happy 组"只敲组名"时跑默认命令。
import type { TOMLCommand } from '../../core/types.js'

export type CommandHandler = (args: string[]) => Promise<void>

export interface Category {
  name: string
  description: string
  commands: TOMLCommand[]
}

export interface Group {
  name: string
  alias: string
  description: string
  commands: TOMLCommand[]
  categories?: Category[]
  defaultHandler?: CommandHandler
}
