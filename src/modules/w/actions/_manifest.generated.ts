// AUTO-GENERATED —— 由 scripts/gen-manifest.mjs 生成，勿手改。
//
// ACTIONS 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 `pnpm run gen:manifest`**；模块的 index.ts 不需要改。
// TOML_COMMANDS 存目 builtin.toml 里本域的声明式命令（hook 由 core 能力实现，不走 action 通道）。

import type { ActionBase } from '../../../runtime/action-base.js';
import type { Container } from '../../../runtime/container.js';

// （本域暂无 ActionBase 类）

/** 本模块的全部 action 类（容器按这个顺序建实例）。 */
export const ACTIONS: readonly (new (deps: Container) => ActionBase)[] = [
  // （本域暂无 ActionBase 类）
]

/** 声明式命令存目（id: `<group>.<name>`，hook: 能力名）。 */
export interface TomlCommandEntry {
  id: string
  hook: string
}

export const TOML_COMMANDS: readonly TomlCommandEntry[] = [
  { id: 'w.admin', hook: 'user.admin' },
  { id: 'w.bat', hook: 'sys.bat' },
  { id: 'w.bios', hook: 'sys.bios' },
  { id: 'w.cancel', hook: 'spawn' },
  { id: 'w.cd', hook: 'fs.cd' },
  { id: 'w.code', hook: 'open' },
  { id: 'w.conn', hook: 'net.conn' },
  { id: 'w.control', hook: 'open' },
  { id: 'w.cp', hook: 'fs.cp' },
  { id: 'w.cpu', hook: 'sys.cpu' },
  { id: 'w.del', hook: 'fs.del' },
  { id: 'w.devmgmt', hook: 'open' },
  { id: 'w.disk', hook: 'sys.disk' },
  { id: 'w.diskfull', hook: 'sys.diskfull' },
  { id: 'w.diskmgmt', hook: 'open' },
  { id: 'w.dns', hook: 'net.dns' },
  { id: 'w.docker', hook: 'spawn' },
  { id: 'w.dtree', hook: 'fs.dtree' },
  { id: 'w.eventvwr', hook: 'open' },
  { id: 'w.find', hook: 'fs.find' },
  { id: 'w.gpedit', hook: 'open' },
  { id: 'w.gpu', hook: 'sys.gpu' },
  { id: 'w.here', hook: 'open' },
  { id: 'w.host', hook: 'sys.host' },
  { id: 'w.ip', hook: 'net.ip' },
  { id: 'w.ip4', hook: 'net.ip4' },
  { id: 'w.k', hook: 'proc.kill' },
  { id: 'w.kn', hook: 'proc.killname' },
  { id: 'w.ln', hook: 'fs.ln' },
  { id: 'w.lock', hook: 'spawn' },
  { id: 'w.logout', hook: 'spawn' },
  { id: 'w.ls', hook: 'fs.ls' },
  { id: 'w.mac', hook: 'net.mac' },
  { id: 'w.mem', hook: 'proc.mem' },
  { id: 'w.meminfo', hook: 'sys.meminfo' },
  { id: 'w.mkdir', hook: 'fs.mkdir' },
  { id: 'w.mon', hook: 'sys.mon' },
  { id: 'w.msconfig', hook: 'open' },
  { id: 'w.mv', hook: 'fs.mv' },
  { id: 'w.ns', hook: 'net.ns' },
  { id: 'w.off', hook: 'spawn' },
  { id: 'w.p', hook: 'proc.port' },
  { id: 'w.perfmon', hook: 'open' },
  { id: 'w.ping', hook: 'net.ping' },
  { id: 'w.pk', hook: 'proc.portkill' },
  { id: 'w.portscan', hook: 'net.portscan' },
  { id: 'w.powercfg', hook: 'sys.powercfg' },
  { id: 'w.proxy', hook: 'net.proxy' },
  { id: 'w.ps', hook: 'proc.ps' },
  { id: 'w.psg', hook: 'proc.psg' },
  { id: 'w.pwd', hook: 'fs.pwd' },
  { id: 'w.reboot', hook: 'spawn' },
  { id: 'w.reg', hook: 'reg.query' },
  { id: 'w.regdel', hook: 'reg.del' },
  { id: 'w.reged', hook: 'open' },
  { id: 'w.regfind', hook: 'reg.find' },
  { id: 'w.regset', hook: 'reg.set' },
  { id: 'w.resmon', hook: 'open' },
  { id: 'w.rm', hook: 'fs.rm' },
  { id: 'w.route', hook: 'net.route' },
  { id: 'w.runas', hook: 'user.runas' },
  { id: 'w.services', hook: 'open' },
  { id: 'w.share', hook: 'net.share' },
  { id: 'w.size', hook: 'fs.size' },
  { id: 'w.sleep', hook: 'spawn' },
  { id: 'w.svc', hook: 'svc.list' },
  { id: 'w.svcdelayed', hook: 'svc.delayed' },
  { id: 'w.svcrestart', hook: 'svc.restart' },
  { id: 'w.svcstart', hook: 'svc.start' },
  { id: 'w.svcstop', hook: 'svc.stop' },
  { id: 'w.sysinfo', hook: 'sys.sysinfo' },
  { id: 'w.task', hook: 'spawn' },
  { id: 'w.taskmgr', hook: 'open' },
  { id: 'w.taskrun', hook: 'spawn' },
  { id: 'w.taskstop', hook: 'spawn' },
  { id: 'w.top', hook: 'proc.top' },
  { id: 'w.touch', hook: 'fs.touch' },
  { id: 'w.trace', hook: 'net.trace' },
  { id: 'w.uptime', hook: 'sys.uptime' },
  { id: 'w.users', hook: 'user.list' },
  { id: 'w.who', hook: 'user.who' },
  { id: 'w.wifi', hook: 'net.wifi' },
  { id: 'w.wifiexp', hook: 'net.wifiexp' },
  { id: 'w.wifipwd', hook: 'net.wifipwd' },
  { id: 'w.wsl', hook: 'spawn' },
  { id: 'w.wslkill', hook: 'spawn' },
  { id: 'w.wt', hook: 'open' },
]
