"""MCP 서버(Streamable HTTP, JSON 응답만) + 토큰·설정 관리.

비인증 마운트다 — ``POST /mcp`` 는 Bearer MCP 토큰을 직접 확인하고, 관리 엔드포인트는 각자 ``get_current_user``·
``require_admin`` 을 건다. 도구는 토큰 소유자의 역할·클러스터 범위를 따른다. 실행 도구는 관리자가 켜고,
실행 허용 토큰이고, 소유자가 operator 이상일 때만 보인다(``services/mcp/tools.py``).
"""
from __future__ import annotations

import json
import logging
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from app.auth.deps import get_current_user, require_admin
from app.database import get_db
from app.models.mcp_token import McpToken
from app.models.user import User
from app.services import audit_logger
from app.services.mcp import settings as S
from app.services.mcp import tokens as T
from app.services.mcp import tools as X
from app.services.mcp.base import AREAS

logger = logging.getLogger(__name__)
router = APIRouter(tags=["mcp"])

PROTOCOL_VERSIONS = ("2025-06-18", "2025-03-26", "2024-11-05")
_MAX_TEXT = 200_000


def _rpc(id_: Any, result: Any = None, error: Optional[tuple[int, str]] = None) -> JSONResponse:
    body: dict[str, Any] = {"jsonrpc": "2.0", "id": id_}
    if error:
        body["error"] = {"code": error[0], "message": error[1]}
    else:
        body["result"] = result
    return JSONResponse(body)


def _text(value: Any) -> str:
    s = json.dumps(value, ensure_ascii=False, default=str)
    return s if len(s) <= _MAX_TEXT else s[:_MAX_TEXT] + "…(잘림)"


@router.post("/mcp")
async def mcp_endpoint(request: Request, db: Session = Depends(get_db)) -> Response:
    try:
        msg: Any = await request.json()
    except ValueError:
        msg = ValueError
    # 토큰 확인·도구 실행은 DB·K8S API 를 동기로 부르므로 이벤트 루프 밖에서 돈다.
    return await run_in_threadpool(_handle, db, request, msg)


def _handle(db: Session, request: Request, msg: Any) -> Response:
    auth = request.headers.get("authorization") or ""
    found = T.verify(db, auth[7:].strip()) if auth.lower().startswith("bearer ") else None
    if found is None:
        return JSONResponse({"detail": "MCP 토큰이 없거나 만료됐습니다."}, status_code=401,
                            headers={"WWW-Authenticate": "Bearer"})
    tok, user = found
    conf = S.get_settings(db, X.TOOL_DEFAULTS)
    if not conf["enabled"]:
        return JSONResponse({"detail": "MCP 가 꺼져 있습니다 — 설정 ▸ MCP 에서 켜세요."}, status_code=403)
    if msg is ValueError:
        return _rpc(None, error=(-32700, "JSON 을 해석하지 못했습니다"))
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
        return _rpc(msg.get("id") if isinstance(msg, dict) else None, error=(-32600, "JSON-RPC 2.0 요청 하나만 받습니다"))
    method, id_, params = msg["method"], msg.get("id"), msg.get("params") or {}
    if "id" not in msg:
        return Response(status_code=202)  # 알림(notifications/*)은 응답하지 않는다

    if method == "initialize":
        asked = params.get("protocolVersion")
        return _rpc(id_, {
            "protocolVersion": asked if asked in PROTOCOL_VERSIONS else PROTOCOL_VERSIONS[0],
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "pep", "version": "1"},
            "instructions": "PEP 운영 도구입니다. list_clusters 로 클러스터를 고른 뒤 다른 도구에 cluster 로 넘기세요. "
                            "실행 도구(readOnlyHint=false)는 부르기 전에 사용자에게 대상과 내용을 확인하세요.",
        })
    if method == "ping":
        return _rpc(id_, {})
    can_write = tok.can_write and user.role in ("admin", "operator")
    allowed = [n for n, t in X.TOOLS.items() if conf["tools"][n] and (can_write or not t.write)]
    if method == "tools/list":
        return _rpc(id_, {"tools": [
            {"name": n, "description": f"[{AREAS[t.area]}] {t.description}", "inputSchema": t.schema,
             "annotations": {"readOnlyHint": not t.write, "destructiveHint": False}}
            for n, t in ((n, X.TOOLS[n]) for n in allowed)]})
    if method != "tools/call":
        return _rpc(id_, error=(-32601, f"지원하지 않는 메서드: {method}"))

    name, args = params.get("name"), params.get("arguments") or {}
    if name not in allowed or not isinstance(args, dict):
        return _rpc(id_, error=(-32602, f"쓸 수 없는 도구: {name}"))
    status = "success"
    try:
        content, is_error = _text(X.call(db, user, name, args)), False
    except X.ToolError as exc:
        content, is_error, status = str(exc), True, "failure"
    except Exception as exc:  # noqa: BLE001 — 조회 실패는 도구 오류로 돌려준다(연결은 유지)
        logger.warning("mcp tool %s failed: %s", name, exc)
        content, is_error, status = f"도구 실행 실패: {str(exc)[:300]}", True, "failure"
    audit_logger.record(db, action="mcp.tool_call", actor=user, status=status, target_type="mcp_token",
                        target_id=str(tok.id), details={
                            "tool": name, "arguments": {k: v[:500] if isinstance(v, str) else v for k, v in args.items()}},
                        request=request)
    return _rpc(id_, {"content": [{"type": "text", "text": content}], "isError": is_error})


@router.get("/mcp")
def mcp_get() -> Response:
    return Response(status_code=405, headers={"Allow": "POST"})


# ── 관리 ─────────────────────────────────────────────────────────────────────

class TokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    days: int = Field(default=90, ge=1)
    can_write: bool = False


class McpSettingsIn(BaseModel):
    enabled: Optional[bool] = None
    tools: Optional[dict[str, bool]] = None
    max_token_days: Optional[int] = None


def _settings_out(db: Session) -> dict[str, Any]:
    # 도구 허용은 tool_list 의 allowed 로 읽는다 — 화면 응답 변환이 dict 키(도구 이름)를 camelCase 로 바꾼다.
    s = S.get_settings(db, X.TOOL_DEFAULTS)
    return {**s, "tool_list": [
        {"name": n, "description": t.description, "area": AREAS[t.area], "write": t.write, "allowed": s["tools"][n]}
        for n, t in X.TOOLS.items()]}


@router.get("/mcp/settings")
def get_mcp_settings(db: Session = Depends(get_db), _user: User = Depends(get_current_user)) -> dict[str, Any]:
    return _settings_out(db)


@router.put("/mcp/settings")
def put_mcp_settings(body: McpSettingsIn, db: Session = Depends(get_db),
                     user: User = Depends(require_admin)) -> dict[str, Any]:
    value = S.set_settings(db, body.model_dump(exclude_none=True), X.TOOL_DEFAULTS)
    audit_logger.record(db, action="mcp.settings.update", actor=user, target_type="app_setting",
                        target_id=S.SETTINGS_KEY, details=value)
    return _settings_out(db)


@router.get("/mcp/tokens")
def list_tokens(db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> list[dict[str, Any]]:
    """내 토큰. admin 은 전체를 본다(폐기용)."""
    q = db.query(McpToken, User.username).join(User, User.id == McpToken.user_id)
    if user.role != "admin":
        q = q.filter(McpToken.user_id == user.id)
    return [T.row(t, name or "") for t, name in q.order_by(McpToken.created_at.desc()).all()]


@router.post("/mcp/tokens")
def create_token(body: TokenIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    limit = S.get_settings(db, X.TOOL_DEFAULTS)["max_token_days"]
    if body.days > limit:
        raise HTTPException(status_code=422, detail=f"유효 기간은 최대 {limit}일입니다.")
    if body.can_write and user.role not in ("admin", "operator"):
        raise HTTPException(status_code=403, detail="실행 허용 토큰은 운영자 이상만 발급할 수 있습니다.")
    tok, raw = T.issue(db, user, body.name.strip(), body.days, body.can_write)
    audit_logger.record(db, action="mcp.token.create", actor=user, target_type="mcp_token", target_id=str(tok.id),
                        details={"name": tok.name, "days": body.days, "can_write": tok.can_write})
    return {**T.row(tok, user.username or ""), "token": raw}


@router.delete("/mcp/tokens/{token_id}")
def revoke_token(token_id: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict[str, Any]:
    tok = db.query(McpToken).filter(McpToken.id == token_id).first()
    if tok is None or (tok.user_id != user.id and user.role != "admin"):
        raise HTTPException(status_code=404, detail="토큰을 찾을 수 없습니다.")
    name = tok.name
    db.delete(tok)
    db.commit()
    audit_logger.record(db, action="mcp.token.revoke", actor=user, target_type="mcp_token", target_id=str(token_id),
                        details={"name": name})
    return {"ok": True}
