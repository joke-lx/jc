// tests/runtime/serve-runs.test.ts
// #23 面板终端会话 HTTP 面：即启即回 + 增量读日志 + 独立进程隔离 + 单会话终止 + 旧契约兼容。
// 隔离：随机端口（port 0）+ 独立 JC_DB；每条命令用 `node -e` 短时分段输出（跨平台，不依赖 cmd/powershell）。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { startPanelServer } from '../../src/runtime/server.js'
import type { ServeHandle } from '../../src/runtime/server.js'
import { killAllSessions, resetSessions } from '../../src/modules/commands/infra/exec-session.js'

let dir: string
let handle: ServeHandle | null

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jc-runs-'))
  process.env.JC_DB = join(dir, 'jc.db')
  process.env.JC_SEED_JSON = join(dir, 'no-seed.json')
  process.env.JC_PANEL_DATA = join(dir, 'no-panel.json')
  process.env.JC_COMMANDS_JSON = join(dir, 'no-commands.json')
  process.env.JC_REGISTRY_PATH = join(dir, 'no-registry.json')
  resetSessions()
})

afterEach(async () => {
  killAllSessions()
  if (handle) { await handle.close(); handle = null }
  resetSessions()
  for (const k of ['JC_DB', 'JC_SEED_JSON', 'JC_PANEL_DATA', 'JC_COMMANDS_JSON', 'JC_REGISTRY_PATH']) delete process.env[k]
  rmSync(dir, { recursive: true, force: true })
})

async function start(): Promise<ServeHandle> {
  handle = startPanelServer({ port: 0, open: false, isolated: false })
  await handle.ready
  return handle
}

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${handle!.port}${path}`, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} }
}

/** Windows cmd.exe 下必须用正斜杠 + 双引号包住 node.exe（JSON.stringify 会把反斜杠转义成 \\，cmd 不认）。 */
const NODE = `"${process.execPath.replace(/\\/g, '/')}"`

interface RunSnapshot { id: string; status: string; exit: number | null; pids: number[]; elapsedMs: number }

/** 按 since 增量轮询直到终态，返回拼起来的文本与终态快照。 */
async function pollToEnd(id: string, onPoll?: (state: RunSnapshot, text: string) => void) {
  let since = 0
  const all: string[] = []
  let state: RunSnapshot | null = null
  for (let i = 0; i < 80; i++) {
    const d = await api('GET', `/api/commands/runs/${id}?since=${since}`)
    for (const l of d.json.lines as Array<{ text: string }>) all.push(l.text)
    if ((d.json.lines as unknown[]).length) since = d.json.nextSeq as number
    state = d.json.run as RunSnapshot
    onPoll?.(state, all.join('\n'))
    if (state.status !== 'running') return { state, text: all.join('\n') }
    await new Promise(r => setTimeout(r, 60))
  }
  throw new Error('会话未在预期时间内结束: ' + id)
}

describe('终端会话 HTTP 面（#23）', () => {
  it('POST session:true 即启即回；运行中即可读到逐行输出，终态带 exit/elapsed', async () => {
    const h = await start()
    await api('POST', '/api/commands', {
      space: 'rt', name: 'pulse',
      target: `${NODE} -e "console.log('PULSE-1'); setTimeout(() => { console.log('PULSE-2'); process.exit(0) }, 900)"`,
      timeoutMs: 10000,
    })
    const t0 = Date.now()
    const started = await api('POST', '/api/commands/run', { space: 'rt', name: 'pulse', session: true })
    expect(started.status).toBe(200)
    const run = started.json.result as { run?: RunSnapshot & { commandLine: string } }
    expect(run.run?.id).toBeTruthy()
    expect(Date.now() - t0).toBeLessThan(2000) // 即启即回，不等命令跑完

    // 运行中（命令至少 900ms）就能读到第一行，且终态尚未到达
    let sawFirstWhileRunning = false
    const { state, text } = await pollToEnd(run.run!.id, (s, acc) => {
      if (s.status === 'running' && acc.includes('PULSE-1')) sawFirstWhileRunning = true
    })
    expect(sawFirstWhileRunning).toBe(true)
    expect(text).toContain('PULSE-1')
    expect(text).toContain('PULSE-2')
    expect(state.status).toBe('finished')
    expect(state.exit).toBe(0)
    expect(state.elapsedMs).toBeGreaterThanOrEqual(0)
    void h
  }, 30000)

  it('两条会话并行、PID 独立、输出不串台；杀一条另一条继续正常跑完', async () => {
    const h = await start()
    await api('POST', '/api/commands', {
      space: 'rt', name: 'long-a',
      target: `${NODE} -e "console.log('ONLY-A-1'); setTimeout(() => { console.log('ONLY-A-2'); process.exit(0) }, 1500)"`,
      timeoutMs: 10000,
    })
    await api('POST', '/api/commands', {
      space: 'rt', name: 'long-b',
      target: `${NODE} -e "console.log('ONLY-B-1'); setTimeout(() => { console.log('ONLY-B-2'); process.exit(0) }, 900)"`,
      timeoutMs: 10000,
    })
    const a = ((await api('POST', '/api/commands/run', { space: 'rt', name: 'long-a', session: true })).json.result as { run: RunSnapshot }).run
    const b = ((await api('POST', '/api/commands/run', { space: 'rt', name: 'long-b', session: true })).json.result as { run: RunSnapshot }).run
    expect(a.id).not.toBe(b.id)
    expect(a.pids.length).toBeGreaterThan(0)
    expect(b.pids.length).toBeGreaterThan(0)
    expect(a.pids[0]).not.toBe(b.pids[0])

    // 终止 A，B 继续
    const killed = await api('POST', `/api/commands/runs/${a.id}/kill`)
    expect(killed.status).toBe(200)
    expect((killed.json.run as { id: string }).id).toBe(a.id)

    const { state, text } = await pollToEnd(b.id)
    expect(text).toContain('ONLY-B-1')
    expect(text).toContain('ONLY-B-2')
    expect(text).not.toContain('ONLY-A-')
    expect(state.status).toBe('finished')
    expect(state.exit).toBe(0)
    void h
  }, 30000)

  it('旧契约不破：POST /api/commands/run 不带 session 仍一次性回传 stdout/exit', async () => {
    await start()
    await api('POST', '/api/commands', { space: 'rt', name: 'legacy', target: `${NODE} -e "console.log('LEGACY-OK')"` })
    const r = await api('POST', '/api/commands/run', { space: 'rt', name: 'legacy' })
    expect(r.status).toBe(200)
    const result = r.json.result as { stdout: string; exit: number }
    expect(result.stdout.trim()).toBe('LEGACY-OK')
    expect(result.exit).toBe(0)
  }, 30000)

  it('combo 会话沿 orchestrateSteps：串行 + fail_policy=stop 跳过后续步且带 [标签] 前缀', async () => {
    await start()
    await api('POST', '/api/commands', {
      space: 'rt', name: 'combo-stop', type: 'combo', strategy: 'serial', failPolicy: 'stop',
      target: `${NODE} -e "console.log('STEP-1'); process.exit(1)" && ${NODE} -e "console.log('STEP-2')"`,
      timeoutMs: 10000,
    })
    const run = ((await api('POST', '/api/commands/run', { space: 'rt', name: 'combo-stop', session: true })).json.result as { run: RunSnapshot }).run
    const { state, text } = await pollToEnd(run.id)
    expect(text).toContain('[combo-stop#1] STEP-1')
    expect(text).not.toContain('STEP-2')
    expect(state.status).toBe('finished')
    expect(state.exit).not.toBe(0)
  }, 30000)
})
