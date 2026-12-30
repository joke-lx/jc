// tests/cli/router-space.test.ts
// 路由的 DB 用户空间面（D8 语法 `jc <space> <cmd>`）：
//   - 内置组名优先级不变（groups 命中即走 TOML dispatch，不碰 DB）；
//   - 用户空间列出命令表；`jc <space> <cmd>` 走解析梯子执行；--dry-run 只打印计划；
//   - 不是空间也不是组 → 维持「未知命令」错误契约。
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { route } from '../../src/runtime/cli.js'
import { openServices, closeServices } from '../../src/modules/commands/service.js'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-route-'))
  process.env.JC_DB = join(dir, 'jc.db')
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
  closeServices()
  const { ns, cmd } = openServices()
  ns.create({ id: 'routens' })
  cmd.create({ space: 'routens', name: 'hi', target: 'cmd /c echo hi', desc: '测试' })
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

describe('route → DB 用户空间', () => {
  it('jc <userspace> 列出该空间命令表（不执行）', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await route(['routens'])
      const out = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(out).toContain('routens')
      expect(out).toContain('hi')
    } finally {
      log.mockRestore()
    }
  })

  it('jc <userspace> --dry-run 只打印计划不执行', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await route(['routens', 'hi', '--dry-run'])
      const out = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(out).toContain('[dry-run]')
      expect(out).toContain('cmd /c echo hi')
    } finally {
      log.mockRestore()
    }
  })

  it('jc ns add / list 走 service 层', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await route(['ns', 'add', 'clins'])
      await route(['ns', 'list'])
      const out = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(out).toContain('已建空间 clins')
      expect(out).toContain('clins')
    } finally {
      log.mockRestore()
    }
  })

  it('未知 token（既非组、非 mgr alias、非空间）→ 维持未知命令错误', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as never)
    try {
      await expect(route(['no-such-thing'])).rejects.toThrow('exit')
      expect(err.mock.calls.some(c => String(c[0]).includes('未知命令'))).toBe(true)
    } finally {
      err.mockRestore()
      exit.mockRestore()
    }
  })

  it('jc cmd add/ls/up/rm：面板同源的 CLI CRUD 面（#13）', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await route(['cmd', 'add', 'routens', 'fromcli', 'cmd /c echo from-cli', '--desc', 'CLI 建的'])
      await route(['cmd', 'ls', 'routens'])
      const afterAdd = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(afterAdd).toContain('fromcli')
      expect(afterAdd).toContain('CLI 建的')

      await route(['cmd', 'up', 'routens', 'fromcli', '--desc', '改过的'])
      await route(['cmd', 'ls', 'routens'])
      const afterUp = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(afterUp).toContain('改过的')

      await route(['cmd', 'rm', 'routens', 'fromcli'])
      const { cmd } = openServices()
      expect(() => cmd.resolve('routens', 'fromcli')).toThrow()
    } finally {
      log.mockRestore()
    }
  })

  it('jc cmd 裸打：打印该组的子命令清单（不是「未知命令」）', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      await route(['cmd'])
      const out = log.mock.calls.map(c => c.join(' ')).join('\n')
      expect(out).toContain('cmd add')
      expect(out).toContain('cmd ls')
    } finally {
      log.mockRestore()
    }
  })
})
