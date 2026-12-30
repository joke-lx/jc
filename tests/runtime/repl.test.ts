// tests/cli/repl.test.ts
// REPL 交互式 Shell 行为测试。
//
// 夹具关键（行缓冲 double-append 坑）：_resetPromptIO 挂全局监听器 + nextLine 挂局部
// 监听器会对同一 chunk 双重 append。因此必须"预推全部行 → _resetPromptIO → setTimeout flush
// （让 data/end 事件全部进 buf.pending）→ 再进 runRepl"。此后每轮 prompt 在 tryRead 同步
// 命中已有行，不挂局部监听器 → 顺序正确、无重复。
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Readable, Writable } from 'stream'
import { spawn } from 'child_process'
import type { ReplDependencies } from '../../src/runtime/repl.js'

function makeTTY(): void {
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true })
  Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true })
}

function unmakeTTY(): void {
  Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true })
  Object.defineProperty(process.stdout, 'isTTY', { value: false, configurable: true })
}

async function startRepl(lines: string[]) {
  makeTTY()
  const promptMod = await import('../../src/shared/registry-prompt.js')
  const stdin = new Readable({ read() {} })
  const chunks: string[] = []
  const stdout = new Writable({ write(c: unknown, _e, cb) { chunks.push(String(c)); cb() } })
  for (const s of lines) stdin.push(s + '\n')
  stdin.push(null)                       // EOF：REPL 消费完所有行后退出
  promptMod._resetPromptIO(stdin, stdout)
  await new Promise(r => setTimeout(r, 10))   // flush：data/end 全部进 buf.pending
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const err = vi.spyOn(console, 'error').mockImplementation(() => {})
  const replMod = await import('../../src/runtime/repl.js')
  return { runRepl: replMod.runRepl, chunks, log, err }
}

afterEach(() => {
  vi.restoreAllMocks()
  unmakeTTY()
})

describe('runRepl', () => {
  it('exit ends the session and restores process.exit', async () => {
    const origExit = process.exit
    const { runRepl, chunks, log } = await startRepl(['exit'])
    await runRepl()
    expect(process.exit).toBe(origExit)      // 拦截已恢复，未泄漏
    expect(log.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('交互模式')
    expect(chunks.join('')).toContain('> ')  // 提示符经 stdout write
  })

  it('help prints top-level help', async () => {
    const { runRepl, log } = await startRepl(['help', 'exit'])
    await runRepl()
    expect(log.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('j 命令套件')
  })

  it('missing args triggers retry help and keeps the loop alive', async () => {
    const { runRepl, log, err } = await startRepl(['w k', 'exit'])
    await runRepl()                          // resolve 即证明 exit 被拦截、循环继续
    expect(err.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('请指定 PID')
    const logText = log.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(logText).toContain('用法')         // helpText 经 printCommandHelp 打印
    expect(logText).toContain('w k <PID>')
  })

  it('invalid arg also triggers retry help', async () => {
    const { runRepl, log, err } = await startRepl(['w k abc', 'exit'])
    await runRepl()
    expect(err.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('PID 必须是数字')
    expect(log.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('用法')
  })

  it('strips pasted cli-name prefix', async () => {
    const { runRepl, err } = await startRepl(['jc w k', 'exit'])
    await runRepl()
    expect(err.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('请指定 PID')
  })

  it('successful command does not append help', async () => {
    const { runRepl, log } = await startRepl(['mgr list', 'exit'])
    await runRepl()
    const logText = log.mock.calls.map(c => c.map(String).join(' ')).join('\n')
    expect(logText).not.toContain('用法:')
  })

  it('EOF with no input exits immediately (no busy loop)', async () => {
    const { runRepl } = await startRepl([])
    await expect(runRepl()).resolves.toBeUndefined()
  })

  it('unknown command errors without help text', async () => {
    const { runRepl, log, err } = await startRepl(['notagroup', 'exit'])
    await runRepl()
    expect(err.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('未知命令')
    expect(log.mock.calls.map(c => c.map(String).join(' ')).join('\n')).not.toContain('用法:')
  })

  it('runs selector → help → optional args → canonical command execution', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: { name: 'k', group: 'w', description: '按 PID 杀进程', hook: 'proc.kill' },
      category: { name: 'proc', description: '进程', commands: [] },
    }
    const route = vi.fn().mockResolvedValue(undefined)
    const help = vi.fn()
    const deps: ReplDependencies = {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn(),
      selectChoice: vi.fn(),
      listItems: () => [],
      prompt: vi.fn().mockResolvedValue('"123 4" --soft'),
      route,
      printCommandHelp: help,
    }
    await executeReplTokens(['w', 'l'], deps)
    expect(help).toHaveBeenCalledWith(picked.command, 'w', 'proc')
    expect(route).toHaveBeenCalledWith(['w', 'k', '123 4', '--soft'])
  })

  it('selector cancellation returns without executing', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const route = vi.fn().mockResolvedValue(undefined)
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(undefined),
      selectRegistryAlias: vi.fn(),
      selectChoice: vi.fn(),
      listItems: () => [],
      prompt: vi.fn(), route, printCommandHelp: vi.fn(),
    })
    expect(route).not.toHaveBeenCalled()
  })

  it('registryAliasRequired command picks an alias then runs with it as first arg', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: { name: 'rename', group: 'mgr', description: '改名', hook: 'mgr.rename', registryAliasRequired: true },
      category: undefined,
    }
    const route = vi.fn().mockResolvedValue(undefined)
    const alias = { alias: 'tsc', kind: 'npm' as const, source: 'typescript', desc: '', exec: 'npx tsc', createdAt: '', sourceVerifiedAt: '' }
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn().mockResolvedValue(alias),
      selectChoice: vi.fn(),
      listItems: () => [alias],
      prompt: vi.fn().mockResolvedValue(''),
      route,
      printCommandHelp: vi.fn(),
    })
    expect(route).toHaveBeenCalledWith(['mgr', 'rename', 'tsc'])
  })

  it('registryAliasRequired command skips execution when registry is empty', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: { name: 'rename', group: 'mgr', description: '改名', hook: 'mgr.rename', registryAliasRequired: true },
      category: undefined,
    }
    const route = vi.fn()
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await executeReplTokens(['m', 'l'], {
        selectGroupCommand: vi.fn().mockResolvedValue(picked),
        selectRegistryAlias: vi.fn(),
        selectChoice: vi.fn(),
        listItems: () => [],
        prompt: vi.fn(), route, printCommandHelp: vi.fn(),
      })
      expect(route).not.toHaveBeenCalled()
      expect(err.mock.calls.map(c => c.map(String).join(' ')).join('\n')).toContain('注册表为空')
    } finally {
      err.mockRestore()
    }
  })

  it('registryAliasRequired command skips execution when alias picker is cancelled', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: { name: 'rename', group: 'mgr', description: '改名', hook: 'mgr.rename', registryAliasRequired: true },
      category: undefined,
    }
    const route = vi.fn()
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn().mockResolvedValue(undefined),
      selectChoice: vi.fn(),
      listItems: () => [{ alias: 'tsc', kind: 'npm', source: '', desc: '', exec: '', createdAt: '', sourceVerifiedAt: '' }],
      prompt: vi.fn(), route, printCommandHelp: vi.fn(),
    })
    expect(route).not.toHaveBeenCalled()
  })

  it('argChoices command prompts to choose a sub-mode then executes with it', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: {
        name: 'config', group: 'mgr', description: '配置', hook: 'mgr.config',
        argChoices: [
          { value: 'path', label: '查看 registry 位置' },
          { value: 'init', label: '初始化/修改位置' },
        ],
      },
      category: undefined,
    }
    const route = vi.fn().mockResolvedValue(undefined)
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn(),
      listItems: () => [],
      selectChoice: vi.fn().mockResolvedValue({ value: 'init', label: '初始化/修改位置' }),
      prompt: vi.fn(),
      route,
      printCommandHelp: vi.fn(),
    })
    expect(route).toHaveBeenCalledWith(['mgr', 'config', 'init'])
  })

  it('argChoices cancellation returns without executing', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: {
        name: 'config', group: 'mgr', description: '配置', hook: 'mgr.config',
        argChoices: [{ value: 'path', label: '查看 registry 位置' }],
      },
      category: undefined,
    }
    const route = vi.fn()
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn(),
      listItems: () => [],
      selectChoice: vi.fn().mockResolvedValue(undefined),
      prompt: vi.fn(), route, printCommandHelp: vi.fn(),
    })
    expect(route).not.toHaveBeenCalled()
  })

  it('argChoices with argPrompt asks for the argument then executes', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: {
        name: 'cname', group: 'mgr', description: 'CLI 别名', hook: 'mgr.cname',
        argChoices: [
          { value: 'set', label: '设置新 CLI 名', argPrompt: '新 CLI 名（如 bb）: ' },
        ],
      },
      category: undefined,
    }
    const route = vi.fn().mockResolvedValue(undefined)
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn(),
      listItems: () => [],
      selectChoice: vi.fn().mockResolvedValue({ value: 'set', label: '设置新 CLI 名', argPrompt: '新 CLI 名（如 bb）: ' }),
      prompt: vi.fn().mockResolvedValue('bb'),
      route,
      printCommandHelp: vi.fn(),
    })
    expect(route).toHaveBeenCalledWith(['mgr', 'cname', 'set', 'bb'])
  })

  it('mgr add argChoices: picks kind then routes with it as args[0]', async () => {
    makeTTY()
    const { executeReplTokens } = await import('../../src/runtime/repl.js')
    const picked = {
      command: {
        name: 'add', group: 'mgr', description: '注册', hook: 'mgr.add',
        argChoices: [
          { value: 'npm', label: 'npm 包' },
          { value: 'py',  label: 'Python' },
          { value: 'exe', label: 'EXE' },
          { value: 'go',  label: 'Go 工具' },
        ],
      },
      category: undefined,
    }
    const route = vi.fn().mockResolvedValue(undefined)
    await executeReplTokens(['m', 'l'], {
      selectGroupCommand: vi.fn().mockResolvedValue(picked),
      selectRegistryAlias: vi.fn(),
      listItems: () => [],
      selectChoice: vi.fn().mockResolvedValue({ value: 'go', label: 'Go 工具' }),
      prompt: vi.fn(),
      route,
      printCommandHelp: vi.fn(),
    })
    expect(route).toHaveBeenCalledWith(['mgr', 'add', 'go'])
  })

  it('process exits naturally after exit while stdin pipe stays open', async () => {
    const wrapper = [
      "Object.defineProperty(process.stdin,'isTTY',{value:true})",
      "Object.defineProperty(process.stdout,'isTTY',{value:true})",
      "import('./dist/index.js')",
    ].join(';')
    const child = spawn(process.execPath, ['-e', wrapper], { stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', d => { output += d.toString() })
    child.stdin.write('exit\n')            // 故意不 end()：真实终端的 stdin 会一直保持打开

    const result = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill()
        reject(new Error(`REPL 未自然退出，stdout: ${output}`))
      }, 3000)
      child.on('exit', (code, signal) => {
        clearTimeout(timer)
        resolve({ code, signal })
      })
      child.on('error', reject)
    })
    expect(result).toEqual({ code: 0, signal: null })
    expect(output).toContain('交互模式')
  })
})
