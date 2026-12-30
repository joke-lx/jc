// src/modules/commands/actions/commands-ns-list.ts
// `jc ns` / `jc ns list` —— 列出全部空间（内置在前，含命令计数）。
// 动作实现：service 层懒加载（内置组热路径不付 DB/TOML 加载成本，#2 §7.2 M4 口径）。
import { ansi } from '../../../shared/color.js'

export async function runNsList(): Promise<void> {
  const { openServices } = await import('../service.js')
  const { ns } = openServices()
  const rows = ns.list()
  console.log(`${rows.length} 个空间（内置 ${rows.filter(r => r.builtin === 1).length}）`)
  for (const r of rows) {
    const tag = r.builtin === 1 ? ansi.dim('builtin') : ''
    console.log(`  ${r.id.padEnd(14)} ${String(r.count).padStart(4)}  ${tag}`.trimEnd())
  }
}
