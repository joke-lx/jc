// scripts/gen-manifest.mjs
// 生成各域的动作清单（对齐 nx-kv 的 scripts/gen-actions.mjs 机制）。
//
// 产出两份同源清单：
//   src/modules/<domain>/actions/_manifest.generated.ts   —— nx-kv 原位（域内 action 类清单 ACTIONS + TOML 声明式命令 TOML_COMMANDS）
//   src/modules/<domain>/_manifest.generated.ts           —— 模块根（域 id + 重导出上面那份）
//
// ACTIONS = 本域 actions/ 下**继承 ActionBase 的类**（一动作一文件，声明 + 契约 + 实现同文件），
// 由模块 index.ts 经 zodActionsOf 装配成 BoundAction——CLI（cli 路径）与 HTTP（action.http 路由）
// 同一声明派生，模块 index.ts 不需要改。
// TOML_COMMANDS = builtin.toml 里本域的声明式命令（hook 由 core 能力实现，不走 action 通道，仅存目）。
//
// 用法：pnpm run gen:manifest
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, basename } from 'node:path'
import { parse } from 'smol-toml'

const ROOT = process.cwd()
const MODULES_DIR = join(ROOT, 'src', 'modules')
const TOML = join(ROOT, 'src', 'core', 'builtin.toml')

const toml = parse(readFileSync(TOML, 'utf-8'))
const tomlCommands = Array.isArray(toml.command) ? toml.command : []

const HEADER = `// AUTO-GENERATED —— 由 scripts/gen-manifest.mjs 生成，勿手改。
//
// ACTIONS 收录本目录下所有继承 ActionBase 的类。**加一条 action = 新建一个文件 +
// 跑 \`pnpm run gen:manifest\`**；模块的 index.ts 不需要改。
// TOML_COMMANDS 存目 builtin.toml 里本域的声明式命令（hook 由 core 能力实现，不走 action 通道）。

import type { ActionBase } from '../../../runtime/action-base.js';
import type { Container } from '../../../runtime/container.js';

__IMPORTS__

/** 本模块的全部 action 类（容器按这个顺序建实例）。 */
export const ACTIONS: readonly (new (deps: Container) => ActionBase)[] = [
__CLASSES__
]

/** 声明式命令存目（id: \`<group>.<name>\`，hook: 能力名）。 */
export interface TomlCommandEntry {
  id: string
  hook: string
}

export const TOML_COMMANDS: readonly TomlCommandEntry[] = [
__TOML__
]
`

const ROOT_HEADER = `// AUTO-GENERATED —— 由 scripts/gen-manifest.mjs 生成，勿手改。
//
// 模块根清单：声明域 id + 重导出 actions 清单（真值只有一份，在 actions/_manifest.generated.ts）。

`

function q(s) {
  return `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function build(domain) {
  const actionsDir = join(MODULES_DIR, domain, 'actions')
  mkdirSync(actionsDir, { recursive: true })
  const files = existsSync(actionsDir)
    ? readdirSync(actionsDir).filter(f => f.endsWith('.ts') && !f.startsWith('_')).sort()
    : []

  // 类清单：扫每个 action 文件的 `export class X extends ActionBase`（与 nx-kv gen-actions 同口径）。
  const classes = []
  for (const f of files) {
    const src = readFileSync(join(actionsDir, f), 'utf-8')
    const m = src.match(/export class (\w+) extends ActionBase/)
    if (m) classes.push({ file: f, name: m[1] })
  }

  const cmds = tomlCommands.filter(c => c && c.group === domain)
  const tomlEntries = cmds.map(c => ({ id: `${c.group}.${c.name}`, hook: String(c.hook || '') }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const classLines = classes.map(c => `  ${c.name},`)
  const importLines = classes.map(c => `import { ${c.name} } from './${c.file.replace(/\.ts$/, '.js')}';`)
  const tomlLines = tomlEntries.map(e => `  { id: ${q(e.id)}, hook: ${q(e.hook)} },`)

  const actionsFile = HEADER
    .replace('__IMPORTS__', importLines.join('\n') || '// （本域暂无 ActionBase 类）')
    .replace('__CLASSES__', classLines.join('\n') || '  // （本域暂无 ActionBase 类）')
    .replace('__TOML__', tomlLines.join('\n') || '  // （本域暂无声明式命令）')
  writeFileSync(join(MODULES_DIR, domain, 'actions', '_manifest.generated.ts'), actionsFile)

  const rootFile = `${ROOT_HEADER}export { ACTIONS, TOML_COMMANDS } from './actions/_manifest.generated.js'\nexport type { TomlCommandEntry } from './actions/_manifest.generated.js'\n\n/** 域 id（与 CLI 组名一致）。 */\nexport const MODULE_ID = ${q(domain)}\n`
  writeFileSync(join(MODULES_DIR, domain, '_manifest.generated.ts'), rootFile)

  return { domain, actions: classes.length, toml: tomlEntries.length }
}

const domains = readdirSync(MODULES_DIR, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort()

for (const d of domains) {
  const r = build(d)
  console.log(`[gen-manifest] ${r.domain}: ${r.actions} actions (${r.toml} toml commands)`)
}
