// src/modules/commands/ui/wire.ts
// 面板 wire 形态：service 层的行 ↔ 面板字段的映射。
//
// 归位理由（对齐 nx-kv 的 modules/<domain>/ui/ = 前端侧 UI 逻辑）：
// 面板字段名（alias / space / desc / tags / type / strategy / failPolicy …）是**前端契约**，
// 不是领域模型。放在域内 ui/，runtime/api.ts 只做路由，不必知道字段名。
import type { CommandRow } from '../infra/repo.js'
import type { CommandInput } from '../service.js'

// service 行 → 面板 wire 形态：保留面板字段名（alias/space/desc/tags/type/strategy/failPolicy/…），
// 新增 builtin 与 copy（每行复制串 = 纯命令 jc <space> <cmd>，#5 §2.4）。
export function toWire(row: CommandRow): Record<string, unknown> {
  return {
    alias: row.name,
    name: row.name,
    space: row.namespace_id,
    builtin: row.builtin === 1,
    type: row.type,
    target: row.target,
    desc: row.desc,
    tags: row.tags,
    strategy: row.strategy,
    failPolicy: row.fail_policy,
    cwd: row.cwd,
    copy: `jc ${row.namespace_id} ${row.name}`,
  }
}

export function fromWire(raw: Record<string, unknown>): CommandInput {
  return {
    space: raw.space === undefined ? undefined : String(raw.space || 'default'),
    name: raw.name === undefined ? undefined : String(raw.name ?? ''),
    alias: raw.alias === undefined ? undefined : String(raw.alias ?? ''),
    type: raw.type === undefined ? undefined : String(raw.type),
    target: raw.target === undefined ? undefined : String(raw.target),
    desc: raw.desc === undefined ? undefined : String(raw.desc),
    tags: Array.isArray(raw.tags) ? (raw.tags as unknown[]).map(String) : undefined,
    strategy: raw.strategy === undefined ? undefined : String(raw.strategy),
    failPolicy: raw.failPolicy === undefined ? undefined : String(raw.failPolicy),
    cwd: raw.cwd === undefined ? undefined : String(raw.cwd),
  }
}
