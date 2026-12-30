import type { ManualTopic } from '../types';

export const KNOWLEDGE_TOPICS: ManualTopic[] = [
  {
    key: 'documents',
    group: '지식·문서',
    title: '문서 관리',
    route: '/documents',
    paths: ['/documents'],
    summary: '여러 종류의 문서를 한 표에서 찾기.',
    sections: [
      {
        id: 'find',
        title: '찾기',
        items: [
          '종류: 문서, 시트, 위키, 위키 원본, 운영 리포트.',
          '검색창 → 제목 검색.',
          '「AI 검색」 → 문서 의미 검색.',
          '상태 필터: 전체, 확인 필요, 정상.',
          '「문서 트리」의 「운영/구축」 탭: 상위·하위 구조.',
          '「서비스」 탭: 서비스·유형 묶음. 묶음 이름 클릭 → 표 거르기.',
          '제목 클릭 → 문서 열기.',
        ],
      },
      {
        id: 'create',
        title: '만들기·정리',
        items: [
          '「새 문서」 → 「문서」 또는 「시트」.',
          '트리에서 끌어 놓기 → 상위 문서 변경.',
          '「서비스」 탭에서 끌어 놓기 → 서비스·유형 변경.',
          '행의 연필 아이콘 → 문서 편집.',
          '상단 탭: 「문서」, 「템플릿」, 「작업·장애」, 「AI 정리」, 「연동」.',
        ],
      },
      {
        id: 'confluence',
        title: 'Confluence 가져오기',
        steps: [
          '「Confluence 가져오기」 클릭.',
          '「간편 검색」 또는 「CQL 직접 입력」 선택.',
          '「검색」 → 페이지 선택.',
          '「미리보기」로 추가·갱신 확인.',
          '가져올 문서 체크 → 가져오기.',
        ],
        notes: [
          { kind: 'warn', text: '「로컬 수정 덮어씀」 행은 선택 시 PEP 수정이 사라짐.' },
        ],
      },
      {
        id: 'sync',
        title: '게시·권한',
        items: [
          '행의 게시 아이콘 → Confluence 게시.',
          '행의 내려받기 아이콘 → 다시 가져오기.',
          '「확인 필요」 줄의 「보기」 → 문제 문서만 표시.',
          '「재게시」 → 게시 안 한 수정본 일괄 게시.',
          '게시·가져오기·트리 이동은 operator 이상.',
          '동기화 설정은 admin.',
        ],
        notes: [
          { kind: 'tip', text: '일괄 재게시는 Confluence 가 더 최신인 문서를 건너뜀.' },
        ],
      },
    ],
  },
  {
    key: 'documents-view',
    group: '지식·문서',
    title: '문서 열람',
    route: '/documents',
    paths: ['/documents/:kind/:id'],
    summary: '본문 읽기와 문서 기반 질문.',
    sections: [
      {
        id: 'actions',
        title: '머리 버튼',
        items: [
          '「편집」 → 문서 수정.',
          '「하위 문서」 → 이 문서 아래에 새 문서.',
          '「공유」 → 메신저로 문서 링크 전송.',
          '「게시」 → Confluence 게시.',
          '「다시 가져오기」: Confluence 연결 문서만.',
          '「원래 화면」: 문서가 아닌 종류의 원본 화면.',
        ],
      },
      {
        id: 'panel',
        title: '어시스턴트 사이드바',
        items: [
          '오른쪽 끝 「어시스턴트」 클릭 → 펼치기. 머리 줄 클릭 → 접기.',
          '처음엔 접힘. 접으면 본문이 넓어짐.',
          '왼쪽 가장자리 끌기 → 폭 조절. 더블클릭 → 기본 폭.',
          '「묻기」: 질문 입력 → 어시스턴트 새 대화.',
          '「관련」: 비슷한 문서 목록.',
          '「이력」: 이전 버전 보기.',
          '「댓글」: 댓글 남기기. Ctrl/⌘+Enter.',
          '「정보」: 유형, 상태, 작성자, 수정일.',
          '「이력」, 「댓글」은 문서 종류만.',
        ],
        notes: [
          { kind: 'tip', text: '「묻기」는 입력창만 채움. 보내기는 직접.' },
        ],
      },
      {
        id: 'restore',
        title: '버전 되돌리기',
        steps: [
          '「어시스턴트」 펼치기 → 「이력」 탭.',
          '버전 클릭 → 본문 확인.',
          '「되돌리기」 → 확인.',
        ],
        notes: [
          { kind: 'tip', text: '현재 본문도 이력에 남음.' },
          { kind: 'warn', text: '편집·되돌리기는 operator 이상.' },
        ],
      },
    ],
  },
  {
    key: 'documents-edit',
    group: '지식·문서',
    title: '문서 작성·수정',
    route: '/documents/guide/new',
    paths: ['/documents/guide/new', '/documents/guide/:id/edit'],
    summary: '문서 쓰기와 속성 지정.',
    sections: [
      {
        id: 'write',
        title: '작성 절차',
        steps: [
          '제목 입력.',
          '빈 새 문서면 「템플릿」 선택 가능.',
          '본문 입력. / 입력 → 블록 삽입.',
          '오른쪽 「속성」에서 상위, 유형, 서비스 지정.',
          '「저장」 또는 Ctrl/⌘+S.',
        ],
      },
      {
        id: 'blocks',
        title: '삽입·속성',
        items: [
          '삽입 가능: 이미지, 표, 코드 블록, 콜아웃, 토글.',
          'draw.io, Mermaid, HTML 블록.',
          '마크다운 가져오기.',
          '상태: 「초안」, 「활성」, 「보관」.',
          '공개: 「파트」 전체, 「나만」.',
          '「더보기」: 우선순위, 태그 등.',
        ],
        notes: [
          { kind: 'tip', text: '공개·작성자 표시는 소유자 또는 admin 만 변경.' },
        ],
      },
      {
        id: 'safety',
        title: '임시 저장·삭제',
        items: [
          '입력을 멈추면 브라우저에 임시 저장.',
          '임시 저장본은 「복원」 또는 「버리기」.',
          '「저장」 전에는 다른 사람에게 안 보임.',
          '수정 중 「삭제」 → 문서 삭제.',
        ],
        notes: [
          { kind: 'warn', text: '삭제는 복구 불가.' },
          { kind: 'warn', text: '하위 문서가 있으면 삭제 불가.' },
        ],
      },
    ],
  },
  {
    key: 'documents-templates',
    group: '지식·문서',
    title: '문서 템플릿',
    route: '/documents/templates',
    paths: ['/documents/templates'],
    summary: '파트 공용 문서 틀 관리.',
    sections: [
      {
        id: 'use',
        title: '할 수 있는 일',
        items: [
          '「파트 템플릿」: 함께 고치는 틀.',
          '「기본 템플릿」: 읽기 전용.',
          '「복사」 → 기본 템플릿을 파트 템플릿으로.',
          '편집기의 「템플릿」 메뉴에서 사용.',
        ],
      },
      {
        id: 'edit',
        title: '템플릿 만들기',
        steps: [
          '「새 템플릿」 클릭.',
          '이름, 유형, 설명 입력.',
          '본문 작성.',
          '「저장」.',
        ],
        notes: [
          { kind: 'warn', text: '추가·수정·삭제는 operator 이상.' },
        ],
      },
    ],
  },
  {
    key: 'documents-work',
    group: '지식·문서',
    title: '작업·장애 기록',
    route: '/documents/work',
    paths: ['/documents/work'],
    summary: '작업과 장애를 문서로 정리.',
    sections: [
      {
        id: 'view',
        title: '보기',
        items: [
          '최근 90일 기록.',
          '「작업 이력」 또는 「장애 대응」 전환.',
          '서비스 선택.',
          '제목 클릭 → 업무 상세.',
          '「작업 기록」, 「장애 기록」 → 업무 새로 등록.',
        ],
      },
      {
        id: 'convert',
        title: '문서로 정리',
        steps: [
          '행의 「문서로 정리」 클릭.',
          '생성된 문서 확인.',
          '필요하면 「편집」.',
        ],
        notes: [
          { kind: 'tip', text: '업무 1건당 문서 1개.' },
          { kind: 'tip', text: '장애 문서는 설정에 따라 메신저 알림.' },
        ],
      },
    ],
  },
  {
    key: 'documents-proposals',
    group: '지식·문서',
    title: 'AI 정리',
    route: '/documents/proposals',
    paths: ['/documents/proposals'],
    summary: 'LLM 초안을 승인해 문서로 만들기.',
    sections: [
      {
        id: 'create',
        title: '새 정리',
        steps: [
          '「새 정리」 클릭.',
          '만들 문서 선택: 요약, SOP, FAQ, 장애 회고.',
          '제목 입력.',
          '원본 문서 체크. 최대 12건.',
          '「정리」 → 응답 대기.',
        ],
      },
      {
        id: 'review',
        title: '검토',
        steps: [
          '「제안」 목록에서 선택.',
          '본문 고치기.',
          '서비스, 상위 문서 선택.',
          '「승인」 또는 「거절」.',
          '승인 후 「문서 열기」.',
        ],
      },
      {
        id: 'caution',
        title: '주의',
        items: [
          '새 정리·승인·거절은 operator 이상.',
          '초안 근거는 고른 문서만.',
          'LLM 실패 시 「실패」 행에 사유.',
        ],
        notes: [
          { kind: 'tip', text: '원본에 「나만 보기」가 있거나 테넌트가 섞이면 결과는 「나만 보기」.' },
        ],
      },
    ],
  },
  {
    key: 'documents-settings',
    group: '지식·문서',
    title: '문서 연동',
    route: '/documents/settings',
    paths: ['/documents/settings'],
    summary: 'zip 이동, 메신저 알림, draw.io 설정.',
    sections: [
      {
        id: 'zip',
        title: '내보내기·가져오기',
        items: [
          '내보낼 범위: 전체 또는 문서 하나와 하위.',
          '「zip 받기」 → 내려받기.',
          '가져올 위치 선택 → 「zip 가져오기」.',
          '가져오기 형식: .html, .md, .txt.',
          '최대 500개. 업로드 30MB.',
          '가져오기는 operator 이상.',
        ],
      },
      {
        id: 'messenger',
        title: '메신저·편집기',
        steps: [
          '설정의 알림 채널에 Webhook 등록.',
          '「알림 채널」 선택.',
          '「AI 정리 승인」, 「장애 문서」 알림 켜기.',
          '「draw.io 주소」 입력.',
          '「저장」.',
        ],
        notes: [
          { kind: 'warn', text: '변경은 admin 만.' },
          { kind: 'tip', text: 'draw.io 주소가 없으면 파일 가져오기만 가능.' },
        ],
      },
      {
        id: 'confluence',
        title: 'Confluence 기본값',
        items: [
          '「Confluence 동기화」 클릭. admin 전용.',
          '기본 스페이스 키, 부모 페이지 ID.',
          '가져오기 기본 분류, 게시 제목 접두어.',
        ],
      },
    ],
  },
  {
    key: 'llm-wiki',
    group: '지식·문서',
    title: 'LLM 위키',
    route: '/llm-wiki',
    paths: ['/llm-wiki'],
    summary: 'AI 가 근거로 쓰는 사내 문서 관리.',
    sections: [
      {
        id: 'tabs',
        title: '탭',
        items: [
          '「위키 페이지」: 주제별 요약.',
          '「원문 문서」: 원문과 청크.',
          '「소스」: 원문을 가져올 곳.',
          '「변경 제안」: 승인 대기 초안.',
          '「검색」: 원문 검색.',
        ],
      },
      {
        id: 'source',
        title: '소스 등록',
        steps: [
          '「소스」 탭 → 「소스 추가」.',
          '종류 선택: Git, Confluence, 서버 경로, 업로드.',
          '범위 입력 → 저장.',
          'Confluence 는 「범위 확인」으로 대상 미리 보기.',
          '「동기화」 또는 「업로드」.',
        ],
        notes: [
          { kind: 'warn', text: '.zip 업로드는 전체 교체.' },
          { kind: 'tip', text: 'Git 토큰은 직접 입력 금지. 자격 증명 참조 사용.' },
        ],
      },
      {
        id: 'page',
        title: '위키 페이지 만들기',
        steps: [
          '제목 입력. 주제 질의는 선택.',
          '「페이지 만들기」.',
          '「초안 만들기」 → 변경 제안 생성.',
          '「변경 제안」 탭에서 본문 비교.',
          '필요하면 고친 뒤 승인. 아니면 거절.',
        ],
      },
      {
        id: 'perm',
        title: '권한·주의',
        items: [
          '추가, 동기화, 승인, 삭제는 admin.',
          '초안은 승인 전까지 페이지에 반영 안 됨.',
          '임베딩이 없으면 키워드 검색.',
        ],
      },
    ],
  },
  {
    key: 'assistant',
    group: '지식·문서',
    title: 'DEVOPS AI ASSISTANT',
    route: '/assistant',
    paths: ['/assistant/*'],
    summary: '조회 전용 운영 AI 어시스턴트.',
    sections: [
      {
        id: 'ask',
        title: '질문하기',
        steps: [
          '상단바 로봇 아이콘 또는 Ctrl/⌘+J.',
          '클러스터, 네임스페이스 선택.',
          '@ 로 기능 선택. 선택 사항.',
          '클립 아이콘 → 글자 파일 첨부.',
          '질문 입력 → 보내기.',
        ],
        notes: [
          { kind: 'tip', text: '첨부는 최대 5개. 파일당 512KB.' },
          { kind: 'warn', text: '「중지」한 질문과 답은 기록에 안 남음.' },
        ],
      },
      {
        id: 'answer',
        title: '답 확인',
        items: [
          '「조사 과정」: 호출한 조회 도구와 결과.',
          '근거 번호 클릭 → 해당 조사 걸음.',
          '「인용 문서」 → 원문 열기.',
          '「확인 못 함」: 조회에 실패한 항목.',
          '복사, 다시 생성.',
          '좋아요, 아쉬워요. 아쉬워요는 사유 필수.',
        ],
      },
      {
        id: 'manage',
        title: '기능·프로젝트',
        items: [
          '「새 대화」: 대화 시작.',
          '「채팅」 목록: 이름 바꾸기, 삭제.',
          '「기능 센터」: 기능 추가, 가져오기, 복사.',
          '기능 편집: 지침, 도구, 출력 틀 지정.',
          '「AI 초안」: 한 문장으로 기능 채우기.',
          '「프로젝트」: 지침, 지식, 기본 범위 묶음.',
          '「도구」 탭: 사용 가능한 조회 도구.',
        ],
      },
      {
        id: 'perm',
        title: '권한·주의',
        items: [
          '클러스터는 조회만. 변경 실행 없음.',
          '조치는 제안과 화면 링크로 안내.',
          '기능 저장 「나만」: 본인.',
          '「프로젝트」 범위: operator 이상.',
          '「전체」 범위: admin.',
        ],
      },
    ],
  },
  {
    key: 'sheets',
    group: '지식·문서',
    title: '시트',
    route: '/sheets',
    paths: ['/sheets', '/sheets/:id'],
    summary: 'Excel 방식 시트 작성과 공유.',
    sections: [
      {
        id: 'list',
        title: '목록',
        items: [
          '「새 시트」 → 빈 시트.',
          '「가져오기」 → .xlsx, .xlsm, .csv.',
          '검색: 제목, 파일 이름.',
          '「내 문서」, 「호환 경고」로 거르기.',
          '행에서 xlsx 내보내기, 삭제.',
        ],
        notes: [
          { kind: 'tip', text: '.xls 는 .xlsx 로 다시 저장 후 가져오기.' },
          { kind: 'warn', text: '삭제하면 버전 기록도 삭제. operator 이상.' },
        ],
      },
      {
        id: 'edit',
        title: '편집',
        items: [
          '도구 모음: 서식, 병합, 정렬, 틀 고정.',
          '필터, 조건부 서식, 데이터 유효성.',
          '차트 삽입, 피벗 테이블.',
          '「PEP 데이터」 → 클러스터·노드 목록을 새 시트로.',
          '오른쪽 클릭 → 행·열 삽입, 메모, 범위 링크 복사.',
          'Ctrl+F 찾기. Ctrl+H 바꾸기.',
          '하단 탭: 시트 추가, 이름 바꾸기, 이동.',
        ],
      },
      {
        id: 'save',
        title: '저장·버전',
        items: [
          '자동 저장. 저장 버튼 없음.',
          '「버전」 → 「비교」 또는 「되돌리기」.',
          '상단의 「xlsx」, 「csv」 → 내보내기.',
          '「csv」는 지금 보는 시트만.',
          '여러 명 동시 편집 가능.',
        ],
        notes: [
          { kind: 'warn', text: '저장 충돌 시 「새로 불러오기」.' },
          { kind: 'warn', text: '가져올 때 일부 Excel 기능은 빠짐. 미리 읽기 목록 확인.' },
        ],
      },
    ],
  },
  {
    key: 'chart-maker',
    group: '지식·문서',
    title: '차트메이커',
    route: '/chart-maker',
    paths: ['/chart-maker', '/chart-maker/new', '/chart-maker/:id'],
    summary: '클러스터 데이터로 특수 차트 만들기.',
    sections: [
      {
        id: 'list',
        title: '목록',
        items: [
          '「새 차트」 → 편집 화면.',
          '검색: 제목, 클러스터.',
          '유형 선택, 「내 차트」로 거르기.',
          '제목 클릭 → 저장한 차트 열기.',
          '차트 유형 9종: 간트, 캔들스틱, 이중 축 등.',
        ],
      },
      {
        id: 'draw',
        title: '그리기',
        steps: [
          '「유형」 선택.',
          '제목, 클러스터, 네임스페이스, 기간 입력.',
          '데이터와 필드 매핑 지정.',
          '「그리기」 클릭.',
          '「미리보기」 확인.',
        ],
        notes: [
          { kind: 'tip', text: '데이터 조회는 「그리기」를 눌러야 실행.' },
          { kind: 'tip', text: '일부 차트는 「노드 메트릭」을 원천으로 선택 가능.' },
        ],
      },
      {
        id: 'save',
        title: '저장·버전',
        items: [
          '「저장 메모」 입력. 선택 사항.',
          '「저장」 → 새 버전.',
          '「사본 저장」 → 별도 차트.',
          '「버전」 → 「불러오기」 → 저장.',
        ],
      },
      {
        id: 'perm',
        title: '권한·주의',
        items: [
          '조회는 본인의 클러스터 권한 기준.',
          'PromQL 차트는 클러스터의 Prometheus 필요.',
          '삭제는 operator 이상.',
          '다른 사람이 먼저 저장하면 저장 거절.',
        ],
      },
    ],
  },
];
