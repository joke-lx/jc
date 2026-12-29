// tests/setup-env.ts
// 全局测试隔离默认值（每个测试文件执行一次）：
// - JC_DB 指向每文件独立的临时库：router/repl 等既有测试的未知命令路径会动态打开
//   service 层（DB 用户空间兜底），没有这条默认隔离就会写进真实 ~/.jc/jc.db。
// - 需要显式控制 store 的测试（bootstrap/service/serve 等）在自己的 beforeEach 里
//   覆盖 JC_DB，不受这里影响。
// - JC_REGISTRY_PATH 故意不动：registry 路径解析有自己的测试契约（XDG 优先等）。
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

beforeAll(() => {
  process.env.JC_DB = join(mkdtempSync(join(tmpdir(), 'jc-test-')), 'jc.db')
})
