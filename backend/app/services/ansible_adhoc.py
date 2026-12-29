"""클러스터 콘솔 ▸ Ansible ▸ 모듈 실행(ad-hoc) — 2단계.

새 실행기를 만들지 않는다: 모듈 1개짜리 플레이북을 만들어 ``playbook_executor.run_playbook`` 으로
돌린다(진행 콜백·취소·--limit·--check·결과 파싱을 그대로 쓴다). 플레이북 본문은 json(=YAML)으로
만들어 모듈 이름·인자가 YAML 구조를 깨지 못한다. 호스트별 출력은 ``capture_output`` 으로 받는다.

설정(프리셋·조회 모듈 목록·제한 시간)은 AppSetting ``ansible_console.settings`` — 화면에서 고친다.
조회/변경 판정은 화면 확인용(프론트 ``lib/ansibleDanger.ts``)이고 서버는 감사 로그로 남긴다.
SSH 자격증명은 실행 스레드에만 넘기고 저장하지 않는다(``playbook_run_jobs`` 와 같은 이유).
"""
from __future__ import annotations

import json
import logging
import threading
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import AnsibleAdhocRun, AnsibleInventory, AppSetting, Cluster
from app.services import command_trace
from app.services.playbook_executor import PlaybookResult, run_playbook
from app.services.playbook_service import RunLogBuffer, STALE_GRACE_SECONDS, cluster_node_hosts, keep_ssh_login, merged_extra_vars, progress_pump

logger = logging.getLogger(__name__)

SETTINGS_KEY = "ansible_console.settings"

# 노드를 바꾸지 않는 모듈 — 확인 없이 실행한다. command·shell·raw 는 인자(명령)로 따로 판정한다.
DEFAULT_READ_MODULES = [
    "ping", "setup", "gather_facts", "stat", "find", "slurp", "service_facts", "package_facts",
    "getent", "debug", "wait_for", "mount_facts",
]
DEFAULT_PRESETS = [
    {"id": "ping", "name": "ping", "module": "ping", "args": "", "become": False},
    {"id": "uptime", "name": "가동 시간", "module": "command", "args": "uptime", "become": False},
    {"id": "disk", "name": "디스크", "module": "command", "args": "df -h", "become": False},
    {"id": "memory", "name": "메모리", "module": "command", "args": "free -m", "become": False},
    {"id": "kubelet-status", "name": "kubelet 상태", "module": "command", "args": "systemctl status kubelet --no-pager", "become": False},
    {"id": "kubelet-restart", "name": "kubelet 재시작", "module": "systemd", "args": "name=kubelet state=restarted", "become": True},
]
DEFAULT_TIMEOUT_SECONDS = 300


def default_settings() -> dict[str, Any]:
    return {
        "read_modules": list(DEFAULT_READ_MODULES),
        "presets": [dict(p) for p in DEFAULT_PRESETS],
        "timeout_seconds": DEFAULT_TIMEOUT_SECONDS,
    }


def load_settings(db: Session) -> dict[str, Any]:
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    out = default_settings()
    if row and isinstance(row.value, dict):
        out.update({k: v for k, v in row.value.items() if k in out})
    return out


def save_settings(db: Session, patch: dict[str, Any]) -> dict[str, Any]:
    value = load_settings(db)
    value.update(patch)
    row = db.query(AppSetting).filter(AppSetting.key == SETTINGS_KEY).first()
    if row is None:
        db.add(AppSetting(key=SETTINGS_KEY, value=value))
    else:
        row.value = value
    db.commit()
    return value


def task_playbook(module: str, args: str, become: bool) -> str:
    """모듈 1개짜리 플레이북 본문. 인자가 ``{`` 로 시작하면 json 객체로, 아니면 ``k=v``/자유 형식 문자열로 넘긴다."""
    text = (args or "").strip()
    value: Any = None
    if text.startswith("{"):
        try:
            value = json.loads(text)
        except ValueError:
            value = text
    elif text:
        value = text
    play = {
        "name": f"ad-hoc {module}",
        "hosts": "all",
        "gather_facts": False,
        "become": bool(become),
        "tasks": [{"name": f"{module} {text}".strip()[:200], module: value}],
    }
    return json.dumps([play], ensure_ascii=False)


def resolve_inventory(db: Session, cluster: Cluster) -> tuple[Optional[str], Optional[list[str]], Optional[str]]:
    """(인벤토리 본문, 동적 호스트, 이름) — 클러스터 기본 인벤토리, 없으면 K8S 노드 InternalIP."""
    inv = (
        db.query(AnsibleInventory)
        .filter(AnsibleInventory.cluster_id == cluster.id, AnsibleInventory.is_default.is_(True))
        .first()
    )
    if inv is not None:
        return inv.content, None, inv.name
    return None, cluster_node_hosts(cluster) or None, None


def active_run(db: Session, cluster_id: UUID) -> Optional[AnsibleAdhocRun]:
    runs = (
        db.query(AnsibleAdhocRun)
        .filter(AnsibleAdhocRun.cluster_id == cluster_id, AnsibleAdhocRun.status == "running")
        .all()
    )
    return next((r for r in runs if not reap_if_stale(db, r)), None)


def begin_run(
    db: Session,
    cluster: Cluster,
    *,
    module: str,
    args: str,
    target: Optional[str],
    become: bool,
    check_mode: bool,
    user_id: Optional[str],
    username: Optional[str],
) -> AnsibleAdhocRun:
    inv = (
        db.query(AnsibleInventory.name)
        .filter(AnsibleInventory.cluster_id == cluster.id, AnsibleInventory.is_default.is_(True))
        .first()
    )
    run = AnsibleAdhocRun(
        cluster_id=cluster.id,
        module=module,
        # 인자에 비밀값이 있을 수 있어 기록은 가린 값 — 실제 인자는 실행 스레드에만 넘긴다(perform_run 의 args).
        args=command_trace.mask(args) if args else None,
        target=target or None,
        become=become,
        check_mode=check_mode,
        inventory_name=inv[0] if inv else None,
        status="running",
        triggered_by_user_id=user_id,
        triggered_by_username=username,
        message="실행 중",
        started_at=datetime.utcnow(),
        log_lines=[],
        cancel_requested=False,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def perform_run(
    db: Session,
    run: AnsibleAdhocRun,
    *,
    args: Optional[str] = None,
    ssh_private_key: Optional[str] = None,
    flush_interval: float = 1.0,
    **creds: Any,
) -> PlaybookResult:
    cluster = db.query(Cluster).filter(Cluster.id == run.cluster_id).first()
    buf = RunLogBuffer()
    should_cancel = progress_pump(db, run, buf, flush_interval)
    inv_content, inv_hosts, inv_name = resolve_inventory(db, cluster) if cluster else (None, None, None)
    if inv_name:
        buf.add("info", f"인벤토리: {inv_name}")
    else:
        buf.add("info" if inv_hosts else "warn",
                f"동적 인벤토리 호스트 {len(inv_hosts):,}개" if inv_hosts else "노드 목록을 가져오지 못했다 — 정적 기본 inventory 로 실행")
    timeout = int(load_settings(db).get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS)

    with command_trace.bind_log(buf.add):
        result = run_playbook(
            playbook_content=task_playbook(run.module, args if args is not None else (run.args or ""), run.become),
            inventory_content=inv_content,
            inventory_hosts=inv_hosts,
            extra_vars=merged_extra_vars(None, become=run.become, **creds) or None,
            limit=run.target,
            check_mode=run.check_mode,
            ssh_private_key=ssh_private_key,
            timeout=timeout,
            capture_output=True,
            on_event=buf.add,
            should_cancel=should_cancel,
        )
    if result.status == "healthy":
        keep_ssh_login(inv_hosts, creds)
    buf.add(
        "warn" if result.status in ("warning", "cancelled") else "error" if result.status == "critical" else "info",
        f"종료 · {result.status} · {result.message}",
    )
    run.status = result.status
    run.message = (result.message or "")[:1000]
    run.stats = result.stats or None
    run.raw_output = result.raw_output[:10000] if result.raw_output else None
    run.duration_ms = result.duration_ms
    run.finished_at = datetime.utcnow()
    run.log_lines = buf.snapshot()
    db.commit()
    db.refresh(run)
    return result


def _worker(run_id: UUID, creds: dict[str, Any]) -> None:
    db = SessionLocal()
    try:
        run = db.query(AnsibleAdhocRun).filter(AnsibleAdhocRun.id == run_id).first()
        if run is None:
            return
        perform_run(db, run, **creds)
    except Exception as e:  # noqa: BLE001 — 스레드 예외는 행에 남기고 끝낸다(빈 running 방지)
        logger.exception("ansible ad-hoc run %s failed", run_id)
        try:
            db.rollback()
            run = db.query(AnsibleAdhocRun).filter(AnsibleAdhocRun.id == run_id).first()
            if run is not None and run.status == "running":
                _fail(run, f"실행 오류: {str(e)[:500]}")
                db.commit()
        except Exception:  # noqa: BLE001
            db.rollback()
    finally:
        db.close()


def start_background_run(run_id: UUID, creds: dict[str, Any]) -> None:
    """실행 스레드를 띄운다. ``creds`` 는 이 스레드의 지역 변수로만 남는다."""
    threading.Thread(target=_worker, args=(run_id, dict(creds)), name=f"ansible-adhoc-{run_id}", daemon=True).start()


def _fail(run: AnsibleAdhocRun, message: str) -> None:
    run.status = "critical"
    run.message = message
    run.finished_at = datetime.utcnow()
    run.log_lines = list(run.log_lines or []) + [[run.finished_at.isoformat() + "Z", "error", message]]


def reap_if_stale(db: Session, run: AnsibleAdhocRun) -> bool:
    """실행 스레드가 사라진(파드 재시작 등) ``running`` 행을 실패로 마감한다. 마감했으면 True."""
    if run.status != "running" or run.finished_at is not None or not run.started_at:
        return False
    limit = int(load_settings(db).get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS) + STALE_GRACE_SECONDS
    if (datetime.utcnow() - run.started_at).total_seconds() < limit:
        return False
    _fail(run, "실행이 중단됐습니다 — 실행하던 서버 프로세스가 사라졌습니다(재시작·배포 등). 다시 실행하세요.")
    db.commit()
    return True
