"""TCPDUMP 캡처 세션 WebSocket — 창마다 패킷을 흘리고 종료·묶음 명령을 같은 소켓으로 받는다.

전역 `_auth` 없이 마운트하므로(`node_ssh.py` 와 같음) 토큰·역할·화면 접근 제어·테넌트 operate 를 여기서 판정한다.
프로토콜(JSON, 키는 snake_case):
- 클라이언트 첫 프레임 ``{"type":"init","request":<TcpdumpMultiRequest>}`` — 자격증명은 URL 이 아니라 여기로만.
- 이후 ``{"type":"stop","points":[…]}``(points 없으면 전부) · ``{"type":"exec","points":[…],"command":"…"}``.
- 서버 이벤트는 ``services/tcpdump_session.py`` 참고. 소켓이 끊기면 남은 캡처를 전부 멈춘다.

감사: 실행 1회 `tcpdump.multi`, 묶음 명령마다 `tcpdump.exec`(명령은 마스킹 후 500자).
"""
from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.auth.feature_access import can_access_feature, load_feature_access
from app.database import SessionLocal
from app.models.user import User
from app.routers.tcpdump import multi_inputs, ssh_target_factory
from app.schemas.tcpdump import TcpdumpMultiRequest
from app.services import audit_logger
from app.services import tcpdump_multi as TM
from app.services.cluster_access import HOST_UNRESOLVED_DETAIL, HostScope, aresolve_hosts_scope, has_cluster_access
from app.services.command_mask import audit_command, audit_error, audit_hosts
from app.services.ssh_pty import (
    CLOSE_BAD_INIT,
    CLOSE_CLUSTER_FORBIDDEN,
    CLOSE_FORBIDDEN_ROLE,
    CLOSE_UNAUTHORIZED,
    MAX_SESSION_SECONDS,
    authenticate_ws,
    deny_ws,
)
from app.services.tcpdump_session import CaptureSession

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/tcpdump", tags=["tcpdump"])

INIT_TIMEOUT_SEC = 30
MAX_COMMAND_CHARS = 4000


class _Reject(Exception):
    def __init__(self, reason: str, code: int = CLOSE_BAD_INIT) -> None:
        super().__init__(reason)
        self.code = code


async def _receive_request(ws: WebSocket) -> TcpdumpMultiRequest:
    try:
        frame = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=INIT_TIMEOUT_SEC))
        payload = TcpdumpMultiRequest.model_validate(frame["request"])
    except ValidationError as e:
        err = e.errors()[0]
        raise _Reject(f"입력 오류 — {'.'.join(str(x) for x in err['loc'])}: {err['msg']}") from e
    except (asyncio.TimeoutError, ValueError, TypeError, KeyError) as e:
        raise _Reject("init 프레임이 없거나 형식이 잘못됐습니다") from e
    if not payload.password and not payload.private_key:
        raise _Reject("password 또는 private_key 중 하나는 필수입니다.")
    return payload


async def _authorize(db: Session, user: User, payload: TcpdumpMultiRequest) -> HostScope:
    """지점 노드가 속한 클러스터 전부(+ 화면이 고른 클러스터)의 operate 판정."""
    scope = await aresolve_hosts_scope(db, sorted({p.host.strip() for p in payload.points}))
    clusters = {*scope.cluster_ids, *([payload.cluster_id] if payload.cluster_id else [])}
    if any(not has_cluster_access(db, user, cid, "operate") for cid in clusters):
        raise _Reject("지점 노드가 속한 클러스터에 대한 실행 권한이 없습니다", CLOSE_CLUSTER_FORBIDDEN)
    if scope.unresolved:
        raise _Reject(HOST_UNRESOLVED_DETAIL, CLOSE_CLUSTER_FORBIDDEN)
    return scope


@router.websocket("/session")
async def tcpdump_session(websocket: WebSocket, token: str | None = None):
    db = SessionLocal()
    session: CaptureSession | None = None
    tasks: set[asyncio.Task] = set()
    sender_task: asyncio.Task | None = None
    loop = asyncio.get_running_loop()
    try:
        user, deny_code = authenticate_ws(token, db)
        if user is None:
            await deny_ws(websocket, deny_code or CLOSE_UNAUTHORIZED)
            return
        if not can_access_feature(load_feature_access(db), "/tcpdump", user):
            await deny_ws(websocket, CLOSE_FORBIDDEN_ROLE)
            return
        await websocket.accept()

        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()

        def emit(evt: dict[str, Any]) -> None:
            loop.call_soon_threadsafe(queue.put_nowait, evt)

        try:
            payload = await _receive_request(websocket)
            points, test, opts = multi_inputs(payload)
            scope = await _authorize(db, user, payload)
            session = CaptureSession(points, test, opts, ssh_target_factory(payload, scope), emit,
                                     payload.connect_timeout)
        except (_Reject, TM.TcpdumpMultiError) as e:
            await websocket.send_json({"type": "error", "message": str(e)})
            await websocket.close(code=getattr(e, "code", CLOSE_BAD_INIT))
            return

        hosts = sorted({p.host for p in points})
        audit_target = (("cluster", str(payload.cluster_id)) if payload.cluster_id else ("host", ",".join(hosts)))

        def audit(action: str, ok: bool, details: dict[str, Any]) -> None:
            audit_logger.record(db, action=action, actor=user, status="success" if ok else "failure",
                                target_type=audit_target[0], target_id=audit_target[1], details=details)

        async def sender() -> None:
            while True:
                await websocket.send_json(await queue.get())

        async def runner() -> None:
            result: dict[str, Any] | None = None
            err: str | None = None
            try:
                result = await loop.run_in_executor(None, session.run)
                if result is not None:
                    emit({"type": "result", "result": result})
            except Exception as e:  # noqa: BLE001 — 사유를 화면에 보낸다
                if not isinstance(e, TM.TcpdumpMultiError):
                    logger.exception("tcpdump session failed")
                err = str(e) if isinstance(e, TM.TcpdumpMultiError) else audit_error(e)
                emit({"type": "error", "message": err})
            finally:
                audit("tcpdump.multi", result is not None, {
                    "points": [{"role": p.role, "name": p.name, "host": p.host} for p in points],
                    "method": test.method, "sender": test.sender, "count": test.count,
                    "test_command": audit_command(TM.build_test_command(test)),
                    "problems": sum(1 for c in (result or {}).get("calls", []) if c["verdict"]["level"] != "ok"),
                    "error": audit_command(err, 200) or None,
                })

        def spawn(coro: Any) -> None:
            t = asyncio.create_task(coro)
            tasks.add(t)
            t.add_done_callback(tasks.discard)

        async def receiver() -> None:
            names = {p.name for p in points}
            while True:
                try:
                    msg = json.loads(await websocket.receive_text())
                except ValueError:
                    continue
                raw = msg.get("points") if isinstance(msg, dict) else None
                picked = [n for n in raw if n in names] if isinstance(raw, list) else None
                if msg.get("type") == "stop":
                    spawn(asyncio.to_thread(session.stop, picked))
                elif msg.get("type") == "exec" and picked:
                    command = str(msg.get("command") or "").strip()[:MAX_COMMAND_CHARS]
                    if command:
                        audit("tcpdump.exec", True, {
                            "command": audit_command(command),
                            "hosts": audit_hosts(p.host for p in points if p.name in picked)})
                        spawn(asyncio.to_thread(session.exec, picked, command))

        sender_task = asyncio.create_task(sender())
        spawn(runner())
        try:
            await asyncio.wait_for(receiver(), timeout=MAX_SESSION_SECONDS)
        except asyncio.TimeoutError:
            await websocket.close(code=1000)
    except WebSocketDisconnect:
        pass
    finally:
        if sender_task is not None:
            sender_task.cancel()
        if session is not None:
            # 접속 중이던 캡처까지 멈추려면 실행이 끝난 뒤 한 번 더 닫아야 한다. 감사 행도 그때 남는다.
            await loop.run_in_executor(None, session.stop)
            await asyncio.gather(*tasks, return_exceptions=True)
            await loop.run_in_executor(None, session.close)
        db.close()
