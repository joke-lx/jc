// src/modules/ws/types.ts
// ws 组（workspace 快捷路径）的数据结构。
// 与 mgr 的 RegistryItem 不同：ws 项没有 kind/exec/sourceVerifiedAt 等管理元数据
// —— 它只是 "alias → 本地路径" 的书签。最简 schema。

export interface WsItem {
  alias: string       // 全小写，唯一键（与 mgr alias 共享 ALIAS_RE 规则）
  path: string        // 工作区绝对路径（由调用方保证存在，但 add 时验证一次）
  desc: string        // 可选描述，空字符串合法
  createdAt: string   // ISO 时间戳，加项时一次写入
}

// alias 格式：与 mgr 共享 ^[a-z0-9][a-z0-9_-]{0,31}$，小写化后写入。
// 这里不复用 mgr 的 ALIAS_RE —— ws 是独立命名空间，但规则保持一致避免用户心智负担。
export const WS_ALIAS_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/

export interface WsFile {
  version: 1
  items: WsItem[]
}