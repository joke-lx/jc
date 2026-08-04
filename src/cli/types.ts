import type { TOMLCommand } from '../core/types.js'

export type CommandHandler = (args: string[]) => Promise<void>

export interface Command {
  name: string
  description: string
  handler: CommandHandler
  alias?: string[]
  helpText?: string
  examples?: string[]
  related?: string[]
  platform?: 'all' | 'win32'
}

// 命令注册表的统一条目：class instance（L2，有 handler）或 TOML record（L1，有 hook）。
// router 通过 'hook' in cmd 判别分派（见 router.ts dispatch）。
export type AnyCommand = Command | TOMLCommand

export interface Category {
  name: string
  description: string
  commands: AnyCommand[]
}

export interface Group {
  name: string
  alias: string
  description: string
  commands: AnyCommand[]
  categories?: Category[]
  defaultHandler?: CommandHandler
}
