import { describe, expect, it } from 'vitest'
import { createSelectorItems, createSelectorState, reduceSelector, createAliasItems } from '../../../src/runtime/selector/state.js'
import type { GroupCommandEntry } from '../../../src/runtime/cli.js'
import type { RegistryItem } from '../../../src/shared/registry-types.js'

const entries: GroupCommandEntry[] = [
  { command: { name: 'wifi', group: 'w', description: 'WiFi 连接信息', alias: ['wireless'], hook: 'net.wifi' }, category: { name: 'net', description: '网络', commands: [] } },
  { command: { name: 'wifipwd', group: 'w', description: 'WiFi 密码', hook: 'net.wifipwd' }, category: { name: 'net', description: '网络', commands: [] } },
  { command: { name: 'cpu', group: 'w', description: 'CPU 信息', hook: 'sys.cpu' }, category: { name: 'sys', description: '系统信息', commands: [] } },
]

describe('selector state', () => {
  it('searches name, alias, description, and category with AND terms', () => {
    const items = createSelectorItems(entries)
    expect(createSelectorState(items, 5, 'wireless').filteredItems.map(i => i.value.command.name)).toEqual(['wifi'])
    expect(createSelectorState(items, 5, '密码').filteredItems.map(i => i.value.command.name)).toEqual(['wifipwd'])
    expect(createSelectorState(items, 5, 'net wifi').filteredItems.map(i => i.value.command.name)).toEqual(['wifi', 'wifipwd'])
    expect(createSelectorState(items, 5, 'SYS cpu').filteredItems.map(i => i.value.command.name)).toEqual(['cpu'])
  })

  it('updates query and removes one Unicode code point with backspace', () => {
    let state = createSelectorState(createSelectorItems(entries), 5)
    let r = reduceSelector(state, { type: 'character', value: '网' })
    expect(r.type).toBe('continue')
    if (r.type !== 'continue') return
    state = r.state
    expect(state.query).toBe('网')
    r = reduceSelector(state, { type: 'backspace' })
    expect(r.type === 'continue' && r.state.query).toBe('')
  })

  it('wraps up/down and keeps highlight inside viewport', () => {
    let state = createSelectorState(createSelectorItems(entries), 2)
    let r = reduceSelector(state, { type: 'up' })
    expect(r.type).toBe('continue')
    if (r.type !== 'continue') return
    state = r.state
    expect(state.highlightedIndex).toBe(2)
    expect(state.scrollOffset).toBe(1)
    r = reduceSelector(state, { type: 'down' })
    expect(r.type === 'continue' && r.state.highlightedIndex).toBe(0)
  })

  it('selects on enter and cancels on escape', () => {
    const state = createSelectorState(createSelectorItems(entries), 5)
    const selected = reduceSelector(state, { type: 'enter' })
    expect(selected.type === 'selected' && selected.item.value.command.name).toBe('wifi')
    expect(reduceSelector(state, { type: 'escape' })).toEqual({ type: 'cancelled' })
    expect(reduceSelector(state, { type: 'cancel' })).toEqual({ type: 'cancelled' })
  })

  it('does not select when filtering has no results', () => {
    const state = createSelectorState(createSelectorItems(entries), 5, 'missing')
    const result = reduceSelector(state, { type: 'enter' })
    expect(result.type).toBe('continue')
  })
})

describe('alias selector state', () => {
  const items: RegistryItem[] = [
    { kind: 'npm', source: 'typescript', alias: 'tsc', desc: 'TypeScript 编译器', exec: 'npx -p typescript tsc', createdAt: '2026-08-08T00:00:00.000Z', sourceVerifiedAt: '2026-08-08T00:00:00.000Z' },
    { kind: 'exe', source: '/usr/bin/node', alias: 'node', desc: 'Node 运行时', exec: 'node', createdAt: '2026-08-08T00:00:00.000Z', sourceVerifiedAt: '2026-08-08T00:00:00.000Z' },
  ]

  it('searches alias, kind, and description', () => {
    const ai = createAliasItems(items)
    expect(createSelectorState(ai, 5, 'tsc').filteredItems.map(i => i.value.alias)).toEqual(['tsc'])
    expect(createSelectorState(ai, 5, 'npm').filteredItems.map(i => i.value.alias)).toEqual(['tsc'])
    expect(createSelectorState(ai, 5, '运行时').filteredItems.map(i => i.value.alias)).toEqual(['node'])
    expect(createSelectorState(ai, 5, '').filteredItems.map(i => i.value.alias)).toEqual(['tsc', 'node'])
  })

  it('selects an alias on enter', () => {
    const state = createSelectorState(createAliasItems(items), 5)
    const result = reduceSelector(state, { type: 'enter' })
    expect(result.type === 'selected' && result.item.value.alias).toBe('tsc')
  })
})
