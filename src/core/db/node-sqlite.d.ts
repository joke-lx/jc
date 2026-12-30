// src/core/db/node-sqlite.d.ts
// node:sqlite 最小类型声明（@types/node@20 不含；运行时为 Node ≥22.13 的实验特性）。
// 只声明本仓库用到的面：DatabaseSync（exec/prepare/close）与 StatementSync（run/get/all）。
declare module 'node:sqlite' {
  export interface RunResult {
    changes: number | bigint
    lastInsertRowid: number | bigint
  }

  export interface StatementSync {
    run(...params: unknown[]): RunResult
    get(...params: unknown[]): unknown
    all(...params: unknown[]): unknown[]
  }

  export class DatabaseSync {
    constructor(path: string, options?: { open?: boolean; readOnly?: boolean; allowExtension?: boolean })
    exec(sql: string): void
    prepare(sql: string): StatementSync
    close(): void
  }

  export class DatabaseSyncConstructor extends DatabaseSync {}
  export { DatabaseSync as Database }
}
