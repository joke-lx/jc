import { cliText, error, success, warning } from '../../../shared/output.js'
import { isInteractive, prompt, NoTTYError } from '../../../shared/registry-prompt.js'
import { addItem, getItem } from '../ops/registry-ops.js'
import { ALIAS_RE, type RegistryItemKind } from '../../../shared/registry-types.js'
import { validateSource } from '../../../shared/registry-validate.js'
import { spawnSync } from 'child_process'
import { existsSync, mkdirSync } from 'fs'
import { delimiter, dirname, join } from 'path'

// src/modules/mgr/actions/mgr-add.ts

const VALID_KINDS: RegistryItemKind[] = ['npm', 'py', 'exe']
// Go 安装是 add 的"第 4 种 kind"。它仍把 RegistryItem.kind 写成 'exe'（持久化形状不变，
// 所有 run/backup/restore 逻辑零改动）；'go' 只在 add CLI 层做"走 go install"分支。
// 故 RegistryItemKind 类型不动，只在 add 内放一个独立的 install-flavor 常量。
const VALID_INSTALL_FLAVORS = ['npm', 'py', 'exe', 'go'] as const
type InstallFlavor = typeof VALID_INSTALL_FLAVORS[number]

interface ParsedArgs {
  kind?: InstallFlavor
  source?: string
  alias?: string
  desc: string
  // --install 模式：用 installCmd 安装工具，binName 是安装后要定位的可执行名。
  // 这两个字段与 source 互斥：source 用于"已存在的本地路径/包名/URL"，
  // installCmd 用于"通过 shell 命令安装后再注册"。
  install?: string
  bin?: string
}

function parseArgs(args: string[]): ParsedArgs {
  let kind: InstallFlavor | undefined
  let source: string | undefined
  let alias: string | undefined
  let desc = ''
  let install: string | undefined
  let bin: string | undefined
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--alias') { alias = args[++i] }
    else if (a === '--desc') { desc = args[++i] ?? '' }
    else if (a === '--install') { install = args[++i] }
    else if (a === '--bin') { bin = args[++i] }
    else if (!kind) {
      if (!VALID_INSTALL_FLAVORS.includes(a as InstallFlavor)) {
        console.error(error(`未知类型: ${a}`))
        process.exit(1)
      }
      kind = a as InstallFlavor
    } else if (!source) { source = a }
  }
  return { kind, source, alias, desc, install, bin }
}

// 交互式收集缺失字段。
// 流程：先确认模式（install / 常规）→ 走对应分支收集必填项。
// 这样保证了常规模式（kind→source→alias→desc）顺序不变，老测试和旧命令行习惯不被打破。
async function collectInteractive(current: ParsedArgs): Promise<Required<ParsedArgs>> {
  let kind = current.kind
  let source = current.source
  let alias = current.alias
  let desc = current.desc
  let install = current.install
  let bin = current.bin

  if (!kind) {
    while (true) {
      const ans = await prompt('kind? [npm/py/exe/go]: ')
      if (VALID_INSTALL_FLAVORS.includes(ans as InstallFlavor)) { kind = ans as InstallFlavor; break }
      console.log(`无效 kind: ${ans || '(空)'}`)
    }
  }

  // go 不走 --install（go install 本身就是 install）；其它 kind 进入交互时，
  // 若已有 install 则走 install 分支；否则让用户选模式。已给 source 也走常规分支。
  if (kind === 'go') {
    if (!source) source = await prompt('Go 包（如 golang.org/x/tools/gopls@latest）: ')
  } else {
    let useInstall = !!install
    if (!install && !source) {
      const ans = await prompt('使用 --install 模式? (先跑安装命令再注册) [y/N]: ')
      useInstall = ans.toLowerCase() === 'y'
      if (useInstall) install = ''
    }

    if (useInstall) {
      if (!install) install = await prompt('安装命令? (如: uv tool install <pkg>): ')
      if (!bin) bin = await prompt('bin 名? (安装后要定位的可执行名): ')
    } else {
      if (!source) source = await prompt('source? (npm 包名 / URL / 本地路径): ')
    }
  }

  if (!alias) {
    while (true) {
      const ans = await prompt('alias? (^[a-z0-9][a-z0-9_-]{0,31}$): ')
      if (ALIAS_RE.test(ans)) { alias = ans.toLowerCase(); break }
      console.log(`非法 alias: ${ans || '(空)'}`)
    }
  }
  if (!desc) {
    desc = await prompt('desc? (空跳过): ')
  }
  return {
    kind: kind!, source: source || '', alias: alias!, desc,
    install: install || '', bin: bin || '',
  }
}

// --install 模式：跑 installCmd，从 PATH 找到 bin 的绝对路径。
// 任何一步失败都不写 registry，让用户能 retry。
function installAndLocate(installCmd: string, binName: string): { ok: true; exec: string } | { ok: false; reason: string } {
  console.log(`运行: ${installCmd}`)
  const r = spawnSync(installCmd, { shell: true, stdio: 'inherit' })
  if (r.status !== 0) {
    return { ok: false, reason: `install 失败: exit ${r.status}` }
  }
  // Windows 用 where，Unix 用 which。
  const finder = process.platform === 'win32' ? 'where' : 'which'
  const w = spawnSync(finder, [binName], { shell: true })
  const out = w.stdout.toString().trim().split(/\r?\n/).filter(Boolean)
  if (out.length === 0) {
    return { ok: false, reason: `未在 PATH 中找到 ${binName}（检查安装是否成功，或 PATH 是否需要重开终端）` }
  }
  // 取第一个匹配路径。多版本共存时第一个通常是最新安装的。
  const exec = out[0]!
  return { ok: true, exec }
}

// --kind go：解析 GOBIN（$GOBIN → go env GOBIN → go env GOPATH/bin）→ ensure 目录
// → go install <pkg> → 验证 <GOBIN>/<bin>.exe 存在。失败不写 registry。
//
// bin 命名规则（与 mgr.go 原版本保持一致）：pkg basename 即 bin 名；
// `golang.org/x/tools/gopls@latest` → `gopls`。
function binNameFromPkg(pkg: string): string {
  const at = pkg.lastIndexOf('@')
  const path = at > 0 ? pkg.slice(0, at) : pkg
  const trimmed = path.replace(/\/+$/, '')
  const idx = trimmed.lastIndexOf('/')
  const base = idx >= 0 ? trimmed.slice(idx + 1) : trimmed
  return base || trimmed
}

// 读 go env 一行；go 不存在/失败返回 null。
function goEnvOne(key: 'GOBIN' | 'GOPATH'): string | null {
  const r = spawnSync('go', ['env', key], { shell: true })
  if (r.status !== 0 || r.error) return null
  const v = r.stdout.toString().trim()
  return v.length > 0 ? v : null
}

function goInstallAndLocate(pkg: string, binOverride?: string): { ok: true; exec: string; gobin: string; gobinSource: 'env' | 'go-env' | 'gopath'; finalSource: string } | { ok: false; reason: string } {
  const resolved = resolveGobinDetailed()
  if (!resolved) return { ok: false, reason: '无法定位 GOBIN：未设置 $GOBIN，且未找到 `go` 命令（请安装 Go，或显式指定 GOBIN 后重试）' }
  const { path: gobin, source: gobinSource } = resolved
  if (!existsSync(gobin)) {
    try { mkdirSync(gobin, { recursive: true }) } catch (e) {
      return { ok: false, reason: `创建 GOBIN 失败: ${(e as Error).message}` }
    }
  }

  // 本地路径（绝对 / ~ 开头 / ./ ../）走 `go install .`（cwd=该目录），处理"自己的 Go 项目"场景。
  // 其它情形（golang.org/...、github.com/...）按原来的 `go install <pkg>` 走注册表工具链。
  const local = isLocalGoPath(pkg)
  const inferred = binOverride || (local ? basenameOf(pkg) : binNameFromPkg(pkg))
  const binName = inferred
  let cmd: string
  let cwd: string | undefined
  let finalSource: string
  if (local) {
    cwd = pkg
    cmd = 'go install .'
    finalSource = `go install .（cwd=${pkg}）`
    console.log(`运行: ${cmd}（cwd=${cwd}）`)
  } else {
    cmd = `go install ${pkg}`
    finalSource = cmd
    console.log(`运行: ${cmd}`)
  }
  // workspace 成员探测：祖先目录有 go.work → 不传 GOWORK=off（保留 replace 指令）；
  // 否则 → 传 GOWORK=off，让 Go 按单模块构建（绕过 workspace 主模块检查）。
  const probeStart = cwd || process.cwd()
  const env = findGoWork(probeStart) ? process.env : { ...process.env, GOWORK: 'off' }
  const r = spawnSync(cmd, { stdio: 'inherit', shell: true, windowsHide: true, cwd, env })
  if (r.status !== 0 || r.error) {
    const why = r.error ? ` (${r.error.message})` : ''
    const hint = local
      ? '（本地路径需含 go.mod 且为 main 包；workspace 子模块已自动传 GOWORK=off）'
      : ''
    return { ok: false, reason: `go install 失败: exit ${r.status ?? '?'}${why}${hint}` }
  }
  const binPath = join(gobin, process.platform === 'win32' ? `${binName}.exe` : binName)
  if (!existsSync(binPath)) {
    return { ok: false, reason: `未在 GOBIN 找到产物: ${binPath}（包名与最后一段不一致？请用 --bin 指定实际 bin 名后手动 mgr add exe）` }
  }
  return { ok: true, exec: binPath, gobin, gobinSource, finalSource }
}

// 判定"本地 Go 路径"：绝对盘符 / ~ / ./ ../ 开头 → 走 `go install .`。
// 否则视为注册表工具链（golang.org/x/...、github.com/user/repo@ver）。
function isLocalGoPath(p: string): boolean {
  if (p.startsWith('./') || p.startsWith('../') || p.startsWith('~/')) return true
  // Windows 盘符开头：D:\ 或 D:/
  if (/^[a-zA-Z]:[\\/]/.test(p)) return true
  // POSIX 绝对路径：/开头
  if (p.startsWith('/')) return true
  return false
}

// 从 start 目录向上找 go.work（用于 workspace 成员探测）。
// 在 workspace 内 → go install 会按主模块解析；不传 GOWORK=off 保留 replace 指令。
// 不在 workspace → go install . 会被 workspace 的主模块拒绝；传 GOWORK=off 绕过。
// 找到返回 go.work 的绝对路径；到根目录都没找到返回 null。
function findGoWork(start: string): string | null {
  let d = start
  while (true) {
    const candidate = join(d, 'go.work')
    if (existsSync(candidate)) return candidate
    const parent = dirname(d)
    if (parent === d) return null
    d = parent
  }
}

// 取路径最后一段作为 bin 名（用于本地路径推断）。
function basenameOf(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '')
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed
}

// 解析 GOBIN 并返回来源标签；失败返回 null。独立函数便于测试复用。
function resolveGobinDetailed(): { path: string; source: 'env' | 'go-env' | 'gopath' } | null {
  if (process.env.GOBIN && process.env.GOBIN.trim().length > 0) return { path: process.env.GOBIN, source: 'env' }
  const goGob = goEnvOne('GOBIN')
  if (goGob) return { path: goGob, source: 'go-env' }
  const goPath = goEnvOne('GOPATH')
  if (goPath) {
    const first = goPath.split(delimiter).find(s => s.trim().length > 0)
    if (first) return { path: join(first, 'bin'), source: 'gopath' }
  }
  return null
}

// PATH 里是否包含 dir（大小写不敏感，跨平台 delimiter）。
function isInPath(dir: string): boolean {
  const list = (process.env.PATH || '').split(delimiter)
  const target = dir.replace(/[\\/]+$/, '').toLowerCase()
  return list.some(p => p.replace(/[\\/]+$/, '').toLowerCase() === target)
}

// add go 成功后打印 GOBIN 诊断：来源标签 + PATH 检查 + 不在 PATH 时的修复提示。
// 来源标签：env → $GOBIN 环境变量；go-env → `go env GOBIN`；gopath → GOPATH/bin。
function printGoDiagnostics(gobin: string, source: 'env' | 'go-env' | 'gopath'): void {
  const label = source === 'env' ? '$GOBIN 环境变量'
              : source === 'go-env' ? 'go env GOBIN'
              : 'go env GOPATH 首段 + /bin'
  console.log(`GOBIN: ${gobin}（来源: ${label}）`)
  if (!isInPath(gobin)) {
    console.log()
    console.log(warning(`GOBIN 不在 PATH；装好的工具在 shell 里直接调不到`))
    if (process.platform === 'win32') {
      console.log(cliText(`  setx PATH "$env:PATH;${gobin}"`))
    } else {
      console.log(`  export PATH="$PATH:${gobin}"`)
    }
  }
}

async function executeAdd(args: string[]): Promise<void> {

  let parsed = parseArgs(args)
  // 缺参检测：常规模式要 kind+source+alias；install 模式要 kind+install+bin+alias；
  // go 模式要 kind + pkg + alias（alias 不可从 binName 自动顶——CLI 路径必须显式给）。
  let incomplete = false
  if (parsed.kind === 'go') {
    incomplete = !parsed.kind || !parsed.source || !parsed.alias
  } else if (parsed.install) {
    incomplete = !parsed.kind || !parsed.install || !parsed.bin || !parsed.alias
  } else {
    incomplete = !parsed.kind || !parsed.source || !parsed.alias
  }
  // --install 与 source / alias 冲突的检测（不能既给 source 又给 install）。
  if (parsed.install && parsed.source) {
    console.error(error('--install 与 source 互斥：要么传 source，要么传 --install + --bin'))
    process.exit(1)
  }
  if (parsed.install && !parsed.bin) {
    console.error(error('--install 必须配合 --bin <name>'))
    process.exit(1)
  }
  // kind=go 不接受 --install（go install 本身就是 install），不接受 --cmd。
  if (parsed.kind === 'go' && parsed.install) {
    console.error(error('kind=go 已是 install 形态，不要再传 --install'))
    process.exit(1)
  }

  if (incomplete) {
    if (!isInteractive()) {
      console.error(error(cliText('用法: {cli} mgr add <npm|py|exe> <source> --alias <alias> [--desc <desc>]')))
      console.error(error(cliText('        {cli} mgr add go <pkg>[@<ver>] [--alias <alias>] [--desc <desc>]')))
      console.error(error(cliText('        {cli} mgr add <npm|py|exe> --install "<cmd>" --bin <name> --alias <alias>')))
      console.error(error('提示: 缺少参数且当前为非交互模式。'))
      process.exit(1)
    }
    try {
      parsed = await collectInteractive(parsed)
    } catch (e) {
      if (e instanceof NoTTYError) {
        console.error(error(e.message))
        process.exit(2)
      }
      throw e
    }
  }

  const { kind, source, alias, desc, install, bin } = parsed
  if (!kind || !alias) {
    console.error(error(cliText('用法: {cli} mgr add <npm|py|exe> <source> --alias <alias>')))
    process.exit(1)
  }
  if (!ALIAS_RE.test(alias)) { console.error(error(`alias 非法: ${alias}`)); process.exit(1) }
  const normalizedAlias = alias.toLowerCase()
  if (getItem(normalizedAlias)) { console.error(error(`alias 已存在: ${normalizedAlias}`)); process.exit(2) }

  let exec: string
  let finalSource: string
  let persistKind: RegistryItemKind
  // kind=go 成功路径下用于打印 GOBIN 诊断（来源 + PATH 检查）。
  let goGob: { path: string; source: 'env' | 'go-env' | 'gopath' } | null = null
  if (kind === 'go') {
    // kind=go 走 go install + GOBIN 校验。alias 必显式提供（CLI 无 TTY 时由 incomplete 检测保证）。
    if (!source) {
      console.error(error('kind=go 需要 Go 包名（如 golang.org/x/tools/gopls@latest）'))
      process.exit(1)
    }
    const r = goInstallAndLocate(source, bin || undefined)
    if (!r.ok) { console.error(error(r.reason)); process.exit(2) }
    exec = r.exec
    finalSource = r.finalSource
    persistKind = 'exe'   // 持久化用 exe，让 run/backup/restore 全部走原有路径
    goGob = { path: r.gobin, source: r.gobinSource }
  } else if (install && bin) {
    // --install 模式：跑 install cmd + which 找 bin。
    const r = installAndLocate(install, bin)
    if (!r.ok) { console.error(error(r.reason)); process.exit(2) }
    exec = r.exec
    // source 保存 install cmd 便于将来 audit / restore 重建。
    finalSource = install
    persistKind = kind as RegistryItemKind
  } else {
    if (!source) {
      console.error(error(cliText('用法: {cli} mgr add <npm|py|exe> <source> --alias <alias>')))
      process.exit(1)
    }
    const v = await validateSource({ kind: kind as RegistryItemKind, source, alias: normalizedAlias, desc })
    if (!v.ok) { console.error(error(v.reason)); process.exit(2) }
    exec = v.exec
    finalSource = source
    persistKind = kind as RegistryItemKind
  }

  const now = new Date().toISOString()
  addItem({ kind: persistKind, source: finalSource, alias: normalizedAlias, desc, exec, createdAt: now, sourceVerifiedAt: now })
  console.log(success(`已注册: ${normalizedAlias} -> ${exec}`))
  // kind=go 成功路径额外打印 GOBIN 诊断（来源 + PATH 检查），让用户装完就懂路径。
  // 直接复用 goInstallAndLocate 返回的来源标签，不二次 spawn `go env`。
  if (goGob) printGoDiagnostics(goGob.path, goGob.source)

}
import type { Capability } from '../../../core/capabilities.js'

export const mgrAddCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeAdd(args),
}

// 兼容转发：测试直接调 handler(args) 时转发到 cap（cap 是真正执行）。
export async function handler(args: string[]): Promise<void> {
  return mgrAddCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}
