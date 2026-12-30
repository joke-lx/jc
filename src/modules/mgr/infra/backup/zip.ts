// src/modules/mgr/infra/backup/zip.ts
// 薄包装 adm-zip：把所有 zip 读写收敛到这里，将来想换底层库只动这一个文件。
//
// 为什么需要包装层：
// 1. adm-zip 的 API 是同步的（读 / 写都是阻塞 IO），对 <10MB 的配置级 zip 完全够用。
//    不引入 async I/O 反而让 backup/restore 的错误处理更直白（try/catch 即边界）。
// 2. 把 path 规范化（forward slashes）收敛在写入端，restore 时统一用 bundledAs 做 key。
// 3. type-only 引用避免给测试强加 adm-zip 类型（如果哪天换库）。
//
// #5 轮启动提速：adm-zip 改成「用到才加载」（dynamic import）。
// 之前是模块顶层 static import —— 意味着每次启动 jc 都要为「可能永远用不到的 zip 功能」
// 付出一次模块初始化成本（本机实测约 +50ms，见 docs/2026-12-29-jc-round5-design.md）。
// 影响面被刻意压到最小：
//   - 只有「需要构造 zip 实例」的两处变成 async：createZip / openZip。
//     它们的调用点（mgr backup / mgr restore）本来就在 async 函数里，签名变化不外溢。
//   - 拿到实例之后的读 / 写条目仍是同步的（此时不需要库本身，只有实例）。
import { readFileSync, existsSync } from 'fs'

// 类型：adm-zip 的类型声明是 CJS 风格（export = Class），type-only 引入即可，
// 不产生任何运行时 import。AdmZip 作为类型 = 实例类型；typeof AdmZip = 构造函数类型。
import type AdmZip from 'adm-zip'

type AdmZipInstance = AdmZip
type AdmZipCtor = typeof AdmZip

/** 懒加载 adm-zip 构造函数（Node 缓存模块，第二次起几乎零成本）。 */
async function loadAdmZip(): Promise<AdmZipCtor> {
  const mod = await import('adm-zip')
  // CJS 互操作：动态 import 的 namespace 上，default 即 module.exports（即构造函数）。
  return (mod as unknown as { default: AdmZipCtor }).default
}

/** 把 exec/source 里的 Windows 反斜杠归一为正斜杠，存到 zip 内。 */
export function toZipPath(p: string): string {
  return p.replace(/\\/g, '/')
}

/** 从 zip 里读出 utf-8 文本条目。缺失抛错。 */
export function readTextEntry(zip: AdmZipInstance, name: string): string {
  const entry = zip.getEntry(name)
  if (!entry) throw new Error(`zip 缺少条目: ${name}`)
  return entry.getData().toString('utf-8')
}

/** zip 内是否存在某条目（路径用 zip 内正斜杠形式）。 */
export function hasEntry(zip: AdmZipInstance, name: string): boolean {
  return zip.getEntry(name) !== null
}

/** 把 zip 落到磁盘并返回实例；用于写入流程。 */
export async function createZip(): Promise<AdmZipInstance> {
  const AdmZip = await loadAdmZip()
  return new AdmZip()
}

/** 从磁盘路径加载 zip。文件不存在抛错（让调用方决定怎么报）。 */
export async function openZip(zipPath: string): Promise<AdmZipInstance> {
  if (!existsSync(zipPath)) throw new Error(`zip 不存在: ${zipPath}`)
  const AdmZip = await loadAdmZip()
  // sync 读：zip 是配置级小文件，<10MB 量级，没必要走 stream。
  return new AdmZip(readFileSync(zipPath))
}

/** 把 zip 写到磁盘。 */
export function writeZip(zip: AdmZipInstance, zipPath: string): void {
  zip.writeZip(zipPath)
}
