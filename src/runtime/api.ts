// src/runtime/api.ts
// 面板 HTTP 路由层：路由表由 action.http **编译而来**，与 CLI 同源——没有手写路由，
// 所以「面板上有按钮、action 清单里没声明」在结构上不可能发生（对齐 nx-kv src/runtime/api.ts）。
//
// ApiRouter 在构造期把注册表的 actions 编译成排好序的路由表；handle() 是 server 的
// /api/* 入口——一次编译，常驻复用。命中即执行（zod 校验 → run → respond 映射）；
// 未命中返回 false，调用方（server.ts）继续兜静态文件（未知的 /api/* 由此落 404 'not found'）。
// 领域行为全部走 src/modules/<domain>/service 层（三态同构：CLI ↔ serve 路由 ↔ Web 按钮同一 service）。
// 面板字段的映射（toWire/fromWire）在 modules/commands/ui/wire.ts，路由不认识字段名。
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ZodError, type ZodType } from 'zod'
import { isStoreError, StoreError } from '../core/db/errors.js'
import type { BoundAction } from './action-decorator.js'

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

/** 把 zod 校验失败翻译成 StoreError（INVALID_INPUT → 400），错误信息带字段路径。 */
function invalidInputOf(e: ZodError, usage: string): StoreError {
  const first = e.issues[0]
  const where = first ? first.path.join('.') : ''
  return new StoreError('INVALID_INPUT', `${usage}${where ? `（字段: ${where}）` : ''}: ${first?.message ?? '入参不合法'}`)
}

interface RouteEntry {
  action: BoundAction
  method: string
  keys: string[]
  regex: RegExp
}

// 编译 [METHOD, '/api/x/:id'] → 正则 + 路径参数名（对齐 nx-kv compileRoute 的输出形状）。
function compileRoute([method, pattern]: readonly [string, string]): { method: string; keys: string[]; regex: RegExp } {
  const keys: string[] = []
  const source = pattern
    .split('/')
    .map(seg => {
      if (!seg.startsWith(':')) return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      keys.push(seg.slice(1))
      return '([^/]+)'
    })
    .join('/')
  return { method: method.toUpperCase(), keys, regex: new RegExp(`^${source}$`) }
}

// 逐段比较两条模式，决定谁该先匹配：**字面量段优先于参数段**，段数多的优先。
// 排序后声明顺序不再影响匹配结果（对齐 nx-kv compareRoutes）。
function compareRoutes(a: RouteEntry, b: RouteEntry): number {
  const pa = a.regex.source.split('/')
  const pb = b.regex.source.split('/')
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const litA = pa[i] !== '([^/]+)'
    const litB = pb[i] !== '([^/]+)'
    if (litA !== litB) return litA ? -1 : 1
  }
  return pb.length - pa.length
}

export class ApiRouter {
  private readonly routes: RouteEntry[]

  constructor(actions: readonly BoundAction[]) {
    this.routes = actions
      .filter((a): a is BoundAction & { http: readonly [string, string] } => a.http !== null)
      .map(action => ({ action, ...compileRoute(action.http) }))
      .sort(compareRoutes)
  }

  /**
   * server 的 /api/* 入口：逐条尝试路由表，命中即执行并回 JSON。
   * 返回 false = 无路由命中（调用方兜静态文件）。
   */
  async handle(req: IncomingMessage, res: ServerResponse, url: URL, path: string): Promise<boolean> {
    const method = (req.method || 'GET').toUpperCase()

    for (const route of this.routes) {
      if (route.method !== method) continue
      const m = route.regex.exec(path)
      if (!m) continue

      try {
        const raw: Record<string, unknown> = {}
        route.keys.forEach((k, i) => {
          raw[k] = decodeURIComponent(m[i + 1]!)
        })
        // query 与 body 合一（后者覆盖前者）：GET/HEAD 只有 query；DELETE 的
        // legacy 契约（?space=&name=）靠 query 面保持。
        for (const [k, v] of url.searchParams) {
          raw[k] = k in raw && Array.isArray(raw[k]) ? [...(raw[k] as unknown[]), v] : k in raw ? [raw[k], v] : v
        }
        if (method !== 'GET' && method !== 'HEAD') {
          Object.assign(raw, await bodyOf(req).catch(() => ({})))
        }

        const data = await runAction(route.action, raw, 'http')
        send(res, 200, route.action.respond ? route.action.respond(data) : { ok: true, data })
      } catch (err) {
        // 错误码 → HTTP 状态只在这一处映射（core/db/errors.ts 提供表）
        send(res, errorStatus(err), { ok: false, error: (err as Error).message })
      }
      return true
    }

    return false
  }
}

/**
 * action 的统一执行入口（HTTP 与 CLI 共用）：布线归一（布尔旗标）→ zod 校验 → run。
 * 归一规则：flags 声明里的字段，字符串 '1'/'true' → true、'0'/'false' → false
 * （HTTP query 面全是字符串，legacy `force=1` 契约由这一步承接）。
 */
export async function runAction(action: BoundAction, raw: Record<string, unknown>, transport: 'http' | 'cli'): Promise<unknown> {
  const input: Record<string, unknown> = { ...raw }
  for (const name of action.flags ?? []) {
    const v = input[name]
    if (v === '1' || v === 'true') input[name] = true
    else if (v === '0' || v === 'false') input[name] = false
  }
  let parsed: unknown
  try {
    parsed = (action.input as ZodType).parse(input)
  } catch (e) {
    if (e instanceof ZodError) throw invalidInputOf(e, `${action.id} 入参不合法`)
    throw e
  }
  return action.run(parsed, { transport })
}
