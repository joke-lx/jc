// src/runtime/errors.ts
// REPL 专用的退出拦截异常。
//
// REPL 会话内把 process.exit 替换为抛 CliExitError，让"命令想退出"变成"可捕获的错误"，
// 从而回到 REPL 循环而不是杀掉整个进程（87 处 process.exit 调用点零改动）。
// 非 REPL 时 process.exit 原样，本类不会被抛出。
export class CliExitError extends Error {
  constructor(public readonly code: number) {
    super(`process.exit(${code})`)
    this.name = 'CliExitError'
  }
}
