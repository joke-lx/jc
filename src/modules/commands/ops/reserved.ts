// src/modules/commands/ops/reserved.ts
// 保留名校验（#5 §2.2 / #2 §4.2）：用户空间不得占用内置组名与顶层别名/子命令词。
// 命令级保留字仅 l / --help / --json 在 <cmd> 位置被拦截（#2 §4.2）。
import { StoreError } from '../../../core/db/errors.js'

export const NS_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/
export const CMD_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

// 内置组名 + 组别名（w/m/claude/c/happy/hy/mgr/ws/wsp）+ 顶层别名与子命令词。
export const RESERVED_NAMESPACE_IDS: ReadonlySet<string> = new Set([
  // 内置组名（5 个内置空间）
  'w', 'mgr', 'claude', 'happy', 'ws',
  // 组别名（router registerGroup 的 alias）
  'm', 'c', 'hy', 'wsp',
  // 顶层别名 / 子命令词（#2 §4.2 保留字表 + r/serve/ns）
  'l', 'list', 'r', 'ns', 'serve', 'add', 'rm', 'edit', 'help', 'web', 'adm', 'admin', 'new', '?',
  '--help', '--json',
])

// <cmd> 位置的保留字（空间内命令名）。
export const RESERVED_COMMAND_NAMES: ReadonlySet<string> = new Set(['l', '--help', '--json'])

export function validateNamespaceId(id: string): string {
  const normalized = String(id || '').trim().toLowerCase()
  if (!NS_ID_RE.test(normalized)) {
    throw new StoreError('INVALID_INPUT', `空间名非法: "${id}"（需满足 ${NS_ID_RE.source}）`)
  }
  if (RESERVED_NAMESPACE_IDS.has(normalized)) {
    throw new StoreError('INVALID_INPUT', `空间名 "${normalized}" 是保留字（内置空间与顶层别名不对用户空间开放）`)
  }
  return normalized
}

export function validateCommandName(name: string): string {
  const normalized = String(name || '').trim().toLowerCase()
  if (!CMD_NAME_RE.test(normalized)) {
    throw new StoreError('INVALID_INPUT', `命令名非法: "${name}"（需满足 ${CMD_NAME_RE.source}）`)
  }
  if (RESERVED_COMMAND_NAMES.has(normalized)) {
    throw new StoreError('INVALID_INPUT', `命令名 "${normalized}" 是保留字`)
  }
  return normalized
}
