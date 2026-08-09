// src/cli/tokenize.ts
// REPL 命令行 tokenizer：支持单双引号与常见反斜杠转义。
// 未被识别为转义的反斜杠会保留，避免破坏 Windows 路径（如 C:\Users）。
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
