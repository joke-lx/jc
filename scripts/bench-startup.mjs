// scripts/bench-startup.mjs
// jc 冷启动基准：交错采样取中位数（对齐 #1 口径：25 轮，全部候选按固定顺序交错，
// 抵消机器负载漂移）。输出 JSON 到 stdout 或 --out 指定文件。
//
// 用法：node scripts/bench-startup.mjs [--rounds 25] [--out path]
// 候选：
//   node-baseline  node -e ""                       —— Node 启动基线
//   jc-help        node dist/index.js --help        —— 帮助路径（未知命令提示 + 顶层帮助）
//   jc-w-l         node dist/index.js w l           —— w 组列表（TOML 全量加载 + 校验）
//   jc-mgr-list    node dist/index.js mgr list      —— registry 读取路径
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function argOf(name, def) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : def
}
const ROUNDS = Number(argOf('--rounds', '25'))
const OUT = argOf('--out', null)

const candidates = [
  ['node-baseline', [process.execPath, ['-e', '']]],
  ['jc-help', [process.execPath, ['dist/index.js', '--help']]],
  ['jc-w-l', [process.execPath, ['dist/index.js', 'w', 'l']]],
  ['jc-mgr-list', [process.execPath, ['dist/index.js', 'mgr', 'list']]],
]

// 预热一次（文件系统缓存 / V8 code cache 稳定后才开始采样，对齐「全热」口径）
for (const [, cmd] of candidates) spawnSync(cmd[0], cmd[1], { cwd: ROOT, windowsHide: true })

const samples = new Map(candidates.map(([name]) => [name, []]))
for (let round = 0; round < ROUNDS; round++) {
  for (const [name, cmd] of candidates) {
    const t0 = performance.now()
    const r = spawnSync(cmd[0], cmd[1], { cwd: ROOT, windowsHide: true, encoding: 'utf-8' })
    const ms = performance.now() - t0
    if (r.status !== 0 && name !== 'jc-help') {
      // jc-help 故意以「未知命令: --help」exit 1（打印顶层帮助后退出），其余候选必须 exit 0
      console.error(`候选 ${name} 异常退出 ${r.status}: ${(r.stderr || '').slice(0, 200)}`)
      process.exit(1)
    }
    samples.get(name).push(Math.round(ms * 10) / 10)
  }
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
function p90(arr) {
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]
}

const result = { startedAt: new Date().toISOString(), rounds: ROUNDS, candidates: {} }
for (const [name] of candidates) {
  const arr = samples.get(name)
  result.candidates[name] = { p50: median(arr), p90: p90(arr), min: Math.min(...arr), max: Math.max(...arr), samples: arr }
}
result.generatedAt = new Date().toISOString()

const text = JSON.stringify(result, null, 2)
if (OUT) {
  writeFileSync(resolve(OUT), text, 'utf-8')
  console.log(`written: ${resolve(OUT)}`)
} else {
  console.log(text)
}
