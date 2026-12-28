# chart-maker 복사본 — 직접 고치지 말 것

원본은 저장소의 `chart-maker/src` 다. 원본을 고친 뒤 `python3 scripts/chart-maker/sync_vendor.py` 로 다시 복사한다.
CI 가 `--check` 로 원본과 같은지 검사한다(PEP 프론트 이미지는 `frontend/` 만 빌드 컨텍스트라 원본을 직접 import 할 수 없다).
