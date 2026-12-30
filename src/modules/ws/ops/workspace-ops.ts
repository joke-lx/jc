// src/modules/ws/ops/workspace-ops.ts
// 工作区领域操作层：ws 书签（alias → 本地路径）的全部读写入口。
//
// 存储实现（独立 workspaces.json，刻意不与 mgr registry 共文件）在 infra/store.ts；
// 本层是**域操作口径**——动作层（actions/ws-*.ts）只认这一层，不直接摸存储。
export {
  readWs,
  writeWs,
  getWsItem,
  listWsItems,
  addWsItem,
  removeWsItem,
  editWsItem,
} from '../infra/store.js'
