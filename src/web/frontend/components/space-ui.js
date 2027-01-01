// src/web/frontend/components/space-ui.js
// 空间（namespace）管理 UI：工具栏空间选择器 + 管理弹窗 + 新建/重命名表单弹窗。
// 形态参考 nx-kv 的 ns-picker / ns-manage-modal / ns-modal，沿用 jc 现有 token，不照搬 React 侧栏。
import { $, api, esc } from './api.js'
import { state } from '../state.js'
import { setNsRefresher, reload } from './reload.js'
import { renderSpaceOptions } from './space-options.js'

const ALL = ''

/** 当前筛选空间标签（'全部空间' / <id>）。 */
function labelOf(id) {
  if (!id) return '全部空间'
  return state.namespaces.find(n => n.id === id)?.id || id
}

/** 拉取 /api/namespaces 并重绘选择器与管理列表。 */
export async function loadNamespaces() {
  try {
    const d = await api('/api/namespaces')
    state.namespaces = d.items || []
  } catch {
    state.namespaces = []
  }
  // 聚焦空间被删掉时退回「全部空间」，避免留下空筛选。
  if (state.focusNs && !state.namespaces.some(n => n.id === state.focusNs)) state.focusNs = ALL
  renderPicker()
  renderManage()
  renderFormHint()
  renderSpaceOptions()
  return reload()
}

/** 切换筛选空间并刷新命令表。 */
export function setFocusNs(id) {
  state.focusNs = id || ALL
  closePop()
  renderPicker()
  renderManage()
  reload()
}

/** 打开添加命令弹窗时默认落到当前筛选空间（无筛选则 dev）。 */
export function defaultSpace() {
  return state.focusNs || (state.namespaces.some(n => n.id === 'dev') ? 'dev' : (state.namespaces[0]?.id || 'dev'))
}

function renderPicker() {
  const btn = $('#nsPickerBtn')
  if (!btn) return
  const cur = state.focusNs
  btn.querySelector('.ns-picker-label').textContent = labelOf(cur)
  btn.title = cur ? `当前筛选空间：${cur}（点击切换）` : '当前筛选：全部空间（点击切换）'
  btn.setAttribute('aria-expanded', String($('#nsPickerPop').classList.contains('show')))
  const list = $('#nsPickerList')
  const rows = [
    { id: ALL, label: '全部空间', count: state.items.length, builtin: true },
    ...state.namespaces.map(n => ({ id: n.id, label: n.id, count: n.count, builtin: n.builtin === 1 })),
  ]
  const q = ($('#nsPickerFilter').value || '').trim().toLowerCase()
  const shown = rows.filter(r => !q || r.label.toLowerCase().includes(q))
  list.innerHTML = shown.length
    ? shown.map(r => `
      <button type="button" role="menuitem" class="ns-picker-item${r.id === cur ? ' is-current' : ''}"
        data-ns="${esc(r.id)}">
        <span class="ns-picker-item-name">${esc(r.label)}</span>
        ${r.builtin ? '<span class="tag">内置</span>' : ''}
        <span class="ns-picker-count">${r.count}</span>
        ${r.id === cur ? '<span class="ns-picker-check" aria-hidden="true">✓</span>' : ''}
      </button>`).join('')
    : '<div class="ns-picker-empty">没有匹配的空间</div>'
}

function renderManage() {
  const list = $('#nsManageList')
  if (!list) return
  const cur = state.focusNs
  const q = ($('#nsManageFilter').value || '').trim().toLowerCase()
  const shown = state.namespaces.filter(n => !q || n.id.toLowerCase().includes(q))
  list.innerHTML = shown.length
    ? shown.map(n => {
      const builtin = n.builtin === 1
      return `
      <div class="ns-manage-row${n.id === cur ? ' is-on' : ''}" data-ns="${esc(n.id)}">
        <button type="button" class="ns-manage-name" data-focus="${esc(n.id)}" title="切换到 ${esc(n.id)}">
          ${esc(n.id)}<span class="ns-manage-count">${n.count} 条命令</span>
        </button>
        ${builtin ? '<span class="tag">内置 · 只读</span>' : `
          <span class="ns-manage-acts">
            <button type="button" class="btn sm" data-rename="${esc(n.id)}">重命名</button>
            <button type="button" class="btn sm danger" data-remove="${esc(n.id)}">删除</button>
          </span>`}
      </div>`
    }).join('')
    : `<div class="ns-picker-empty">${q ? '没有匹配的空间' : '还没有空间'}</div>`
}

function renderFormHint() {
  const hint = $('#nsFormHint')
  if (hint) hint.textContent = `可用字符：小写字母、数字、_、-（最长 32 位）；内置组名与顶层命令词为保留字。当前 ${state.namespaces.length} 个空间。`
}

function closePop() {
  $('#nsPickerPop')?.classList.remove('show')
  $('#nsPickerBtn')?.setAttribute('aria-expanded', 'false')
}

function openPop() {
  const pop = $('#nsPickerPop')
  const btn = $('#nsPickerBtn')
  if (!pop || !btn) return
  const r = btn.getBoundingClientRect()
  pop.style.top = `${r.bottom + 6}px`
  pop.style.left = `${Math.min(r.left, window.innerWidth - 296)}px`
  $('#nsPickerFilter').value = ''
  pop.classList.add('show')
  btn.setAttribute('aria-expanded', 'true')
  renderPicker()
  $('#nsPickerFilter').focus()
}

// 弹窗打开时不让主界面的 Esc 关闭逻辑抢先处理；由这里统一处理最上层。
function openMask(id) {
  closePop()
  document.querySelectorAll('.mask').forEach(m => m.classList.remove('show'))
  document.getElementById(id)?.classList.add('show')
}

export function closeMasks() {
  document.querySelectorAll('.mask').forEach(m => m.classList.remove('show'))
  closePop()
}

/** 新建/重命名表单：id 为空 = 新建，否则为重命名旧 id。 */
export function openNsForm(oldId = '') {
  $('#nsFormTitle').textContent = oldId ? `重命名空间 ${oldId}` : '新建空间'
  $('#nsFormId').value = oldId || ''
  $('#nsFormNewId').value = ''
  $('#nsFormError').textContent = ''
  openMask('maskNsForm')
  $('#nsFormNewId').focus()
}

export function openNsManage() {
  $('#nsManageFilter').value = ''
  renderManage()
  openMask('maskNsManage')
}

// ---- 事件绑定 ----
$('#nsPickerBtn').addEventListener('click', () => {
  if ($('#nsPickerPop').classList.contains('show')) closePop()
  else openPop()
})
$('#nsPickerFilter').addEventListener('input', renderPicker)
$('#nsPickerList').addEventListener('click', e => {
  const btn = e.target.closest('[data-ns]')
  if (btn) setFocusNs(btn.dataset.ns)
})
$('#nsPickerNew').addEventListener('click', () => openNsForm())
$('#nsPickerManage').addEventListener('click', openNsManage)

document.addEventListener('mousedown', e => {
  if (!$('#nsPickerPop').classList.contains('show')) return
  if (e.target.closest('#nsPickerPop') || e.target.closest('#nsPickerBtn')) return
  closePop()
})
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return
  if ($('#maskNsForm').classList.contains('show') || $('#maskNsManage').classList.contains('show')) return closeMasks()
  closePop()
})

$('#btnNsManage').addEventListener('click', openNsManage)
$('#nsManageFilter').addEventListener('input', renderManage)
$('#nsManageNew').addEventListener('click', () => openNsForm())
$('#nsManageList').addEventListener('click', async e => {
  const focus = e.target.closest('[data-focus]')
  if (focus) { closeMasks(); setFocusNs(focus.dataset.focus); return }
  const rename = e.target.closest('[data-rename]')
  if (rename) { openNsForm(rename.dataset.rename); return }
  const remove = e.target.closest('[data-remove]')
  if (!remove) return
  const id = remove.dataset.remove
  const row = state.namespaces.find(n => n.id === id)
  const count = row?.count ?? 0
  if (count > 0) {
    const msg = `空间 "${id}" 下有 ${count} 条命令。删除空间会同时删除这些命令，确定继续？`
    if (!confirm(msg)) return
    await api(`/api/namespaces?id=${encodeURIComponent(id)}&force=1`, { method: 'DELETE' })
  } else {
    if (!confirm(`删除空空间 "${id}"？`)) return
    await api(`/api/namespaces?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
  }
  if (state.focusNs === id) state.focusNs = ALL
  await loadNamespaces()
  renderManage()
})

$('#btnConfirmNsForm').addEventListener('click', async () => {
  const oldId = $('#nsFormId').value
  const newId = $('#nsFormNewId').value.trim().toLowerCase()
  const err = $('#nsFormError')
  err.textContent = ''
  if (!newId) { err.textContent = '空间名不能为空'; return }
  try {
    if (oldId) {
      await api('/api/namespaces/rename', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldId, newId }),
      })
      if (state.focusNs === oldId) state.focusNs = newId
    } else {
      await api('/api/namespaces', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: newId }),
      })
    }
  } catch (e) {
    err.textContent = e.message || '保存失败'
    return
  }
  closeMasks()
  await loadNamespaces()
})

setNsRefresher(loadNamespaces)
