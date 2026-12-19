import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // GitHub Pages 项目站点部署在 /<repo>/ 下，本地开发仍是根路径。
  // 用法：PAGES_BASE=/tarot-table/ npm run build
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    watch: {
      // 忽略编辑器保存时产生的临时文件（Windows 下 chokidar 监视 .tmpdir
      // 会触发 EBUSY 并导致整个 dev server 崩溃）
      ignored: ['**/*.tmp', '**/*.tmpdir/**', '**/.*.tmpdir/**'],
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        // 独立演示台（牌逻辑，不接入主流程）
        logicDemo: fileURLToPath(new URL('./logic-demo.html', import.meta.url)),
        // 洗牌物理 + 智谱属性验证演示
        shuffleDemo: fileURLToPath(new URL('./shuffle-demo.html', import.meta.url)),
        // 后台（口令走 /api/admin）
        admin: fileURLToPath(new URL('./admin.html', import.meta.url)),
      },
    },
  },
});
