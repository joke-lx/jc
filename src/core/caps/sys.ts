// src/core/caps/sys.ts
// sys 域 Capability（12 个 hook）：系统信息 / 电池 / 显示器 / 电源方案。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/；bat/mon 从直接 import si
// 改为走 adapter（getOsManager().getBattery/getDisplays），顺带清理违规点。
import { execSync } from 'child_process'
import { getOsManager, getCpuManager, getMemoryManager, getDiskManager, getGpuManager } from '../../shared/system-adapter.js'
import { error } from '../../shared/output.js'
import type { Capability } from '../capabilities.js'

async function executeSysinfo(_args: string[]): Promise<void> {
  const [os, cpu, mem, disks, gpus] = await Promise.all([
    getOsManager().getInfo(),
    getCpuManager().getInfo(),
    getMemoryManager().getInfo(),
    getDiskManager().getInfo(),
    getGpuManager().getInfo(),
  ])
  console.log(`主机名:     ${os.hostname}`)
  console.log(`操作系统:   ${os.platform} ${os.distro} ${os.release}`)
  console.log(`内核:       ${os.kernel}`)
  console.log(`CPU:        ${cpu.brand} (${cpu.physicalCores}物理核 / ${cpu.logicalCores}逻辑核)`)
  console.log(`CPU 负载:   ${cpu.loadPercent}%`)
  console.log(`内存:       ${mem.totalGB}GB (已用 ${mem.usedGB}GB, 剩余 ${mem.freeGB}GB)`)
  console.log(`运行时长:   ${await getOsManager().getUptime()}`)
  console.log(`BIOS:       ${os.biosVendor} ${os.biosVersion} (${os.biosDate})`)
  if (disks.length > 0) {
    const d = disks[0]!
    console.log(`系统盘:     ${d.drive} ${d.usedGB}GB/${d.sizeGB}GB (${d.percentUsed}%)`)
  }
  if (gpus.length > 0) {
    console.log(`GPU:        ${gpus[0]!.model} (${gpus[0]!.vramGB}GB)`)
  }
}

async function executeHost(_args: string[]): Promise<void> {
  console.log(await getOsManager().getHostname())
}

async function executeUptime(_args: string[]): Promise<void> {
  console.log(await getOsManager().getUptime())
}

async function executeCpu(_args: string[]): Promise<void> {
  const cpu = await getCpuManager().getInfo()
  console.log(`型号:     ${cpu.manufacturer} ${cpu.brand}`)
  console.log(`物理核:   ${cpu.physicalCores}`)
  console.log(`逻辑核:   ${cpu.logicalCores}`)
  console.log(`主频:     ${cpu.speedGHz}GHz`)
  console.log(`当前负载: ${cpu.loadPercent}%`)
}

async function executeMeminfo(_args: string[]): Promise<void> {
  const mem = await getMemoryManager().getInfo()
  console.log(`总计: ${mem.totalGB}GB`)
  console.log(`已用: ${mem.usedGB}GB (${mem.percentUsed}%)`)
  console.log(`剩余: ${mem.freeGB}GB`)
  if (mem.swapTotalGB > 0) {
    console.log(`交换: ${mem.swapUsedGB}GB / ${mem.swapTotalGB}GB`)
  }
}

async function executeDisk(_args: string[]): Promise<void> {
  const disks = await getDiskManager().getInfo()
  if (disks.length === 0) {
    console.log('未找到磁盘卷')
    return
  }
  for (const d of disks) {
    console.log(`卷: ${d.drive}`)
    console.log(`  总计: ${d.sizeGB}GB`)
    console.log(`  已用: ${d.usedGB}GB (${d.percentUsed}%)`)
    console.log(`  剩余: ${d.freeGB}GB`)
    console.log(`  文件系统: ${d.filesystem}`)
    console.log('')
  }
}

async function executeDiskfull(_args: string[]): Promise<void> {
  const disks = await getDiskManager().getFullInfo()
  if (disks.length === 0) {
    console.log('未找到磁盘')
    return
  }
  console.log('所有磁盘信息 (Get-PSDrive 风格):')
  for (const d of disks) {
    console.log(`${d.drive}`)
    console.log(`  已用: ${d.usedGB}GB / ${d.sizeGB}GB (${d.percentUsed}%)`)
    console.log(`  剩余: ${d.freeGB}GB`)
    console.log(`  文件系统: ${d.filesystem}`)
    console.log('')
  }
}

async function executeGpu(_args: string[]): Promise<void> {
  const gpus = await getGpuManager().getInfo()
  if (gpus.length === 0) {
    console.log('未检测到 GPU')
    return
  }
  for (let i = 0; i < gpus.length; i++) {
    const g = gpus[i]!
    console.log(`GPU #${i + 1}`)
    console.log(`  型号:   ${g.model}`)
    console.log(`  驱动:   ${g.driverVersion || '(未知)'}`)
    console.log(`  显存:   ${g.vramGB}GB`)
    console.log('')
  }
}

async function executeBios(_args: string[]): Promise<void> {
  const os = await getOsManager().getInfo()
  console.log(`BIOS 厂商:  ${os.biosVendor || '(未知)'}`)
  console.log(`BIOS 版本:  ${os.biosVersion || '(未知)'}`)
  console.log(`BIOS 日期:  ${os.biosDate || '(未知)'}`)
}

async function executeBat(_args: string[]): Promise<void> {
  try {
    const bat = await getOsManager().getBattery()
    if (!bat) {
      console.log('未检测到电池')
      return
    }
    console.log(`电量:        ${bat.percent}%`)
    console.log(`状态:        ${bat.acConnected ? '电源适配器' : '使用电池'}`)
    if (bat.isCharging) console.log(`充电中:      ${bat.percent}%`)
    if (bat.timeRemaining > 0) {
      const m = Math.floor(bat.timeRemaining / 60)
      console.log(`剩余时间:    ${m} 分钟`)
    }
    if (bat.maxCapacity) console.log(`设计容量:    ${(bat.maxCapacity / 1000).toFixed(1)}Wh`)
    if (bat.currentCapacity) console.log(`当前容量:    ${(bat.currentCapacity / 1000).toFixed(1)}Wh`)
  } catch {
    console.error('无法获取电池信息（可能无电池设备）')
  }
}

async function executeMon(_args: string[]): Promise<void> {
  try {
    const displays = await getOsManager().getDisplays()
    if (displays.length === 0) {
      console.log('未检测到显示器')
      return
    }
    for (let i = 0; i < displays.length; i++) {
      const d = displays[i]!
      console.log(`显示器 #${i + 1}`)
      console.log(`  型号:   ${d.model || '(未知)'}`)
      if (d.main) console.log('  主显示器: 是')
      console.log(`  分辨率: ${d.resolutionX}x${d.resolutionY}`)
      if (d.currentResX && d.currentResY) console.log(`  当前:   ${d.currentResX}x${d.currentResY}`)
      if (d.pixelDepth) console.log(`  位深:   ${d.pixelDepth}bit`)
      if (d.sizeX && d.sizeY) console.log(`  尺寸:   ${(d.sizeX / 25.4).toFixed(1)}" (${d.sizeX}x${d.sizeY}mm)`)
      console.log('')
    }
  } catch {
    console.error('无法获取显示器信息')
  }
}

async function executePowercfg(_args: string[]): Promise<void> {
  if (process.platform !== 'win32') {
    console.log('powercfg 仅支持 Windows')
    return
  }
  console.log('正在生成电源方案报告...\n')
  try {
    const schemes = execSync('powercfg /list', { encoding: 'utf8' })
    console.log('电源方案:')
    console.log(schemes)
    const query = execSync('powercfg /query', { encoding: 'utf8', timeout: 15000 })
    console.log('电源方案详细设置:')
    console.log(query)
  } catch (e: any) {
    console.error(error(`电源报告生成失败: ${e.message}`))
  }
}

export const sysSysinfoCap: Capability = { parse: () => null, run: (_c, a) => executeSysinfo(a) }
export const sysHostCap: Capability = { parse: () => null, run: (_c, a) => executeHost(a) }
export const sysUptimeCap: Capability = { parse: () => null, run: (_c, a) => executeUptime(a) }
export const sysCpuCap: Capability = { parse: () => null, run: (_c, a) => executeCpu(a) }
export const sysMeminfoCap: Capability = { parse: () => null, run: (_c, a) => executeMeminfo(a) }
export const sysDiskCap: Capability = { parse: () => null, run: (_c, a) => executeDisk(a) }
export const sysDiskfullCap: Capability = { parse: () => null, run: (_c, a) => executeDiskfull(a) }
export const sysGpuCap: Capability = { parse: () => null, run: (_c, a) => executeGpu(a) }
export const sysBiosCap: Capability = { parse: () => null, run: (_c, a) => executeBios(a) }
export const sysBatCap: Capability = { parse: () => null, run: (_c, a) => executeBat(a) }
export const sysMonCap: Capability = { parse: () => null, run: (_c, a) => executeMon(a) }
export const sysPowercfgCap: Capability = { parse: () => null, run: (_c, a) => executePowercfg(a) }
