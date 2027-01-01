// src/web/frontend/components/reload.js
// 「刷新命令表」的单一出口。
//
// 存在理由：命令表组件（command-table.js）要调用编辑弹窗（edit-modal.js）的 openEdit，
// 而编辑弹窗保存后又要回到命令表刷新 —— 直接互相 import 会形成 ESM 循环依赖。
// 本模块把刷新动作注册成一个回调，双方都只依赖它，依赖方向保持单向。
let refresher = async () => {}
let namespaceRefresher = async () => {}

/** 由命令表组件在初始化时登记刷新实现。 */
export function setRefresher(fn) {
  refresher = fn
}

/** 由空间管理组件在初始化时登记刷新实现。 */
export function setNsRefresher(fn) {
  namespaceRefresher = fn
}

/** 重新拉取命令表并重绘。 */
export function reload() {
  return refresher()
}

/** 重新拉取空间列表并重绘。 */
export function reloadNamespaces() {
  return namespaceRefresher()
}
