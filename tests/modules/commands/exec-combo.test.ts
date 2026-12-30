// tests/modules/commands/exec-combo.test.ts
// 执行语义（#13）：命令类型真的决定怎么跑——
//   combo 拆多步 + strategy 串/并 + fail_policy 停/续；script 按扩展名选解释器；
//   npx/npm 补前缀；alias 链在 service 层解析。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { openServices, closeServices } from '../../../src/modules/commands/service.js'
import {
  buildPlan,
  scriptCommandLine,
  splitComboTarget,
  typedCommandLine,
} from '../../../src/modules/commands/infra/exec.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-exec-'))
  process.env.JC_DB = join(dir, 'jc.db')
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
  closeServices()
})

afterEach(() => {
  closeServices()
  delete process.env.JC_DB
  delete process.env.JC_SEED_JSON
  delete process.env.JC_PANEL_DATA
  delete process.env.JC_COMMANDS_JSON
  delete process.env.JC_REGISTRY_PATH
  rmSync(dir, { recursive: true, force: true })
})

describe('组合命令拆步', () => {
  it('splitComboTarget：换行与顶层 && 都切，引号里的 && 不切', () => {
    expect(splitComboTarget('a && b')).toEqual(['a', 'b'])
    expect(splitComboTarget('a\nb')).toEqual(['a', 'b'])
    expect(splitComboTarget('echo "x && y" && b')).toEqual(['echo "x && y"', 'b'])
    expect(splitComboTarget('   ')).toEqual([])
  })

  it('buildPlan：combo 拆成多步，strategy / fail_policy 落到计划上', () => {
    const { cmd } = openServices()
    cmd.create({
      space: 'x',
      name: 'multi',
      type: 'combo',
      target: 'cmd /c echo A && cmd /c echo B',
      strategy: 'parallel',
      failPolicy: 'continue',
    })
    const plan = cmd.dryRun('x', 'multi', [])
    expect(plan.steps).toHaveLength(2)
    expect(plan.steps[0]!.commandLine).toBe('cmd /c echo A')
    expect(plan.strategy).toBe('parallel')
    expect(plan.failPolicy).toBe('continue')
  })

  it('单步命令保持旧形状（没有 steps 键，不打破既有契约）', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'single', target: 'cmd /c echo plan' })
    const plan = cmd.dryRun('x', 'single', ['--flag'])
    expect(plan.commandLine).toBe('cmd /c echo plan --flag')
    expect(plan.steps).toHaveLength(1)
  })
})

describe('多步执行语义', () => {
  it('parallel：所有步都跑，每步带 [名字#序号] 前缀', async () => {
    const { cmd } = openServices()
    cmd.create({
      space: 'x',
      name: 'par',
      type: 'combo',
      target: 'cmd /c echo A && cmd /c echo B',
      strategy: 'parallel',
      failPolicy: 'continue',
    })
    const result = await cmd.run('x', 'par', [])
    expect(result.exit).toBe(0)
    expect(result.steps).toHaveLength(2)
    expect(result.stdout).toContain('A')
    expect(result.stdout).toContain('B')
    expect(result.stdout).toContain('[par#1]')
    expect(result.stdout).toContain('[par#2]')
  }, 30000)

  it('fail_policy=stop：第一步失败后其余步被跳过', async () => {
    const { cmd } = openServices()
    cmd.create({
      space: 'x',
      name: 'stopper',
      type: 'combo',
      target: 'cmd /c exit 1 && cmd /c echo NEVER',
      strategy: 'serial',
      failPolicy: 'stop',
    })
    const result = await cmd.run('x', 'stopper', [])
    expect(result.exit).not.toBe(0)
    expect(result.error).toContain('stopper#1')
    expect(result.steps![1]!.skipped).toBe(true)
    expect(result.stdout).not.toContain('NEVER')
  }, 30000)

  it('fail_policy=continue：第一步失败也把第二步跑完', async () => {
    const { cmd } = openServices()
    cmd.create({
      space: 'x',
      name: 'keepgo',
      type: 'combo',
      target: 'cmd /c exit 1 && cmd /c echo SECOND',
      strategy: 'serial',
      failPolicy: 'continue',
    })
    const result = await cmd.run('x', 'keepgo', [])
    expect(result.steps![1]!.skipped).toBe(false)
    expect(result.stdout).toContain('SECOND')
  }, 30000)
})

describe('命令类型决定执行语义', () => {
  it('script：按扩展名选解释器', () => {
    expect(scriptCommandLine('C:/tools/dev.ps1')).toContain('powershell')
    expect(scriptCommandLine('C:/tools/dev.ps1')).toContain('-File')
    expect(scriptCommandLine('C:/tools/dev.bat')).not.toContain('powershell')
    expect(scriptCommandLine('C:/tools/dev.py')).toContain('python')
    expect(scriptCommandLine('C:/tools/dev.sh')).toContain('bash')
  })

  it('npx / npm：目标没带前缀时补上', () => {
    expect(typedCommandLine('npx', 'vite@5', [])).toBe('npx -y vite@5')
    expect(typedCommandLine('npx', 'npx -p vite@5 vite', [])).toBe('npx -p vite@5 vite')
    expect(typedCommandLine('npm', 'tsc', ['--watch'])).toBe('npm exec tsc --watch')
  })

  it('alias：解析到同空间的目标命令再跑', async () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'real', target: 'cmd /c echo REAL-TARGET' })
    cmd.create({ space: 'x', name: 'nick', type: 'alias', target: 'real' })
    const result = await cmd.run('x', 'nick', [])
    expect(result.stdout).toContain('REAL-TARGET')
  }, 30000)

  it('alias 成环时退回自身，不无限递归', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'a1', type: 'alias', target: 'b1' })
    cmd.create({ space: 'x', name: 'b1', type: 'alias', target: 'a1' })
    const plan = cmd.dryRun('x', 'a1', [])
    expect(plan.steps).toHaveLength(1)
  })

  it('alias 支持「空间.命令」形式（主人库里 mgr.install 就是这种）', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'real', target: 'cmd /c echo REAL-CROSS' })
    cmd.create({ space: 'y', name: 'nick', type: 'alias', target: 'x.real' })
    const plan = cmd.dryRun('y', 'nick', [])
    expect(plan.commandLine).toContain('cmd /c echo REAL-CROSS')
  })
})
