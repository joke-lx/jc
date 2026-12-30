import { describe, expect, it } from 'vitest'
import { Writable } from 'stream'
import { createSelectorRenderer } from '../../../src/runtime/selector/render.js'
import { createSelectorItems, createSelectorState } from '../../../src/runtime/selector/state.js'

function output() {
  let text = ''
  const stream = new Writable({ write(c, _e, cb) { text += c.toString(); cb() } }) as Writable & { columns?: number }
  stream.columns = 100
  return { stream, read: () => text }
}

const items = createSelectorItems([
  { command: { name: 'wifi', group: 'w', description: 'WiFi 信息', hook: 'net.wifi' }, category: { name: 'net', description: '网络', commands: [] } },
  { command: { name: 'cpu', group: 'w', description: 'CPU 信息', hook: 'sys.cpu' }, category: { name: 'sys', description: '系统', commands: [] } },
])

describe('selector renderer', () => {
  it('renders title, query, selected item, meta, and footer without alternate screen', () => {
    const out = output()
    const renderer = createSelectorRenderer(out.stream)
    renderer.render(createSelectorState(items, 5, 'wi'), '[w] Windows 工具')
    const text = out.read()
    expect(text).toContain('[w] Windows 工具')
    expect(text).toContain('搜索: wi')
    expect(text).toContain('wifi')
    expect(text).toContain('(net)')
    expect(text).toContain('↑↓')
    expect(text).toContain('\x1b[?25l')
    expect(text).not.toContain('\x1b[?1049h')
  })

  it('clears stale frame lines and restores the cursor idempotently', () => {
    const out = output()
    const renderer = createSelectorRenderer(out.stream)
    renderer.render(createSelectorState(items, 5), '[w] Windows')
    renderer.render(createSelectorState(items, 5, 'missing'), '[w] Windows')
    renderer.clear()
    renderer.restore()
    renderer.restore()
    const text = out.read()
    expect(text).toContain('\x1b[2K')
    expect(text.match(/\x1b\[\?25h/g)).toHaveLength(1)
  })
})
