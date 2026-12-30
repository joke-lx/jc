// 无依赖 ANSI 着色（#5 轮启动提速：替代 chalk）。
// chalk 5 的模块图（vendor/supports-color + vendor/ansi-styles）在本机实测
// 拖慢启动 +32.0ms（.tool/breakdown.json：node 基线 126.7 → +chalk 158.7）。
// jc 只用到 red/yellow/green/blue/dim/inverse 六种基础样式，且只有「开/关」
// 两态有意义（level>=1 时 open/close 码完全一致），因此自实现。
// 开关判定顺序对齐 chalk 的 supports-color：
//   FORCE_COLOR > --color/--no-color 旗标 > TF_BUILD > TTY > TERM=dumb > CI/TERM。
// 与 chalk 的唯一已知分歧：FORCE_COLOR 为非数字值且非 TTY 时，chalk 在
// win32 会强制开启，这里保持关闭（管道/agent 消费输出时保持纯文本更安全）。

export type ColorEnv = Record<string, string | undefined>

function hasFlag(argv: string[], flag: string): boolean {
  const prefix = flag.startsWith('-') ? '' : (flag.length === 1 ? '-' : '--')
  const pos = argv.indexOf(prefix + flag)
  if (pos === -1) return false
  const terminator = argv.indexOf('--')
  return terminator === -1 || pos < terminator
}

export function resolveColorEnabled(
  env: ColorEnv,
  argv: string[],
  stdoutIsTTY: boolean,
  platform: string,
): boolean {
  // 1) FORCE_COLOR 优先于旗标（supports-color 同序）
  if ('FORCE_COLOR' in env) {
    const v = env.FORCE_COLOR
    if (v === 'false') return false
    if (v === 'true' || v === '') return true
    const n = Number.parseInt(v ?? '', 10)
    if (Number.isNaN(n)) return platform === 'win32' ? true : (stdoutIsTTY && env.TERM !== 'dumb')
    return n > 0
  }
  // 2) CLI 旗标
  if (
    hasFlag(argv, 'no-color') || hasFlag(argv, 'no-colors') ||
    hasFlag(argv, 'color=false') || hasFlag(argv, 'color=never')
  ) return false
  if (
    hasFlag(argv, 'color') || hasFlag(argv, 'colors') ||
    hasFlag(argv, 'color=true') || hasFlag(argv, 'color=always')
  ) return true
  // 3) Azure DevOps（supports-color 在 TTY 判定之前）
  if ('TF_BUILD' in env && 'AGENT_NAME' in env) return true
  // 4) 非 TTY 不着色（管道/agent 消费输出时保持纯文本）
  if (!stdoutIsTTY) return false
  // 5) TERM=dumb 关闭（仅在未强制时）
  if (env.TERM === 'dumb') return false
  // 6) CI 平台（supports-color 只认这几个，其余 CI 视作无色）
  if ('CI' in env) {
    const known = ['GITHUB_ACTIONS', 'GITEA_ACTIONS', 'CIRCLECI', 'TRAVIS', 'APPVEYOR', 'GITLAB_CI', 'BUILDKITE', 'DRONE']
    if (known.some(k => k in env) || env.CI_NAME === 'codeship') return true
    return false
  }
  // 7) win32：Win10 build 10586+ 支持 256 色
  if (platform === 'win32') return true
  // 8) 其余平台按 TERM
  return env.TERM !== undefined && env.TERM !== ''
}

let cached: boolean | null = null
export function colorEnabled(): boolean {
  if (cached === null) {
    cached = resolveColorEnabled(process.env, process.argv, Boolean(process.stdout?.isTTY), process.platform)
  }
  return cached
}

const OPEN = {
  red: '\u001B[31m',
  yellow: '\u001B[33m',
  green: '\u001B[32m',
  blue: '\u001B[34m',
  dim: '\u001B[2m',
  inverse: '\u001B[7m',
} as const

const CLOSE = {
  red: '\u001B[39m',
  yellow: '\u001B[39m',
  green: '\u001B[39m',
  blue: '\u001B[39m',
  dim: '\u001B[22m',
  inverse: '\u001B[27m',
} as const

type StyleName = keyof typeof OPEN

function paint(style: StyleName, text: string): string {
  if (!text) return text
  if (!colorEnabled()) return text
  const open = OPEN[style]
  const close = CLOSE[style]
  // 与 chalk 一致：换行处闭合再重开，避免跨行样式溢出
  if (text.includes('\n')) return open + text.split('\n').join(close + '\n' + open) + close
  return open + text + close
}

export const ansi = {
  red: (t: string): string => paint('red', t),
  yellow: (t: string): string => paint('yellow', t),
  green: (t: string): string => paint('green', t),
  blue: (t: string): string => paint('blue', t),
  dim: (t: string): string => paint('dim', t),
  inverse: (t: string): string => paint('inverse', t),
}
