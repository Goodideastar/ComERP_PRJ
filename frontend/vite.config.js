import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // 前端统一挂载在 /ComERP/v1/ 下：页面路由是 /ComERP/v1/<page>
  base: '/ComERP/v1/',
  server: {
    port: 5173,
    proxy: {
      // 接口仍是 /api/v1/*，不受 base 影响
      '/api/v1': 'http://localhost:8000',
    },
  },
})
