"""NIC 튜닝 창 라우터 — 노드 1대에 SSH 로 명령 한 줄씩 실행하고 인터페이스 상태를 다시 읽는다.

접속 주소는 화면이 보내지 않는다 — 이 클러스터의 NIC 보고에 있는 노드만 대상이고 주소도 거기서 찾는다.
자격증명은 요청에만 쓰고 저장하지 않는다. 위험 명령은 ``confirm`` 없이는 실행하지 않고 팝업 내용을 돌려준다.
노드에 임의 명령을 보내는 길이라 노드 SSH 터미널과 같은 스위치(``PEP_NODE_SSH_ENABLED``)를 따른다.
"""
from __future__ import annotations

import logging
import time
from datetime import datetime
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth.deps import require_operator
from app.database import get_db
from app.models.cluster import Cluster
from app.models.node_nic import NodeNicState
from app.models.user import User
from app.services import audit_logger, nic_tune as NT
from app.services.cluster_access import require_hosts_scope
from app.services.command_mask import audit_command
from app.services.nic_watch import inventory, service as nic_svc
from app.services.nic_watch.settings import get_effective
from app.services.service_config import apply as SCA, apply_nic as AN
from app.services.ssh_pty import env_flag_enabled
from app.services.ssh_session import SshPassword

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/nic-tune", tags=["NIC Tune"])

EXEC_TIMEOUT = 60
# 큐를 다시 만드는 동안 링크가 내려가 재접속이 잠깐 안 될 수 있다
STATE_ATTEMPTS = 4
STATE_RETRY_SEC = 3


class TuneTarget(BaseModel):
    node: str = Field(..., min_length=1, max_length=253)
    iface: str = Field(..., pattern=r"^[A-Za-z0-9_.:@-]{1,32}$")
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: Optional[SshPassword] = None
    private_key: Optional[str] = None
    use_sudo: bool = False


class TuneRun(TuneTarget):
    command: str = Field(..., min_length=1, max_length=2000, pattern=r"^[^\r\n]+$")
    confirm: bool = False
    confirm_iface: Optional[str] = Field(default=None, max_length=32)


class _Session:
    """요청 1건의 대상 노드 — 권한 확인을 통과한 주소로만 접속한다."""

    def __init__(self, db: Session, user: User, cluster_id: UUID, body: TuneTarget):
        if not env_flag_enabled("PEP_NODE_SSH_ENABLED", default=True):
            raise HTTPException(status_code=403, detail="노드 SSH 가 꺼져 있습니다(PEP_NODE_SSH_ENABLED)")
        cluster = db.query(Cluster).filter(Cluster.id == cluster_id).first()
        row = (db.query(NodeNicState)
               .filter(NodeNicState.cluster_id == cluster_id, NodeNicState.node == body.node).first())
        if cluster is None or row is None:
            raise HTTPException(status_code=404, detail=f"이 클러스터의 NIC 보고에 {body.node} 가 없습니다")
        self.db, self.cluster, self.body = db, cluster, body
        self.host = row.host_ip or SCA._node_hosts(db, cluster, [body.node])[body.node]  # noqa: SLF001
        scope = require_hosts_scope(db, user, [self.host], also=[cluster_id])
        self.ssh = AN._Ssh(self.host, body.model_dump())  # noqa: SLF001
        self.ssh.target.connect_ip = scope.connect_ip(self.host)
        self.cfg = SCA.get_settings(db)
        self.nic_cfg = get_effective(db, cluster_id)

    def state(self) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        st, ifaces = NT.read_state(self.ssh, self.body.iface, self.cfg, self.nic_cfg)
        nics = inventory.build_rows([{"node": self.body.node, "host_ip": self.host, "interfaces": ifaces,
                                      "collected_at": datetime.utcnow()}], nic_svc.effective_settings(self.db, self.cluster))
        return {"node": self.body.node, "host": self.host, **st, "nics": nics}, ifaces

    def state_or_502(self) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        try:
            return self.state()
        except (RuntimeError, ValueError) as exc:
            raise HTTPException(status_code=502, detail=str(exc)[:400]) from exc

    def state_after_run(self, attempts: int) -> tuple[Optional[dict[str, Any]], Optional[str]]:
        error = None
        for i in range(attempts):
            if i:
                time.sleep(STATE_RETRY_SEC)
            try:
                st, ifaces = self.state()
            except (RuntimeError, ValueError) as exc:
                error = str(exc)[:400]
                continue
            self._store(ifaces)
            return st, None
        return None, error

    def _store(self, ifaces: list[dict[str, Any]]) -> None:
        now = datetime.utcnow()
        try:
            nic_svc.ingest(self.db, self.cluster, self.body.node, self.host, None, now.isoformat(),
                           {"interfaces": ifaces, "errors": []}, now=now, source="ssh")
            nic_svc.invalidate(self.cluster.id)
        except Exception:  # noqa: BLE001 — NIC 시트 갱신 실패가 튜닝 응답을 막지 않는다
            self.db.rollback()
            logger.exception("NIC 튜닝 후 상태 저장 실패")


@router.post("/clusters/{cluster_id}/state")
def read_state(cluster_id: UUID, body: TuneTarget, db: Session = Depends(get_db),
               user: User = Depends(require_operator)) -> dict[str, Any]:
    """접속 확인 겸 현재 값(``nics`` = 노드의 물리 NIC 전부) — 노드 설정은 바꾸지 않는다."""
    return _Session(db, user, cluster_id, body).state_or_502()[0]


@router.post("/clusters/{cluster_id}/run")
def run_command(cluster_id: UUID, body: TuneRun, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_operator)) -> dict[str, Any]:
    """명령 한 줄 실행. 위험 명령에 ``confirm`` 이 없으면 실행하지 않고 ``confirmation`` 만 돌려준다."""
    s = _Session(db, user, cluster_id, body)
    command = body.command.strip()
    risk = NT.classify(command, s.cfg.get("nic_ethtool") or "ethtool", body.iface)
    out: dict[str, Any] = {"confirmation": None, "result": None, "state": None, "state_error": None}
    if risk.level != NT.LEVEL_READ:
        st, ifaces = s.state_or_502()
        need = NT.confirmation(risk, st, ifaces, body.iface)
        if not body.confirm:
            return {**out, "confirmation": need}
        if need["blocked"]:
            raise HTTPException(status_code=409, detail=need["blocked"])
        if need["need_typed"] and body.confirm_iface != need["target"]:
            raise HTTPException(status_code=422, detail=f"확인 입력이 {need['target']} 와 다릅니다")
    r = s.ssh.run(command, "명령", exec_timeout=EXEC_TIMEOUT, check=False)
    audit_logger.record(db, action="nic.tune.run", actor=user, status="success" if r.status == "ok" else "failure",
                        target_type="cluster", target_id=str(cluster_id), request=request,
                        details={"node": body.node, "host": s.host, "iface": body.iface, "level": risk.level,
                                 "command": audit_command(command), "exit_code": r.exit_code})
    out["result"] = {"status": r.status, "exit_code": r.exit_code, "stdout": r.stdout, "stderr": r.stderr, "error": r.error}
    out["state"], out["state_error"] = s.state_after_run(1 if risk.level == NT.LEVEL_READ else STATE_ATTEMPTS)
    return out
