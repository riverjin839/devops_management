"""kubeconfig 재구체화 헬퍼.

/tmp 기반 저장소라 컨테이너 재시작 시 파일이 사라지는 이슈를 위해
cluster.kubeconfig_content (DB) 가 있으면 파일을 다시 써주는 한 곳에서
관리. 모든 곳(라우터 / 체커 / 자동업데이트)이 이 함수를 통해 경로를
얻도록 해서 "no such file or directory" 오류를 제거한다.
"""
import os
import tempfile
from uuid import UUID

from app.config import settings


def kubeconfig_store_path(cluster_id: UUID) -> str:
    return os.path.join(settings.kubeconfig_store_dir, f"{cluster_id}.yaml")


def save_kubeconfig_content(cluster_id: UUID, content: str) -> str:
    """표준 경로에 kubeconfig 를 쓴다 — 임시 파일 + rename 으로 원자적 교체.

    제자리 덮어쓰기는 동시에 읽는 요청(kubectl·SDK)이 반쯤 쓰인 파일을 볼 수 있다.
    """
    store_dir = settings.kubeconfig_store_dir
    os.makedirs(store_dir, exist_ok=True)
    path = kubeconfig_store_path(cluster_id)
    fd, tmp = tempfile.mkstemp(dir=store_dir, prefix=f".{cluster_id}.", suffix=".tmp")
    try:
        os.fchmod(fd, 0o600)  # 소유자만 읽기/쓰기
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
        os.replace(tmp, path)
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    return path


def _read_text(path: str) -> str | None:
    try:
        with open(path, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def _is_store_path(cluster) -> bool:
    """kubeconfig_path 가 PEP 가 관리하는 표준 저장 경로(=DB 내용의 사본)인지."""
    path = cluster.kubeconfig_path
    if not path:
        return False
    try:
        return os.path.realpath(path) == os.path.realpath(kubeconfig_store_path(cluster.id))
    except Exception:  # noqa: BLE001
        return False


def resolve_kubeconfig(cluster) -> tuple[str | None, str]:
    """kubeconfig 경로 해석 + 실패 시 **사유** 를 함께 반환.

    기존 `ensure_kubeconfig_file` 은 실패하면 사유 없이 None 만 돌려줘,
    운영자 화면에는 "kubeconfig 미등록" 한 가지 메시지만 보였다. 실제로는
    사유가 여러 갈래라 각각 다음 행동이 다르다:

    - 미등록: /cluster-manage 에서 kubeconfig 업로드 필요
    - DB content 없이 경로만 등록: 그 파일은 등록한 컨테이너에만 존재 —
      Docker Compose 처럼 backend/celery 워커가 볼륨을 공유하지 않는 배포에서는
      워커가 파일을 볼 수 없다(화면에선 연결됨인데 배치잡만 실패하는 모순의 원인)
    - 파일 재생성 실패: 디스크/권한 문제

    반환: (경로 | None, 사유 문자열 — 성공 시 "").
    """
    if cluster is None:
        return None, "잡에 연결된 클러스터를 찾을 수 없습니다."

    content = getattr(cluster, "kubeconfig_content", None)
    file_ok = bool(cluster.kubeconfig_path) and os.path.exists(cluster.kubeconfig_path)

    # 0) DB 값이 복호화되지 않은 암호문 — SECRET_KEY 가 등록 당시와 다르다(재배포 시 키 교체·
    #    파드마다 다른 키 등). 이 값을 kubeconfig 로 쓰면 안 된다(파일을 암호문으로 덮어써
    #    인증 정보 없는 요청이 나간다). 파일이 남아 있으면 그것으로 DB 를 다시 채워(현재 키로
    #    재암호화) 스스로 복구하고, 없으면 재업로드를 안내한다.
    from app.services.secret_box import is_undecryptable
    if is_undecryptable(content):
        text = _read_text(cluster.kubeconfig_path) if file_ok else None
        if text and not is_undecryptable(text) and "clusters" in text:
            cluster.kubeconfig_content = text
            return cluster.kubeconfig_path, ""
        return None, (
            "저장된 kubeconfig 를 복호화할 수 없습니다 — 등록 당시와 SECRET_KEY 가 다릅니다"
            "(재배포 때 키가 바뀌었거나 backend·celery 파드의 키가 서로 다름). "
            "SECRET_KEY 를 원래 값으로 맞추거나 /cluster-manage 에서 kubeconfig 를 다시 업로드하세요."
        )
    has_content = bool(content)

    # 1) 운영자가 지정한 외부 경로(표준 저장 경로가 아님) — 그 파일이 원본이다.
    #    DB 는 다른 컨테이너용 사본이므로 내용이 바뀌었으면 DB 쪽을 갱신한다.
    if file_ok and not _is_store_path(cluster):
        text = _read_text(cluster.kubeconfig_path)
        if text and text != content:
            cluster.kubeconfig_content = text
        return cluster.kubeconfig_path, ""

    # 2) 표준 저장 경로 파일은 DB 내용의 **사본**일 뿐이다 — DB 가 원본.
    #    파일이 있다는 이유만으로 그대로 쓰면, kubeconfig 를 갱신한 요청을 처리하지 않은
    #    다른 파드/워커의 /tmp 에 남은 옛 파일(만료 토큰)이 계속 쓰여 401 이 난다
    #    (같은 kubeconfig 로 새로 등록하면 새 UUID 경로라 정상 동작하던 원인).
    #    내용이 다르면 DB 내용으로 다시 쓴다.
    if file_ok and has_content:
        if _read_text(cluster.kubeconfig_path) == content:
            return cluster.kubeconfig_path, ""
        # 다르면 아래 3) 에서 표준 경로로 재생성
    elif file_ok:
        # DB 가 비어 있는 구 레코드 — 파일을 DB 로 백필 (영속 저장소 쪽으로 옮김)
        text = _read_text(cluster.kubeconfig_path)
        if text:
            cluster.kubeconfig_content = text
        return cluster.kubeconfig_path, ""

    # 3) DB 에 content 있음 → 표준 경로로 (재)생성
    if content:
        try:
            return save_kubeconfig_content(cluster.id, content), ""
        except Exception as exc:  # noqa: BLE001 — 사유를 그대로 노출
            return None, (
                f"kubeconfig 파일 재생성 실패({settings.kubeconfig_store_dir}): "
                f"{str(exc)[:150]} — 디스크 공간/권한을 확인하세요."
            )

    # 4) DB content 없음 — 경로만 등록됐는지에 따라 사유가 다름
    if cluster.kubeconfig_path:
        return None, (
            f"kubeconfig 가 경로({cluster.kubeconfig_path})로만 등록돼 있고 DB 에 내용이 없습니다. "
            "이 파일은 등록한 컨테이너에만 존재해 celery 워커 등 다른 컨테이너에서는 보이지 않습니다 "
            "(Docker Compose 는 /tmp/k8s-monitor 볼륨을 공유하지 않음) — "
            "/cluster-manage 에서 kubeconfig 파일을 다시 업로드해 DB 에 저장하세요."
        )
    return None, (
        "클러스터에 kubeconfig 가 등록되어 있지 않습니다 — "
        "/cluster-manage 에서 kubeconfig 를 먼저 등록하세요."
    )


def ensure_kubeconfig_file(cluster) -> str | None:
    """`resolve_kubeconfig` 의 하위호환 wrapper — 경로만 필요할 때 사용.

    실패 사유까지 필요하면 (배치잡 실행/사전 점검처럼 운영자에게 원인을
    보여줘야 하는 경로) `resolve_kubeconfig` 를 직접 호출한다.
    """
    path, _ = resolve_kubeconfig(cluster)
    return path


def kubeconfig_server_of(path: str | None) -> str:
    """kubeconfig 파일의 current-context 가 가리키는 server (읽기·파싱 실패 시 "")."""
    if not path:
        return ""
    try:
        import yaml

        with open(path, encoding="utf-8") as f:
            doc = yaml.safe_load(f) or {}
    except Exception:  # noqa: BLE001
        return ""
    if not isinstance(doc, dict):
        return ""
    clusters = [c for c in doc.get("clusters") or [] if isinstance(c, dict)]
    by_name = {c.get("name"): c.get("cluster") or {} for c in clusters}
    cluster_name = None
    for ctx in doc.get("contexts") or []:
        if isinstance(ctx, dict) and ctx.get("name") == doc.get("current-context"):
            cluster_name = (ctx.get("context") or {}).get("cluster")
            break
    entry = by_name.get(cluster_name) if cluster_name in by_name else (clusters[0].get("cluster") if clusters else {})
    return str((entry or {}).get("server") or "").rstrip("/")


def endpoint_mismatch(cluster, kc_path: str | None) -> str | None:
    """클러스터 API Endpoint 와 kubeconfig server 가 다르면 사유 문자열.

    kubectl 은 kubeconfig 의 server 로 접속한다(인증 정보가 그 apiserver 용으로 발급됐으므로).
    예전엔 `--server <API Endpoint>` 로 덮어써, Endpoint 를 나중에 다른 주소로 고친 클러스터는
    이 클러스터의 토큰을 다른 apiserver 에 보내 401(`the server has asked for the client to
    provide credentials`)이 났다 — 같은 kubeconfig 로 새로 등록하면 둘이 다시 일치해 정상.
    """
    server = kubeconfig_server_of(kc_path)
    endpoint = str(getattr(cluster, "api_endpoint", "") or "").rstrip("/")
    if server and endpoint and server != endpoint:
        return (
            f"API Endpoint({endpoint}) 와 kubeconfig server({server}) 가 다릅니다 — "
            "kubectl 은 kubeconfig server 로 접속합니다. /cluster-manage 에서 API Endpoint 를 맞추세요."
        )
    return None
