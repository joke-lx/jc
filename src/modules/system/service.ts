// src/modules/system/service.ts
// system 域的业务（对齐 nx-kv modules/<domain>/service.ts）：面板运行面的健康与认领签名。
// 依赖经容器拿（services 懒加载工厂、appInfo 包信息）——本模块无自有存储。
import { container } from '../../runtime/container.js'

export interface SystemService {
  /** 健康面：/api/health 与 /api/ping 同形（legacy 契约保持）。 */
  health(): Promise<{ app: string; store: string; namespaces: number }>
  /** 认领签名：dev 启动器据此判断端口上是否已跑着本项目的面板（data.app 形状对齐 nx-kv）。
   *  app.build = 构建指纹（源码内容哈希）：dev 启动器拿它比对「当前源码」，判断跑着的
   *  面板是不是最新代码，避免复用旧进程；app.reused 标记是否 dev 启动器所起。 */
  bootstrap(): Promise<{ app: { name: string; version: string; build: string; reused: boolean }; store: string }>
}

export function systemService(): SystemService {
  return {
    async health() {
      const svc = await container.get('services')()
      return { app: 'jc', store: svc.dbPath, namespaces: svc.ns.list().length }
    },
    async bootstrap() {
      const svc = await container.get('services')()
      return { app: container.get('appInfo')(), store: svc.dbPath }
    },
  }
}
