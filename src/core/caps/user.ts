// src/core/caps/user.ts
// user 域 Capability（4 个 hook）：当前用户 / 用户列表 / 权限检查 / 提权。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/。
import os from 'os'
import { execSync } from 'child_process'
import type { Capability } from '../capabilities.js'

async function executeWho(_args: string[]): Promise<void> {
  const info = os.userInfo()
  console.log(`用户名: ${info.username}`)
  console.log(`用户目录: ${info.homedir}`)
  console.log(`Shell: ${info.shell}`)
}

async function executeUsers(_args: string[]): Promise<void> {
  if (process.platform === 'win32') {
    execSync('net user', { stdio: 'inherit' })
  } else {
    execSync('cat /etc/passwd | cut -d: -f1,3,6,7', { stdio: 'inherit' })
  }
}

async function executeAdmin(_args: string[]): Promise<void> {
  if (process.platform === 'win32') {
    try {
      execSync('net session', { stdio: 'ignore' })
      console.log('✅ 以管理员身份运行')
    } catch {
      console.log('⚠️ 非管理员身份运行')
    }
  } else {
    console.log(process.getuid?.() === 0 ? '✅ 以 root 身份运行' : '⚠️ 以普通用户身份运行')
  }
}

async function executeRunas(_args: string[]): Promise<void> {
  if (process.platform === 'win32') {
    execSync('powershell -NoProfile "Start-Process cmd -Verb RunAs"', { stdio: 'inherit' })
  } else {
    execSync('sudo -i', { stdio: 'inherit' })
  }
}

export const userWhoCap: Capability = { parse: () => null, run: (_c, a) => executeWho(a) }
export const userListCap: Capability = { parse: () => null, run: (_c, a) => executeUsers(a) }
export const userAdminCap: Capability = { parse: () => null, run: (_c, a) => executeAdmin(a) }
export const userRunasCap: Capability = { parse: () => null, run: (_c, a) => executeRunas(a) }
