// src/core/db/import-json.ts
// JSON → SQLite 迁移（#2 §3.4 / 任务 #6 P1-2）：迁移幂等、可重跑；旧 JSON 归档不删。
//
// 数据源与去向：
//   1. builtin.toml            → 内置空间 w/mgr/claude/happy/ws（builtin=1，见 builtin-seed.ts）
//   2. src/web/frontend/data/commands.seed.json → 用户空间（item.space；缺省 default）
//   3. 面板 store JSON（JC_PANEL_DATA 或 <pkgRoot>/.tool/panel-commands.json）
//                              → 用户空间（与 seed 同构；store 是更新的真相）
//   4. ~/.jc 侧 commands.json（JC_COMMANDS_JSON 或 <JC_HOME>/commands.json）
//                              → 按 space/tags 映射空间，缺省 default
//   5. registry.json（getRegistryPath()）→ default 空间（exec/kind → target/type）
//
// 归档策略（关键差异，如实记录）：panel store 与 commands.json 导入后改名 *.migrated-<ts>.json
// （不删，对齐 nx-kv bootstrap.ts:439-470）；registry.json **不改名** —— mgr 命令组仍在实时
// 读写它（add/run/rm/rename 均走 registry.json），改名会直接打断既有工作路径；DB 侧按
// 「(namespace,name) 已存在则跳过」保证幂等，registry.json 留待 mgr 切 DB 后再归档。
// commands.seed.json 是仓库内文件（dist 未携带），是全新 DB 的初始用户命令源，不改名。
import { existsSync, readFileSync, renameSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import type { DbConnection } from './driver.js'
import { tx } from './tx.js'
import { seedBuiltin } from './builtin-seed.js'
import { getRegistryPath } from '../../shared/registry-paths.js'

// 旧面板/commands.json 的条目形态（seed.json v3 同构）。
interface LegacyItem {
  alias?: string
  name?: string
  space?: string
  desc?: string
  tags?: string[]
  type?: string
  strategy?: string
  failPolicy?: string
  fail_policy?: string
  target?: string
  cwd?: string
  env?: Record<string, string>
  timeout_ms?: number
  // commands.json（v1/v2）形态
  group?: string
}

const COMMAND_TYPES = new Set(['npx', 'npm', 'exe', 'script', 'combo', 'alias'])

// 包根定位：src 与 dist 都能向上找到含 je-cd package.json 的目录。
export function findPkgRoot(startDir?: string): string {
  let dir = startDir ?? dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'package.json'))) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf-8')) as { name?: string }
        if (pkg.name === 'je-cd') return dir
      } catch { /* 继续向上 */ }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return process.cwd()
}

export interface JsonSources {
  seedPath: string
  panelStorePath: string
  commandsJsonPath: string
}

export function jsonSourcesFromEnv(pkgRoot?: string): JsonSources {
  const root = pkgRoot ?? findPkgRoot()
  const jcHome = process.env.JC_HOME || join(process.env.USERPROFILE || process.env.HOME || '', '.jc')
  return {
    seedPath: process.env.JC_SEED_JSON || join(root, 'src', 'web', 'frontend', 'data', 'commands.seed.json'),
    panelStorePath: process.env.JC_PANEL_DATA || join(root, '.tool', 'panel-commands.json'),
    commandsJsonPath: process.env.JC_COMMANDS_JSON || join(jcHome, 'commands.json'),
  }
}

export interface ImportResult {
  importedByNamespace: Record<string, number>
  archived: string[]
}

// 在 bootstrap 主事务内调用（tx 嵌套 SAVEPOINT）。
// 返回「建议归档的文件清单」（调用方在事务提交后改名，fs 不进事务）。
export function importJsonSources(conn: DbConnection, sources: JsonSources): ImportResult {
  const result: ImportResult = { importedByNamespace: {}, archived: [] }

  tx(conn, () => {
    // 1. 内置空间（只读目录镜像）。
    seedBuiltin(conn)

    const now = Date.now()
    const ensureNs = (id: string): string => {
      conn
        .prepare('INSERT OR IGNORE INTO namespaces (id, builtin, created_at, updated_at) VALUES (?, 0, ?, ?)')
        .run(id, now, now)
      return id
    }

    const countOf = (id: string): number => result.importedByNamespace[id] ?? 0
    const bump = (id: string): void => {
      result.importedByNamespace[id] = countOf(id) + 1
    }

    // 通用导入：seed / panel store / commands.json 共用同一映射。
    const importItems = (items: LegacyItem[]): void => {
      for (const raw of items) {
        const name = String(raw.alias || raw.name || '').trim().toLowerCase()
        if (!name) continue
        const space = normalizeSpace(raw)
        ensureNs(space)
        const type = COMMAND_TYPES.has(raw.type || '') ? (raw.type as string) : 'exe'
        const tags = Array.isArray(raw.tags) ? raw.tags.map(t => String(t)) : []
        const info = conn
          .prepare(
            `INSERT OR IGNORE INTO commands
              (namespace_id, name, aliases, type, target, desc, tags, strategy, fail_policy, timeout_ms, cwd, env, created_at, updated_at)
             VALUES (?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            space,
            name,
            type,
            String(raw.target || ''),
            String(raw.desc || ''),
            JSON.stringify(tags),
            raw.strategy === 'parallel' ? 'parallel' : 'serial',
            raw.failPolicy === 'continue' || raw.fail_policy === 'continue' ? 'continue' : 'stop',
            Number(raw.timeout_ms) > 0 ? Number(raw.timeout_ms) : 60000,
            String(raw.cwd || ''),
            JSON.stringify(raw.env && typeof raw.env === 'object' ? raw.env : {}),
            now,
            now,
          )
        if (Number(info.changes) > 0) bump(space)
      }
    }

    // 2. seed（仓库内初始命令源）。
    if (existsSync(sources.seedPath)) {
      importItems(readItems(sources.seedPath))
    }
    // 3. 面板 store（更新的真相；导入后归档）。
    if (existsSync(sources.panelStorePath)) {
      importItems(readItems(sources.panelStorePath))
      result.archived.push(sources.panelStorePath)
    }
    // 4. ~/.jc/commands.json（#2 §3.4 的旧目录文件，若存在）。
    if (existsSync(sources.commandsJsonPath)) {
      importItems(readItems(sources.commandsJsonPath))
      result.archived.push(sources.commandsJsonPath)
    }
    // 5. registry.json → default 空间（kind → type，exec → target）。不改名（见文件头注释）。
    // 路径走 getRegistryPath()（JC_REGISTRY_PATH 优先，缺省平台目录），与 mgr 组同一数据源。
    const registryPath = getRegistryPath()
    if (existsSync(registryPath)) {
      const file = JSON.parse(readFileSync(registryPath, 'utf-8')) as {
        items?: Array<{ kind?: string; alias?: string; exec?: string; desc?: string }>
      }
      for (const item of file.items ?? []) {
        const name = String(item.alias || '').trim().toLowerCase()
        if (!name) continue
        ensureNs('default')
        const type = item.kind === 'npm' ? 'npx' : item.kind === 'py' ? 'script' : 'exe'
        const info = conn
          .prepare(
            `INSERT OR IGNORE INTO commands
              (namespace_id, name, aliases, type, target, desc, tags, strategy, fail_policy, timeout_ms, cwd, env, created_at, updated_at)
             VALUES ('default', ?, '[]', ?, ?, ?, '[]', 'serial', 'stop', 60000, '', '{}', ?, ?)`,
          )
          .run(name, type, String(item.exec || ''), String(item.desc || ''), now, now)
        if (Number(info.changes) > 0) bump('default')
      }
    }
  })

  return result
}

function readItems(path: string): LegacyItem[] {
  const file = JSON.parse(readFileSync(path, 'utf-8')) as { items?: LegacyItem[] } | LegacyItem[]
  const items = Array.isArray(file) ? file : (file.items ?? [])
  return Array.isArray(items) ? items : []
}

// 空间归一化：显式 space > 旧 group 字段 > 'default'（#2 §3.4）。
function normalizeSpace(raw: LegacyItem): string {
  const s = String(raw.space || raw.group || '').trim().toLowerCase()
  return s || 'default'
}

// 事务提交后执行：改名归档（不删）。改名失败只降级为警告 —— 数据已入库，幂等标志已写，
// 下次 bootstrap 不会重复导入；遗留文件保留原名即可。
export function archiveLegacyFiles(files: string[], log?: (msg: string) => void): void {
  const tag = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  for (const f of files) {
    if (!existsSync(f)) continue
    try {
      renameSync(f, `${f}.migrated-${tag}.json`)
    } catch (e) {
      log?.(`[jc] 归档失败（保留原文件）: ${f}: ${(e as Error).message}`)
    }
  }
}
