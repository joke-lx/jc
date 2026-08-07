import { defineConfig } from 'tsup'
import { copyFileSync, mkdirSync } from 'fs'
import { dirname } from 'path'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  target: 'node18',
  clean: true,
  dts: false,
  minify: false,
  bundle: true,
  platform: 'node',
  // .toml loader：import 时把 .toml 内容作为字符串打包到 dist（不再需要 fs 读 dist 外文件）。
  // 用于 src/core/toml.ts 的 `import builtinText from './builtin.toml'`，阶段 3 引入。
  loader: { '.toml': 'text' },
  // 复制 src/core/builtin.toml 到 dist/core/builtin.toml：postinstall 用它写入
  // 用户盘（%APPDATA%\jc\builtin.toml）。src/core/toml.ts 运行时优先读盘 → 无则 fallback
  // 嵌入式 ?raw 字符串（仍保留作为包内默认）。
  // 不通过 `input`（会被当 entry bundle 编译）；用 onSuccess 钩子纯复制。
  onSuccess: async () => {
    const src = 'src/core/builtin.toml'
    const dst = 'dist/core/builtin.toml'
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
  },
})
