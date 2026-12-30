// src/core/caps/fs.ts
// fs 域 Capability（13 个 hook）：文件 / 目录操作。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/，含 cpDir/searchDir 等 helper。
import fs from 'fs'
import path from 'path'
import { cliText } from '../../shared/output.js'
import { confirm } from '../../shared/registry-confirm.js'
import type { Capability } from '../capabilities.js'

async function executeLs(args: string[]): Promise<void> {
  const dir = args[0] || '.'
  try {
    const items = fs.readdirSync(dir, { withFileTypes: true })
    for (const item of items) {
      const fullPath = path.join(dir, item.name)
      let stat: fs.Stats | null = null
      try { stat = fs.statSync(fullPath) } catch { /* ignore */ }
      if (item.isDirectory()) {
        console.log(`[DIR]  ${item.name}${stat ? `  (${stat.size} bytes)` : ''}`)
      } else if (item.isSymbolicLink()) {
        const target = fs.readlinkSync(fullPath)
        console.log(`[LNK]  ${item.name} -> ${target}`)
      } else {
        console.log(`[FILE] ${item.name}${stat ? `  (${stat.size} bytes)` : ''}`)
      }
    }
  } catch (e: any) {
    console.error(`读取目录失败: ${e.message}`)
  }
}

async function executePwd(_args: string[]): Promise<void> {
  console.log(process.cwd())
}

async function executeCd(args: string[]): Promise<void> {
  const dir = args[0]
  if (!dir) {
    console.log(`当前目录: ${process.cwd()}`)
    return
  }
  try {
    process.chdir(dir)
    console.log(`已切换到: ${process.cwd()}`)
  } catch (e: any) {
    console.error(`切换目录失败: ${e.message}`)
  }
}

async function executeRm(args: string[]): Promise<void> {
  const dir = args[0]
  if (!dir) {
    console.log(cliText('用法: {cli} w rm <directory>'))
    return
  }
  try {
    if (!fs.existsSync(dir)) {
      console.error(`目录不存在: ${dir}`)
      return
    }
    const ok = await confirm(`确认删除目录 "${dir}"? (y/N) `)
    if (!ok) {
      console.log('已取消')
      return
    }
    fs.rmSync(dir, { recursive: true, force: true })
    console.log(`已删除目录: ${dir}`)
  } catch (e: any) {
    console.error(`删除失败: ${e.message}`)
  }
}

async function executeDel(args: string[]): Promise<void> {
  const file = args[0]
  if (!file) {
    console.log(cliText('用法: {cli} w del <file>'))
    return
  }
  try {
    fs.unlinkSync(file)
    console.log(`已删除: ${file}`)
  } catch (e: any) {
    console.error(`删除失败: ${e.message}`)
  }
}

async function executeMkdir(args: string[]): Promise<void> {
  const dir = args[0]
  if (!dir) {
    console.log(cliText('用法: {cli} w mkdir <directory>'))
    return
  }
  try {
    fs.mkdirSync(dir, { recursive: true })
    console.log(`已创建目录: ${dir}`)
  } catch (e: any) {
    console.error(`创建目录失败: ${e.message}`)
  }
}

async function executeTouch(args: string[]): Promise<void> {
  const file = args[0]
  if (!file) {
    console.log(cliText('用法: {cli} w touch <file>'))
    return
  }
  try {
    if (fs.existsSync(file)) {
      const now = new Date()
      fs.utimesSync(file, now, now)
      console.log(`已更新: ${file}`)
    } else {
      const dir = path.dirname(file)
      if (dir && !fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
      fs.writeFileSync(file, '', 'utf8')
      console.log(`已创建: ${file}`)
    }
  } catch (e: any) {
    console.error(`操作失败: ${e.message}`)
  }
}

function cpDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true })
  const items = fs.readdirSync(src)
  for (const item of items) {
    const srcPath = path.join(src, item)
    const destPath = path.join(dest, item)
    if (fs.statSync(srcPath).isDirectory()) {
      cpDir(srcPath, destPath)
    } else {
      fs.copyFileSync(srcPath, destPath)
    }
  }
}

async function executeCp(args: string[]): Promise<void> {
  const src = args[0]
  const dest = args[1]
  if (!src || !dest) {
    console.log(cliText('用法: {cli} w cp <source> <destination>'))
    return
  }
  try {
    const srcStat = fs.statSync(src)
    if (srcStat.isDirectory()) {
      cpDir(src, dest)
    } else {
      const destDir = path.dirname(dest)
      if (destDir && !fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true })
      }
      fs.copyFileSync(src, dest)
    }
    console.log(`已复制: ${src} -> ${dest}`)
  } catch (e: any) {
    console.error(`复制失败: ${e.message}`)
  }
}

async function executeMv(args: string[]): Promise<void> {
  const src = args[0]
  const dest = args[1]
  if (!src || !dest) {
    console.log(cliText('用法: {cli} w mv <source> <destination>'))
    return
  }
  try {
    const destDir = path.dirname(dest)
    if (destDir && !fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true })
    }
    fs.renameSync(src, dest)
    console.log(`已移动/重命名: ${src} -> ${dest}`)
  } catch (e: any) {
    console.error(`移动失败: ${e.message}`)
  }
}

function searchDir(dir: string, pattern: string, results: string[]): void {
  try {
    const items = fs.readdirSync(dir)
    for (const item of items) {
      const fullPath = path.join(dir, item)
      try {
        const stat = fs.statSync(fullPath)
        if (item.toLowerCase().includes(pattern.toLowerCase())) {
          results.push(fullPath)
        }
        if (stat.isDirectory()) {
          searchDir(fullPath, pattern, results)
        }
      } catch { /* skip unreadable */ }
    }
  } catch { /* skip unreadable */ }
}

async function executeFind(args: string[]): Promise<void> {
  const pattern = args[0]
  const rootDir = args[1] || '.'
  if (!pattern) {
    console.log(cliText('用法: {cli} w find <pattern> [rootDir]'))
    return
  }
  console.log(`在 ${rootDir} 中搜索 "${pattern}"...`)
  const results: string[] = []
  searchDir(rootDir, pattern, results)
  if (results.length === 0) {
    console.log('未找到匹配项')
    return
  }
  for (const r of results) {
    console.log(r)
  }
  console.log(`\n共 ${results.length} 个匹配`)
}

function getDirSize(dir: string): number {
  let total = 0
  try {
    const items = fs.readdirSync(dir)
    for (const item of items) {
      const fullPath = path.join(dir, item)
      try {
        const stat = fs.statSync(fullPath)
        if (stat.isDirectory()) {
          total += getDirSize(fullPath)
        } else {
          total += stat.size
        }
      } catch { /* skip */ }
    }
  } catch { /* skip */ }
  return total
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

async function executeSize(args: string[]): Promise<void> {
  const target = args[0] || '.'
  try {
    const stat = fs.statSync(target)
    if (stat.isDirectory()) {
      console.log(`正在计算 "${target}" 的大小...`)
      const size = getDirSize(target)
      console.log(`目录大小: ${formatBytes(size)}`)
    } else {
      console.log(`${target}: ${formatBytes(stat.size)}`)
    }
  } catch (e: any) {
    console.error(`获取大小失败: ${e.message}`)
  }
}

function printTree(dir: string, prefix: string = ''): void {
  let items: string[] = []
  try {
    items = fs.readdirSync(dir)
  } catch { return }
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    const fullPath = path.join(dir, item)
    const isLast = i === items.length - 1
    const connector = isLast ? '└── ' : '├── '
    console.log(prefix + connector + item)
    try {
      if (fs.statSync(fullPath).isDirectory()) {
        const ext = isLast ? '    ' : '│   '
        printTree(fullPath, prefix + ext)
      }
    } catch { /* skip */ }
  }
}

async function executeDtree(args: string[]): Promise<void> {
  const dir = args[0] || '.'
  console.log(dir)
  printTree(dir)
}

async function executeLn(args: string[]): Promise<void> {
  const target = args[0]
  const linkPath = args[1]
  if (!target || !linkPath) {
    console.log(cliText('用法: {cli} w ln <target> <link>'))
    return
  }
  try {
    const absTarget = path.resolve(target)
    const absLink = path.resolve(linkPath)
    const isDir = fs.statSync(absTarget).isDirectory()
    if (process.platform === 'win32' && isDir) {
      fs.symlinkSync(absTarget, absLink, 'junction')
    } else {
      fs.symlinkSync(absTarget, absLink)
    }
    console.log(`已创建链接: ${absLink} -> ${absTarget}`)
  } catch (e: any) {
    console.error(`创建链接失败: ${e.message}`)
  }
}

export const fsLsCap: Capability = { parse: () => null, run: (_c, a) => executeLs(a) }
export const fsPwdCap: Capability = { parse: () => null, run: (_c, a) => executePwd(a) }
export const fsCdCap: Capability = { parse: () => null, run: (_c, a) => executeCd(a) }
export const fsRmCap: Capability = { parse: () => null, run: (_c, a) => executeRm(a) }
export const fsDelCap: Capability = { parse: () => null, run: (_c, a) => executeDel(a) }
export const fsMkdirCap: Capability = { parse: () => null, run: (_c, a) => executeMkdir(a) }
export const fsTouchCap: Capability = { parse: () => null, run: (_c, a) => executeTouch(a) }
export const fsCpCap: Capability = { parse: () => null, run: (_c, a) => executeCp(a) }
export const fsMvCap: Capability = { parse: () => null, run: (_c, a) => executeMv(a) }
export const fsFindCap: Capability = { parse: () => null, run: (_c, a) => executeFind(a) }
export const fsSizeCap: Capability = { parse: () => null, run: (_c, a) => executeSize(a) }
export const fsDtreeCap: Capability = { parse: () => null, run: (_c, a) => executeDtree(a) }
export const fsLnCap: Capability = { parse: () => null, run: (_c, a) => executeLn(a) }
