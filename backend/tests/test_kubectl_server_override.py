"""kubectl 이 `--server <API Endpoint>` 로 kubeconfig server 를 덮어쓰지 않는지.

장애: API Endpoint 가 kubeconfig server 와 다른(나중에 Endpoint 를 고친) 클러스터에서
`kubectl get nodes` 가 `memcache.go:265] couldn't get current server API group list: the server
has asked for the client to provide credentials`(401)로 실패 — 이 클러스터의 토큰을 다른
apiserver 로 보냈기 때문. 같은 kubeconfig 로 새로 등록하면 둘이 일치해 정상이었다.
"""
import subprocess
import uuid
from types import SimpleNamespace

from app.routers import clusters as clusters_router
from app.services.kubeconfig import endpoint_mismatch, kubeconfig_server_of

KC = """apiVersion: v1
kind: Config
clusters:
- name: a
  cluster: {server: "https://10.0.0.1:6443"}
contexts:
- name: ctx
  context: {cluster: a, user: u}
current-context: ctx
users:
- name: u
  user: {token: t}
"""

STDERR = (
    "E1202 10:00:00.123456     185 memcache.go:265] couldn't get current server API group list: "
    "the server has asked for the client to provide credentials\n"
    "E1202 10:00:00.223456     185 memcache.go:265] couldn't get current server API group list: "
    "the server has asked for the client to provide credentials\n"
    "error: You must be logged in to the server (the server has asked for the client to provide credentials)\n"
)


def _cluster(endpoint):
    return SimpleNamespace(id=uuid.uuid4(), name="c", api_endpoint=endpoint)


def test_kubeconfig_server_and_mismatch(tmp_path):
    kc = tmp_path / "kc.yaml"
    kc.write_text(KC)
    assert kubeconfig_server_of(str(kc)) == "https://10.0.0.1:6443"
    assert endpoint_mismatch(_cluster("https://10.0.0.1:6443/"), str(kc)) is None
    assert "10.9.9.9" in endpoint_mismatch(_cluster("https://10.9.9.9:6443"), str(kc))


def test_kubectl_step_does_not_override_server_and_shows_cause(tmp_path, monkeypatch):
    kc = tmp_path / "kc.yaml"
    kc.write_text(KC)
    seen = {}

    def fake_run(cmd, **_kw):
        seen["cmd"] = cmd
        return subprocess.CompletedProcess(cmd, 1, stdout="", stderr=STDERR)

    monkeypatch.setattr(clusters_router.subprocess, "run", fake_run)
    r = clusters_router._verify_step_kubectl_nodes(_cluster("https://10.9.9.9:6443"), str(kc), "")

    assert "--server" not in seen["cmd"]
    assert r["ok"] is False
    assert "memcache.go" not in r["detail"] and "인증 거부(401)" in r["detail"]
    assert "API Endpoint(https://10.9.9.9:6443)" in r["detail"]
