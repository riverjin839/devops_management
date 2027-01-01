# MCP 가이드 — 로컬 LLM 으로 PEP 운영하기

AI 클라이언트가 PEP 의 점검·모니터링·대응·작업 기능을 쓰게 하는 MCP 서버(`POST /api/v1/mcp`)의 사용법이다. 결정은 D-324.

## 켜기

1. **설정 ▸ MCP** 에서 「사용」을 켠다(관리자).
2. 쓸 도구를 허용한다. 실행 도구 7개는 처음에 꺼져 있다.
3. 토큰을 발급한다. 실행 도구까지 쓰려면 「실행 허용」을 고른다(운영자 이상).

실행 도구는 세 조건이 모두 맞아야 목록에 나온다 — 관리자 허용, 「실행 허용」 토큰, 토큰 소유자가 운영자 이상.

## 연결

| 클라이언트 | 방법 |
|---|---|
| HTTP MCP 지원 | 주소 `https://<PEP>/api/v1/mcp`, 헤더 `Authorization: Bearer <토큰>` |
| stdio 만 지원 | 명령 `python3 pep_mcp.py stdio`, 환경 변수 `PEP_MCP_URL`·`PEP_MCP_TOKEN` |
| 로컬 LLM 과 바로 대화 | `python3 pep_mcp.py chat` |

`scripts/mcp/pep_mcp.py` 는 표준 라이브러리만 쓴다. 폐쇄망 PC 에는 파일 하나만 복사한다.

```bash
export PEP_MCP_URL=https://pep.example.local/api/v1/mcp
export PEP_MCP_TOKEN=<발급한 토큰>
export LLM_BASE_URL=http://localhost:11434/v1   # Ollama. vLLM·LM Studio 등 OpenAI 호환 주소
export LLM_MODEL=<도구 호출을 지원하는 모델>
python3 pep_mcp.py tools
python3 pep_mcp.py chat --area 점검 "ops-prod 정기 점검에서 문제만 알려줘"
```

- `chat` 은 실행 도구를 부를 때마다 y/N 을 묻는다.
- 작은 모델은 `--area`(점검·모니터링·대응·작업)로 도구를 줄이면 잘 고른다.
- 사내 인증서는 `SSL_CERT_FILE` 로 지정한다.

## 도구

| 영역 | 조회 | 실행 |
|---|---|---|
| 운영 점검 | `list_clusters` `best_practices` `upgrade_impact` `effective_access` `inspection_groups` `inspection_results` `inspection_jobs` `inspection_run` `gitlab_changes` | `run_inspection` `save_inspection_job` `create_gitlab_mr` |
| 운영 모니터링 | `priority_metrics` `query_metrics`(운영자 이상) `node_health` `service_status` | — |
| 운영 대응 | `investigate` `relations` `service_path` `incidents` `search_wiki` | `update_incident` `propose_wiki_page` |
| 운영 작업 | `get_resource` `list_changes` `gitops_apps` `work_items` `member_work` | `create_work_item` `update_work_item` |

- `run_inspection` 은 정기 실행에 등록된 (클러스터, 그룹)만 돌린다. JOB 의 SSH 계정은 화면에서만 넣는다.
- `save_inspection_job` 으로 주기만 바꾸면 꺼 둔 JOB 은 꺼진 채로 남는다.
- `investigate` 는 근거와 발견만 준다. 결론은 부르는 쪽 모델이 내고, 로그·이벤트에 든 비밀번호·토큰은 가린다.
- `effective_access` 는 위험이 있는 계정만 준다(쿠버네티스 시스템 계정은 수만). 바인딩·규칙은 `namespace`·`name` 을 함께 준다.
- `inspection_results` 의 명령에 든 비밀번호·토큰은 `****` 로 가린다.
- `create_gitlab_mr` 은 MR 만 만든다. 승인·병합은 GitLab 에서, 가져오기는 PEP 화면에서 사람이 한다.
- `propose_wiki_page` 는 변경 제안만 만든다. 관리자가 LLM 위키에서 승인해야 반영된다. 새 페이지는 관리자 토큰만 만든다.
- 클러스터 리소스를 바꾸거나 배포하는 도구는 없다.

## 권한과 기록

- 토큰 소유자가 볼 수 없는 클러스터·업무는 도구에서도 보이지 않는다. 실행은 그 클러스터의 operate 권한이 필요하다.
- 도구 호출마다 감사 로그 `mcp.tool_call` 이 남는다. 실행 도구는 화면에서 한 것과 같은 감사 기록도 남긴다.

## 도구 추가

`backend/app/services/mcp/ops.py` 에 함수와 `Tool(...)` 한 줄을 넣는다. 설정 화면·토큰 권한·감사는 자동으로 붙는다.
바꾸는 도구는 `write=True` 로 두고, 화면이 쓰는 라우터 함수를 그대로 부른다.
