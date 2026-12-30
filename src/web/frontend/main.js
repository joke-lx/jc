// src/web/frontend/main.js
// 面板入口（对齐 nx-kv src/web/frontend 的 main 入口位）：装配组件 + 首次拉取。
//
// 各组件在导入时完成自己的事件绑定（与原单文件 IIFE 的行为一致），
// 本文件只负责「把它们串起来」并触发首次 load。
import { load } from './components/command-table.js'
import './components/edit-modal.js'
import './components/plan-panel.js'
import './components/feedback.js'

load()
