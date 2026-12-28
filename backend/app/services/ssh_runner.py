"""여러 호스트에 SSH/SCP 명령을 일괄 실행.

- 순차(sequential) 또는 병렬(parallel, 기본 동시성 10) 실행.
- 결과는 per-host dict 로 반환: {host, status, exitCode, stdout, stderr, durationMs, error}
- 인증: 비밀번호 또는 개인키(문자열) 중 하나.
- 외부 의존: paramiko.
"""
from __future__ import annotations

import asyncio
import io
import os
import socket
import time
from dataclasses import dataclass, asdict, field
from typing import Any, Literal, Optional

import paramiko

from app.services import command_trace, ssh_session
from app.services.command_trace import ContextThreadPoolExecutor
from app.services.ssh_host_keys import TofuHostKeyPolicy, apply_known_key


@dataclass
class SSHResult:
    host: str
    status: Literal["ok", "error", "timeout", "auth_error", "connect_error"]
    exit_code: Optional[int]
    stdout: str
    stderr: str
    duration_ms: int
    error: Optional[str]
    # 선택적 메타데이터 — 호출자가 SSHTarget 에 실어 보낸 식별자.
    # 결과를 사용자 선택과 1:1 로 매핑하기 위해 그대로 echo back 한다.
    name: Optional[str] = None
    cluster_id: Optional[str] = None
    cluster_name: Optional[str] = None

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class SSHTarget:
    host: str
    port: int = 22
    username: str = "root"
    # 아래 둘 중 하나만 사용
    password: Optional[str] = None
    private_key: Optional[str] = None  # 개인키 내용 (PEM)
    # 식별 메타데이터 — SSH 연결에는 쓰이지 않고 결과로 그대로 반환됨.
    name: Optional[str] = None
    cluster_id: Optional[str] = None
    cluster_name: Optional[str] = None
    # 접속 주소 고정 — 테넌트 판정(``cluster_access.HostScope.connect_ip``)이 DNS 로 푼 IP.
    # 있으면 TCP 는 이 IP 로 열고, 호스트 키 검증(TOFU 저장소 키)·결과 host·감사는 ``host`` 그대로 쓴다.
    # 판정 뒤 이름이 다른 노드로 다시 풀리는 DNS rebinding 을 막는다. None 이면 ``host`` 로 접속(예전 동작).
    connect_ip: Optional[str] = None


def _open_pinned_socket(ip: str, port: int, timeout: int) -> socket.socket:
    """판정한 IP 로 직접 TCP 연결 — paramiko 에 ``sock=`` 으로 넘겨 이름 재해석 없이 접속한다."""
    return socket.create_connection((ip, port), timeout=timeout)


def _build_client(tgt: SSHTarget, connect_timeout: int) -> paramiko.SSHClient:
    client = paramiko.SSHClient()
    # 운영자가 매번 임의 사내 IP 를 입력하므로 고정 known_hosts 를 미리 배포할 수
    # 없다 — 그렇다고 무조건 수락(AutoAddPolicy)하면 재접속 시 키가 바뀌어도
    # (MITM/재설치) 알 방법이 없다. TOFU: 처음 보는 호스트는 수락+기록(Redis),
    # 이미 아는 호스트는 저장된 키를 미리 심어둬 paramiko 가 스스로 검증하게 한다.
    client.set_missing_host_key_policy(TofuHostKeyPolicy())
    apply_known_key(client, tgt.host, tgt.port)

    kwargs: dict = {
        "hostname": tgt.host,
        "port": tgt.port,
        "username": tgt.username,
        "timeout": connect_timeout,
        "banner_timeout": connect_timeout,
        "auth_timeout": connect_timeout,
        "allow_agent": False,
        "look_for_keys": False,
    }
    if tgt.private_key:
        # 여러 key 포맷 시도
        key = None
        for key_cls in (paramiko.RSAKey, paramiko.Ed25519Key, paramiko.ECDSAKey, paramiko.DSSKey):
            try:
                key = key_cls.from_private_key(io.StringIO(tgt.private_key))
                break
            except Exception:
                continue
        if key is None:
            raise ValueError("개인키 형식을 인식할 수 없습니다 (RSA/Ed25519/ECDSA/DSS 중 하나여야 함)")
        kwargs["pkey"] = key
    elif tgt.password is not None:
        kwargs["password"] = ssh_session.reveal(tgt.password, tgt.username, tgt.host)
    else:
        raise ValueError("password 또는 private_key 중 하나는 필수입니다")

    sock: Optional[socket.socket] = None
    if tgt.connect_ip:
        # hostname 은 원래 이름 그대로 둔다 — paramiko 는 sock 이 있으면 hostname 으로 다시 풀지 않고,
        # 호스트 키 조회·missing_host_key(TOFU 기록)만 hostname 기준으로 한다(위 apply_known_key 와 같은 키).
        sock = _open_pinned_socket(tgt.connect_ip, tgt.port, connect_timeout)
        kwargs["sock"] = sock
    try:
        client.connect(**kwargs)
    except BaseException as exc:
        if isinstance(exc, paramiko.AuthenticationException) and "password" in kwargs:
            ssh_session.auth_failed(tgt.password, tgt.host)
        if sock is not None:
            try:
                client.close()
                sock.close()
            except Exception:  # noqa: BLE001
                pass
        raise
    if "password" in kwargs:
        ssh_session.auth_succeeded(tgt.password, tgt.username, [tgt.host])
    return client


def connect_client(tgt: SSHTarget, connect_timeout: int = 8) -> paramiko.SSHClient:
    """연결된 paramiko SSHClient 를 반환 (TOFU host-key 정책 적용).

    인터랙티브 PTY 세션(예: k9s TUI 스트리밍)처럼 `run_bulk`/`_exec_ssh` 의
    read-to-completion 모델로는 다룰 수 없는 호출자를 위한 공개 진입점.
    호출자가 반환된 client 로 `invoke_shell()` 등을 직접 열고, 사용 후 close 책임을 진다.
    """
    return _build_client(tgt, connect_timeout)


def test_connection(tgt: SSHTarget, connect_timeout: int = 8) -> SSHResult:
    """자격증명/연결성만 검증. 명령은 실행하지 않고 연결 직후 닫는다.

    BatchJob 의 "연결 테스트" 버튼이 사용. SSHResult.status 는 _exec_ssh 와
    같은 분류 (ok / auth_error / connect_error / timeout / error) 를 그대로 쓴다.
    """
    start = time.monotonic()
    client: Optional[paramiko.SSHClient] = None
    try:
        client = _build_client(tgt, connect_timeout)
        return SSHResult(
            host=tgt.host,
            status="ok",
            exit_code=0,
            stdout="",
            stderr="",
            duration_ms=int((time.monotonic() - start) * 1000),
            error=None,
        )
    except paramiko.AuthenticationException as e:
        return SSHResult(
            host=tgt.host, status="auth_error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=f"인증 실패: {str(e)[:120]}",
        )
    except (paramiko.SSHException, OSError, TimeoutError) as e:
        msg = str(e).lower()
        st = "timeout" if "timeout" in msg or "timed out" in msg else "connect_error"
        return SSHResult(
            host=tgt.host, status=st, exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=f"연결 실패: {str(e)[:120]}",
        )
    except ValueError as e:
        return SSHResult(
            host=tgt.host, status="auth_error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=str(e)[:200],
        )
    except Exception as e:
        return SSHResult(
            host=tgt.host, status="error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=str(e)[:200],
        )
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


_READ_CHUNK = 64 * 1024
_UNBOUNDED_MAX_CHARS = 16 * 1024 * 1024  # max_stdout_chars<=0(무제한)도 워커 메모리 보호용 상한


def _read_tail(stream: Any, max_chars: int) -> str:
    """원격 출력을 조금씩 읽으며 **마지막 max_chars 글자만** 남긴다.

    예전엔 전부 읽은 뒤 잘라, `journalctl`·로그 `cat` 같은 큰 출력이 호스트 수 × 병렬도만큼 워커 메모리에
    통째로 올라갔다. 끝까지 읽기는 한다(원격이 쓰기에서 막히지 않게) — 버퍼만 상한(UTF-8 최대 4바이트/글자)
    안에서 유지한다."""
    limit = max_chars if max_chars > 0 else _UNBOUNDED_MAX_CHARS
    keep = limit * 4
    buf = bytearray()
    while True:
        chunk = stream.read(_READ_CHUNK)
        if not chunk:
            break
        buf += chunk
        if len(buf) > keep + _READ_CHUNK:
            del buf[: len(buf) - keep]
    return bytes(buf).decode("utf-8", errors="replace")[-limit:]


def _exec_ssh(
    tgt: SSHTarget, command: str, connect_timeout: int, exec_timeout: int,
    max_stdout_chars: int = 8000,
    cancel_token: Optional[Any] = None,
) -> SSHResult:
    """SSH 로 명령 실행. stdout 은 기본 8000 chars 로 잘리는데, JSON 등 구조화된
    큰 출력을 받는 호출은 max_stdout_chars 를 넉넉히 늘려야 한다 (예: ip -j addr show
    가 노드당 인터페이스 수에 따라 수십 KB 까지 커짐 — 잘리면 JSON 파싱 실패).

    ``cancel_token`` — optional object with an ``attach(handle)`` method
    (duck-typed to avoid importing the batch-jobs feature module from this
    general-purpose infra module). If given, the connected client is
    attached so a concurrent caller can force-close it to interrupt this
    blocking call from another thread (used by batch job "중지").
    """
    start = time.monotonic()
    client: Optional[paramiko.SSHClient] = None
    command_trace.record("ssh", f"{tgt.username}@{tgt.host}:{tgt.port}", command)
    try:
        client = _build_client(tgt, connect_timeout)
        if cancel_token is not None:
            cancel_token.attach(client)
        stdin, stdout, stderr = client.exec_command(command, timeout=exec_timeout, get_pty=False)
        # 출력 읽기
        out = _read_tail(stdout, max_stdout_chars)
        err = _read_tail(stderr, 4000)
        rc = stdout.channel.recv_exit_status()
        elapsed = int((time.monotonic() - start) * 1000)
        # tail 만 보존 (앞쪽 잘리면 JSON 같은 구조화 출력은 깨지지만, 일반 로그는 마지막
        # 쪽이 더 가치 있음 — 호출자가 max_stdout_chars 로 정책을 조정).
        return SSHResult(
            host=tgt.host,
            status="ok" if rc == 0 else "error",
            exit_code=rc,
            stdout=out,
            stderr=err[-4000:],
            duration_ms=elapsed,
            error=None if rc == 0 else f"exit {rc}",
        )
    except paramiko.AuthenticationException as e:
        return SSHResult(
            host=tgt.host, status="auth_error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=f"인증 실패: {str(e)[:120]}",
        )
    except (paramiko.SSHException, OSError, TimeoutError) as e:
        msg = str(e).lower()
        status = "timeout" if "timeout" in msg or "timed out" in msg else "connect_error"
        return SSHResult(
            host=tgt.host, status=status, exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=f"연결 실패: {str(e)[:120]}",
        )
    except Exception as e:
        return SSHResult(
            host=tgt.host, status="error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=str(e)[:200],
        )
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


def _exec_scp_push(tgt: SSHTarget, local_content: bytes, remote_path: str,
                   connect_timeout: int) -> SSHResult:
    """in-memory content → remote_path 로 업로드 (SCP/SFTP)."""
    start = time.monotonic()
    command_trace.record("scp", f"{tgt.username}@{tgt.host}:{tgt.port}",
                         f"sftp put → {remote_path} ({len(local_content):,} bytes, 상위 디렉터리 없으면 mkdir -p)")
    client: Optional[paramiko.SSHClient] = None
    try:
        client = _build_client(tgt, connect_timeout)
        sftp = client.open_sftp()
        try:
            # 부모 디렉터리 자동 생성 시도
            parent = os.path.dirname(remote_path)
            if parent:
                try:
                    sftp.stat(parent)
                except IOError:
                    # mkdir -p
                    acc = ""
                    for part in parent.strip("/").split("/"):
                        acc = f"{acc}/{part}" if acc else f"/{part}"
                        try:
                            sftp.stat(acc)
                        except IOError:
                            try:
                                sftp.mkdir(acc)
                            except Exception:
                                pass
            with sftp.file(remote_path, "wb") as rf:
                rf.write(local_content)
        finally:
            sftp.close()
        elapsed = int((time.monotonic() - start) * 1000)
        return SSHResult(
            host=tgt.host, status="ok", exit_code=0,
            stdout=f"{len(local_content):,} bytes → {remote_path}",
            stderr="", duration_ms=elapsed, error=None,
        )
    except paramiko.AuthenticationException as e:
        return SSHResult(
            host=tgt.host, status="auth_error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=f"인증 실패: {str(e)[:120]}",
        )
    except Exception as e:
        return SSHResult(
            host=tgt.host, status="error", exit_code=None,
            stdout="", stderr="", duration_ms=int((time.monotonic() - start) * 1000),
            error=str(e)[:200],
        )
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass


# SCP "다른 노드에서 불러오기" — 텍스트 미리보기 용도라 넉넉한 상한만 둔다.
FETCH_FILE_MAX_BYTES = 2 * 1024 * 1024  # 2MB


_FETCH_OUTPUT_EXCERPT_CHARS = 2000


@dataclass
class FetchFileResult:
    """`fetch_remote_file` 반환값 — 최종 결과(SSHResult) + 어느 단계에서 무엇을
    시도했는지(steps/commands, batch_jobs 의 ExecutionStep/_record_command 와 동일
    shape). 연결 실패처럼 "왜 실패했는지" 가 중요한 호출에서 화면에 단계별로
    보여주기 위한 것 — 실패해도 지금까지의 steps/commands 는 그대로 채워져 있다."""
    result: SSHResult
    steps: list[dict[str, Any]] = field(default_factory=list)
    commands: list[dict[str, Any]] = field(default_factory=list)


def fetch_remote_file(tgt: SSHTarget, remote_path: str, connect_timeout: int,
                      max_bytes: int = FETCH_FILE_MAX_BYTES) -> FetchFileResult:
    """다른 노드에 이미 있는 텍스트 파일을 읽어와 반환(SCP pull, `_exec_scp_push` 의 대칭).

    SCP 업로드 내용 입력을 채우는 용도라 UTF-8 텍스트만 지원 — 바이너리/디코드
    실패·용량 초과는 error 로 처리한다(그대로 화면에 보여줄 수 없으므로). "연결
    실패인데 이유를 알 수 없다"는 문제를 막기 위해 연결/파일확인/읽기 3단계를
    각각 batch_jobs 와 동일한 step/command 로그로 남긴다(registered_checks 패턴 이식,
    이 모듈은 batch_jobs 를 import 하지 않으므로 절차적으로 복사).
    """
    run_start = time.time()
    steps: list[dict[str, Any]] = []
    commands: list[dict[str, Any]] = []

    def add_step(step_id: str, label: str, status: str, detail: str, t0: float,
                 metrics: Optional[dict[str, Any]] = None) -> None:
        steps.append({
            "id": step_id, "label": label, "status": status, "detail": detail,
            "metrics": metrics or {},
            "started_ms": int((t0 - run_start) * 1000),
            "duration_ms": int((time.time() - t0) * 1000),
        })

    def add_command(kind: str, command: str, t0: float, *,
                     exit_code: Optional[int], stdout: str = "", stderr: str = "") -> None:
        commands.append({
            "kind": kind, "command": command, "exit_code": exit_code,
            "duration_ms": int((time.time() - t0) * 1000),
            "stdout": (stdout or "")[:_FETCH_OUTPUT_EXCERPT_CHARS],
            "stderr": (stderr or "")[:_FETCH_OUTPUT_EXCERPT_CHARS],
            "truncated": len(stdout or "") > _FETCH_OUTPUT_EXCERPT_CHARS,
        })

    def failure(status: str, error: str) -> FetchFileResult:
        return FetchFileResult(
            result=SSHResult(
                host=tgt.host, status=status, exit_code=None, stdout="", stderr="",
                duration_ms=int((time.time() - run_start) * 1000), error=error,
            ),
            steps=steps, commands=commands,
        )

    # ── 1) 연결 ─────────────────────────────────────────────────────────
    client: Optional[paramiko.SSHClient] = None
    conn_label = f"{tgt.username}@{tgt.host}:{tgt.port}"
    conn_cmd = f"ssh {conn_label}"
    t0 = time.time()
    try:
        client = _build_client(tgt, connect_timeout)
        add_step("connect", "SSH 연결", "success", conn_label, t0)
        add_command("ssh", conn_cmd, t0, exit_code=0)
    except paramiko.AuthenticationException as e:
        add_step("connect", "SSH 연결", "failed", f"인증 실패: {str(e)[:150]}", t0)
        add_command("ssh", conn_cmd, t0, exit_code=None, stderr=str(e))
        return failure("auth_error", f"인증 실패: {str(e)[:120]}")
    except (paramiko.SSHException, OSError, TimeoutError) as e:
        msg = str(e).lower()
        status = "timeout" if "timeout" in msg or "timed out" in msg else "connect_error"
        add_step("connect", "SSH 연결", "failed", f"연결 실패: {str(e)[:150]}", t0)
        add_command("ssh", conn_cmd, t0, exit_code=None, stderr=str(e))
        return failure(status, f"연결 실패: {str(e)[:120]}")
    except ValueError as e:
        add_step("connect", "SSH 연결", "failed", str(e)[:150], t0)
        add_command("ssh", conn_cmd, t0, exit_code=None, stderr=str(e))
        return failure("auth_error", str(e)[:200])
    except Exception as e:
        add_step("connect", "SSH 연결", "failed", str(e)[:150], t0)
        add_command("ssh", conn_cmd, t0, exit_code=None, stderr=str(e))
        return failure("error", str(e)[:200])

    # ── 2) 원격 파일 확인 ────────────────────────────────────────────────
    stat_cmd = f"sftp stat {remote_path}"
    command_trace.record("sftp", conn_label, stat_cmd)
    t0 = time.time()
    try:
        sftp = client.open_sftp()
        st = sftp.stat(remote_path)
    except IOError as e:
        add_step("stat", "원격 파일 확인", "failed",
                 f"경로를 찾을 수 없거나 읽을 권한이 없습니다: {str(e)[:150]}", t0)
        add_command("sftp", stat_cmd, t0, exit_code=None, stderr=str(e))
        try:
            client.close()
        except Exception:
            pass
        return failure("error", f"파일을 찾을 수 없거나 읽을 권한이 없습니다: {str(e)[:150]}")
    except Exception as e:
        add_step("stat", "원격 파일 확인", "failed", str(e)[:150], t0)
        add_command("sftp", stat_cmd, t0, exit_code=None, stderr=str(e))
        try:
            client.close()
        except Exception:
            pass
        return failure("error", str(e)[:200])

    size = st.st_size or 0
    add_step("stat", "원격 파일 확인", "success", f"{remote_path} ({size:,} bytes)", t0, {"size_bytes": size})
    add_command("sftp", stat_cmd, t0, exit_code=0, stdout=f"{size} bytes")

    # ── 3) 읽기 ─────────────────────────────────────────────────────────
    read_cmd = f"sftp get {remote_path}"
    command_trace.record("sftp", conn_label, read_cmd)
    t0 = time.time()
    if size > max_bytes:
        detail = f"파일이 너무 큽니다 ({size:,} bytes, 최대 {max_bytes:,} bytes)."
        add_step("read", "파일 읽기", "failed", detail, t0)
        add_command("sftp", read_cmd, t0, exit_code=None, stderr=detail)
        try:
            sftp.close()
            client.close()
        except Exception:
            pass
        return failure("error", detail)

    try:
        with sftp.file(remote_path, "rb") as rf:
            raw = rf.read()
    except Exception as e:
        add_step("read", "파일 읽기", "failed", str(e)[:150], t0)
        add_command("sftp", read_cmd, t0, exit_code=None, stderr=str(e))
        try:
            sftp.close()
            client.close()
        except Exception:
            pass
        return failure("error", str(e)[:200])

    try:
        sftp.close()
        client.close()
    except Exception:
        pass

    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        add_step("read", "파일 읽기", "failed", "텍스트(UTF-8) 파일만 불러올 수 있습니다.", t0)
        add_command("sftp", read_cmd, t0, exit_code=0, stdout=f"{len(raw):,} bytes (non-utf8)")
        return failure("error", "텍스트(UTF-8) 파일만 불러올 수 있습니다.")

    add_step("read", "파일 읽기", "success", f"{len(raw):,} bytes 읽음", t0)
    add_command("sftp", read_cmd, t0, exit_code=0, stdout=f"{len(raw):,} bytes")

    return FetchFileResult(
        result=SSHResult(
            host=tgt.host, status="ok", exit_code=0, stdout=text, stderr="",
            duration_ms=int((time.time() - run_start) * 1000), error=None,
        ),
        steps=steps, commands=commands,
    )


async def run_bulk(
    targets: list[SSHTarget],
    *,
    action: Literal["ssh", "scp"],
    command: Optional[str] = None,
    scp_content: Optional[bytes] = None,
    scp_remote_path: Optional[str] = None,
    mode: Literal["sequential", "parallel"] = "parallel",
    connect_timeout: int = 8,
    exec_timeout: int = 60,
    parallelism: int = 10,
    chunk_size: int = 30,
    chunk_pause_ms: int = 200,
    max_stdout_chars: int = 8000,
    cancel_token: Optional[Any] = None,
) -> list[SSHResult]:
    """여러 target 에 대해 SSH/SCP 일괄 실행.

    대규모 (100+ 호스트) 안정성을 위해 **청크 단위**로 처리:
      - 한 번에 chunk_size 개씩 병렬 실행 → 완료 대기 → chunk_pause_ms ms 휴지
    이 방식은:
      - 동시에 살아있는 paramiko 세션 수 상한 = parallelism (메모리 안정)
      - SSH 게이트웨이/베스천의 burst 부하 완화
      - 한 청크 실패가 다음 청크를 막지 않음 (결과는 모두 누적)
      - `chunk_size <= parallelism` 이면 사실상 parallelism 제한과 동일
    """

    def one(t: SSHTarget) -> SSHResult:
        if action == "ssh":
            res = _exec_ssh(
                t, command or "", connect_timeout, exec_timeout,
                max_stdout_chars=max_stdout_chars,
                cancel_token=cancel_token,
            )
        elif action == "scp":
            res = _exec_scp_push(t, scp_content or b"", scp_remote_path or "", connect_timeout)
        else:
            raise ValueError(f"unknown action: {action}")
        # 결과를 호출자가 보낸 노드/클러스터에 1:1 로 묶기 위해 메타를 echo back.
        # 같은 IP 가 여러 노드에 매핑된 환경에서도 어떤 노드가 어떤 결과인지 식별 가능.
        res.name = t.name
        res.cluster_id = t.cluster_id
        res.cluster_name = t.cluster_name
        return res

    if mode == "sequential":
        return [await asyncio.get_event_loop().run_in_executor(None, one, t) for t in targets]

    # 병렬 — 청크 단위 + Semaphore
    loop = asyncio.get_event_loop()
    n = len(targets)
    workers = max(1, min(parallelism, n or 1))
    chunk = max(1, chunk_size)

    results: list[SSHResult] = []
    # ThreadPoolExecutor 는 전체 배치 동안 1개만 사용 — chunk 별로 재생성하지 않음
    with ContextThreadPoolExecutor(max_workers=workers) as pool:
        sem = asyncio.Semaphore(workers)

        async def bounded(t: SSHTarget) -> SSHResult:
            async with sem:
                return await loop.run_in_executor(pool, one, t)

        for i in range(0, n, chunk):
            batch = targets[i:i + chunk]
            batch_results = await asyncio.gather(
                *[bounded(t) for t in batch],
                return_exceptions=False,
            )
            results.extend(batch_results)
            # 마지막 청크가 아니면 휴지 — 베스천/게이트웨이 부하 완화
            if i + chunk < n and chunk_pause_ms > 0:
                await asyncio.sleep(chunk_pause_ms / 1000.0)

    return results
