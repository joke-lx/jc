// ws 组（workspace 快捷路径）的核心 CRUD + code 测试。
// 风格与 tests/cli/mgr/add.test.ts / rm.test.ts 一致：用 mkdtempSync 隔离每个测试的
// XDG_CONFIG_HOME，避免跨测污染；process.exit mock 化以便断言退出码。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

describe('ws handlers', () => {
  let dir: string
  let origXdg: string | undefined
  let origAppData: string | undefined
  let origWsPath: string | undefined

  beforeEach(() => {
    origXdg = process.env.XDG_CONFIG_HOME
    origAppData = process.env.APPDATA
    origWsPath = process.env.JC_WS_PATH
    dir = mkdtempSync(join(tmpdir(), 'jc-ws-'))
    delete process.env.APPDATA
    delete process.env.JC_WS_PATH
    process.env.XDG_CONFIG_HOME = dir
  })

  afterEach(() => {
    if (origXdg === undefined) delete process.env.XDG_CONFIG_HOME
    else process.env.XDG_CONFIG_HOME = origXdg
    if (origAppData === undefined) delete process.env.APPDATA
    else process.env.APPDATA = origAppData
    if (origWsPath === undefined) delete process.env.JC_WS_PATH
    else process.env.JC_WS_PATH = origWsPath
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('add writes a ws item on a successful local path', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { handler } = await import('../../../src/modules/ws/actions/ws-add.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await handler(['myproj', projectDir, '--desc', '主项目'])
    const ws = JSON.parse(readFileSync(join(dir, 'jc', 'workspaces.json'), 'utf-8'))
    expect(ws.items[0].alias).toBe('myproj')
    expect(ws.items[0].path).toBe(projectDir)
    expect(ws.items[0].desc).toBe('主项目')
    exit.mockRestore()
  })

  it('add rejects duplicate alias with exit 2', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'dupe', path: projectDir, desc: '', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-add.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await expect(handler(['dupe', projectDir])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(2)
    exit.mockRestore()
  })

  it('add rejects illegal alias with exit 1', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { handler } = await import('../../../src/modules/ws/actions/ws-add.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    // 非法 alias：以非法字符开头（小写字母和数字之外的字符），即使 lowercase 也不匹配
    await expect(handler(['-bad', projectDir])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(1)
    exit.mockRestore()
  })

  it('list shows existing entries', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'a', path: projectDir, desc: '', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-list.js')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await handler([])
    expect(log).toHaveBeenCalled()
    const flat = log.mock.calls.map(c => String(c[0])).join('\n')
    expect(flat).toContain('a')
    log.mockRestore()
  })

  it('rm deletes the entry (--yes bypasses confirm)', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'gone', path: projectDir, desc: '', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-rm.js')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await handler(['gone', '--yes'])
    const { listWsItems } = await import('../../../src/modules/ws/infra/store.js')
    expect(listWsItems().find(i => i.alias === 'gone')).toBeUndefined()
    log.mockRestore()
  })

  it('rm exits 2 on NoTTY when alias needs confirm', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'gone2', path: projectDir, desc: '', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-rm.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await expect(handler(['gone2'])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(2)
    exit.mockRestore()
  })

  it('rm exits 2 when alias is unknown', async () => {
    const { handler } = await import('../../../src/modules/ws/actions/ws-rm.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await expect(handler(['nope'])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(2)
    exit.mockRestore()
  })

  it('edit updates path on existing alias', async () => {
    const oldDir = join(dir, 'old')
    const newDir = join(dir, 'new')
    mkdirSync(oldDir)
    mkdirSync(newDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'flip', path: oldDir, desc: 'old desc', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-edit.js')
    await handler(['flip', '--path', newDir, '--desc', 'new desc'])
    const { readWs } = await import('../../../src/modules/ws/infra/store.js')
    const item = readWs().items.find(i => i.alias === 'flip')!
    expect(item.path).toBe(newDir)
    expect(item.desc).toBe('new desc')
  })

  it('edit requires at least one of --path / --desc', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'noarg', path: projectDir, desc: '', createdAt: 't' })
    const { handler } = await import('../../../src/modules/ws/actions/ws-edit.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await expect(handler(['noarg'])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(1)
    exit.mockRestore()
  })

  it('code spawns `code <path>` for a registered alias', async () => {
    const projectDir = join(dir, 'proj')
    mkdirSync(projectDir)
    const { addWsItem } = await import('../../../src/modules/ws/infra/store.js')
    addWsItem({ alias: 'openme', path: projectDir, desc: '', createdAt: 't' })

    const spawnMock = vi.fn()
    vi.doMock('child_process', async () => {
      const actual = await vi.importActual<typeof import('child_process')>('child_process')
      return { ...actual, spawn: (...a: unknown[]) => spawnMock(...a) }
    })
    spawnMock.mockImplementation(((_cmd: string, _args: unknown[], _opts: unknown) => {
      const child = new (require('events').EventEmitter)() as any
      process.nextTick(() => child.emit('close', 0))
      return child
    }) as any)
    const { handler } = await import('../../../src/modules/ws/actions/ws-code.js')
    await handler(['openme'])
    expect(spawnMock).toHaveBeenCalled()
    const call = spawnMock.mock.calls[0]
    // shell: true 让 cmd 自带引号解析路径
    expect(call[0]).toBe(`code "${projectDir}"`)
    expect(call[2]).toMatchObject({ shell: true, windowsHide: true })
    vi.doUnmock('child_process')
  })

  it('code exits 2 when alias is unknown', async () => {
    const { handler } = await import('../../../src/modules/ws/actions/ws-code.js')
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit') }) as any)
    await expect(handler(['nope'])).rejects.toThrow('exit')
    expect(exit).toHaveBeenCalledWith(2)
    exit.mockRestore()
  })

  it('reads from JC_WS_PATH when set', async () => {
    const customDir = join(dir, 'custom')
    mkdirSync(customDir)
    const altPath = join(customDir, 'ws.json')
    writeFileSync(altPath, JSON.stringify({ version: 1, items: [{ alias: 'viaenv', path: '/x', desc: '', createdAt: 't' }] }))
    process.env.JC_WS_PATH = altPath
    const { handler } = await import('../../../src/modules/ws/actions/ws-list.js')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await handler([])
    const flat = log.mock.calls.map(c => String(c[0])).join('\n')
    expect(flat).toContain('viaenv')
    log.mockRestore()
  })
})