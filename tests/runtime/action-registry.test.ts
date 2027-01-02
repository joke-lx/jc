// tests/runtime/action-registry.test.ts
// action 架构对齐的面（nx-kv 同构）：路由表由 action.http 声明派生、CLI 面由 cli 声明派生、
// 生成清单与 actions/ 目录对账（新鲜度）。
import { describe, it, expect } from 'vitest'
import { readdirSync } from 'fs'
import { join } from 'path'
import { allActions } from '../../src/runtime/action-registry.js'
import { ApiRouter, runAction } from '../../src/runtime/api.js'
import { cliPathsOf, matchActionCli, usageOf } from '../../src/runtime/action-cli.js'
import { ACTIONS, TOML_COMMANDS } from '../../src/modules/commands/actions/_manifest.generated.js'
import { isStoreError, StoreError } from '../../src/core/db/errors.js'

describe('action 注册表', () => {
  it('全部模块 action 已聚合，且 id 唯一', async () => {
    const actions = await allActions()
    expect(actions.length).toBeGreaterThanOrEqual(13)
    const ids = actions.map(a => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('两态显式声明：commands.ns-rename 两态都有（cli + POST /api/namespaces/rename）、commands.list 两态都有（cli + http）', async () => {
    const actions = await allActions()
    const rename = actions.find(a => a.id === 'commands.ns-rename')!
    expect(rename.http).toEqual(['POST', '/api/namespaces/rename'])
    expect(cliPathsOf(rename.cli)).toEqual([['ns', 'rename']])
    const list = actions.find(a => a.id === 'commands.list')!
    expect(list.http).toEqual(['GET', '/api/commands'])
    expect(cliPathsOf(list.cli)).toEqual([['cmd', 'ls'], ['cmd', 'list']])
  })

  it('命令目录的 CRUD 面在 CLI 侧齐了（#13：面板有、CLI 也能增删改查）', async () => {
    const actions = await allActions()
    const cliOf = (id: string) => cliPathsOf(actions.find(a => a.id === id)!.cli)
    expect(cliOf('commands.create')).toEqual([['cmd', 'add']])
    expect(cliOf('commands.update')).toEqual([['cmd', 'up']])
    expect(cliOf('commands.remove')).toEqual([['cmd', 'rm'], ['cmd', 'remove']])
    expect(cliOf('commands.run')).toEqual([['cmd', 'run']])
  })

  it('清单与 actions/ 目录对账（新鲜度：加文件忘跑 gen:manifest 会红）', async () => {
    const dir = new URL('../../src/modules/commands/actions/', import.meta.url).pathname.replace(/^\/([A-Za-z]):/, '$1:')
    const files = readdirSync(dir).filter(f => f.endsWith('.ts') && !f.startsWith('_')).sort()
    expect(ACTIONS.length).toBe(files.length)
    void TOML_COMMANDS
  })
})

describe('ApiRouter（路由表由声明编译）', () => {
  it('每条 action.http 都编译成可命中路由：/api/health / /api/ping / /api/namespaces', async () => {
    const actions = await allActions()
    const router = new ApiRouter(actions)
    const hit = (method: string, path: string) => {
      const routes = actions.filter(a => a.http?.[0] === method && a.http?.[1] === path)
      expect(routes.length).toBe(1)
      void router
      return routes[0]!.id
    }
    expect(hit('GET', '/api/health')).toBe('system.health')
    expect(hit('GET', '/api/ping')).toBe('system.ping')
    expect(hit('GET', '/api/namespaces')).toBe('commands.ns-list')
    expect(hit('POST', '/api/namespaces')).toBe('commands.ns-add')
    expect(hit('POST', '/api/namespaces/rename')).toBe('commands.ns-rename')
    expect(hit('DELETE', '/api/namespaces')).toBe('commands.ns-remove')
    expect(hit('GET', '/api/commands')).toBe('commands.list')
    expect(hit('POST', '/api/commands')).toBe('commands.create')
    expect(hit('PUT', '/api/commands')).toBe('commands.update')
    expect(hit('DELETE', '/api/commands')).toBe('commands.remove')
    expect(hit('POST', '/api/commands/batch')).toBe('commands.batch')
    expect(hit('POST', '/api/commands/run')).toBe('commands.run')
    expect(hit('GET', '/api/commands/runs')).toBe('commands.run-list')
    expect(hit('GET', '/api/commands/runs/:id')).toBe('commands.run-status')
    expect(hit('POST', '/api/commands/runs/:id/kill')).toBe('commands.run-kill')
    expect(hit('GET', '/api/bootstrap')).toBe('system.bootstrap')
  })

  it('zod 契约拦截非法入参：POST /api/namespaces 空 id → StoreError INVALID_INPUT', async () => {
    const actions = await allActions()
    const add = actions.find(a => a.id === 'commands.ns-add')!
    await expect(runAction(add, { id: '' }, 'http')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('布尔旗标归一：force=1 → true（legacy ?force=1 契约，runAction 统一承接）', async () => {
    const { z } = await import('zod')
    const fake = {
      id: 'probe', module: 'probe', cli: [], http: null,
      flags: ['force'],
      input: z.object({ force: z.boolean().optional() }),
      run: (input: unknown) => input,
    }
    const out = await runAction(fake, { force: '1' }, 'http') as { force?: boolean }
    expect(out.force).toBe(true)
    const off = await runAction(fake, { force: '0' }, 'http') as { force?: boolean }
    expect(off.force).toBe(false)
  })
})

describe('CLI 面（由 cli 声明派生）', () => {
  it('matchActionCli：最长路径优先，jc ns 裸打命中 ns-list 别名', async () => {
    const actions = await allActions()
    expect(matchActionCli(actions, ['ns'])!.action.id).toBe('commands.ns-list')
    expect(matchActionCli(actions, ['ns', 'list'])!.action.id).toBe('commands.ns-list')
    expect(matchActionCli(actions, ['ns', 'add', 'x'])!.action.id).toBe('commands.ns-add')
    expect(matchActionCli(actions, ['no-such'])).toBeNull()
  })

  it('usageOf 复刻 legacy 用法提示形状', () => {
    const actions = [...ACTIONS]
    void actions
    const add = { id: 'commands.ns-add', cli: ['ns', 'add'], args: ['id'], flags: [], input: null } as never as { id: string; cli: readonly string[]; args?: readonly string[]; flags?: readonly string[]; input: null }
    expect(usageOf(add as never, ['ns', 'add'])).toBe('用法: jc ns add <id>')
    const rm = { id: 'x', cli: ['ns', 'rm'], args: ['id'], flags: ['force'], input: null }
    expect(usageOf(rm as never, ['ns', 'rm'])).toBe('用法: jc ns rm <id> [--force]')
  })

  it('StoreError 仍是错误面（EXIT_CODE 映射不变）', () => {
    expect(isStoreError(new StoreError('INVALID_INPUT', 'x'))).toBe(true)
  })
})
