// src/modules/mgr/paths.ts
// mgr 域的路径权威：registry.json 的物理位置。
//
// 路径解析规则（env 覆盖 → XDG → 平台默认）在 shared/registry-paths.ts（跨域纯函数）；
// 本文件是**域的对外口径**——域内代码一律从这里取路径。
export { getRegistryPath, ensureRegistryDir } from '../../shared/registry-paths.js'
