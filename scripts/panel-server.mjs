// scripts/panel-server.mjs
// npm run panel 入口：薄壳，业务全部在 dist/runtime/serve-entry.js（与 jc serve 同一 service 层）。
// 隔离约定：未显式设置 JC_DB / JC_PANEL_DATA 时，库落在 <pkgRoot>/.tool/jc.db，
// 绝不碰主人真实库（对齐 #5「演示数据不碰真实注册表与队列」约束）。
// 需要先 npm run build（dist/runtime/serve-entry.js 由 tsup 产出）。
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENTRY = join(ROOT, 'dist', 'runtime', 'serve-entry.js')

if (!existsSync(ENTRY)) {
  console.error('[jc panel] 缺少 dist/runtime/serve-entry.js —— 先运行 npm run build')
  process.exit(1)
}

// --port <n> 覆盖默认 7891（jc serve 默认 7878，见 src/runtime/serve.ts）。
const portArg = process.argv.indexOf('--port')
const PORT = portArg >= 0 ? Number(process.argv[portArg + 1]) || 7891 : 7891

// 隔离 store：探针/演示用 JC_DB 指向独立库；未设置时默认 .tool/jc.db（绝不落到 ~/.jc）。
if (!process.env.JC_DB) {
  process.env.JC_DB = join(ROOT, '.tool', 'jc.db')
}

const { startPanelServer } = await import(pathToFileURL(ENTRY).href)
startPanelServer({ port: PORT, open: false })
