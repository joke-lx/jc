// src/shared/system-process.ts
// 进程 / 端口 / 资源信息的 manager。
// 类名 "WinProcessManager" 是历史命名（jc 项目最初是 Windows 专用），与 mgr 抽象层无关；
// 当前所有平台都用同一份实现（systeminformation 是跨平台的）。
// 设计动机：
// 1) 端口查询需要 systeminformation 的 networkConnections() + Windows 的 netstat -ano 兜底：
//    systeminformation 在某些 Windows 版本上返回空数组，所以保留 netstat 路径。
// 2) killProcess 的 SIGTERM→SIGKILL 升级是 jc-development skill spec 的硬不变量（详见
//    references/execution-safety-and-platforms.md "进程执行模式"）。
// ⚠️ 历史残留 pidusage 引入（#5 轮已删）：它从未被任何方法使用，且不在 package.json
//   的 dependencies 里——留着会让打包产物在下游机器上「import 一个装不上的包」。
//   本轮随 systeminformation 懒加载改造一并清掉（行为零变化）。
import { loadSi } from './system-si.js'
import { execSync } from 'child_process'

export interface ProcessInfo {
  pid: number
  name: string
  cpu: number
  memory: number  // MB
  port?: number
  state?: string
}

export interface ProcessStats {
  total: number
  running: number
  cpuPercent: number
  memoryGB: number
}

export interface ProcessManager {
  getProcessByPort(port: number): Promise<ProcessInfo[]>
  getProcessByName(name: string): Promise<ProcessInfo[]>
  killProcess(pid: number): Promise<void>
  getTopProcesses(sort: 'cpu' | 'memory', limit: number): Promise<ProcessInfo[]>
  getProcessStats(): Promise<ProcessStats>
  listProcesses(nameFilter?: string): Promise<ProcessInfo[]>
  getListeningPorts(): Promise<ProcessInfo[]>
}

export class WinProcessManager implements ProcessManager {
  async getListeningPorts(): Promise<ProcessInfo[]> {
    const si = await loadSi()
    const data = await si.networkConnections()
    const listenEntries = data && data.length > 0 ? data.filter(c => c.state === 'listen') : []
    if (listenEntries.length > 0) {
      return listenEntries.map(c => ({
        pid: c.pid,
        name: '',
        cpu: 0,
        memory: 0,
        port: Number(c.localPort) || undefined,
        state: c.state,
      }))
    }
    // Fallback: parse netstat output
    if (process.platform === 'win32') {
      try {
        const output = execSync('netstat -ano', { encoding: 'utf8', timeout: 5000 })
        return output.split('\n')
          .filter(l => l.includes('LISTENING'))
          .map(l => {
            const parts = l.trim().split(/\s+/)
            const addr = parts[1] || ''
            const port = parseInt(addr.split(':').pop() || '', 10)
            const pid = parseInt(parts[parts.length - 1], 10)
            return { pid: isNaN(pid) ? 0 : pid, name: '', cpu: 0, memory: 0, port: isNaN(port) ? undefined : port, state: 'listen' }
          })
          .filter(p => p.port !== undefined && p.pid > 0)
      } catch { /* ignore */ }
    }
    return []
  }

  async getProcessByPort(port: number): Promise<ProcessInfo[]> {
    const si = await loadSi()
    let conns = await si.networkConnections()
    if (!conns || conns.length === 0 || !conns.some((c: any) => c.state === 'listen')) {
      // Fallback: parse netstat output for Windows
      if (process.platform === 'win32') {
        try {
          const output = execSync('netstat -ano', { encoding: 'utf8', timeout: 5000 })
          conns = output.split('\n')
            .filter(l => l.includes('LISTENING'))
            .map(l => {
              const parts = l.trim().split(/\s+/)
              const addr = parts[1] || ''
              const localPort = parseInt(addr.split(':').pop() || '', 10)
              const pid = parseInt(parts[parts.length - 1], 10)
              return { localPort, pid, state: 'listen' } as any
            })
        } catch { /* ignore */ }
      }
    }
    const matches = conns.filter((c: any) => c.localPort === port && c.state === 'listen')
    if (matches.length === 0) return []
    return Promise.all(matches.map(async (m: any) => {
      const proc = await this.getProcessInfo(m.pid)
      return { ...proc, port: m.localPort }
    }))
  }

  async getProcessByName(name: string): Promise<ProcessInfo[]> {
    const si = await loadSi()
    const processes = await si.processes()
    return processes.list
      .filter(p => p.name.toLowerCase().includes(name.toLowerCase()))
      .map(p => ({
        pid: p.pid,
        name: p.name,
        cpu: p.cpu,
        memory: Math.round(p.mem / (1024 * 1024)),
        state: p.state,
      }))
  }

  async killProcess(pid: number): Promise<void> {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // If SIGTERM fails, try SIGKILL
      process.kill(pid, 'SIGKILL')
    }
  }

  async getTopProcesses(sort: 'cpu' | 'memory', limit: number): Promise<ProcessInfo[]> {
    const si = await loadSi()
    const processes = await si.processes()
    const list = processes.list.map(p => ({
      pid: p.pid,
      name: p.name,
      cpu: p.cpu,
      memory: Math.round(p.mem / (1024 * 1024)),
      state: p.state,
    }))
    if (sort === 'cpu') {
      list.sort((a, b) => b.cpu - a.cpu)
    } else {
      list.sort((a, b) => b.memory - a.memory)
    }
    return list.slice(0, limit)
  }

  async getProcessStats(): Promise<ProcessStats> {
    const si = await loadSi()
    const [processes, load, mem] = await Promise.all([
      si.processes(),
      si.currentLoad(),
      si.mem(),
    ])
    return {
      total: processes.all,
      running: processes.running || processes.all,
      cpuPercent: Math.round((load.currentLoad ?? 0) * 10) / 10,
      memoryGB: Math.round(((mem.used ?? 0) / (1024 * 1024 * 1024)) * 10) / 10,
    }
  }

  async listProcesses(nameFilter?: string): Promise<ProcessInfo[]> {
    const si = await loadSi()
    const processes = await si.processes()
    let list = processes.list
    if (nameFilter) {
      list = list.filter(p => p.name.toLowerCase().includes(nameFilter.toLowerCase()))
    }
    return list.map(p => ({
      pid: p.pid,
      name: p.name,
      cpu: p.cpu,
      memory: Math.round(p.mem / (1024 * 1024)),
      state: p.state,
    }))
  }

  private async getProcessInfo(pid: number): Promise<{ pid: number; name: string; cpu: number; memory: number }> {
    try {
      const si = await loadSi()
      const procs = await si.processes()
      const p = procs.list.find(x => x.pid === pid)
      if (p) {
        return { pid, name: p.name, cpu: p.cpu, memory: Math.round(p.mem / (1024 * 1024)) }
      }
    } catch { /* ignore */ }
    return { pid, name: `PID:${pid}`, cpu: 0, memory: 0 }
  }
}
