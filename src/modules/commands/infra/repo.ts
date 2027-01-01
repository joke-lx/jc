// src/modules/commands/infra/repo.ts
// 窄方法持久层（对齐 nx-kv service.ts 的「禁止读全表→改→整表重写」约束）：
// 每个方法一条 SQL，写路径一律走这些方法；service 层不再手写 SQL。
// node:sqlite 同步 API；事务由 service/bootstrap 显式 tx() 包裹，repo 不开事务。
import type { DbConnection } from '../../../core/db/driver.js'

export interface NamespaceRow {
  id: string
  builtin: number
  count: number
}

export interface CommandRow {
  id: number
  namespace_id: string
  builtin: number
  name: string
  aliases: string[]
  type: string
  target: string
  desc: string
  tags: string[]
  strategy: string
  fail_policy: string
  timeout_ms: number
  cwd: string
  env: Record<string, string>
  created_at: number
  updated_at: number
}

interface RawCommandRow {
  id: number
  namespace_id: string
  builtin: number
  name: string
  aliases: string
  type: string
  target: string
  desc: string
  tags: string
  strategy: string
  fail_policy: string
  timeout_ms: number
  cwd: string
  env: string
  created_at: number
  updated_at: number
}

function mapCommand(r: RawCommandRow): CommandRow {
  const parseJson = <T>(text: string, fallback: T): T => {
    try {
      const v = JSON.parse(text)
      return (v ?? fallback) as T
    } catch {
      return fallback
    }
  }
  return {
    id: Number(r.id),
    namespace_id: r.namespace_id,
    builtin: Number(r.builtin),
    name: r.name,
    aliases: parseJson<string[]>(r.aliases, []),
    type: r.type,
    target: r.target,
    desc: r.desc,
    tags: parseJson<string[]>(r.tags, []),
    strategy: r.strategy,
    fail_policy: r.fail_policy,
    timeout_ms: Number(r.timeout_ms),
    cwd: r.cwd,
    env: parseJson<Record<string, string>>(r.env, {}),
    created_at: Number(r.created_at),
    updated_at: Number(r.updated_at),
  }
}

const CMD_SELECT = `
  SELECT c.id, c.namespace_id, n.builtin, c.name, c.aliases, c.type, c.target, c.desc,
         c.tags, c.strategy, c.fail_policy, c.timeout_ms, c.cwd, c.env, c.created_at, c.updated_at
  FROM commands c
  JOIN namespaces n ON n.id = c.namespace_id
  WHERE c.deleted_at IS NULL`

export function listNamespaces(conn: DbConnection): NamespaceRow[] {
  const rows = conn
    .prepare(
      `SELECT n.id, n.builtin, COUNT(c.id) AS count
       FROM namespaces n
       LEFT JOIN commands c ON c.namespace_id = n.id AND c.deleted_at IS NULL
       WHERE n.deleted_at IS NULL
       GROUP BY n.id
       ORDER BY n.builtin DESC, n.id`,
    )
    .all() as Array<{ id: string; builtin: number; count: number }>
  return rows.map(r => ({ id: r.id, builtin: Number(r.builtin), count: Number(r.count) }))
}

export function getNamespace(conn: DbConnection, id: string): NamespaceRow | null {
  const rows = listNamespaces(conn)
  const hit = rows.find(r => r.id.toLowerCase() === id.toLowerCase())
  return hit ?? null
}

// 含软删行的空间查找（ns.create / ns.rename 的主键预检用：
// namespaces.id 是主键，软删行仍占用 id，partial unique index 只管「活行」）。
export function getNamespaceAny(conn: DbConnection, id: string): NamespaceRow | null {
  const row = conn
    .prepare('SELECT id, builtin FROM namespaces WHERE id = ? COLLATE NOCASE')
    .get(id) as { id: string; builtin: number } | undefined
  return row ? { id: row.id, builtin: Number(row.builtin), count: 0 } : null
}

export function createNamespace(conn: DbConnection, id: string, now: number): void {
  conn
    .prepare('INSERT INTO namespaces (id, builtin, created_at, updated_at) VALUES (?, 0, ?, ?)')
    .run(id, now, now)
}

export function renameNamespace(conn: DbConnection, oldId: string, newId: string, now: number): void {
  // ON UPDATE CASCADE 会同步 commands.namespace_id；builtin 空间禁止改名（service 层把关）。
  const info = conn
    .prepare('UPDATE namespaces SET id = ?, updated_at = ? WHERE id = ? AND builtin = 0 AND deleted_at IS NULL')
    .run(newId, now, oldId)
  if (Number(info.changes) === 0) {
    throw Object.assign(new Error(`空间不存在或不可改名: ${oldId}`), { code: 'NOT_FOUND' })
  }
}

// 删除空间：软删空间行；其下命令一并软删（保留实例行留档，不物理删除）。
export function removeNamespace(conn: DbConnection, id: string, now: number): number {
  const info = conn
    .prepare('UPDATE namespaces SET deleted_at = ?, updated_at = ? WHERE id = ? AND builtin = 0 AND deleted_at IS NULL')
    .run(now, now, id)
  if (Number(info.changes) === 0) {
    throw Object.assign(new Error(`空间不存在或为内置空间: ${id}`), { code: 'NOT_FOUND' })
  }
  conn
    .prepare('UPDATE commands SET deleted_at = ?, updated_at = ? WHERE namespace_id = ? AND deleted_at IS NULL')
    .run(now, now, id)
  return Number(info.changes)
}

export function namespaceCommandCount(conn: DbConnection, id: string): number {
  const row = conn
    .prepare('SELECT COUNT(*) AS n FROM commands WHERE namespace_id = ? COLLATE NOCASE AND deleted_at IS NULL')
    .get(id) as { n: number }
  return Number(row.n)
}

export function listCommands(conn: DbConnection, space: string, q?: string): CommandRow[] {
  const rows = (
    q
      ? conn
          .prepare(
            `${CMD_SELECT} AND c.namespace_id = ? COLLATE NOCASE
             AND (c.name LIKE ? OR c.desc LIKE ? OR c.target LIKE ? OR c.tags LIKE ?)
             ORDER BY c.name`,
          )
          .all(space, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      : conn
          .prepare(`${CMD_SELECT} AND c.namespace_id = ? COLLATE NOCASE ORDER BY c.name`)
          .all(space)
  ) as RawCommandRow[]
  return rows.map(mapCommand)
}

export function listAllCommands(conn: DbConnection, q?: string): CommandRow[] {
  const rows = (
    q
      ? conn
          .prepare(
            `${CMD_SELECT} AND (c.name LIKE ? OR c.desc LIKE ? OR c.target LIKE ? OR c.tags LIKE ? OR n.id LIKE ?)
             ORDER BY n.builtin DESC, n.id, c.name`,
          )
          .all(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`)
      : conn
          .prepare(`${CMD_SELECT} ORDER BY n.builtin DESC, n.id, c.name`)
          .all()
  ) as RawCommandRow[]
  return rows.map(mapCommand)
}

// 解析梯子的候选集：空间内全部存活命令（name / aliases / 前缀都在内存里判定，
// 条目量级百条，不值得为每级梯子写不同 SQL）。
export function listSpaceCandidates(conn: DbConnection, space: string): CommandRow[] {
  const rows = conn
    .prepare(`${CMD_SELECT} AND c.namespace_id = ? COLLATE NOCASE ORDER BY c.name`)
    .all(space) as RawCommandRow[]
  return rows.map(mapCommand)
}

export function getCommand(conn: DbConnection, space: string, name: string): CommandRow | null {
  const row = conn
    .prepare(`${CMD_SELECT} AND c.namespace_id = ? COLLATE NOCASE AND c.name = ? COLLATE NOCASE`)
    .get(space, name) as RawCommandRow | undefined
  return row ? mapCommand(row) : null
}

export function insertCommand(
  conn: DbConnection,
  cmd: {
    namespaceId: string
    name: string
    aliases?: string[]
    type?: string
    target?: string
    desc?: string
    tags?: string[]
    strategy?: string
    failPolicy?: string
    timeoutMs?: number
    cwd?: string
    env?: Record<string, string>
  },
  now: number,
): number {
  const info = conn
    .prepare(
      `INSERT INTO commands
        (namespace_id, name, aliases, type, target, desc, tags, strategy, fail_policy, timeout_ms, cwd, env, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cmd.namespaceId,
      cmd.name,
      JSON.stringify(cmd.aliases ?? []),
      cmd.type ?? 'exe',
      cmd.target ?? '',
      cmd.desc ?? '',
      JSON.stringify(cmd.tags ?? []),
      cmd.strategy === 'parallel' ? 'parallel' : 'serial',
      cmd.failPolicy === 'continue' ? 'continue' : 'stop',
      cmd.timeoutMs && cmd.timeoutMs > 0 ? cmd.timeoutMs : 60000,
      cmd.cwd ?? '',
      JSON.stringify(cmd.env ?? {}),
      now,
      now,
    )
  return Number(info.lastInsertRowid)
}

export function updateCommand(
  conn: DbConnection,
  id: number,
  patch: Partial<{
    name: string
    aliases: string[]
    type: string
    target: string
    desc: string
    tags: string[]
    strategy: string
    failPolicy: string
    timeoutMs: number
    cwd: string
    env: Record<string, string>
    namespaceId: string
  }>,
  now: number,
): void {
  const sets: string[] = []
  const args: unknown[] = []
  const push = (col: string, value: unknown): void => {
    sets.push(`${col} = ?`)
    args.push(value)
  }
  if (patch.name !== undefined) push('name', patch.name)
  if (patch.aliases !== undefined) push('aliases', JSON.stringify(patch.aliases))
  if (patch.type !== undefined) push('type', patch.type)
  if (patch.target !== undefined) push('target', patch.target)
  if (patch.desc !== undefined) push('desc', patch.desc)
  if (patch.tags !== undefined) push('tags', JSON.stringify(patch.tags))
  if (patch.strategy !== undefined) push('strategy', patch.strategy)
  if (patch.failPolicy !== undefined) push('fail_policy', patch.failPolicy)
  if (patch.timeoutMs !== undefined) push('timeout_ms', patch.timeoutMs)
  if (patch.cwd !== undefined) push('cwd', patch.cwd)
  if (patch.env !== undefined) push('env', JSON.stringify(patch.env))
  if (patch.namespaceId !== undefined) push('namespace_id', patch.namespaceId)
  if (sets.length === 0) return
  push('updated_at', now)
  args.push(id)
  conn.prepare(`UPDATE commands SET ${sets.join(', ')} WHERE id = ?`).run(...args)
}

// 软删（「禁用」语义由 deleted_at 承担，#5 D11）。
export function softDeleteCommand(conn: DbConnection, id: number, now: number): void {
  conn.prepare('UPDATE commands SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(now, now, id)
}

export function softDeleteCommandsByNames(conn: DbConnection, space: string, names: string[], now: number): number {
  let removed = 0
  const stmt = conn
    .prepare('UPDATE commands SET deleted_at = ?, updated_at = ? WHERE namespace_id = ? COLLATE NOCASE AND name = ? COLLATE NOCASE AND deleted_at IS NULL')
  for (const name of names) {
    const info = stmt.run(now, now, space, name)
    removed += Number(info.changes)
  }
  return removed
}

// 逐条按 id 软删（service 层解析后调用；builtin 行由 service 层拒绝）。
export function softDeleteCommandById(conn: DbConnection, id: number, now: number): void {
  softDeleteCommand(conn, id, now)
}
