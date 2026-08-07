// src/core/toml.ts
// builtin.toml 加载 + schema 校验。
//
// 职责：
// 1. 引入 src/core/builtin.toml（tsup loader: { '.toml': 'text' }，bundle 进 dist）。
// 2. smol-toml 解析成对象。
// 3. 对每条 [[command]] 跑 capabilities[hook].parse(with) —— 加载期全量校验
//    （= mgr doctor 的检查点），配置错误在启动时暴露，不是执行到那条命令才炸。
import { parse } from 'smol-toml'
import { existsSync, readFileSync } from 'fs'
import { getCapability } from './capabilities.js'
import { getBuiltinConfigPath, ensureBuiltinConfigDir } from '../shared/config/paths.js'
import type { TOMLCommand, TOMLCategory } from './types.js'

// 用 `?raw` 把 builtin.toml 内容作为字符串导入。
// - tsup 构建：esbuild 原生支持 `?raw`（loader: { '.toml': 'text' } 已配）。
// - vitest 测试：Vite 原生支持 `?raw` 后缀，直接返回文件内容字符串。
// 这消除了"dist 里没有 .toml 文件"（readFileSync 找不到）和
// "vitest 把 .toml 当资产返回 URL" 两个坑。
import builtinText from './builtin.toml?raw'

// 从 TOML 文档里提取 [[command]] 数组并校验。
// smol-toml 把 `[[command]]` 解析成 doc.command（数组）。
export function parseBuiltinCommands(raw: string): TOMLCommand[] {
  let doc: Record<string, unknown>
  try {
    doc = parse(raw) as Record<string, unknown>
  } catch (e) {
    throw new Error(`builtin.toml 解析失败: ${(e as Error).message}`)
  }
  const cmds = Array.isArray(doc.command) ? doc.command : []
  const result: TOMLCommand[] = []
  for (const c of cmds) {
    if (!c || typeof c !== 'object') throw new Error(`[[command]] 项必须是对象: ${JSON.stringify(c)}`)
    const cmd = c as TOMLCommand
    // 必填校验：name / group / description / hook
    if (!cmd.name || typeof cmd.name !== 'string') throw new Error(`[[command]] 缺 name`)
    if (!cmd.group || typeof cmd.group !== 'string') throw new Error(`[[command]] ${cmd.name} 缺 group`)
    if (!cmd.description || typeof cmd.description !== 'string') throw new Error(`[[command]] ${cmd.name} 缺 description`)
    if (!cmd.hook || typeof cmd.hook !== 'string') throw new Error(`[[command]] ${cmd.name} 缺 hook`)
    // hook 必须已注册 + with 通过能力自身的 parse 校验
    const cap = getCapability(cmd.hook)
    cap.parse(cmd.with)   // 加载期校验，抛错 = 配置错误
    result.push(cmd)
  }
  return result
}

// 加载 builtin.toml：优先读用户盘（%APPDATA%\jc\builtin.toml 或 $XDG_CONFIG_HOME/jc/），
// 无则 fallback 嵌入式默认（src/core/builtin.toml 由 tsup/vitest ?raw 打包）。
// 用户可改盘文件以扩展 / 覆盖命令；postinstall 阶段把默认拷到盘上。
// 盘文件存在但解析失败 → log 警告 + fallback 嵌入（不阻断启动）。
export function loadBuiltinCommands(): TOMLCommand[] {
  const p = getBuiltinConfigPath()
  if (existsSync(p)) {
    try {
      return parseBuiltinCommands(readFileSync(p, 'utf-8'))
    } catch (e) {
      console.warn(`[jc] 内置 builtin.toml 解析失败 (${p}): ${(e.message as Error).message}，fallback 嵌入式默认`)
    }
  }
  return parseBuiltinCommands(builtinText)
}

// 从 TOML 文档里提取 [[category]] 数组并校验。
// smol-toml 把 `[[category]]` 解析成 doc.category（数组）。
export function parseBuiltinCategories(raw: string): TOMLCategory[] {
  let doc: Record<string, unknown>
  try {
    doc = parse(raw) as Record<string, unknown>
  } catch (e) {
    throw new Error(`builtin.toml 解析失败: ${(e as Error).message}`)
  }
  const cats = Array.isArray(doc.category) ? doc.category : []
  const result: TOMLCategory[] = []
  for (const c of cats) {
    if (!c || typeof c !== 'object') throw new Error(`[[category]] 项必须是对象: ${JSON.stringify(c)}`)
    const cat = c as TOMLCategory
    if (!cat.name || typeof cat.name !== 'string') throw new Error(`[[category]] 缺 name`)
    if (!cat.group || typeof cat.group !== 'string') throw new Error(`[[category]] ${cat.name} 缺 group`)
    if (typeof cat.description !== 'string') throw new Error(`[[category]] ${cat.name} 缺 description`)
    result.push(cat)
  }
  return result
}

// 加载 builtin.toml 的展示分组：优先读用户盘，无则 fallback 嵌入式默认。
// 盘文件存在但解析失败 → log 警告 + fallback（不阻断启动）。
export function loadBuiltinCategories(): TOMLCategory[] {
  const p = getBuiltinConfigPath()
  if (existsSync(p)) {
    try {
      return parseBuiltinCategories(readFileSync(p, 'utf-8'))
    } catch (e) {
      console.warn(`[jc] 内置 builtin.toml 解析失败 (${p}): ${(e as Error).message}，fallback 嵌入式默认`)
    }
  }
  return parseBuiltinCategories(builtinText)
}
