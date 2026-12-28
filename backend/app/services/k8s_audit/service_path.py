"""서비스 경로 진단 — Ingress → Service → EndpointSlice → Pod → 컨테이너 포트를 구간별로 판정한다(조회 전용).

순수 판정(``diagnose``)과 조회(``load``)를 나눴다. NetworkPolicy 는 허용 여부를 계산하지 않고 적용되는 정책 수만 알린다
— 규칙 평가는 CNI 마다 달라 틀린 「통과」를 내느니 확인할 대상을 보여 준다.
"""
from __future__ import annotations

import json
from typing import Any, Optional

from kubernetes import client as k8s

from app.services.k8s_changes.relations import matches, pod_status

_TIMEOUT = (5, 20)
KINDS = ("ingresses", "services")


def _hop(step: str, result: str, check: str, reason: str = "") -> dict[str, Any]:
    return {"step": step, "result": result, "check": check, "reason": reason}


def ingress_backends(ing: dict[str, Any]) -> list[dict[str, Any]]:
    """(host+path, service, port) 목록 — 같은 서비스·포트는 한 번만."""
    spec = ing.get("spec") or {}
    out: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()

    def add(route: str, backend: dict[str, Any]) -> None:
        svc = backend.get("service") or {}
        name = svc.get("name")
        port = svc.get("port") or {}
        port_ref = str(port.get("number") or port.get("name") or "")
        if name and (name, port_ref) not in seen:
            seen.add((name, port_ref))
            out.append({"route": route, "service": name, "port": port_ref})

    if spec.get("defaultBackend"):
        add("(기본)", spec["defaultBackend"])
    for rule in spec.get("rules") or []:
        for p in ((rule.get("http") or {}).get("paths") or []):
            add(f"{rule.get('host') or '*'}{p.get('path') or '/'}", p.get("backend") or {})
    return out


def _service_port(svc: dict[str, Any], ref: str) -> Optional[dict[str, Any]]:
    ports = (svc.get("spec") or {}).get("ports") or []
    if not ref:
        return ports[0] if len(ports) == 1 else None
    return next((p for p in ports if str(p.get("port")) == ref or p.get("name") == ref), None)


def _container_ports(pod: dict[str, Any]) -> list[dict[str, Any]]:
    out = []
    for c in (pod.get("spec") or {}).get("containers") or []:
        for p in c.get("ports") or []:
            out.append({**p, "container": c.get("name")})
    return out


def _pods_ready(eps: list[dict[str, Any]]) -> tuple[int, int]:
    total = ready = 0
    for es in eps:
        for e in es.get("endpoints") or []:
            total += 1
            if (e.get("conditions") or {}).get("ready") is not False:
                ready += 1
    return ready, total


def chain(svc_name: str, port_ref: str, ctx: dict[str, Any]) -> dict[str, Any]:
    """서비스 하나의 구간 판정. ``ctx``: services(이름→dict)·endpointslices·pods·netpols."""
    hops: list[dict[str, Any]] = []
    nodes: list[dict[str, str]] = []
    svc = ctx["services"].get(svc_name)
    if svc is None:
        hops.append(_hop("Ingress → Service", "fail", f"backend {svc_name}:{port_ref}", "Service 가 없습니다"))
        nodes.append({"kind": "Service", "label": f"{svc_name}:{port_ref}", "result": "fail"})
        return {"service": svc_name, "port": port_ref, "hops": hops, "nodes": nodes}
    spec = svc.get("spec") or {}
    if spec.get("type") == "ExternalName":
        hops.append(_hop("Service", "info", f"ExternalName {spec.get('externalName')}", "클러스터 밖 이름으로 넘깁니다"))
        nodes.append({"kind": "Service", "label": f"{svc_name} → {spec.get('externalName')}", "result": "pass"})
        return {"service": svc_name, "port": port_ref, "hops": hops, "nodes": nodes}
    sport = _service_port(svc, port_ref)
    if ctx.get("from_ingress"):
        hops.append(_hop("Ingress → Service", "pass" if sport else "fail", f"backend {svc_name}:{port_ref or '-'}",
                         "" if sport else "Service 에 그 포트가 없습니다"))
    nodes.append({"kind": "Service", "label": f"{svc_name}:{(sport or {}).get('port', port_ref or '-')}",
                  "result": "pass" if sport else "fail"})

    eps = [e for e in ctx["endpointslices"]
           if ((e.get("metadata") or {}).get("labels") or {}).get("kubernetes.io/service-name") == svc_name]
    ready, total = _pods_ready(eps)
    selector = dict(spec.get("selector") or {})
    sel_text = ",".join(f"{k}={v}" for k, v in selector.items()) or "selector 없음"
    ep_result = "pass" if ready else "fail"
    ep_reason = "" if ready else ("준비된 엔드포인트가 없습니다" if total else "엔드포인트가 없습니다")
    hops.append(_hop("Service → Endpoint", ep_result, f"{sel_text} · 준비 {ready:,} / {total:,}", ep_reason))
    nodes.append({"kind": "EndpointSlice", "label": f"{ready:,} / {total:,} 준비", "result": ep_result})

    pods = [p for p in ctx["pods"] if matches(selector, ((p.get("metadata") or {}).get("labels") or {}))]
    if not selector:
        hops.append(_hop("Endpoint → Pod", "info", "selector 없음", "엔드포인트를 직접 관리하는 Service 입니다"))
        return {"service": svc_name, "port": port_ref, "hops": hops, "nodes": nodes}
    not_ok = [(p, st) for p in pods for st, lv in [pod_status(p)] if lv != "ok"]
    if not pods:
        hops.append(_hop("Endpoint → Pod", "fail", f"{sel_text} 와 맞는 Pod 0개", "라벨이 맞는 Pod 가 없습니다"))
    else:
        reason = ", ".join(f"{(p.get('metadata') or {}).get('name')}: {s}" for p, s in not_ok[:3])
        hops.append(_hop("Endpoint → Pod", "warn" if not_ok else "pass", f"Pod {len(pods) - len(not_ok):,} / {len(pods):,} 정상", reason))
    nodes.append({"kind": "Pod", "label": f"{len(pods):,}개", "result": "fail" if not pods else ("warn" if not_ok else "pass")})

    if sport and pods:
        target = sport.get("targetPort", sport.get("port"))
        cports = _container_ports(pods[0])
        if isinstance(target, str):
            hit = next((c for c in cports if c.get("name") == target), None)
            res, why = ("pass", "") if hit else ("fail", f"이름이 {target} 인 containerPort 가 없습니다")
        else:
            hit = next((c for c in cports if c.get("containerPort") == target), None)
            declared = ", ".join(str(c.get("containerPort")) for c in cports) or "없음"
            res, why = ("pass", "") if hit else ("warn", f"containerPort 선언({declared})과 다릅니다")
        hops.append(_hop("Service 포트", res, f"targetPort {target}", why))
        label = f"{hit['container']}:{hit['containerPort']}" if hit else str(target)
        nodes.append({"kind": "컨테이너", "label": label, "result": res})

    if pods:
        labels = (pods[0].get("metadata") or {}).get("labels") or {}
        applied = [n for n in ctx["netpols"]
                   if "Ingress" in ((n.get("spec") or {}).get("policyTypes") or ["Ingress"])
                   and (not ((n.get("spec") or {}).get("podSelector") or {}).get("matchLabels")
                        or matches(((n.get("spec") or {}).get("podSelector") or {}).get("matchLabels") or {}, labels))]
        names = ", ".join((n.get("metadata") or {}).get("name") or "" for n in applied[:5])
        hops.append(_hop("NetworkPolicy", "info" if applied else "pass",
                         f"적용 {len(applied):,}개" + (f" — {names}" if names else ""),
                         "허용 규칙을 직접 확인하세요" if applied else ""))
    return {"service": svc_name, "port": port_ref, "hops": hops, "nodes": nodes}


def diagnose(kind: str, obj: dict[str, Any], ctx: dict[str, Any]) -> dict[str, Any]:
    meta = obj.get("metadata") or {}
    if kind == "ingresses":
        backends = ingress_backends(obj)
        chains = []
        for b in backends:
            c = chain(b["service"], b["port"], {**ctx, "from_ingress": True})
            c["route"] = b["route"]
            c["nodes"].insert(0, {"kind": "Ingress", "label": b["route"], "result": "pass"})
            chains.append(c)
        error = None if backends else "Ingress 에 backend 가 없습니다"
    else:
        c = chain(meta.get("name") or "", "", ctx)
        c["route"] = ""
        chains, error = [c], None
    return {"kind": kind, "namespace": meta.get("namespace") or "", "name": meta.get("name") or "",
            "chains": chains, "error": error}


def _items(fn: Any, ns: str) -> list[dict[str, Any]]:
    resp = fn(ns, limit=2000, _preload_content=False, _request_timeout=_TIMEOUT)
    return json.loads(resp.data).get("items") or []


def load(api_client: Any, kind: str, ns: str, name: str) -> dict[str, Any]:
    core, net, disc = k8s.CoreV1Api(api_client), k8s.NetworkingV1Api(api_client), k8s.DiscoveryV1Api(api_client)
    read = net.read_namespaced_ingress if kind == "ingresses" else core.read_namespaced_service
    obj = json.loads(read(name, ns, _preload_content=False, _request_timeout=_TIMEOUT).data)
    ctx = {
        "services": {(s.get("metadata") or {}).get("name"): s for s in _items(core.list_namespaced_service, ns)},
        "endpointslices": _items(disc.list_namespaced_endpoint_slice, ns),
        "pods": _items(core.list_namespaced_pod, ns),
        "netpols": _items(net.list_namespaced_network_policy, ns),
    }
    return diagnose(kind, obj, ctx)
