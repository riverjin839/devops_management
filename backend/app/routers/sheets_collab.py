"""시트 함께 편집 — Yjs(CRDT) 메시지 중계 WebSocket (`/api/v1/sheets/{id}/collab`).

서버는 Yjs 문서를 들고 있지 않고 **중계만** 한다(AFFiNE·y-websocket 의 피어 동기화 방식). 같은 문서에 붙은
브라우저끼리 sync step1/2·update·awareness(커서·선택) 메시지를 주고받아 수렴하고, 저장은 각 브라우저가 기존
``PUT /sheets/{id}/content`` 로 한다(내용이 수렴했으므로 409 가 나면 현재 버전으로 다시 저장 — 화면 쪽).

- 워커가 여러 개여도 같은 문서 방을 잇도록 Redis pub/sub(``pep:sheet-collab:<id>``)으로 퍼뜨린다.
  Redis 에 닿지 않으면 같은 워커 안에서만 중계한다(fail-safe — 편집은 계속, 다른 워커 사용자와만 못 만남).
- WebSocket 은 전역 ``_auth``(Authorization 헤더)가 걸리지 않으므로 query ``token`` 을 핸들러가 직접 검증한다
  (``ssh_pty.authenticate_ws`` — 토큰 문제 4401). 문서 테넌트 가시 범위 밖이면 4404.
- 프레임은 바이너리 그대로 중계한다. 한 프레임 2MB 상한(넘으면 1009 로 닫음).
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from collections import defaultdict
from uuid import UUID

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import settings
from app.database import SessionLocal
from app.models.sheet import SheetDoc
from app.services.ssh_pty import CLOSE_NOT_FOUND, CLOSE_UNAUTHORIZED, authenticate_ws, deny_ws
from app.services.tenant_scope import TenantScope, user_tenant_ids

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/sheets", tags=["sheets-collab"])

_ALL_ROLES = {"admin", "operator", "viewer"}
MAX_FRAME = 2 * 1024 * 1024
_CONN_ID_LEN = 16


class _Hub:
    """문서별 방. Redis 가 되면 모든 전달을 pub/sub 으로(자기 워커 포함), 안 되면 같은 워커 안에서만."""

    def __init__(self) -> None:
        self.rooms: dict[str, dict[str, WebSocket]] = defaultdict(dict)
        self.subs: dict[str, asyncio.Task] = {}
        self._redis = None
        self._redis_failed = False
        self._loop: asyncio.AbstractEventLoop | None = None

    async def redis(self):
        loop = asyncio.get_running_loop()
        if self._loop is not loop:  # 클라이언트는 만든 이벤트 루프에 묶인다 — 루프가 바뀌면(테스트·재기동) 새로
            self._loop, self._redis, self._redis_failed = loop, None, False
        if self._redis is None and not self._redis_failed:
            try:
                import redis.asyncio as aioredis
                r = aioredis.from_url(settings.redis_url, socket_connect_timeout=2)
                await r.ping()
                self._redis = r
            except Exception as e:  # noqa: BLE001 — fail-safe: 워커 안 중계로 계속
                logger.warning("sheet collab: Redis 에 닿지 않아 워커 안에서만 중계합니다 — %s", e)
                self._redis_failed = True
        return self._redis

    @staticmethod
    def channel(doc: str) -> str:
        return f"pep:sheet-collab:{doc}"

    async def _deliver(self, doc: str, origin: str, payload: bytes) -> None:
        for cid, ws in list(self.rooms.get(doc, {}).items()):
            if cid == origin:
                continue
            try:
                await ws.send_bytes(payload)
            except Exception:  # noqa: BLE001 — 끊긴 소켓은 수신 루프가 정리한다
                pass

    async def _listen(self, doc: str) -> None:
        r = await self.redis()
        if r is None:
            return
        pubsub = r.pubsub()
        try:
            await pubsub.subscribe(self.channel(doc))
            async for msg in pubsub.listen():
                if msg.get("type") != "message":
                    continue
                data: bytes = msg["data"]
                await self._deliver(doc, data[:_CONN_ID_LEN].decode("ascii", "replace"), data[_CONN_ID_LEN:])
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            logger.warning("sheet collab: 구독이 끊겼습니다(%s) — %s", doc, e)
        finally:
            try:
                await pubsub.unsubscribe(self.channel(doc))
                await pubsub.aclose()
            except Exception:  # noqa: BLE001
                pass

    async def join(self, doc: str, cid: str, ws: WebSocket) -> None:
        self.rooms[doc][cid] = ws
        if doc not in self.subs and await self.redis() is not None:
            self.subs[doc] = asyncio.create_task(self._listen(doc))
            await asyncio.sleep(0.05)  # 구독이 잡힌 뒤 첫 메시지를 보내게

    async def leave(self, doc: str, cid: str) -> None:
        room = self.rooms.get(doc, {})
        room.pop(cid, None)
        if not room:
            self.rooms.pop(doc, None)
            task = self.subs.pop(doc, None)
            if task:
                task.cancel()

    async def publish(self, doc: str, cid: str, payload: bytes) -> None:
        r = await self.redis()
        if r is not None and doc in self.subs and not self.subs[doc].done():
            try:
                await r.publish(self.channel(doc), cid.encode("ascii") + payload)
                return
            except Exception as e:  # noqa: BLE001 — 이번 메시지는 워커 안에서라도 전한다
                logger.warning("sheet collab: publish 실패 — %s", e)
        await self._deliver(doc, cid, payload)

    def peers(self, doc: str) -> int:
        return len(self.rooms.get(doc, {}))


hub = _Hub()


@router.websocket("/{doc_id}/collab")
async def sheet_collab(websocket: WebSocket, doc_id: UUID, token: str | None = None):
    db = SessionLocal()
    try:
        user, deny = authenticate_ws(token, db, _ALL_ROLES)
        if user is None:
            await deny_ws(websocket, deny or CLOSE_UNAUTHORIZED)
            return
        d = db.query(SheetDoc.tenant_id).filter(SheetDoc.id == doc_id).first()
        scope = TenantScope(is_admin=user.role == "admin", tenant_ids=user_tenant_ids(db, user), username=user.username)
        if d is None or not scope.visible(d[0]):
            await deny_ws(websocket, CLOSE_NOT_FOUND)
            return
    finally:
        db.close()

    await websocket.accept()
    doc = str(doc_id)
    cid = uuid.uuid4().hex[:_CONN_ID_LEN]
    await hub.join(doc, cid, websocket)
    try:
        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            data = msg.get("bytes")
            if data is None:
                continue  # 텍스트 프레임(핑 등)은 무시
            if len(data) > MAX_FRAME:
                await websocket.close(code=1009)
                break
            await hub.publish(doc, cid, data)
    except WebSocketDisconnect:
        pass
    except Exception as e:  # noqa: BLE001
        logger.info("sheet collab: 연결 종료(%s) — %s", doc, e)
    finally:
        await hub.leave(doc, cid)
