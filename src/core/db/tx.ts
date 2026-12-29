// src/core/db/tx.ts
// 同步事务（#2 §3.5，对齐 nx-kv src/core/db/tx.ts 口径）：
// - node:sqlite 是同步 API，事务体必须同步；事务体返回 Promise 立即抛 TypeError，
//   防止「事务已提交、异步体还在跑」的静默丢写。
// - 嵌套事务自动 SAVEPOINT。
// - SQLITE_BUSY 顶层退避 3 次（25*attempt ms）。
// - 异步 I/O（spawn / fs / 网络）必须在事务外，事务内只写库。
import { isBusyError } from './driver.js'
import type { DbConnection } from './driver.js'

export interface TxOptions {
  mode?: 'DEFERRED' | 'IMMEDIATE' | 'EXCLUSIVE'
}

let depth = 0

function isThenable(v: unknown): boolean {
  return typeof (v as { then?: unknown })?.then === 'function'
}

export function tx<T>(conn: DbConnection, fn: () => T, opts: TxOptions = {}): T {
  if (isThenable(fn as unknown)) {
    throw new TypeError('tx() 事务体必须同步：传入 async 函数会被拒绝，防止静默丢写')
  }
  if (depth === 0) {
    // 顶层事务：带退避重试。
    let lastErr: unknown
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return runOnce(conn, fn, opts.mode ?? 'IMMEDIATE')
      } catch (e) {
        if (isBusyError(e) && attempt < 2) {
          lastErr = e
          busySleep(25 * (attempt + 1))
          continue
        }
        throw e
      }
    }
    throw lastErr
  }
  // 嵌套：SAVEPOINT，不再重试（外层已重试）。
  conn.exec('SAVEPOINT sp')
  depth++
  try {
    const out = fn()
    depth--
    conn.exec('RELEASE sp')
    return out
  } catch (e) {
    depth--
    try { conn.exec('ROLLBACK TO sp') } catch { /* 连接已坏时忽略 */ }
    try { conn.exec('RELEASE sp') } catch { /* 同上 */ }
    throw e
  }
}

function runOnce<T>(conn: DbConnection, fn: () => T, mode: string): T {
  conn.exec(`BEGIN ${mode}`)
  depth++
  try {
    const out = fn()
    if (isThenable(out)) {
      throw new TypeError('tx() 事务体必须同步：返回 Promise 会被拒绝，防止静默丢写')
    }
    depth--
    conn.exec('COMMIT')
    return out
  } catch (e) {
    depth--
    try { conn.exec('ROLLBACK') } catch { /* COMMIT 后不再回滚 */ }
    throw e
  }
}

function busySleep(ms: number): void {
  const shared = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(shared), 0, 0, ms)
}
