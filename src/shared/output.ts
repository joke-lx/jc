// src/shared/output.ts
// 输出原语：颜色化的错误 / 警告 / 成功提示，以及 `{cli}` 占位符替换。
//
// 与 help.ts 的分工：help 负责「帮助长什么样」，output 只提供「怎么上色 / 怎么插值」。
import { ansi } from './color.js'
import { getCliNameInfo } from './config-store.js'
import { CLI_TOKEN } from './meta.js'

// groupName / subCmd are dead — exported but unused (删)
export const error = ansi.red
export const warning = ansi.yellow
export const success = ansi.green

// 运行时从 config + env 读取当前 CLI 名。CLI_NAME 是动态值，import-time 不能冻结。
// ansi.red 每次调用产生新 string；不在 hot path 上。
export function getStyledCliName(): string {
  return ansi.red(getCliNameInfo().name)
}

// 把模板里的 {cli} 占位符替换成当前 CLI 名。
// 占位符来自 CLI_TOKEN（src/shared/meta.ts）；class 字段 `${this.bin}` 求值成 `{cli}`，
// handler 用法串里也写 `{cli}` 字面。两者进入 renderer 前形态相同。
// 漏过本函数的字段会显示字面 `{cli}`——响亮失败，一眼是 bug。
// 用 replaceAll 字面替换，无需正则 token 边界判断（{cli} 不会出现在 /jc/ 路径、
// JC_REGISTRY_PATH、jcVersion 等位置）。
export function cliText(template: string): string {
  return template.replaceAll(CLI_TOKEN, getCliNameInfo().name)
}
