// src/modules/ws/actions/ws-rm.ts
// jc ws rm <alias>  -- 缺 alias 时 TTY 下交互选
import { error } from '../../../shared/output.js'
import { isInteractive, prompt, NoTTYError } from '../../../shared/registry-prompt.js'
import { getWsItem, listWsItems, removeWsItem } from '../ops/workspace-ops.js'
import type { Capability } from '../../../core/capabilities.js'

async function executeRm(args: string[]): Promise<void> {
  let [alias] = args
  if (!alias) {
    if (!isInteractive()) {
      console.error(error('用法: jc ws rm <alias>'))
      console.error(error('提示: 缺 alias 且当前为非交互模式。'))
      process.exit(1)
    }
    const items = listWsItems()
    if (items.length === 0) {
      console.error(error('工作区表为空'))
      process.exit(2)
    }
    console.log('已注册 alias:')
    for (const it of items) console.log(`  ${it.alias}  -> ${it.path}`)
    try {
      const picked = await prompt('输入要删除的 alias: ')
      if (!picked) { console.error(error('已取消（空输入）')); process.exit(1) }
      alias = picked
    } catch (e) {
      if (e instanceof NoTTYError) { console.error(error(e.message)); process.exit(2) }
      throw e
    }
  }

  const item = getWsItem(alias.toLowerCase())
  if (!item) { console.error(error(`未找到 alias: ${alias}`)); process.exit(2) }

  // --yes 跳过确认（测试与脚本用）。无 --yes 时走交互确认；非 TTY → exit 2。
  if (args[1] !== '--yes') {
    try {
      const ans = await prompt(`确认删除 alias "${item.alias}"? (y/N) `)
      if (ans.toLowerCase() !== 'y') { console.log('已取消'); return }
    } catch (e) {
      if (e instanceof NoTTYError) { console.error(error(e.message)); process.exit(2) }
      throw e
    }
  }
  removeWsItem(item.alias)
  console.log(`已删除: ${item.alias}`)
}

export const wsRmCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeRm(args),
}

export async function handler(args: string[]): Promise<void> {
  return wsRmCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}