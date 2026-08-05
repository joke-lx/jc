// src/groups/w/index.ts
// w 组。阶段 4a 完成：全部 87 条命令在 builtin.toml，从 toml 按 category 加载。
// 无 class import（旧 L2 class 已全部提炼为 Capability 并删除）。
import type { Group, Category } from '../../cli/types.js'
import { loadBuiltinCommands } from '../../core/toml.js'

// L1（pwr/task/tools/wsl）从 builtin.toml 按 group='w' + category 加载。
const wTomlCmds = loadBuiltinCommands().filter(c => c.group === 'w')
const byCategory = (cat: string) => wTomlCmds.filter(c => c.category === cat)

const procCategory: Category = {
  name: 'proc',
  description: '进程 (8)',
  commands: byCategory('proc'),
}

const sysCategory: Category = {
  name: 'sys',
  description: '系统信息 (12)',
  commands: byCategory('sys'),
}

const netCategory: Category = {
  name: 'net',
  description: '网络 (15)',
  commands: byCategory('net'),
}

const fileCategory: Category = {
  name: 'file',
  description: '文件/目录 (13)',
  commands: byCategory('file'),
}

const svcCategory: Category = {
  name: 'svc',
  description: '服务 (5)',
  commands: byCategory('svc'),
}

// L1：电源 (6) 全在 builtin.toml。
const pwrCategory: Category = {
  name: 'pwr',
  description: '电源 (6)',
  commands: byCategory('pwr'),
}

const regCategory: Category = {
  name: 'reg',
  description: '注册表 (4)',
  commands: byCategory('reg'),
}

// L1：计划任务 (3) 全在 builtin.toml。
const taskCategory: Category = {
  name: 'task',
  description: '计划任务 (3)',
  commands: byCategory('task'),
}

// L1：系统工具 (14) 全在 builtin.toml。
const toolsCategory: Category = {
  name: 'tools',
  description: '系统工具 (14)',
  commands: byCategory('tools'),
}

const userCategory: Category = {
  name: 'user',
  description: '用户 (4)',
  commands: byCategory('user'),
}

// L1：WSL/Docker (3) 全在 builtin.toml。
const wslCategory: Category = {
  name: 'wsl',
  description: 'WSL/Docker (3)',
  commands: byCategory('wsl'),
}

export const wGroup: Group = {
  name: 'w',
  alias: 'w',
  description: 'Windows 快捷命令集 / 系统工具',
  commands: [],
  categories: [procCategory, sysCategory, netCategory, fileCategory, svcCategory, pwrCategory, regCategory, taskCategory, toolsCategory, userCategory, wslCategory],
}
