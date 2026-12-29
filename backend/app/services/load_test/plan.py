"""시험 계획 — 종류·강도·대상에서 단계와 실제 명령을 만든다. 화면의 명령 미리보기와 실행이 같은 것을 쓴다."""
from __future__ import annotations

import shlex
from typing import Any

from app.services.load_test import LoadTestError
from app.services.load_test import catalog as CAT

ETCD_PREFIX = "/pep-bench-check-perf/"
PORT = 5201


def _step(key: str, title: str, command: list[str], *, target: str, node: str = "", **more: Any) -> dict[str, Any]:
    return {"key": key, "title": title, "command": command, "target": target, "node": node, **more}


def etcd_files(cfg: dict[str, Any], layout: str, node: str) -> tuple[str, list[str]]:
    """(노드 인증서 디렉터리, etcdctl 접속 옵션)."""
    names = [cfg[f"{layout}_{k}"].replace("{node}", node) for k in ("cacert", "cert", "key")]
    opts = [f"--endpoints={cfg['etcd_endpoint']}"] + [f"--{o}=/etcd-certs/{n}" for o, n in zip(("cacert", "cert", "key"), names)]
    return cfg[f"{layout}_cert_dir"], opts


def build(cfg: dict[str, Any], kind: str, params: dict[str, Any], target: dict[str, Any], *, layout: str = "kubespray") -> list[dict[str, Any]]:
    nodes: list[str] = target.get("nodes") or []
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
            raise LoadTestError(422, "노드를 2대 이상 고르세요")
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
    raise LoadTestError(422, "아직 실행할 수 없는 시험입니다")


def shown(command: list[str]) -> str:
    return shlex.join(command).replace("'{server}'", "<서버 IP>")


def estimate_seconds(kind: str, params: dict[str, Any], steps: int) -> int:
    per = {"storage": params.get("runtime_s", 0) + 20, "network": params.get("seconds", 0) + 15, "etcd_perf": 75,
           "etcd_disk": 15 + params.get("size_mb", 0) // 5}[kind]
    return 15 + per * steps


def impact(kind: str, params: dict[str, Any], target: dict[str, Any]) -> str:
    return {"storage": f"PVC {params.get('pvc_gb')} GiB 생성 · 스토리지에 부하",
            "network": f"노드 {len(target.get('nodes') or [])}대 사이 대역폭을 최대로 씀",
            "etcd_disk": f"컨트롤 플레인 디스크에 {params.get('size_mb')} MB 동기 쓰기",
            "etcd_perf": "운영 중인 etcd 에 60초 동안 쓰기 · 끝나면 지움(DB 크기는 defrag 전까지 줄지 않음)"}[kind]
