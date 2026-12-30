// src/runtime/serve-entry.ts
// serve / 面板服务入口（tsup 第二 entry → dist/serve-entry.js）。
// scripts/panel-server.mjs（npm run panel）动态 import 本入口的 startPanelServer；
// jc serve 的 route() 也走同一模块 —— 面板与 CLI 严格同一 service 层（#2 §6.1/§6.2）。
export { startPanelServer } from './server.js'
export type { ServeHandle, ServeOptions } from './server.js'
export { openServices, closeServices } from '../modules/commands/service.js'
export type { Services } from '../modules/commands/service.js'
