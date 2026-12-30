// src/runtime/action-decorator.ts
// action 装饰器（对齐 nx-kv src/runtime/action-decorator.ts）：在 ActionBase 子类的方法上声明 action。
//
// 单一通道：全部新业务 action 都走这里——声明（@action 元数据）、契约（zod schema）与
// 实现同文件；模块的 actions 字段由 zodActionsOf(instance) 收集。
//
// 三条实测结论（改前先读，与 nx-kv 一致）：(a) 元数据挂**方法函数**上（WeakMap），挂
// context.metadata 会静默丢失；(b) 装饰器不改方法签名也不给参数推断，value 必须 any 透传；
// (c) 出参默认无 schema——实现即契约。
import type { ZodType } from 'zod'
import { ActionBase } from './action-base.js'
import type { ActionRunMeta } from './action-base.js'

/** CLI 路径声明：单路径 `['ns', 'list']` 或多路径别名 `[['ns','list'],['ns']]`（`jc ns` 裸打）。 */
export type CliPaths = readonly string[] | readonly (readonly string[])[]

/**
 * 装饰式 action 绑定到实例后的公共形状（ApiRouter / CLI runner 的元素类型）。
 */
export interface BoundAction {
  id: string
  module: string
  cli: CliPaths
  /** HTTP 路由：[METHOD, PATTERN]。纯 CLI 命令显式写 null（测试断言两态）。 */
  http: readonly [string, string] | null
  /** 一句话说明，进 help 与面板 */
  summary?: string
  /** 位置参数字段名（按声明顺序消费 argv，对齐 nx-kv meta.args） */
  args?: readonly string[]
  /** 可选位置参数字段名（在必填位置参之后消费，缺省不传） */
  optionalArgs?: readonly string[]
  /** 布尔旗标字段名（--force 等） */
  flags?: readonly string[]
  /** 带值旗标字段名（--target "…" 形态，同名重复聚成数组） */
  valueFlags?: readonly string[]
  /** 输入 schema：CLI 与 HTTP 共用的真相源（运行时校验 + 归一化的依据）。 */
  input: ZodType
  run: (input: unknown, meta?: ActionRunMeta) => unknown
  /** CLI 人读渲染（HTTP 不用——面板拿 JSON 走 respond）。参数用 any：渲染普遍要读结果字段，
   * unknown 会让属性访问整片红（对齐 nx-kv 的同款取舍）。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render?: (result: any) => void
  /** HTTP 响应映射：run 的返回值 → 响应体。缺省 `{ ok: true, data }`（对齐 nx-kv 信封）。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  respond?: (result: any) => unknown
}

export interface ActionMeta {
  /** 全局唯一 id，编成 `模块.动作`（如 `commands.ns-add`） */
  id: string
  /** CLI 命令路径的各段（如 ['ns','add']）；多路径别名写 [[a,b],[c,d]] */
  cli: CliPaths
  /** HTTP 路由：[METHOD, PATTERN]。纯 CLI 命令**显式写 null**（测试断言两态） */
  http?: readonly [string, string] | null
  /** 一句话说明 */
  summary?: string
  /** 位置参数字段名（按声明顺序消费 argv） */
  args?: readonly string[]
  /** 可选位置参数字段名（必填位置参之后） */
  optionalArgs?: readonly string[]
  /** 布尔旗标字段名 */
  flags?: readonly string[]
  /** 带值旗标字段名（--name 值 / --name=值） */
  valueFlags?: readonly string[]
  /** 输入 schema：CLI 与 HTTP 共用的真相源 */
  input: ZodType
  /** CLI 人读渲染（参数 any：见 BoundAction.render 注） */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render?: (result: any) => void
  /** HTTP 响应映射；缺省 `{ ok: true, data }` */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  respond?: (result: any) => unknown
}

/** 装饰器元数据表：方法函数 → 声明。WeakMap 不阻止方法被 GC。 */
const META = new WeakMap<object, ActionMeta>()

/**
 * 标注一个 action 方法。用法：
 *
 * ```ts
 * export class NsAddAction extends ActionBase<typeof input> {
 *   @action({ id: 'commands.ns-add', cli: ['ns', 'add'], http: ['POST', '/api/namespaces'],
 *             summary: '…', input, args: ['id'] })
 *   override async run(ctx: ActionInput<this['_input']>) { … }
 * }
 * ```
 */
export function action<S extends ZodType>(meta: Omit<ActionMeta, 'input'> & { input: S }) {
  // value 用 any：入参注解 `ActionInput<this['_input']>` 是 this 依赖类型，出了类
  // 声明不可解析——静态类型由声明自持，这里只收元数据 + 运行期 kind 校验。
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return function (value: any, context: { kind: string }): any {
    if (context.kind !== 'method') {
      throw new Error(`@action 只能标注方法（收到 kind=${context.kind}）`)
    }
    META.set(value as unknown as object, meta)
    return value
  }
}

/** 读方法上的 @action 元数据；没标注过返回 undefined。 */
export function actionMetaOf(method: object): ActionMeta | undefined {
  return META.get(method)
}

/** 模块 id（装配时注入，BoundAction.module 的来源）。 */
export interface ZodBoundAction extends BoundAction {}

/**
 * 从一个 ActionBase 实例收集全部 @action 标注的方法，装成 BoundAction 数组。
 * 模块 index.ts 只做这一步装配（对齐 nx-kv zodActionsOf）。
 */
export function zodActionsOf(instance: ActionBase<ZodType>, module: string): BoundAction[] {
  const proto = Object.getPrototypeOf(instance) as object
  const out: BoundAction[] = []
  for (const key of Object.getOwnPropertyNames(proto).sort()) {
    if (key === 'constructor') continue
    const method = (proto as Record<string, unknown>)[key] as object | undefined
    if (typeof method !== 'function') continue
    const meta = actionMetaOf(method)
    if (!meta) continue
    const bound = Object.create(instance) as Record<string, (...args: unknown[]) => unknown>
    out.push({
      id: meta.id,
      module,
      cli: meta.cli,
      http: meta.http ?? null,
      summary: meta.summary,
      args: meta.args,
      optionalArgs: meta.optionalArgs,
      flags: meta.flags,
      valueFlags: meta.valueFlags,
      input: meta.input,
      run: (input, runMeta) => bound[key]!(input, runMeta),
      render: meta.render,
      respond: meta.respond,
    })
  }
  return out
}
