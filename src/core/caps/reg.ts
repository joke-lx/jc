// src/core/caps/reg.ts
// reg 域 Capability（4 个 hook）：注册表查询 / 写入 / 删除 / 搜索（仅 Windows）。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/。
import { execSync } from 'child_process'
import { cliText } from '../../shared/output.js'
import type { Capability } from '../capabilities.js'

function requireWin(): void {
  if (process.platform !== 'win32') { console.error('❌ 此命令仅支持 Windows'); process.exit(3) }
}

async function executeReg(args: string[]): Promise<void> {
  requireWin()
  const path = args[0] || 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
  try {
    console.log(execSync(`reg query "${path}"`, { encoding: 'utf8' }))
  } catch {
    console.log(`路径不存在: ${path}`)
  }
}

async function executeRegset(args: string[]): Promise<void> {
  requireWin()
  const path = args[0]
  const name = args[1]
  const value = args.slice(2).join(' ')
  if (!path || !name) { console.error(cliText('❌ 用法: {cli} w regset <path> <name> <value>')); process.exit(1) }
  execSync(`reg add "${path}" /v "${name}" /d "${value}" /f`, { stdio: 'inherit' })
}

async function executeRegdel(args: string[]): Promise<void> {
  requireWin()
  const path = args[0]
  if (!path) { console.error('❌ 请指定注册表路径'); process.exit(1) }
  console.log(`确认删除 ${path}? (y/N)`)
  const answer = await new Promise<string>(resolve => process.stdin.once('data', d => resolve(d.toString().trim().toLowerCase())))
  if (answer === 'y') {
    execSync(`reg delete "${path}" /f`, { stdio: 'inherit' })
  } else {
    console.log('已取消')
  }
}

async function executeRegfind(args: string[]): Promise<void> {
  requireWin()
  execSync(`reg query HKCU /s /f "${args[0] || ''}"`, { stdio: 'inherit' })
}

export const regQueryCap: Capability = { parse: () => null, run: (_c, a) => executeReg(a) }
export const regSetCap: Capability = { parse: () => null, run: (_c, a) => executeRegset(a) }
export const regDelCap: Capability = { parse: () => null, run: (_c, a) => executeRegdel(a) }
export const regFindCap: Capability = { parse: () => null, run: (_c, a) => executeRegfind(a) }
