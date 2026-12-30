import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { Writable } from 'stream'
import { selectGroupCommand, selectRegistryAlias, selectChoice } from '../../../src/runtime/selector/index.js'
import type { GroupCommandEntry } from '../../../src/runtime/cli.js'
import type { RegistryItem } from '../../../src/shared/registry-types.js'
import type { Group } from '../../../src/runtime/types/module.js'

class FakeInput extends EventEmitter {
  isTTY = true
  setRawMode = vi.fn()
  ref = vi.fn()
  unref = vi.fn()
  pause = vi.fn()
  resume = vi.fn()
}

function fixture() {
  const input = new FakeInput()
  let outputText = ''
  const output = new Writable({ write(c, _e, cb) { outputText += c.toString(); cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
  output.isTTY = true; output.rows = 20; output.columns = 100
  const group: Group = { name: 'w', alias: 'w', description: 'Windows', commands: [] }
  const entries: GroupCommandEntry[] = [
    { command: { name: 'wifi', group: 'w', description: 'WiFi', hook: 'net.wifi' } },
    { command: { name: 'cpu', group: 'w', description: 'CPU', hook: 'sys.cpu' } },
  ]
  return { input, output, group, entries, read: () => outputText }
}

function emitKey(input: FakeInput, str: string, key: Record<string, unknown>) {
  input.emit('keypress', str, key)
}

const registryItems: RegistryItem[] = [
  { kind: 'npm', source: 'typescript', alias: 'tsc', desc: 'TypeScript', exec: 'npx tsc', createdAt: '2026-08-08T00:00:00.000Z', sourceVerifiedAt: '2026-08-08T00:00:00.000Z' },
  { kind: 'exe', source: '/usr/bin/node', alias: 'node', desc: 'Node', exec: 'node', createdAt: '2026-08-08T00:00:00.000Z', sourceVerifiedAt: '2026-08-08T00:00:00.000Z' },
]

describe('selectRegistryAlias', () => {
  it('returns undefined for an empty registry without entering raw mode', async () => {
    const input = new FakeInput()
    const output = new Writable({ write(c: unknown, _e, cb) { cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    output.isTTY = true; output.rows = 20; output.columns = 100
    await expect(selectRegistryAlias('已注册', [], { input: input as any, output })).resolves.toBeUndefined()
    expect(input.setRawMode).not.toHaveBeenCalled()
  })

  it('selects the highlighted alias on Enter and restores the terminal', async () => {
    const input = new FakeInput()
    const output = new Writable({ write(c: unknown, _e, cb) { cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    output.isTTY = true; output.rows = 20; output.columns = 100
    const result = selectRegistryAlias('已注册', registryItems, { input: input as any, output })
    input.emit('keypress', '', { name: 'down' })
    input.emit('keypress', '\r', { name: 'return' })
    await expect(result).resolves.toMatchObject({ alias: 'node' })
    expect(input.setRawMode.mock.calls).toEqual([[true], [false]])
    expect(input.listenerCount('keypress')).toBe(0)
    expect(input.pause).toHaveBeenCalled()
    expect(input.unref).toHaveBeenCalled()
  })

  it('cancels on Escape', async () => {
    const input = new FakeInput()
    const output = new Writable({ write(c: unknown, _e, cb) { cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    output.isTTY = true; output.rows = 20; output.columns = 100
    const result = selectRegistryAlias('已注册', registryItems, { input: input as any, output })
    input.emit('keypress', '', { name: 'escape' })
    await expect(result).resolves.toBeUndefined()
  })
})

describe('selectChoice', () => {
  it('navigates with arrows and returns the selected option value', async () => {
    const input = new FakeInput()
    const output = new Writable({ write(c: unknown, _e, cb) { cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    output.isTTY = true; output.rows = 20; output.columns = 100
    const result = selectChoice('请选择', [
      { label: '查看位置', value: 'path' },
      { label: '初始化', value: 'init' },
    ], { input: input as any, output })
    input.emit('keypress', '', { name: 'down' })
    input.emit('keypress', '\r', { name: 'return' })
    await expect(result).resolves.toBe('init')
    expect(input.setRawMode.mock.calls).toEqual([[true], [false]])
    expect(input.listenerCount('keypress')).toBe(0)
  })

  it('returns undefined on Escape and restores terminal', async () => {
    const input = new FakeInput()
    const output = new Writable({ write(c: unknown, _e, cb) { cb() } }) as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    output.isTTY = true; output.rows = 20; output.columns = 100
    const result = selectChoice('请选择', [{ label: 'a', value: 'a' }], { input: input as any, output })
    input.emit('keypress', '', { name: 'escape' })
    await expect(result).resolves.toBeUndefined()
    expect(input.setRawMode.mock.calls).toEqual([[true], [false]])
  })
})

describe('selectGroupCommand', () => {
  it('moves with arrows and selects with Enter', async () => {
    const f = fixture()
    const result = selectGroupCommand("标题", f.entries, { input: f.input as any, output: f.output })
    emitKey(f.input, '', { name: 'down' })
    emitKey(f.input, '\r', { name: 'return' })
    await expect(result).resolves.toMatchObject({ command: { name: 'cpu' } })
    expect(f.input.setRawMode.mock.calls).toEqual([[true], [false]])
    expect(f.input.listenerCount('keypress')).toBe(0)
    expect(f.input.pause).toHaveBeenCalled()
    expect(f.input.unref).toHaveBeenCalled()
    expect(f.read()).toContain('\x1b[?25h')
  })

  it('filters by typed characters and supports Backspace', async () => {
    const f = fixture()
    const result = selectGroupCommand("标题", f.entries, { input: f.input as any, output: f.output })
    emitKey(f.input, 'x', { name: 'x', sequence: 'x' })
    emitKey(f.input, '', { name: 'backspace' })
    emitKey(f.input, 'c', { name: 'c', sequence: 'c' })
    emitKey(f.input, '\r', { name: 'return' })
    await expect(result).resolves.toMatchObject({ command: { name: 'cpu' } })
  })

  it.each([
    ['escape', '', { name: 'escape' }],
    ['ctrl-c', '\x03', { name: 'c', ctrl: true }],
  ])('cancels on %s and restores terminal', async (_label, str, key) => {
    const f = fixture()
    const result = selectGroupCommand("标题", f.entries, { input: f.input as any, output: f.output })
    emitKey(f.input, str, key)
    await expect(result).resolves.toBeUndefined()
    expect(f.input.setRawMode.mock.calls).toEqual([[true], [false]])
    expect(f.input.listenerCount('keypress')).toBe(0)
  })

  it('accepts printable Unicode characters (CJK / emoji)', async () => {
    const entries: GroupCommandEntry[] = [
      { command: { name: '网管', group: 'w', description: '网络管理员工具', hook: 'mgr.run' } },
      { command: { name: 'cpu', group: 'w', description: 'CPU 信息', hook: 'sys.cpu' } },
    ]
    const group: Group = { name: 'w', alias: 'w', description: 'Windows', commands: [] }
    const f = { input: new FakeInput(), output: null as unknown as Writable & { isTTY?: boolean; rows?: number; columns?: number } }
    f.input.isTTY = true; f.input.setRawMode = vi.fn(); f.input.ref = vi.fn(); f.input.unref = vi.fn(); f.input.pause = vi.fn(); f.input.resume = vi.fn()
    f.output = new Writable({ write(c, _e, cb) { cb() } }) as unknown as Writable & { isTTY?: boolean; rows?: number; columns?: number }
    f.output.isTTY = true; f.output.rows = 20; f.output.columns = 100
    const result = selectGroupCommand("标题", entries, { input: f.input as any, output: f.output })
    emitKey(f.input, '网', { name: '网' })
    emitKey(f.input, '\r', { name: 'return' })
    const picked = await Promise.race([
      result,
      new Promise(res => setTimeout(() => res('TIMEOUT'), 500)),
    ])
    expect(picked).not.toBe('TIMEOUT')
  })

  it('preserves listeners owned by callers during cleanup', async () => {
    const f = fixture()
    const externalEnd = vi.fn()
    const externalClose = vi.fn()
    f.input.on('end', externalEnd)
    f.input.on('close', externalClose)
    const result = selectGroupCommand("标题", f.entries, { input: f.input as any, output: f.output })
    emitKey(f.input, '', { name: 'escape' })
    await result
    expect(f.input.listeners('end')).toContain(externalEnd)
    expect(f.input.listeners('close')).toContain(externalClose)
  })

  it('masks SIGINT during raw mode and restores on cleanup', async () => {
    const f = fixture()
    const noisy = vi.fn()
    process.on('SIGINT', noisy)
    const before = process.listeners('SIGINT').length
    const result = selectGroupCommand("标题", f.entries, { input: f.input as any, output: f.output })
    expect(process.listeners('SIGINT')).not.toContain(noisy)
    emitKey(f.input, '\x03', { name: 'c', ctrl: true })
    await result
    expect(noisy).not.toHaveBeenCalled()
    expect(process.listeners('SIGINT')).toContain(noisy)
    expect(process.listeners('SIGINT').length).toBe(before)
    process.removeAllListeners('SIGINT')
  })
})
