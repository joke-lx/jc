// src/core/caps/proc.ts
// proc 域 Capability（8 个 hook）：进程 / 端口 / Top 查询。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/，行为零漂移。
import { getProcessManager } from '../../shared/system-adapter.js'
import { error, warning, cliText } from '../../shared/output.js'
import type { Capability } from '../capabilities.js'

async function executePort(args: string[]): Promise<void> {
  const pm = getProcessManager()
  if (args.length === 0) {
    const ports = await pm.getListeningPorts()
    console.log('监听端口列表:')
    if (ports.length === 0) {
      console.log('无监听的端口')
      return
    }
    console.table(ports.map(p => ({ PID: p.pid, Port: p.port, State: p.state })))
    return
  }
  const port = parseInt(args[0]!, 10)
  if (isNaN(port)) {
    console.error(error('❌ 端口号必须是数字'))
    process.exit(1)
  }
  const procs = await pm.getProcessByPort(port)
  if (procs.length === 0) {
    console.log(`端口 ${port} 无进程占用`)
    return
  }
  console.table(procs.map(p => ({ PID: p.pid, 进程名: p.name, CPU: `${p.cpu}%`, 内存: `${p.memory}MB` })))
}

async function executePortkill(args: string[]): Promise<void> {
  if (args.length === 0 || args[0] === '--help' || args[0] === '?') {
    console.log(cliText(`用法: {cli} w pk <PORT> [--soft|--list]`))
    return
  }
  const port = parseInt(args[0]!, 10)
  if (isNaN(port)) {
    console.error(error('❌ 端口号必须是数字'))
    process.exit(1)
  }
  const pm = getProcessManager()
  const procs = await pm.getProcessByPort(port)
  if (procs.length === 0) {
    console.log(`端口 ${port} 无进程占用`)
    return
  }
  const isListOnly = args.includes('--list')
  const isSoft = args.includes('--soft')
  console.log(`端口 ${port} 被以下进程占用:`)
  procs.forEach(p => console.log(`  PID: ${p.pid}, 名称: ${p.name}`))
  if (isListOnly) return
  for (const p of procs) {
    try {
      if (isSoft) process.kill(p.pid, 'SIGTERM')
      else process.kill(p.pid, 'SIGKILL')
      console.log(`✅ PID ${p.pid} (${p.name}) 已终止`)
    } catch (e: any) {
      console.error(warning(`⚠️ PID ${p.pid} 终止失败: ${e.message}`))
    }
  }
}

async function executeKill(args: string[]): Promise<void> {
  if (args.length === 0) {
    console.error(error('❌ 请指定 PID'))
    process.exit(1)
  }
  const pid = parseInt(args[0]!, 10)
  if (isNaN(pid)) {
    console.error(error('❌ PID 必须是数字'))
    process.exit(1)
  }
  try {
    await getProcessManager().killProcess(pid)
    console.log(`✅ PID ${pid} 已终止`)
  } catch (e: any) {
    console.error(error(`❌ 终止失败: ${e.message}`))
    process.exit(2)
  }
}

async function executeKillname(args: string[]): Promise<void> {
  if (args.length === 0) {
    console.error(error('❌ 请指定进程名'))
    process.exit(1)
  }
  const name = args[0]!
  const pm = getProcessManager()
  const procs = await pm.getProcessByName(name)
  if (procs.length === 0) {
    console.log(`未找到进程: ${name}`)
    return
  }
  for (const p of procs) {
    try {
      await pm.killProcess(p.pid)
      console.log(`✅ ${p.name} (PID: ${p.pid}) 已终止`)
    } catch (e: any) {
      console.error(warning(`⚠️ ${p.name} (PID: ${p.pid}) 终止失败: ${e.message}`))
    }
  }
}

async function executePs(args: string[]): Promise<void> {
  const pm = getProcessManager()
  const filter = args.length > 0 ? args[0] : undefined
  const procs = await pm.listProcesses(filter)
  if (procs.length === 0) {
    console.log(filter ? `未找到匹配进程: ${filter}` : '无进程')
    return
  }
  console.table(procs.slice(0, 50).map(p => ({
    PID: p.pid,
    名称: p.name,
    CPU: `${p.cpu}%`,
    内存: `${p.memory}MB`,
    状态: p.state || '',
  })))
  if (procs.length > 50) {
    console.log(`... 还有 ${procs.length - 50} 个进程`)
  }
}

async function executeTop(args: string[]): Promise<void> {
  const pm = getProcessManager()
  const limit = parseInt(args[0]!, 10) || 20
  const procs = await pm.getTopProcesses('cpu', limit)
  console.table(procs.map(p => ({
    PID: p.pid,
    名称: p.name,
    CPU: `${p.cpu}%`,
    内存: `${p.memory}MB`,
  })))
}

async function executeMem(args: string[]): Promise<void> {
  const pm = getProcessManager()
  const limit = parseInt(args[0]!, 10) || 20
  const procs = await pm.getTopProcesses('memory', limit)
  console.table(procs.map(p => ({
    PID: p.pid,
    名称: p.name,
    内存: `${p.memory}MB`,
    CPU: `${p.cpu}%`,
  })))
}

async function executePsg(_args: string[]): Promise<void> {
  const pm = getProcessManager()
  const stats = await pm.getProcessStats()
  console.log(`进程总数: ${stats.total}`)
  console.log(`运行中:   ${stats.running}`)
  console.log(`CPU 占用: ${stats.cpuPercent}%`)
  console.log(`内存占用: ${stats.memoryGB}GB`)
}

export const procPortCap: Capability = { parse: () => null, run: (_c, a) => executePort(a) }
export const procPortkillCap: Capability = { parse: () => null, run: (_c, a) => executePortkill(a) }
export const procKillCap: Capability = { parse: () => null, run: (_c, a) => executeKill(a) }
export const procKillnameCap: Capability = { parse: () => null, run: (_c, a) => executeKillname(a) }
export const procPsCap: Capability = { parse: () => null, run: (_c, a) => executePs(a) }
export const procTopCap: Capability = { parse: () => null, run: (_c, a) => executeTop(a) }
export const procMemCap: Capability = { parse: () => null, run: (_c, a) => executeMem(a) }
export const procPsgCap: Capability = { parse: () => null, run: (_c, a) => executePsg(a) }
