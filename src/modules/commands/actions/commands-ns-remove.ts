// src/modules/commands/actions/commands-ns-remove.ts
// `jc ns rm <id> [--force]` —— 删除用户空间（有命令默认拒绝）。
export async function runNsRemove(argv: string[]): Promise<void> {
  const { openServices } = await import('../service.js')
  const { ns } = openServices()
  const id = argv.filter(a => !a.startsWith('--'))[1]
  if (!id) { console.error('用法: jc ns rm <id> [--force]'); process.exit(1) }
  ns.remove(id, { force: argv.includes('--force') })
  console.log(`已删空间 ${id}`)
}
