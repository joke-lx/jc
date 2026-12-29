// src/core/db/paths.ts
// jc.db 物理位置解析（#2 §3.4 单点，对齐 nx-kv src/core/paths.ts 的 env 口径）：
//   1. JC_DB —— 最优先（测试/面板隔离用）。
//   2. JC_REGISTRY_STORE —— 旧 JSON 隔离变量；映射为 dirname(<v>)/jc.db
//      （等价 nx-kv NX_KV_LOCALTASK_STORE → nxkv.db）。
//   3. 默认 <JC_HOME>/jc.db，JC_HOME 缺省 homedir()/.jc（#2 §6.4 定稿）。
import { homedir } from 'os'
import { dirname, join } from 'path'

export const DB_FILE_NAME = 'jc.db'

export function jcHome(): string {
  const explicit = process.env.JC_HOME
  if (explicit) return explicit
  return join(homedir(), '.jc')
}

export function dbPathFromEnv(): string {
  const explicit = process.env.JC_DB
  if (explicit) return explicit
  const legacyStore = process.env.JC_REGISTRY_STORE
  if (legacyStore) return join(dirname(legacyStore), DB_FILE_NAME)
  return join(jcHome(), DB_FILE_NAME)
}

export function backupsDirFromEnv(): string {
  const explicit = process.env.JC_BACKUPS
  if (explicit) return explicit
  return join(jcHome(), 'backups')
}
