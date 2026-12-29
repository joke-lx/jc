// src/core/db/bootstrap.ts
// 首启与打开（#2 §3.4，对齐 nx-kv bootstrap.ts 口径）：
//   探测（只读连接不写）→ BEGIN IMMEDIATE 双检 → 迁移 → JSON 导入 → 归档。
// 防护：
//   - meta.store_kind 缺失或不是 'sqlite' → 拒绝启动（绝不把别人的 SQLite 改名当自己的库）。
//   - user_version > CURRENT_SCHEMA_VERSION → 拒绝降级写。
//   - 并发首启：isBusyError/isReadOnlyError 退避重试（40*(attempt+1) ms，最多 6 次）。
// meta 必需键：store_kind='sqlite' / schema_version='1' / created_by / migrated_from_json_at。
import { existsSync } from 'fs'
import { openDb, countTables, getMeta, setMeta, getUserVersion, isBusyError, isReadOnlyError } from './driver.js'
import type { DbConnection } from './driver.js'
import { tx } from './tx.js'
import { CURRENT_SCHEMA_VERSION, runMigrations } from './migrate.js'
import { importJsonSources, archiveLegacyFiles, jsonSourcesFromEnv } from './import-json.js'
import { dbPathFromEnv } from './paths.js'
import { StoreError } from './errors.js'

export const CREATED_BY = 'jc/0.5.0'

export interface OpenOptions {
  dbPath?: string
  pkgRoot?: string
  /** 单测注入：跳过 TOML/TOML 侧内置种子行 */
  log?: (msg: string) => void
}

// 打开并确保库可用（建库/迁移/导入全在这）。连接进程内复用由 service 层管理。
export function openAndBootstrap(opts: OpenOptions = {}): DbConnection {
  const dbPath = opts.dbPath ?? dbPathFromEnv()
  let lastErr: unknown
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return openOnce(dbPath, opts)
    } catch (e) {
      if ((isBusyError(e) || isReadOnlyError(e)) && attempt < 5) {
        lastErr = e
        busySleep(40 * (attempt + 1))
        continue
      }
      throw e
    }
  }
  throw lastErr
}

function openOnce(dbPath: string, opts: OpenOptions): DbConnection {
  const conn = openDb(dbPath)
  const before = countTables(conn)

  if (before === 0) {
    // 空库：首启。BEGIN IMMEDIATE 内双检，两个进程同时首启只有一个真正建库。
    let archived: string[] = []
    tx(conn, () => {
      if (countTables(conn) > 0) return
      runMigrations(conn, 0)
      setMeta(conn, 'store_kind', 'sqlite')
      setMeta(conn, 'schema_version', '1')
      setMeta(conn, 'created_by', CREATED_BY)
      const result = importJsonSources(conn, jsonSourcesFromEnv(opts.pkgRoot))
      setMeta(conn, 'migrated_from_json_at', String(Date.now()))
      archived = result.archived
    })
    // fs 归档在事务 COMMIT 后做（fs 不进事务）；改名失败只降级为警告，不回滚已提交的数据。
    archiveLegacyFiles(archived, opts.log)
    return conn
  }

  // 已有表：校验身份与版本（拒串库 / 拒降级）。校验失败关闭连接再抛（不留泄漏的句柄）。
  try {
    const hasMeta = conn
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
      .get()
    if (!hasMeta) {
      throw new StoreError('STORE_MIGRATION_FAILED', `库身份校验失败 (${dbPath}): 缺少 meta 表，不是 jc 的 sqlite 库`)
    }
    const kind = getMeta(conn, 'store_kind')
    if (kind !== 'sqlite') {
      throw new StoreError('STORE_MIGRATION_FAILED', `库身份校验失败 (${dbPath}): meta.store_kind='${kind ?? '(缺失)'}'，不是 jc 的 sqlite 库`)
    }
    const uv = getUserVersion(conn)
    if (uv > CURRENT_SCHEMA_VERSION) {
      throw new StoreError('STORE_MIGRATION_FAILED', `库版本高于本程序 (${dbPath}): user_version=${uv} > ${CURRENT_SCHEMA_VERSION}，拒绝降级写`)
    }
    if (uv < CURRENT_SCHEMA_VERSION) {
      // 未来版本链在此扩展：先 VACUUM INTO 备份再 runMigrations(conn, uv)。
      throw new StoreError('STORE_MIGRATION_FAILED', `库版本落后 (${dbPath}): user_version=${uv} < ${CURRENT_SCHEMA_VERSION}，需升级迁移`)
    }
    return conn
  } catch (e) {
    try { conn.close() } catch { /* 忽略关闭错误 */ }
    throw e
  }
}

function busySleep(ms: number): void {
  const shared = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(shared), 0, 0, ms)
}

// 只读探测：文件存在且已有 jc 表（供诊断/测试用，不在写路径上）。
export function probeStore(dbPath: string): { exists: boolean; tables: number; storeKind: string | null; userVersion: number } {
  if (!existsSync(dbPath)) return { exists: false, tables: 0, storeKind: null, userVersion: 0 }
  const conn = openDb(dbPath)
  try {
    return {
      exists: true,
      tables: countTables(conn),
      storeKind: countTables(conn) > 0 ? getMeta(conn, 'store_kind') : null,
      userVersion: getUserVersion(conn),
    }
  } finally {
    conn.close()
  }
}
