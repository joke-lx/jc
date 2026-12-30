#!/usr/bin/env node

// node:sqlite 的 ExperimentalWarning 只对 ns/serve/面板路径出现（对齐 nx-kv bin/kv.mjs：
// 只过滤这一条警告，其余照常上抛）。
const originalEmitWarning = process.emitWarning.bind(process)
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  const text = typeof warning === 'string' ? warning : warning.message
  if (text.startsWith('SQLite is an experimental feature')) return
  return (originalEmitWarning as (w: string | Error, ...r: unknown[]) => void)(warning, ...rest)
}) as typeof process.emitWarning

import { route } from './runtime/cli.js'
import { runRepl } from './runtime/repl.js'
import { isInteractive } from './shared/registry-prompt.js'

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
  // STORE_MIGRATION_FAILED = 2（#2 §6.5 唯一非 1 退出码；脚本据此重试）。
  process.exit((err as { code?: string })?.code === 'STORE_MIGRATION_FAILED' ? 2 : 1)
})
