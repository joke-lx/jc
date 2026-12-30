// src/modules/ws/actions/ws-list.ts
// jc ws list  /  jc ws ls
import { listWsItems } from '../ops/workspace-ops.js'

async function executeList(_args: string[]): Promise<void> {
  const items = listWsItems()
  if (items.length === 0) { console.log('(空)'); return }
  console.table(items.map(i => ({ alias: i.alias, path: i.path, desc: i.desc })))
}

import type { Capability } from '../../../core/capabilities.js'

export const wsListCap: Capability = {
  parse: () => null,
  run: (_cfg, args) => executeList(args),
}

export async function handler(args: string[]): Promise<void> {
  return wsListCap.run(null, args, { dryRun: false, confirm: async () => true, audit: () => {} })
}