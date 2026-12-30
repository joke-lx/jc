// src/modules/mgr/ops/registry-ops.ts
// 注册表领域操作层：jc mgr 组对 registry.json 的全部读写入口。
//
// 存储实现（单文件 JSON store + tmp/rename 原子写）在 infra/registry-store.ts；
// 本层是**域操作口径**——动作层（actions/mgr-*.ts）只认这一层，不直接摸存储。
// 别名规则、类型映射等域知识因此有唯一落点（shared/registry-types.ts / registry-validate.ts）。
export {
  readRegistry,
  writeRegistry,
  getItem,
  listItems,
  addItem,
  removeItem,
  renameItem,
  updateItemVerifiedAt,
} from '../infra/registry-store.js'
