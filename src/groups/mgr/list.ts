import { Command } from '../../cli/Command.js'
import { listItems } from '../../shared/registry/store.js'

// src/groups/mgr/list.ts

async function executeList(_args: string[]): Promise<void> {

  const items = listItems()
  if (items.length === 0) { console.log('(空)'); return }
  console.table(items.map(i => ({ alias: i.alias, kind: i.kind, desc: i.desc, exec: i.exec })))

}
import type { Capability } from '../../core/capabilities.js'

export const mgrListCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeList(args),
}

// 兼容转发：测试直接调 handler(args) 时转发到 cap（cap 是真正执行）。
export async function handler(args: string[]): Promise<void> {
  return mgrListCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}
