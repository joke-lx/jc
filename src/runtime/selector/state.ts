// src/runtime/selector/state.ts
// 纯 selector 状态机：无 I/O、无 chalk、无 process，便于单元测试。
// SelectorItem 泛化为通用项：value 是任意 payload（命令项=GroupCommandEntry，alias 项=RegistryItem），
// searchText/label/meta/description 是渲染与搜索所需的提取字段。
import type { GroupCommandEntry } from '../registry.js'
import type { RegistryItem } from '../../shared/registry-types.js'

export interface SelectorItem<T = unknown> {
  value: T
  searchText: string
  label: string
  description: string
  meta?: string
}

export interface SelectorState {
  allItems: SelectorItem[]
  filteredItems: SelectorItem[]
  query: string
  highlightedIndex: number
  scrollOffset: number
  visibleRows: number
}

export type SelectorKey =
  | { type: 'up' | 'down' | 'enter' | 'escape' | 'cancel' | 'backspace' }
  | { type: 'character'; value: string }

export type SelectorTransition =
  | { type: 'continue'; state: SelectorState }
  | { type: 'selected'; item: SelectorItem }
  | { type: 'cancelled' }

function normalize(value: string): string {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

export function createSelectorItems(entries: GroupCommandEntry[]): SelectorItem<GroupCommandEntry>[] {
  return entries.map(entry => ({
    value: entry,
    label: entry.command.name,
    description: entry.command.description,
    meta: entry.category?.name,
    searchText: normalize([
      entry.command.name,
      ...(entry.command.alias ?? []),
      entry.command.description,
      entry.category?.name ?? '',
      entry.category?.description ?? '',
    ].join(' ')),
  }))
}

export function createAliasItems(items: RegistryItem[]): SelectorItem<RegistryItem>[] {
  return items.map(item => ({
    value: item,
    label: item.alias,
    description: item.desc,
    meta: item.kind,
    searchText: normalize([item.alias, item.kind, item.desc, item.source].join(' ')),
  }))
}

// 通用选项条目（argChoices 用）：value 是选项 payload，搜索按 label。
export function createChoiceItems<T>(choices: { label: string; value: T }[]): SelectorItem<T>[] {
  return choices.map(c => ({
    value: c.value,
    label: c.label,
    description: '',
    searchText: normalize(c.label),
  }))
}

function filterItems(items: SelectorItem[], query: string): SelectorItem[] {
  const terms = normalize(query).split(' ').filter(Boolean)
  if (terms.length === 0) return items
  return items.filter(item => terms.every(term => item.searchText.includes(term)))
}

export function createSelectorState(
  items: SelectorItem[],
  visibleRows: number,
  query = '',
): SelectorState {
  return {
    allItems: items,
    filteredItems: filterItems(items, query),
    query,
    highlightedIndex: 0,
    scrollOffset: 0,
    visibleRows: Math.max(1, visibleRows),
  }
}

function withHighlight(state: SelectorState, highlightedIndex: number): SelectorState {
  let scrollOffset = state.scrollOffset
  if (highlightedIndex < scrollOffset) scrollOffset = highlightedIndex
  if (highlightedIndex >= scrollOffset + state.visibleRows) {
    scrollOffset = highlightedIndex - state.visibleRows + 1
  }
  return { ...state, highlightedIndex, scrollOffset }
}

function withQuery(state: SelectorState, query: string): SelectorState {
  return {
    ...state,
    query,
    filteredItems: filterItems(state.allItems, query),
    highlightedIndex: 0,
    scrollOffset: 0,
  }
}

export function reduceSelector(state: SelectorState, key: SelectorKey): SelectorTransition {
  if (key.type === 'escape' || key.type === 'cancel') return { type: 'cancelled' }
  if (key.type === 'character') return { type: 'continue', state: withQuery(state, state.query + key.value) }
  if (key.type === 'backspace') {
    const points = Array.from(state.query)
    points.pop()
    return { type: 'continue', state: withQuery(state, points.join('')) }
  }
  if (key.type === 'enter') {
    const item = state.filteredItems[state.highlightedIndex]
    return item ? { type: 'selected', item } : { type: 'continue', state }
  }
  const count = state.filteredItems.length
  if (count === 0) return { type: 'continue', state }
  const delta = key.type === 'up' ? -1 : 1
  const next = (state.highlightedIndex + delta + count) % count
  return { type: 'continue', state: withHighlight(state, next) }
}
