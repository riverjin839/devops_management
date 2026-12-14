import { defineConfig } from 'vite';

// ?live 모드에서 /api 를 Chart Maker 서버로 넘긴다 (CHART_API 로 주소 변경)
export default defineConfig({
  server: { proxy: { '/api/': process.env.CHART_API ?? 'http://localhost:8080' } },
});
