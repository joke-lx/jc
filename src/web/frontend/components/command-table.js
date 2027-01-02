// src/web/frontend/components/command-table.js
// 命令列表：渲染 / 过滤 / 勾选 / 复制 / 启动 / 批量删除。
import { $, api, esc } from './api.js'
import { state } from '../state.js'
import { setRefresher, reloadNamespaces } from './reload.js'
import { openEdit } from './edit-modal.js'
import { openRun } from './terminal-panel.js'

/** 拉取命令表并重绘（后端不可达时降级为空列表）。 */
export async function load() {
  try {
    const d = await api('/api/commands')
    state.items = d.items
  } catch {
    state.items = []
  }
  render()
}

function visible() {
  const q = ($('#search').value || '').trim().toLowerCase()
  const focus = state.focusNs
  return state.items.filter(i => (!focus || (i.space || 'dev') === focus) && (!q ||
    i.alias.toLowerCase().includes(q) || (i.space || 'dev').toLowerCase().includes(q) ||
    (i.target || '').toLowerCase().includes(q) ||
    (i.desc || '').toLowerCase().includes(q) || (i.tags || []).join(',').toLowerCase().includes(q)))
}

function render() {
  const list = visible()
  const selected = state.selected
  const body = $('#rows')
  body.innerHTML = list.map(i => {
    const builtin = !!i.builtin
    // 复制按钮可见文案可能被 ellipsis 截断，title 里给出完整待复制命令，截断也不丢信息。
    const copyText = i.copy || ('jc ' + i.space + ' ' + i.alias)
    const copyTitle = '复制 ' + copyText
    const actions = builtin
      ? `<button class="btn sm act-copy" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" title="${esc(copyTitle)}"><span class="copy-txt">${esc(copyText)}</span></button>`
      : `<button class="btn sm act-copy" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" title="${esc(copyTitle)}"><span class="copy-txt">${esc(copyText)}</span></button>
          <button class="btn sm primary act-run" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">启动</button>
          <button class="btn sm act-edit" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">编辑</button>
          <button class="btn sm danger act-del" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">删除</button>`
    return `
      <tr class="${selected.has(i.space + '/' + i.alias) ? 'sel' : ''}" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">
        <td>${builtin ? '' : `<input type="checkbox" class="ck" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" ${selected.has(i.space + '/' + i.alias) ? 'checked' : ''}>`}</td>
        <td class="mono col-space"><div class="space-line"><span class="space-name" title="${esc(i.space)}">${esc(i.space)}</span>${builtin ? '<span class="tag">内置</span>' : ''}</div></td>
        <td><div class="alias" title="${esc(i.alias)}">${esc(i.alias)}</div><div class="desc" title="${esc(i.desc)}">${esc(i.desc)}</div></td>
        <td><div class="target" title="${esc(i.target)}">${esc(i.target)}</div></td>
        <td><span class="tag type">${esc(i.type)}</span></td>
        <td class="col-tags"><div class="tags-line" title="${esc((i.tags || []).join('、'))}">${(i.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div></td>
        <td class="mono col-strategy">${esc(i.strategy)}</td>
        <td><div class="row-actions">${actions}</div></td>
      </tr>`
  }).join('') || `<tr><td colspan="8" style="text-align:center;color:var(--mid);padding:22px">${state.items.length ? '无匹配命令' : '列表为空，用右上角「＋ 添加」或「＋ 批量添加」开始'}</td></tr>`
  $('#statCount').textContent = visible().length
  $('#statSpace').textContent = state.namespaces.length || new Set(state.items.map(i => i.space || 'dev')).size
  $('#selCount').textContent = selected.size
  $('#batchbar').classList.toggle('show', selected.size > 0)
  const selectable = list.filter(i => !i.builtin)
  const allVisible = selectable.length > 0 && selectable.every(i => selected.has(i.space + '/' + i.alias))
  $('#selectAll').checked = allVisible
}

// 每行复制：内容定稿 jc <space> <cmd>（纯命令，agent 可直接执行定位）；剪贴板失败降级为选中提示
async function copyRow(btn, space, alias) {
  const item = state.items.find(x => x.space === space && x.alias === alias)
  const text = item ? (item.copy || ('jc ' + space + ' ' + alias)) : ('jc ' + space + ' ' + alias)
  let ok = true
  try { await navigator.clipboard.writeText(text) } catch { ok = false }
  if (!ok) {
    const range = document.createRange()
    range.selectNodeContents(btn)
    const sel = getSelection()
    sel.removeAllRanges(); sel.addRange(range)
  }
  const label = btn.querySelector('.copy-txt')
  const prev = label.textContent
  label.textContent = ok ? '已复制' : '请 Ctrl+C'
  btn.classList.add('tr-copied')
  setTimeout(() => { label.textContent = prev; btn.classList.remove('tr-copied') }, 1200)
}

async function runOne(space, alias) {
  // #23：启动走会话面（session:true 即启即回），输出与状态由终端面板逐行呈现。
  // 失败给行内提示（终端面板头部），不再静默 catch。
  try {
    await openRun(space, alias)
  } catch (e) {
    const box = document.getElementById('termNotice')
    if (box) {
      box.textContent = '启动失败: ' + ((e && e.message) || e)
      box.classList.add('show')
    }
  }
}

// ---- 事件绑定 ----
$('#search').addEventListener('input', render)
$('#selectAll').addEventListener('change', e => {
  for (const i of visible().filter(i => !i.builtin)) e.target.checked ? state.selected.add(i.space + '/' + i.alias) : state.selected.delete(i.space + '/' + i.alias)
  render()
})

$('#rows').addEventListener('change', e => {
  if (!e.target.classList.contains('ck')) return
  const key = e.target.dataset.space + '/' + e.target.dataset.alias
  e.target.checked ? state.selected.add(key) : state.selected.delete(key)
  render()
})
$('#rows').addEventListener('click', async e => {
  const btn = e.target.closest('button')
  if (!btn) return
  const alias = btn.dataset.alias
  const space = btn.dataset.space
  if (btn.classList.contains('act-edit')) return openEdit(space, alias)
  if (btn.classList.contains('act-del')) {
    if (!confirm('删除 ' + alias + '？')) return
    await api('/api/commands?space=' + encodeURIComponent(space) + '&name=' + encodeURIComponent(alias), { method: 'DELETE' })
    state.selected.delete(space + '/' + alias)
    await Promise.all([load(), reloadNamespaces()])
    return
  }
  if (btn.classList.contains('act-copy')) return copyRow(btn, space, alias)
  if (btn.classList.contains('act-run')) return runOne(space, alias)
})

$('#btnClearSel').addEventListener('click', () => { state.selected.clear(); render() })
$('#btnBatchDel').addEventListener('click', async () => {
  if (!state.selected.size) return
  const n = state.selected.size
  if (!confirm('删除 ' + n + ' 条？')) return
  const keys = [...state.selected].map(key => {
    const [space, alias] = key.split('/')
    return { space, name: alias }
  })
  await api('/api/commands/batch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'delete', items: keys })
  })
  state.selected.clear()
  await Promise.all([load(), reloadNamespaces()])
})

setRefresher(load)
