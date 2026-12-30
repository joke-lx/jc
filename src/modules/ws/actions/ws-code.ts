// src/modules/ws/actions/ws-code.ts
// jc ws code <alias>  -- 通过 `code <path>` 快速打开 VS Code。
// 实现要点：
// - 这条命令核心场景是"一次注册、反复 code"。所以 alias 是必填；缺 alias 时 TTY
//   走 prompt（与 ws rm 一致），非 TTY 报错退出。
// - spawn `code <path>` —— shell: true 让 shell 解析路径中可能的空格；
//   windowsHide: true 防止黑窗闪出；stdio: inherit 让 VS Code 自己接管。
// - 路径不存在的语义：与 ws add 时一致 —— 不阻断，错误信息传给用户。
import { spawn } from 'child_process'
import { error } from '../../../shared/output.js'
import { isInteractive, prompt, NoTTYError } from '../../../shared/registry-prompt.js'
import { getWsItem, listWsItems } from '../ops/workspace-ops.js'
import type { Capability } from '../../../core/capabilities.js'

async function executeCode(args: string[]): Promise<void> {
  let [alias] = args
  if (!alias) {
    if (!isInteractive()) {
      console.error(error('用法: jc ws code <alias>'))
      console.error(error('提示: 缺 alias 且当前为非交互模式。'))
      process.exit(1)
    }
    const items = listWsItems()
    if (items.length === 0) {
      console.error(error('工作区表为空，先 jc ws add <alias> <path>'))
      process.exit(2)
    }
    console.log('已注册 alias:')
    for (const it of items) console.log(`  ${it.alias}  -> ${it.path}`)
    try {
      const picked = await prompt('输入要打开的 alias: ')
      if (!picked) { console.error(error('已取消（空输入）')); process.exit(1) }
      alias = picked
    } catch (e) {
      if (e instanceof NoTTYError) { console.error(error(e.message)); process.exit(2) }
      throw e
    }
  }

  const item = getWsItem(alias.toLowerCase())
  if (!item) { console.error(error(`未找到 alias: ${alias}`)); process.exit(2) }

  // 用 shell 拼接：code "<path>"。shell: true 让 cmd 自带引号处理，避免路径中含空格时
  // spawn 把路径拆成命令+参数。
  const cmd = `code "${item.path}"`

  await new Promise<void>((resolveP, reject) => {
    const child = spawn(cmd, [], { stdio: 'inherit', shell: true, windowsHide: true })
    child.on('close', (code) => code === 0 ? resolveP() : reject(new Error(`exit ${code}`)))
    child.on('error', reject)
  })
}

export const wsCodeCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeCode(args),
}

export async function handler(args: string[]): Promise<void> {
  return wsCodeCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}