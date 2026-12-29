import { describe, it, expect } from 'vitest'
import { resolveColorEnabled } from '../../src/cli/color.js'

const TTY = { argv: [], isTTY: true, platform: 'win32' } as const
const OFF = { argv: [] as string[], isTTY: false, platform: 'win32' }

describe('resolveColorEnabled（对齐 chalk supports-color 开关语义）', () => {
  it('FORCE_COLOR=false 关闭，即使有 --color 旗标', () => {
    expect(resolveColorEnabled({ FORCE_COLOR: 'false' }, ['--color'], true, 'win32')).toBe(false)
  })

  it('FORCE_COLOR=true / 空串 / 正数 强制开启（即使非 TTY）', () => {
    expect(resolveColorEnabled({ FORCE_COLOR: 'true' }, [], false, 'win32')).toBe(true)
    expect(resolveColorEnabled({ FORCE_COLOR: '' }, [], false, 'win32')).toBe(true)
    expect(resolveColorEnabled({ FORCE_COLOR: '2' }, [], false, 'win32')).toBe(true)
    expect(resolveColorEnabled({ FORCE_COLOR: '0' }, [], true, 'win32')).toBe(false)
  })

  it('--no-color / --color=false 旗标关闭；--color 开启', () => {
    expect(resolveColorEnabled({}, ['--no-color'], true, 'win32')).toBe(false)
    expect(resolveColorEnabled({}, ['--color=false'], true, 'win32')).toBe(false)
    expect(resolveColorEnabled({}, ['--color=never'], true, 'win32')).toBe(false)
    expect(resolveColorEnabled({}, ['--color'], true, 'win32')).toBe(true)
    expect(resolveColorEnabled({}, ['--color=always'], true, 'win32')).toBe(true)
  })

  it('旗标只识别 -- 之前的参数（-- 分隔符之后不算）', () => {
    expect(resolveColorEnabled({}, ['--', '--no-color'], true, 'win32')).toBe(true)
  })

  it('非 TTY 不着色（管道/agent 消费输出保持纯文本）', () => {
    expect(resolveColorEnabled({}, [], false, 'win32')).toBe(false)
  })

  it('TERM=dumb 关闭；TF_BUILD 管道强制开启', () => {
    expect(resolveColorEnabled({ TERM: 'dumb' }, [], true, 'win32')).toBe(false)
    expect(resolveColorEnabled({ TF_BUILD: '1', AGENT_NAME: 'a' }, [], false, 'win32')).toBe(true)
  })

  it('CI 平台按 supports-color 的已知名单判定（TTY 判定先于 CI）', () => {
    // chalk：非 TTY 在 CI 判定之前就返回 0（GH Actions 里默认也不着色）
    expect(resolveColorEnabled({ CI: '1', GITHUB_ACTIONS: '1' }, [], false, 'linux')).toBe(false)
    expect(resolveColorEnabled({ CI: '1', GITHUB_ACTIONS: '1' }, [], true, 'linux')).toBe(true)
    expect(resolveColorEnabled({ CI: '1' }, [], true, 'linux')).toBe(false)
  })

  it('win32 + TTY 开启；未知平台无 TERM 关闭', () => {
    expect(resolveColorEnabled({}, [], true, 'win32')).toBe(true)
    expect(resolveColorEnabled({}, [], true, 'sunos')).toBe(false)
    expect(resolveColorEnabled({ TERM: 'xterm-256color' }, [], true, 'linux')).toBe(true)
  })
})
