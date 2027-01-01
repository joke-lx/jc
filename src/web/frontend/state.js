// src/web/frontend/state.js
// 面板共享状态：命令表 + 选中集合 + 正在编辑的键 + 空间列表/当前筛选空间。
//
// 原来这些变量活在一个 IIFE 里；拆成 ESM 组件后提到本模块，组件之间共享同一份引用。
export const state = {
  /** /api/commands 返回的命令行（面板的主数据）。 */
  items: [],
  /** 已勾选的命令键（`<space>/<alias>`）。 */
  selected: new Set(),
  /** 正在编辑的命令键（null = 新建）。 */
  editingKey: null,
  /** /api/namespaces 返回的空间行（内置在前，含命令计数）。 */
  namespaces: [],
  /** 当前空间筛选：'' = 全部空间，否则为空间 id。 */
  focusNs: '',
}
