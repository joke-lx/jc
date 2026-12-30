// src/modules/commands/paths.ts
// 命令目录域的路径权威：j c.db 的物理位置（#2 §3.4 单点口径）。
//
// 内核实现（core/db/paths.ts）负责 env 优先级；本文件是**域的对外口径**——
// 域内代码一律从这里取路径，不再直接 import core 的路径模块。
//   1. JC_DB —— 最优先（测试/面板隔离用）。
//   2. JC_REGISTRY_STORE —— 旧 JSON 隔离变量；映射为 dirname(<v>)/jc.db
//      （等价 nx-kv NX_KV_LOCALTASK_STORE → nxkv.db）。
//   3. 默认 <JC_HOME>/jc.db，JC_HOME 缺省 homedir()/.jc（#2 §6.4 定稿）。
export {
  DB_FILE_NAME,
  dbPathFromEnv,
  jcHome,
  backupsDirFromEnv,
} from '../../core/db/paths.js'
