// tests/runtime/action-cli-args.test.ts
// CLI 侧的 argv → action 入参映射（#13 补的表达式）：
//   必填/可选/变长位置参、布尔旗标、带值旗标（--k v / --k=v）、kebab→camel、
//   同名旗标聚成数组、`--` 之后的透传、未知旗标与缺参的错误面。
import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import type { BoundAction } from '../../src/runtime/action-decorator.js'
import { runActionCliHit, usageOf } from '../../src/runtime/action-cli.js'

function fakeAction(over: Partial<BoundAction> = {}): BoundAction {
  return {
    id: 'probe',
    module: 'probe',
    cli: [],
    http: null,
    input: z.looseObject({}),
    run: (input: unknown) => input,
    ...over,
  } as BoundAction
}

/** 跑一次 CLI 映射，把 action 收到的入参（= 解析结果）抓出来。 */
async function capture(action: BoundAction, rest: string[], path: string[] = ['x']): Promise<Record<string, unknown>> {
  let captured: Record<string, unknown> = {}
  const probe: BoundAction = { ...action, render: (r: unknown) => { captured = r as Record<string, unknown> } }
  await runActionCliHit({ action: probe, path, rest })
  return captured
}

describe('action CLI 参数映射', () => {
  it('必填位置参按声明顺序落位', async () => {
    const out = await capture(fakeAction({ args: ['space', 'name', 'target'] }), ['dev', 'hello', 'echo hi'])
    expect(out).toMatchObject({ space: 'dev', name: 'hello', target: 'echo hi' })
  })

  it('可选位置参缺省时不传', async () => {
    const action = fakeAction({ optionalArgs: ['space'] })
    const out = await capture(action, [])
    expect(out.space).toBeUndefined()
    const out2 = await capture(action, ['dev'])
    expect(out2.space).toBe('dev')
  })

  it('变长位置参（名字以 ... 结尾）收集剩余全部', async () => {
    const out = await capture(fakeAction({ args: ['space', 'name...'] }), ['dev', 'a', 'b', 'c'])
    expect(out.space).toBe('dev')
    expect(out.name).toEqual(['a', 'b', 'c'])
  })

  it('布尔旗标：出现即 true；带值旗标吃下一个 token 或 =值', async () => {
    const action = fakeAction({ flags: ['force'], valueFlags: ['target'] })
    const out = await capture(action, ['--force', '--target', 'echo hi'])
    expect(out.force).toBe(true)
    expect(out.target).toBe('echo hi')
    const out2 = await capture(action, ['--target=echo yo'])
    expect(out2.target).toBe('echo yo')
  })

  it('kebab 旗标名归一成 camelCase', async () => {
    const out = await capture(fakeAction({ valueFlags: ['failPolicy'] }), ['--fail-policy', 'stop'])
    expect(out.failPolicy).toBe('stop')
  })

  it('同名带值旗标重复出现 → 聚成数组', async () => {
    const out = await capture(fakeAction({ valueFlags: ['tags'] }), ['--tags', 'a', '--tags', 'b'])
    expect(out.tags).toEqual(['a', 'b'])
  })

  it('-- 之后的 token 原样透传给被调命令', async () => {
    const out = await capture(
      fakeAction({ args: ['space', 'name'], optionalArgs: ['args...'] }),
      ['dev', 'hello', '--', '--host', '--port', '3000'],
    )
    expect(out.args).toEqual(['--host', '--port', '3000'])
  })

  it('错误面：未知旗标 / 缺必填位置参 → INVALID_INPUT + 用法提示', async () => {
    const action = fakeAction({ flags: ['force'] })
    await expect(runActionCliHit({ action, path: ['x'], rest: ['--nope'] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    const need = fakeAction({ args: ['id'] })
    await expect(runActionCliHit({ action: need, path: ['x'], rest: [] })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('usageOf 把带值旗标渲染成 [--k <值>]', () => {
    const action = fakeAction({ args: ['id'], flags: ['force'], valueFlags: ['target'] })
    expect(usageOf(action, ['ns', 'add'])).toBe('用法: jc ns add <id> [--force] [--target <值>]')
  })
})
