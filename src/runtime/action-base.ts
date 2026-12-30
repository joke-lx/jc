// src/runtime/action-base.ts
// action 的抽象基类（对齐 nx-kv src/runtime/action-base.ts）：所有 action 类继承它，依赖经容器拿（IoC）。
//
// 为什么要基类而不是各自构造函数直接收依赖：
//   - 容器 create 的签名统一为 `new (deps: Container) => T`——基类把这条约定固定下来，
//     gen:manifest 收清单时也只需认这一个形状；
//   - 「我需要什么」写在**用点**（`this.deps.get('services')`），而不是构造函数的参数表。
//
// 泛型模板：TInput 定住**入参类型**。子类把 schema 绑在类上，handler 的注解用统一样板
//   `ctx: ActionInput<this['_input']>` 从基类推导——类型只声明一次（schema 常量）。
//   幻影字段 _input + this['…'] 是「注解可写、类型不重述」的唯一通路（TS 对类成员声明
//   没有上下文类型注入通路，override 不从基类取参类型）。
import type { z, ZodType } from 'zod'
import type { Container } from './container.js'

/** handler 入参类型：解析后的形状（z.output，.default 字段必填）。配 `this['_input']` 用。 */
export type ActionInput<S extends ZodType> = z.output<S>

/** run 的第二参：传输通道标记（CLI / HTTP 同一 run，渲染分叉看它）。 */
export interface ActionRunMeta {
  transport?: string
}

export abstract class ActionBase<TInput extends ZodType = ZodType> {
  /**
   * 幻影字段：把 TInput 暴露给子类方法注解里的 `this['_input']`。
   * `declare` 只存在于类型层，不产生任何运行时成员。
   */
  declare readonly _input: TInput

  constructor(protected readonly deps: Container) {}

  /**
   * 唯一的执行入口。子类 override 它并写统一注解
   * `override run(ctx: ActionInput<this['_input']>)`。
   */
  abstract run(input: z.output<TInput>, meta?: ActionRunMeta): unknown
}
