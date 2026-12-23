"""등록 점검 — 인증서/etcd/CNI flow/PVC/이미지 풀/audit 등. 인스펙터 판정기 ``check.<종류>`` 로 돈다."""
from app.services.registered_checks.base import (
    DeepCheckContext,
    DeepCheckOutcome,
    DeepCheckerBase,
)
from app.services.registered_checks.registry import (
    REGISTRY,
    DeepCheckTypeSpec,
)

__all__ = [
    "DeepCheckContext",
    "DeepCheckOutcome",
    "DeepCheckerBase",
    "REGISTRY",
    "DeepCheckTypeSpec",
]
