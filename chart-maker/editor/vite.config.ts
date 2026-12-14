import { defineConfig } from 'vite';

// /api 를 Chart Maker 서버로 넘긴다 (CHART_API 로 주소 변경). 서버가 없으면 편집 화면은 브라우저 저장 · 샘플 데이터로 동작
export default defineConfig({
  server: { proxy: { '/api/': process.env.CHART_API ?? 'http://localhost:8080' } },
});
