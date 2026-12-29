import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // 每个测试文件的默认 JC_DB 隔离（router/repl 的未知命令路径会动态打开 service 层）。
    setupFiles: ['./tests/setup-env.ts'],
    // .tool/ 里有 A/B 基准用的 HEAD 干净构建副本（含自己的 tests/），
    // 不排除会被 vitest 当测试收进来，用例数翻倍。
    exclude: ['**/node_modules/**', '.tool/**'],
  },
  // 让 Vite/vitest 把 .toml 当静态资产（字符串），与 tsup 的
  // loader: { '.toml': 'text' } 对齐。否则 vitest 会尝试把 builtin.toml
  // 当 JS 解析并报 "Unexpected character"。
  assetsInclude: ['**/*.toml'],
})
