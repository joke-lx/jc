// src/web/frontend/components/edit-modal.js
// 编辑弹窗（添加 / 编辑）与批量添加弹窗。
import { $, api } from './api.js'
import { state } from '../state.js'
import { reload } from './reload.js'

export function closeMasks() {
  document.querySelectorAll('.mask').forEach(m => m.classList.remove('show'))
}
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeMasks))
document.querySelectorAll('.mask').forEach(m => m.addEventListener('click', e => { if (e.target === m) closeMasks() }))

export function openEdit(space, alias) {
  const item = state.items.find(i => i.space === space && i.alias === alias)
  state.editingKey = item ? { space: item.space, name: item.alias } : null
  $('#editTitle').textContent = alias || '添加'
  $('#fAlias').value = item ? item.alias : ''
  $('#fAlias').disabled = !!item
  $('#fSpace').value = item ? item.space : 'dev'
  $('#fType').value = item ? item.type : 'exe'
  $('#fTarget').value = item ? item.target : ''
  $('#fDesc').value = item ? item.desc : ''
  $('#fTags').value = item ? (item.tags || []).join(',') : ''
  $('#fStrategy').value = item ? item.strategy : 'serial'
  $('#fFail').value = item ? item.failPolicy : 'stop'
  closeMasks()
  $('#maskEdit').classList.add('show')
}

$('#btnAddOne').addEventListener('click', () => openEdit(null, null))
$('#btnConfirmEdit').addEventListener('click', async () => {
  const name = $('#fAlias').value.trim().toLowerCase()
  const payload = {
    name,
    type: $('#fType').value, target: $('#fTarget').value.trim(),
    desc: $('#fDesc').value.trim(),
    tags: $('#fTags').value.split(',').map(s => s.trim()).filter(Boolean),
    strategy: $('#fStrategy').value, failPolicy: $('#fFail').value,
    namespaceId: ($('#fSpace').value.trim().toLowerCase() || 'dev'),
  }
  if (!name) return alert('名称不能为空')
  if (state.editingKey) {
    await api('/api/commands', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, space: state.editingKey.space, name: state.editingKey.name })
    })
  } else {
    await api('/api/commands', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, space: payload.namespaceId })
    })
  }
  closeMasks()
  await reload()
})

$('#btnBatchAdd').addEventListener('click', () => { closeMasks(); $('#maskBatch').classList.add('show') })
$('#btnConfirmBatch').addEventListener('click', async () => {
  // 行格式：alias | 空间 | type | target | 说明（空间省略 = dev；type 省略 = exe）
  const lines = $('#batchLines').value.split('\n').map(s => s.trim()).filter(Boolean)
  const parsed = lines.map(line => {
    const [alias, space, type, target, desc] = line.split('|').map(s => (s || '').trim())
    return { name: (alias || '').toLowerCase(), space: (space || 'dev').toLowerCase(), type: type || 'exe', target: target || '', desc: desc || '', strategy: 'serial', failPolicy: 'stop', tags: [] }
  }).filter(x => x.name)
  if (!parsed.length) return alert('名称不能为空')
  const d = await api('/api/commands/batch', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ op: 'add', items: parsed })
  })
  closeMasks()
  await reload()
  $('#output').textContent = '已加 ' + d.added.length
})
