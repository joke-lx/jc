// scripts/gen-manifest.mjs
// 生成各域的动作清单（对齐 nx-kv 的 scripts/gen-actions.mjs 机制）。
//
// 产出两份同源清单：
//   src/modules/<domain>/actions/_manifest.generated.ts   —— nx-kv 原位（域内 action 清单）
//   src/modules/<domain>/_manifest.generated.ts           —— 模块根（域 id + 重导出上面那份）
//
// 清单内容 = 本域的**对外动作全集**：
//   - actions/ 下的代码 action（一动作一文件，文件名即动作 id）；
//   - builtin.toml 里的声明式命令（hook 由 core 能力实现时，域内没有对应 action 文件）。
// 同一个 hook 既有代码 action 又出现在 TOML 里时只收一条（代码 action 那条带 hook 字段）。
//
// 用法：npm run gen:manifest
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
// 收录本域的全部对外动作：actions/ 下的代码 action + builtin.toml 里的声明式命令。
// **加一条 action = 新建一个文件 + 跑 \`npm run gen:manifest\`**；域的 index.ts 不需要改。

/** 清单条目。 */
export interface ManifestAction {
  /** 动作 id：代码 action 取文件名（去扩展名），TOML 命令取 \`<group>.<name>\`。 */
  id: string
  /** 实现来源：域内代码 action / builtin.toml 的声明式命令。 */
  source: 'action' | 'toml'
  /** 代码 action 的模块文件（相对域根）；TOML 命令为 undefined。 */
  module?: string
  /** 绑定的能力 hook（TOML 命令必有；代码 action 若对应某条 TOML 命令则带上）。 */
  hook?: string
}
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

  const cmds = tomlCommands.filter(c => c && c.group === domain)
  const cmdByHook = new Map()
  for (const c of cmds) {
    if (c.hook) cmdByHook.set(String(c.hook), c)
  }

  const entries = []
  const coveredHooks = new Set()

  // 代码 action：hook 名 → 文件名的约定（<domain>-<action>.ts）。
  for (const f of files) {
    const id = basename(f, '.ts')
    const hook = [...cmdByHook.keys()].find(h => h.replace(/\./g, '-') === id)
    if (hook) coveredHooks.add(hook)
    entries.push({
      id,
      source: 'action',
      module: `./actions/${f}`,
      hook: hook ?? undefined,
    })
  }

  // TOML 命令：域内没有对应代码 action 的（hook 由 core 能力实现）。
  for (const c of cmds) {
    const hook = String(c.hook || '')
    if (coveredHooks.has(hook)) continue
    entries.push({ id: `${c.group}.${c.name}`, source: 'toml', hook })
  }

  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const body = entries.map(e => {
    const parts = [`id: ${q(e.id)}`, `source: ${q(e.source)}`]
    if (e.module) parts.push(`module: ${q(e.module)}`)
    if (e.hook) parts.push(`hook: ${q(e.hook)}`)
    return `  { ${parts.join(', ')} },`
  }).join('\n')

  const actionsFile = `${HEADER}\nexport const ACTIONS: ManifestAction[] = [\n${body}\n]\n`
  writeFileSync(join(MODULES_DIR, domain, 'actions', '_manifest.generated.ts'), actionsFile)

  const rootFile = `${ROOT_HEADER}export { ACTIONS } from './actions/_manifest.generated.js'\nexport type { ManifestAction } from './actions/_manifest.generated.js'\n\n/** 域 id（与 CLI 组名一致）。 */\nexport const MODULE_ID = ${q(domain)}\n`
  writeFileSync(join(MODULES_DIR, domain, '_manifest.generated.ts'), rootFile)

  return { domain, actions: entries.length, toml: cmds.length }
}

const domains = readdirSync(MODULES_DIR, { withFileTypes: true })
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort()

for (const d of domains) {
  const r = build(d)
  console.log(`[gen-manifest] ${r.domain}: ${r.actions} actions (${r.toml} toml commands)`)
}
