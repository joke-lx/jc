// scripts/panel-server.mjs
// jc 面板本地服务：静态资源 + 命令 CRUD/启动 + 评论反馈派生。
// 所有演示数据落在 .tool/panel-commands.json，不碰主人真实注册表与队列。
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const WEB = join(ROOT, 'web')
const TOOL = join(ROOT, '.tool')
const DATA_FILE = process.env.JC_PANEL_DATA || join(TOOL, 'panel-commands.json')
const SEED_FILE = join(WEB, 'data', 'commands.seed.json')
const NX_KV_BIN = process.env.NX_KV_BIN || 'D:/DevProjects/my/github/nx-kv/bin/kv.mjs'
const TASK_ID = process.env.JC_PANEL_TASK_ID || '1'
const TASK_KEY = 'ee056326ffb31c91'

// --port <n> 覆盖默认 7891
const portArg = process.argv.indexOf('--port')
const PORT = portArg >= 0 ? Number(process.argv[portArg + 1]) || 7891 : 7891

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
}

function loadCommands() {
  if (!existsSync(DATA_FILE)) {
    mkdirSync(TOOL, { recursive: true })
    const seed = JSON.parse(readFileSync(SEED_FILE, 'utf-8'))
    writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8')
    return seed.items
  }
  return JSON.parse(readFileSync(DATA_FILE, 'utf-8')).items
}

function saveCommands(items) {
  mkdirSync(TOOL, { recursive: true })
  writeFileSync(DATA_FILE, JSON.stringify({ version: 3, items }, null, 2), 'utf-8')
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  if (typeof body === 'string' || Buffer.isBuffer(body)) res.end(body)
  else res.end(JSON.stringify(body))
}

async function bodyOf(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks).toString('utf-8')
  return raw ? JSON.parse(raw) : {}
}

// 启动一条命令：spawn + shell:true，捕获输出回显到面板；超时保护避免挂死。
function runCommand(item, timeoutMs = 4000) {
  return new Promise((resolveP) => {
    const t0 = Date.now()
    const child = spawn(item.target, [], {
      shell: true,
      windowsHide: true,
      cwd: item.cwd || ROOT,
      env: { ...process.env, ...(item.env || {}) },
    })
    let stdout = ''
    let stderr = ''
    let done = false
    const finish = (status, error) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolveP({
        alias: item.alias,
        exit: status,
        error: error || '',
        stdout: stdout.trim().slice(-4000),
        stderr: stderr.trim().slice(-2000),
        elapsedMs: Date.now() - t0,
      })
    }
    child.stdout?.on('data', (d) => { stdout += d.toString() })
    child.stderr?.on('data', (d) => { stderr += d.toString() })
    child.on('error', (e) => finish(null, e.message))
    child.on('close', (code) => finish(code))
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish(null, `超时 ${timeoutMs}ms 已终止`)
    }, timeoutMs)
  })
}

// 派生下一轮任务：继承 NX_KV_LOCALTASK_STORE 环境变量（隔离验证时由探针注入）。
function deriveFeedback(text) {
  const r = spawnSync(process.execPath, [
    NX_KV_BIN, 'localtask', 'feedback',
    '--id', TASK_ID, '--key', taskKey(), '--feedback', text,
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

// 解析当前仓库的主题 key（nx-kv 用 sha1('|' + cwd.toLowerCase()).slice(0,16) 作为队列身份）。
// 显式 key 优先；未提供时按 ROOT 推导，避免硬编码一把密钥且保证面板能提交反馈。
function taskKey() {
  if (process.env.JC_PANEL_TASK_KEY) return process.env.JC_PANEL_TASK_KEY
  if (process.env.NX_KV_LOCALTASK_STORE) {
    return createHash('sha1').update('|' + ROOT.toLowerCase(), 'utf8').digest('hex').slice(0, 16)
  }
  return TASK_KEY
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
  const path = url.pathname
  try {
    // ---- API ----
    if (path === '/api/commands' && req.method === 'GET') {
      return send(res, 200, { items: loadCommands() })
    }
    if (path === '/api/commands' && req.method === 'POST') {
      const items = loadCommands()
      const incoming = await bodyOf(req)
      const list = Array.isArray(incoming.items) ? incoming.items : [incoming]
      const added = []
      for (const raw of list) {
        const alias = String(raw.alias || '').trim().toLowerCase()
        if (!alias) continue
        if (items.some(i => i.alias === alias)) continue
        items.push({
          alias,
          space: String(raw.space || 'dev').trim().toLowerCase() || 'dev',
          desc: String(raw.desc || ''),
          tags: Array.isArray(raw.tags) ? raw.tags : [],
          type: raw.type || 'exe',
          strategy: raw.strategy || 'serial',
          failPolicy: raw.failPolicy || 'stop',
          target: String(raw.target || ''),
          cwd: String(raw.cwd || ''),
        })
        added.push(alias)
      }
      saveCommands(items)
      return send(res, 200, { ok: true, added, items })
    }
    if (path === '/api/commands' && req.method === 'PUT') {
      const items = loadCommands()
      const patch = await bodyOf(req)
      const alias = String(patch.alias || '').trim().toLowerCase()
      const idx = items.findIndex(i => i.alias === alias)
      if (idx < 0) return send(res, 404, { ok: false, error: `未找到 ${alias}` })
      const allowed = ['desc', 'tags', 'type', 'strategy', 'failPolicy', 'target', 'cwd']
      for (const k of allowed) if (k in patch) items[idx][k] = patch[k]
      // space 与 add/batch 同口径归一化，保证每行复制串恒为纯命令 jc <space> <cmd>
      if ('space' in patch) {
        items[idx].space = String(patch.space || 'dev').trim().toLowerCase() || 'dev'
      }
      saveCommands(items)
      return send(res, 200, { ok: true, item: items[idx], items })
    }
    if (path === '/api/commands' && req.method === 'DELETE') {
      const aliases = url.searchParams.getAll('alias')
      const items = loadCommands()
      const before = items.length
      const keep = items.filter(i => !aliases.includes(i.alias))
      saveCommands(keep)
      return send(res, 200, { ok: true, removed: before - keep.length, items: keep })
    }
    if (path === '/api/commands/batch' && req.method === 'POST') {
      const body = await bodyOf(req)
      const items = loadCommands()
      if (body.op === 'delete') {
        const set = new Set(body.aliases || [])
        const before = items.length
        const keep = items.filter(i => !set.has(i.alias))
        saveCommands(keep)
        return send(res, 200, { ok: true, removed: before - keep.length, items: keep })
      }
      if (body.op === 'add') {
        const added = []
        for (const raw of body.items || []) {
          const alias = String(raw.alias || '').trim().toLowerCase()
          if (!alias || items.some(i => i.alias === alias)) continue
          items.push({
            alias,
            space: String(raw.space || 'dev').trim().toLowerCase() || 'dev',
            desc: String(raw.desc || ''),
            tags: Array.isArray(raw.tags) ? raw.tags : [],
            type: raw.type || 'exe',
            strategy: raw.strategy || 'serial',
            failPolicy: raw.failPolicy || 'stop',
            target: String(raw.target || ''),
            cwd: String(raw.cwd || ''),
          })
          added.push(alias)
        }
        saveCommands(items)
        return send(res, 200, { ok: true, added, items })
      }
      return send(res, 400, { ok: false, error: '未知批量操作' })
    }
    if (path === '/api/commands/run' && req.method === 'POST') {
      const body = await bodyOf(req)
      const item = loadCommands().find(i => i.alias === body.alias)
      if (!item) return send(res, 404, { ok: false, error: `未找到 ${body.alias}` })
      return send(res, 200, { ok: true, result: await runCommand(item) })
    }
    if (path === '/api/feedback' && req.method === 'POST') {
      const body = await bodyOf(req)
      const text = String(body.feedback || '').trim()
      if (!text) return send(res, 400, { ok: false, error: '反馈内容不能为空' })
      const r = deriveFeedback(text)
      return send(res, r.ok ? 200 : 500, r)
    }
    if (path === '/api/health') return send(res, 200, { ok: true, port: PORT })

    // ---- 方案文档只读（限定 docs/ 顶层 *.md，面板方案区「来源」链接的目标）----
    if (path.startsWith('/docs/') && req.method === 'GET') {
      const rel = path.replace(/^\/docs\//, '')
      if (!/^[\w.-]+\.md$/.test(rel)) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8')
      const file = join(ROOT, 'docs', rel)
      if (!existsSync(file)) return send(res, 404, 'not found', 'text/plain; charset=utf-8')
      return send(res, 200, readFileSync(file), 'text/plain; charset=utf-8')
    }

    // ---- 静态文件 ----
    const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '')
    if (rel === 'favicon.ico') return send(res, 204, '')
    const file = resolve(WEB, rel)
    if (!file.startsWith(WEB)) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8')
    if (!existsSync(file)) return send(res, 404, 'not found', 'text/plain; charset=utf-8')
    return send(res, 200, readFileSync(file), MIME[extname(file)] || 'application/octet-stream')
  } catch (e) {
    return send(res, 500, { ok: false, error: (e && e.message) || String(e) })
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[jc panel] http://127.0.0.1:${PORT}  (data: ${DATA_FILE})`)
})
