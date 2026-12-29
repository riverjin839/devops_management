"""실행 1회의 중지 요청과 생존 표시 — K8S 인스펙터·노드 인스펙터 공용.

실행은 backend replica 나 worker 어디서든 돌 수 있어, 둘 다 실행 행(``cancel_requested``·``heartbeat_at``)으로 주고받는다.
실행하는 쪽은 ``RunWatch`` 로 중지 요청을 읽고 살아 있음을 남긴다. 살아 있음이 끊긴 행은 ``close_stale`` 이 실패로 닫는다.
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Optional

from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.database import SessionLocal

logger = logging.getLogger(__name__)

POLL_SEC = 1.0
BEAT_SEC = 10.0
STALE_AFTER = timedelta(seconds=90)


class CancelToken:
    """Cooperative, cross-thread cancellation handle for a single run.

    Executors attach whatever OS-level handle they hold while running (a
    connected ``paramiko.SSHClient``, a ``subprocess.Popen``) via
    :meth:`attach`. Calling :meth:`cancel` — from a *different* thread/coroutine
    than the one executing the job, e.g. the ``POST /{id}/stop`` request
    handler — closes/terminates every attached handle, which unblocks the
    executor's blocking call (closing an SSH transport mid-read makes the
    blocked ``channel.recv()`` raise; ``Popen.terminate()`` ends
    ``communicate()``). The remote SSH command itself also dies: sshd sends
    SIGHUP to the session's foreground process group when its channel closes
    (true unless the remote command detached itself via nohup/setsid, which
    none of our executors do).
    """

    def __init__(self) -> None:
        self._handles: list[Any] = []
        self._lock = threading.Lock()
        self.cancelled = False

    def attach(self, handle: Any) -> None:
        with self._lock:
            if self.cancelled:
                # cancel() already fired before this handle existed (race) —
                # close/kill it immediately instead of leaking it.
                self._close_one(handle)
                return
            self._handles.append(handle)

    def cancel(self) -> None:
        with self._lock:
            self.cancelled = True
            handles, self._handles = self._handles, []
        for h in handles:
            self._close_one(h)

    @staticmethod
    def _close_one(handle: Any) -> None:
        try:
            if hasattr(handle, "terminate"):
                handle.terminate()
            elif hasattr(handle, "close"):
                handle.close()
        except Exception:  # noqa: BLE001 — best-effort interruption only
            pass


class RunCancelled(Exception):
    pass


class RunWatch(CancelToken):
    """``with`` 안에서 도는 동안 중지 요청을 1초마다 읽고 10초마다 살아 있음을 남긴다. SSH 접속을 ``attach`` 하면 중지할 때 닫는다."""

    def __init__(self, model: Any, run_id: Any) -> None:
        super().__init__()
        self._model, self._run_id = model, run_id
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="run-watch", daemon=True)

    def __enter__(self) -> "RunWatch":
        self._thread.start()
        return self

    def __exit__(self, *_exc: Any) -> None:
        self._stop.set()
        self._thread.join()

    def check(self) -> None:
        if self.cancelled:
            raise RunCancelled

    def _loop(self) -> None:
        beat = float("-inf")
        while not self._stop.is_set():
            try:
                with SessionLocal() as db:
                    row = db.query(self._model).filter(self._model.id == self._run_id)
                    if time.monotonic() - beat >= BEAT_SEC:
                        row.update({"heartbeat_at": datetime.utcnow()}, synchronize_session=False)
                        db.commit()
                        beat = time.monotonic()
                    if row.with_entities(self._model.cancel_requested).scalar() and not self.cancelled:
                        self.cancel()
            except Exception as e:  # noqa: BLE001 — DB 가 잠깐 끊겨도 실행은 계속한다
                logger.warning("run watch 실패 (%s): %s", self._run_id, e)
            self._stop.wait(POLL_SEC)


def close_stale(db: Session, model: Any, cluster_id: Any) -> None:
    """실행하던 프로세스가 죽어 「실행 중」으로 남은 행을 실패로 닫는다. commit 은 호출자."""
    db.query(model).filter(
        model.cluster_id == cluster_id, model.status == "running",
        func.coalesce(model.heartbeat_at, model.started_at) < datetime.utcnow() - STALE_AFTER,
    ).update({"status": "failed", "error": "응답 없이 끝남(실행 중 서버 재시작 등)", "finished_at": datetime.utcnow()},
             synchronize_session="fetch")


def running(db: Session, model: Any, cluster_id: Any) -> Optional[Any]:
    return db.query(model).filter(model.cluster_id == cluster_id, model.status == "running").first()


def lock(db: Session, model: Any, cluster_id: Any) -> None:
    """클러스터의 실행 만들기를 한 번에 하나로 — 번호와 「실행 중」 확인이 겹치지 않는다. commit·rollback 에 풀린다."""
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:k, 0))"), {"k": f"{model.__tablename__}:{cluster_id}"})


def next_seq(db: Session, model: Any, cluster_id: Any) -> int:
    lock(db, model, cluster_id)
    return int(db.query(func.max(model.seq)).filter(model.cluster_id == cluster_id).scalar() or 0) + 1


def request_cancel(db: Session, model: Any, run: Any) -> None:
    close_stale(db, model, run.cluster_id)
    db.query(model).filter(model.id == run.id, model.status == "running").update(
        {"cancel_requested": True}, synchronize_session=False)
    db.commit()
    db.refresh(run)
