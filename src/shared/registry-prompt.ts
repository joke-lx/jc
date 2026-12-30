// src/shared/registry-prompt.ts
// 交互式输入的共享 helper：prompt / promptChoice / isInteractive。
//
// 设计动机：
// 1. 各 mgr handler 在 TTY 下都可能进入"缺参"分支，逐步问用户填齐。
//    把读行的逻辑提到此处，避免在每个 handler 里复制。
// 2. 非 TTY 必须显式报错退出——CI / 管道下 readline 会 hang。
// 3. 测试可注入：handler 不直接读 process.stdin，而是用 prompt()；
//    测试用自定义 Writable 输入流喂入行数据。
//
// 实现要点：不用 readline.createInterface（它在 terminal:false 下与 push(null) 的
// 组合会出现 "readline was closed"，且多行 buffer 行为不稳定）。改用一个简单的
// "行缓冲"：每次 prompt() 调用等待下一行（包括可选 EOF 时返回剩余内容）。
import { Writable } from 'stream'

export class NoTTYError extends Error {
  constructor(msg = '非 TTY：无法交互') {
    super(msg)
    this.name = 'NoTTYError'
  }
}

/** TTY 检测：stdin + stdout 都要是 TTY；否则视为不可交互。 */
export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY)
}

// 当前输入流（生产 = process.stdin，测试 = 注入）。同一进程内允许替换。
type PromptInputStream = NodeJS.ReadableStream & {
  isTTY?: boolean
  ref?: () => void
  unref?: () => void
}
let inputStream: PromptInputStream = process.stdin
let outputStream: NodeJS.WritableStream = process.stdout

// 行缓冲：累积的字节 + 是否 EOF。
interface LineBuffer { pending: string; eof: boolean }
const buf: LineBuffer = { pending: '', eof: false }

// 当前挂起的 nextLine 的 resolve + cleanup。供 _cancelPrompt 打断（REPL 的 Ctrl+C）。
// 正常情况下 nextLine resolve 前 clearPending()，防止 stale resolve 二次触发。
let pendingResolve: ((line: string) => void) | null = null
let pendingCleanup: (() => void) | null = null
function clearPending(): void { pendingResolve = null; pendingCleanup = null }

// Ctrl+C 的字节值。REPL 用它作为"输入被取消"的哨兵（prompt 返回它，调用方跳过本轮）。
// 选  因为它永远不会是真实输入内容，与 '\n'/''/EOF 三种正常返回值可区分。
export const CANCEL_SENTINEL = ''

// 全局监听器引用（让 _resetPromptIO 时能 removeListener）。
function onDataGlobal(chunk: unknown) {
  buf.pending += typeof chunk === 'string' ? chunk : (chunk as Buffer).toString('utf-8')
}
function onEndGlobal() { buf.eof = true }
function onCloseGlobal() { buf.eof = true }

function attachInput(s: NodeJS.ReadableStream): void {
  s.setEncoding?.('utf-8')
  s.on?.('data', onDataGlobal)
  s.on?.('end', onEndGlobal)
  s.on?.('close', onCloseGlobal)
}

// ⚠️ 不要在这里 attachInput(process.stdin)！模块顶层挂常驻 data 监听器会让
// process.stdin 保持活跃，任何 import 了本模块的命令（jc l / jc ? / 任意 mgr 命令）
// 打印完输出后进程无法空转退出——事件循环被 stdin 监听器吊着。
// 正确做法：只在 prompt()/promptChoice() 真正被调用时，由 nextLine() 挂一次性监听器，
// 读完一行立即 cleanup 移除。非交互命令从不调 prompt()，因此从不挂监听器，正常退出。

// 测试 / 重置：替换底层流。生产代码不要调。
export function _resetPromptIO(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): void {
  // 移除旧 stream 的监听器（避免 module-init 时挂的旧 listener 继续消费 process.stdin）
  inputStream.off?.('data', onDataGlobal)
  inputStream.off?.('end', onEndGlobal)
  inputStream.off?.('close', onCloseGlobal)

  inputStream = input as any
  outputStream = output
  buf.pending = ''
  buf.eof = false
  clearPending()   // 重置后旧 pending 失效，防 stale resolve
  attachInput(inputStream)
}

export function _closePromptIO(): void {
  buf.pending = ''
  buf.eof = true
  clearPending()
}

// 等到 buffer 里有完整一行（\n）后返回它；EOF 时返回剩余内容（可能为空）。
function nextLine(): Promise<string> {
  return new Promise<string>((resolve) => {
    pendingResolve = resolve
    const tryRead = () => {
      const i = buf.pending.indexOf('\n')
      if (i >= 0) {
        const line = buf.pending.slice(0, i).replace(/\r$/, '')
        buf.pending = buf.pending.slice(i + 1)
        clearPending()
        resolve(line)
        return true
      }
      if (buf.eof) {
        const line = buf.pending
        buf.pending = ''
        clearPending()
        resolve(line)
        return true
      }
      return false
    }
    if (tryRead()) return
    // 还没数据：监听 data / end / close
    const onData = (chunk: unknown) => {
      const s = typeof chunk === 'string' ? chunk : (chunk as Buffer).toString('utf-8')
      buf.pending += s
      if (tryRead()) cleanup()
    }
    const onEnd = () => { buf.eof = true; if (tryRead()) cleanup() }
    const onClose = () => { buf.eof = true; if (tryRead()) cleanup() }
    const cleanup = () => {
      inputStream.off?.('data', onData)
      inputStream.off?.('end', onEnd)
      inputStream.off?.('close', onClose)
      // EventEmitter 语义：移除最后一个 'data' listener 不会自动暂停/释放 Readable。
      // 若只移除 listener，process.stdin 仍可能保持 flowing 或作为 ref'ed Socket 活跃；
      // REPL 输入 exit 后即使 runRepl() 已返回，Node 事件循环仍被 fd=0 吊住。
      // 每轮生命周期必须成对：等待输入时 ref+resume，读完一行时 pause+unref。
      inputStream.pause?.()
      inputStream.unref?.()
      clearPending()
    }
    pendingCleanup = cleanup
    inputStream.on?.('data', onData)
    inputStream.on?.('end', onEnd)
    inputStream.on?.('close', onClose)
    // 与 cleanup 的 pause+unref 成对：显式 pause 过的 Readable 仅添加 data listener
    // 不保证自动恢复；unref 过的 stdin 也需重新 ref，确保等待用户输入时进程不会提前退出。
    inputStream.ref?.()
    inputStream.resume?.()
  })
}

/** EOF 检测：输入流已关闭/结束。REPL 用它打破循环，防止 nextLine 在 EOF 后立即返回 '' 造成忙循环。 */
export function isEof(): boolean {
  return buf.eof
}

// 打断当前挂起的 nextLine（REPL 的 Ctrl+C 用）。无 pending 时是 no-op。
// resolve 一个 CANCEL_SENTINEL，让调用方区分"输入被取消"与正常输入/EOF。
export function _cancelPrompt(): void {
  const r = pendingResolve
  const c = pendingCleanup
  clearPending()
  c?.()
  if (r) r(CANCEL_SENTINEL)
}

/** 问一个问题，返回 trim 后的用户输入。非 TTY 抛 NoTTYError。 */
export async function prompt(question: string): Promise<string> {
  if (!isInteractive()) throw new NoTTYError()
  // 把 prompt 文本写到 output（用 write 不会自动加 \n）。
  ;(outputStream as Writable).write?.(question)
  return (await nextLine()).trim()
}

/** 从给定选项里选一个。非 TTY 抛 NoTTYError。用户输入为空 → 返回 undefined。 */
export async function promptChoice<T>(
  question: string,
  choices: { label: string; value: T }[],
): Promise<T | undefined> {
  if (!isInteractive()) throw new NoTTYError()
  if (choices.length === 0) throw new Error('promptChoice: choices 不能为空')
  const numbered = choices
    .map((c, i) => `  ${i + 1}) ${c.label}`)
    .join('\n')
  ;(outputStream as Writable).write?.(`${question}\n${numbered}\n选择 [1-${choices.length}]: `)
  while (true) {
    const raw = (await nextLine()).trim()
    if (!raw) return undefined
    const n = Number(raw)
    if (Number.isInteger(n) && n >= 1 && n <= choices.length) {
      return choices[n - 1]!.value
    }
    ;(outputStream as Writable).write?.(`无效输入: ${raw}\n选择 [1-${choices.length}]: `)
  }
}


// closePromptIO 是 dead（外部未引用）— 删
