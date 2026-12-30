// src/modules/commands/actions/commands-ns-rename.ts
// `jc ns rename <old> <new>` —— 改名（ON UPDATE CASCADE 同步命令）。
export async function runNsRename(argv: string[]): Promise<void> {
  const { openServices } = await import('../service.js')
  const { ns } = openServices()
  const rest = argv.filter(a => !a.startsWith('--'))
  const [, oldId, newId] = rest
  if (!oldId || !newId) { console.error('用法: jc ns rename <old> <new>'); process.exit(1) }
  const row = ns.rename(oldId, newId)
  console.log(`已改名 ${oldId} → ${row.id}`)
}
