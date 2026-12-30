import { describe, it, expect, vi } from 'vitest'
import { route } from '../../src/runtime/cli.js'
import { parseArgs } from '../../src/runtime/args.js'
import { resolveGroup, listGroupCommands } from '../../src/runtime/registry.js'

describe('router lookups', () => {
  it('resolves canonical group names and aliases', () => {
    expect(resolveGroup('w')?.name).toBe('w')
    expect(resolveGroup('m')?.name).toBe('mgr')
    expect(resolveGroup('hy')?.name).toBe('happy')
    expect(resolveGroup('missing')).toBeUndefined()
  })

  it('lists commands in help order and preserves category metadata', () => {
    const group = resolveGroup('w')!
    const entries = listGroupCommands(group)
    expect(entries).toHaveLength(87)
    expect(entries[0]?.command.name).toBe('p')
    expect(entries[0]?.category?.name).toBe('proc')
    expect(entries.find(e => e.command.name === 'code')?.category?.name).toBe('tools')
  })
})

describe('parseArgs', () => {
  it('parses "w p 3306" correctly', () => {
    expect(parseArgs(['w', 'p', '3306'])).toEqual({ group: 'w', command: 'p', args: ['3306'] })
  })

  it('parses "claude l" correctly', () => {
    expect(parseArgs(['claude', 'l'])).toEqual({ group: 'claude', command: 'l', args: [] })
  })

  it('parses "hy r abc123" correctly', () => {
    expect(parseArgs(['hy', 'r', 'abc123'])).toEqual({ group: 'hy', command: 'r', args: ['abc123'] })
  })

  it('returns null for empty args', () => {
    expect(parseArgs([])).toBeNull()
  })

  it('parses single arg as group, empty command', () => {
    expect(parseArgs(['w'])).toEqual({ group: 'w', command: '', args: [] })
  })
})

describe('route', () => {
  it('shows group listing for empty args (does not crash)', async () => {
    // Should not throw
    await expect(route([])).resolves.toBeUndefined()
  })

  it('rewrites "r <alias> [args...]" into the mgr run command', async () => {
    // Capture the mgr run capability invocation without spawning a real process.
    const mgr = await import('../../src/modules/mgr/index.js')
    const runCmd = mgr.mgrGroup.commands.find(c => c.name === 'run')
    expect(runCmd).toBeDefined()
    if (!runCmd) return
    const { mgrRunCap } = await import('../../src/modules/mgr/actions/mgr-run.js')
    const spy = vi.spyOn(mgrRunCap, 'run').mockResolvedValue()
    try {
      await route(['r', 'tsc', '--version'])
      expect(spy).toHaveBeenCalledTimes(1)
      // dispatch 传给 cap.run 的 args 是解析后的 argv
      expect(spy.mock.calls[0]![1]).toEqual(['tsc', '--version'])
    } finally {
      spy.mockRestore()
    }
  })

  it('leaves "r" alone (no alias to rewrite to)', async () => {
    // `jc r` is not registered as a group, so the existing "unknown group" branch fires.
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    try {
      await expect(route(['r'])).rejects.toThrow('exit')
      expect(exit).toHaveBeenCalledWith(1)
    } finally {
      exit.mockRestore()
    }
  })

  it('mgr group exposes cname as a top-level command', async () => {
    const mgr = await import('../../src/modules/mgr/index.js')
    const cname = mgr.mgrGroup.commands.find(c => c.name === 'cname')
    expect(cname).toBeDefined()
    // TOMLCommand 形态：有 hook 而非 handler
    expect((cname as any)?.hook).toBe('mgr.cname')
    // cname 不应暴露为 group alias（避免与已注册 tool alias 冲突）
    expect(mgr.mgrGroup.alias).toBe('m')
  })
})
