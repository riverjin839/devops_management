// 사내 화면을 메뉴에 등록한다. navConfig.ts 는 고치지 않고 불러온 객체에 항목만 더한다.
// App.tsx 가 다른 화면보다 먼저 import 해야 한다(메뉴 목록을 읽는 모듈보다 앞서 실행).
import { ClipboardList } from 'lucide-react';
import i18n from '@/i18n';
import type { NavPageKey } from '@/i18n/resources/ko';
import { GROUPS, NAV_MAP } from '@/components/layout/navConfig';

function addPage(path: string, key: string, label: string, icon: typeof ClipboardList, groupId: string) {
  i18n.addResource('ko', 'translation', `nav.page.${key}`, label);
  NAV_MAP[path] = { labelKey: key as NavPageKey, defaultLabel: label, icon };
  const group = GROUPS.find((g) => g.id === groupId);
  if (!group) throw new Error(`사내 메뉴 등록 실패: '${groupId}' 그룹이 없다(navConfig GROUPS 확인)`);
  if (!group.paths.includes(path)) group.paths.push(path);
}

addPage('/internal/asset-notes', 'internalAssetNotes', '자산 메모', ClipboardList, 'configure');
