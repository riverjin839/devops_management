"""서비스 구성 — 구성 요소 버전 파생(순수 함수, DB 없음)."""
from datetime import datetime
from types import SimpleNamespace as NS

from app.services.service_config import component_versions as CV

T = datetime(2026, 11, 30, 12, 0, 0)


def snap(component, version=None, data=None):
    return NS(component=component, version=version, data=data or {}, collected_at=T)


def kubelet(node, ver, runtime="containerd://1.7.13", kernel="5.14.0-427", os_image="AlmaLinux 9.4"):
    return snap(f"kubelet:{node}", ver, {"kubeletVersion": ver, "containerRuntime": runtime,
                                         "kernelVersion": kernel, "osImage": os_image})


def test_image_tag_strips_digest_and_registry_port():
    assert CV.image_tag("reg:5000/cilium/cilium:v1.15.3@sha256:abcd") == "v1.15.3"
    assert CV.image_tag("reg:5000/cilium/cilium@sha256:abcd") is None
    assert CV.image_tag("registry.k8s.io/kube-apiserver:v1.30.2") == "v1.30.2"
    assert CV.image_tag(None) is None


def test_runtime_version():
    assert CV.runtime_version("containerd://1.7.13") == ("containerd", "1.7.13")
    assert CV.runtime_version("cri-o://1.29.1") == ("cri-o", "1.29.1")
    assert CV.runtime_version(None) == (None, None)


def test_static_pod_per_node_and_mixed():
    snaps = [
        snap("static_pod:kube-apiserver:cp-01", "v1.30.2", {"image": "k8s/kube-apiserver:v1.30.2"}),
        snap("static_pod:kube-apiserver:cp-02", "v1.30.2", {"image": "k8s/kube-apiserver:v1.30.2"}),
        snap("static_pod:kube-apiserver:cp-03", "v1.29.6", {"image": "k8s/kube-apiserver:v1.29.6"}),
        snap("kube_apiserver", "v1.30.2"),
    ]
    out = CV.build("kube-apiserver", snaps)
    c = out["components"][0]
    assert [n["node"] for n in c["nodes"]] == ["cp-01", "cp-02", "cp-03"]
    assert c["primary"] == "v1.30.2" and c["mixed"]
    assert out["distinct"] == 2 and out["level"] == "warning"  # 1 minor 차이는 허용 — 혼재 경고만


def test_static_pod_digest_version_recomputed_from_image():
    snaps = [snap("static_pod:etcd:cp-01", "abcdef0123456789abcdef0123456789", {"image": "k8s/etcd:3.5.12-0@sha256:abcdef0123456789abcdef0123456789"})]
    assert CV.build("etcd", snaps)["primary"] == "3.5.12-0"


def test_falls_back_to_representative_pod():
    out = CV.build("kube-scheduler", [snap("kube_scheduler", "v1.30.2")])
    assert out["components"][0]["nodes"][0]["node"] == CV.REPRESENTATIVE_NODE


def test_kubelet_skew_against_apiserver():
    snaps = [
        snap("static_pod:kube-apiserver:cp-01", "v1.30.2"),
        kubelet("w1", "v1.30.2"), kubelet("w2", "v1.27.9"), kubelet("w3", "v1.26.1"), kubelet("w4", "v1.31.0"),
    ]
    out = CV.build("kubelet", snaps)
    msgs = {s["node"]: s for s in out["skew"] if s["node"]}
    assert msgs["w2"]["level"] == "warning"   # 3 minor = 허용 한계
    assert msgs["w3"]["level"] == "critical"  # 4 minor
    assert msgs["w4"]["level"] == "critical"  # API 서버보다 높음
    assert "w1" not in msgs
    assert out["level"] == "critical" and out["api_reference"] == "v1.30.2"


def test_skew_uses_k8s_server_when_no_static_pods():
    snaps = [snap("k8s_server", "v1.30.2"), snap("static_pod:kube-scheduler:cp-01", "v1.28.0")]
    out = CV.build("kube-scheduler", snaps)
    assert any(s["level"] == "critical" for s in out["skew"])


def test_containerd_and_linux_from_node_info():
    snaps = [kubelet("w1", "v1.30.2"), kubelet("w2", "v1.30.2", runtime="containerd://1.7.20", kernel="5.14.0-503")]
    ctd = CV.build("containerd", snaps)
    assert ctd["components"][0]["versions"] == [{"version": "1.7.13", "count": 1}, {"version": "1.7.20", "count": 1}]
    assert ctd["components"][0]["nodes"][0]["detail"] == "containerd"
    linux = CV.build("linux", snaps)
    assert [c["key"] for c in linux["components"]] == ["kernel", "os-image"]
    assert linux["components"][1]["mixed"] is False


def test_cilium_per_node_and_config():
    snaps = [
        snap("cilium_agent", "v1.15.3"),
        snap("cilium_agent:w1", "v1.15.3"), snap("cilium_agent:w2", "v1.15.3"),
        snap("cilium_operator", "v1.15.3"), snap("cilium_config", "v1.15.3"),
    ]
    out = CV.build("cilium", snaps)
    keys = [c["key"] for c in out["components"]]
    assert keys == ["cilium-agent", "cilium-operator", "cilium-config"]
    assert len(out["components"][0]["nodes"]) == 2 and out["level"] == "ok"


def test_cilium_representative_only():
    out = CV.build("cilium", [snap("cilium_agent", "v1.15.3")])
    assert out["components"][0]["nodes"][0]["node"] == CV.REPRESENTATIVE_NODE


def test_nic_driver_and_firmware():
    st = NS(node="w1", source="agent", collected_at=T, received_at=T, interfaces=[
        {"name": "ens1f0", "driver": {"driver": "ice", "version": "1.13.7", "firmware": "4.40 0x8001"}},
        {"name": "bond0", "driver": None},
        "broken",
    ])
    out = CV.build("nic", [], [st])
    drv, fw = out["components"]
    assert drv["nodes"][0] == {"node": "w1 · ens1f0", "version": "ice 1.13.7", "source": "노드 에이전트",
                               "recorded_at": T.isoformat()}
    assert fw["primary"] == "4.40 0x8001"


def test_empty_is_safe():
    for key in CV.SERVICE_KEYS:
        out = CV.build(key, [])
        assert out["components"] == [] and out["primary"] is None and out["level"] == "ok"


def test_broken_snapshot_data_is_safe():
    out = CV.build("kubelet", [snap("kubelet:w1", "v1.30.2", data=None)])
    assert out["components"][0]["nodes"][0]["version"] is None
