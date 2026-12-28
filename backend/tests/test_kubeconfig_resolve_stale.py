"""kubeconfig 재구체화 — 표준 저장 경로 파일은 DB 내용의 사본이다.

장애: kubeconfig 를 갱신한 요청을 처리하지 않은 다른 파드/워커의 /tmp 에 옛 파일(만료 토큰)이
남아, 그 파일이 DB 보다 우선 쓰여 401 이 났다(같은 kubeconfig 로 새로 등록하면 정상).
"""
import uuid
from types import SimpleNamespace

from app.config import settings
from app.services import kubeconfig as kc


def _cluster(content, path=None):
    return SimpleNamespace(id=uuid.uuid4(), kubeconfig_content=content, kubeconfig_path=path)


def test_stale_store_file_is_rewritten_from_db(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "kubeconfig_store_dir", str(tmp_path))
    c = _cluster("NEW")
    store = kc.kubeconfig_store_path(c.id)
    with open(store, "w", encoding="utf-8") as f:
        f.write("OLD-EXPIRED-TOKEN")
    c.kubeconfig_path = store

    path, reason = kc.resolve_kubeconfig(c)

    assert reason == "" and path == store
    assert open(path, encoding="utf-8").read() == "NEW"


def test_matching_store_file_is_reused(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "kubeconfig_store_dir", str(tmp_path))
    c = _cluster("SAME")
    c.kubeconfig_path = kc.save_kubeconfig_content(c.id, "SAME")
    path, reason = kc.resolve_kubeconfig(c)
    assert (path, reason) == (c.kubeconfig_path, "")


def test_external_path_is_source_and_backfills_db(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "kubeconfig_store_dir", str(tmp_path / "store"))
    ext = tmp_path / "admin.conf"
    ext.write_text("ROTATED", encoding="utf-8")
    c = _cluster("OLD", str(ext))
    path, reason = kc.resolve_kubeconfig(c)
    assert (path, reason) == (str(ext), "")
    assert c.kubeconfig_content == "ROTATED"


def test_missing_file_regenerated(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "kubeconfig_store_dir", str(tmp_path))
    c = _cluster("X", "/nonexistent/old.yaml")
    path, reason = kc.resolve_kubeconfig(c)
    assert reason == "" and open(path, encoding="utf-8").read() == "X"


def test_undecryptable_content_never_overwrites_file(tmp_path, monkeypatch):
    """SECRET_KEY 가 바뀌어 암호문이 그대로 나온 경우 — 파일을 암호문으로 덮어쓰지 않고 파일로 복구."""
    from app.services import secret_box

    monkeypatch.setattr(settings, "kubeconfig_store_dir", str(tmp_path))
    monkeypatch.setattr(settings, "secret_key", "old-key")
    cipher = secret_box.encrypt("apiVersion: v1\nclusters: []\n")
    monkeypatch.setattr(settings, "secret_key", "new-key")

    good = "apiVersion: v1\nclusters: [{name: a}]\n"
    c = _cluster(cipher)
    c.kubeconfig_path = kc.save_kubeconfig_content(c.id, good)

    path, reason = kc.resolve_kubeconfig(c)
    assert reason == "" and open(path, encoding="utf-8").read() == good
    assert c.kubeconfig_content == good  # 현재 키로 재암호화되도록 DB 백필

    c2 = _cluster(cipher)  # 파일도 없으면 사유 반환
    path, reason = kc.resolve_kubeconfig(c2)
    assert path is None and "SECRET_KEY" in reason
