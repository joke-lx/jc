// src/runtime/selector/render.ts
// Primary-screen selector renderer：不用 alternate screen，finally 可安全恢复终端。
// 不绑定命令或 alias 形态——消费 SelectorItem 的 label/description/meta 三字段。
import { ansi } from '../../shared/color.js'
import type { Writable } from 'stream'
import type { SelectorState } from './state.js'

const ERASE_LINE = '\x1b[2K'
const CURSOR_HIDE = '\x1b[?25l'
const CURSOR_SHOW = '\x1b[?25h'

export interface SelectorRenderer {
  render(state: SelectorState, title: string): void
  clear(): void
  restore(): void
}

export function createSelectorRenderer(output: Writable & { columns?: number }): SelectorRenderer {
  let previousLines = 0
  let hidden = false
  let restored = false

  function moveToFrameStart(): void {
    if (previousLines > 0) output.write(`\x1b[${previousLines}A`)
  }

  function clearFrame(): void {
    if (previousLines === 0) return
    moveToFrameStart()
    for (let i = 0; i < previousLines; i++) {
      output.write(`${ERASE_LINE}\r`)
      if (i < previousLines - 1) output.write('\x1b[1B')
    }
    if (previousLines > 1) output.write(`\x1b[${previousLines - 1}A`)
    previousLines = 0
  }

  return {
    render(state, title) {
      if (!hidden) { output.write(CURSOR_HIDE); hidden = true }
      clearFrame()
      const visible = state.filteredItems.slice(state.scrollOffset, state.scrollOffset + state.visibleRows)
      const lines = [
        title,
        `搜索: ${state.query}`,
        '',
        ...(visible.length > 0
          ? visible.map((item, offset) => {
              const absolute = state.scrollOffset + offset
              const marker = absolute === state.highlightedIndex ? '▶' : ' '
              const meta = item.meta ? ansi.blue(`(${item.meta})`) : ''
              const line = `${marker} ${item.label.padEnd(14)} ${item.description} ${meta}`
              return absolute === state.highlightedIndex ? ansi.inverse(line) : line
            })
          : [ansi.dim('  无匹配项')]),
        '',
        `${state.filteredItems.length}/${state.allItems.length} · ↑↓ 选择 · 输入搜索 · Backspace 删除 · Enter 确认 · Esc 取消`,
      ]
      output.write(lines.join('\n') + '\n')
      previousLines = lines.length
    },
    clear: clearFrame,
    restore() {
      if (restored) return
      restored = true
      output.write(CURSOR_SHOW)
    },
  }
}
