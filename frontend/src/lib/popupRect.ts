/** NIC 수집 모달과 튜닝 창이 같은 크기·같은 자리에 뜬다 — 한쪽을 바꾸면 `collectPopupFeatures` 의 계산도 함께 바꾼다. */
export const COLLECT_POPUP_CLASS = 'w-[min(1180px,calc(100vw-2rem))] h-[90vh]';

/** 지금 브라우저 창에서 수집 모달이 놓이는 자리를 화면 좌표로 옮긴 `window.open` 옵션. */
export function collectPopupFeatures(): string {
  const width = Math.min(1180, window.innerWidth - 32);
  const height = Math.round(window.innerHeight * 0.9);
  const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - window.innerHeight) + (window.innerHeight - height) / 2);
  return `popup,width=${width},height=${height},left=${left},top=${top}`;
}
