// tests/cli/mgr/add-go.test.ts
// 覆盖 jc mgr add go：用 go install 把 Go 工具装到 GOBIN，持久化为 kind=exe。
// 设计要点：和 add.test.ts / add-install.test.ts 同样的 XDG 临时目录 + vi.mock(child_process) 模式。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, delimiter, basename } from 'path'

vi.mock('child_process', async () => {
  const actual = await vi.importActual<typeof import('child_process')>('child_process')
  return { ...actual, spawnSync: vi.fn() }
})

import * as cp from 'child_process'
import { readRegistry } from '../../../src/modules/mgr/infra/registry-store.js'

const ORIGINAL_PLATFORM = process.platform
function setPlatform(p: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value: p, configurable: true })
}
function restorePlatform() {
  Object.defineProperty(process, 'platform', { value: ORIGINAL_PLATFORM, configurable: true })
}

describe('mgr add go', () => {
  let dir: string
  let gobin: string
  let origXdg: string | undefined
  let origAppData: string | undefined
  let origGobEnv: string | undefined
  let exitSpy: ReturnType<typeof vi.spyOn> | undefined

  beforeEach(() => {
    origXdg = process.env.XDG_CONFIG_HOME
    origAppData = process.env.APPDATA
    origGobEnv = process.env.GOBIN
    dir = mkdtempSync(join(tmpdir(), 'jc-add-go-'))
    gobin = mkdtempSync(join(tmpdir(), 'jc-add-go-gobin-'))
    delete process.env.APPDATA
    process.env.XDG_CONFIG_HOME = dir
    process.env.GOBIN = gobin  // 强制走 env GOBIN，确定性强
  })
  afterEach(() => {
    if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = origXdg
    if (origAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = origAppData
    if (origGobEnv === undefined) delete process.env.GOBIN
    else process.env.GOBIN = origGobEnv
    if (dir) rmSync(dir, { recursive: true, force: true })
    if (gobin) rmSync(gobin, { recursive: true, force: true })
    restorePlatform()
    exitSpy?.mockRestore()
    vi.restoreAllMocks()
  })

  function mockGoInstallSuccess(binName: string, withExt = true) {
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, args?: any) => {
      // add.go 现在把整条命令作为 shell 字符串传（cmd="go install <pkg>"），而不是 (bin, argv) 结构。
      // 老代码（旧 mgr.go）走的是 spawn('go', ['install', pkg]) 形式。新测试两种都接受。
      const isInstallCmd = (cmd === 'go' && Array.isArray(args) && args[0] === 'install')
        || (typeof cmd === 'string' && cmd.startsWith('go install '))
      if (isInstallCmd) {
        const target = process.env.GOBIN || gobin
        const name = withExt ? `${binName}.exe` : binName
        writeFileSync(join(target, name), 'fake')
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
  }
  function mockGoInstallFail() {
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, args?: any) => {
      const isInstallCmd = (cmd === 'go' && Array.isArray(args) && args[0] === 'install')
        || (typeof cmd === 'string' && cmd.startsWith('go install '))
      if (isInstallCmd) {
        return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('build err') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
  }

  it('install success: persists as kind=exe with exec=GOBIN/bin and source=`go install <pkg>`', async () => {
    setPlatform('win32')
    mockGoInstallSuccess('gopls')
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp'])
    const reg = readRegistry()
    expect(reg.items).toHaveLength(1)
    const it0 = reg.items[0]
    expect(it0.alias).toBe('gp')
    expect(it0.kind).toBe('exe')   // 持久化用 exe，不引入新 kind
    expect(it0.source).toBe('go install golang.org/x/tools/gopls@latest')
    expect(it0.exec).toBe(join(gobin, 'gopls.exe'))
  })

  it('install failure: exit 2, no registry write', async () => {
    setPlatform('win32')
    mockGoInstallFail()
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(
      handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp']),
    ).rejects.toThrow(/exit-2/)
    expect(readRegistry().items).toHaveLength(0)
  })

  it('missing alias (non-TTY): exit 1', async () => {
    setPlatform('win32')
    mockGoInstallSuccess('gopls')
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(
      handler(['go', 'golang.org/x/tools/gopls@latest']),
    ).rejects.toThrow(/exit-1/)
    expect(readRegistry().items).toHaveLength(0)
  })

  it('kind=go + --install 互斥 → exit 1', async () => {
    setPlatform('win32')
    mockGoInstallSuccess('gopls')
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(
      handler(['go', 'pkg', '--install', 'go install pkg', '--alias', 'x']),
    ).rejects.toThrow(/exit-1/)
    expect(readRegistry().items).toHaveLength(0)
  })

  it('GOBIN 不可达 → exit 2', async () => {
    setPlatform('win32')
    delete process.env.GOBIN
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any) => {
      if (cmd === 'go') return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from(''), error: new Error('no go') } as any
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(
      handler(['go', 'pkg', '--alias', 'x']),
    ).rejects.toThrow(/exit-2/)
  })

  it('GOBIN 路径含空格：产物落在 spaced 路径，registry exec 保留全路径', async () => {
    setPlatform('win32')
    // 用一个临时目录覆盖 GOBIN，让 bin 真实落在含空格的子目录里。
    const spacedGob = join(gobin, 'spaced dir', 'bin')
    // 临时改 GOBIN 到 spaced 子目录
    process.env.GOBIN = spacedGob
    mockGoInstallSuccess('gopls')
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp'])
    const reg = readRegistry()
    expect(reg.items[0].exec).toBe(join(spacedGob, 'gopls.exe'))
    expect(reg.items[0].exec).toContain(' ')  // 含空格路径，验证 backup localPathOf 也能正确处理
  })

  it('alias 默认 → 必须由用户显式提供（CLI 路径）；非 TTY 缺 alias 报 exit 1', async () => {
    setPlatform('win32')
    mockGoInstallSuccess('gopls')
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(handler(['go', 'pkg'])).rejects.toThrow(/exit-1/)
  })

  it('printGoDiagnostics: env 源 + GOBIN 在 PATH → 不打印 warning/fix', async () => {
    setPlatform('win32')
    process.env.PATH = `${gobin}${delimiter}${process.env.PATH || ''}`
    mockGoInstallSuccess('gopls')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp'])
    const text = log.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(text).toContain(`GOBIN: ${gobin}`)
    expect(text).toContain('来源: $GOBIN 环境变量')
    expect(text).not.toContain('不在 PATH')
    expect(text).not.toContain('setx PATH')
  })

  it('printGoDiagnostics: GOBIN 不在 PATH → warning + 平台对应修复命令', async () => {
    setPlatform('win32')
    // 故意把 PATH 清到不含 GOBIN 的状态
    process.env.PATH = 'C:\\Windows'
    mockGoInstallSuccess('gopls')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp'])
    const text = log.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(text).toContain(`GOBIN: ${gobin}`)
    expect(text).toContain('不在 PATH')
    expect(text).toContain('setx PATH')
    expect(text).toContain(gobin)
  })

  it('printGoDiagnostics: posix 下用 export PATH 修复提示', async () => {
    setPlatform('linux')
    process.env.PATH = '/usr/bin'
    mockGoInstallSuccess('gopls', false)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', 'golang.org/x/tools/gopls@latest', '--alias', 'gp'])
    const text = log.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(text).toContain('GOBIN:')
    expect(text).toContain('不在 PATH')
    expect(text).toContain('export PATH="$PATH:')
    expect(text).toContain(gobin)
    expect(text).not.toContain('setx PATH')
  })

  it('local path: 绝对盘符路径 → spawn `go install .` with cwd=path, binName=目录 basename', async () => {
    setPlatform('win32')
    // 用唯一子目录避免跨用例冲突（mkdtempSync 已经唯一，但 add.go 会在 gobin 下 mkdir projectDir）
    const projectDir = mkdtempSync(join(gobin, 'proj-'))
    let captured: { cmd: string; cwd?: string } | undefined
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, opts?: any) => {
      if (typeof cmd === 'string' && cmd === 'go install .') {
        captured = { cmd, cwd: opts?.cwd }
        const bin = `myproj-${process.pid}.exe`
        writeFileSync(join(gobin, bin), 'fake')
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    // 用 --bin 指定真实落点，避免依赖 basenameOf 推断（推断归另一用例）
    await handler(['go', projectDir, '--alias', 'mp', '--bin', `myproj-${process.pid}`])
    expect(captured?.cmd).toBe('go install .')
    // win32 下 spawn 透传过来的 cwd 可能用反斜杠，比较前 normalize。
    expect(captured?.cwd?.replace(/\\/g, '/')).toBe(projectDir.replace(/\\/g, '/'))
    const reg = readRegistry()
    expect(reg.items[0].exec).toBe(join(gobin, `myproj-${process.pid}.exe`))
    expect(reg.items[0].source).toBe(`go install .（cwd=${projectDir}）`)
  })

  it('local path: ./ ../ ~/ 同样判定为本地；binName 由 basenameOf 推断', async () => {
    setPlatform('linux')
    // 用 POSIX 路径，让 isLocalGoPath 命中 `/^\//`；放在 tmpdir 下避免与 gobin 内子目录撞名。
    const projectDir = `/tmp/jc-go-localproj-${process.pid}-${Date.now()}`
    const expectedBin = basename(projectDir)
    let captured: { cmd: string; cwd?: string } | undefined
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, _opts?: any) => {
      if (typeof cmd === 'string' && cmd === 'go install .') {
        captured = { cmd, cwd: _opts?.cwd }
        // 模拟 go install 把 bin 落到 GOBIN，bin 名 = projectDir basename
        writeFileSync(join(gobin, expectedBin), 'fake')
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', projectDir, '--alias', 'rp'])
    expect(captured?.cmd).toBe('go install .')
    expect(captured?.cwd).toBe(projectDir)
    const reg = readRegistry()
    expect(reg.items[0].exec).toBe(join(gobin, expectedBin))
  })

  it('local path: go install . 失败 → exit 2 + 提示 main/模块路径', async () => {
    setPlatform('win32')
    const projectDir = mkdtempSync(join(tmpdir(), 'jc-go-badproj-'))
    vi.mocked(cp.spawnSync).mockImplementation(((_cmd: any, _a?: any, _o?: any) => {
      return { status: 1, stdout: Buffer.from(''), stderr: Buffer.from('go: go.mod file not found') } as any
    }) as any)
    exitSpy = vi.spyOn(process, 'exit').mockImplementation(((c?: number) => { throw new Error(`exit-${c}`) }) as any)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await expect(handler(['go', projectDir, '--alias', 'bp'])).rejects.toThrow(/exit-2/)
    expect(readRegistry().items).toHaveLength(0)
    const errText = err.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(errText).toContain('main 包')
  })

  it('local path: 非 workspace → spawn env 含 GOWORK=off（绕过 workspace 主模块检查）', async () => {
    setPlatform('win32')
    // mkdtempSync 下没有祖先 go.work → findGoWork 返回 null → 应传 GOWORK=off
    const projectDir = mkdtempSync(join(gobin, 'proj-no-ws-'))
    let capturedEnv: NodeJS.ProcessEnv | undefined
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, opts?: any) => {
      if (typeof cmd === 'string' && cmd === 'go install .') {
        capturedEnv = opts?.env
        const bin = `myproj-${process.pid}.exe`
        writeFileSync(join(gobin, bin), 'fake')
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', projectDir, '--alias', 'nw', '--bin', `myproj-${process.pid}`])
    expect(capturedEnv?.GOWORK).toBe('off')
    // process.env 透传保留 PATH 等关键变量
    expect(capturedEnv?.PATH).toBeDefined()
  })

  it('local path: workspace 成员（祖先含 go.work）→ 不传 GOWORK=off（保留 replace 指令）', async () => {
    setPlatform('win32')
    // 造一个含 go.work 的父目录 + 子项目目录（含 go.mod）
    const wsRoot = mkdtempSync(join(tmpdir(), 'jc-go-ws-'))
    writeFileSync(join(wsRoot, 'go.work'), 'go 1.22\n')
    const projectDir = join(wsRoot, 'member')
    // 父目录已有，mkdirSync 子目录
    const { mkdirSync } = await import('fs')
    mkdirSync(projectDir, { recursive: true })
    writeFileSync(join(projectDir, 'go.mod'), 'module example.com/member\n')
    writeFileSync(join(projectDir, 'main.go'), 'package main\nfunc main(){}\n')

    let capturedEnv: NodeJS.ProcessEnv | undefined
    vi.mocked(cp.spawnSync).mockImplementation(((cmd: any, opts?: any) => {
      if (typeof cmd === 'string' && cmd === 'go install .') {
        capturedEnv = opts?.env
        const bin = `member-${process.pid}.exe`
        writeFileSync(join(gobin, bin), 'fake')
        return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
      }
      return { status: 0, stdout: Buffer.from(''), stderr: Buffer.from('') } as any
    }) as any)
    const { handler } = await import('../../../src/modules/mgr/actions/mgr-add.js')
    await handler(['go', projectDir, '--alias', 'wm', '--bin', `member-${process.pid}`])
    // workspace 成员场景：findGoWork 返回 go.work 路径，env 走 process.env（即原样透传）
    expect(capturedEnv?.GOWORK).toBeUndefined()
  })
})