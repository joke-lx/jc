// src/core/caps/svc.ts
// svc 域 Capability（5 个 hook）：服务查询 / 启停。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/；
// svc 查询从直接 import si 改为走 adapter（getServiceManager），顺带清理违规点。
import { execSync } from 'child_process'
import { getServiceManager } from '../../shared/system/adapter.js'
import type { Capability } from '../capabilities.js'

async function executeSvc(args: string[]): Promise<void> {
  const services = await getServiceManager().getServices()
  const filter = args[0]?.toLowerCase()
  const filtered = filter ? services.filter(s => s.name.toLowerCase().includes(filter)) : services
  console.table(filtered.slice(0, 50).map(s => ({ 名称: s.name, 状态: s.running ? '运行中' : '已停止' })))
}

async function executeSvcstart(args: string[]): Promise<void> {
  const name = args[0]
  if (!name) { console.error('❌ 请指定服务名'); process.exit(1) }
  execSync(`net start "${name}"`, { stdio: 'inherit' })
}

async function executeSvcstop(args: string[]): Promise<void> {
  const name = args[0]
  if (!name) { console.error('❌ 请指定服务名'); process.exit(1) }
  execSync(`net stop "${name}"`, { stdio: 'inherit' })
}

async function executeSvcrestart(args: string[]): Promise<void> {
  const name = args[0]
  if (!name) { console.error('❌ 请指定服务名'); process.exit(1) }
  execSync(`net stop "${name}"`, { stdio: 'inherit' })
  execSync(`net start "${name}"`, { stdio: 'inherit' })
}

async function executeSvcdelayed(args: string[]): Promise<void> {
  const name = args[0]
  if (!name) { console.error('❌ 请指定服务名'); process.exit(1) }
  execSync(`sc config "${name}" start=delayed-auto`, { stdio: 'inherit' })
}

export const svcListCap: Capability = { parse: () => null, run: (_c, a) => executeSvc(a) }
export const svcStartCap: Capability = { parse: () => null, run: (_c, a) => executeSvcstart(a) }
export const svcStopCap: Capability = { parse: () => null, run: (_c, a) => executeSvcstop(a) }
export const svcRestartCap: Capability = { parse: () => null, run: (_c, a) => executeSvcrestart(a) }
export const svcDelayedCap: Capability = { parse: () => null, run: (_c, a) => executeSvcdelayed(a) }
