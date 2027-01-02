// src/runtime/server.ts
// 面板 HTTP 服务：引导 + 静态资源 + 文档只读。
//
// 对齐 nx-kv 的 runtime 分层：server.ts = **引导与静态**（listen / 静态文件 / docs 只读），
// api.ts = **/api/* 路由**。两者与 jc serve / npm run panel 共用同一 service 层
// （三态同构：CLI ↔ serve 路由 ↔ Web 按钮同一 service）。
//
// 端口约定（#2 D6）：jc serve 默认 7878（紧邻 nx-kv 7877）；npm run panel 默认 7891（原型习惯）。
// 存储约定：默认 JC_DB（→ ~/.jc/jc.db）；npm run panel 隔离落在 <pkgRoot>/.tool/jc.db，
// 绝不碰主人真实库（对齐 #5 面板的「演示数据不碰真实注册表」约束）。
import { createServer } from 'node:http'
import type { Server, IncomingMessage, ServerResponse } from 'node:http'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { openServices, closeServices } from '../modules/commands/service.js'
import type { Services } from '../modules/commands/service.js'
import { killAllSessions } from '../modules/commands/infra/exec-session.js'
import { ApiRouter, errorStatus, send } from './api.js'
import { allActions } from './action-registry.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
}

// 包根定位（dist 与 src 均向上找 je-cd 的 package.json；找不到退回 cwd）。
function findPkgRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i++) {
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { name?: string }
        if (pkg.name === 'je-cd') return dir
      } catch { /* 继续向上 */ }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return process.cwd()
}

export interface ServeOptions {
  port?: number
  open?: boolean
  /** 面板隔离模式：JC_DB 未显式设置时，库落在 <pkgRoot>/.tool/jc.db（不碰真实数据） */
  isolated?: boolean
}

export interface ServeHandle {
  server: Server
  port: number
  /** resolve 于 'listening' 之后（port 0 随机端口要等这一刻才知道实际端口） */
  ready: Promise<void>
  close(): Promise<void>
}

export function startPanelServer(opts: ServeOptions = {}): ServeHandle {
  const pkgRoot = findPkgRoot()
  // 前端资产落在 src/web/frontend/（对齐 nx-kv 的 src/web/frontend 结构）。
  const WEB = join(pkgRoot, 'src', 'web', 'frontend')
  const DOCS = join(pkgRoot, 'docs')
  const isolated = opts.isolated ?? false
  const dbPathDefault = isolated
    ? join(pkgRoot, '.tool', 'jc.db')
    : undefined
  if (isolated && !process.env.JC_DB) {
    process.env.JC_DB = dbPathDefault!
    mkdirSync(dirname(dbPathDefault!), { recursive: true })
  }
  const svc: Services = openServices()
  const requested = opts.port ?? (Number(process.env.JC_SERVE_PORT) || 7878)

  // 路由表由 action.http 编译而来（一次编译，常驻复用）——与 CLI 同一声明，无手写路由。
  // 首个 /api 请求时装配（action 实例是无状态薄壳，装配不触 DB），之后复用。
  let routerPromise: Promise<ApiRouter> | null = null
  const getRouter = (): Promise<ApiRouter> => {
    if (!routerPromise) routerPromise = allActions().then(actions => new ApiRouter(actions))
    return routerPromise
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${requested}`)
    const path = url.pathname
    try {
      await handle(req, res, url, path, getRouter, { WEB, DOCS })
    } catch (e) {
      send(res, errorStatus(e), { ok: false, error: (e as Error).message })
    }
  })

  let resolveReady: (() => void) | null = null
  let rejectReady: ((e: Error) => void) | null = null
  const ready = new Promise<void>((resolveP, rejectP) => {
    resolveReady = resolveP
    rejectReady = rejectP
  })
  server.once('listening', () => resolveReady?.())
  server.once('error', e => rejectReady?.(e))

  server.listen(requested, '127.0.0.1', () => {
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : requested
    console.log(`[jc serve] http://127.0.0.1:${port}  (store: ${svc.dbPath})`)
    if (opts.open && !process.env.JC_SERVE_NO_OPEN) {
      void import('open').then(m => m.default(`http://127.0.0.1:${port}`)).catch(() => { /* 打不开就算了 */ })
    }
  })

  // #23 的收尾护栏：serve 退出（含被看门狗 process.exit 的非常规路径）时，
  // 面板起的终端会话进程不能变孤儿——exit 钩子里同步杀进程树；close() 显式路径也杀一次。
  const onExit = (): void => { killAllSessions() }
  process.on('exit', onExit)

  const serveHandle: ServeHandle = {
    server,
    get port() {
      const addr = server.address()
      return typeof addr === 'object' && addr ? addr.port : requested
    },
    ready,
    close: () =>
      new Promise(resolveP => {
        killAllSessions()
        server.close(() => {
          process.off('exit', onExit)
          resolveP()
        })
        closeServices()
      }),
  }
  return serveHandle
}

interface Ctx {
  WEB: string
  DOCS: string
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  getRouter: () => Promise<ApiRouter>,
  ctx: Ctx,
): Promise<void> {
  // ---- /api/* 路由（action.http 声明派生，api.ts ApiRouter）----
  if (await (await getRouter()).handle(req, res, url, path)) return

  // ---- 方案文档只读（限定 docs/ 顶层 *.md，面板方案区「来源」链接的目标）----
  if (path.startsWith('/docs/') && req.method === 'GET') {
    const rel = path.replace(/^\/docs\//, '')
    if (!/^[\w.-]+\.md$/.test(rel)) return void send(res, 403, 'forbidden', 'text/plain; charset=utf-8')
    const file = resolve(ctx.DOCS, rel)
    if (!file.startsWith(ctx.DOCS) || !existsSync(file)) return void send(res, 404, 'not found', 'text/plain; charset=utf-8')
    return void send(res, 200, readFileSync(file), 'text/plain; charset=utf-8')
  }

  // ---- 静态文件 ----
  const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
  if (rel === 'favicon.ico') return void send(res, 204, '')
  const file = resolve(ctx.WEB, rel)
  if (!file.startsWith(ctx.WEB)) return void send(res, 403, 'forbidden', 'text/plain; charset=utf-8')
  if (!existsSync(file)) return void send(res, 404, 'not found', 'text/plain; charset=utf-8')
  return void send(res, 200, readFileSync(file), MIME[extname(file)] || 'application/octet-stream')
}
