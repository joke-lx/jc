// src/modules/commands/infra/exec.ts
// ExecService：spawn + 超时 + 计时（#2 §6.2）。argv 展开与执行都在这，
// service.run / serve HTTP / 面板共用；CLI 直跑路径（stdio inherit）单独走 runStreaming。
//
// #13 补齐「命令类型真的决定执行语义」：
//   - type=combo（或显式 strategy）→ target 拆成多步，按 strategy 串行/并行，
//     按 fail_policy 决定遇错停还是跑完；每步结果带 [名字#序号] 前缀汇总。
//   - type=script → 按扩展名选解释器（.ps1/.bat/.cmd/.py/.sh）。
//   - type=npx / npm → 目标没带前缀时补 npx -y / npm exec。
//   - type=alias 的解析在 service 层（要查库），这里只管展开成命令行。
import { spawn, execFileSync } from 'node:child_process'
import { extname } from 'node:path'
import type { CommandRow } from './repo.js'

export type ExecStrategy = 'serial' | 'parallel'
export type ExecFailPolicy = 'stop' | 'continue'

export interface RunResult {
  name: string
  space: string
  exit: number | null
  error: string
  stdout: string
  stderr: string
  elapsedMs: number
  /** 多步（combo）才带这个键；单步保持旧形状（不注入，避免打破既有契约） */
  steps?: StepResult[]
}

export interface StepResult {
  index: number
  label: string
  commandLine: string
  exit: number | null
  error: string
  stdout: string
  stderr: string
  elapsedMs: number
  /** 因前序失败被跳过（fail_policy=stop 且串行中断） */
  skipped: boolean
}

export interface ExecStep {
  index: number
  label: string
  commandLine: string
  cwd: string
  env: Record<string, string>
  timeoutMs: number
}

export interface ExecPlan {
  name: string
  space: string
  /** 单步时 = 该步命令行；多步时 = 各步用 ' && ' 连接的预览串 */
  commandLine: string
  cwd: string
  env: Record<string, string>
  timeoutMs: number
  steps: ExecStep[]
  strategy: ExecStrategy
  failPolicy: ExecFailPolicy
}

/** 组合命令的步骤切分：先按换行，再按顶层的 `&&`（引号内的 && 不切）。 */
export function splitComboTarget(target: string): string[] {
  const out: string[] = []
  for (const line of String(target || '').split(/\r?\n/)) {
    for (const seg of splitTopLevel(line, '&&')) {
      const s = seg.trim()
      if (s) out.push(s)
    }
  }
  return out
}

/** 按分隔符切分，跳过引号内部（' 与 " 都算）。 */
function splitTopLevel(text: string, sep: string): string[] {
  const out: string[] = []
  let buf = ''
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (quote) {
      buf += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (text.startsWith(sep, i)) {
      out.push(buf)
      buf = ''
      i += sep.length - 1
      continue
    }
    buf += ch
  }
  out.push(buf)
  return out
}

/** script 类型的解释器选择：按扩展名挑 powershell / cmd / python / bash。 */
export function scriptCommandLine(target: string): string {
  const text = String(target || '').trim()
  if (!text) return text
  // 已经写了解释器就不加前缀。
  if (/^(python|py|powershell|pwsh|bash|sh|cmd)\b/i.test(text)) return text
  const cut = text.search(/\s/)
  const file = cut === -1 ? text : text.slice(0, cut)
  const rest = cut === -1 ? '' : ` ${text.slice(cut + 1)}`
  const quoted = /\s/.test(file) ? `"${file}"` : file
  switch (extname(file).toLowerCase()) {
    case '.ps1':
      return `powershell -NoProfile -ExecutionPolicy Bypass -File ${quoted}${rest}`
    case '.bat':
    case '.cmd':
      return `${quoted}${rest}`
    case '.py':
      return `python ${quoted}${rest}`
    case '.sh':
      return `bash ${quoted}${rest}`
    default:
      return text
  }
}

/** 按命令类型展开成命令行：npx / npm 补前缀，script 选解释器，其余原样。 */
export function typedCommandLine(type: string, target: string, args: string[]): string {
  const t = String(target || '').trim()
  const extra = args.filter(Boolean)
  switch (type) {
    case 'npx': {
      const base = /^npx\b/i.test(t) ? t : `npx -y ${t}`
      return [base, ...extra].filter(Boolean).join(' ')
    }
    case 'npm': {
      const base = /^npm\b/i.test(t) ? t : `npm exec ${t}`
      return [base, ...extra].filter(Boolean).join(' ')
    }
    case 'script': {
      const base = scriptCommandLine(t)
      return [base, ...extra].filter(Boolean).join(' ')
    }
    default:
      return [t, ...extra].filter(Boolean).join(' ')
  }
}

/**
 * 是否按多步执行。
 *   - type=combo：一律多步（组合命令的定义就是多步）。
 *   - 其它类型：只有显式 parallel 且 target 真的能拆出多步时才多步
 *     （DB 里 strategy 默认是 serial，不能拿「有 strategy」当多步信号）。
 */
function isMultiStep(cmd: CommandRow): boolean {
  if ((cmd.type || '').toLowerCase() === 'combo') return true
  if ((cmd.strategy || '').toLowerCase() !== 'parallel') return false
  return splitComboTarget(cmd.target).length > 1
}

export function buildPlan(cmd: CommandRow, args: string[]): ExecPlan {
  const cwd = cmd.cwd || process.cwd()
  const env = cmd.env || {}
  const timeoutMs = cmd.timeout_ms || 60000
  const type = (cmd.type || 'exe').toLowerCase()
  const strategy: ExecStrategy = (cmd.strategy || '').toLowerCase() === 'parallel' ? 'parallel' : 'serial'
  const rawPolicy = (cmd.fail_policy || '').toLowerCase()
  const failPolicy: ExecFailPolicy =
    rawPolicy === 'stop' ? 'stop' : rawPolicy === 'continue' ? 'continue' : strategy === 'parallel' ? 'continue' : 'stop'

  if (isMultiStep(cmd)) {
    const segments = splitComboTarget(cmd.target)
    const steps: ExecStep[] = segments.map((seg, i) => ({
      index: i,
      label: `${cmd.name}#${i + 1}`,
      // 组合命令的额外参数只作用于第一步（主命令）；每步仍按类型展开（npx/script…）。
      commandLine: typedCommandLine(type, seg, i === 0 ? args : []),
      cwd,
      env,
      timeoutMs,
    }))
    return {
      name: cmd.name,
      space: cmd.namespace_id,
      commandLine: steps.map(s => s.commandLine).join(' && '),
      cwd,
      env,
      timeoutMs,
      steps,
      strategy,
      failPolicy,
    }
  }

  const commandLine = typedCommandLine(type, cmd.target, args)
  const steps: ExecStep[] = [{ index: 0, label: cmd.name, commandLine, cwd, env, timeoutMs }]
  return { name: cmd.name, space: cmd.namespace_id, commandLine, cwd, env, timeoutMs, steps, strategy, failPolicy }
}

// 捕获式执行（面板/serve 用）：stdout/stderr 尾部截断回显，超时 kill。
export function runCaptured(plan: ExecPlan, timeoutMs?: number): Promise<RunResult> {
  const t0 = Date.now()
  if (plan.steps.length <= 1) {
    const step = plan.steps[0]!
    return runStepCaptured(step, timeoutMs ?? step.timeoutMs).then(r => ({
      name: plan.name,
      space: plan.space,
      exit: r.exit,
      error: r.error,
      stdout: r.stdout,
      stderr: r.stderr,
      elapsedMs: Date.now() - t0,
    }))
  }
  return runStepsCaptured(plan, t0, timeoutMs)
}

/** 多步（combo）执行：按 strategy 串/并，按 fail_policy 决定遇错停不停，最后汇总。 */
async function runStepsCaptured(plan: ExecPlan, t0: number, timeoutMs?: number): Promise<RunResult> {
  return orchestrateSteps(plan, t0, step => runStepCaptured(step, timeoutMs ?? step.timeoutMs))
}

/**
 * 多步编排的唯一实现（#23）：捕获式与流式（exec-stream.ts runPlanStream）共用——
 * 串行/并行、fail_policy 跳过、[标签] 前缀汇总只在这里写一份，新增执行通道不再复制语义。
 * runStep 注入单步执行器（捕获 or 流式回调），其余行为完全一致。
 */
export async function orchestrateSteps(
  plan: ExecPlan,
  t0: number,
  runStep: (step: ExecStep) => Promise<StepResult>,
): Promise<RunResult> {
  const results: StepResult[] = []
  if (plan.strategy === 'parallel') {
    const settled = await Promise.all(plan.steps.map(s => runStep(s)))
    results.push(...settled)
  } else {
    for (const step of plan.steps) {
      const r = await runStep(step)
      results.push(r)
      if (r.exit !== 0 && plan.failPolicy === 'stop') {
        for (const rest of plan.steps.slice(results.length)) {
          results.push(skippedStep(rest))
        }
        break
      }
    }
  }
  const failed = results.filter(r => !r.skipped && r.exit !== 0)
  const stdout = results.map(r => `[${r.label}] ${r.stdout}`.trimEnd()).filter(Boolean).join('\n')
  const stderr = results.map(r => `[${r.label}] ${r.stderr}`.trimEnd()).filter(Boolean).join('\n')
  const error = failed.length
    ? `步骤失败: ${failed.map(f => `${f.label}(exit=${f.exit ?? 'null'})`).join(', ')}`
    : ''
  return {
    name: plan.name,
    space: plan.space,
    exit: failed.length ? failed[0]!.exit ?? 1 : 0,
    error,
    stdout,
    stderr,
    elapsedMs: Date.now() - t0,
    steps: results,
  }
}

function skippedStep(step: ExecStep): StepResult {
  return {
    index: step.index,
    label: step.label,
    commandLine: step.commandLine,
    exit: null,
    error: '已跳过（前序步骤失败，fail_policy=stop）',
    stdout: '',
    stderr: '',
    elapsedMs: 0,
    skipped: true,
  }
}

/** 存活句柄（#23）：会话注册表据此记录 PID 并强制终止；进程退出后 kill 变为空操作。 */
export interface LiveChild {
  pid: number
  kill(): void
}

/** 逐块观测回调（#23 终端面板）：不改变捕获语义，只在数据到达时同步外发。 */
export interface StepObserver {
  onSpawn?: (child: LiveChild, step: ExecStep) => void
  onStdout?: (chunk: string, step: ExecStep) => void
  onStderr?: (chunk: string, step: ExecStep) => void
}

/** 进程树终止（win32 taskkill /F /T /PID；POSIX SIGKILL）——口径同 dev 启动器的 killTree。 */
export function killTree(pid: number | undefined): void {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/F', '/T', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true })
    } else {
      process.kill(pid, 'SIGKILL')
    }
  } catch { /* 进程已退出 */ }
}

/**
 * 单步捕获执行：stdout/stderr 尾部截断回显，超时 kill。
 * 传 obs（#23 会话面）时逐块外发输出、暴露存活句柄，超时/终止走 killTree（连 shell 的子进程）；
 * 不传时与旧行为完全一致（child.kill 兜底），既有契约与测试不动。
 */
export function runStepCaptured(step: ExecStep, timeoutMs?: number, obs?: StepObserver): Promise<StepResult> {
  const t0 = Date.now()
  const limit = timeoutMs ?? step.timeoutMs
  return new Promise(resolveP => {
    const child = spawn(step.commandLine, [], {
      shell: true,
      windowsHide: true,
      cwd: step.cwd,
      env: { ...process.env, ...step.env },
    })
    let stdout = ''
    let stderr = ''
    let done = false
    const handle: LiveChild = {
      pid: child.pid ?? 0,
      kill() { if (!done) killTree(child.pid) },
    }
    const timer = setTimeout(() => {
      if (obs) handle.kill()
      else { try { child.kill() } catch { /* 进程已退出 */ } }
      finish(null, `超时 ${limit}ms 已终止`)
    }, limit)
    const finish = (exit: number | null, error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolveP({
        index: step.index,
        label: step.label,
        commandLine: step.commandLine,
        exit,
        error: error || '',
        stdout: stdout.trim().slice(-4000),
        stderr: stderr.trim().slice(-2000),
        elapsedMs: Date.now() - t0,
        skipped: false,
      })
    }
    obs?.onSpawn?.(handle, step)
    // 先外发逐块观测再累积捕获文本：obs 的缓冲与结果 promise 是按同一事件顺序收尾的，
    // 否则会话在终态返回时可能还没看到最后一块 stdout（前端轮询会丢尾行）。
    child.stdout?.on('data', (d: Buffer) => {
      const text = d.toString()
      obs?.onStdout?.(text, step)
      stdout += text
    })
    child.stderr?.on('data', (d: Buffer) => {
      const text = d.toString()
      obs?.onStderr?.(text, step)
      stderr += text
    })
    child.on('error', (e: Error) => finish(null, e.message))
    child.on('close', (code: number | null) => finish(code))
  })
}

/** 一次流式会话的运行句柄（#23）：result 走与 runCaptured 同构的收尾；kill 终止全部存活进程。 */
export interface LiveRun {
  result: Promise<RunResult>
  kill(): void
}

/**
 * 捕获 + 逐块观测执行（#23 终端面板的引擎面）：
 * 语义与 runCaptured 完全同源（单步形状、combo 串/并、fail_policy、超时），
 * 只是额外把 stdout/stderr 按到达顺序喂给 obs，并给出可终止整棵进程树的句柄。
 * HTTP 面板会话（exec-session.ts）与旧的面板捕获执行由此共用同一执行语义。
 */
export function runObserved(plan: ExecPlan, obs: StepObserver): LiveRun {
  const live = new Set<LiveChild>()
  const wrapped: StepObserver = {
    onSpawn: (c, step) => { live.add(c); obs.onSpawn?.(c, step) },
    onStdout: (chunk, step) => obs.onStdout?.(chunk, step),
    onStderr: (chunk, step) => obs.onStderr?.(chunk, step),
  }
  const t0 = Date.now()
  const runStep = (step: ExecStep) => runStepCaptured(step, undefined, wrapped)
  const result = plan.steps.length <= 1
    ? runStep(plan.steps[0]!).then(r => ({
        name: plan.name,
        space: plan.space,
        exit: r.exit,
        error: r.error,
        stdout: r.stdout,
        stderr: r.stderr,
        elapsedMs: Date.now() - t0,
      }))
    : orchestrateSteps(plan, t0, runStep)
  return { result, kill: () => { for (const c of live) c.kill() } }
}

// 流式执行（CLI 用）：stdio 直连终端，退出码透传；超时按命令行 timeout_ms 兜底 kill。
export function runStreaming(plan: ExecPlan): Promise<number | null> {
  if (plan.steps.length <= 1) return runStreamingStep(plan.steps[0]!)
  if (plan.strategy === 'parallel') {
    return Promise.all(plan.steps.map(s => runStreamingStep(s))).then(codes => {
      const bad = codes.find(c => c !== 0)
      return bad === undefined ? 0 : bad
    })
  }
  return (async () => {
    let last: number | null = 0
    for (const step of plan.steps) {
      last = await runStreamingStep(step)
      if (last !== 0 && plan.failPolicy === 'stop') break
    }
    return last
  })()
}

/** 单步流式执行：stdio inherit，退出码透传。 */
export function runStreamingStep(step: ExecStep): Promise<number | null> {
  return new Promise(resolveP => {
    const child = spawn(step.commandLine, [], {
      shell: true,
      stdio: 'inherit',
      windowsHide: true,
      cwd: step.cwd,
      env: { ...process.env, ...step.env },
    })
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 进程已退出 */ }
    }, step.timeoutMs)
    child.on('error', (e: Error) => {
      clearTimeout(timer)
      console.error(`启动失败: ${e.message}`)
      resolveP(1)
    })
    child.on('close', (code: number | null) => {
      clearTimeout(timer)
      resolveP(code)
    })
  })
}
