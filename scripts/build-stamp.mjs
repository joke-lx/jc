// scripts/build-stamp.mjs —— 构建指纹（build stamp）。
//
// 解决的问题：dev 启动器要判断「端口上跑着的那个面板进程」是不是**当前这份源码**构建出来的。
// 只看文件 mtime 不可靠（git checkout、保留时间戳的拷贝、跨盘符都会骗过它），
// 所以按**内容哈希**算指纹：
//
//   stamp = sha256(每个参与构建的源文件的「相对路径 + 文件内容」)
//
// 参与构建的源文件 = src/ 下的全部文件，但**排除 src/web/frontend/**：
// 前端资产在运行时从磁盘直读（vite HMR + 面板静态托管），不进 bundle，
// 改 CSS 不该让后端重建、也不该让「跑着的面板」被判成旧代码。
//
// 指纹写在构建产物旁边：dist/build-stamp.txt。
//   - 构建时（tsup.config.ts 的 onSuccess）写入；
//   - 面板进程启动时读一次，通过 /api/bootstrap 的 data.app.build 报出来；
//   - dev 启动器拿它跟「当前源码指纹」比：一致 → 面板跑的就是最新代码；不一致 → 旧代码，拒绝复用。
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 不参与指纹的目录（相对包根，用 '/' 分隔）。前端资产不进 bundle，运行时直读。 */
const EXCLUDE_REL = ['src/web/frontend']

/** 构建指纹文件名（放在 dist/ 下，与产物同目录）。 */
export const STAMP_FILE = 'build-stamp.txt'

/** 往上找包根：最近的、package.json 里 name 是 'je-cd' 的目录。 */
export function findRepoRoot(start = process.cwd()) {
  let dir = resolve(start)
  for (let i = 0; i < 8; i++) {
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'))
        if (pkg.name === 'je-cd') return dir
      } catch {
        /* 继续向上 */
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return resolve(start)
}

function isExcluded(rel) {
  const norm = rel.split(sep).join('/')
  return EXCLUDE_REL.some((e) => norm === e || norm.startsWith(e + '/'))
}

/** 收集参与构建的源文件（相对包根、'/' 分隔、排序稳定）。 */
function collectSourceFiles(root) {
  const base = join(root, 'src')
  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const abs = join(dir, entry.name)
      const rel = relative(root, abs).split(sep).join('/')
      if (entry.isDirectory()) {
        if (isExcluded(rel)) continue
        walk(abs)
        continue
      }
      if (!entry.isFile()) continue
      if (isExcluded(rel)) continue
      out.push({ abs, rel })
    }
  }
  walk(base)
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  return out
}

/** 当前源码的内容指纹（16 位十六进制）。 */
export function hashSourceTree(root) {
  const hash = createHash('sha256')
  for (const file of collectSourceFiles(root)) {
    hash.update(file.rel)
    hash.update('\0')
    try {
      hash.update(readFileSync(file.abs))
    } catch {
      hash.update('<unreadable>')
    }
    hash.update('\0')
  }
  return hash.digest('hex').slice(0, 16)
}

/** 读构建产物旁边的指纹；没有（没构建过 / 老版本产物）返回空串。 */
export function readBuildStamp(root) {
  try {
    return readFileSync(join(root, 'dist', STAMP_FILE), 'utf-8').trim()
  } catch {
    return ''
  }
}

/** 写构建指纹（原子写：先写临时文件再 rename，避免面板读到半截内容）。 */
export function writeBuildStamp(root, stamp) {
  const dir = join(root, 'dist')
  mkdirSync(dir, { recursive: true })
  const target = join(dir, STAMP_FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, `${stamp}\n`, 'utf-8')
  renameSync(tmp, target)
  return stamp
}

/** 直接运行时：给当前仓库写一次指纹（`node scripts/build-stamp.mjs write`）。 */
function main() {
  const root = findRepoRoot(dirname(fileURLToPath(import.meta.url)))
  const stamp = hashSourceTree(root)
  writeBuildStamp(root, stamp)
  console.log(`[build-stamp] ${stamp}`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main()
}
