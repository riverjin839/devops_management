---
name: add-deep-checker
description: K8S 인스펙터에 새 내장 점검(Python 체커)을 추가할 때 사용. 예) 인증서 만료, 스토리지(MinIO/Ceph) health, 네트워크 도달성처럼 명령 한 줄로 판정할 수 없어 조회·계산·판정을 코드로 해야 하는 점검. 명령 한 줄·HTTP·kubectl·PromQL 로 되는 점검은 코드 없이 인스펙터 화면에서 만든다.
---

# 새 내장 점검 추가

먼저 **코드가 필요한지** 본다. 명령 하나의 출력으로 판정되면 K8S 인스펙터 ▸ 그룹 탭에서 항목(bash·ansible·k8s_api)을 만들고,
HTTP·kubectl·PromQL 은 `custom_http`·`custom_kubectl`·`custom_promql` 내장 점검을 골라 만든다. 여러 응답을 모아 계산해야 할 때만 체커를 쓴다.

체커 1개 = `DeepCheckerBase` 하위 클래스 1개 = `REGISTRY` 1행 = 인스펙터 내장 판정기 `check.<종류>` 1개. 구조는 `docs/DEEP_CHECKER_GUIDE.md`.

## 절차
1. **체커** — `backend/app/services/registered_checks/<name>_checker.py`
   - 클래스 속성 `check_type`·`display_name`, `run(self, ctx: DeepCheckContext) -> DeepCheckOutcome`. 예외·소요 시간은 `safe_run` 이 맡는다.
   - `ctx.cluster`·`ctx.thresholds`·`ctx.params` 만 쓴다. 핵심 동작은 `with self._step("id", "label") as st:` 로 감싼다.
   - **대상 클러스터를 바꾸지 않는다** — K8S API 읽기나 이미 수집한 `ClusterConfigSnapshot` 비교로 처리한다. Pod 생성이 꼭 필요하면 설명에 적는다.
   - 문제 대상은 `details` 의 목록 키로 준다 — 새 키면 `services/inspector/checks.py` 의 `_BAD_KEYS` 에 더해야 결과의 대상 목록에 나온다.
   - 연결 실패는 `collection_error` 로 알린다(클러스터 문제가 아니라 수집 실패로 센다).
2. **레지스트리** — `registry.py` 의 `REGISTRY` 에 `(Checker, DeepCheckTypeSpec(...))`, `STEP_PLANS` 에 `(step_id, label)` 목록.
   켜기 전에 주소·자격이 필요하거나 무거우면 `default_enabled=False`.
3. **기본 항목** — `services/inspector/checks.py` `_DEFAULTS` 에 (종류·제목·영역·그룹·심각도·설명) 한 줄.
4. **문서** — `docs/DEEP_CHECKER_GUIDE.md` 목록.

## UI-First (CLAUDE.md §UI-First 원칙)
- 환경마다 다른 값(네임스페이스·라벨·경로·주소·타임아웃·실행 경로)은 `param_fields`/`threshold_fields` 로 선언한다 — 선언한 값만 화면에서 고칠 수 있다.
- 필드마다 `label`·`help` 를 채우고, 동작이 갈리면 `source: auto|pod|snapshot` 처럼 고르게 한다.
- 자격증명은 params 에 넣지 않는다. SSH 가 필요하면 수집 화면이 남긴 스냅샷을 읽는다(`etcd_defrag`·`cert_expiry`).

## 검증
- `pytest tests/test_inspector*.py tests/test_custom_registered_checks.py` + 새 체커의 판정 테스트(가짜 응답).
- 화면: 인스펙터 ▸ 그룹 ▸ 정기 점검에 새 항목이 보이는지, 실행하면 결과·대상이 나오는지.
