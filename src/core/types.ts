// src/core/types.ts
// TOML 化声明式命令模型的共享类型。
//
// 这是"命令注册表"的真相来源：builtin.toml 里的 [[command]] 记录长什么样、
// dispatch 怎么消费、Capability 的 run 拿到的 Ctx 是什么，全部以这个文件为准。
//
// 与 src/runtime/types/module.ts 的关系：
// - TOMLCommand 是命令注册表的唯一条目形态（Command class 已在阶段 4 后删除）。
// - cli/types.ts 的 Group / Category 直接消费 TOMLCommand[]。

export interface Param {
  name: string
  type: 'string' | 'int'
  required?: boolean
}

// w 组的展示分组（[[category]] 记录）。命令通过 command.category 指向它。
export interface TOMLCategory {
  name: string
  // 所属 group（当前只有 w 用 category 分组）。
  group: string
  description: string
}

export interface TOMLCommand {
  // 必填：命令名 + 所属 group + 一句话描述。
  name: string
  group: string
  description: string
  // 执行逻辑的插槽：指向 capabilities 注册表里的能力名。
  // hook 是能力名（如 'spawn' / 'proc.kill'），与命令位置（group/name）解耦。
  hook: string
  // hook 的配置。形态由 hook 决定（spawn 读 { bin, args }，open 读 { target }），
  // 但字段名固定为 with，校验只有一条路径 capability.parse(cmd.with)。
  with?: unknown
  // 展示元数据：含 {cli} 占位符，渲染时由 output.ts 的 cliText() 替换。
  examples?: string[]
  helpText?: string
  // 命名参数绑定。无 params = argv 全量透传；有 params = named 绑定 + {{@rest}} 兜底。
  params?: Param[]
  // 附加命令名（router 按 name 或 alias 匹配）。
  alias?: string[]
  // 危险级别：'destructive' 触发 ctx.confirm（dispatch 统一拦截，Capability 无机会绕过）。
  danger?: 'safe' | 'destructive'
  // 平台门禁：如 ['win32']；空 = 全平台。
  platform?: string[]
  // 禁用：false 时 dispatch 拒绝执行。
  enabled?: boolean
  // w 组的展示分组（tools/pwr/task/wsl 等）。group index 按此路由到 Category。
  category?: string
  // 相关命令链接（单命令帮助的 "相关" 段）。含 {cli} 占位符。
  related?: string[]
  // danger 确认的定制文案（可选）。缺省用 dispatch 的默认 "确认执行 X?"。
  // 用于 mgr rm/rename、w file rm 等需要保留原定制文案的危险命令。
  confirmText?: string
  // REPL/selector 专用提示：执行前需从 registry 选一个已注册 alias，注入为 args[0]。
  // 仅 REPL+TTY 路径消费；dispatch / 非交互 CLI 完全忽略——mgr handlers 仍保留
  // 各自的缺参 prompt 回退（直接敲 `jc mgr rename` 仍走原交互）。
  registryAliasRequired?: boolean
  // REPL/selector 专用：离散子选项选择器（如 mgr config 的 path / init）。
  // 选中命令后用 promptChoice 让用户选一个选项，其 value 注入 argv 首位；
  // 后续参数（如 init 的 --dir）交给 handler 现有的缺参交互。仅 REPL+TTY 消费。
  argChoices?: ArgChoice[]
}

// 命令的交互子选项：value 注入 argv，label 显示给用户。
export interface ArgChoice {
  value: string
  label: string
  // 可选：选中该项后用 prompt() 问一个参数，追加到 argv（如 cname set 的新名字）。
  // 没有 argPrompt 的选项（如 config path）直接以 value 执行。
  argPrompt?: string
}

// dispatch 的上下文：Capability.run 唯一能接触的外部契约。
// dryRun / confirm / audit 由 dispatch 注入，Capability 不自己实现。
export type Ctx = {
  dryRun: boolean
  confirm: (msg: string) => Promise<boolean>
  audit: (hook: string, args: string[]) => void
}
