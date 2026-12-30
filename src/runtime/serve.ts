// src/runtime/serve.ts
// jc serve —— 常驻面板服务（#2 D6：默认端口 7878）。
//   jc serve [--port <n>] [--no-open]
// 业务在 src/runtime/server.ts；这里只做参数解析 + 动态 import（serve 模块含 node:http 与
// service 层，静态引入会让每一条内置命令都背上加载开销，#2 §7.2 M4 口径）。
export async function runServe(argv: string[]): Promise<void> {
  const portArg = argv.indexOf('--port')
  const port = portArg >= 0 ? Number(argv[portArg + 1]) || 7878 : 7878
  const open = !argv.includes('--no-open')
  const { startPanelServer } = await import('./server.js')
  // server.listen 挂住事件循环，route 返回后进程常驻；Ctrl+C 退出。
  startPanelServer({ port, open })
}
