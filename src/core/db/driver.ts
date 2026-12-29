// src/core/db/driver.ts
// node:sqlite 唯一封装点（#2 §3.1/§3.2）：
// - DatabaseSync 同步 API；Node ≥22.13 提供（本机 22.23.2 已验证）。
// - 连接级 PRAGMA：journal_mode=WAL / foreign_keys=ON / busy_timeout=5000 / synchronous=NORMAL。
// - WAL 切换窗口的 SQLITE_BUSY 由 openAndBootstrap 的重试覆盖。
import { mkdirSync } from 'fs'
import { dirname } from 'path'

// node:sqlite 唯一引用点。经 process.getBuiltinModule 加载（Node ≥22.3）：
// - 静态 `import 'node:sqlite'` 会被 vite-node 与 esbuild 双双剥掉 node: 前缀（实验内置模块
//   不在它们的内置清单里），产物变成 `import 'sqlite'` 直接炸；
// - createRequire(...).require 也会被 esbuild 重写成同样的静态 import；
// - getBuiltinModule 是运行期调用，两条工具链都不会碰它。Node <22.13 在这里响亮失败。
function loadSqlite(): typeof import('node:sqlite') {
  const mod = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.('node:sqlite')
  if (!mod) {
    throw new Error('node:sqlite 不可用：jc 的 Lite DB 需要 Node ≥22.13（当前 ' + process.version + '）')
  }
  return mod as typeof import('node:sqlite')
}

const sqlite = loadSqlite()
const DatabaseSync = sqlite.DatabaseSync

export type DbConnection = DatabaseSync

// SQLITE_BUSY / SQLITE_BUSY_SNAPSHOT 等 transient 错误识别（重试判据）。
export function isBusyError(e: unknown): boolean {
  const msg = (e as Error)?.message ?? String(e)
  return /SQLITE_BUSY|database is locked|database table is locked/i.test(msg)
}

export function isReadOnlyError(e: unknown): boolean {
  const msg = (e as Error)?.message ?? String(e)
  return /SQLITE_READONLY|attempt to write a readonly database/i.test(msg)
}

// 打开连接并设置连接级 PRAGMA（每个连接都要设，#2 §3.2）。
// 文件不存在时 DatabaseSync 自动创建；父目录缺了这里补齐。
export function openDb(dbPath: string): DbConnection {
  mkdirSync(dirname(dbPath), { recursive: true })
  const conn = new DatabaseSync(dbPath) as unknown as DbConnection
  conn.exec('PRAGMA journal_mode = WAL;')
  conn.exec('PRAGMA foreign_keys = ON;')
  conn.exec('PRAGMA busy_timeout = 5000;')
  conn.exec('PRAGMA synchronous = NORMAL;')
  return conn
}

// 读 user_version。
export function getUserVersion(conn: DbConnection): number {
  const row = conn.prepare('PRAGMA user_version').get() as { user_version: number }
  return Number(row.user_version)
}

export function countTables(conn: DbConnection): number {
  const row = conn
    .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .get() as { n: number }
  return Number(row.n)
}

// meta 表读写（bootstrap 与迁移链共用）。
export function getMeta(conn: DbConnection, key: string): string | null {
  const row = conn.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? row.value : null
}

export function setMeta(conn: DbConnection, key: string, value: string): void {
  conn
    .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}
