from uuid import UUID

from pydantic import BaseModel, Field

from app.services.ssh_session import SshPassword


class TcpdumpCaptureRequest(BaseModel):
    cluster_id: UUID | None = None

    # 대상 노드 (IP 또는 FQDN)
    host: str = Field(..., min_length=1, max_length=253)
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: SshPassword | None = None
    private_key: str | None = None

    interface: str = Field(..., min_length=1, max_length=40,
                           description="캡처 인터페이스 (예: bond0, eth0, cilium_host)")
    bpf_filter: str = Field(default="", max_length=500)
    duration_sec: int = Field(default=10, ge=1, le=120)
    packet_count: int = Field(default=200, ge=1, le=5000)
    use_sudo: bool = True
    connect_timeout: int = Field(default=8, ge=1, le=60)


class TcpdumpPacketRow(BaseModel):
    timestamp: str
    src: str | None = None
    dst: str | None = None
    proto: str | None = None
    flags: str | None = None
    length: int | None = None
    summary: str


class TcpdumpCaptureResponse(BaseModel):
    host: str
    status: str
    executed: str
    exit_code: int | None = None
    duration_ms: int = 0
    packets: list[TcpdumpPacketRow] = Field(default_factory=list)
    stderr: str = ""
    raw: str = ""
    error: str | None = None


class TcpdumpInterfacesRequest(BaseModel):
    host: str = Field(..., min_length=1, max_length=253)
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: SshPassword | None = None
    private_key: str | None = None
    connect_timeout: int = Field(default=6, ge=1, le=30)


class TcpdumpInterfacesResponse(BaseModel):
    host: str
    interfaces: list[str]


# ── TCPDUMP 다지점 캡처 (출발지·경유지·백엔드 파드 동시) ──────────────────────


class TcpdumpPointIn(BaseModel):
    role: str = Field(..., pattern="^(src|hop|pod)$")
    name: str = Field(..., min_length=1, max_length=80)
    host: str = Field(..., min_length=1, max_length=253, description="SSH 로 붙을 노드(파드면 파드가 뜬 노드)")
    ip: str = Field(default="", max_length=253, description="이 지점 주소 — 노드 IP·VIP·파드 IP")
    port: int | None = Field(default=None, ge=1, le=65535, description="이 지점에서 받는 포트")
    iface: str = Field(default="any", min_length=1, max_length=40)
    pod_ip: str = Field(default="", max_length=64)
    pod_namespace: str = Field(default="", max_length=253)
    pod_name: str = Field(default="", max_length=253)
    backend: bool = Field(default=False, description="백엔드 파드가 뜬 노드 — 호출마다 그중 하나만 지난다")


class TcpdumpTestIn(BaseModel):
    method: str = Field(default="nc", pattern="^(curl|nc|custom)$")
    sender: str = Field(..., min_length=1, max_length=80, description="보내는 곳 지점 이름")
    target: str = Field(..., min_length=1, max_length=500)
    count: int = Field(default=5, ge=1, le=50)
    gap: float = Field(default=1.0, ge=0, le=30)
    sport: int = Field(default=40000, ge=1024, le=65535)


class TcpdumpOptionsIn(BaseModel):
    proto: str = Field(default="tcp", pattern="^(tcp|udp|any)$")
    extra_filter: str = Field(default="", max_length=300)
    duration: int = Field(default=40, ge=1, le=300)
    packets: int = Field(default=2000, ge=1, le=20000)
    snaplen: int = Field(default=128, ge=64, le=65535)


class TcpdumpMultiSpec(BaseModel):
    """프리셋으로 저장되는 부분 — 자격증명 없음."""
    points: list[TcpdumpPointIn] = Field(default_factory=list, max_length=12)
    test: TcpdumpTestIn
    options: TcpdumpOptionsIn = Field(default_factory=TcpdumpOptionsIn)


class TcpdumpSshAuth(BaseModel):
    """자격증명 — 요청에만, 모든 노드에 같은 계정으로 붙는다. 저장하지 않는다."""
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: SshPassword | None = None
    private_key: str | None = None
    connect_timeout: int = Field(default=8, ge=1, le=60)


class TcpdumpMultiRequest(TcpdumpMultiSpec, TcpdumpSshAuth):
    cluster_id: UUID | None = None


class TcpdumpProbeRequest(TcpdumpSshAuth):
    """대상 노드 추천 — 테스트 실행 노드(``sender_host``)에서 호출을 보내며 K8S 노드를 훑는다."""
    cluster_id: UUID
    test: TcpdumpTestIn
    sender_host: str = Field(..., min_length=1, max_length=253)
    options: TcpdumpOptionsIn = Field(default_factory=TcpdumpOptionsIn)
    max_nodes: int = Field(default=50, ge=1, le=200, description="동시에 훑을 K8S 노드 상한")


class TcpdumpPlanCommand(BaseModel):
    point: str
    host: str
    kind: str
    command: str
    note: str = ""


class TcpdumpPlanResponse(BaseModel):
    filter: str
    commands: list[TcpdumpPlanCommand]


class TcpdumpPodsRequest(BaseModel):
    cluster_id: UUID
    namespace: str = Field(default="", max_length=253)
    name_filter: str = Field(default="", max_length=253)


class TcpdumpPodItem(BaseModel):
    namespace: str
    name: str
    node: str
    node_ip: str
    pod_ip: str
    ports: list[int] = Field(default_factory=list)


class TcpdumpPreset(BaseModel):
    id: str = Field(..., min_length=1, max_length=40)
    name: str = Field(..., min_length=1, max_length=80)
    spec: TcpdumpMultiSpec


class TcpdumpPresetsBody(BaseModel):
    presets: list[TcpdumpPreset] = Field(default_factory=list, max_length=50)
