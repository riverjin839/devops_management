from uuid import UUID

from pydantic import BaseModel, Field


class TopologyTraceRequest(BaseModel):
    cluster_id: UUID
    namespace: str = Field(..., min_length=1, max_length=253)
    target_type: str = Field(..., pattern="^(service|pod)$")
    target_name: str = Field(..., min_length=1, max_length=253)


class TopologyHop(BaseModel):
    entity_type: str
    entity_id: str
    name: str
    interface: str | None = None
    latency_ms: float | None = None
    error_count: int | None = None


class TopologyTraceResponse(BaseModel):
    cluster_id: UUID
    namespace: str
    target_type: str
    target_name: str
    hops: list[TopologyHop]


class PacketFlowRequest(BaseModel):
    cluster_id: UUID
    host: str = Field(..., min_length=1, max_length=253)
    path: str = Field(default="/", min_length=1, max_length=512)
    protocol: str = Field(default="https", pattern="^(http|https|grpc|tcp)$")


class PacketFlowResponse(BaseModel):
    cluster_id: UUID
    host: str
    path: str
    protocol: str
    hops: list[TopologyHop]


# ── v2 (정책 해석 + E-W 지원) ────────────────────────────────────────────────

class PacketFlowRequestV2(BaseModel):
    cluster_id: UUID
    direction: str = Field(..., pattern="^(north-south|east-west)$")
    source: str = Field(..., min_length=1, max_length=253,
                        description="N-S: external FQDN/IP | E-W: 'ns/pod'")
    destination: str = Field(..., min_length=1, max_length=512,
                             description="'ns/pod' | 'ns/service:port' | 'ingress-host'")
    protocol: str = Field(default="tcp", pattern="^(tcp|udp|http|https|grpc)$")
    port: int | None = Field(default=None, ge=1, le=65535)
    path: str = Field(default="/", min_length=1, max_length=512)


class TopologyHopV2(BaseModel):
    entity_type: str
    entity_id: str
    name: str
    interface: str | None = None
    latency_ms: float | None = None
    error_count: int | None = None
    verdict: str = "info"            # "allow" | "deny" | "warn" | "info"
    notes: list[str] = Field(default_factory=list)
    policies: list[dict] = Field(default_factory=list)
    identity: dict | None = None
    refs: list[dict] = Field(default_factory=list)


class PacketFlowResponseV2(BaseModel):
    cluster_id: UUID
    direction: str
    source: str
    destination: str
    protocol: str
    port: int | None = None
    path: str
    hops: list[TopologyHopV2]


# ── Hubble flows ─────────────────────────────────────────────────────────────

class HubbleFlowsRequest(BaseModel):
    cluster_id: UUID
    from_pod: str | None = None          # "ns/name"
    to_pod: str | None = None
    from_namespace: str | None = None
    to_namespace: str | None = None
    to_service: str | None = None        # "ns/name"
    protocol: str | None = None
    verdict: str | None = None
    since_seconds: int = Field(default=60, ge=1, le=3600)
    limit: int = Field(default=200, ge=1, le=5000)
    hubble_namespace: str = Field(default="kube-system")
    hubble_service: str = Field(default="hubble-relay")
    hubble_port: int = Field(default=80, ge=1, le=65535)


class HubbleFlow(BaseModel):
    time: str | None = None
    verdict: str | None = None
    drop_reason: str | None = None
    source: dict
    destination: dict
    l4: dict = Field(default_factory=dict)
    l7: dict | None = None
    traffic_direction: str = "UNKNOWN"
    summary: str = ""


class HubbleFlowsResponse(BaseModel):
    cluster_id: UUID
    flows: list[HubbleFlow]
    count: int = 0
    error: str | None = None
    executed: str | None = None


# ── 원격 tcpdump ──────────────────────────────────────────────────────────

class TcpdumpCaptureRequest(BaseModel):
    cluster_id: UUID | None = None

    # 대상 노드 (IP 또는 FQDN)
    host: str = Field(..., min_length=1, max_length=253)
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: str | None = None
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
    password: str | None = None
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


class TcpdumpMultiRequest(TcpdumpMultiSpec):
    cluster_id: UUID | None = None
    # 자격증명 — 요청에만, 모든 지점 노드에 같은 계정으로 붙는다. 저장하지 않는다.
    port: int = Field(default=22, ge=1, le=65535)
    username: str = Field(default="root", min_length=1, max_length=64)
    password: str | None = None
    private_key: str | None = None
    connect_timeout: int = Field(default=8, ge=1, le=60)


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
