// 启动耗时四段拆解（#5 轮实测口径）：
//   A node 基线      : node -e ""
//   B +chalk         : 额外加载 chalk
//   C +smol-toml     : 额外加载 smol-toml
//   D jc --help      : 完整 jc 启动 + 帮助输出
//   E jc mgr list    : 完整 jc 启动 + registry.json 读取
// 交错采样 25 轮取中位数（与 scripts/bench-startup.mjs 同口径）。
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const ROUNDS = Number(process.argv[process.argv.indexOf('--rounds') + 1] || 25)
const OUT = process.argv[process.argv.indexOf('--out') + 1]

const candidates = [
  ['A-node-baseline', [process.execPath, ['-e', '']]],
  ['B-plus-chalk', [process.execPath, ['-e', "await import('chalk')"]]],
  ['C-plus-smol-toml', [process.execPath, ['-e', "await import('smol-toml')"]]],
  ['D-jc-w-l', [process.execPath, ['dist/index.js', 'w', 'l']]],
  ['E-jc-mgr-list', [process.execPath, ['dist/index.js', 'mgr', 'list']]],
]

for (const [, cmd] of candidates) spawnSync(cmd[0], cmd[1], { windowsHide: true })

const samples = new Map(candidates.map(([n]) => [n, []]))
for (let r = 0; r < ROUNDS; r++) {
  for (const [name, cmd] of candidates) {
    const t0 = performance.now()
    const res = spawnSync(cmd[0], cmd[1], { windowsHide: true, encoding: 'utf-8' })
    const ms = performance.now() - t0
    if (res.status !== 0) {
      console.error(`${name} exit ${res.status}: ${(res.stderr || '').slice(0, 200)}`)
      process.exit(1)
    }
    samples.get(name).push(Math.round(ms * 10) / 10)
  }
}

const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] }
const p90 = a => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] }

const out = { rounds: ROUNDS, measuredAt: new Date().toISOString(), stages: {} }
for (const [name] of candidates) {
  const a = samples.get(name)
  out.stages[name] = { p50: med(a), p90: p90(a), min: Math.min(...a), max: Math.max(...a) }
}
const s = out.stages
out.derived = {
  chalkCost: Math.round((s['B-plus-chalk'].p50 - s['A-node-baseline'].p50) * 10) / 10,
  smolTomlCost: Math.round((s['C-plus-smol-toml'].p50 - s['A-node-baseline'].p50) * 10) / 10,
  // jc 自身开销（含 registry 读取，小输出量）
  jcMgrListCost: Math.round((s['E-jc-mgr-list'].p50 - s['A-node-baseline'].p50) * 10) / 10,
  // w l 与 mgr list 的差 ≈ 116 条命令的控制台打印量（非 registry 读取）
  wListPrintCost: Math.round((s['D-jc-w-l'].p50 - s['E-jc-mgr-list'].p50) * 10) / 10,
}

const text = JSON.stringify(out, null, 2)
if (OUT) { writeFileSync(OUT, text, 'utf-8'); console.log('written:', OUT) }
else console.log(text)
