// src/web/frontend/components/terminal-panel.js
// 运行终端面板（#23）：点「启动」→ 每进程一个标签页，实时逐行输出。
//
// 数据流（与后端同源，三态同构不破）：
//   POST /api/commands/run {session:true} → 即启即回 {run}（RunInfo：id/space/name/PID/命令行）；
//   GET  /api/commands/runs/:id?since=seq → 增量行 + 状态（running/exit/elapsed）；
//   POST /api/commands/runs/:id/kill      → 终止该会话进程树（只杀自己）。
// 前端以短周期轮询增量拉取（后端内存会话注册表），输出边跑边可见；长驻命令运行期间逐行刷新。
// 关闭标签：运行中会明确询问是否终止进程；已结束只收起面板，不动进程（进程本来已退出）。
import { $, api, esc } from './api.js'

const POLL_MS = 300
const MAX_DOM_LINES = 1500 // 单会话渲染行上限（超出裁头部留提示，防长驻输出把页面拖死）

/** 面板内会话表：id → 会话视图状态（与后端注册表解耦，刷新页面后从 /api/commands/runs 恢复）。 */
const runs = new Map()
let activeId = ''
let timer = 0

function newView(info) {
  return {
    info, // 后端 RunInfo 的最新快照
    lines: [], // {stream,text}
    lastSeq: 0, // 已拉取水位
    droppedUpTo: -1,
    tailTruncated: false,
    final: false, // 已取到终态（不再轮询）
    renderEpoch: 0, // 切标签/清空时 +1，驱动全量重建
    rendered: 0, // 当前 DOM 已画行数（仅本 renderEpoch 内有效）
  }
}

// ---- DOM 结构 ----
function card() { return $('#termCard') }
function tabsEl() { return $('#termTabs') }
function outEl() { return $('#termOut') }

function notice(msg) {
  const el = $('#termNotice')
  if (!el) return
  el.textContent = msg
  el.classList.toggle('show', !!msg)
}

function statusLabel(info) {
  if (info.status === 'running') return '运行中'
  if (info.status === 'killed') return `已终止（exit ${info.exit ?? 'null'}）`
  return `已退出（exit ${info.exit ?? 'null'}）`
}

function statusClass(info) {
  if (info.status === 'running') return 'run'
  if (info.status === 'killed') return 'kill'
  return info.exit === 0 ? 'ok' : 'fail'
}

function elapsedText(ms) {
  if (ms == null) return '-'
  if (ms < 1000) return `${ms}ms`
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(1)}s`
  return `${Math.floor(s / 60)}m${Math.round(s % 60)}s`
}

// ---- 渲染 ----
let tabsSig = ''

function renderTabs() {
  const items = [...runs.entries()]
  // 标签只在「集合或状态/选中」变化时重建 —— 300ms 轮询不能反复拆建 DOM（点会丢）。
  const sig = items.map(([id, v]) => id + statusClass(v.info)).join('|') + '#' + activeId
  if (sig === tabsSig) return
  tabsSig = sig
  tabsEl().innerHTML = items.map(([id, v]) => {
    const cls = statusClass(v.info)
    const label = `${v.info.space}/${v.info.name}`
    return `<button type="button" class="term-tab${id === activeId ? ' is-active' : ''}" data-run="${esc(id)}" title="${esc(v.info.commandLine)}">
      <span class="term-dot ${cls}"></span><span class="term-tab-label">${esc(label)}</span>
      <span class="term-tab-x" data-close-run="${esc(id)}" title="关闭面板（运行中会先问是否终止进程）">×</span>
    </button>`
  }).join('')
  card().classList.toggle('has-runs', items.length > 0)
  $('#termEmpty').hidden = items.length > 0
  syncDock()
}

// ---- #24 dock 留白同步 ----
// 面板 fixed 在视口底部后，页面末尾一段会被遮住：把面板实时高度写入 body 的
// --term-dock-h 并给 body 挂 term-docked class，文档底部补出等量留白；
// 面板收起（has-runs 移除）时同步撤销，页面恢复原布局。ResizeObserver 兜住
// 状态行/命令行折行等引起的面板高度变化。
let dockRO = null
function syncDock() {
  const c = card()
  const open = c.classList.contains('has-runs')
  document.body.classList.toggle('term-docked', open)
  if (open) document.body.style.setProperty('--term-dock-h', `${c.offsetHeight}px`)
  if (dockRO) return
  dockRO = new ResizeObserver(() => {
    if (card().classList.contains('has-runs'))
      document.body.style.setProperty('--term-dock-h', `${card().offsetHeight}px`)
  })
  dockRO.observe(c)
}

function renderActive() {
  const v = runs.get(activeId)
  if (!v) { renderTabs(); return }
  const info = v.info
  const st = $('#termStatus')
  st.innerHTML = `<span class="term-st ${statusClass(info)}">${esc(statusLabel(info))}</span>
    <span class="term-meta-part">elapsed ${esc(elapsedText(info.elapsedMs))}</span>
    <span class="term-meta-part">PID ${esc(info.pids.join(', ') || '-')}</span>`
  $('#termMeta').innerHTML = `<span class="term-cmd">${esc(info.commandLine)}</span>
    <span class="term-meta-part">${esc(info.space)}/${esc(info.name)}</span>
    <span class="term-meta-part">策略 ${esc(info.strategy)}</span>
    <span class="term-meta-part">cwd ${esc(info.cwd)}</span>`
  $('#btnTermKill').disabled = info.status !== 'running'

  const out = outEl()
  const stamp = activeId + ':' + v.renderEpoch
  if (out.dataset.stamp !== stamp) {
    // 全量重建（切标签 / 清空 / 首轮）
    out.dataset.stamp = stamp
    out.innerHTML = ''
    const shown = v.lines.slice(-MAX_DOM_LINES)
    v.rendered = shown.length
    if (v.lines.length > shown.length) {
      const div = document.createElement('div')
      div.className = 'ln-note'
      div.textContent = `……（更早的 ${v.lines.length - shown.length} 行已从视图省略；后端缓冲上限 4000 行）`
      out.appendChild(div)
    }
    for (const l of shown) appendRow(out, l)
    out.scrollTop = out.scrollHeight
  } else if (v.lines.length > v.rendered) {
    // 增量追画（仅追加新行，不动已看部分）
    const nearBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 48
    for (const l of v.lines.slice(v.rendered)) appendRow(out, l)
    v.rendered = v.lines.length
    // 防 DOM 无限增长（渲染上限之上再放宽 200 行才裁）
    while (out.querySelectorAll('.ln').length > MAX_DOM_LINES + 200) {
      const first = out.querySelector('.ln')
      if (!first) break
      first.remove()
    }
    if (nearBottom) out.scrollTop = out.scrollHeight
  }
}

function appendRow(out, l) {
  const div = document.createElement('div')
  div.className = 'ln ' + (l.stream === 'err' ? 'err' : 'out')
  div.textContent = l.text === '' ? ' ' : l.text
  out.appendChild(div)
}

function render() {
  renderTabs()
  renderActive()
}

// ---- 会话操作 ----
function activate(id) {
  activeId = id
  const v = runs.get(id)
  if (v) v.renderEpoch++
  render()
}

/** 点击「启动」入口（command-table 调用）：开会话 + 切到该标签。失败抛给调用方提示。 */
export async function openRun(space, alias) {
  const d = await api('/api/commands/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ space, name: alias, session: true }),
  })
  const info = d.result && d.result.run
  if (!info || !info.id) throw new Error('后端未返回会话')
  if (!runs.has(info.id)) runs.set(info.id, newView(info))
  notice('')
  activate(info.id)
  ensurePolling()
  return info
}

async function pollOne(id) {
  const v = runs.get(id)
  if (!v || v.final) return
  try {
    const d = await api(`/api/commands/runs/${encodeURIComponent(id)}?since=${v.lastSeq}`)
    absorb(v, d)
    if (v.info.status !== 'running') {
      // 终态后再排空一轮缓冲（finish 与末批日志之间可能存在一个轮询窗口）。
      absorb(v, await api(`/api/commands/runs/${encodeURIComponent(id)}?since=${v.lastSeq}`))
      v.final = true
    }
  } catch (e) {
    // 会话被后端清理（注册表淘汰/服务重启）：置终态停止轮询，保留已见输出。
    if (String((e && e.message) || '').includes('不存在')) v.final = true
    // 其它错误（服务瞬断）：保留视图，下轮再试。
  }
  if (id === activeId) render()
}

function absorb(v, d) {
  for (const l of d.lines) v.lines.push({ stream: l.stream, text: l.text })
  if (d.lines.length) v.lastSeq = d.nextSeq
  v.droppedUpTo = d.droppedUpTo
  v.tailTruncated = d.tailTruncated
  v.info = d.run
}

function ensurePolling() {
  if (timer) return
  timer = setInterval(async () => {
    let any = false
    for (const id of [...runs.keys()]) {
      if (!runs.get(id).final) { any = true; await pollOne(id) }
    }
    if (!any) { clearInterval(timer); timer = 0 }
  }, POLL_MS)
}

async function killActive() {
  const v = runs.get(activeId)
  if (!v || v.info.status !== 'running') return
  if (!confirm('终止该会话的进程（含子进程树）？其它会话不受影响。')) return
  try {
    const d = await api(`/api/commands/runs/${encodeURIComponent(activeId)}/kill`, { method: 'POST' })
    v.info = d.run
    render()
  } catch (e) {
    notice('终止失败: ' + ((e && e.message) || e))
  }
}

function clearActive() {
  const v = runs.get(activeId)
  if (!v) return
  v.lines = []
  v.renderEpoch++
  renderActive()
}

function closeTab(id) {
  const v = runs.get(id)
  if (!v) return
  if (v.info.status === 'running') {
    if (!confirm(`会话 ${v.info.space}/${v.info.name} 仍在运行。关闭面板会同时终止该进程（其它会话不受影响）。确定关闭？`)) return
    void api(`/api/commands/runs/${encodeURIComponent(id)}/kill`, { method: 'POST' }).catch(() => { /* 尽力而为 */ })
  }
  runs.delete(id)
  if (activeId === id) activeId = runs.keys().next().value || ''
  render()
}

// ---- 事件绑定 ----
tabsEl().addEventListener('click', e => {
  const x = e.target.closest('[data-close-run]')
  if (x) { e.stopPropagation(); return closeTab(x.dataset.closeRun) }
  const tab = e.target.closest('[data-run]')
  if (tab && tab.dataset.run !== activeId) activate(tab.dataset.run)
})
$('#btnTermKill').addEventListener('click', killActive)
$('#btnTermClear').addEventListener('click', clearActive)
$('#btnTermClose').addEventListener('click', () => activeId && closeTab(activeId))
$('#btnTermFollow').addEventListener('click', () => {
  const out = outEl()
  out.scrollTop = out.scrollHeight
})

/** 页面载入时恢复面板可见会话（刷新页面不丢终端：后端注册表还在就重新挂上）。 */
export async function restoreRuns() {
  try {
    const d = await api('/api/commands/runs')
    const list = d.runs || []
    for (const info of list) if (!runs.has(info.id)) runs.set(info.id, newView(info))
    if (list.length && !activeId) {
      const running = list.find(r => r.status === 'running')
      activate((running || list[list.length - 1]).id)
      ensurePolling()
    } else {
      render()
    }
  } catch { /* 后端不可达：空面板即可 */ }
}

restoreRuns()
