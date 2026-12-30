// scripts/vite-dev.mjs — vite 启动包装：转发信号 + 父进程看门狗。
//
// 为什么不直接 spawn vite：
//   1. 父进程（scripts/dev.mjs）被强杀时，Windows 不会连带杀子进程 → vite 变孤儿，
//      占着 5182，下一次 `pnpm start` 直接失败；
//   2. 看门狗放在这一层，父进程一消失就带走 vite。
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startParentWatch } from './dev-parent-watch.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
const args = process.argv.slice(2)

const child = spawn(process.execPath, [VITE_BIN, ...args], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: false,
})

child.on('exit', (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0))
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (child.exitCode === null && child.signalCode === null) child.kill(sig)
  })
}

startParentWatch(process.env.JC_DEV_PARENT_PID, () => {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  process.exit(0)
})
