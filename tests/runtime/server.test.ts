// tests/cli/serve.test.ts
// jc serve HTTP 面：CRUD 走 service 层（与 CLI 同一语义）、静态越界校验、错误码映射。
// 隔离：JC_DB 指临时目录；端口 0（随机）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { startPanelServer } from '../../src/runtime/server.js'
import type { ServeHandle } from '../../src/runtime/server.js'

let dir: string
let handle: ServeHandle | null

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-serve-'))
  process.env.JC_DB = join(dir, 'jc.db')
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
})

afterEach(async () => {
  if (handle) {
    await handle.close()
    handle = null
  }
  delete process.env.JC_DB
  delete process.env.JC_SEED_JSON
  delete process.env.JC_PANEL_DATA
  delete process.env.JC_COMMANDS_JSON
  delete process.env.JC_REGISTRY_PATH
  rmSync(dir, { recursive: true, force: true })
})

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${handle!.port}${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
}

async function start(): Promise<ServeHandle> {
  handle = startPanelServer({ port: 0, open: false, isolated: false })
  await handle.ready
  return handle
}

describe('serve HTTP', () => {
  it('GET /api/health 与 /api/ping 同形', async () => {
    const h = await start()
    const a = await api('GET', '/api/health')
    const b = await api('GET', '/api/ping')
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(a.json.ok).toBe(true)
    expect((a.json.store as string).endsWith('jc.db')).toBe(true)
    void h
  })

  it('GET /api/bootstrap 返回 nx-kv 形状的面板认领签名', async () => {
    await start()
    const r = await api('GET', '/api/bootstrap')
    expect(r.status).toBe(200)
    const data = r.json.data as { app?: { name?: string; version?: string; build?: string; reused?: boolean } }
    expect(data?.app?.name).toBe('jc')
    expect(data?.app?.version).toBeTruthy()
    expect(data?.app?.build).toBeTruthy()
    expect(typeof data?.app?.reused).toBe('boolean')
  })

  it('CRUD 闭环：建空间/建命令/改/删 + 复制串恒为纯命令', async () => {
    await start()
    await api('POST', '/api/namespaces', { id: 'webns' })
    const created = await api('POST', '/api/commands', { space: 'webns', name: 'Web-Cmd', type: 'script', target: 'cmd /c echo hi', desc: 'd' })
    expect(created.status).toBe(200)
    const items = created.json.items as Array<Record<string, unknown>>
    const row = items.find(i => i.name === 'web-cmd')!
    expect(row.space).toBe('webns')
    expect(row.copy).toBe('jc webns web-cmd')

    const updated = await api('PUT', '/api/commands', { space: 'webns', name: 'web-cmd', desc: 'd2' })
    expect((updated.json.item as Record<string, unknown>).desc).toBe('d2')

    const removed = await api('DELETE', '/api/commands?space=webns&name=web-cmd')
    expect(removed.json.removed).toBe(1)
    expect(await api('DELETE', '/api/namespaces?id=webns').then(r => r.status)).toBe(200)
  })

  it('自动建空间 + 保留字拒绝 + 内置只读', async () => {
    await start()
    const auto = await api('POST', '/api/commands', { space: 'autons2', name: 'c1', target: 'x' })
    expect(auto.status).toBe(200)
    const reserved = await api('POST', '/api/namespaces', { id: 'mgr' })
    expect(reserved.status).toBe(400)
    const builtinDel = await api('DELETE', '/api/commands?space=mgr&name=run')
    expect(builtinDel.status).toBe(409)
    const builtinNsDel = await api('DELETE', '/api/namespaces?id=w')
    expect(builtinNsDel.status).toBe(409)
  })

  it('解析梯子走 HTTP：前缀命中运行、歧义 409、未命中 404', async () => {
    await start()
    await api('POST', '/api/commands', { space: 'ladder', name: 'alpha-one', target: 'cmd /c echo a' })
    await api('POST', '/api/commands', { space: 'ladder', name: 'alpha-two', target: 'cmd /c echo b' })
    const ok = await api('POST', '/api/commands/run', { space: 'ladder', name: 'alpha-on', args: [] })
    // alpha-on 是唯一前缀（alpha-one）→ 执行成功
    expect(ok.status).toBe(200)
    expect(((ok.json.result as Record<string, unknown>).stdout as string).trim()).toBe('a')
    const ambiguous = await api('POST', '/api/commands/run', { space: 'ladder', name: 'alpha', args: [] })
    expect(ambiguous.status).toBe(409)
    const missing = await api('POST', '/api/commands/run', { space: 'ladder', name: 'zzz', args: [] })
    expect(missing.status).toBe(404)
  })

  it('batch add / delete', async () => {
    await start()
    const added = await api('POST', '/api/commands/batch', {
      op: 'add',
      items: [
        { space: 'batch', name: 'b1', target: 'x' },
        { space: 'batch', name: 'b2', target: 'y' },
      ],
    })
    expect((added.json.added as string[]).length).toBe(2)
    const del = await api('POST', '/api/commands/batch', {
      op: 'delete',
      items: [{ space: 'batch', name: 'b1' }, { space: 'batch', name: 'b2' }],
    })
    expect(del.json.removed).toBe(2)
  })

  it('反馈路由已移除：POST /api/feedback 返回 404 且不派生任务', async () => {
    await start()
    const res = await fetch(`http://127.0.0.1:${handle!.port}/api/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback: 'probe' }),
    })
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('not found')
  })

  it('静态文件与 /docs 白名单：index 200、越界 403/404、md 只读放行', async () => {
    const h = await start()
    const index = await fetch(`http://127.0.0.1:${h.port}/`)
    expect(index.status).toBe(200)
    const html = await index.text()
    expect(html).toContain('<title>jc</title>')
    expect(html).not.toContain('card feedback')
    expect(html).not.toContain('feedbackText')
    const traversal = await fetch(`http://127.0.0.1:${h.port}/..%2f..%2fpackage.json`)
    expect(traversal.status).toBe(404)
    const docs = await fetch(`http://127.0.0.1:${h.port}/docs/2026-12-29-jc-round5-design.md`)
    expect(docs.status).toBe(200)
    const docsBad = await fetch(`http://127.0.0.1:${h.port}/docs/../package.json`)
    expect([403, 404]).toContain(docsBad.status)
  })

  it('CRUD 延迟量级：100 次 GET /api/commands p50 < 30ms（常驻 serve，M4 目标）', async () => {
    const h = await start()
    const samples: number[] = []
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now()
      const res = await fetch(`http://127.0.0.1:${h.port}/api/commands`)
      await res.text()
      samples.push(performance.now() - t0)
    }
    samples.sort((a, b) => a - b)
    const p50 = samples[Math.floor(samples.length / 2)]!
    expect(p50).toBeLessThan(30)
  })
})
