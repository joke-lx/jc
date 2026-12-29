// src/cli/serve.ts
// jc serve —— 常驻面板服务（#2 §6 / M4）：静态资源 + 命令 CRUD/启动 + 空间管理 + 反馈派生。
// CLI（jc serve）与 npm run panel（scripts/panel-server.mjs → dist/serve-entry.js）共用本模块，
// 业务全部走 src/modules/commands/service 层（三态同构：CLI ↔ serve 路由 ↔ Web 按钮同一 service）。
//
// 端口约定（#2 D6）：jc serve 默认 7878（紧邻 nx-kv 7877）；npm run panel 默认 7891（原型习惯）。
// 存储约定：默认 JC_DB（→ ~/.jc/jc.db）；npm run panel 隔离落在 <pkgRoot>/.tool/jc.db，
// 绝不碰主人真实库（对齐 #5 面板的「演示数据不碰真实注册表」约束）。
import { createServer } from 'node:http'
import type { Server, IncomingMessage, ServerResponse } from 'node:http'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { extname, join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { openServices, closeServices } from '../modules/commands/service.js'
import type { Services } from '../modules/commands/service.js'
import { isStoreError } from '../core/db/errors.js'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8',
}

const NX_KV_BIN = process.env.NX_KV_BIN || 'D:/DevProjects/my/github/nx-kv/bin/kv.mjs'
const TASK_ID = process.env.JC_PANEL_TASK_ID || '1'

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

function send(res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8'): void {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  if (typeof body === 'string' || Buffer.isBuffer(body)) res.end(body)
  else res.end(JSON.stringify(body))
}

async function bodyOf(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const raw = Buffer.concat(chunks).toString('utf-8')
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
}

function errorStatus(e: unknown): number {
  if (isStoreError(e)) {
    const map: Record<string, number> = {
      INVALID_INPUT: 400,
      NOT_FOUND: 404,
      CONFLICT: 409,
      BLOCKED: 409,
      INTERNAL: 500,
      STORE_MIGRATION_FAILED: 500,
    }
    return map[(e as { code: string }).code] ?? 500
  }
  return 500
}

// 反馈派生的队列 key（沿用 #5 口径）：显式 JC_PANEL_TASK_KEY 优先；否则按 nx-kv 的
// 队列身份公式 sha1('|' + ROOT.toLowerCase()).slice(0,16) 从包根推导，不硬编码密钥。
// NX_KV_LOCALTASK_STORE 隔离时同样按 ROOT 推导（探针用 env 覆盖来隔离）。
function taskKey(root: string): string {
  if (process.env.JC_PANEL_TASK_KEY) return process.env.JC_PANEL_TASK_KEY
  return createHash('sha1').update('|' + root.toLowerCase(), 'utf8').digest('hex').slice(0, 16)
}

function deriveFeedback(text: string, root: string): { ok: boolean; newTaskId: number | null; raw: string; error: string } {
  const r = spawnSync(process.execPath, [
    NX_KV_BIN, 'localtask', 'feedback',
    '--id', TASK_ID, '--key', taskKey(root), '--feedback', text,
  ], { encoding: 'utf-8', timeout: 30000 })
  const out = (r.stdout || '').trim()
  const err = (r.stderr || '').trim()
  const m = out.match(/已派生\s*#(\d+)/)
  return {
    ok: r.status === 0 && !!m,
    newTaskId: m ? Number(m[1]) : null,
    raw: out,
    error: r.status === 0 ? '' : (err || out || `exit ${r.status}`),
  }
}

export function startPanelServer(opts: ServeOptions = {}): ServeHandle {
  const pkgRoot = findPkgRoot()
  const WEB = join(pkgRoot, 'web')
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

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${requested}`)
    const path = url.pathname
    try {
      await handle(req, res, url, path, svc, { WEB, DOCS, pkgRoot })
    } catch (e) {
      send(res, errorStatus(e), { ok: false, error: (e as Error).message })
    }
  })

  let resolveReady: (() => void) | null = null
  const ready = new Promise<void>(r => { resolveReady = r })
  server.once('listening', () => resolveReady?.())

  server.listen(requested, '127.0.0.1', () => {
    const addr = server.address()
    const port = typeof addr === 'object' && addr ? addr.port : requested
    console.log(`[jc serve] http://127.0.0.1:${port}  (store: ${svc.dbPath})`)
    if (opts.open && !process.env.JC_SERVE_NO_OPEN) {
      void import('open').then(m => m.default(`http://127.0.0.1:${port}`)).catch(() => { /* 打不开就算了 */ })
    }
  })

  const serveHandle: ServeHandle = {
    server,
    get port() {
      const addr = server.address()
      return typeof addr === 'object' && addr ? addr.port : requested
    },
    ready,
    close: () =>
      new Promise(resolveP => {
        server.close(() => resolveP())
        closeServices()
      }),
  }
  return serveHandle
}

interface Ctx {
  WEB: string
  DOCS: string
  pkgRoot: string
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  svc: Services,
  ctx: Ctx,
): Promise<void> {
  const { cmd, ns } = svc

  // ---- 命令 CRUD ----
  if (path === '/api/commands' && req.method === 'GET') {
    const q = url.searchParams.get('q') || undefined
    const space = url.searchParams.get('space')
    const items = (space ? cmd.list(space, { q }) : cmd.listAll({ q })).map(toWire)
    return void send(res, 200, { ok: true, items })
  }
  if (path === '/api/commands' && req.method === 'POST') {
    const body = await bodyOf(req)
    const list = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [body]
    const added: string[] = []
    for (const raw of list) {
      const row = cmd.create(fromWire(raw))
      added.push(`${row.namespace_id}/${row.name}`)
    }
    return void send(res, 200, { ok: true, added, items: cmd.listAll().map(toWire) })
  }
  if (path === '/api/commands' && req.method === 'PUT') {
    const patch = await bodyOf(req)
    const space = String(patch.space || '')
    const key = String(patch.name || patch.alias || '')
    if (!space || !key) return void send(res, 400, { ok: false, error: '需要 space 与 name' })
    const clean: Record<string, unknown> = { ...patch }
    delete clean.space
    delete clean.name
    delete clean.alias
    const row = cmd.update(space, key, clean)
    return void send(res, 200, { ok: true, item: toWire(row), items: cmd.listAll().map(toWire) })
  }
  if (path === '/api/commands' && req.method === 'DELETE') {
    const space = url.searchParams.get('space') || 'default'
    const names = url.searchParams.getAll('name')
    const removed = cmd.remove(space, names)
    return void send(res, 200, { ok: true, removed, items: cmd.listAll().map(toWire) })
  }
  if (path === '/api/commands/batch' && req.method === 'POST') {
    const body = await bodyOf(req)
    if (body.op === 'delete') {
      const groups = new Map<string, string[]>()
      for (const it of (body.items ?? []) as Array<Record<string, unknown>>) {
        const s = String(it.space || '')
        const n = String(it.name || it.alias || '')
        if (!s || !n) continue
        groups.set(s, [...(groups.get(s) ?? []), n])
      }
      let removed = 0
      for (const [s, names] of groups) removed += cmd.remove(s, names)
      return void send(res, 200, { ok: true, removed, items: cmd.listAll().map(toWire) })
    }
    if (body.op === 'add') {
      const added: string[] = []
      for (const raw of (body.items ?? []) as Record<string, unknown>[]) {
        const row = cmd.create(fromWire(raw))
        added.push(`${row.namespace_id}/${row.name}`)
      }
      return void send(res, 200, { ok: true, added, items: cmd.listAll().map(toWire) })
    }
    return void send(res, 400, { ok: false, error: '未知批量操作' })
  }
  if (path === '/api/commands/run' && req.method === 'POST') {
    const body = await bodyOf(req)
    const space = String(body.space || '')
    const name = String(body.name || body.alias || '')
    if (!space || !name) return void send(res, 400, { ok: false, error: '需要 space 与 name' })
    const result = await cmd.run(space, name, [])
    return void send(res, 200, { ok: true, result })
  }

  // ---- 空间 ----
  if (path === '/api/namespaces' && req.method === 'GET') {
    return void send(res, 200, { ok: true, items: ns.list() })
  }
  if (path === '/api/namespaces' && req.method === 'POST') {
    const body = await bodyOf(req)
    const row = ns.create({ id: String(body.id || '') })
    return void send(res, 200, { ok: true, item: row, items: ns.list() })
  }
  if (path === '/api/namespaces' && req.method === 'DELETE') {
    const id = url.searchParams.get('id') || ''
    ns.remove(id, { force: url.searchParams.get('force') === '1' })
    return void send(res, 200, { ok: true, items: ns.list() })
  }

  // ---- 反馈 / 健康 ----
  if (path === '/api/feedback' && req.method === 'POST') {
    const body = await bodyOf(req)
    const text = String(body.feedback || '').trim()
    if (!text) return void send(res, 400, { ok: false, error: '反馈内容不能为空' })
    const r = deriveFeedback(text, ctx.pkgRoot)
    return void send(res, r.ok ? 200 : 500, r)
  }
  if (path === '/api/health' || path === '/api/ping') {
    return void send(res, 200, { ok: true, app: 'jc', store: svc.dbPath, namespaces: ns.list().length })
  }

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

// service 行 → 面板 wire 形态：保留面板字段名（alias/space/desc/tags/type/strategy/failPolicy/…），
// 新增 builtin 与 copy（每行复制串 = 纯命令 jc <space> <cmd>，#5 §2.4）。
function toWire(row: import('../modules/commands/repo.js').CommandRow): Record<string, unknown> {
  return {
    alias: row.name,
    name: row.name,
    space: row.namespace_id,
    builtin: row.builtin === 1,
    type: row.type,
    target: row.target,
    desc: row.desc,
    tags: row.tags,
    strategy: row.strategy,
    failPolicy: row.fail_policy,
    cwd: row.cwd,
    copy: `jc ${row.namespace_id} ${row.name}`,
  }
}

function fromWire(raw: Record<string, unknown>): import('../modules/commands/service.js').CommandInput {
  return {
    space: raw.space === undefined ? undefined : String(raw.space || 'default'),
    name: raw.name === undefined ? undefined : String(raw.name ?? ''),
    alias: raw.alias === undefined ? undefined : String(raw.alias ?? ''),
    type: raw.type === undefined ? undefined : String(raw.type),
    target: raw.target === undefined ? undefined : String(raw.target),
    desc: raw.desc === undefined ? undefined : String(raw.desc),
    tags: Array.isArray(raw.tags) ? (raw.tags as unknown[]).map(String) : undefined,
    strategy: raw.strategy === undefined ? undefined : String(raw.strategy),
    failPolicy: raw.failPolicy === undefined ? undefined : String(raw.failPolicy),
    cwd: raw.cwd === undefined ? undefined : String(raw.cwd),
  }
}
