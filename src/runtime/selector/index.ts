// src/runtime/selector/index.ts
// Raw keyboard selector orchestration。模块顶层不挂 stdin listener；每次调用独占后完整释放。
// selectInternal 是唯一会话实现；selectGroupCommand / selectRegistryAlias 是条目适配层。
import { emitKeypressEvents } from 'readline'
import type { Writable } from 'stream'
import type { GroupCommandEntry } from '../registry.js'
import type { RegistryItem } from '../../shared/registry-types.js'
import { createSelectorRenderer } from './render.js'
import {
  createSelectorItems, createAliasItems, createChoiceItems, createSelectorState, reduceSelector,
  type SelectorItem, type SelectorKey,
} from './state.js'

export type SelectorInput = NodeJS.ReadableStream & {
  isTTY?: boolean
  setRawMode?: (enabled: boolean) => void
  ref?: () => void
  unref?: () => void
}

export type SelectorOutput = Writable & {
  isTTY?: boolean
  rows?: number
  columns?: number
}

export interface SelectorIO { input: SelectorInput; output: SelectorOutput }

function mapKey(str: string, key: { name?: string; ctrl?: boolean; meta?: boolean; sequence?: string }): SelectorKey | null {
  if (key.ctrl && key.name === 'c') return { type: 'cancel' }
  if (key.name === 'up' || key.name === 'down') return { type: key.name }
  if (key.name === 'return' || key.name === 'enter') return { type: 'enter' }
  if (key.name === 'escape') return { type: 'escape' }
  if (key.name === 'backspace') return { type: 'backspace' }
  if (key.ctrl) return null
  // 字符来源：有些终端/TUI raw mode 走 str=空 + sequence；某些走 str；某些是 key.name='c'
  // 但字符内容出现在 sequence。统一合并两个候选。
  const candidate = str || (key.sequence ?? '')
  if (!candidate) return null
  return { type: 'character', value: candidate }
}

// 唯一 raw 会话：生命周期与 SIGINT 屏蔽/恢复都在这里；条目来源由调用方传入。
async function selectInternal(
  items: SelectorItem[],
  title: string,
  io: SelectorIO = { input: process.stdin, output: process.stdout },
): Promise<SelectorItem | undefined> {
  const { input, output } = io
  const setRawMode = input.setRawMode
  if (!input.isTTY || !output.isTTY || !setRawMode) throw new Error('选择器需要 TTY')
  const renderer = createSelectorRenderer(output)
  let state = createSelectorState(items, Math.max(5, (output.rows ?? 16) - 7))
  let settled = false
  let keypressHandler: ((str: string, key: Record<string, unknown>) => void) | null = null
  let closeHandler: (() => void) | null = null
  const prevSigint = process.listeners('SIGINT').slice()

  return new Promise<SelectorItem | undefined>((resolve, reject) => {
    const finish = (value?: SelectorItem) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const onKeypress = (str: string, key: Record<string, unknown>) => {
      try {
        const mapped = mapKey(str, key)
        if (!mapped) return
        const result = reduceSelector(state, mapped)
        if (result.type === 'selected') finish(result.item)
        else if (result.type === 'cancelled') finish()
        else { state = result.state; renderer.render(state, title) }
      } catch (e) { reject(e) }
    }
    const onClose = () => finish()

    keypressHandler = onKeypress
    closeHandler = onClose
    process.removeAllListeners('SIGINT')
    try {
      emitKeypressEvents(input)
      input.setEncoding?.('utf-8')
      input.on('keypress', onKeypress)
      input.once('end', onClose)
      input.once('close', onClose)
      input.ref?.()
      setRawMode.call(input, true)
      input.resume?.()
      renderer.render(state, title)
    } catch (e) {
      reject(e)
    }
  }).finally(() => {
    if (keypressHandler) input.off('keypress', keypressHandler)
    if (closeHandler) {
      input.off('end', closeHandler)
      input.off('close', closeHandler)
    }
    try { setRawMode.call(input, false) } finally {
      renderer.clear()
      renderer.restore()
      input.pause?.()
      input.unref?.()
      for (const l of prevSigint) process.on('SIGINT', l)
    }
  })
}

export async function selectGroupCommand(
  title: string,
  entries: GroupCommandEntry[],
  io?: SelectorIO,
): Promise<GroupCommandEntry | undefined> {
  const picked = await selectInternal(createSelectorItems(entries), title, io)
  return picked ? (picked.value as GroupCommandEntry) : undefined
}

export async function selectRegistryAlias(
  title: string,
  items: RegistryItem[],
  io?: SelectorIO,
): Promise<RegistryItem | undefined> {
  if (items.length === 0) return undefined
  const picked = await selectInternal(createAliasItems(items), title, io)
  return picked ? (picked.value as RegistryItem) : undefined
}

// 通用单层选项选择（argChoices 用）：与命令/alias 选择器同一套上下箭头交互。
export async function selectChoice<T>(
  title: string,
  choices: { label: string; value: T }[],
  io?: SelectorIO,
): Promise<T | undefined> {
  if (choices.length === 0) return undefined
  const picked = await selectInternal(createChoiceItems(choices), title, io)
  return picked ? (picked.value as T) : undefined
}
