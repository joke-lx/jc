// tests/modules/commands/service.test.ts
// service 层 CRUD + 解析梯子 + 保留名 + 内置只读（#2 §6.2 契约的 P1 语义）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { openServices, closeServices } from '../../../src/modules/commands/service.js'
import { seedBuiltin, mapBuiltinRow } from '../../../src/core/db/builtin-seed.js'
import { loadBuiltinCommands } from '../../../src/core/toml.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-svc-'))
  process.env.JC_DB = join(dir, 'jc.db')
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
  closeServices()
  const { conn } = openServices()
  // 注入内置空间种子（绕过 bootstrap 的 JC_BUILTIN_TOML_PATH 用户盘依赖，显式传入映射行）
  seedBuiltin(conn, loadBuiltinCommands().map(mapBuiltinRow))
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

describe('NamespaceService', () => {
  it('list：内置在前（builtin DESC），其余按 id', () => {
    const { ns } = openServices()
    const rows = ns.list()
    expect(rows.filter(r => r.builtin === 1).map(r => r.id)).toEqual(['claude', 'happy', 'mgr', 'w', 'ws'])
  })

  it('create：合法 id 可建；重复 CONFLICT；保留字 INVALID_INPUT', () => {
    const { ns } = openServices()
    expect(ns.create({ id: 'MyNS ' }).id).toBe('myns')
    expect(() => ns.create({ id: 'myns' })).toThrowError(/已存在/)
    for (const reserved of ['w', 'mgr', 'claude', 'happy', 'ws', 'l', 'list', 'r', 'ns', 'serve', 'm', 'hy', 'c', 'wsp']) {
      expect(() => ns.create({ id: reserved }), `保留字 ${reserved}`).toThrowError(/保留字/)
    }
    expect(() => ns.create({ id: 'Bad Space!' })).toThrowError(/非法/)
  })

  it('remove：内置空间 BLOCKED；有命令默认拒绝，force 可删且命令一并软删', () => {
    const { ns, cmd } = openServices()
    expect(() => ns.remove('w')).toThrowError(/内置/)
    ns.create({ id: 'tmp' })
    cmd.create({ space: 'tmp', name: 'a', target: 'echo a' })
    expect(() => ns.remove('tmp')).toThrowError(/有 1 条命令/)
    ns.remove('tmp', { force: true })
    expect(ns.get('tmp')).toBeNull()
    expect(cmd.list('tmp')).toHaveLength(0)
  })

  it('rename：级联改 commands.namespace_id；改名后旧名消失', () => {
    const { ns, cmd } = openServices()
    ns.create({ id: 'old-ns' })
    cmd.create({ space: 'old-ns', name: 'c1', target: 'echo 1' })
    ns.rename('old-ns', 'new-ns')
    expect(ns.get('old-ns')).toBeNull()
    expect(cmd.list('new-ns')).toHaveLength(1)
    expect(() => ns.rename('w', 'ww')).toThrowError(/内置/)
  })

  it('#20 软删残留：删过的空间 id 被历史行占用，重建/改名为该 id 给 CONFLICT 而非 sqlite UNIQUE 500', () => {
    const { ns, cmd } = openServices()
    ns.create({ id: 'gone' })
    cmd.create({ space: 'gone', name: 'a', target: 'echo a' })
    ns.remove('gone', { force: true })
    // namespaces.id 是主键，软删行仍占 id —— 重建同名必须落成明确的 CONFLICT。
    expect(() => ns.create({ id: 'gone' })).toThrowError(/已被删除过/)
    // 改名撞软删残留同样 CONFLICT（namespaces 主键冲突发生在 UPDATE 语句内部）。
    ns.create({ id: 'alive' })
    expect(() => ns.rename('alive', 'gone')).toThrowError(/已被删除过/)
    // 大小写不敏感：GONE 同样被拦。
    expect(() => ns.create({ id: 'GONE' })).toThrowError(/已被删除过/)
  })
})

describe('CommandService CRUD', () => {
  it('create：自动建用户空间；字段默认值正确', () => {
    const { cmd, ns } = openServices()
    const row = cmd.create({ space: 'autospace', name: 'C1', target: 'echo 1', desc: 'd', tags: ['t1'] })
    expect(row.namespace_id).toBe('autospace')
    expect(row.name).toBe('c1')
    expect(row.type).toBe('exe')
    expect(row.strategy).toBe('serial')
    expect(row.fail_policy).toBe('stop')
    expect(row.timeout_ms).toBe(60000)
    expect(ns.get('autospace')?.count).toBe(1)
  })

  it('create：同空间重名 CONFLICT；非法 type INVALID_INPUT；内置空间 BLOCKED', () => {
    const { cmd } = openServices()
    cmd.create({ space: 's1', name: 'dup', target: 'x' })
    expect(() => cmd.create({ space: 's1', name: 'dup', target: 'y' })).toThrowError(/已存在/)
    expect(() => cmd.create({ space: 's1', name: 'ok', type: 'bogus' })).toThrowError(/type 非法/)
    expect(() => cmd.create({ space: 'w', name: 'x' })).toThrowError(/内置/)
  })

  it('update：改字段生效；改名冲突 CONFLICT；内置 BLOCKED', () => {
    const { cmd } = openServices()
    cmd.create({ space: 's2', name: 'u1', target: 'x', desc: 'a' })
    const updated = cmd.update('s2', 'u1', { desc: 'b', strategy: 'parallel' })
    expect(updated.desc).toBe('b')
    expect(updated.strategy).toBe('parallel')
    cmd.create({ space: 's2', name: 'u2', target: 'y' })
    expect(() => cmd.update('s2', 'u1', { name: 'u2' })).toThrowError(/已存在/)
    expect(() => cmd.update('w', 'taskmgr', { desc: 'x' })).toThrowError(/只读/)
  })

  it('remove：软删（行仍在表内，deleted_at 置位）；可按梯子 key 删', () => {
    const { cmd, conn } = openServices()
    cmd.create({ space: 's3', name: 'doomed', target: 'x' })
    expect(cmd.remove('s3', ['doomed'])).toBe(1)
    expect(cmd.list('s3')).toHaveLength(0)
    const alive = (conn
      .prepare("SELECT deleted_at FROM commands WHERE name='doomed'")
      .get() as { deleted_at: number | null }).deleted_at
    expect(alive).not.toBeNull()
  })

  it('copyText：恒为纯命令 jc <space> <name>', () => {
    const { cmd } = openServices()
    cmd.create({ space: 's4', name: 'my-cmd', target: 'x' })
    expect(cmd.copyText('s4', 'my-cmd')).toBe('jc s4 my-cmd')
    expect(cmd.copyText('w', 'taskmgr')).toBe('jc w taskmgr')
  })
})

describe('resolve 解析梯子（精确 → 别名 → 唯一前缀）', () => {
  it('精确命中（大小写不敏感）', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'rsp', name: 'vite', target: 'x' })
    expect(cmd.resolve('rsp', 'VITE').name).toBe('vite')
  })

  it('别名命中', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'rsp', name: 'vite', aliases: ['v'], target: 'x' })
    expect(cmd.resolve('rsp', 'v').name).toBe('vite')
  })

  it('唯一前缀命中', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'rsp', name: 'build-ps', target: 'x' })
    expect(cmd.resolve('rsp', 'bu').name).toBe('build-ps')
  })

  it('多候选前缀 CONFLICT 并列候选', () => {
    const { cmd } = openServices()
    cmd.create({ space: 'r2', name: 'build-ps', target: 'x' })
    cmd.create({ space: 'r2', name: 'build-ts', target: 'y' })
    try {
      cmd.resolve('r2', 'bu')
      expect.unreachable('应抛 CONFLICT')
    } catch (e) {
      expect((e as { code?: string }).code).toBe('CONFLICT')
      expect((e as Error).message).toContain('build-ps')
      expect((e as Error).message).toContain('build-ts')
    }
  })

  it('无候选 NOT_FOUND', () => {
    const { cmd } = openServices()
    try {
      cmd.resolve('r3', 'nope')
      expect.unreachable('应抛 NOT_FOUND')
    } catch (e) {
      expect((e as { code?: string }).code).toBe('NOT_FOUND')
    }
  })
})

describe('dryRun / run', () => {
  it('dryRun 返回执行计划（不执行）', async () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'plan-cmd', target: 'cmd /c echo plan', desc: '' })
    const plan = cmd.dryRun('x', 'plan-cmd', ['--flag'])
    expect(plan.commandLine).toBe('cmd /c echo plan --flag')
    expect(plan.space).toBe('x')
  })

  it('run 捕获 stdout 与 exit', async () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'echo-cmd', target: 'cmd /c echo hello', desc: '' })
    const result = await cmd.run('x', 'echo-cmd', [])
    expect(result.exit).toBe(0)
    expect(result.stdout).toContain('hello')
  }, 30000)

  it('run 支持 timeout_ms（超时被终止）', async () => {
    const { cmd } = openServices()
    cmd.create({ space: 'x', name: 'slow-cmd', target: 'cmd /c ping -n 30 127.0.0.1 > nul', desc: '', timeoutMs: 500 })
    const result = await cmd.run('x', 'slow-cmd', [])
    expect(result.exit).toBeNull()
    expect(result.error).toContain('超时')
  }, 30000)
})
