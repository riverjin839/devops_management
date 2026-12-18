# frontend/CLAUDE.md — 프론트엔드 작업 시 로드

### 화면 회귀(visual) 기준 이미지 갱신

화면을 의도해서 바꿨으면 CI 와 같은 컨테이너에서 갱신하고 바뀐 PNG 를 같은 PR 에 커밋한다(대상 화면·fixture: `e2e/visual/`):
`docker run --rm -v "$PWD":/w -v /w/node_modules -w /w mcr.microsoft.com/playwright:v1.63.0-noble sh -c "npm ci && npm run test:visual:update"` (`frontend/` 에서 실행).
호스트에서 갱신하지 않는다 — 글꼴 렌더링이 달라 CI 가 전부 실패한다. 의도하지 않은 diff 는 CI 아티팩트 `visual-diff` 로 확인한다.
