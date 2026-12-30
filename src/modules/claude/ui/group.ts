// src/modules/claude/ui/group.ts
// claude 域的展示描述符：组名 / 别名 / 一句话说明。
//
// 与 index.ts 的分工：index.ts 负责**装配**（把 TOML 命令挂上去），本文件只回答
// 「这个域在终端里怎么自称」。展示信息与执行信息分开，改文案不碰装配。
export const CLAUDE_GROUP = {
  name: 'claude',
  alias: 'c',
  description: 'Claude Code CLI 包装',
} as const
