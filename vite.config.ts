// Vite 配置：前端源码 src/web/frontend/，与后端 serve 的静态目录同源。
// dev 时只服务前端资产，/api 与 /docs 代理到后端 serve（对齐 nx-kv/vite.config.ts）。
import { defineConfig } from 'vite'

// 后端端口：dev 启动器会在端口被占时顺延并把实际端口注入这个变量。
// 代理目标必须与 serve 实际监听的端口一致，否则前端能开、数据全错。
const BACKEND_PORT = Number(process.env.JC_SERVE_PORT) || 7878

export default defineConfig({
  root: 'src/web/frontend',
  server: {
    port: Number(process.env.JC_VITE_PORT) || 5182,
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': { target: `http://127.0.0.1:${BACKEND_PORT}` },
      '/docs': { target: `http://127.0.0.1:${BACKEND_PORT}` },
    },
  },
})
