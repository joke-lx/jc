// src/cli/ns-cmds.ts
// jc ns —— 用户空间管理（#2 §6.3 矩阵的 CLI 面）：
//   jc ns            / jc ns list     列出全部空间（内置在前，含命令计数）
//   jc ns add <id>                    新建用户空间（保留字校验）
//   jc ns rm <id> [--force]           删除用户空间（有命令默认拒绝）
//   jc ns rename <old> <new>          改名（ON UPDATE CASCADE 同步命令）
// 业务走 service 层；openServices 动态 import —— 内置组热路径不付 DB/TOML 加载成本。
import { ansi } from './color.js'

export async function runNs(argv: string[]): Promise<void> {
  const { openServices } = await import('../modules/commands/service.js')
  const { ns } = openServices()
  const sub = argv[0] || 'list'

  if (sub === 'list') {
    const rows = ns.list()
    console.log(`${rows.length} 个空间（内置 ${rows.filter(r => r.builtin === 1).length}）`)
    for (const r of rows) {
      const tag = r.builtin === 1 ? ansi.dim('builtin') : ''
      console.log(`  ${r.id.padEnd(14)} ${String(r.count).padStart(4)}  ${tag}`.trimEnd())
    }
    return
  }
  if (sub === 'add') {
    const id = argv[1]
    if (!id) { console.error('用法: jc ns add <id>'); process.exit(1) }
    const row = ns.create({ id })
    console.log(`已建空间 ${row.id}`)
    return
  }
  if (sub === 'rm') {
    const id = argv.filter(a => !a.startsWith('--'))[1]
    if (!id) { console.error('用法: jc ns rm <id> [--force]'); process.exit(1) }
    ns.remove(id, { force: argv.includes('--force') })
    console.log(`已删空间 ${id}`)
    return
  }
  if (sub === 'rename') {
    const rest = argv.filter(a => !a.startsWith('--'))
    const [, oldId, newId] = rest
    if (!oldId || !newId) { console.error('用法: jc ns rename <old> <new>'); process.exit(1) }
    const row = ns.rename(oldId, newId)
    console.log(`已改名 ${oldId} → ${row.id}`)
    return
  }
  console.error(`未知 ns 子命令: ${sub}（可用: list / add / rm / rename）`)
  process.exit(1)
}
