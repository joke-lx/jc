// tests/runtime/panel-table.test.ts
// 面板命令列表表格布局契约（任务 #14「表格展示不全」的回归护栏）。
//
// 缺陷背景：旧版表格用 table-layout=auto，th 上的 inline width 只是最小值，
// 列会被内容撑开（alias 列被一行长 alias 顶到 403px），表总宽超出容器，
// 最右「操作」列的按钮被推出可视区（1440 视口下右溢出 307.5px）。
//
// 这里锁住三条不变量，防止后续改动把 bug 带回来：
//   1. 表格用 table-layout:fixed + colgroup 定宽（不再靠 th inline width）；
//   2. 「目标」列是唯一弹性列（colgroup 里没有对应定宽），长文本走 ellipsis + title；
//   3. .grid 只有一列 —— 面板当前只有一张卡，第二列是死空间，会把表格压窄。
//
// 说明：本仓测试环境是 node（无 DOM），故这里做源码级契约断言，
// 真实像素级验证由 .tool/14/ 下的 Playwright 探针负责（隔离端口 + 隔离 store）。
import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'web', 'frontend')
const html = readFileSync(join(FRONTEND, 'index.html'), 'utf8')
const css = readFileSync(join(FRONTEND, 'styles', 'panel.css'), 'utf8')
const tableJs = readFileSync(join(FRONTEND, 'components', 'command-table.js'), 'utf8')

describe('面板命令列表表格布局契约', () => {
  it('表格用 table-layout:fixed（auto 会被内容撑开列宽）', () => {
    expect(css).toMatch(/\.cmd-table\{[^}]*table-layout:fixed/)
  })

  it('列宽由 colgroup 定宽决定，thead 不再带 inline width', () => {
    expect(html).toContain('<colgroup>')
    // th 上不再出现内联 style="width:..." —— 那在 auto 布局下只是最小值
    expect(html).not.toMatch(/<th[^>]*style="[^"]*width:/)
  })

  it('「目标」列是唯一弹性列：colgroup 里没有 c-target 的定宽', () => {
    expect(html).toContain('class="c-target"')
    expect(css).not.toMatch(/\.cmd-table \.c-target\{[^}]*width:/)
  })

  it('长文本列走 ellipsis，且完整值仍在 title 里', () => {
    // 目标列：CSS 截断 + JS 写 title
    expect(css).toMatch(/\.target\{[^}]*text-overflow:ellipsis/)
    expect(tableJs).toMatch(/class="target" title="\$\{esc\(i\.target\)\}"/)
    // alias / desc / 空间 / 标签 同样带 title
    expect(tableJs).toMatch(/class="alias" title="\$\{esc\(i\.alias\)\}"/)
    expect(tableJs).toMatch(/class="desc" title="\$\{esc\(i\.desc\)\}"/)
    expect(tableJs).toMatch(/class="space-name" title="\$\{esc\(i\.space\)\}"/)
    expect(tableJs).toMatch(/class="tags-line" title=/)
  })

  it('.grid 是单列（面板只有一张卡，第二列是死空间）', () => {
    expect(css).toMatch(/\.grid\{[^}]*grid-template-columns:minmax\(0,1fr\)/)
    expect(css).not.toMatch(/\.grid\{[^}]*1\.85fr/)
  })

  it('复制按钮的 title 给出完整待复制命令（可见文案可能被截断）', () => {
    expect(tableJs).toMatch(/title="\$\{esc\(copyTitle\)\}"/)
  })

  it('操作列仍保留全部四个动作按钮（复制/启动/编辑/删除），不被隐藏', () => {
    for (const cls of ['act-copy', 'act-run', 'act-edit', 'act-del']) {
      expect(tableJs).toContain(cls)
    }
    // 没有把操作挪进 hover / 隐藏态
    expect(css).not.toMatch(/\.act-copy\{[^}]*display:none/)
    expect(css).not.toMatch(/\.row-actions:hover/)
  })
})
