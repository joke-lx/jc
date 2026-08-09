// scripts/install-builtin.cjs
// postinstall 钩子：把 dist/core/builtin.toml 拷贝到用户配置目录。
// 路径与 registry.json / config.json 一致（%APPDATA%\jc\ 或 $XDG_CONFIG_HOME/jc/）。
// 若目标已存在则跳过（不覆盖用户修改）。
//
// 跳过条件：
// - JC_SKIP_INSTALL_BUILTIN env：CI 或开发者手动跳过
// - 目标已存在：用户已自定义，不覆盖
// - dist/core/builtin.toml 不存在：开发模式（未 build），跳过不报错
const { existsSync, mkdirSync, copyFileSync } = require('fs')
const { join, dirname } = require('path')

function getBuiltinConfigPath() {
  const explicit = process.env.JC_BUILTIN_TOML_PATH
  if (explicit) return explicit
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg) return join(xdg, 'jc', 'builtin.toml')
  if (process.platform === 'win32') {
    const base = process.env.APPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Roaming')
    return join(base, 'jc', 'builtin.toml')
  }
  const base = join(process.env.HOME || '', '.config')
  return join(base, 'jc', 'builtin.toml')
}

function main() {
  if (process.env.JC_SKIP_INSTALL_BUILTIN) {
    console.log('[jc] skip builtin.toml install (JC_SKIP_INSTALL_BUILTIN)')
    return
  }
  // dist/core/builtin.toml 是包内默认（tsup onSuccess 复制的）。
  const src = join(__dirname, '..', 'dist', 'core', 'builtin.toml')
  if (!existsSync(src)) {
    console.log('[jc] skip builtin.toml install (dist/core/builtin.toml not found — dev mode)')
    return
  }
  const dst = getBuiltinConfigPath()
  // 强制覆盖开关：dev 改了 src/core/builtin.toml 后，npm run build → npm link 路径上
  // 没有覆盖会读到旧盘文件；设 JC_FORCE_INSTALL_BUILTIN=1 强制把最新 dist 同步到盘。
  // 普通用户升级不要设（会盖掉他们的扩展）；开发者本地想"重建命令表"再设。
  const force = !!process.env.JC_FORCE_INSTALL_BUILTIN
  if (existsSync(dst) && !force) {
    console.log(`[jc] builtin.toml already exists at ${dst} — skip (user customization preserved; set JC_FORCE_INSTALL_BUILTIN=1 to overwrite)`)
    return
  }
  mkdirSync(dirname(dst), { recursive: true })
  copyFileSync(src, dst)
  console.log(`[jc] ${force ? 'force-' : ''}installed builtin.toml to ${dst}`)
}

try {
  main()
} catch (e) {
  // postinstall 失败不应阻断 npm install。
  console.warn(`[jc] builtin.toml install skipped: ${e.message}`)
}
