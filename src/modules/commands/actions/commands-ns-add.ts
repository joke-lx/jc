// src/modules/commands/actions/commands-ns-add.ts
// `jc ns add <id>` —— 新建用户空间（保留字校验在 service 层）。
export async function runNsAdd(argv: string[]): Promise<void> {
  const { openServices } = await import('../service.js')
  const { ns } = openServices()
  const id = argv[1]
  if (!id) { console.error('用法: jc ns add <id>'); process.exit(1) }
  const row = ns.create({ id })
  console.log(`已建空间 ${row.id}`)
}
