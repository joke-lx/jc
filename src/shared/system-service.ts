// src/shared/system-service.ts
// 服务信息 manager：systeminformation services() 的封装。
// 让 svc 命令走 adapter 而非直接 import systeminformation（skill 硬约束）。
import { loadSi } from './system-si.js'

export interface ServiceInfo {
  name: string
  running: boolean
}

export interface ServiceManager {
  getServices(filter?: string): Promise<ServiceInfo[]>
}

export class SystemServiceManager implements ServiceManager {
  async getServices(filter?: string): Promise<ServiceInfo[]> {
    const si = await loadSi()
    const services = await si.services('*')
    const f = filter?.toLowerCase()
    const filtered = f ? services.filter(s => s.name.toLowerCase().includes(f)) : services
    return filtered.map(s => ({ name: s.name, running: s.running }))
  }
}
