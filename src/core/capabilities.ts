// src/core/capabilities.ts
// Capability 接口 + 注册表 + 首批实现。
//
// Capability 与命令是不同轴的抽象（spec docs/specs/2026-08-04-jc-toml-design.md）：
// - 命令是声明（metadata，在 builtin.toml），执行逻辑指向 hook（能力名）。
// - Capability 是算法（唯一的副作用边界），长期存在。
//
// 本文件是"能力域"注册表：hook 名 → 实现。hook 是能力名（spawn / open / proc.kill），
// 与命令位置（group/name）解耦——同一条 hook 可被多条命令引用。
//
// 不变量：
// - parse 在 TOML 加载时全量跑一遍（= mgr doctor 的检查点）。失败即抛错，启动期暴露。
// - run 拿到的 cfg 已定型（parse 产物），零非空断言。
// - Capability 只暴露 parse + run；danger confirm / platform / dryRun / audit 由 dispatch
//   收敛（见 dispatch.ts），Capability 结构上无机会绕过。
import { spawn } from 'child_process'
import type { Ctx } from './types.js'
import {
  procPortCap, procPortkillCap, procKillCap, procKillnameCap,
  procPsCap, procTopCap, procMemCap, procPsgCap,
} from './caps/proc.js'
import {
  sysSysinfoCap, sysHostCap, sysUptimeCap, sysCpuCap, sysMeminfoCap,
  sysDiskCap, sysDiskfullCap, sysGpuCap, sysBiosCap, sysBatCap, sysMonCap, sysPowercfgCap,
} from './caps/sys.js'
import {
  netIpCap, netIp4Cap, netDnsCap, netNsCap, netPingCap, netTraceCap, netRouteCap,
  netConnCap, netWifiCap, netWifipwdCap, netWifiexpCap, netProxyCap, netPortscanCap,
  netMacCap, netShareCap,
} from './caps/net.js'
import {
  fsLsCap, fsPwdCap, fsCdCap, fsRmCap, fsDelCap, fsMkdirCap, fsTouchCap, fsCpCap,
  fsMvCap, fsFindCap, fsSizeCap, fsDtreeCap, fsLnCap,
} from './caps/fs.js'
import { svcListCap, svcStartCap, svcStopCap, svcRestartCap, svcDelayedCap } from './caps/svc.js'
import { regQueryCap, regSetCap, regDelCap, regFindCap } from './caps/reg.js'
import { userWhoCap, userListCap, userAdminCap, userRunasCap } from './caps/user.js'
import { mgrAddCap } from '../modules/mgr/actions/mgr-add.js'
import { mgrBackupCap } from '../modules/mgr/actions/mgr-backup.js'
import { mgrCheckCap } from '../modules/mgr/actions/mgr-check.js'
import { mgrCnameCap } from '../modules/mgr/actions/mgr-cname.js'
import { mgrConfigCap } from '../modules/mgr/actions/mgr-config.js'
import { mgrExportCap } from '../modules/mgr/actions/mgr-export.js'
import { mgrImportCap } from '../modules/mgr/actions/mgr-import.js'
import { mgrInstallCap } from '../modules/mgr/actions/mgr-install.js'
import { mgrListCap } from '../modules/mgr/actions/mgr-list.js'
import { mgrRenameCap } from '../modules/mgr/actions/mgr-rename.js'
import { mgrRestoreCap } from '../modules/mgr/actions/mgr-restore.js'
import { mgrRmCap } from '../modules/mgr/actions/mgr-rm.js'
import { mgrRunCap } from '../modules/mgr/actions/mgr-run.js'
import { happyStopCap } from '../modules/happy/actions/happy-stop.js'
import { wsAddCap } from '../modules/ws/actions/ws-add.js'
import { wsListCap } from '../modules/ws/actions/ws-list.js'
import { wsRmCap } from '../modules/ws/actions/ws-rm.js'
import { wsEditCap } from '../modules/ws/actions/ws-edit.js'
import { wsCodeCap } from '../modules/ws/actions/ws-code.js'

export interface Capability<C = unknown> {
  // 加载期校验 + 定型。raw 是 TOML 里 with 字段的原始值。
  // 抛 Error = 配置错误（加载期报错，不是执行到那条命令才炸）。
  parse(raw: unknown): C
  // 执行。cfg 已定型，args 已绑定（dispatch.bindParams 产物）。
  run(cfg: C, args: string[], ctx: Ctx): Promise<void>
}

// ---- 预置能力 ----

interface SpawnCfg {
  bin: string
  args?: string[]
  // 平台分支参数：win / posix 各一组模板。与 args 二选一；dispatch 按当前
  // process.platform 选分支展开。用于 off/reboot 这类 win 和 posix 命令不同的场景。
  args_by_platform?: { win?: string[]; posix?: string[] }
}

function assertObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`with 必须是对象，得到: ${JSON.stringify(raw)}`)
  }
  return raw as Record<string, unknown>
}

function assertString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`with.${field} 必须是非空字符串，得到: ${JSON.stringify(v)}`)
  }
  return v
}

function assertStringArray(v: unknown, field: string): string[] | undefined {
  if (v === undefined) return undefined
  if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) {
    throw new Error(`with.${field} 必须是字符串数组，得到: ${JSON.stringify(v)}`)
  }
  return v as string[]
}

// spawn：启一个外部二进制并透传参数。
// 覆盖 L1 的 ~40 条 spawn 命令（claude/happy 全量 + w 的 reg/ping/ipconfig 等）。
//
// with 形态：{ bin: string, args?: string[] }。其中 args 是模板
// （如 ["{{@rest}}"] / ["--file", "{{file}}", "{{@rest}}"]），由 dispatch 展开后
// 以参数形式传给 run。run 收到的 args 已是最终 argv，不再碰 cfg.args（模板本身）。
const spawnCap: Capability<SpawnCfg> = {
  parse(raw) {
    const o = assertObject(raw)
    const cfg: SpawnCfg = {
      bin: assertString(o.bin, 'bin'),
      args: assertStringArray(o.args, 'args'),
    }
    // args_by_platform：{ win?: string[], posix?: string[] }。二选一与 args 互斥。
    if (o.args_by_platform !== undefined) {
      if (!o.args_by_platform || typeof o.args_by_platform !== 'object') {
        throw new Error(`with.args_by_platform 必须是对象，得到: ${JSON.stringify(o.args_by_platform)}`)
      }
      const abp = o.args_by_platform as Record<string, unknown>
      cfg.args_by_platform = {
        win: assertStringArray(abp.win, 'args_by_platform.win'),
        posix: assertStringArray(abp.posix, 'args_by_platform.posix'),
      }
      if (cfg.args && cfg.args_by_platform) {
        throw new Error(`with.args 与 with.args_by_platform 互斥，只能设一个`)
      }
    }
    return cfg
  },
  run(cfg, args, _ctx) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(cfg.bin, args, { stdio: 'inherit', shell: true, windowsHide: true })
      child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`exit ${code}`)))
      child.on('error', reject)
    })
  },
}

// open：打开一个 URL / 路径（默认浏览器 / 关联应用）。
// 覆盖 w/tools 全家（code / msconfig / eventvwr 等 ~14 条）。
interface OpenCfg { target: string }

const openCap: Capability<OpenCfg> = {
  parse(raw) {
    const o = assertObject(raw)
    return { target: assertString(o.target, 'target') }
  },
  // open 走 dynamic import：#5 轮启动提速项之一（static import 时约 +50ms，
  // 而绝大多数命令根本不会用到 open）。openCap.run 本身是 async，签名不变。
  async run(cfg) {
    const { default: open } = await import('open')
    await open(cfg.target)
  },
}

// sh：执行一条 shell 命令行（子进程，进程隔离）。
// 是 spawn 的糖——cmd 是整条命令行（可含管道/重定向/多命令），不走 bin+args 结构。
// 覆盖用户的"内联逻辑"场景：业务逻辑直接写在 TOML 的 with.cmd，无需单独脚本文件。
// 为什么子进程而非 eval/vm（spec L3 决策记录）：进程隔离 = 等价于跑用户自己的脚本，
// 碰不到 jc 内部 API / Ctx，保留 dispatch 门禁；eval 会旁路全部门禁且 ESM 下无 require。
//
// 参数绑定：{{@rest}} 占位替换成剩余 argv；cmd 不含 {{@rest}} 时剩余 argv 追加到行尾。
// 只支持 {{@rest}}，不支持命名参数 {{name}}（那是 spawn 的 with.args 的职责）。
interface ShCfg { cmd: string }

// 纯函数：把 args 展开进 cmd。可测，不依赖 spawn。
export function expandShCmd(cmd: string, args: string[]): string {
  const rest = args.join(' ')
  return cmd.includes('{{@rest}}')
    ? cmd.replaceAll('{{@rest}}', rest)
    : rest ? `${cmd} ${rest}` : cmd
}

const shCap: Capability<ShCfg> = {
  parse(raw) {
    const o = assertObject(raw)
    return { cmd: assertString(o.cmd, 'cmd') }
  },
  run(cfg, args) {
    const cmd = expandShCmd(cfg.cmd, args)
    return new Promise<void>((resolve, reject) => {
      const child = spawn(cmd, [], { stdio: 'inherit', shell: true, windowsHide: true })
      child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`exit ${code}`)))
      child.on('error', reject)
    })
  },
}

// ---- 注册表 ----

// hook 名 → Capability。新能力在此注册一行。
export const capabilities: Record<string, Capability> = {
  spawn: spawnCap,
  open: openCap,
  sh: shCap,
  // proc 域
  'proc.port': procPortCap,
  'proc.portkill': procPortkillCap,
  'proc.kill': procKillCap,
  'proc.killname': procKillnameCap,
  'proc.ps': procPsCap,
  'proc.top': procTopCap,
  'proc.mem': procMemCap,
  'proc.psg': procPsgCap,
  // sys 域
  'sys.sysinfo': sysSysinfoCap,
  'sys.host': sysHostCap,
  'sys.uptime': sysUptimeCap,
  'sys.cpu': sysCpuCap,
  'sys.meminfo': sysMeminfoCap,
  'sys.disk': sysDiskCap,
  'sys.diskfull': sysDiskfullCap,
  'sys.gpu': sysGpuCap,
  'sys.bios': sysBiosCap,
  'sys.bat': sysBatCap,
  'sys.mon': sysMonCap,
  'sys.powercfg': sysPowercfgCap,
  // net 域
  'net.ip': netIpCap,
  'net.ip4': netIp4Cap,
  'net.dns': netDnsCap,
  'net.ns': netNsCap,
  'net.ping': netPingCap,
  'net.trace': netTraceCap,
  'net.route': netRouteCap,
  'net.conn': netConnCap,
  'net.wifi': netWifiCap,
  'net.wifipwd': netWifipwdCap,
  'net.wifiexp': netWifiexpCap,
  'net.proxy': netProxyCap,
  'net.portscan': netPortscanCap,
  'net.mac': netMacCap,
  'net.share': netShareCap,
  // fs 域
  'fs.ls': fsLsCap,
  'fs.pwd': fsPwdCap,
  'fs.cd': fsCdCap,
  'fs.rm': fsRmCap,
  'fs.del': fsDelCap,
  'fs.mkdir': fsMkdirCap,
  'fs.touch': fsTouchCap,
  'fs.cp': fsCpCap,
  'fs.mv': fsMvCap,
  'fs.find': fsFindCap,
  'fs.size': fsSizeCap,
  'fs.dtree': fsDtreeCap,
  'fs.ln': fsLnCap,
  // svc 域
  'svc.list': svcListCap,
  'svc.start': svcStartCap,
  'svc.stop': svcStopCap,
  'svc.restart': svcRestartCap,
  'svc.delayed': svcDelayedCap,
  // reg 域
  'reg.query': regQueryCap,
  'reg.set': regSetCap,
  'reg.del': regDelCap,
  'reg.find': regFindCap,
  // user 域
  'user.who': userWhoCap,
  'user.list': userListCap,
  'user.admin': userAdminCap,
  'user.runas': userRunasCap,
  // mgr 域
  'mgr.add': mgrAddCap,
  'mgr.backup': mgrBackupCap,
  'mgr.check': mgrCheckCap,
  'mgr.cname': mgrCnameCap,
  'mgr.config': mgrConfigCap,
  'mgr.export': mgrExportCap,
  'mgr.import': mgrImportCap,
  'mgr.install': mgrInstallCap,
  'mgr.list': mgrListCap,
  'mgr.rename': mgrRenameCap,
  'mgr.restore': mgrRestoreCap,
  'mgr.rm': mgrRmCap,
  'mgr.run': mgrRunCap,
  // happy 域
  'happy.stop': happyStopCap,
  // ws 域
  'ws.add': wsAddCap,
  'ws.list': wsListCap,
  'ws.rm': wsRmCap,
  'ws.edit': wsEditCap,
  'ws.code': wsCodeCap,
}

export function getCapability(hook: string): Capability {
  const cap = capabilities[hook]
  if (!cap) throw new Error(`未知 hook: ${hook}`)
  return cap
}
