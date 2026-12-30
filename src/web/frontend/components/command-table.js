// src/web/frontend/components/command-table.js
// 命令列表：渲染 / 过滤 / 勾选 / 复制 / 启动 / 批量删除。
import { $, api, esc } from './api.js'
import { state } from '../state.js'
import { setRefresher } from './reload.js'
import { openEdit } from './edit-modal.js'

/** 拉取命令表并重绘（后端不可达时降级为「未连接」）。 */
export async function load() {
  try {
    const d = await api('/api/commands')
    state.items = d.items
  } catch (e) {
    $('#output').textContent = '未连接'
    state.items = []
  }
  render()
}

function visible() {
  const q = ($('#search').value || '').trim().toLowerCase()
  return state.items.filter(i => !q ||
    i.alias.toLowerCase().includes(q) || (i.space || 'dev').toLowerCase().includes(q) ||
    (i.target || '').toLowerCase().includes(q) ||
    (i.desc || '').toLowerCase().includes(q) || (i.tags || []).join(',').toLowerCase().includes(q))
}

function render() {
  const list = visible()
  const selected = state.selected
  const body = $('#rows')
  body.innerHTML = list.map(i => {
    const builtin = !!i.builtin
    const actions = builtin
      ? `<button class="btn sm act-copy" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" title="复制 jc &lt;space&gt; &lt;cmd&gt;"><span class="copy-txt">jc ${esc(i.space)} ${esc(i.alias)}</span></button>`
      : `<button class="btn sm act-copy" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" title="复制 jc &lt;space&gt; &lt;cmd&gt;"><span class="copy-txt">jc ${esc(i.space)} ${esc(i.alias)}</span></button>
          <button class="btn sm primary act-run" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">启动</button>
          <button class="btn sm act-edit" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">编辑</button>
          <button class="btn sm danger act-del" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">删除</button>`
    return `
      <tr class="${selected.has(i.space + '/' + i.alias) ? 'sel' : ''}" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}">
        <td>${builtin ? '' : `<input type="checkbox" class="ck" data-alias="${esc(i.alias)}" data-space="${esc(i.space)}" ${selected.has(i.space + '/' + i.alias) ? 'checked' : ''}>`}</td>
        <td class="mono" style="font-size:11px;color:var(--ink-2)">${esc(i.space)}${builtin ? ' <span class="tag">内置</span>' : ''}</td>
        <td><div class="alias">${esc(i.alias)}</div><div class="desc">${esc(i.desc)}</div></td>
        <td><div class="target" title="${esc(i.target)}">${esc(i.target)}</div></td>
        <td><span class="tag type">${esc(i.type)}</span></td>
        <td>${(i.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</td>
        <td class="mono" style="font-size:11px;color:var(--mid)">${esc(i.strategy)}</td>
        <td><div class="row-actions">${actions}</div></td>
      </tr>`
  }).join('') || `<tr><td colspan="8" style="text-align:center;color:var(--mid);padding:22px">${state.items.length ? '无匹配命令' : '列表为空，用右上角「＋ 添加」或「＋ 批量添加」开始'}</td></tr>`
  $('#statCount').textContent = state.items.length
  $('#statSpace').textContent = new Set(state.items.map(i => i.space || 'dev')).size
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
  $('#output').textContent = ''
  try {
    const d = await api('/api/commands/run', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ space, name: alias })
    })
    const r = d.result
    $('#output').textContent = `[${alias}] exit=${r.exit} elapsed=${r.elapsedMs}ms` +
      (r.error ? '\n' + r.error : '') +
      (r.stdout ? '\n' + r.stdout : '') +
      (r.stderr ? '\n' + r.stderr : '')
  } catch (e) {
    $('#output').textContent = '失败: ' + e.message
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
    await load()
    $('#output').textContent = '已删 1'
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
  await load()
  $('#output').textContent = '已删 ' + n
})

setRefresher(load)
