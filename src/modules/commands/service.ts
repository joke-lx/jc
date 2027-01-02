// src/modules/commands/service.ts
// 对外唯一业务入口（#2 §6.2 契约的 P1 落地）：CLI、serve、面板都只调这里。
// 契约约束：CRUD 语义一致；transport('cli'|'http') 只影响渲染，不影响业务结果。
// 写路径一律窄方法 repo；批量增删单事务；内置空间/命令只读（builtin=1）。
import { tx } from '../../core/db/tx.js'
import { openAndBootstrap } from '../../core/db/bootstrap.js'
import { dbPathFromEnv } from '../../core/db/paths.js'
import type { DbConnection } from '../../core/db/driver.js'
import { StoreError } from '../../core/db/errors.js'
import * as repo from './infra/repo.js'
import type { NamespaceRow, CommandRow } from './infra/repo.js'
import { validateNamespaceId, validateCommandName } from './ops/reserved.js'
import { buildPlan, runCaptured, runStreaming } from './infra/exec.js'
import { startSession } from './infra/exec-session.js'
import type { RunInfo } from './infra/exec-session.js'
import type { ExecPlan, RunResult } from './infra/exec.js'

export interface NamespaceService {
  list(): NamespaceRow[]
  get(id: string): NamespaceRow | null
  create(input: { id: string }): NamespaceRow
  rename(oldId: string, newId: string): NamespaceRow
  remove(id: string, opts?: { force?: boolean }): void
}

export interface CommandService {
  list(space: string, opts?: { q?: string }): CommandRow[]
  listAll(opts?: { q?: string }): CommandRow[]
  resolve(space: string, key: string): CommandRow
  create(input: CommandInput): CommandRow
  update(space: string, key: string, patch: CommandPatch): CommandRow
  remove(space: string, keys: string[]): number
  copyText(space: string, key: string): string
  dryRun(space: string, key: string, args: string[]): ExecPlan
  run(space: string, key: string, args: string[]): Promise<RunResult>
  runStreaming(space: string, key: string, args: string[]): Promise<number | null>
  /** #23 面板终端会话：解析梯子 → 计划 → 会话注册表即启即回（执行语义与 run 同源）。 */
  startRun(space: string, key: string, args: string[]): RunInfo
}

export interface CommandInput {
  space?: string
  name?: string
  alias?: string // 兼容面板旧字段：与 name 等价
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
}

export type CommandPatch = Partial<Omit<CommandInput, 'space' | 'alias'> & { namespaceId?: string }>

const COMMAND_TYPES = new Set(['npx', 'npm', 'exe', 'script', 'combo', 'alias'])

export interface Services {
  ns: NamespaceService
  cmd: CommandService
  conn: DbConnection
  dbPath: string
  close(): void
}

let cached: Services | null = null
let cachedPath: string | null = null

// 打开（或取进程内缓存）服务集。dbPath 不同则重开（测试隔离用）。
export function openServices(dbPath?: string): Services {
  const path = dbPath ?? dbPathFromEnv()
  if (cached && cachedPath === path) return cached
  if (cached) cached.close()
  const conn = openAndBootstrap({ dbPath: path })
  cached = createServices(conn, path)
  cachedPath = path
  return cached
}

// 关闭并清缓存（测试 / serve 退出前调用）。
export function closeServices(): void {
  if (cached) cached.close()
  cached = null
  cachedPath = null
}

function createServices(conn: DbConnection, dbPath: string): Services {
  const now = () => Date.now()

  const refuseBuiltinNs = (row: NamespaceRow | null): void => {
    if (row && row.builtin === 1) {
      throw new StoreError('BLOCKED', `空间 "${row.id}" 是内置空间（只读），不可编辑`)
    }
  }
  const refuseBuiltinCmd = (row: CommandRow): void => {
    if (row.builtin === 1) {
      throw new StoreError('BLOCKED', `命令 "${row.namespace_id} ${row.name}" 属于内置空间（只读），不可编辑`)
    }
  }

  const ns: NamespaceService = {
    list: () => repo.listNamespaces(conn),
    get: id => repo.getNamespace(conn, id),
    create(input) {
      const id = validateNamespaceId(input.id)
      if (repo.getNamespace(conn, id)) {
        throw new StoreError('CONFLICT', `空间 "${id}" 已存在`)
      }
      // namespaces.id 是主键：软删行仍占用 id（partial unique index 只管「活行」），
      // 不预检会让「删空间后重建同名」落成 UNIQUE constraint 500。软删语义是留档，
      // 重建空间用新 id；这里给出明确的 CONFLICT 提示而不是裸 sqlite 错。
      if (repo.getNamespaceAny(conn, id)) {
        throw new StoreError('CONFLICT', `空间 "${id}" 已被删除过（历史留档占用该 id），请换一个空间名`)
      }
      tx(conn, () => repo.createNamespace(conn, id, now()))
      return { id, builtin: 0, count: 0 }
    },
    rename(oldId, newId) {
      const normalized = validateNamespaceId(newId)
      const old = repo.getNamespace(conn, oldId)
      if (!old) throw new StoreError('NOT_FOUND', `空间 "${oldId}" 不存在`)
      refuseBuiltinNs(old)
      if (old.id.toLowerCase() !== normalized && repo.getNamespace(conn, normalized)) {
        throw new StoreError('CONFLICT', `空间 "${normalized}" 已存在`)
      }
      if (old.id.toLowerCase() !== normalized && repo.getNamespaceAny(conn, normalized)) {
        throw new StoreError('CONFLICT', `空间 "${normalized}" 已被删除过（历史留档占用该 id），请换一个空间名`)
      }
      tx(conn, () => repo.renameNamespace(conn, old.id, normalized, now()))
      return { id: normalized, builtin: 0, count: repo.namespaceCommandCount(conn, normalized) }
    },
    remove(id, opts) {
      const row = repo.getNamespace(conn, id)
      if (!row) throw new StoreError('NOT_FOUND', `空间 "${id}" 不存在`)
      refuseBuiltinNs(row)
      const count = repo.namespaceCommandCount(conn, row.id)
      if (count > 0 && !opts?.force) {
        throw new StoreError('CONFLICT', `空间 "${row.id}" 下有 ${count} 条命令，先删命令或用 force`)
      }
      tx(conn, () => repo.removeNamespace(conn, row.id, now()))
    },
  }

  // 确保用户空间存在（面板「空间」自由输入时自动建；内置名走 validateNamespaceId 拒绝）。
  const ensureUserNamespace = (space: string): string => {
    const id = validateNamespaceId(space)
    const existing = repo.getNamespace(conn, id)
    if (!existing) {
      tx(conn, () => repo.createNamespace(conn, id, now()))
      return id
    }
    refuseBuiltinNs(existing)
    return existing.id
  }

  const normalizeInputName = (input: { name?: string; alias?: string }): string =>
    validateCommandName(String(input.name ?? input.alias ?? ''))

  const normalizeType = (t: string | undefined): string => {
    if (t === undefined) return 'exe'
    if (!COMMAND_TYPES.has(t)) {
      throw new StoreError('INVALID_INPUT', `type 非法: "${t}"（npx/npm/exe/script/combo/alias）`)
    }
    return t
  }

  // type=alias：target 写的是另一条命令（"命令名" 或 "空间.命令名"）。链式解析
  // （alias→alias→…）最多 5 层，命中环或找不到就退回 alias 自身（不静默跑错东西）。
  const resolveAliasTarget = (space: string, row: CommandRow, depth: number): CommandRow => {
    if (depth > 5 || (row.type || '').toLowerCase() !== 'alias') return row
    const key = String(row.target || '').trim().toLowerCase()
    if (!key) return row
    // "空间.命令" 形式（如 mgr.install）先拆空间，否则在同空间里找。
    let targetSpace = space
    let targetName = key
    const dot = key.indexOf('.')
    if (dot > 0) {
      targetSpace = key.slice(0, dot)
      targetName = key.slice(dot + 1)
    }
    const candidates = repo.listSpaceCandidates(conn, targetSpace)
    const hit =
      candidates.find(c => c.name.toLowerCase() === targetName) ??
      candidates.find(c => c.aliases.some(a => a.toLowerCase() === targetName))
    if (!hit || hit.id === row.id) return row
    return resolveAliasTarget(hit.namespace_id, hit, depth + 1)
  }

  const cmd: CommandService = {
    list: (space, opts) => repo.listCommands(conn, space, opts?.q),
    listAll: opts => repo.listAllCommands(conn, opts?.q),

    resolve(space, key) {
      const candidates = repo.listSpaceCandidates(conn, space)
      if (candidates.length === 0) {
        throw new StoreError('NOT_FOUND', `空间 "${space}" 不存在或为空`)
      }
      const lower = key.toLowerCase()
      // 1. 精确 name（大小写不敏感）
      const exactName = candidates.find(c => c.name.toLowerCase() === lower)
      if (exactName) return exactName
      // 2. aliases 精确命中
      const exactAlias = candidates.find(c => c.aliases.some(a => a.toLowerCase() === lower))
      if (exactAlias) return exactAlias
      // 3. 唯一前缀（name 或 alias）
      const prefixHits = candidates.filter(
        c => c.name.toLowerCase().startsWith(lower) || c.aliases.some(a => a.toLowerCase().startsWith(lower)),
      )
      if (prefixHits.length === 1) return prefixHits[0]!
      if (prefixHits.length > 1) {
        const names = prefixHits.map(c => c.name).join(', ')
        throw new StoreError('CONFLICT', `空间 ${space} 中 "${key}" 匹配多条：${names}；请写全名`)
      }
      throw new StoreError('NOT_FOUND', `空间 ${space} 中无命令 "${key}"`)
    },

    create(input) {
      const name = normalizeInputName(input)
      const space = ensureUserNamespace(String(input.space || 'default'))
      const type = normalizeType(input.type)
      if (repo.getCommand(conn, space, name)) {
        throw new StoreError('CONFLICT', `空间 ${space} 中已存在命令 "${name}"`)
      }
      let id: number
      tx(conn, () => {
        id = repo.insertCommand(
          conn,
          {
            namespaceId: space,
            name,
            aliases: (input.aliases ?? []).map(a => String(a).toLowerCase()),
            type,
            target: String(input.target ?? ''),
            desc: String(input.desc ?? ''),
            tags: (input.tags ?? []).map(t => String(t)),
            strategy: input.strategy,
            failPolicy: input.failPolicy,
            timeoutMs: input.timeoutMs,
            cwd: input.cwd,
            env: input.env,
          },
          now(),
        )
      })
      return repo.listSpaceCandidates(conn, space).find(c => c.id === id!)!
    },

    update(space, key, patch) {
      const row = this.resolve(space, key)
      refuseBuiltinCmd(row)
      const full: CommandPatch = { ...patch }
      if (full.name !== undefined) full.name = validateCommandName(full.name)
      if (full.type !== undefined) full.type = normalizeType(full.type)
      // 改名/改空间时唯一索引冲突会直接抛 SQLite 错误，转成 CONFLICT 语义。
      if ((full.name !== undefined && full.name.toLowerCase() !== row.name.toLowerCase()) || (full.namespaceId !== undefined && full.namespaceId.toLowerCase() !== row.namespace_id.toLowerCase())) {
        const targetNs = full.namespaceId ?? row.namespace_id
        const targetName = full.name ?? row.name
        if (repo.getCommand(conn, targetNs, targetName)) {
          throw new StoreError('CONFLICT', `空间 ${targetNs} 中已存在命令 "${targetName}"`)
        }
        if (full.namespaceId !== undefined) full.namespaceId = ensureUserNamespace(full.namespaceId)
      }
      tx(conn, () => repo.updateCommand(conn, row.id, full, now()))
      return this.resolve(full.namespaceId ?? row.namespace_id, full.name ?? row.name)
    },

    remove(space, keys) {
      const rows = keys.map(k => this.resolve(space, k))
      for (const row of rows) refuseBuiltinCmd(row)
      let removed = 0
      tx(conn, () => {
        for (const row of rows) {
          repo.softDeleteCommand(conn, row.id, now())
          removed++
        }
      })
      return removed
    },

    copyText(space, key) {
      const row = this.resolve(space, key)
      return `jc ${row.namespace_id} ${row.name}`
    },

    dryRun(space, key, args) {
      const row = this.resolve(space, key)
      // type=alias 的目标在同空间里再解析一次（alias-chain，最多 5 层，防环）。
      const target = resolveAliasTarget(space, row, 0)
      const plan = buildPlan(target, args)
      // 计划名沿用别名本身（主人看到的是他敲的那个名字）。
      return { ...plan, name: row.name }
    },

    run(space, key, args) {
      const plan = this.dryRun(space, key, args)
      return runCaptured(plan)
    },

    runStreaming(space, key, args) {
      const plan = this.dryRun(space, key, args)
      return runStreaming(plan)
    },

    startRun(space, key, args) {
      // 与 run 同一解析梯子 + 同一 buildPlan；差别只在执行回传方式：
      // 会话注册表接管进程，HTTP 立刻拿回 RunInfo（终端面板轮询增量日志）。
      const plan = this.dryRun(space, key, args)
      return startSession(plan)
    },
  }

  return { ns, cmd, conn, dbPath, close: () => { try { conn.close() } catch { /* 已关闭 */ } } }
}
