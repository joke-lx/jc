// tests/runtime/help.test.ts
// runtime 层的帮助渲染（help.ts）与命令元数据守卫。
// 输出原语本身（color/output）的单测在 src/shared/output.test.ts 旁置。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// 隔离：setConfiguredCliName 会写 config.json，必须指向临时文件，
// 绝不能动用户真实配置（%APPDATA%/jc/config.json）。
let dir: string
let origConfig: string | undefined
beforeEach(() => {
  origConfig = process.env.JC_CONFIG_PATH
  dir = mkdtempSync(join(tmpdir(), 'jc-help-'))
  process.env.JC_CONFIG_PATH = join(dir, 'config.json')
  delete process.env.JC_CLI_NAME
})
afterEach(() => {
  if (origConfig === undefined) delete process.env.JC_CONFIG_PATH
  else process.env.JC_CONFIG_PATH = origConfig
  rmSync(dir, { recursive: true, force: true })
})

describe('help rendering', () => {
  it('printCommandHelp replaces {cli} in helpText, examples, and related', async () => {
    const store = await import('../../src/shared/config-store.js')
    store.setConfiguredCliName('bb')
    const { printCommandHelp } = await import('../../src/runtime/help.js')
    const logs: string[] = []
    const spy = (await import('vitest')).vi.spyOn(console, 'log').mockImplementation((s: unknown) => { logs.push(String(s)) })
    try {
      printCommandHelp({
        name: 'k',
        description: '按 PID 杀进程',
        helpText: '用法:\n  {cli} w k <PID>  - 强制结束指定 PID',
        examples: ['{cli} w k 1234'],
        related: ['{cli} w p', '{cli} w pk'],
      }, 'w')
      const joined = logs.join('\n')
      // helpText 里的 {cli} 必须被替换成 bb
      expect(joined).toContain('bb w k <PID>')
      expect(joined).not.toContain('{cli} w k <PID>')
      // examples / related 也替换
      expect(joined).toContain('bb w k 1234')
      expect(joined).toContain('bb w p')
    } finally {
      spy.mockRestore()
    }
  })

  it('help module exports printGroupHelp and printCommandHelp', async () => {
    const help = await import('../../src/runtime/help.js')
    expect(typeof help.printGroupHelp).toBe('function')
    expect(typeof help.printCommandHelp).toBe('function')
  })
})

describe('metadata guard: no bare jc in command metadata', () => {
  // 守卫：所有命令的 examples / helpText / related 必须用 {cli} 占位符，
  // 不能有裸 'jc ' token。漏过 cliText() 的字段会显示字面 {cli}（响亮失败），
  // 这条断言兜底，防止新命令手写 'jc'。
  it('every group command metadata uses {cli}, not bare jc', async () => {
    const groups = [
      await import('../../src/modules/claude/index.js'),
      await import('../../src/modules/happy/index.js'),
      await import('../../src/modules/mgr/index.js'),
      await import('../../src/modules/w/index.js'),
    ]
    const bareJcRe = /(^|\s)jc(?=\s|$)/  // 独立 jc token，前后空白/行首行尾
    const offenders: string[] = []
    for (const g of groups) {
      const group = g.claudeGroup ?? g.happyGroup ?? g.mgrGroup ?? g.wGroup
      const commands = group.categories
        ? group.categories.flatMap((c: any) => c.commands).concat(group.commands)
        : group.commands
      for (const cmd of commands) {
        for (const field of ['helpText'] as const) {
          if (cmd[field] && bareJcRe.test(cmd[field])) {
            offenders.push(`${group.name}.${cmd.name}.${field}: ${cmd[field]}`)
          }
        }
        for (const arrField of ['examples', 'related'] as const) {
          if (cmd[arrField]) {
            for (const s of cmd[arrField]) {
              if (bareJcRe.test(s)) {
                offenders.push(`${group.name}.${cmd.name}.${arrField}: ${s}`)
              }
            }
          }
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
