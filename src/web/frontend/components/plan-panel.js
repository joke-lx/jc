// src/web/frontend/components/plan-panel.js
// 方案展示区：要点提炼 + 折叠 + 复制要点。
//
// 要点提炼自 docs/2026-12-29-jc-nx-redesign.md（#1）与 docs/2026-12-29-jc-round2-design.md（#2）；
// 每条一句话 + 来源标注，面板不内嵌全文（点「展开」看量化数字，点文档链接看细节）。
import { $, esc } from './api.js'

const PLAN = [
  { t: '三态同构', s: 'CLI / Web / serve 共用同一 service 层与同一份 ~/.jc 数据，单 action 声明同时派生 cli 与 http，Web 能做的 CLI 必能做。', src: '#2 §6' },
  { t: '存储 Lite DB', s: '#6 已上线：~/.jc/jc.db（node:sqlite，同 nx-kv 零新依赖），4 张表 meta/settings/namespaces/commands（删 command_args/exec_history/feedback），WAL + user_version 迁移链 + bootstrap 双检；面板/serve/CLI 同一 service 层读写 SQLite。', src: '#5 §1' },
  { t: '性能边界', s: 'jc --help 实测 521.7ms：61% 花在 jc --help 根本用不到的静态重依赖上（systeminformation 单项 +208.8ms）。', src: '#1 §3' },
  { t: 'Rust 边界', s: '命令目录是外部数据不是代码 → 换 Rust 不丧失用户自定义命令的运行时可更改性；会变重编译的只是内置能力实现。', src: '#1 §4' },
  { t: '启动提速', s: '#5 已落：si/adm-zip/open 懒加载 + chalk 内部 ANSI + TOML memo，jc w l 527.6→270.8ms（−49%）、mgr list 477.8→214.8ms（−55%）；P1 验收线 ≤220ms 已压线。', src: '#5 §3' },
  { t: 'exe 增强', s: 'explorer /select 定位文件 + serve dropbox 上传桥拿绝对路径；浏览器拿不到原生拖放路径，原生壳需 Electron/Tauri 由主人拍板。', src: '#2 §2' },
  { t: '空间与语法', s: 'jc <space> <cmd> 定稿语法（#5 纠偏：w 不是命名空间入口，现有 5 组即内置空间）；namespaces 1:N commands，表格每行复制 jc <space> <cmd> 纯命令。', src: '#5 §2' },
  { t: '三态同构落地', s: '#6 已落地：CLI（jc ns / jc <space> <cmd>）、jc serve（7878）、npm run panel（7891）共用同一 service 层与同一 SQLite；内置 116 条 TOML 命令迁入只读内置空间，category 降级为 tags。', src: '#2 §6' },
  { t: '量化目标', s: 'npx 直启实测 2620.7ms vs 安装 bin 377.6ms（≈7×）；P3 本地 bin 优先与是否 Bun/SEA/Rust 等 P1 数据再判，先不做。', src: '#5 §3' },
]

function docOf(src) {
  return src.startsWith('#1') ? '/docs/2026-12-29-jc-nx-redesign.md'
    : src.startsWith('#5') ? '/docs/2026-12-29-jc-round5-design.md'
      : '/docs/2026-12-29-jc-round2-design.md'
}

function renderPlan() {
  $('#planList').innerHTML = PLAN.map(p => `
      <li>
        <div class="pt"><b>${esc(p.t)}</b> · ${esc(p.s)}</div>
        <span class="plan-src"><a href="${docOf(p.src)}" target="_blank" title="打开来源文档">${esc(p.src)}</a></span>
      </li>`).join('')
  $('#planSub').textContent = '要点 ' + PLAN.length + ' 条 · 来自 #1 调研 / #2 定稿 / #5 实测'
}

$('#planToggle').addEventListener('click', () => {
  const card = $('#planCard')
  const open = card.classList.toggle('plan-open')
  $('#planToggle').setAttribute('aria-expanded', String(open))
})
$('#btnPlanCopy').addEventListener('click', async () => {
  const text = PLAN.map(p => `- ${p.t}：${p.s}（${p.src}）`).join('\n')
  const msg = $('#feedbackMsg')
  try {
    await navigator.clipboard.writeText(text)
    msg.className = 'feedback-msg ok'; msg.textContent = '方案要点已复制'
  } catch {
    $('#feedbackText').value = text
    msg.className = 'feedback-msg'; msg.textContent = '已填入反馈框'
  }
  setTimeout(() => { msg.textContent = '' }, 2500)
})

renderPlan()
$('#planCard').classList.add('plan-open')
