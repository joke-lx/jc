// src/web/frontend/components/space-options.js
// 空间下拉选项渲染：编辑弹窗与批量添加弹窗共用，避免自由文本空间制造孤儿空间。
import { $, esc } from './api.js'
import { state } from '../state.js'

/** 按 /api/namespaces 重绘所有空间 <select>（保留当前值）。 */
export function renderSpaceOptions() {
  const opts = state.namespaces.map(n =>
    `<option value="${esc(n.id)}">${esc(n.id)}${n.builtin === 1 ? '（内置）' : ''}</option>`).join('')
  document.querySelectorAll('select[data-space-select]').forEach(sel => {
    const prev = sel.value
    sel.innerHTML = opts
    if (prev && state.namespaces.some(n => n.id === prev)) sel.value = prev
  })
}

/** 打开弹窗时把下拉定位到期望空间（优先当前筛选空间）。 */
export function setSpaceValue(id) {
  const sel = $('#fSpace')
  if (!sel) return
  const want = id && state.namespaces.some(n => n.id === id) ? id : null
  sel.value = want || (state.namespaces.some(n => n.id === 'dev') ? 'dev' : (state.namespaces[0]?.id || ''))
}
