import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useNavCatalog } from '@/hooks/useNavCatalog';
import { useUiSettings } from '@/hooks/useUiSettings';
import { DEFAULT_TITLE } from '@/components/layout/navConfig';

const PRODUCT_FULL_NAME = 'Platform Engineering Portal';

/** DevOps Manager 영역(첫 화면 `/` + `/manager/*` 하위 화면)의 탭 이름 — 라벨 오버라이드·로케일·앱 제목과 무관하게 고정. */
export const DEVOPS_MANAGER_TITLE = 'DevOps Manager';

function isDevopsManagerPath(path: string): boolean {
  return path === '/' || path === '/manager' || path.startsWith('/manager/');
}

/**
 * D-075 — 라우트마다 `document.title` 을 "화면명 · 앱 제목" 으로 맞춘다. 브라우저 탭·히스토리·
 * 북마크에서 어느 화면인지 구분되게 하는 것이 목적이다.
 *
 * - 화면명은 `NAV_MAP` 최장 접두 일치 + 관리자 라벨 오버라이드(`useNavCatalog().getLabel`)를
 *   따르므로 사이드바에 보이는 이름과 항상 같다(`/clusters/:id` → "클러스터 상세").
 * - 앱 제목은 Settings 의 `appTitle`(기본 `PEP`).
 * - NAV_MAP 에 없는 경로(비밀번호 변경 등)는 "앱 제목 — Platform Engineering Portal" 로 둔다.
 * - DevOps Manager 영역(`/`, `/manager/*` — 클러스터·앱·DevOps 서비스 상세 포함)은 탭 이름을
 *   `DEVOPS_MANAGER_TITLE` 로 고정한다(관리자 라벨·로케일·앱 제목·하위 화면에 따라 바뀌지 않음).
 * - k9s/SSH 팝업은 AppShell 밖에서 렌더되며 자기 제목을 직접 설정하므로 여기 영향을 받지 않는다.
 */
export function usePageTitle() {
  const location = useLocation();
  const { navMap, getLabel } = useNavCatalog();
  const { data: settings } = useUiSettings();
  const appTitle = settings?.appTitle?.trim() || DEFAULT_TITLE;

  useEffect(() => {
    const path = location.pathname;
    if (isDevopsManagerPath(path)) {
      document.title = DEVOPS_MANAGER_TITLE;
      return;
    }
    const match = Object.keys(navMap)
      .filter((p) => p !== '/' && (path === p || path.startsWith(`${p}/`)))
      .sort((a, b) => b.length - a.length)[0];
    document.title = match
      ? `${getLabel(match)} · ${appTitle}`
      : `${appTitle} — ${PRODUCT_FULL_NAME}`;
  }, [location.pathname, navMap, getLabel, appTitle]);
}
