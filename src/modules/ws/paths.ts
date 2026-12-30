// src/modules/ws/paths.ts
// ws 组（workspace 快捷路径）的物理位置解析。
// 设计动机：与 mgr 的 registry.json 分文件 — 避免 workspaces 数据被 mgr doctor 误判；
// 同时 workspaces 是高频读写（每次 jc ws code <alias> 都查），独立 IO 也方便未来
// 改目录式（每 alias 一个文件 + bin/）而不影响 registry。
import { mkdirSync } from 'fs'
import { join } from 'path'
import { META } from '../../shared/meta.js'

// 解析 workspaces.json 的绝对路径。
// 优先级（与 registry 一致：env 覆盖默认；XDG 优先于平台默认）：
//   1. JC_WS_PATH —— 用户显式指定
//   2. XDG_CONFIG_HOME —— 跨平台事实标准
//   3. Windows APPDATA / Unix ~/.config —— 平台默认
export function getWsPath(): string {
  const jc = process.env.JC_WS_PATH
  if (jc) return jc
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg) return join(xdg, META.dataDirName, 'workspaces.json')
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming')
    return join(base, META.dataDirName, 'workspaces.json')
  }
  const base = join(process.env.HOME || '', '.config')
  return join(base, META.dataDirName, 'workspaces.json')
}

export function ensureWsDir(): void {
  const file = getWsPath()
  const parent = file.replace(/workspaces\.json$/, '')
  mkdirSync(parent, { recursive: true })
}