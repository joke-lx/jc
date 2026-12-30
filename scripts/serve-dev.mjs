// scripts/serve-dev.mjs — dev 后端入口：直接起 panel server（不碰 dist/index.js 的 CLI 路由）。
// 端口由 dev.mjs 通过 JC_SERVE_PORT 注入，与 vite 代理目标严格一致。
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const ENTRY = join(ROOT, 'dist', 'runtime', 'serve-entry.js')
if (!existsSync(ENTRY)) {
  console.error('[jc serve-dev] 缺少 dist/runtime/serve-entry.js —— 先跑 pnpm run build:dist')
  process.exit(1)
}
const PORT = Number(process.env.JC_SERVE_PORT) || 7878

const { startPanelServer } = await import(pathToFileURL(ENTRY).href)
startPanelServer({ port: PORT, open: false })
