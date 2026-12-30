// src/web/frontend/components/feedback.js
// 反馈区：生成评论稿 + 提交反馈。
import { $, api } from './api.js'
import { state } from '../state.js'

function commentText() {
  return [
    '## jc #6 第6轮 — 面板反馈',
    '',
    '1. Lite DB 已上线（node:sqlite，4 张表 #5 §1.4 DDL 逐字实现），面板/serve/CLI 同一 service 层读写 SQLite。',
    '2. 内置 116 条 TOML 命令迁入只读内置空间（w/mgr/claude/happy/ws），w 的 category 降级为 tags；用户空间保留名校验。',
    '3. 当前命令 ' + state.items.length + ' 条 / 空间 ' + new Set(state.items.map(i => i.space || 'dev')).size + ' 个，已选 ' + state.selected.size + ' 条。',
    '',
    '我的补充意见：'
  ].join('\n')
}

$('#btnOutputComment').addEventListener('click', async () => {
  const text = commentText()
  const box = $('#feedbackText')
  box.value = text
  const msg = $('#feedbackMsg')
  try {
    await navigator.clipboard.writeText(text)
    msg.className = 'feedback-msg ok'
    msg.textContent = '已复制'
  } catch {
    box.focus(); box.select()
    msg.className = 'feedback-msg'
    msg.textContent = '已生成'
  }
})

$('#btnSubmitFeedback').addEventListener('click', async () => {
  const msg = $('#feedbackMsg')
  const text = $('#feedbackText').value.trim()
  if (!text) { msg.className = 'feedback-msg err'; msg.textContent = '内容为空'; return }
  $('#btnSubmitFeedback').disabled = true
  msg.className = 'feedback-msg'
  try {
    const d = await api('/api/feedback', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feedback: text })
    })
    msg.className = 'feedback-msg ok'
    msg.textContent = '已提交 #' + d.newTaskId
  } catch (e) {
    msg.className = 'feedback-msg err'
    msg.textContent = '失败: ' + e.message
  } finally {
    $('#btnSubmitFeedback').disabled = false
  }
})
