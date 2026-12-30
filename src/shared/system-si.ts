// src/shared/system-si.ts
// systeminformation 的唯一懒加载接缝（#5 轮启动提速）。
//
// 为什么需要它：
// - si 是 jc 启动路径上最重的第三方依赖。#1 实测「静态 import si」的额外成本约 208.8ms，
//   而绝大多数命令（--help / 命令列表 / 复制命令 / 备份）根本不碰硬件信息。
// - 静态 import 让「模块图」在进程启动那一刻就把 si 整包拉进来，付出与命令无关的固定成本。
//
// 做法：static import → 第一次真正需要时才 dynamic import。
// - dynamic import 是异步的，但所有消费方（各 *Manager 的方法）本来就是 async，
//   所以调用链签名不变；adapter.ts 的工厂函数也保持同步（单测依赖这点，不能改成 async）。
// - Node 会缓存已加载模块：第二次起 loadSi() 只剩一次 Promise 解析（~0.01ms）。
// - 失败语义：import 失败会 reject 到调用方，比原来「模块图加载即崩」晚一点，但同样明确。
//
// 边界：本文件只负责「拿到 si 模块对象」，不做任何数据转换；
// 数据归一仍在各 *Manager 内（那是它们与调用方之间的契约）。
export type Si = typeof import('systeminformation')

let cached: Promise<Si> | null = null

export function loadSi(): Promise<Si> {
  if (!cached) {
    cached = import('systeminformation').then(mod => {
      // systeminformation 是 CJS：Node 的 ESM 互操作把 module.exports 放在 default 上。
      const m = mod as unknown as { default?: Si }
      return m.default ?? (mod as unknown as Si)
    })
  }
  return cached
}
