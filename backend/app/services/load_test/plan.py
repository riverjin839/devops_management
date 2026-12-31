"""테스트 계획 — 종류·강도·대상에서 단계와 실제 명령을 만든다. 화면의 명령 미리보기와 실행이 같은 것을 쓴다."""
from __future__ import annotations

import shlex
from typing import Any, Optional

import yaml

from app.services.load_test import LoadTestError
from app.services.load_test import catalog as CAT

ETCD_PREFIX = "/pep-bench-check-perf/"
PORT = 5201
CONFIG_DIR = "/config"


def _step(key: str, title: str, command: list[str], *, target: str, node: str = "", **more: Any) -> dict[str, Any]:
    return {"key": key, "title": title, "command": command, "target": target, "node": node, **more}


def etcd_files(cfg: dict[str, Any], layout: str, node: str) -> tuple[str, list[str]]:
    """(노드 인증서 디렉터리, etcdctl 접속 옵션)."""
    names = [cfg[f"{layout}_{k}"].replace("{node}", node) for k in ("cacert", "cert", "key")]
    opts = [f"--endpoints={cfg['etcd_endpoint']}"] + [f"--{o}=/etcd-certs/{n}" for o, n in zip(("cacert", "cert", "key"), names)]
    return cfg[f"{layout}_cert_dir"], opts


def _burner_files(cfg: dict[str, Any], params: dict[str, Any], ns: str, label: tuple[str, str]) -> dict[str, str]:
    key, run_id = label
    pod = {"apiVersion": "v1", "kind": "Pod", "metadata": {"name": "load-{{.Iteration}}", "labels": {key: run_id}},
           "spec": {"automountServiceAccountToken": False, "enableServiceLinks": False, "terminationGracePeriodSeconds": 0,
                    "containers": [{"name": "load", "image": cfg["load_pod_image"], "imagePullPolicy": "IfNotPresent", "resources": {"requests": {"cpu": "1m", "memory": "8Mi"}}}]}}
    # 지우는 일은 PEP 가 한다 — 중지해도 남지 않고, Ready 가 안 된 파드를 셀 수 있다
    config = {"global": {"gc": False, "measurements": [{"name": "podLatency"}]},
              "jobs": [{"name": "pep-bench", "jobIterations": params["pods"], "qps": params["qps"], "burst": params["qps"], "namespace": f"{ns}-load",
                        "namespacedIterations": True, "iterationsPerNamespace": params["per_namespace"], "namespaceLabels": {key: run_id}, "cleanup": False,
                        "preLoadImages": False, "waitWhenFinished": True, "maxWaitTimeout": f"{params['wait_min']}m",
                        "objects": [{"objectTemplate": f"{CONFIG_DIR}/pod.yml", "replicas": 1}]}]}
    return {"config.yml": yaml.safe_dump(config, sort_keys=False), "pod.yml": yaml.safe_dump(pod, sort_keys=False)}


def build(cfg: dict[str, Any], kind: str, params: dict[str, Any], target: dict[str, Any], *, ns: str, label: tuple[str, str], layout: str = "kubespray",
          snapshot_class: Optional[str] = None) -> list[dict[str, Any]]:
    """``ns`` 는 이 테스트만 쓰는 네임스페이스(``OWN_NAMESPACE``), ``label`` 은 테스트가 만든 자원에 붙는 라벨."""
    nodes: list[str] = target.get("nodes") or []
    if kind == "cluster_load":
        return [_step("load", f"파드 {params['pods']}개", ["/bin/kube-burner", "init", "-c", f"{CONFIG_DIR}/config.yml", "--skip-log-file"], target="클러스터",
                      files=_burner_files(cfg, params, ns, label))]
    if kind == "storage_check":
        sc = target.get("storage_class")
        if not sc:
            raise LoadTestError(422, "StorageClass 를 고르세요")
        common = ["-s", sc, "-n", ns, "-i", cfg["kubestr_image"]]
        steps = [_step("provisioner", "provisioner 확인", ["/kubestr"], target=sc),
                 _step("pvc", "PVC 생성·쓰기", ["/kubestr", "fio", *common, "-z", f"{params['pvc_gb']}Gi"], target=sc)]
        if snapshot_class:
            # -k: 스냅샷 복제 점검은 뺀다 — 공용 VolumeSnapshotClass 를 만들고, 멈추면 스토리지에 스냅샷이 남는다
            steps.append(_step("snapshot", "스냅샷 복원", ["/kubestr", "csicheck", *common, "-v", snapshot_class, "-k"], target=sc))
        return steps
    if kind == "storage":
        sc = target.get("storage_class")
        if not sc:
            raise LoadTestError(422, "StorageClass 를 고르세요")
        return [_step(key, label, ["fio", f"--name={key}", "--filename=/data/pep.fio", f"--size={params['size_gb']}G", "--direct=1", "--ioengine=libaio", f"--rw={rw}", f"--bs={bs}",
                                   f"--iodepth={params['iodepth']}", f"--runtime={params['runtime_s']}", "--time_based", "--output-format=json,normal"], target=sc)
                for key, rw, bs, label in CAT.FIO_PATTERNS]
    if not nodes:
        raise LoadTestError(422, "노드를 고르세요")
    if kind == "etcd_disk":
        return [_step("fdatasync", f"fdatasync · {n}", ["fio", "--name=etcd", "--directory=/data", "--rw=write", "--ioengine=sync", "--fdatasync=1", f"--size={params['size_mb']}m",
                                                        f"--bs={params['block_bytes']}", "--unlink=1", "--output-format=json,normal"], target=n, node=n) for n in nodes]
    if kind == "etcd_perf":
        cert_dir, opts = etcd_files(cfg, layout, nodes[0])
        return [_step("perf", f"check perf · {nodes[0]}", ["etcdctl", *opts, "check", "perf", f"--load={params['load']}", f"--prefix={ETCD_PREFIX}"],
                      target="etcd", node=nodes[0], cert_dir=cert_dir)]
    if kind == "network":
        if len(nodes) < 2:
            raise LoadTestError(422, "노드가 2대 이상이어야 합니다")
        if len(nodes) > params["max_nodes"]:
            raise LoadTestError(422, f"이 강도는 노드 {params['max_nodes']}대까지입니다")
        # 노드마다 한 번씩 보내고 받는다(고리) — 모든 쌍은 노드 수의 제곱이라 부하가 크다
        pairs = [(a, nodes[(i + 1) % len(nodes)]) for i, a in enumerate(nodes)]
        ip = ["-p", str(PORT), "-t", str(params["seconds"]), "-P", str(params["parallel"]), "-J"]
        steps = [_step("pod", f"{a} → {b}", ["iperf3", "-c", "{server}", *ip], target=f"{a} → {b}", node=a, server=b, via="pod") for a, b in pairs]
        if params["service"]:
            a, b = pairs[0]
            steps.append(_step("service", f"{a} → {b} · Service", ["iperf3", "-c", "{server}", *ip], target=f"{a} → {b} (Service)", node=a, server=b, via="service"))
        return steps
    raise LoadTestError(422, "모르는 테스트입니다")


def shown(step: dict[str, Any], command: Optional[list[str]] = None) -> str:
    """화면과 로그에 보일 명령 — 설정 파일을 쓰는 도구는 그 내용도 붙인다."""
    text = shlex.join(command or step["command"]).replace("'{server}'", "<서버 IP>")
    return text + "".join(f"\n\n# {name}\n{body.rstrip()}" for name, body in (step.get("files") or {}).items())


def estimate_seconds(kind: str, params: dict[str, Any], steps: int) -> int:
    per = {"storage": params.get("runtime_s", 0) + 20, "network": params.get("seconds", 0) + 15, "etcd_perf": 75,
           "etcd_disk": 15 + params.get("size_mb", 0) // 5, "storage_check": 40, "cluster_load": 30 + params.get("pods", 0) * 2 // max(params.get("qps", 1), 1)}[kind]
    return 15 + per * steps


def impact(kind: str, params: dict[str, Any], target: dict[str, Any]) -> str:
    return {"storage": f"PVC {params.get('pvc_gb')} GiB 생성 · 스토리지에 부하",
            "network": f"노드 {len(target.get('nodes') or [])}대 사이 대역폭을 최대로 씀",
            "etcd_disk": f"컨트롤 플레인 디스크에 {params.get('size_mb')} MB 동기 쓰기",
            "etcd_perf": "운영 중인 etcd 에 60초 동안 쓰기 · 끝나면 지움(DB 크기는 defrag 전까지 줄지 않음)",
            "storage_check": f"PVC {params.get('pvc_gb')} GiB 생성 · 스토리지에 짧은 부하",
            "cluster_load": f"파드 {params.get('pods')}개를 한꺼번에 생성 · API 서버와 모든 노드에 부하 · 끝나면 지움"}[kind]
