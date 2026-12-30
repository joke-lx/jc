// src/web/frontend/components/api.js
// 与后端通信的薄封装 + DOM 选择器 + HTML 转义。
export const $ = (s) => document.querySelector(s)

export async function api(path, init) {
  const r = await fetch(path, init)
  const d = await r.json()
  if (!r.ok || d.ok === false) throw new Error(d.error || ('HTTP ' + r.status))
  return d
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
