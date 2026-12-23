"""배포용 DB 이미지에 pgvector 가 들어 있는지 — 없으면 빈 DB 에서 create_all 이 통째로 실패해 로그인부터 500 이 난다."""
from pathlib import Path

import pytest
import yaml

DEPLOY = Path(__file__).resolve().parents[2] / "deploy"
OVERLAYS = sorted((DEPLOY / "k8s/overlays").glob("*/kustomization.yaml"))
VALUES = sorted((DEPLOY / "helm/k8s-daily-monitor").glob("values*.yaml"))


@pytest.mark.parametrize("path", OVERLAYS, ids=lambda p: p.parent.name)
def test_overlay_replaces_plain_postgres(path):
    images = {e["name"]: e for e in yaml.safe_load(path.read_text(encoding="utf-8")).get("images", [])}
    assert images["postgres"]["newName"].endswith("/postgres-pgvector")
    assert images["postgres"]["newTag"] == "pg15"


@pytest.mark.parametrize("path", VALUES, ids=lambda p: p.stem)
def test_helm_values_use_pgvector_image(path):
    image = (yaml.safe_load(path.read_text(encoding="utf-8")).get("postgresql") or {}).get("image", {})
    if path.name == "values.yaml":
        assert image["tag"] == "pg15"
    if "repository" in image or path.name == "values.yaml":
        assert image["repository"].endswith("/postgres-pgvector")
