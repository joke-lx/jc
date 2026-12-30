// src/modules/commands/infra/exec.ts
// ExecService：spawn + 超时 + 计时（#2 §6.2）。argv 展开与执行都在这，
// service.run / serve HTTP / 面板共用；CLI 直跑路径（stdio inherit）单独走 runStreaming。
import { spawn } from 'child_process'
import type { CommandRow } from './repo.js'

export interface RunResult {
  name: string
  space: string
  exit: number | null
  error: string
  stdout: string
  stderr: string
  elapsedMs: number
}

export interface ExecPlan {
  name: string
  space: string
  commandLine: string
  cwd: string
  env: Record<string, string>
  timeoutMs: number
}

export function buildPlan(cmd: CommandRow, args: string[]): ExecPlan {
  const parts = [cmd.target, ...args].filter(Boolean)
  return {
    name: cmd.name,
    space: cmd.namespace_id,
    commandLine: parts.join(' '),
    cwd: cmd.cwd || process.cwd(),
    env: cmd.env || {},
    timeoutMs: cmd.timeout_ms || 60000,
  }
}

// 捕获式执行（面板/serve 用）：stdout/stderr 尾部截断回显，超时 kill。
export function runCaptured(plan: ExecPlan, timeoutMs?: number): Promise<RunResult> {
  const t0 = Date.now()
  return new Promise(resolveP => {
    const child = spawn(plan.commandLine, [], {
      shell: true,
      windowsHide: true,
      cwd: plan.cwd,
      env: { ...process.env, ...plan.env },
    })
    let stdout = ''
    let stderr = ''
    let done = false
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 进程已退出 */ }
      finish(null, `超时 ${timeoutMs ?? plan.timeoutMs}ms 已终止`)
    }, timeoutMs ?? plan.timeoutMs)
    const finish = (exit: number | null, error?: string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolveP({
        name: plan.name,
        space: plan.space,
        exit,
        error: error || '',
        stdout: stdout.trim().slice(-4000),
        stderr: stderr.trim().slice(-2000),
        elapsedMs: Date.now() - t0,
      })
    }
    child.stdout?.on('data', (d: Buffer) => { stdout += d.toString() })
    child.stderr?.on('data', (d: Buffer) => { stderr += d.toString() })
    child.on('error', (e: Error) => finish(null, e.message))
    child.on('close', (code: number | null) => finish(code))
  })
}

// 流式执行（CLI 用）：stdio 直连终端，退出码透传；超时按命令行 timeout_ms 兜底 kill。
export function runStreaming(plan: ExecPlan): Promise<number | null> {
  return new Promise(resolveP => {
    const child = spawn(plan.commandLine, [], {
      shell: true,
      stdio: 'inherit',
      windowsHide: true,
      cwd: plan.cwd,
      env: { ...process.env, ...plan.env },
    })
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 进程已退出 */ }
    }, plan.timeoutMs)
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
