import { defineConfig } from 'tsup'
import { copyFileSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import { findRepoRoot, hashSourceTree, writeBuildStamp } from './scripts/build-stamp.mjs'

export default defineConfig({
  // 两个入口：dist/index.js（CLI bin）+ dist/runtime/serve-entry.js（serve / npm run panel 共用服务层）。
  // 多入口开启 splitting：共享模块进 chunk，index.js 主入口更薄（#5 §3.5 M3 剩余项）。
  entry: ['src/index.ts', 'src/runtime/serve-entry.ts'],
  format: ['esm'],
  target: 'node18',
  clean: true,
  dts: false,
  minify: false,
  bundle: true,
  splitting: true,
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
    // 构建指纹：把「这份源码的内容哈希」写在产物旁边（dist/build-stamp.txt）。
    // 面板启动时读一次并通过 /api/bootstrap 的 data.app.build 报出；dev 启动器据此
    // 判断端口上跑着的面板是不是当前源码构建的（避免复用跑着旧代码的进程）。
    // 每次构建（含 --watch）都重算，所以指纹永远跟着产物走。
    const root = findRepoRoot(process.cwd())
    writeBuildStamp(root, hashSourceTree(root))
  },
})
