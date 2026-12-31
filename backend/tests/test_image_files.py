"""이미지 파일 탐색 — 이름·계정 해석, 레지스트리 인증, 레이어 읽기·겹치기, 설정."""
import base64
import gzip
import hashlib
import io
import json
import tarfile
import time
import uuid
from types import SimpleNamespace as NS

import httpx
import pytest
from kubernetes import client as k8s

from app.services.image_files import layers as L
from app.services.image_files import service as F
from app.services.image_files import settings as S
from app.services.image_files.registry import ImageFilesError, Ref, Registry, parse_ref, pull_credentials

CFG = {"max_image_mb": 100, "max_file_mb": 1, "registries": []}


def _tar(*items, compress=True) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name, kind, value in items:
            m = tarfile.TarInfo(name)
            m.type = {"f": tarfile.REGTYPE, "d": tarfile.DIRTYPE, "l": tarfile.SYMTYPE, "h": tarfile.LNKTYPE}[kind]
            if kind == "f":
                m.size = len(value)
                t.addfile(m, io.BytesIO(value))
            else:
                m.linkname = value or ""
                t.addfile(m)
    return gzip.compress(buf.getvalue()) if compress else buf.getvalue()


def _sha(b: bytes) -> str:
    return "sha256:" + hashlib.sha256(b).hexdigest()


def _index(data: bytes):
    return L.read_index(iter([data[i:i + 700] for i in range(0, len(data), 700)]), time.monotonic() + 60)


# ── 이름·계정 ────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("image,want", [
    ("nginx", Ref("docker.io", "library/nginx", "latest", None)),
    ("grafana/grafana:11.0", Ref("docker.io", "grafana/grafana", "11.0", None)),
    ("reg.local:5000/shop/checkout:2.4", Ref("reg.local:5000", "shop/checkout", "2.4", None)),
    ("quay.io/a/b@sha256:" + "a" * 64, Ref("quay.io", "a/b", "latest", "sha256:" + "a" * 64)),
])
def test_parse_ref(image, want):
    assert parse_ref(image) == want


def test_parse_ref_rejects_path_tricks():
    with pytest.raises(ImageFilesError):
        parse_ref("reg.local/../../secret:1")


def _secret(auths, key=".dockerconfigjson"):
    body = {"auths": auths} if key == ".dockerconfigjson" else auths
    return {"data": {key: base64.b64encode(json.dumps(body).encode()).decode()}}


def test_pull_credentials_match_registry_and_longest_path():
    ref = parse_ref("reg.local/shop/checkout:1")
    auth = base64.b64encode(b"robot:pw:1").decode()
    secret = _secret({"reg.local": {"username": "all", "password": "x"}, "reg.local/shop": {"auth": auth},
                      "reg.local/sho": {"username": "no", "password": "x"}})
    assert pull_credentials(secret, ref) == ("robot", "pw:1")
    assert pull_credentials(_secret({"https://index.docker.io/v1/": {"username": "u", "password": "p"}}, ".dockercfg"),
                            parse_ref("nginx")) == ("u", "p")
    assert pull_credentials(_secret({"other.local": {"username": "u", "password": "p"}}), ref) is None
    assert pull_credentials({"data": {".dockerconfigjson": "%%%"}}, ref) is None


# ── 레이어 ───────────────────────────────────────────────────────────────────

def test_index_reads_kinds_and_multi_member_gzip():
    raw = _tar(("./app/", "d", None), ("./app/a.txt", "f", b"hello"), ("app/link", "l", "a.txt"), ("app/hard", "h", "app/a.txt"),
               ("../evil", "f", b"x"), compress=False)
    want = [("app", "d", 0, ""), ("app/a.txt", "f", 5, ""), ("app/link", "l", 0, "a.txt"), ("app/hard", "h", 5, "app/a.txt")]
    assert _index(raw) == want
    assert _index(gzip.compress(raw)) == want
    assert _index(gzip.compress(raw[:1000]) + gzip.compress(raw[1000:])) == want


def test_index_reports_broken_and_oversized(monkeypatch):
    with pytest.raises(ImageFilesError, match="읽을 수 없음"):
        _index(_tar(("a", "f", b"x" * 50_000))[:60])
    monkeypatch.setattr(L, "MAX_UNPACKED", 20_000)
    with pytest.raises(ImageFilesError, match="20 GB"):
        _index(_tar(("a", "f", b"\0" * 100_000)))


def test_index_rejects_huge_extended_header():
    m = tarfile.TarInfo("x")
    m.type, m.size = tarfile.XHDTYPE, 50 * 1024 * 1024
    with pytest.raises(ImageFilesError, match="머리글"):
        _index(m.tobuf() + b"\0" * 2048)


def test_merge_applies_whiteouts_and_replacements():
    base = [("etc", "d", 0, ""), ("etc/a", "f", 1, ""), ("etc/b", "f", 1, ""), ("opt/x/one", "f", 1, ""), ("srv", "d", 0, ""),
            ("srv/old", "f", 1, ""), ("etcetera", "f", 1, "")]
    top = [("etc/.wh.a", "f", 0, ""), ("opt/x/.wh..wh..opq", "f", 0, ""), ("opt/x/two", "f", 2, ""), ("srv", "l", 0, "/data"),
           ("etc/b", "f", 9, "")]
    got = {p: (kind, size, layer) for p, kind, size, _, layer in L.merge([base, top])}
    assert got == {"etc": ("d", 0, 0), "etc/b": ("f", 9, 1), "opt/x/two": ("f", 2, 1), "srv": ("l", 0, 1), "etcetera": ("f", 1, 0)}


def test_merge_removes_directory_with_children():
    got = L.merge([[("d", "d", 0, ""), ("d/x/y", "f", 1, "")], [(".wh.d", "f", 0, "")]])
    assert got == []


def test_commands_skip_empty_layers():
    cfg = {"history": [{"created_by": "/bin/sh -c #(nop) ADD file:1 in / "}, {"created_by": "ENV A=1", "empty_layer": True},
                       {"created_by": "/bin/sh -c apt-get update"}]}
    assert L.commands(cfg, 2) == ["ADD file:1 in /", "RUN apt-get update"]
    assert L.commands(cfg, 3) == ["", "", ""]


def test_as_text():
    assert F.as_text("한글".encode()[:-1]) == "한"
    assert F.as_text(b"\x7fELF\0") is None and F.as_text(b"\xff\xfe") is None


# ── 레지스트리 ───────────────────────────────────────────────────────────────

class FakeRegistry:
    """토큰 인증 + 다른 호스트로 넘기는 blob."""

    def __init__(self, layers, realm="https://auth.local/token"):
        self.realm, self.seen = realm, []
        config = json.dumps({"history": [{"created_by": f"COPY {i}"} for i in range(len(layers))]}).encode()
        manifest = json.dumps({"config": {"digest": _sha(config)}, "layers": [
            {"digest": _sha(b), "size": len(b), "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip"} for b in layers]}).encode()
        index = json.dumps({"manifests": [
            {"digest": "sha256:" + "0" * 64, "platform": {"os": "linux", "architecture": "arm64"}},
            {"digest": _sha(manifest), "platform": {"os": "linux", "architecture": "amd64"}}]}).encode()
        self.manifests = {"2.4": index, _sha(index): index, _sha(manifest): manifest}
        self.blobs = {_sha(b): b for b in [config, *layers]}
        self.index = _sha(index)

    def __call__(self, req: httpx.Request) -> httpx.Response:
        auth = req.headers.get("authorization")
        self.seen.append((req.url.host, req.url.path, auth))
        if req.url.host == "auth.local":
            ok = auth == "Basic " + base64.b64encode(b"robot:pw").decode()
            return httpx.Response(200, json={"token": "T"}) if ok else httpx.Response(401)
        if req.url.host == "cdn.local":
            return httpx.Response(200, stream=httpx.ByteStream(self.blobs[req.url.path[1:]]))
        if auth != "Bearer T":
            return httpx.Response(401, headers={"www-authenticate": f'Bearer realm="{self.realm}",service=reg.local'})
        what, _, key = req.url.path.removeprefix("/v2/shop/checkout/").partition("/")
        if what == "blobs":
            return httpx.Response(307, headers={"location": f"https://cdn.local/{key}"})
        body = self.manifests.get(key)
        return httpx.Response(200, stream=httpx.ByteStream(body)) if body else httpx.Response(404)


@pytest.fixture
def cluster_api(monkeypatch):
    secret = NS(data=_secret({"reg.local": {"username": "robot", "password": "pw"}})["data"])
    monkeypatch.setattr(k8s.CoreV1Api, "read_namespaced_secret", lambda *_a, **_k: secret)
    monkeypatch.setattr(k8s.CoreV1Api, "read_node", lambda *_a, **_k: NS(status=NS(node_info=NS(architecture="amd64"))))
    F._cache.clear()
    return k8s.ApiClient()


def _pod(digest=None, secrets=True):
    return {"metadata": {"namespace": "app"},
            "spec": {"nodeName": "w1", "containers": [{"name": "app", "image": "reg.local/shop/checkout:2.4"}],
                     **({"imagePullSecrets": [{"name": "regcred"}]} if secrets else {})},
            "status": {"containerStatuses": [{"name": "app", "imageID": f"reg.local/shop/checkout@{digest}" if digest else ""}]}}


LAYERS = [_tar(("app/conf", "f", b"old"), ("app/gone", "f", b"x")),
          _tar(("app/conf", "f", b"port: 8081\n"), ("app/same", "h", "app/conf"), ("app/.wh.gone", "f", b""))]


def test_scan_and_read_through_token_auth_and_redirect(cluster_api):
    fake = FakeRegistry(LAYERS)
    progress = []
    out = F.scan(cluster_api, CFG, _pod(fake.index), "app", lambda d, t: progress.append((d, t)), httpx.MockTransport(fake))
    assert out["files"] == [("app/conf", "f", 11, "", 1), ("app/same", "h", 11, "app/conf", 1)]
    assert out["exact"] and [x["command"] for x in out["layers"]] == ["COPY 0", "COPY 1"]
    assert progress[-1] == (out["size"], out["size"])
    # 넘겨받은 저장소로는 레지스트리 인증을 보내지 않는다
    assert {auth for host, _, auth in fake.seen if host == "cdn.local"} == {None}

    layer = out["layers"][1]["digest"]
    read = lambda path, limit=100: F.read_file(cluster_api, CFG, _pod(), "app", layer, path, limit, httpx.MockTransport(fake))  # noqa: E731
    assert read("app/conf") == (b"port: 8081\n", 11)
    assert read("app/same", 4) == (b"port", 11)
    with pytest.raises(ImageFilesError) as e:
        read("app/none")
    assert e.value.status == 404

    fake.seen.clear()
    F.scan(cluster_api, CFG, _pod(), "app", lambda *_: None, httpx.MockTransport(fake))
    assert not [p for h, p, _ in fake.seen if h == "cdn.local" and p[1:] == layer]  # 읽은 레이어는 다시 받지 않는다


def test_scan_falls_back_to_tag_when_running_digest_is_gone(cluster_api):
    out = F.scan(cluster_api, CFG, _pod("sha256:" + "b" * 64), "app", lambda *_: None, httpx.MockTransport(FakeRegistry(LAYERS)))
    assert out["exact"] is False


def test_read_rejects_layer_outside_the_pods_image(cluster_api):
    with pytest.raises(ImageFilesError) as e:
        F.read_file(cluster_api, CFG, _pod(), "app", "sha256:" + "c" * 64, "etc/passwd", 10, httpx.MockTransport(FakeRegistry(LAYERS)))
    assert e.value.status == 409


def test_scan_reports_missing_account_size_and_platform(cluster_api, monkeypatch):
    run = lambda pod, cfg=CFG, **kw: F.scan(cluster_api, cfg, pod, "app", lambda *_: None, httpx.MockTransport(FakeRegistry(LAYERS, **kw)))  # noqa: E731
    with pytest.raises(ImageFilesError, match="imagePullSecret"):
        run(_pod(secrets=False))
    with pytest.raises(ImageFilesError, match="HTTPS"):
        run(_pod(), realm="http://auth.local/token")
    with pytest.raises(ImageFilesError, match="상한"):
        run(_pod(), {**CFG, "max_image_mb": 0})
    monkeypatch.setattr(k8s.CoreV1Api, "read_node", lambda *_a, **_k: NS(status=NS(node_info=NS(architecture="s390x"))))
    with pytest.raises(ImageFilesError, match="s390x"):
        run(_pod())


def test_connection_error_names_the_host_that_blocked():
    def handler(req):
        if req.url.host == "cdn.local":
            raise httpx.ConnectError("refused", request=req)
        return httpx.Response(307, headers={"location": "https://cdn.local/x"})

    with Registry(parse_ref("reg.local/a/b:1"), CFG, None, httpx.MockTransport(handler)) as reg:
        with pytest.raises(ImageFilesError, match="reg.local 가 넘긴 cdn.local 접속할 수 없음"):
            with reg.blob("sha256:" + "a" * 64):
                pass


def test_mirror_address_is_used_without_the_pods_account():
    row = {**S.REGISTRY, "host": "docker.io", "url": "https://nexus.local/docker-hub"}
    reg = Registry(parse_ref("nginx:1"), {**CFG, "registries": [row]}, ("robot", "pw"))
    assert reg.base == "https://nexus.local/v2/docker-hub/library/nginx" and reg.creds is None


# ── 설정·권한 ────────────────────────────────────────────────────────────────

@pytest.fixture
def db():
    from app.database import Base, SessionLocal, engine
    from app.main import _ensure_pgvector_extension
    from app.models.app_setting import AppSetting

    _ensure_pgvector_extension()
    Base.metadata.create_all(bind=engine)
    s = SessionLocal()
    yield s
    s.rollback()
    s.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).delete()
    s.commit()
    s.close()


@pytest.fixture
def call(db, cluster_api, monkeypatch):
    """(역할, 메서드, 경로, 본문) → 응답. 클러스터 하나와 파드 하나가 있다."""
    from fastapi.testclient import TestClient

    from app.auth.deps import get_current_user
    from app.main import app
    from app.models import Cluster
    from app.models.user import User
    from app.routers import image_files as R

    fake = FakeRegistry(LAYERS)
    monkeypatch.setattr(R, "get_api_client", lambda _c: cluster_api)
    monkeypatch.setattr(F, "read_pod", lambda *_a: _pod(fake.index))
    real = F.Registry
    monkeypatch.setattr(F, "Registry", lambda ref, cfg, pull, _t: real(ref, cfg, pull, httpx.MockTransport(fake)))
    cluster = Cluster(name=f"img-{uuid.uuid4().hex[:8]}", api_endpoint="https://x")
    db.add(cluster)
    db.commit()

    def go(role, method, path, body=None):
        app.dependency_overrides[get_current_user] = lambda: User(id=uuid.uuid4(), username="u", role=role, is_active=True)
        return TestClient(app).request(method, f"/api/v1{path.format(id=cluster.id)}", json=body)

    yield go
    app.dependency_overrides.pop(get_current_user, None)
    db.delete(cluster)
    db.commit()


POD = "/k8s/{id}/image-files/app/checkout-1"


def test_api_lists_previews_and_downloads(call):
    assert call("operator", "GET", POD).json()["containers"][0]["name"] == "app"
    lines = [json.loads(x[6:]) for x in call("operator", "POST", f"{POD}/scan", {"container": "app"}).text.splitlines() if x.startswith("data: ")]
    result = lines[-1]["result"]
    assert lines[0]["type"] == "progress" and result["files"][0] == ["app/conf", "f", 11, "", 1]
    body = {"container": "app", "layer": result["layers"][1]["digest"], "path": "app/conf"}
    assert call("operator", "POST", f"{POD}/read", body).json() == {"text": "port: 8081\n", "size": 11, "truncated": False}
    got = call("operator", "POST", f"{POD}/read", {**body, "download": True})
    assert got.content == b"port: 8081\n" and "filename*=UTF-8''conf" in got.headers["content-disposition"]


def test_api_roles_and_stream_error(call):
    assert call("viewer", "GET", POD).status_code == 403
    assert call("viewer", "POST", f"{POD}/scan", {"container": "app"}).status_code == 403
    assert call("operator", "GET", "/image-files/settings").status_code == 403
    bad = call("operator", "POST", f"{POD}/scan", {"container": "none"}).text
    assert '"type": "error"' in bad and "none" in bad


def _row(**kw):
    return {"host": "reg.local", "url": "", "user": "", "password": "", "verify_tls": True, "ca_cert": "", **kw}


def _save(db, *rows):
    return S.set_settings(db, {"max_image_mb": 500, "max_file_mb": 5, "registries": list(rows)})


def test_settings_keep_password_but_never_show_or_resend_it(db):
    _save(db, _row(user="robot", password="pw"))
    kept = _save(db, _row(user="robot"))
    assert kept["registries"][0]["password_encrypted"]
    shown = S.public(kept)["registries"][0]
    assert shown["has_password"] and "password_encrypted" not in shown
    with pytest.raises(ValueError, match="암호를 다시"):
        _save(db, _row(user="robot", url="https://other.local"))
    with pytest.raises(ValueError, match="암호를 다시"):
        _save(db, _row(user="robot", verify_tls=False))
    assert _save(db, _row())["registries"][0]["password_encrypted"] is None


def test_backup_hides_registry_passwords(db):
    from app.models.app_setting import AppSetting
    from app.services.backup_service import _mask_sensitive, _restore_masked_json

    encrypted = _save(db, _row(user="robot", password="pw"))["registries"][0]["password_encrypted"]
    row = db.query(AppSetting).filter(AppSetting.key == S.SETTINGS_KEY).one()
    masked = _mask_sensitive("app_settings", {"value": row.value}, False)
    assert encrypted not in json.dumps(masked)
    assert _restore_masked_json("app_settings", {"value": masked["value"]}, row)["value"] == row.value
    row.value = _restore_masked_json("app_settings", {"value": masked["value"]}, None)["value"]
    assert S.get_settings(db)["registries"][0]["password_encrypted"] is None


@pytest.mark.parametrize("bad", [_row(host="a b"), _row(url="ftp://x"), _row(ca_cert="nope")])
def test_settings_reject_bad_values(db, bad):
    with pytest.raises(ValueError):
        _save(db, bad)
