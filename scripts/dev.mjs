// scripts/dev.mjs — `pnpm start` 一键开发环境：vite 前端 + 后端 serve，一个 Ctrl+C 一起退。
//
// 照 nx-kv/scripts/dev.mjs 的关键决策：
//   1. 直接 spawn node 二进制（不经 npm.cmd，避开 Windows cmd.exe 参数重排）
//   2. 后端端口先谈定再起进程，vite 代理目标与 serve 实际监听端口同源
//   3. 端口被占时先探测 /api/bootstrap：是本项目的面板就复用，否则顺延
//   4. --host 127.0.0.1 + --strictPort，避免 Node 监听 [::1] 导致连不上
//   5. 任意子进程退出 / 信号都转发关闭另一个
//
// #16 的增量：**保证启动起来的服务跑的就是当前源码**。
//   - 过期判定从「mtime 比对」换成「源码内容指纹比对」（scripts/build-stamp.mjs）；
//     mtime 会被 git checkout / 保留时间戳的拷贝骗过，内容哈希不会。
//   - 端口上已有面板时**先比对指纹**：指纹一致且确实是本 dev 启动器起的实例才复用；
//     指纹不一致（旧代码）绝不复用——旧进程内存里还是老代码，重建 dist 它也不会重新加载。
//   - 构建失败 / 指纹对不上 → 失败即报错，绝不静默跑旧产物。
//
// #17 的增量：fail-loud 只是「不跑旧代码」，但旧面板还活着 —— 主人再跑一次 start 依旧
//   看到旧面板，反馈「仍然不是最新的」。本轮把它推进到「start 之后跑着的就是最新代码」：
//   - **本工作区自己的旧构建 dev 实例**（store = 本工作区 .tool/jc.db 且指纹不符）→
//     自动停掉并替换为最新构建（严格限定：认领签名 store 与本工作区 dev store 相同才动手，
//     绝不碰别处面板 / 正式安装实例 / 用户真实库）；旧 dev 启动器检测到 serve 子进程退出
//     会连带关掉自己的 vite，所以替换要等前后端两个端口都释放。
//   - 修复 probePanel 丢 store 的 bug：/api/bootstrap 的 data = { app, store }，store 是
//     data 的兄弟字段；旧实现只返回 data.app，app.store 恒为 undefined，isOwnDevStore
//     永远不命中，归属判定实际只靠 reused 标记在撑。
//
// 子进程看门狗（与主人的 a1b5246 合流）：本启动器被强杀（任务管理器 / TaskStop / SIGKILL）
//   时 Windows 不会连带杀子进程 —— 残留的 serve 会占着后端端口并锁着 .tool/jc.db，
//   残留的 vite 会占着前端端口，下一次 pnpm start 直接报「端口被占用」。
//   解法：把父进程 pid 通过 JC_DEV_PARENT_PID 传给子进程，由 scripts/dev-parent-watch.mjs
//   统一轮询；父进程没了 → serve 子进程收尾退出、vite 包装脚本带走 vite。
//   本文件只做两件事：注入 JC_DEV_PARENT_PID、关停时按进程树杀（win32 taskkill /T），
//   看门狗本身只有 dev-parent-watch.mjs 一份实现。
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hashSourceTree, readBuildStamp } from './build-stamp.mjs'

const ROOT = resolveRoot()
const NODE = process.execPath
const VITE_BIN = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
/** 前端包装脚本：转发信号 + 父进程看门狗（父进程没了就带走 vite，不留孤儿占端口）。 */
const VITE_DEV = join(ROOT, 'scripts', 'vite-dev.mjs')
const SERVE_DEV = join(ROOT, 'scripts', 'serve-dev.mjs')
const SERVE_ENTRY = join(ROOT, 'dist', 'runtime', 'serve-entry.js')

const DESIRED_BACKEND_PORT = Number(process.env.JC_SERVE_PORT) || 7878
const VITE_PORT = Number(process.env.JC_VITE_PORT) || 5182
const NO_OPEN = ['1', 'true', 'yes', 'on'].includes(String(process.env.NX_SERVE_NO_OPEN || '').toLowerCase())
/** dev 实例的库路径（隔离 store，不碰用户真实库 ~/.jc/jc.db）。 */
const DEV_STORE = resolve(process.env.JC_DB || join(ROOT, '.tool', 'jc.db'))
/** 标记本面板是否由 dev 启动器拉起（见下方 app.reused 检测）。 */
const REUSE_MARK = '__JC_DEV_REUSE__1'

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
  //
  // win32 用 killTree（taskkill /F /T）而不是 child.kill：前端是「包装脚本 -> vite」两层，
  // 只杀包装脚本会把 vite 留成孤儿继续占着前端端口（自动替换场景里新实例等不到端口释放）。
  // POSIX 仍走 SIGTERM：包装脚本会把信号转发给 vite，子进程能优雅收尾。
  const sig = process.platform === 'win32' ? 'SIGKILL' : 'SIGTERM'
  for (const { child } of children) {
    if (child.exitCode !== null || child.signalCode !== null) continue
    if (process.platform === 'win32') killTree(child.pid)
    else child.kill(sig)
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
      if (app) {
        // #17：store 是 data 的兄弟字段（data = { app, store }），不是 app 的属性 ——
        // 旧实现把 store 丢了，isOwnDevStore(app.store) 永远不命中。这里补齐。
        const store = (body.data && body.data.store) || (body && body.store) || ''
        return { ...app, store }
      }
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

// 端口上的面板是不是「本工作区起的那个旧 dev 实例」：认领签名里带 store（DB 路径），
// dev 实例的 store 落在 <包根>/.tool/jc.db（隔离库）。#17 起 store 由 probePanel 补齐
// （data.store 与 data.app 是兄弟字段），据此区分三种旧代码占用者：
//   - 同 store（本工作区旧构建实例）→ 自动停掉并替换；
//   - dev 实例但 store 不同（别的工作区）→ 中止，提示去那边停；
//   - 其余（正式安装 / 用户库面板）→ 顺延端口另起。
// 复用仍仅限「指纹一致 + 显式 JC_DEV_REUSE=1 + app.reused 为真」。
const ALLOW_REUSE = ['1', 'true', 'yes', 'on'].includes(String(process.env.JC_DEV_REUSE || '').toLowerCase())

function isOwnDevStore(store) {
  if (!store) return false
  const a = resolve(store)
  const b = DEV_STORE
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

// 端口上的 Windows PID（给用户一个可操作的提示用；查不到就算了）。
function pidOnPort(port) {
  try {
    const out = execFileSync('netstat', ['-ano'], { encoding: 'utf-8', windowsHide: true })
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^\\s*TCP\\s+127\\.0\\.0\\.1:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)\\s*$`, 'i'))
      if (m) return m[1]
    }
  } catch { /* 查不到就算了 */ }
  return ''
}

// #17：结束一个进程树（win32 taskkill /T 连子进程；POSIX 直接 SIGKILL，父启动器的
// child-exit 监听会自行收尾）。只对「指纹不符 + 本工作区 dev store」的实例调用。
function killTree(pid) {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
    } else {
      process.kill(Number(pid), 'SIGKILL')
    }
    return true
  } catch { return false }
}

// #17：等端口释放（自动替换后等旧实例退场；超时返回 false）。
function waitPortFree(port, { timeoutMs = 10000, gapMs = 250 } = {}) {
  return (async () => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (!(await portBusy(port))) return true
      await new Promise(r => setTimeout(r, gapMs))
    }
    return false
  })()
}

// #16：过期判定 = 「当前源码指纹」与「构建产物指纹」是否一致。
// 指纹是 src/ 的内容哈希（scripts/build-stamp.mjs）：改内容必变、checkout/拷文件不会骗人。
// 旧版按 mtime 比对，且复用端口上的旧面板 —— 于是「改完源码再 pnpm start」起来的还是旧后端。
function currentSourceStamp() {
  return hashSourceTree(ROOT)
}

function distStamp() {
  return readBuildStamp(ROOT)
}

// 重建产物；失败返回非零退出码（失败即报错，不静默跑旧产物）。
async function rebuild() {
  const built = spawn(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['run', 'build:dist'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  const code = await new Promise(r => built.once('exit', r))
  return code ?? 1
}

try {
  if (!existsSync(VITE_BIN)) {
    console.error(`[start] 未找到 vite：${VITE_BIN}\n先跑 pnpm install。`)
    process.exit(1)
  }
  if (!existsSync(VITE_DEV)) {
    console.error(`[start] 缺少前端包装脚本：${VITE_DEV}\n仓库不完整，请重新拉取后重试。`)
    process.exit(1)
  }
  const sourceStamp = currentSourceStamp()
  console.log(`[start] 当前源码指纹：${sourceStamp}`)

  // 前端端口占用先记下、不立刻中止：若后端端口上是本工作区的旧构建实例（#17 自动替换
  // 场景），占着前端端口的往往正是那个旧会话的 vite —— 会被替换流程连带释放。
  const viteBusyAtEntry = await portBusy(VITE_PORT)

  let BACKEND_PORT = DESIRED_BACKEND_PORT
  let reuseBackend = false
  let backendOccupied = false
  let replacedOwnStale = false

  // 端口占用先判定：这里决定了「替换 / 复用 / 顺延 / 中止」，必须在重建之前做完——
  // 重建会清空 dist，不该对一个即将被判定为旧代码的进程做这种操作。
  if (await portBusy(DESIRED_BACKEND_PORT)) {
    backendOccupied = true
    const app = await probePanel(DESIRED_BACKEND_PORT, { timeoutMs: 500, tries: 3 })
    if (app && app.name === 'jc') {
      const running = app.build || ''
      // 先判定「旧代码」：旧进程内存里还是老代码，重建产物它也不会重新加载 → 绝不复用。
      if (!running || running !== sourceStamp) {
        if (isOwnDevStore(app.store)) {
          // #17：本工作区自己的旧构建 dev 实例（store 与本工作区 dev store 相同）→
          // 自动停掉并替换为最新构建。范围铁律：只对「同 store + 指纹不符」动手，
          // 别处面板 / 正式安装实例 / 用户真实库一个不碰。
          const pid = pidOnPort(DESIRED_BACKEND_PORT)
          if (!pid) {
            console.error(
              `[start] 后端端口 ${DESIRED_BACKEND_PORT} 上跑着**旧代码**的本项目开发后端` +
              `（build=${running || '未知'} ≠ 当前源码 ${sourceStamp}），但查不到监听进程的 PID。\n` +
              `      拒绝复用也不盲杀：请手动确认后停掉那个会话再跑 pnpm start；\n` +
              `      或换个端口: JC_SERVE_PORT=${DESIRED_BACKEND_PORT + 1} pnpm start`,
            )
            process.exit(1)
          }
          console.log(
            `[start] 后端端口 ${DESIRED_BACKEND_PORT} 上是**本工作区**旧构建的 dev 实例` +
            `（pid ${pid}，build=${running || '未知'} ≠ 当前源码 ${sourceStamp}）—— 自动停掉并替换为最新构建…`,
          )
          if (!killTree(pid)) {
            console.error(`[start] 停掉旧实例（pid ${pid}）失败。手动执行: taskkill /F /T /PID ${pid} 后重跑 pnpm start。`)
            process.exit(1)
          }
          if (!(await waitPortFree(DESIRED_BACKEND_PORT))) {
            console.error(`[start] 旧实例已发停机信号，但端口 ${DESIRED_BACKEND_PORT} 10s 内未释放 —— 已中止，稍后重跑 pnpm start。`)
            process.exit(1)
          }
          // 旧 dev 启动器检测到 serve 子进程退出会连带关掉自己的 vite；等前端端口也释放。
          if (await portBusy(VITE_PORT)) {
            if (!(await waitPortFree(VITE_PORT, { timeoutMs: 8000 }))) {
              console.error(`[start] 旧 dev 会话的后端已停，但前端端口 ${VITE_PORT} 仍被占用（可能是无关进程），已中止。\n      换个端口: JC_VITE_PORT=${VITE_PORT + 100} pnpm start`)
              process.exit(1)
            }
          }
          replacedOwnStale = true
          console.log('[start] 旧实例已停、端口已释放，继续以最新构建启动。')
        } else if (app.reused) {
          // dev 实例但 store 不是本工作区：另一个工作区 / 克隆起的 dev 会话，不能替它做主。
          const pid = pidOnPort(DESIRED_BACKEND_PORT)
          console.error(
            `[start] 后端端口 ${DESIRED_BACKEND_PORT} 上跑着**旧代码**的本项目开发后端` +
            `（build=${running || '未知'} ≠ 当前源码 ${sourceStamp}），属于另一个工作区的 dev 会话（store=${app.store || '未知'}）。\n` +
            `      不自动替换别处会话：请到那边停掉它（Ctrl+C${pid ? `，或 taskkill /F /T /PID ${pid}` : ''}）；\n` +
            `      或换个端口: JC_SERVE_PORT=${DESIRED_BACKEND_PORT + 1} pnpm start`,
          )
          process.exit(1)
        } else {
          BACKEND_PORT = await findFreePort(DESIRED_BACKEND_PORT + 1)
          console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 上是别处的旧面板（build=${running || '未知'}），不复用，改用 ${BACKEND_PORT}。`)
        }
      } else if (ALLOW_REUSE && app.reused) {
        // 指纹一致，且占用者确实是本 dev 启动器起的实例（reused 标记）→ 可以复用。
        console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 上已是当前源码（build=${running}）构建的本项目 dev 面板，直接复用。`)
        reuseBackend = true
      } else {
        // 指纹一致，但可能是别的工作区 / 主人本机的面板；不接管，顺延端口起自己的实例。
        BACKEND_PORT = await findFreePort(DESIRED_BACKEND_PORT + 1)
        console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 上已是当前源码（build=${running}）的面板，但归属未确认 → 顺延到 ${BACKEND_PORT} 另起本工作区实例（确认后可用 JC_DEV_REUSE=1 复用）。`)
      }
    } else {
      BACKEND_PORT = await findFreePort(DESIRED_BACKEND_PORT + 1)
      console.log(`[start] 后端端口 ${DESIRED_BACKEND_PORT} 被占用（占用者: ${app ? app.name : '未知服务'}），改用 ${BACKEND_PORT}。`)
    }
  }

  if (!reuseBackend) {
    // nx-kv 的口径：先构建再启动 —— 跑起来的后端一定是当前源码构建出来的。
    // 产物指纹与源码指纹不一致（源码改了 / 产物缺失 / 产物是旧版本构建的）就重建。
    const built = distStamp()
    if (!existsSync(SERVE_ENTRY) || built !== sourceStamp) {
      console.log(`[start] 构建产物${built ? `（${built}）` : '（缺失）'}与当前源码（${sourceStamp}）不一致，正在重建…`)
      const code = await rebuild()
      if (code !== 0) {
        console.error('[start] 构建失败，已中止 —— 不启动可能过期的后端。')
        process.exit(code)
      }
      const after = distStamp()
      if (after !== sourceStamp) {
        console.error(`[start] 构建产物指纹（${after || '缺失'}）与源码指纹（${sourceStamp}）仍不一致 —— 拒绝启动可能过期的后端。`)
        process.exit(1)
      }
      console.log(`[start] 已重建到指纹 ${after}。`)
    }
  }

  // 前端端口判定挪到后端判定之后：自动替换场景（replacedOwnStale）已在替换流程里
  // 等旧会话的 vite 退场；走到这里还占着前端的只剩无关进程 —— 按原口径中止。
  if (viteBusyAtEntry && !replacedOwnStale) {
    console.error(`[start] 前端端口 ${VITE_PORT} 被占用，已中止。\n      换个端口: JC_VITE_PORT=${VITE_PORT + 100} pnpm start`)
    process.exit(1)
  }

  const env = {
    JC_SERVE_PORT: String(BACKEND_PORT),
    JC_VITE_PORT: String(VITE_PORT),
    JC_DEV_REUSE_MARK: REUSE_MARK,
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
    } else if (!app.build) {
      console.error(`[start] 端口 ${BACKEND_PORT} 上的面板没有构建指纹（app.build 为空）—— 无法确认它跑的是当前源码，已中止。`)
      shutdown(1)
    } else if (app.build !== sourceStamp) {
      console.error(`[start] 端口 ${BACKEND_PORT} 上的面板指纹 ${app.build} 与当前源码 ${sourceStamp} 不一致 —— 拒绝启动跑着旧代码的后端。`)
      shutdown(1)
    } else if (!app.reused) {
      console.error(`[start] 端口 ${BACKEND_PORT} 上的面板不是本启动器起的实例（reused 标记缺失）—— 拒绝接管，已中止。`)
      shutdown(1)
    } else {
      console.log(`[start] 后端就绪（build=${app.build}，与当前源码一致）。`)
    }
  }

  // --bypass-lock：Vite 8 的 command-lock 会拒绝同项目第二个 dev 进程；
  // 本启动器已用 portBusy(VITE_PORT) 保证端口唯一，后端顺延时必须允许起第二个前端。
  // 前端经包装脚本 scripts/vite-dev.mjs 起（参数原样透传给 vite）：包装层负责转发信号，
  // 并在父进程（就是本脚本）被强杀时带走 vite —— 避免孤儿 vite 占着前端端口。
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
