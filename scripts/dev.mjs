// scripts/dev.mjs — `pnpm start` 一键开发环境：vite 前端 + 后端 serve，一个 Ctrl+C 一起退。
//
// 照 nx-kv/scripts/dev.mjs 的关键决策：
//   1. 直接 spawn node 二进制（不经 npm.cmd，避开 Windows cmd.exe 参数重排）
//   2. 后端端口先谈定再起进程，vite 代理目标与 serve 实际监听端口同源
//   3. 端口被占时先探测 /api/bootstrap：是本项目的面板就复用，否则顺延
//   4. --host 127.0.0.1 + --strictPort，避免 Node 监听 [::1] 导致连不上
//   5. 任意子进程退出 / 信号都转发关闭另一个
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolveRoot()
const NODE = process.execPath
const VITE_DEV = join(ROOT, 'scripts', 'vite-dev.mjs')
const SERVE_DEV = join(ROOT, 'scripts', 'serve-dev.mjs')
const SERVE_ENTRY = join(ROOT, 'dist', 'runtime', 'serve-entry.js')

const DESIRED_BACKEND_PORT = Number(process.env.JC_SERVE_PORT) || 7878
const VITE_PORT = Number(process.env.JC_VITE_PORT) || 5182
const NO_OPEN = ['1', 'true', 'yes', 'on'].includes(String(process.env.NX_SERVE_NO_OPEN || '').toLowerCase())

function resolveRoot() {
  const dir = dirname(fileURLToPath(import.meta.url))
  return dir.endsWith('scripts') ? dirname(dir) : dir
}

const children = []
let shuttingDown = false

function start(name, args, env = {}) {
  const child = spawn(NODE, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell: false,
  })
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    console.error(`\n[start] ${name} 退出（code=${code}${signal ? ', signal=' + signal : ''}），一并关闭另一个。`)
    shutdown(code ?? 1)
  })
  children.push({ name, child })
  return child
}

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  // Windows 上 SIGTERM 被 Node 模拟成 TerminateProcess(15)，绕不过子进程的优雅关闭；
  // 直接 SIGKILL 并给一个有界等待窗口，超时再强制退出。
  const sig = process.platform === 'win32' ? 'SIGKILL' : 'SIGTERM'
  for (const { child } of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill(sig)
  }
  if (children.length === 0) {
    process.exit(code)
    return
  }
  let done = false
  const finish = () => {
    if (done) return
    done = true
    clearTimeout(timer)
    process.exit(code)
  }
  const timer = setTimeout(finish, 1500)
  Promise.all(children.map(({ child }) =>
    child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise(r => child.once('exit', r)),
  )).then(finish)
}

// 信号监听必须在任何 await 之前挂好：启动阶段 Ctrl+C 也要带走已经 spawn 的子进程。
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => shutdown(0))
// 非 TTY 下 stdin 会立刻 EOF，不能据此退出；只有真正的终端断开才收尾。
if (process.stdin.isTTY) process.stdin.on('close', () => shutdown(0))

function portBusy(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', e => {
      if (e.code === 'EADDRINUSE') resolve(true)
      else reject(new Error(`探测端口 ${port} 失败: ${e.message}`))
    })
    srv.once('listening', () => srv.close(() => resolve(false)))
    srv.listen(port, '127.0.0.1')
  })
}

async function findFreePort(start) {
  for (let p = start; p <= start + 50; p++) {
    if (p !== VITE_PORT && !(await portBusy(p))) return p
  }
  throw new Error(`找不到空闲端口（从 ${start} 起连续 50 个被占）`)
}

function waitForPort(port, { tries = 60, gapMs = 250 } = {}) {
  return (async () => {
    for (let i = 0; i < tries; i++) {
      const ok = await new Promise(resolve => {
        const sock = net.connect({ host: '127.0.0.1', port })
        let done = false
        const finish = v => {
          if (done) return
          done = true
          clearTimeout(timer)
          sock.destroy()
          resolve(v)
        }
        const timer = setTimeout(() => finish(false), 400)
        sock.once('connect', () => finish(true))
        sock.once('error', () => finish(false))
      })
      if (ok) return true
      await new Promise(r => setTimeout(r, gapMs))
    }
    return false
  })()
}

// probePanel 的两种口径：
//   - prelaunch：端口已被占，快速判断是不是自己（超时 500ms × 3，避免 hung 服务拖慢启动 17s）
//   - poststart：刚 spawn 的 serve 可能还没 listen 完（超时 1500ms × 10）
async function probePanel(port, { timeoutMs = 1500, tries = 10 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      let res
      try {
        res = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }
      // 明确不是面板（非 200）直接判定，不再重试。
      if (!res.ok) return null
      let body
      try {
        body = await res.json()
      } catch {
        return null
      }
      const app = (body && body.data && body.data.app) || (body && body.app) || null
      if (app) return app
      // 拿到了 JSON 但没有 jc 认领签名 → 是别的服务，不用重试。
      return null
    } catch {
      // ECONNREFUSED（刚 spawn）或请求超时，继续重试
    }
    await new Promise(r => setTimeout(r, 200))
  }
  return null
}

function openBrowser(url) {
  try {
    const plat = process.platform
    const args = plat === 'win32' ? ['/c', 'start', '', url] : [url]
    const cmd = plat === 'win32' ? 'cmd' : plat === 'darwin' ? 'open' : 'xdg-open'
    spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref()
  } catch { /* 地址已打印到终端 */ }
}

// 端口被占时把占用的 pid 报出来：多半是上次没退干净的孤儿进程。
function pidOnPort(port) {
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf-8' })
    for (const line of out.split('\n')) {
      if (!line.includes(`:${port}`) || !line.includes('LISTENING')) continue
      const m = line.trim().split(/\s+/).pop()
      if (m && /^\d+$/.test(m)) return m
    }
  } catch {
    /* netstat 不可用就算了 */
  }
  return null
}

function busyHint(port, kind) {
  const pid = pidOnPort(port)
  const kill = pid ? `\n      若确认是残留进程: taskkill /PID ${pid} /F` : ''
  return `[start] ${kind}端口 ${port} 被占用，已中止。\n      换个端口: JC_VITE_PORT=${port + 100} pnpm start${kill}`
}

try {
  if (!existsSync(VITE_DEV)) {
    console.error(`[start] 缺少 ${VITE_DEV}\n先跑 pnpm install。`)
    process.exit(1)
  }
  // 首次运行（或 dist 被清掉）自动构建；已构建过时跳过，避免清理 dist 掀翻正在跑的 serve。
  if (!existsSync(SERVE_ENTRY)) {
    const built = spawn(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['run', 'build:dist'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    const code = await new Promise(r => built.once('exit', r))
    if (code !== 0) process.exit(code ?? 1)
  }
  if (!existsSync(SERVE_ENTRY)) {
    console.error('[start] 构建后仍缺少 dist/runtime/serve-entry.js —— 先手动跑 pnpm run build:dist')
    process.exit(1)
  }
  if (await portBusy(VITE_PORT)) {
    console.error(busyHint(VITE_PORT, '前端'))
    process.exit(1)
  }

  let BACKEND_PORT = DESIRED_BACKEND_PORT
  let reuseBackend = false
  let backendOccupied = false

  if (await portBusy(DESIRED_BACKEND_PORT)) {
    backendOccupied = true
    const app = await probePanel(DESIRED_BACKEND_PORT, { timeoutMs: 500, tries: 3 })
    if (app && app.name === 'jc') {
      console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 上已是本项目的面板，直接复用。`)
      reuseBackend = true
    } else {
      BACKEND_PORT = await findFreePort(DESIRED_BACKEND_PORT + 1)
      console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 被占用（占用者: ${app ? app.name : '未知服务'}），改用 ${BACKEND_PORT}。`)
    }
  }

  const env = {
    JC_SERVE_PORT: String(BACKEND_PORT),
    JC_VITE_PORT: String(VITE_PORT),
    // 子进程看门狗用：本进程被强杀时，子进程据此自杀（不留孤儿占端口）。
    JC_DEV_PARENT_PID: String(process.pid),
  }
  // 先起后端并等它就绪，再起 vite —— 避免前端已开、代理打到还没 listen 的后端（会报 ECONNREFUSED）。
  // 目标端口已被复用时，确认它确实在应答再继续。
  if (!reuseBackend) {
    // 隔离 store：dev 默认落在 <pkgRoot>/.tool/jc.db，不碰用户真实库 ~/.jc/jc.db。
    start('serve', [SERVE_DEV], {
      ...env,
      JC_DB: process.env.JC_DB || join(ROOT, '.tool', 'jc.db'),
    })
  }
  const backendReady = await waitForPort(BACKEND_PORT)
  if (!backendReady) {
    console.error(`[start] 后端没能监听端口 ${BACKEND_PORT}，检查上面的报错。`)
    shutdown(1)
  } else {
    const app = await probePanel(BACKEND_PORT)
    if (!app || app.name !== 'jc') {
      console.error(`[start] 端口 ${BACKEND_PORT} 上的服务不是本项目的面板（app=${app ? app.name : '未知'}），已中止以免连错后端。`)
      shutdown(1)
    }
  }

  // --bypass-lock：Vite 8 的 command-lock 会拒绝同项目第二个 dev 进程；
  // 本启动器已用 portBusy(VITE_PORT) 保证端口唯一，后端顺延时必须允许起第二个前端。
  start('vite', [VITE_DEV, '--host', '127.0.0.1', '--strictPort', '--bypass-lock', '--port', String(VITE_PORT)], env)
  const ready = await waitForPort(VITE_PORT)
  if (!ready) {
    console.error(`[start] vite 没起来（端口 ${VITE_PORT}），检查上面的报错。`)
    shutdown(1)
  } else {
    console.log(`\n[start] 前端 http://127.0.0.1:${VITE_PORT}  →  后端 http://127.0.0.1:${BACKEND_PORT}\n`)
  }

  if (backendOccupied && !NO_OPEN) openBrowser(`http://127.0.0.1:${VITE_PORT}`)
} catch (e) {
  console.error(`[start] ${e instanceof Error ? e.message : String(e)}`)
  shutdown(1)
}
