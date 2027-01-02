// src/web/frontend/main.js
// 面板入口（对齐 nx-kv src/web/frontend 的 main 入口位）：装配组件 + 首次拉取。
//
// 各组件在导入时完成自己的事件绑定（与原单文件 IIFE 的行为一致），
// 本文件只负责「把它们串起来」并触发首次 load。
import { load } from './components/command-table.js'
import './components/edit-modal.js'
import './components/terminal-panel.js'
import { loadNamespaces } from './components/space-ui.js'
import { api } from './components/api.js'

load()
// 空间列表到手后同步刷新命令表（让顶栏「空间」统计与选择器计数取真实空间数）。
loadNamespaces()

// #17：页脚构建标识 —— 主人据此一眼核对「跑着的面板」是否最新构建：
// 这里的 build 应与 dev 启动器（pnpm start）打印的「当前源码指纹」一致。
// 取不到（后端未就绪 / 接口变更）就保持空页脚，不影响主功能。
{
  const foot = document.getElementById('buildFoot')
  if (foot) {
    api('/api/bootstrap')
      .then((d) => {
        const app = (d && d.data && d.data.app) || d.app
        if (!app) return
        foot.textContent = `build ${app.build || '未知'} · v${app.version || '?'}`
      })
      .catch(() => { /* 留空即可 */ })
  }
}
