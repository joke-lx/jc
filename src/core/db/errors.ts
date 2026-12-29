// src/core/db/errors.ts
// Lite DB 错误码（对齐 #2 §6.5：CODES / HTTP_STATUS / EXIT_CODE）。
// 迁移失败是唯一非 1 退出码（STORE_MIGRATION_FAILED = 2），脚本据此重试。

export type StoreErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BLOCKED'
  | 'INTERNAL'
  | 'STORE_MIGRATION_FAILED'

export const HTTP_STATUS: Record<StoreErrorCode, number> = {
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BLOCKED: 409,
  INTERNAL: 500,
  STORE_MIGRATION_FAILED: 500,
}

export const EXIT_CODE: Record<StoreErrorCode, number> = {
  INVALID_INPUT: 1,
  NOT_FOUND: 1,
  CONFLICT: 1,
  BLOCKED: 1,
  INTERNAL: 1,
  STORE_MIGRATION_FAILED: 2,
}

// 业务错误：带 code，CLI/HTTP 按 code 映射状态与退出码，渲染只读 message。
export class StoreError extends Error {
  readonly code: StoreErrorCode
  constructor(code: StoreErrorCode, message: string) {
    super(message)
    this.name = 'StoreError'
    this.code = code
  }
}

export function isStoreError(e: unknown): e is StoreError {
  return e instanceof StoreError
}
