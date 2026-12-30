// src/modules/ws/infra/store.ts
// ws 组的磁盘持久化层。结构与 src/modules/mgr/infra/registry-store.ts 同构（读/写/原子改），
// 但只暴露给 ws 命令，刻意不与 registry store 共享 —— 防止 ws 写入时被 mgr doctor
// 误扫，反之亦然。两套 store 未来若要合并，应在 schema 层做而不是在 store 层。
import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs'
import { getWsPath, ensureWsDir } from '../paths.js'
import type { WsFile, WsItem } from '../types.js'

// 读 workspaces：缺失或空文件都返回空 ws（让首次 `jc ws ls` 无需先 add）。
export function readWs(): WsFile {
  const path = getWsPath()
  if (!existsSync(path)) return { version: 1, items: [] }
  const raw = readFileSync(path, 'utf-8')
  if (!raw.trim()) return { version: 1, items: [] }
  return JSON.parse(raw) as WsFile
}

// 原子写：tmp + renameSync，理由与 registry.writeRegistry 一致。
export function writeWs(file: WsFile): void {
  ensureWsDir()
  const path = getWsPath()
  const tmp = path + '.tmp'
  writeFileSync(tmp, JSON.stringify(file, null, 2), 'utf-8')
  renameSync(tmp, path)
}

function withFile(mutator: (file: WsFile) => WsFile): void {
  const file = readWs()
  writeWs(mutator(file))
}

export function getWsItem(alias: string): WsItem | undefined {
  return readWs().items.find(i => i.alias === alias)
}

export function listWsItems(): WsItem[] {
  return readWs().items
}

export function addWsItem(item: WsItem): void {
  withFile(f => ({ version: 1, items: [...f.items, item] }))
}

export function removeWsItem(alias: string): void {
  withFile(f => ({ version: 1, items: f.items.filter(i => i.alias !== alias) }))
}

// 按 alias 修改一项；patch 中的字段被合入，缺省字段保留原值。
// path 与 desc 都可选；至少传一个才有意义（由 edit handler 校验）。
export function editWsItem(alias: string, patch: { path?: string; desc?: string }): void {
  withFile(f => ({
    version: 1,
    items: f.items.map(i => i.alias === alias ? {
      ...i,
      path: patch.path ?? i.path,
      desc: patch.desc ?? i.desc,
    } : i),
  }))
}