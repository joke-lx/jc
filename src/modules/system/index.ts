// src/modules/system/index.ts
// system 模块（对齐 nx-kv modules/<domain>/index.ts = 只做装配）：
// action 类清单由 gen:manifest 扫 actions/ 生成（actions/_manifest.generated.ts），
// 本文件不手工列举 action 类——加一条 action = 新建一个文件 + 跑一次生成。
import { container } from '../../runtime/container.js'
import { zodActionsOf, type BoundAction } from '../../runtime/action-decorator.js'
import { ACTIONS } from './actions/_manifest.generated.js'

/** system 域的对外动作（ApiRouter / action 注册表从这里拿）。 */
export const systemActions: BoundAction[] = ACTIONS.flatMap(Cls => zodActionsOf(container.create(Cls), 'system'))
