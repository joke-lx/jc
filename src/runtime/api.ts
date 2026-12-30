// src/runtime/api.ts
// 面板 HTTP 路由：/api/* 全在这里。
//
// 对齐 nx-kv src/runtime/api.ts（HTTP 路由层）：本文件**只认路由**，
// 领域行为全部走 src/modules/commands/service 层（三态同构：CLI ↔ serve 路由 ↔ Web 按钮同一 service）。
// 面板字段的映射在 modules/commands/ui/wire.ts，路由不认识字段名。
import type { IncomingMessage, ServerResponse } from 'node:http'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isStoreError } from '../core/db/errors.js'
import { fromWire, toWire } from '../modules/commands/ui/wire.js'
import type { Services } from '../modules/commands/service.js'

const NX_KV_BIN = process.env.NX_KV_BIN || 'D:/DevProjects/my/github/nx-kv/bin/kv.mjs'
const TASK_ID = process.env.JC_PANEL_TASK_ID || '1'

export interface ApiContext {
  /** 包根（反馈派生的队列 key 从它推导） */
  pkgRoot: string
}

export function send(res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8'): void {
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

export function errorStatus(e: unknown): number {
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

/**
 * 处理 /api/* 路由。
 * 返回 true = 本路由已响应（调用方不要再兜静态文件）；false = 不归本层管。
 */
export async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  path: string,
  svc: Services,
  ctx: ApiContext,
): Promise<boolean> {
  const { cmd, ns } = svc

  // ---- 命令 CRUD ----
  if (path === '/api/commands' && req.method === 'GET') {
    const q = url.searchParams.get('q') || undefined
    const space = url.searchParams.get('space')
    const items = (space ? cmd.list(space, { q }) : cmd.listAll({ q })).map(toWire)
    send(res, 200, { ok: true, items })
    return true
  }
  if (path === '/api/commands' && req.method === 'POST') {
    const body = await bodyOf(req)
    const list = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [body]
    const added: string[] = []
    for (const raw of list) {
      const row = cmd.create(fromWire(raw))
      added.push(`${row.namespace_id}/${row.name}`)
    }
    send(res, 200, { ok: true, added, items: cmd.listAll().map(toWire) })
    return true
  }
  if (path === '/api/commands' && req.method === 'PUT') {
    const patch = await bodyOf(req)
    const space = String(patch.space || '')
    const key = String(patch.name || patch.alias || '')
    if (!space || !key) { send(res, 400, { ok: false, error: '需要 space 与 name' }); return true }
    const clean: Record<string, unknown> = { ...patch }
    delete clean.space
    delete clean.name
    delete clean.alias
    const row = cmd.update(space, key, clean)
    send(res, 200, { ok: true, item: toWire(row), items: cmd.listAll().map(toWire) })
    return true
  }
  if (path === '/api/commands' && req.method === 'DELETE') {
    const space = url.searchParams.get('space') || 'default'
    const names = url.searchParams.getAll('name')
    const removed = cmd.remove(space, names)
    send(res, 200, { ok: true, removed, items: cmd.listAll().map(toWire) })
    return true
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
      send(res, 200, { ok: true, removed, items: cmd.listAll().map(toWire) })
      return true
    }
    if (body.op === 'add') {
      const added: string[] = []
      for (const raw of (body.items ?? []) as Record<string, unknown>[]) {
        const row = cmd.create(fromWire(raw))
        added.push(`${row.namespace_id}/${row.name}`)
      }
      send(res, 200, { ok: true, added, items: cmd.listAll().map(toWire) })
      return true
    }
    send(res, 400, { ok: false, error: '未知批量操作' })
    return true
  }
  if (path === '/api/commands/run' && req.method === 'POST') {
    const body = await bodyOf(req)
    const space = String(body.space || '')
    const name = String(body.name || body.alias || '')
    if (!space || !name) { send(res, 400, { ok: false, error: '需要 space 与 name' }); return true }
    const result = await cmd.run(space, name, [])
    send(res, 200, { ok: true, result })
    return true
  }

  // ---- 空间 ----
  if (path === '/api/namespaces' && req.method === 'GET') {
    send(res, 200, { ok: true, items: ns.list() })
    return true
  }
  if (path === '/api/namespaces' && req.method === 'POST') {
    const body = await bodyOf(req)
    const row = ns.create({ id: String(body.id || '') })
    send(res, 200, { ok: true, item: row, items: ns.list() })
    return true
  }
  if (path === '/api/namespaces' && req.method === 'DELETE') {
    const id = url.searchParams.get('id') || ''
    ns.remove(id, { force: url.searchParams.get('force') === '1' })
    send(res, 200, { ok: true, items: ns.list() })
    return true
  }

  // ---- 反馈 / 健康 ----
  if (path === '/api/feedback' && req.method === 'POST') {
    const body = await bodyOf(req)
    const text = String(body.feedback || '').trim()
    if (!text) { send(res, 400, { ok: false, error: '反馈内容不能为空' }); return true }
    const r = deriveFeedback(text, ctx.pkgRoot)
    send(res, r.ok ? 200 : 500, r)
    return true
  }
  if (path === '/api/health' || path === '/api/ping') {
    send(res, 200, { ok: true, app: 'jc', store: svc.dbPath, namespaces: ns.list().length })
    return true
  }

  return false
}
