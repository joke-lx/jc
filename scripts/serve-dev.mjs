// scripts/serve-dev.mjs — dev 后端入口：直接起 panel server（不碰 dist/index.js 的 CLI 路由）。
// 端口由 dev.mjs 通过 JC_SERVE_PORT 注入，与 vite 代理目标严格一致。
//
// 看门狗：父进程（scripts/dev.mjs）被强杀时，本进程变孤儿 —— 占着后端端口并锁着
// .tool/jc.db，下一次 pnpm start 直接报「端口被占用」。JC_DEV_PARENT_PID 由 dev.mjs 注入，
// 父进程没了就收尾退出。看门狗实现只有 dev-parent-watch.mjs 一份。
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { startParentWatch } from './dev-parent-watch.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const ENTRY = join(ROOT, 'dist', 'runtime', 'serve-entry.js')
if (!existsSync(ENTRY)) {
  console.error('[jc serve-dev] 缺少 dist/runtime/serve-entry.js —— 先跑 pnpm run build:dist')
  process.exit(1)
}
const PORT = Number(process.env.JC_SERVE_PORT) || 7878

// 用命名空间导入：closeServices 可能不在旧构建产物里（解构具名导入会在 import 期直接抛
// SyntaxError，连面板都起不来），这里改成运行期判断。
const mod = await import(pathToFileURL(ENTRY).href)
mod.startPanelServer({ port: PORT, open: false })

// 父进程没了就收尾退出：否则 serve 会变孤儿，占着端口 + 锁着 .tool/jc.db。
startParentWatch(process.env.JC_DEV_PARENT_PID, () => {
  try {
    if (typeof mod.closeServices === 'function') mod.closeServices()
  } catch {
    /* 关库失败也要退出，不能卡住端口 */
  }
  process.exit(0)
})
