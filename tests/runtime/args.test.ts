import { describe, expect, it } from 'vitest'
import { tokenize } from '../../src/runtime/args.js'

describe('tokenize', () => {
  it('splits whitespace-separated arguments', () => {
    expect(tokenize('w k 1234')).toEqual(['w', 'k', '1234'])
  })

  it('preserves whitespace inside single and double quotes', () => {
    expect(tokenize('cmd "hello world" \'two words\'')).toEqual(['cmd', 'hello world', 'two words'])
  })

  it('supports backslash escapes', () => {
    expect(tokenize('cmd hello\\ world \\"quoted\\"')).toEqual(['cmd', 'hello world', '"quoted"'])
  })

  it('returns no arguments for blank input', () => {
    expect(tokenize('   ')).toEqual([])
  })

  it('throws a readable error for an unclosed quote', () => {
    expect(() => tokenize('cmd "unfinished')).toThrow('引号未闭合')
  })
})
