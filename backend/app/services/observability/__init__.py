"""Observability 도메인 서비스.

- `catalog_seed`  : 관측 모듈/지표 카탈로그 기본값 seed
- `analysis_hook` : K8S 이벤트 수신 시 AI 자동 분석 큐잉
"""
from app.services.observability.catalog_seed import seed_observability_catalog

__all__ = ["seed_observability_catalog"]
