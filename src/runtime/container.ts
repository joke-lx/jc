// src/runtime/container.ts
// IoC 容器：依赖的**注册与解析**都在这里，业务代码只声明「我需要什么」。
// 对齐 nx-kv src/runtime/container.ts 的形态（Container + DependencyMap + 进程级单例）。
//
// 为什么需要它（而不是各处直接 import）：
//   - **依赖点集中**：谁提供「配置」「service 层」在一处登记，改实现不改调用方；
//   - **可替换**：测试可以 new 一个自己的容器塞临时实现，而不是逐个改 import；
//   - **懒加载**：service 层会打开 SQLite，冷启动不该为用不到的命令目录付 IO 成本
//     （#5 §3 启动提速口径），所以它注册的是工厂函数而不是实例。
//
// 类型安全：key 与值类型由 **DependencyMap** 接口约束——
//   get('config') 的返回类型自动推导；key 拼错 / 值类型不匹配，编译期即红。
import * as configModule from '../shared/config-store.js'
import type * as configTypes from '../shared/config-store.js'
import type { Services } from '../modules/commands/service.js'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 项目级依赖清单：key → 类型。新依赖在此加字段。 */
export interface DependencyMap {
  /** 本机配置（shared/config-store 的服务函数集；测试可注册临时实现）。 */
  config: typeof configTypes
  /** 命令目录 service 层（懒加载工厂：调用时才打开 SQLite）。 */
  services: () => Promise<Services>
  /** 包信息（name/version/build/reused，/api/bootstrap 认领签名用；向上找 je-cd 的 package.json）。
   *  build = 构建指纹（src 内容哈希，构建时写在 dist/build-stamp.txt）：dev 启动器据此
   *  判断端口上跑着的面板是不是**当前源码**构建出来的。
   *  reused = 本面板是否由 dev 启动器显式拉起（JC_DEV_REUSE_MARK）：避免 dev 启动器
   *  误接管本机别处跑着的面板（另一个工作区 / 正式安装实例）。 */
  appInfo: () => { name: string; version: string; build: string; reused: boolean }
}

/** 包根：runtime 所在目录向上找 name 是 'je-cd' 的 package.json（dist 与 src 均适用）。 */
function findPkgRoot(): string | null {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 8; i++) {
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as { name?: string; version?: string }
        if (pkg.name === 'je-cd') return dir
      } catch { /* 继续向上 */ }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

const PKG_ROOT = findPkgRoot()

/** 构建指纹：**进程启动时读一次**（模块加载即进程启动）。
 *  必须是启动时快照而不是每次请求现读：产物被重建后文件会变，但本进程内存里跑的还是
 *  旧代码，现读会把旧代码谎报成新代码。 */
const BUILD_STAMP = (() => {
  if (!PKG_ROOT) return ''
  try {
    return readFileSync(join(PKG_ROOT, 'dist', 'build-stamp.txt'), 'utf-8').trim()
  } catch {
    return ''
  }
})()

/** dev 启动器拉起的实例带 JC_DEV_REUSE_MARK（见 scripts/dev.mjs）：只在启动期读一次。 */
const DEV_REUSED = process.env.JC_DEV_REUSE_MARK === '__JC_DEV_REUSE__1'

/** 包信息实现：name 固定 'jc'（CLI 对外名，认领签名契约，scripts/dev.mjs 据此判定端口归属）；
 * version 取 package.json；build 取构建指纹；reused 标记本进程是否 dev 启动器所起。 */
function readAppInfo(): { name: string; version: string; build: string; reused: boolean } {
  if (!PKG_ROOT) return { name: 'jc', version: '', build: BUILD_STAMP, reused: DEV_REUSED }
  try {
    const pkg = JSON.parse(readFileSync(join(PKG_ROOT, 'package.json'), 'utf-8')) as { version?: string }
    return { name: 'jc', version: pkg.version || '', build: BUILD_STAMP, reused: DEV_REUSED }
  } catch {
    return { name: 'jc', version: '', build: BUILD_STAMP, reused: DEV_REUSED }
  }
}

export class Container {
  private readonly providers = new Map<keyof DependencyMap, unknown>()

  /** 注册一个依赖（后注册覆盖先注册）。链式返回自己，便于一行装配。 */
  register<K extends keyof DependencyMap>(key: K, value: DependencyMap[K]): this {
    this.providers.set(key, value)
    return this
  }

  /** 取依赖；key 拼错编译期即红，没注册就运行时报错并点名 key。 */
  get<K extends keyof DependencyMap>(key: K): DependencyMap[K] {
    if (!this.providers.has(key)) {
      throw new Error(
        `依赖未注册: ${String(key)}（已注册: ${[...this.providers.keys()].join(', ') || '无'}）`,
      )
    }
    return this.providers.get(key) as DependencyMap[K]
  }

  /** 实例化一个以 Container 为构造参数的类（action 类的统一创建入口，对齐 nx-kv container.create）。 */
  create<T>(Ctor: new (deps: Container) => T): T {
    return new Ctor(this)
  }
}

/** 进程级默认容器：共享依赖在这里注册一次，全项目可用。 */
export const container = new Container()
  .register('config', configModule)
  .register('appInfo', readAppInfo)
  .register('services', async () => {
    const { openServices } = await import('../modules/commands/service.js')
    return openServices()
  })
