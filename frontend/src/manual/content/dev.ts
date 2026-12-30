import type { ManualTopic } from '../types';

/** 명령은 `docs/airgap-dev-guide/index.html` 과 같아야 한다 — 키트 스크립트를 바꾸면 함께 고친다. */
export const DEV_TOPICS: ManualTopic[] = [
  {
    key: 'airgap-dev',
    group: '개발',
    title: '폐쇄망 개발',
    paths: [],
    summary: '소스 반입, 사내 기능 개발, K8S 배포, 외부 새 버전 반영.',
    sections: [
      {
        id: 'rules',
        title: '세 가지 규칙',
        items: [
          '안에서 만든 것은 밖으로 내보내지 않음. 코드·로그·화면 캡처·DB 백업 모두.',
          '밖의 소스는 다른 폴더에 복사한 뒤 병합. 사내 저장소에 덮어쓰지 않음.',
          '사내 코드는 정해진 네 폴더에만: backend/internal, frontend/src/internal, deploy/internal, internal.',
        ],
        notes: [
          { kind: 'tip', text: '전체 설명은 소스의 docs/airgap-dev-guide/index.html. 브라우저로 열면 됨.' },
          { kind: 'tip', text: 'corp.example 주소는 예시. 사내 주소로 바꿔 읽기.' },
        ],
      },
      {
        id: 'copy',
        title: '1. 복사해 올 것',
        steps: [
          'GitHub 릴리스에서 최신 버전의 Source code (zip) 을 받아 풀기. v2.23.1 이상.',
          'docker 가 있는 외부망 PC 에서, 푼 폴더 안에서 아래 명령 실행. 디스크 여유 20GB.',
          '소스 폴더와 pep-images-버전 폴더를 폴더째 폐쇄망으로 복사. 아래 예시는 /data/import.',
        ],
        code: 'bash docs/airgap-dev-guide/kit/internal/scripts/export-images.sh',
        notes: [{ kind: 'warn', text: 'main 브랜치 소스는 가져오지 않기. 버전 번호가 같아도 내용이 다를 수 있음.' }],
      },
      {
        id: 'repo',
        title: '2. 사내 저장소 만들기 (처음 한 번)',
        code: String.raw`VER=X.Y.Z                                   # 복사해 온 버전
SRC=/data/import/devops_management-$VER

git init -b main pep && cd pep
bash $SRC/docs/airgap-dev-guide/kit/internal/scripts/import-source.sh $SRC
git reset --hard upstream/v$VER

# 사내 폴더 추가
cp -r docs/airgap-dev-guide/kit/. .
echo $VER > internal/UPSTREAM_VERSION
sed -i "s/UPSTREAM: \".*\"/UPSTREAM: \"$VER\"/" internal/ci/.gitlab-ci.yml

# 외부 코드에 넣는 두 줄
sed -i "1i import { internalRoutes } from '@/internal/routes'; // 사내 확장" frontend/src/App.tsx
sed -i 's|^\( *\)<Route path="\*" element={<Navigate to="/" replace />} />|\1{internalRoutes}\n&|' frontend/src/App.tsx
git diff frontend/src/App.tsx      # 정확히 두 줄이 늘어야 한다

# 예시 주소를 사내 주소로
grep -rl 'corp\.example' internal backend/internal deploy/internal | xargs sed -i \
  -e 's/registry\.corp\.example/<사내 레지스트리>/g' \
  -e 's/gitlab\.corp\.example/<사내 Git>/g' \
  -e 's/nexus\.corp\.example/<사내 Nexus>/g'`,
        notes: [{ kind: 'tip', text: '이미 소스를 복사해 개발 중이면 저장소를 새로 만들지 않음. index.html 4.5 를 따라 하기.' }],
      },
      {
        id: 'guard',
        title: '3. 유출 차단 (개발자마다 한 번)',
        code: `git config --global url."file:///push-disabled/".pushInsteadOf "https://github.com/"
git config --global --add url."file:///push-disabled/".pushInsteadOf "git@github.com:"
git config core.hooksPath internal/hooks
git config rerere.enabled true`,
        notes: [{ kind: 'warn', text: '실수를 막는 장치. 실제 차단은 방화벽이 맡음.' }],
      },
      {
        id: 'push',
        title: '4. 소스와 이미지 올리기',
        code: `git add -A && git commit -m "chore: 사내 확장 경로 추가"
internal/scripts/check-boundary.sh
git remote add origin https://gitlab.corp.example/platform/pep.git
git push -u origin main && git push origin upstream/v$VER

docker login registry.corp.example
internal/scripts/import-images.sh $VER /data/import/pep-images-$VER`,
      },
      {
        id: 'run',
        title: '5. 개발 환경 띄우기',
        code: `export REGISTRY=registry.corp.example UPSTREAM=$(cat internal/UPSTREAM_VERSION)
docker compose -f internal/dev/compose.yml up`,
        items: [
          '접속: http://localhost:5173. 처음 계정은 admin / admin.',
          '첫 로그인에서 비밀번호 변경, 이메일·IP·좌석 입력.',
          '소스를 저장하면 화면과 API 에 바로 반영.',
          '예약 작업을 고쳤을 때만 worker 재시작: docker compose -f internal/dev/compose.yml restart worker',
        ],
      },
      {
        id: 'files',
        title: '6. 기능 만들기',
        body: ['예제 「자산 메모」 파일을 복사해 이름을 바꾸며 시작.'],
        steps: [
          'backend/internal/models.py — 테이블. 이름은 int_ 로 시작.',
          'backend/internal/routers/기능.py — API. 주소는 /api/v1/internal/….',
          'backend/internal/asgi.py — 만든 라우터 등록.',
          'backend/internal/tests/ — 로그인 없음, 권한 부족, 정상 동작.',
          'frontend/src/internal/기능Api.ts — API 호출.',
          'frontend/src/internal/기능Page.tsx — 화면. 주소는 /internal/….',
          'routes.tsx · register.ts — 화면 주소와 메뉴 이름. 등록한 화면은 Ctrl/⌘+K 로 찾기.',
        ],
      },
      {
        id: 'api',
        title: '7. API 찾기',
        body: ['사내 API 까지 담은 목록을 만들어 브라우저로 열기. 결과: internal/docs/api-reference.html'],
        code: String.raw`docker run --rm -v $PWD:/src -w /src/backend $REGISTRY/upstream/backend:$UPSTREAM \
  python ../docs/airgap-dev-guide/build_api_reference.py \
  --app internal.asgi:app --out ../internal/docs/api-reference.html`,
        notes: [
          { kind: 'warn', text: '/docs(Swagger)는 폐쇄망에서 빈 화면. 화면 파일을 인터넷에서 받아 오기 때문.' },
          { kind: 'warn', text: '만든 목록은 사내 문서. 밖으로 내보내지 않기.' },
        ],
      },
      {
        id: 'check',
        title: '8. MR 올리기 전 검사',
        code: `C="docker compose -f internal/dev/compose.yml"
$C exec postgres createdb -U postgres k8s_monitor_test      # 처음 한 번
$C run --rm test
$C exec frontend sh -c "npx eslint src/internal --max-warnings 0 && npx tsc --noEmit"
internal/scripts/check-boundary.sh`,
        notes: [
          { kind: 'tip', text: '경계 검사에 걸리면 먼저 사내 폴더로 옮기기. 꼭 고쳐야 하면 internal/core-patches.txt 에 파일 경로 추가.' },
        ],
      },
      {
        id: 'deploy',
        title: '9. K8S 재배포',
        body: ['첫 배포는 비밀 값과 레지스트리 로그인부터. index.html 8.1 참고. 그다음은 병합된 main 에서 실행.'],
        code: `git switch main && git pull
internal/scripts/redeploy.sh 1
git tag deploy/$(cat internal/UPSTREAM_VERSION)-int.1 && git push origin --tags`,
        items: [
          '번호는 배포할 때마다 1씩 올리기.',
          'backend, celery 3개, frontend 가 모두 같은 번호인지 확인.',
          '접속: http://노드IP:30080.',
        ],
      },
      {
        id: 'rollback',
        title: '10. 되돌리기',
        code: `git switch --detach deploy/<이전 태그>
SKIP_BUILD=1 internal/scripts/redeploy.sh <이전 번호>`,
        notes: [{ kind: 'warn', text: '외부 버전을 올린 배포를 되돌릴 때는 DB 도 백업으로 복원. index.html 8.4 참고.' }],
      },
      {
        id: 'update',
        title: '11. 외부 새 버전 반영',
        body: ['월 1회면 충분. 중간 버전은 건너뛰어도 됨. 새 버전을 1번처럼 복사하고 CHANGELOG.md 를 먼저 읽기.'],
        code: String.raw`VER=X.Y.Z      # 새로 복사해 온 버전
git switch main && git pull && git fetch --tags && git switch -c sync/v$VER
internal/scripts/import-source.sh /data/import/devops_management-$VER
internal/scripts/import-images.sh $VER /data/import/pep-images-$VER
git merge --no-ff upstream/v$VER

echo $VER > internal/UPSTREAM_VERSION
sed -i "s/UPSTREAM: \".*\"/UPSTREAM: \"$VER\"/" internal/ci/.gitlab-ci.yml
git commit -am "chore: 외부 v$VER 기준으로 갱신"
internal/scripts/check-boundary.sh
git push -u origin sync/v$VER upstream/v$VER`,
        items: [
          'MR 에서 테스트 통과 확인.',
          '검증 환경에 운영 DB 백업을 복원하고 배포해 확인.',
          'MR 병합 → 운영 DB 백업 → redeploy.sh 1. 외부 버전이 바뀌면 번호는 1부터.',
        ],
        notes: [
          { kind: 'warn', text: '「외부에서 없어진 파일」이 예상보다 많으면 복사가 덜 된 것. git tag -d upstream/v$VER 뒤 폴더째 다시 복사.' },
          { kind: 'tip', text: '잘못되면 sync 브랜치만 버리기. main 은 그대로.' },
        ],
      },
      {
        id: 'trouble',
        title: '막힐 때',
        items: [
          '「새 버전이 아니다」 → 복사해 온 버전 확인. 더 새 버전만 등록됨.',
          '「복사가 덜 됐다」 → 점(.)으로 시작하는 파일까지 폴더째 다시 복사.',
          'App.tsx 병합 충돌 → git checkout --theirs frontend/src/App.tsx 뒤 2번의 두 줄 명령 다시 실행.',
          '「images.txt 에 없는 이미지」 → internal/images.txt 에 더하고 그 이미지 반입.',
          '화면이 하얗고 「사내 메뉴 등록 실패」 → register.ts 의 메뉴 그룹 이름 확인.',
          'ImagePullBackOff → 레지스트리의 이미지와 로그인 비밀 확인.',
          '고친 화면이 안 보임 → 배포 번호 확인 뒤 강력 새로고침.',
          '예약 작업이 옛 코드로 돎 → redeploy.sh 로 다시 배포.',
        ],
      },
    ],
  },
];
