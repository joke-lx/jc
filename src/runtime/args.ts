// src/runtime/args.ts
// CLI 参数扫描与映射（对齐 nx-kv src/runtime/args.ts 的职责：参数怎么切、怎么映射）。
//
// 两个入口：
//   parseArgs(argv)  —— 已切好的 argv → { group, command, args }（路由用）
//   tokenize(line)   —— 一行输入 → token 数组（REPL 用，支持引号与反斜杠转义）
//
// 未被识别为转义的反斜杠会保留，避免破坏 Windows 路径（如 C:\Users）。

export interface ParsedArgs {
  group: string
  command: string
  args: string[]
}

export function parseArgs(argv: string[]): ParsedArgs | null {
  if (argv.length === 0) return null
  if (argv.length === 1) return { group: argv[0], command: '', args: [] }
  if (argv.length === 2 && argv[1] === 'l') return { group: argv[0], command: 'l', args: [] }
  return { group: argv[0], command: argv[1], args: argv.slice(2) }
}

export function tokenize(input: string): string[] {
  const result: string[] = []
  let token = ''
  let quote: '"' | "'" | null = null
  let started = false

  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!
    if (ch === '\\') {
      const next = input[i + 1]
      if (next !== undefined && (/\s/.test(next) || next === '"' || next === "'" || next === '\\')) {
        token += next
        started = true
        i++
      } else {
        token += ch
        started = true
      }
      continue
    }
    if (quote) {
      if (ch === quote) quote = null
      else token += ch
      started = true
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      started = true
      continue
    }
    if (/\s/.test(ch)) {
      if (started) {
        result.push(token)
        token = ''
        started = false
      }
      continue
    }
    token += ch
    started = true
  }

  if (quote) throw new Error('引号未闭合')
  if (started) result.push(token)
  return result
}
