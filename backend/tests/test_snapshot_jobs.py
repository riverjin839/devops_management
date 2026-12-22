"""SnapshotManager 단위 테스트 — 감사에서 발견된 버그의 회귀 방지.

메모리 모드 테스트는 backend="memory" 를 명시한다 — 기본값 auto 는 CI 처럼 Redis 가 떠 있으면
공유 스토어를 잡아 테스트 간 키("k")가 새어 나가 서로의 상태를 본다(로컬은 Redis 가 없어 폴백).

- 부분(절단) 결과는 완전 결과보다 짧은 TTL 로 만료되어 자동 재집계된다(BE-2).
- computing 이 stuck_timeout 을 넘기면 새 계산으로 교체된다(BE-3, refresh 무력화 방지).
- 정상 케이스(짧은 시간 내 완료, force 없는 재사용)는 기존 동작을 유지한다.
"""
import os
import threading
import uuid

import pytest
import time

from app.services.snapshot_jobs import Progress, SnapshotManager


def _instant_builder(result):
    def _b(progress: Progress):
        progress.processed = 1
        return result
    return _b


def test_ready_result_is_cached_within_ttl():
    mgr = SnapshotManager(backend="memory", ttl=60.0)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": False, "v": calls["n"]}

    v1 = mgr.get("k", builder, initial_wait=1.0)
    assert v1["status"] == "ready" and v1["data"]["v"] == 1
    v2 = mgr.get("k", builder, initial_wait=1.0)
    assert v2["data"]["v"] == 1, "TTL 내 재사용 — 빌더가 다시 호출되면 안 됨"
    assert calls["n"] == 1


def test_force_ignores_ttl_and_rebuilds():
    mgr = SnapshotManager(backend="memory", ttl=60.0)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": False, "v": calls["n"]}

    mgr.get("k", builder, initial_wait=1.0)
    v2 = mgr.get("k", builder, initial_wait=1.0, force=True)
    assert v2["data"]["v"] == 2
    assert calls["n"] == 2


def test_partial_result_uses_shorter_ttl():
    """절단된(partial=True) 스냅샷은 partial_ttl 이 지나면 만료되어 재집계돼야 한다 —
    안 그러면 부분 데이터가 완전한 결과인 것처럼 ttl(예: 24h) 내내 서빙된다(BE-2)."""
    mgr = SnapshotManager(backend="memory", ttl=60.0, partial_ttl=0.01)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": True, "v": calls["n"]}

    v1 = mgr.get("k", builder, initial_wait=1.0)
    assert v1["data"]["v"] == 1
    time.sleep(0.05)  # partial_ttl(0.01s) 경과, 완전 ttl(60s)은 아직
    v2 = mgr.get("k", builder, initial_wait=1.0)
    assert v2["data"]["v"] == 2, "partial 결과는 partial_ttl 경과 후 재계산돼야 함"
    assert calls["n"] == 2


def test_complete_result_not_affected_by_partial_ttl():
    """partial=False 결과는 짧은 partial_ttl 의 영향을 받지 않고 일반 ttl 을 따른다."""
    mgr = SnapshotManager(backend="memory", ttl=60.0, partial_ttl=0.01)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": False, "v": calls["n"]}

    mgr.get("k", builder, initial_wait=1.0)
    time.sleep(0.05)
    v2 = mgr.get("k", builder, initial_wait=1.0)
    assert v2["data"]["v"] == 1, "완전 결과는 partial_ttl 로 조기 만료되면 안 됨"
    assert calls["n"] == 1


def test_stuck_computing_job_is_replaced_after_stuck_timeout():
    """빌더가 영원히 안 끝나면(행업) 기존에는 force 조차 무력했다 — stuck_timeout 이 지나면
    새 계산으로 교체돼야 refresh 로 복구 가능하다(BE-3)."""
    mgr = SnapshotManager(backend="memory", ttl=60.0, stuck_timeout=0.05)
    started = threading.Event()
    release = threading.Event()

    def hung_builder(progress):
        started.set()
        release.wait(timeout=5)  # 첫 호출은 블로킹(행업 시뮬레이션)
        return {"partial": False, "v": "first"}

    v1 = mgr.get("k", hung_builder, initial_wait=0.01)
    assert v1["status"] == "computing"
    started.wait(timeout=2)
    time.sleep(0.1)  # stuck_timeout(0.05s) 경과

    def quick_builder(progress):
        return {"partial": False, "v": "second"}

    v2 = mgr.get("k", quick_builder, initial_wait=1.0)
    assert v2["status"] == "ready" and v2["data"]["v"] == "second", (
        "stuck_timeout 초과 후에는 새 빌더로 교체되어 완료돼야 함"
    )
    release.set()


def test_computing_within_stuck_timeout_is_not_replaced():
    """stuck_timeout 이내면 기존 동작(중복 작업 방지)을 유지 — 진행 중인 계산을 재시작하지 않는다."""
    mgr = SnapshotManager(backend="memory", ttl=60.0, stuck_timeout=10.0)
    started = threading.Event()
    release = threading.Event()
    calls = {"n": 0}

    def hung_builder(progress):
        calls["n"] += 1
        started.set()
        release.wait(timeout=5)
        return {"partial": False, "v": calls["n"]}

    mgr.get("k", hung_builder, initial_wait=0.01)
    started.wait(timeout=2)
    v2 = mgr.get("k", hung_builder, initial_wait=0.01)
    assert v2["status"] == "computing"
    assert calls["n"] == 1, "stuck_timeout 이내에는 빌더가 재호출되면 안 됨"
    release.set()


# ── Redis 공유 스토어 (멀티 replica) ────────────────────────────────────────────
from app.services.snapshot_jobs import _RELEASE_LUA, _RENEW_LUA, _TAKE_OVER_LUA, _RedisStore  # noqa: E402


class FakeRedis:
    """redis-py 의 최소 하위집합(get/set nx ex/delete/ping) — dict 기반, 만료는 timestamp 로 흉내."""

    def __init__(self):
        self.kv: dict[str, tuple[bytes, float | None]] = {}
        self.fail = False
        self._atomic = threading.Lock()

    def _alive(self, k):
        v = self.kv.get(k)
        if v is None:
            return None
        if v[1] is not None and time.time() >= v[1]:
            del self.kv[k]
            return None
        return v[0]

    def ping(self):
        if self.fail:
            raise ConnectionError("down")
        return True

    def get(self, k):
        if self.fail:
            raise ConnectionError("down")
        return self._alive(k)

    def set(self, k, v, nx=False, ex=None):
        if self.fail:
            raise ConnectionError("down")
        if nx and self._alive(k) is not None:
            return None
        self.kv[k] = (v.encode() if isinstance(v, str) else v, (time.time() + ex) if ex else None)
        return True

    def delete(self, *ks):
        if self.fail:
            raise ConnectionError("down")
        for k in ks:
            self.kv.pop(k, None)

    def eval(self, script, _numkeys, k, *args):
        """락 스크립트의 파이썬판 — 진짜 스크립트는 test_lock_scripts_on_real_redis 가 확인한다."""
        with self._atomic:
            cur = self.get(k)
            if script == _RELEASE_LUA:
                if cur == args[0].encode():
                    self.delete(k)
                return 0
            if script == _RENEW_LUA:
                if cur != args[0].encode():
                    return 0
                self.set(k, args[0], ex=args[1])
                return 1
            assert script == _TAKE_OVER_LUA
            if cur is not None and cur != args[0].encode():
                return 0
            self.set(k, args[1], ex=args[2])
            return 1


def _shared_pair(fake: FakeRedis, **kw):
    """같은 fake Redis 를 공유하는 두 매니저(= 두 backend replica)."""
    a = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), **kw)
    b = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), **kw)
    return a, b


def test_shared_store_single_builder_across_replicas():
    fake = FakeRedis()
    a, b = _shared_pair(fake)
    calls = {"n": 0}
    started = threading.Event()
    release = threading.Event()

    def builder(progress):
        calls["n"] += 1
        progress.processed = 5
        started.set()
        release.wait(timeout=5)
        return {"partial": False, "v": "x", "node_usage": {"n1": (1000, 2048)}}

    v1 = a.get("k", builder, initial_wait=0.01)
    assert v1["status"] == "computing"
    started.wait(timeout=2)
    # 두 번째 replica 는 락을 못 잡으므로 빌더를 돌리지 않고 진행 상황만 본다
    v2 = b.get("k", builder, initial_wait=0.01)
    assert v2["status"] == "computing" and calls["n"] == 1
    release.set()
    time.sleep(0.1)
    v3 = b.get("k", builder, initial_wait=0.01)
    assert v3["status"] == "ready" and v3["data"]["v"] == "x"
    # tuple 은 JSON 왕복 후 list 가 된다 — 소비처(u[0]/u[1] 인덱싱)는 그대로 동작
    assert v3["data"]["node_usage"]["n1"] == [1000, 2048]
    assert calls["n"] == 1
    assert fake.get("snap:k:lock") is None, "완료 시 락 해제"


def test_shared_store_partial_progress_visible_to_other_replica():
    fake = FakeRedis()
    a, b = _shared_pair(fake, publish_interval=0.0)
    started = threading.Event()
    release = threading.Event()

    def builder(progress):
        progress.total = 10
        progress.processed = 3
        progress.partial = {"partial": True, "v": "part"}
        started.set()
        release.wait(timeout=5)
        return {"partial": False, "v": "done"}

    a.get("k", builder, initial_wait=0.01)
    started.wait(timeout=2)
    v = b.get("k", builder, initial_wait=0.01)
    assert v["status"] == "computing" and v["partial"] is True and v["data"]["v"] == "part"
    assert v["processed"] == 3 and v["total"] == 10
    release.set()


def test_shared_store_stuck_lock_is_replaced():
    fake = FakeRedis()
    a, b = _shared_pair(fake, stuck_timeout=0.05)
    started = threading.Event()
    release = threading.Event()

    def hung(progress):
        started.set()
        release.wait(timeout=5)
        return {"partial": False, "v": "first"}

    a.get("k", hung, initial_wait=0.01)
    started.wait(timeout=2)
    time.sleep(0.1)
    v = b.get("k", lambda p: {"partial": False, "v": "second"}, initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == "second"
    release.set()


def test_takeover_leaves_no_gap_for_stuck_owner_heartbeat():
    """인계 도중 멈춘 주인의 heartbeat 가 끼어들어도 락을 되찾지 못한다 — 되찾으면 인계가 실패해
    'computing' 이 돌아간다."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=5.0, owner="stuck")
    stuck = _RedisStore(client=fake)
    store = _RedisStore(client=fake)
    for name in ("release_lock", "acquire_lock", "take_over_lock"):
        def wrapped(*a, _call=getattr(store, name)):
            out = _call(*a)
            stuck.renew_lock("k", "stuck", 60)
            return out
        setattr(store, name, wrapped)
    mgr = SnapshotManager(ttl=60.0, store=store, heartbeat_timeout=1.0)
    v = mgr.get("k", _instant_builder({"partial": False, "v": "second"}), initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == "second"


def test_stuck_owner_cannot_overwrite_after_new_owner_finished():
    """새 주인이 끝내고 락을 푼 뒤 멈췄던 계산이 깨어나도 옛 결과·진행 상태로 덮지 않는다."""
    fake = FakeRedis()
    a, b = _shared_pair(fake, stuck_timeout=0.2)
    release = threading.Event()
    finished = threading.Event()

    def hung(progress):
        release.wait(timeout=5)
        finished.set()
        return {"partial": False, "v": "zombie"}

    a.get("k", hung, initial_wait=0.01)
    time.sleep(0.25)
    b.get("k", _instant_builder({"partial": False, "v": "second"}), initial_wait=1.0)
    time.sleep(0.15)                  # 멈춘 쪽 heartbeat(0.05s)가 여러 번 뛸 시간
    assert _json.loads(fake.get("snap:k:meta"))["status"] == "ready"
    assert fake.get("snap:k:lock") is None
    release.set()
    assert finished.wait(2)
    time.sleep(0.1)
    assert _json.loads(fake.get("snap:k:result"))["v"] == "second"


def test_renew_does_not_reclaim_lock_released_by_new_owner():
    """갱신 직전에 인계·완료·해제가 모두 끝나도 옛 주인이 빈 락을 되잡지 않는다."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=0.0, owner="old")
    store = _RedisStore(client=fake)
    real_eval = fake.eval

    def takeover_completes_first(script, *args):
        fake.eval = real_eval
        fake.delete("snap:k:lock")
        fake.set("snap:k:meta", _json.dumps({"status": "ready", "owner": "new"}))
        return real_eval(script, *args)

    fake.eval = takeover_completes_first
    assert store.renew_lock("k", "old", 60) is False
    assert fake.get("snap:k:lock") is None


def test_expired_lock_does_not_stop_current_owner():
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=0.0, owner="me")
    fake.delete("snap:k:lock")
    assert _RedisStore(client=fake).renew_lock("k", "me", 60) is True


def test_lock_scripts_on_real_redis():
    store = _RedisStore(url=os.getenv("REDIS_URL", "redis://localhost:6379/0"), prefix=f"snap-test-{uuid.uuid4().hex}")
    if not store.available():
        pytest.skip("Redis 없음")
    try:
        assert store.take_over_lock("k", "", "a", 30) is True
        assert store.take_over_lock("k", "other", "b", 30) is False
        assert store.renew_lock("k", "a", 30) is True
        assert store.take_over_lock("k", "a", "b", 30) is True
        assert store.renew_lock("k", "a", 30) is False
        store.release_lock("k", "a")
        assert store.lock_owner("k") == "b"
        store.release_lock("k", "b")
        assert store.lock_owner("k") is None
    finally:
        store.delete("k", "lock")


def test_shared_store_falls_back_to_memory_when_redis_down():
    fake = FakeRedis()
    fake.fail = True
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake))
    assert mgr.is_shared is False
    v = mgr.get("k", _instant_builder({"partial": False, "v": 1}), initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == 1


def test_put_warms_shared_snapshot():
    fake = FakeRedis()
    a, b = _shared_pair(fake)
    a.put("k", {"partial": False, "v": "warm"}, processed=42)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": False, "v": "built"}

    v = b.get("k", builder, initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == "warm" and v["processed"] == 42
    assert calls["n"] == 0, "워밍된 스냅샷이 신선하면 재집계하지 않는다"


def test_memory_backend_ignores_store():
    mgr = SnapshotManager(backend="memory", ttl=60.0)
    assert mgr.is_shared is False
    v = mgr.get("k", _instant_builder({"partial": False, "v": 1}), initial_wait=1.0)
    assert v["status"] == "ready"


# ── heartbeat: 주인 없는 계산 인계 / 인계당한 계산의 쓰기 차단 ─────────────────────────
import json as _json  # noqa: E402


def _seed_orphan(fake: FakeRedis, key: str, *, beat_age: float, owner: str = "dead-pod:1:abcd",
                 processed: int = 0) -> None:
    """롤링 배포·OOM 으로 죽은 replica 가 남긴 computing meta + 긴 TTL 락을 흉내."""
    now = time.time()
    meta = {"status": "computing", "started_at": now - beat_age, "finished_at": None,
            "heartbeat_at": now - beat_age, "processed": processed, "total": None, "phase": "nodes",
            "error": None, "last_total": None, "owner": owner}
    fake.set(f"snap:{key}:meta", _json.dumps(meta))
    fake.set(f"snap:{key}:lock", owner, ex=1800)


def test_dead_owner_is_taken_over_after_heartbeat_timeout():
    """죽은 replica 의 computing 은 stuck_timeout(30분)을 기다리지 않고 heartbeat_timeout 뒤 인계 —
    대형 클러스터에서 '0 Pod 처리됨'에 멈춰 보이던 원인."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=5.0)
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), stuck_timeout=1800.0,
                          heartbeat_timeout=1.0)
    v = mgr.get("k", _instant_builder({"partial": False, "v": "fresh"}), initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == "fresh"
    assert fake.get("snap:k:lock") is None


def test_legacy_meta_without_heartbeat_uses_started_at():
    """heartbeat_at 이 없는 구버전 meta(배포 전 파드가 남김)도 started_at 기준으로 인계된다."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=5.0)
    meta = _json.loads(fake.get("snap:k:meta"))
    meta.pop("heartbeat_at")
    fake.set("snap:k:meta", _json.dumps(meta))
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), heartbeat_timeout=1.0)
    v = mgr.get("k", _instant_builder({"partial": False, "v": "fresh"}), initial_wait=1.0)
    assert v["status"] == "ready" and v["data"]["v"] == "fresh"


def test_live_owner_with_fresh_heartbeat_is_not_taken_over():
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=0.0, owner="alive-pod:1:abcd", processed=1500)
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), heartbeat_timeout=30.0)
    calls = {"n": 0}

    def builder(progress):
        calls["n"] += 1
        return {"partial": False}

    v = mgr.get("k", builder, initial_wait=0.2, force=True)
    assert v["status"] == "computing" and v["processed"] == 1500
    assert calls["n"] == 0, "heartbeat 가 살아 있는 계산은 force 로도 중복 기동하지 않는다"


def test_heartbeat_keeps_long_build_alive_across_replicas():
    """progress 갱신이 없는 긴 대기(첫 페이지 응답 대기 등)에도 heartbeat 스레드가 meta 를 갱신해
    다른 replica 가 살아 있는 계산을 죽은 것으로 오판해 인계하지 않는다."""
    fake = FakeRedis()
    a, b = _shared_pair(fake, heartbeat_timeout=0.2)
    calls = {"n": 0}
    release = threading.Event()

    def slow(progress):
        calls["n"] += 1
        release.wait(timeout=5)       # progress 갱신 없이 오래 대기
        return {"partial": False, "v": "done"}

    a.get("k", slow, initial_wait=0.01)
    time.sleep(0.6)                   # heartbeat_timeout(0.2s)의 3배 경과
    v = b.get("k", slow, initial_wait=0.01)
    assert v["status"] == "computing" and calls["n"] == 1
    release.set()
    time.sleep(0.3)
    v = b.get("k", slow, initial_wait=0.01)
    assert v["status"] == "ready" and v["data"]["v"] == "done"
    assert fake.get("snap:k:lock") is None, "완료 후 heartbeat 가 락을 되살리면 안 된다"
    time.sleep(0.3)
    assert _json.loads(fake.get("snap:k:meta"))["status"] == "ready", "늦은 heartbeat 가 meta 를 되돌리면 안 된다"


def test_superseded_build_stops_and_does_not_overwrite_new_owner():
    """인계당한(느렸을 뿐 살아 있던) 계산은 락을 잃은 걸 알아채고 순회를 끊으며, 새 주인의
    meta/결과를 덮어쓰지 않는다."""
    fake = FakeRedis()
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), heartbeat_timeout=0.2,
                          publish_interval=0.0)
    looped = threading.Event()
    stopped = {"exc": None}

    def looping(progress):
        try:
            for i in range(10_000):
                progress.processed = i
                looped.set()
                time.sleep(0.01)
        except Exception as e:  # noqa: BLE001
            stopped["exc"] = type(e).__name__
            raise
        return {"partial": False, "v": "zombie"}

    mgr.get("k", looping, initial_wait=0.01)
    looped.wait(timeout=2)
    # 다른 replica 가 인계했다고 가정: 락과 meta 를 새 주인으로 교체
    fake.set("snap:k:lock", "new-owner", ex=60)
    new_meta = {"status": "computing", "started_at": time.time(), "heartbeat_at": time.time(),
                "processed": 7, "total": None, "phase": "pods:1", "error": None,
                "last_total": None, "owner": "new-owner"}
    fake.set("snap:k:meta", _json.dumps(new_meta))
    time.sleep(0.5)
    assert stopped["exc"] == "SnapshotSuperseded"
    meta = _json.loads(fake.get("snap:k:meta"))
    assert meta["owner"] == "new-owner" and meta["processed"] == 7
    assert fake.get("snap:k:result") is None
    assert fake.get("snap:k:lock") == b"new-owner", "새 주인의 락을 지우면 안 된다"


def test_takeover_passes_resume_since_to_builder():
    """죽은 계산을 인계하면 빌더가 그 계산의 시작 시각(resume_since)을 받아, 그 뒤에 저장된 중간
    결과(NS 단위 수집의 완료 NS)를 재사용할 수 있다. 새 계산(인계 아님)이면 None."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=5.0)
    dead_started = _json.loads(fake.get("snap:k:meta"))["started_at"]
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), heartbeat_timeout=1.0)
    seen = {}
    ran = threading.Event()

    def builder(progress):
        seen["since"] = progress.resume_since
        ran.set()
        return {"partial": False}

    mgr.get("k", builder, initial_wait=1.0)
    assert ran.wait(2) and seen["since"] == pytest.approx(dead_started)

    seen.clear()
    ran.clear()
    # 정상 재집계 — 인계 아님. 직전 결과가 있으면 get 은 기다리지 않고 돌아오므로 빌더 완료를 기다린다.
    mgr.get("k", builder, initial_wait=1.0, force=True)
    assert ran.wait(2) and seen["since"] is None


def test_chained_takeover_keeps_original_resume_point():
    """A 가 죽고 B 가 이어받다 또 죽으면, C 는 A 의 시작 시각부터 재사용해야 한다(A 가 모은 것 포함)."""
    fake = FakeRedis()
    _seed_orphan(fake, "k", beat_age=5.0)
    meta = _json.loads(fake.get("snap:k:meta"))
    meta["resume_since"] = meta["started_at"] - 100.0      # B 는 A(100초 전 시작)를 이어받던 중이었다
    fake.set("snap:k:meta", _json.dumps(meta))
    mgr = SnapshotManager(ttl=60.0, store=_RedisStore(client=fake), heartbeat_timeout=1.0)
    seen = {}
    mgr.get("k", lambda p: seen.setdefault("since", p.resume_since) and {"partial": False},
            initial_wait=1.0)
    assert seen["since"] == pytest.approx(meta["resume_since"])
