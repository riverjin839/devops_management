"""DEVOPS AI ASSISTANT — 기능 센터(스킬)·도구 레지스트리·프로젝트·대화 컨텍스트 조립.

설계: ``docs/02-design/devops-ai-assistant/README.md``. 어시스턴트는 **읽기 전용** — 도구 레지스트리는
읽기 도구만 받고(``tools.py`` 가 import 시점에 검사), 기능 지침에 쓰기 동사가 있으면 저장을 거부한다.
"""
