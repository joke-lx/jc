// src/core/caps/net.ts
// net 域 Capability（15 个 hook）：网络 / DNS / WiFi / 路由 / 端口扫描。
// executor 从原 class 文件搬移（阶段 4a），class 已统一进 caps/。
import net from 'net'
import { execSync } from 'child_process'
import { getNetworkManager } from '../../shared/system-adapter.js'
import { error, cliText } from '../../shared/output.js'
import type { Capability } from '../capabilities.js'

async function executeIp(_args: string[]): Promise<void> {
  const netinfo = await getNetworkManager().getNetworkInfo()
  console.log(`主机名: ${netinfo.hostname}`)
  if (netinfo.defaultGateway) console.log(`默认网关: ${netinfo.defaultGateway}`)
  console.log('')
  for (const iface of netinfo.interfaces) {
    console.log(`${iface.name} [${iface.type}]`)
    console.log(`  IPv4: ${iface.ip4 || '-'}`)
    console.log(`  IPv6: ${iface.ip6 || '-'}`)
    console.log(`  MAC:  ${iface.mac || '-'}`)
    console.log('')
  }
}

async function executeIp4(_args: string[]): Promise<void> {
  const netinfo = await getNetworkManager().getNetworkInfo()
  for (const iface of netinfo.interfaces) {
    if (iface.ip4) {
      console.log(`${iface.name}: ${iface.ip4}`)
    }
  }
}

async function executeDns(_args: string[]): Promise<void> {
  try {
    await getNetworkManager().flushDns()
    console.log('DNS 缓存已刷新')
  } catch (e: any) {
    console.error(`DNS 刷新失败: ${e.message}`)
  }
}

async function executeNs(args: string[]): Promise<void> {
  const host = args[0]
  if (!host) {
    console.log(cliText('用法: {cli} w ns <hostname>'))
    return
  }
  try {
    const output = execSync(`nslookup ${host}`, { encoding: 'utf8', timeout: 10000 })
    console.log(output)
  } catch (e: any) {
    console.error(`DNS 查询失败: ${e.message}`)
  }
}

async function executePing(args: string[]): Promise<void> {
  const host = args[0] || '127.0.0.1'
  console.log(`Pinging ${host}...`)
  const result = await getNetworkManager().ping(host)
  if (result.alive) {
    console.log(`响应: ${result.time}ms`)
  } else {
    console.log('超时或无响应')
  }
}

async function executeTrace(args: string[]): Promise<void> {
  const host = args[0]
  if (!host) {
    console.log(cliText('用法: {cli} w trace <host>'))
    return
  }
  console.log(`路由追踪到 ${host}...`)
  const hops = await getNetworkManager().traceRoute(host)
  if (hops.length === 0) {
    console.log('无响应')
    return
  }
  for (let i = 0; i < hops.length; i++) {
    console.log(` ${i + 1}. ${hops[i]}`)
  }
}

async function executeRoute(_args: string[]): Promise<void> {
  try {
    const cmd = process.platform === 'win32' ? 'route print' : 'netstat -rn'
    const output = execSync(cmd, { encoding: 'utf8' })
    console.log(output)
  } catch (e: any) {
    console.error(`获取路由表失败: ${e.message}`)
  }
}

async function executeConn(_args: string[]): Promise<void> {
  const conns = await getNetworkManager().getConnections()
  if (conns.length === 0) {
    console.log('无 TCP 连接')
    return
  }
  const listening = conns.filter(c => c.state === 'listen')
  const established = conns.filter(c => c.state === 'established')
  console.log(`TCP 连接总数: ${conns.length}`)
  console.log(`  监听中:     ${listening.length}`)
  console.log(`  已建立:     ${established.length}`)
  console.log('')
  if (listening.length > 0) {
    console.log('监听端口:')
    for (const c of listening.slice(0, 20)) {
      console.log(`  :${c.localPort} (PID: ${c.pid})`)
    }
    if (listening.length > 20) console.log(`  ... 还有 ${listening.length - 20} 个`)
  }
}

async function executeWifi(_args: string[]): Promise<void> {
  const networks = await getNetworkManager().getWiFiInfo()
  if (networks.length === 0) {
    console.log('未连接 WiFi 或无 WiFi 适配器')
    return
  }
  for (const n of networks) {
    console.log(`SSID:       ${n.ssid}`)
    console.log(`信号:       ${n.signal}%`)
    console.log(`频率:       ${n.frequency}`)
    console.log(`信道:       ${n.channel}`)
    console.log(`安全类型:   ${n.security}`)
    console.log('')
  }
}

async function executeWifipwd(_args: string[]): Promise<void> {
  try {
    const profiles = await getNetworkManager().getWiFiPasswords()
    if (profiles.length === 0) {
      console.log('未找到 WiFi 配置文件')
      return
    }
    for (const p of profiles) {
      console.log(`${p.ssid}: ${p.password}`)
    }
  } catch (e: any) {
    console.error(`获取 WiFi 密码失败: ${e.message}`)
  }
}

async function executeWifiexp(_args: string[]): Promise<void> {
  if (process.platform !== 'win32') {
    console.error(error('此命令仅支持 Windows'))
    return
  }
  try {
    const output = execSync('netsh wlan export profile folder=. key=clear', { encoding: 'utf8' })
    console.log('WiFi 配置文件已导出到当前目录')
    console.log(output)
  } catch (e: any) {
    console.error(error(`导出 WiFi 配置失败: ${e.message}`))
  }
}

async function executeProxy(_args: string[]): Promise<void> {
  const proxy = await getNetworkManager().getProxySettings()
  console.log(`代理状态:   ${proxy.enabled ? '已启用' : '已禁用'}`)
  console.log(`HTTP 代理:  ${proxy.httpProxy || '(无)'}`)
  console.log(`HTTPS 代理: ${proxy.httpsProxy || '(无)'}`)
}

async function checkPort(host: string, port: number, timeout = 3000): Promise<boolean> {
  return new Promise(resolve => {
    const socket = new net.Socket()
    socket.setTimeout(timeout)
    socket.on('connect', () => { socket.destroy(); resolve(true) })
    socket.on('error', () => { socket.destroy(); resolve(false) })
    socket.on('timeout', () => { socket.destroy(); resolve(false) })
    socket.connect(port, host)
  })
}

async function executePortscan(args: string[]): Promise<void> {
  const host = args[0] || '127.0.0.1'
  const portsArg = args[1] || '22,80,443,3306,5432,6379,8080,8443'
  const ports = portsArg.split(',').map(p => parseInt(p.trim(), 10)).filter(p => !isNaN(p))
  console.log(`扫描 ${host} 端口: ${ports.join(', ')}`)
  console.log('')
  for (const port of ports) {
    const open = await checkPort(host, port)
    console.log(`  Port ${port}: ${open ? '开放' : '关闭'}`)
  }
}

async function executeMac(_args: string[]): Promise<void> {
  const macs = await getNetworkManager().getMacAddresses()
  if (macs.length === 0) {
    console.log('未找到网络接口')
    return
  }
  for (const m of macs) {
    console.log(`${m.name}: ${m.mac || '-'}`)
  }
}

async function executeShare(_args: string[]): Promise<void> {
  try {
    let output: string
    if (process.platform === 'win32') {
      output = execSync('net share', { encoding: 'utf8' })
    } else {
      output = execSync('share', { encoding: 'utf8' }).replace(/^.*\n/, '')
    }
    console.log(output)
  } catch (e: any) {
    console.error(`获取网络共享失败: ${e.message}`)
  }
}

export const netIpCap: Capability = { parse: () => null, run: (_c, a) => executeIp(a) }
export const netIp4Cap: Capability = { parse: () => null, run: (_c, a) => executeIp4(a) }
export const netDnsCap: Capability = { parse: () => null, run: (_c, a) => executeDns(a) }
export const netNsCap: Capability = { parse: () => null, run: (_c, a) => executeNs(a) }
export const netPingCap: Capability = { parse: () => null, run: (_c, a) => executePing(a) }
export const netTraceCap: Capability = { parse: () => null, run: (_c, a) => executeTrace(a) }
export const netRouteCap: Capability = { parse: () => null, run: (_c, a) => executeRoute(a) }
export const netConnCap: Capability = { parse: () => null, run: (_c, a) => executeConn(a) }
export const netWifiCap: Capability = { parse: () => null, run: (_c, a) => executeWifi(a) }
export const netWifipwdCap: Capability = { parse: () => null, run: (_c, a) => executeWifipwd(a) }
export const netWifiexpCap: Capability = { parse: () => null, run: (_c, a) => executeWifiexp(a) }
export const netProxyCap: Capability = { parse: () => null, run: (_c, a) => executeProxy(a) }
export const netPortscanCap: Capability = { parse: () => null, run: (_c, a) => executePortscan(a) }
export const netMacCap: Capability = { parse: () => null, run: (_c, a) => executeMac(a) }
export const netShareCap: Capability = { parse: () => null, run: (_c, a) => executeShare(a) }
