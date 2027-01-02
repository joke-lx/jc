// src/modules/commands/infra/exec-session.ts
// 面板终端会话注册表（#23）：点击「启动」→ 一条会话 = 一个独立进程树 + 一个 runId。
//
// 为什么需要它：旧的 POST /api/commands/run 一次请求把命令跑完才返回（runCaptured），
// 面板拿不到「正在跑」的状态，也就看不到逐行输出。本模块把执行挂进会话：
//   - 即启即回 runId（不阻塞 HTTP）；
//   - stdout/stderr 按行进入环形缓冲（seq 递增），前端按 since 增量轮询 → 边跑边可见；
//   - 每条会话独立 spawn、独立终止（killTree），一个会话失败/超时/终止不影响其它会话；
//   - 纯内存注册表：不落库、不写命令表，退出后面板仍可回看终态与缓冲输出。
// 执行语义不在这里重写——计划构建（service.dryRun）与观察式执行（exec.ts runObserved）
// 与 CLI / 旧 HTTP 捕获面同源，本文件只管「会话的生命周期与增量日志」。
import { randomUUID } from 'node:crypto'
import { killTree, runObserved } from './exec.js'
import type { ExecPlan, LiveChild, RunResult, StepObserver } from './exec.js'
import { StoreError } from '../../../core/db/errors.js'

export type RunStatus = 'running' | 'finished' | 'killed'

export interface RunLine {
  seq: number
  stream: 'out' | 'err'
  text: string
  /** 落缓冲时间（epoch ms），面板画时间戳用 */
  at: number
}

export interface RunInfo {
  id: string
  name: string
  space: string
  commandLine: string
  cwd: string
  status: RunStatus
  /** 各步骤 spawn 出的 shell PID（多步 combo 有多个；面板据此展示进程隔离） */
  pids: number[]
  startedAt: number
  finishedAt: number | null
  elapsedMs: number
  exit: number | null
  error: string
  strategy: string
  /** 缓冲内当前行数（含丢弃后保留的部分） */
  lineCount: number
}

export interface RunDetail {
  run: RunInfo
  lines: RunLine[]
  /**
   * 本响应携带的最后一条 seq；下次轮询从 this 续（无新行时回显 since）。
   * 注意：即使本页因 PAGE_LINES 截断，也只回显**实际发出的最后一条** seq，
   * 否则调用方按 nextSeq 续拉会跳过缓冲里尚未发出的行。
   */
  nextSeq: number
  /** 缓冲截断水位：seq <= droppedUpTo 的行已被丢弃（面板提示「早期输出已省略」） */
  droppedUpTo: number
  tailTruncated: boolean
}

// 会话规模上限：够面板回看，又不至于让长驻 serve 无界涨内存。
const MAX_SESSIONS = 50
const MAX_LINES_PER_RUN = 4000
const MAX_LINE_CHARS = 800
/** 退出后保留终态的时长（会话入场 / 收尾时顺带清扫，免常驻定时器） */
const FINISHED_TTL_MS = 30 * 60 * 1000
/** 单次轮询返回给面板的最大行数 */
const PAGE_LINES = 2000

interface Session {
  info: RunInfo
  tailTruncated: boolean
  lines: RunLine[]
  nextSeq: number
  droppedUpTo: number
  killed: boolean
  /** 每个 (stream, step) 的未闭合行尾（chunk 可能断在行中间；存的是不含前缀的原文） */
  pending: Map<string, string>
  live: Set<LiveChild>
  /** runObserved 交回的终止器（start 与 spawn 之间有窗口，故延迟挂上） */
  stop: (() => void) | null
  /** 多步（combo）时按步加 [标签] 前缀，单步为空串（与最终汇总的呈现一致） */
  prefixOf: (stepIndex: number) => string
}

const registry = new Map<string, Session>()

/** 终止会话的进程树（幂等）：只动本会话 spawn 的进程，别的会话不受影响。 */
function terminate(s: Session): void {
  if (s.info.status !== 'running') return
  s.killed = true
  if (s.stop) s.stop()
  else for (const c of s.live) c.kill()
}

function stepLabel(plan: ExecPlan, stepIndex: number): string {
  return plan.steps[stepIndex]?.label ?? `#${stepIndex + 1}`
}

/** 把 chunk 按行切开入缓冲：未闭合行尾暂存 pending，下一块到达再续拼。 */
function feedChunk(s: Session, stream: 'out' | 'err', stepIndex: number, chunk: string): void {
  const key = `${stream}:${stepIndex}`
  const text = (s.pending.get(key) ?? '') + chunk
  const parts = text.split(/\r?\n/)
  s.pending.set(key, parts.pop() ?? '')
  const prefix = s.prefixOf(stepIndex)
  for (const line of parts) pushLine(s, stream, prefix + line)
}

/** 进程收尾：把最后的未闭合行尾也刷进缓冲（带所属步的前缀）。 */
function flushPending(s: Session): void {
  for (const [key, rest] of s.pending) {
    if (!rest) continue
    const [stream, stepStr] = key.split(':')
    const prefix = s.prefixOf(Number(stepStr))
    pushLine(s, stream as 'out' | 'err', prefix + rest)
  }
  s.pending.clear()
}

function pushLine(s: Session, stream: 'out' | 'err', raw: string): void {
  let text = raw.replace(/\s+$/, '')
  if (text.length > MAX_LINE_CHARS) {
    text = text.slice(0, MAX_LINE_CHARS) + ' …(行已截断)'
    s.tailTruncated = true
  }
  s.lines.push({ seq: s.nextSeq++, stream, text, at: Date.now() })
  if (s.lines.length > MAX_LINES_PER_RUN) {
    const dropped = s.lines.splice(0, s.lines.length - MAX_LINES_PER_RUN)
    s.droppedUpTo = dropped[dropped.length - 1]!.seq
  }
}

function elapsedOf(s: Session): number {
  return (s.info.finishedAt ?? Date.now()) - s.info.startedAt
}

function infoOf(s: Session): RunInfo {
  return { ...s.info, pids: [...s.info.pids], elapsedMs: elapsedOf(s), lineCount: s.lines.length }
}

/** 过期清扫：退出超 TTL 的删掉；超数量上限从最旧的已退出会话淘汰（running 永不淘汰）。 */
function sweep(): void {
  const cutoff = Date.now() - FINISHED_TTL_MS
  for (const [id, s] of registry) {
    if (s.info.status !== 'running' && (s.info.finishedAt ?? 0) < cutoff) registry.delete(id)
  }
  while (registry.size > MAX_SESSIONS) {
    const victim = [...registry.values()].find(x => x.info.status !== 'running')
    if (!victim) break
    registry.delete(victim.info.id)
  }
}

/**
 * 启动一个会话（即启即回）：runObserved 复用 exec.ts 的全部执行语义（类型展开、
 * combo 串/并、fail_policy、cwd/env/超时），输出按到达顺序进缓冲。
 */
export function startSession(plan: ExecPlan): RunInfo {
  sweep()
  const id = randomUUID()
  const multi = plan.steps.length > 1
  const s: Session = {
    info: {
      id,
      name: plan.name,
      space: plan.space,
      commandLine: plan.commandLine,
      cwd: plan.cwd,
      status: 'running',
      pids: [],
      startedAt: Date.now(),
      finishedAt: null,
      elapsedMs: 0,
      exit: null,
      error: '',
      strategy: plan.strategy,
      lineCount: 0,
    },
    tailTruncated: false,
    lines: [],
    // seq 从 1 起：调用方初始 since=0，第一行 seq=1 才会被 `seq > since` 取到。
    nextSeq: 1,
    droppedUpTo: -1,
    killed: false,
    pending: new Map(),
    live: new Set(),
    stop: null,
    prefixOf: (stepIndex: number) => (multi ? `[${stepLabel(plan, stepIndex)}] ` : ''),
  }
  const obs: StepObserver = {
    onSpawn: (child, step) => {
      if (child.pid > 0 && !s.info.pids.includes(child.pid)) s.info.pids.push(child.pid)
      s.live.add(child)
      if (multi) pushLine(s, 'out', `[${step.label}] $ ${step.commandLine}`)
      // start 后立刻被终止的竞态：spawn 到手先补一刀，不留跑在注册表外的进程。
      if (s.killed) child.kill()
    },
    onStdout: (chunk, step) => feedChunk(s, 'out', step.index, chunk),
    onStderr: (chunk, step) => feedChunk(s, 'err', step.index, chunk),
  }
  registry.set(id, s)
  const run = runObserved(plan, obs)
  s.stop = run.kill
  run.result
    .then(r => finish(s, r))
    .catch((e: Error) => {
      // 理论上到不了这里（runObserved 把 spawn error 归入结果）；兜底成终态，绝不让会话卡 running。
      finish(s, {
        name: plan.name, space: plan.space, exit: null, error: e.message,
        stdout: '', stderr: '', elapsedMs: elapsedOf(s),
      })
    })
  return infoOf(s)
}

function finish(s: Session, r: RunResult): void {
  if (s.info.finishedAt !== null) return
  flushPending(s)
  s.info.status = s.killed ? 'killed' : 'finished'
  s.info.finishedAt = Date.now()
  s.info.elapsedMs = elapsedOf(s)
  s.info.exit = r.exit
  s.info.error = r.error
  sweep()
}

function requireSession(id: string): Session {
  const s = registry.get(id)
  if (!s) throw new StoreError('NOT_FOUND', `会话 "${id}" 不存在（可能已过期被清理）`)
  return s
}

export function getSession(id: string): RunInfo | null {
  const s = registry.get(id)
  return s ? infoOf(s) : null
}

/** 增量取日志：seq > since 的行（单批上限 PAGE_LINES，面板循环续拉）。 */
export function readSession(id: string, since = 0): RunDetail {
  const s = requireSession(id)
  const lines = s.lines.filter(l => l.seq > since).slice(0, PAGE_LINES)
  const last = lines[lines.length - 1]
  // 若缓冲里还有 seq > last.seq 的行（分页截断），回显 last.seq 让调用方下一轮续拉；
  // 只有确实发到最新行了才返回 s.nextSeq - 1（让终态下的空轮询稳定）。
  const cursor = last ? last.seq : Math.min(since, s.nextSeq - 1)
  return {
    run: infoOf(s),
    lines,
    nextSeq: cursor,
    droppedUpTo: s.droppedUpTo,
    tailTruncated: s.tailTruncated,
  }
}

export function listSessions(): RunInfo[] {
  return [...registry.values()]
    .sort((a, b) => a.info.startedAt - b.info.startedAt)
    .map(infoOf)
}

/** 终止单个会话（进程树）；不影响其它会话。 */
export function killSession(id: string): RunInfo {
  const s = requireSession(id)
  terminate(s)
  return infoOf(s)
}

/** serve 退出收尾：终止全部仍在跑的会话，不留孤儿进程。 */
export function killAllSessions(): void {
  for (const s of registry.values()) terminate(s)
}

/** 测试用：清空注册表（不动进程；调用方先 killAllSessions 再 reset）。 */
export function resetSessions(): void {
  registry.clear()
}
