"""폐쇄망 배포에서 공개 레지스트리를 가리키는 이미지가 남지 않는지 — base · airgap overlay · deploy-airgap.sh 목록을 맞춰 본다."""
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "deploy/k8s/base"
OVERLAY = ROOT / "deploy/k8s/overlays/airgap/kustomization.yaml"
SCRIPT = ROOT / "scripts/deploy/deploy-airgap.sh"
EXAMPLE_REGISTRY = "registry.company.internal:5000/"
# 스크립트가 공개 이미지 목록이 아니라 따로 빌드·미러링하는 이미지
OWN_IMAGES = ("k8s-monitor/backend", "k8s-monitor/frontend", "ollama-qwen2.5-coder")


def _overlay_images() -> list[dict]:
    return yaml.safe_load(OVERLAY.read_text(encoding="utf-8"))["images"]


def test_every_base_image_is_mapped_to_internal_registry():
    used = {
        image
        for path in BASE.rglob("*.yaml")
        if path.parent.name != "observability"  # 선택 구성 — base kustomization 에 들어 있지 않다
        for image in re.findall(r"^\s*-?\s*image:\s*(\S+)", path.read_text(encoding="utf-8"), re.M)
    }
    mapped = {entry["name"] for entry in _overlay_images()}
    # kustomize 의 name 은 태그를 뺀 이름으로도, 태그까지 적은 이름으로도 맞는다
    missing = {image for image in used if image not in mapped and image.rsplit(":", 1)[0] not in mapped}
    assert used and not missing
    assert all(entry["newName"].startswith(EXAMPLE_REGISTRY) for entry in _overlay_images())


def test_script_mirrors_every_mapped_public_image():
    block = re.search(r"^BASE_IMAGES=\((.*?)^\)", SCRIPT.read_text(encoding="utf-8"), re.M | re.S).group(1)
    mirrored = {entry.split()[1] for entry in re.findall(r'"([^"]+)"', block)}
    expected = {
        f'{name}:{entry["newTag"]}'
        for entry in _overlay_images()
        if (name := entry["newName"].removeprefix(EXAMPLE_REGISTRY)) not in OWN_IMAGES
    }
    assert mirrored == expected
