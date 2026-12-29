// src/core/db/builtin-seed.ts
// 内置空间种子：把 src/core/builtin.toml 的 116 条命令按 D3 细化口径（#5 §2.2）迁入内置空间：
// - namespace id 直接用组名 w/mgr/claude/happy/ws（builtin=1 只读，不引入 builtin: 前缀）；
// - w 组的 11 个 category 降级为 tags（category 不再是 CLI 层级）；
// - hook=spawn/open 的命令映射出可展示的 target；能力型 hook（proc.*/sys.*/…）target 记 hook 名，
//   type='alias'（执行仍走 TOML dispatch，不在面板/DB 侧展开）。
//
// 命令目录的数据性不变：builtin.toml 仍是内置命令的数据源，DB 里这份是目录镜像
// （面板/serve 共用的只读视图）；内置命令执行仍走既有 TOML dispatch 路径。
//
// 加载边界：本模块只在「建库 / bootstrap」时被引用（openAndBootstrap 的首启分支），
// jc w l / mgr list 等热路径不 import 本模块，不付 TOML 解析成本。
import type { DbConnection } from './driver.js'
import { tx } from './tx.js'
import { loadBuiltinCommands } from '../toml.js'

export const BUILTIN_GROUP_IDS = ['w', 'mgr', 'claude', 'happy', 'ws'] as const

export interface BuiltinRow {
  namespaceId: string
  name: string
  aliases: string[]
  type: 'exe' | 'alias'
  target: string
  desc: string
  tags: string[]
}

// TOML 命令 → DB 行的纯映射（不做 I/O，方便单测）。
export function mapBuiltinRow(cmd: {
  name: string
  group: string
  description: string
  hook: string
  with?: unknown
  alias?: string[]
  category?: string
}): BuiltinRow {
  const withVal = (cmd.with ?? {}) as Record<string, unknown>
  let type: 'exe' | 'alias' = 'alias'
  let target = cmd.hook
  if (cmd.hook === 'spawn' && typeof withVal.bin === 'string') {
    type = 'exe'
    const args = Array.isArray(withVal.args) ? (withVal.args as unknown[]) : []
    // 模板占位符（{{@rest}}/{{name}}）不进 target：target 是可展示的整体命令串。
    const rest = args.filter((a): a is string => typeof a === 'string' && !a.includes('{{'))
    target = [withVal.bin, ...rest].join(' ')
  } else if (cmd.hook === 'open' && typeof withVal.target === 'string') {
    type = 'exe'
    target = withVal.target
  }
  const tags = cmd.category ? [cmd.category] : []
  return {
    namespaceId: cmd.group,
    name: cmd.name,
    aliases: Array.isArray(cmd.alias) ? cmd.alias.filter(a => typeof a === 'string') : [],
    type,
    target,
    desc: cmd.description,
    tags,
  }
}

// 内置空间 + 命令入库（幂等：已存在则跳过）。小事务，供 bootstrap 在首启事务内调用。
export function seedBuiltin(conn: DbConnection, builtinRows?: BuiltinRow[]): void {
  tx(conn, () => {
    const now = Date.now()
    const insNs = conn.prepare(
      'INSERT OR IGNORE INTO namespaces (id, builtin, created_at, updated_at) VALUES (?, 1, ?, ?)',
    )
    const insCmd = conn.prepare(
      `INSERT OR IGNORE INTO commands
        (namespace_id, name, aliases, type, target, desc, tags, strategy, fail_policy, timeout_ms, cwd, env, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'serial', 'stop', 60000, '', '{}', ?, ?)`,
    )
    for (const id of BUILTIN_GROUP_IDS) insNs.run(id, now, now)

    const rows = builtinRows ?? loadBuiltinCommands().map(mapBuiltinRow)
    for (const r of rows) {
      insNs.run(r.namespaceId, now, now)
      insCmd.run(
        r.namespaceId,
        r.name,
        JSON.stringify(r.aliases),
        r.type,
        r.target,
        r.desc,
        JSON.stringify(r.tags),
        now,
        now,
      )
    }
  })
}
