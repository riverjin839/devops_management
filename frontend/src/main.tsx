import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
// 글꼴은 Pretendard 하나(D-260) — CDN 없이 번들에 포함(폐쇄망 안전), 화면에 쓰인 글자 범위의 woff2 조각만 받는다.
// 화면·페이지별로 다른 글꼴을 고르지 않는다(새 화면도 tailwind `font-sans` 기본값을 그대로 쓴다).
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import { bootLocalPrefsSync } from './lib/localPrefsSync';

// 다른 기기에서 바꾼 화면 설정(그룹 접힘·보기 모드 등)을 앱을 불러오기 **전에** localStorage 에 깐다 —
// store·화면이 모듈 로드 때 그 값을 읽기 때문이다. 서버가 늦으면 1.5초 뒤 이 기기 설정으로 그냥 뜬다.
async function start() {
  await bootLocalPrefsSync().catch(() => undefined);
  await import('./stores/themeStore'); // initialise theme before first render
  await import('./stores/densityStore'); // 화면 밀도(글자 크기) — 첫 렌더 전에 <html data-density> 적용
  await import('./stores/cornerStore'); // 모서리 모양(기본 둥근, D-263) — 첫 렌더 전에 <html data-corners> 적용
  // R-6 i18n — boot 동기화가 깐 `pep.locale` 을 읽어야 하므로 그 뒤에 초기화한다(정적 import 금지).
  await import('./i18n');
  const [{ default: App }, { ErrorBoundary }] = await Promise.all([
    import('./App'),
    import('./components/ErrorBoundary'),
  ]);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

void start();
