#!/usr/bin/env node

import { route } from './cli/router.js'
import { runRepl } from './cli/repl.js'
import { isInteractive } from './shared/registry/prompt.js'

async function main() {
  const args = process.argv.slice(2)
  // 裸 `jc` + TTY → 交互式 Shell；非 TTY（管道/CI）或带参走原 route。
  // `jc l` / `jc ?` / `jc help`（args.length===1）仍由 route 打印顶层帮助。
  if (args.length === 0 && isInteractive()) {
    await runRepl()
  } else {
    await route(args)
  }
}

main().catch((err) => {
  console.error('❌', err.message)
  process.exit(1)
})
