// tests/runtime/build-stamp.test.ts
// 构建指纹（scripts/build-stamp.mjs）的门禁：指纹必须「按内容变、按内容不变」，
// 并且不受前端资产（不进 bundle、运行时直读）影响——否则改个 CSS 就会让后端被判成旧代码。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hashSourceTree, readBuildStamp, writeBuildStamp } from '../../scripts/build-stamp.mjs'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'jc-stamp-'))
  mkdirSync(join(root, 'src', 'core'), { recursive: true })
  writeFileSync(join(root, 'src', 'core', 'a.ts'), 'export const a = 1\n')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('构建指纹', () => {
  it('内容相同 → 指纹相同', () => {
    const first = hashSourceTree(root)
    const second = hashSourceTree(root)
    expect(first).toBeTruthy()
    expect(second).toBe(first)
  })

  it('内容变了 → 指纹变', () => {
    const before = hashSourceTree(root)
    writeFileSync(join(root, 'src', 'core', 'a.ts'), 'export const a = 2\n')
    expect(hashSourceTree(root)).not.toBe(before)
  })

  it('新增文件 → 指纹变', () => {
    const before = hashSourceTree(root)
    writeFileSync(join(root, 'src', 'core', 'b.ts'), 'export const b = 1\n')
    expect(hashSourceTree(root)).not.toBe(before)
  })

  it('前端资产（src/web/frontend）不参与指纹 —— 改它不判后端过期', () => {
    mkdirSync(join(root, 'src', 'web', 'frontend'), { recursive: true })
    writeFileSync(join(root, 'src', 'web', 'frontend', 'index.html'), '<html></html>\n')
    const before = hashSourceTree(root)
    writeFileSync(join(root, 'src', 'web', 'frontend', 'index.html'), '<html>改了</html>\n')
    expect(hashSourceTree(root)).toBe(before)
  })

  it('写入的指纹能被读回来；没写过时读到空串', () => {
    expect(readBuildStamp(root)).toBe('')
    const stamp = hashSourceTree(root)
    writeBuildStamp(root, stamp)
    expect(readBuildStamp(root)).toBe(stamp)
  })
})
