"""Observability 도메인 서비스.

- `catalog_seed` : 관측 모듈/지표 카탈로그 기본값 seed
"""
from app.services.observability.catalog_seed import seed_observability_catalog

__all__ = ["seed_observability_catalog"]
