#!/usr/bin/env node
// bin/jc.mjs
// jc 的 bin 入口（对齐 nx-kv 的仓库根 bin/kv.mjs：顶层 bin/ 目录 + 单一入口文件）。
//
// jc 与 nx-kv 的形态差异（必须在文档里写清，别让主人以为是回退）：
//   - nx-kv：bin/kv.mjs 直接跑 TypeScript 源码（tsx），无需构建步骤；
//   - jc   ：**打包发布型** —— CLI 实现在 dist/index.js（tsup 产物），npm 发布的是产物。
// 所以本文件是一层薄壳：把控制权交给 dist/index.js，退出码 / stdin / TTY 判定全部原样透传。
//
// 为什么不直接让 package.json 的 bin 指向 dist/index.js：
//   仓库根要有 bin/ 这一层（与 nx-kv 顶层目录语义对齐），且 npm 的 bin 目标必须是
//   **仓库内**的路径——dist/ 是构建产物，不适合作为 bin 目标（发布前构建顺序会打架）。
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const entry = join(here, '..', 'dist', 'index.js')

await import(pathToFileURL(entry).href)
